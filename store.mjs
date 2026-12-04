// Turns a /gateway-devices response into rows.
//
// Array layout inferred from real Altherma data (verify with the consistency
// warning this prints):
//   d: 24 slots of 2 hours -> [0..11] yesterday, [12..23] today (null = not yet reported)
//   w: 14 days, Monday-start -> [0..6] last week, [7..13] this week
//   m: 24 months           -> [0..11] last year, [12..23] this year
const TZ = 'Europe/London';
const DAY = 86_400_000;
const pad = n => String(n).padStart(2, '0');
const isoDate = ms => new Date(ms).toISOString().slice(0, 10);

export function localParts(date) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(date).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) };
}
export const localDate = (date = new Date()) => { const l = localParts(date); return `${l.y}-${pad(l.m)}-${pad(l.d)}`; };

function mapEnergy(arrs, kind, now, out) {
  if (!arrs) return;
  const lp = localParts(now);
  const today = Date.UTC(lp.y, lp.m - 1, lp.d);
  if (arrs.d?.length === 24) arrs.d.forEach((kwh, i) => {
    if (kwh == null) return;
    out.h2.push({ kind, kwh, date: isoDate(today + (i < 12 ? -DAY : 0)), slot: i % 12 });
  }); else if (arrs.d) out.warnings.push(`${kind}: unexpected d length ${arrs.d.length}`);
  const todayIdx = 7 + lp.dow;
  if (arrs.w?.length === 14) arrs.w.forEach((kwh, i) => {
    if (kwh == null) return;
    out.daily.push({ kind, kwh, date: isoDate(today + (i - todayIdx) * DAY) });
  }); else if (arrs.w) out.warnings.push(`${kind}: unexpected w length ${arrs.w.length}`);
  if (arrs.m?.length === 24) arrs.m.forEach((kwh, i) => {
    if (kwh == null) return;
    out.monthly.push({ kind, kwh, month: `${lp.y + (i < 12 ? -1 : 0)}-${pad((i % 12) + 1)}` });
  }); else if (arrs.m) out.warnings.push(`${kind}: unexpected m length ${arrs.m.length}`);

  // Consistency: today's 2h buckets should roughly add up to today's daily value.
  if (arrs.d?.length === 24 && arrs.w?.length === 14 && arrs.w[todayIdx] != null) {
    const sum = arrs.d.slice(12).reduce((a, v) => a + (v ?? 0), 0);
    if (Math.abs(sum - arrs.w[todayIdx]) > 2) out.warnings.push(`${kind}: today's 2h buckets sum to ${sum} but daily value is ${arrs.w[todayIdx]}; array mapping may be off`);
  }
}

export function parseSnapshot(data, now = new Date()) {
  const dev = data.find(d => d.managementPoints?.some(mp => mp.managementPointType === 'climateControl')) ?? data[0];
  if (!dev) throw new Error('No devices in response');
  const mps = dev.managementPoints ?? [];
  const climate = mps.find(m => m.managementPointType === 'climateControl');
  const dhw = mps.find(m => m.managementPointType === 'domesticHotWaterTank');
  const sv = (mp, k) => mp?.sensoryData?.value?.[k]?.value ?? null;
  const heatSp = climate?.temperatureControl?.value?.operationModes?.heating?.setpoints;
  const dhwSp = dhw?.temperatureControl?.value?.operationModes?.heating?.setpoints;
  const flags = [];
  for (const [mp, label] of [[climate, 'climate'], [dhw, 'dhw']])
    for (const [key, name] of [['isInErrorState', 'error'], ['isInWarningState', 'warning'], ['isInEmergencyState', 'emergency'], ['isInInstallerState', 'installer']])
      if (mp?.[key]?.value === true) flags.push(`${label}:${name}`);

  const reading = {
    ts: now.toISOString(),
    outdoor_c: sv(climate, 'outdoorTemperature'),
    leaving_water_c: sv(climate, 'leavingWaterTemperature'),
    room_c: sv(climate, 'roomTemperature'),
    tank_c: sv(dhw, 'tankTemperature'),
    lwt_offset: heatSp?.leavingWaterOffset?.value ?? null,
    room_setpoint: heatSp?.roomTemperature?.value ?? null,
    dhw_setpoint: dhwSp?.domesticHotWaterTemperature?.value ?? null,
    setpoint_mode: climate?.setpointMode?.value ?? null,
    control_mode: climate?.controlMode?.value ?? null,
    dhw_heatup_mode: dhw?.heatupMode?.value ?? null,
    climate_on: climate?.onOffMode?.value ?? null,
    dhw_on: dhw?.onOffMode?.value ?? null,
    state_flags: flags.join(',') || null,
    error_code: climate?.errorCode?.value ?? null,
  };

  const energy = { h2: [], daily: [], monthly: [], warnings: [] };
  mapEnergy(climate?.consumptionData?.value?.electrical?.heating, 'heating', now, energy);
  mapEnergy(dhw?.consumptionData?.value?.electrical?.heating, 'dhw', now, energy);
  return { reading, energy };
}

export function storeSnapshot(db, data, now = new Date()) {
  const { reading, energy } = parseSnapshot(data, now);
  const upd = now.toISOString();
  const col = k => (k === 'heating' ? 'heating_kwh' : 'dhw_kwh');

  db.exec('BEGIN');
  try {
    const cols = Object.keys(reading);
    db.prepare(`INSERT OR REPLACE INTO readings (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map(c => reading[c]));
    for (const r of energy.h2)
      db.prepare(`INSERT INTO energy_2h (date, slot, ${col(r.kind)}, updated) VALUES (?,?,?,?) ON CONFLICT(date, slot) DO UPDATE SET ${col(r.kind)}=excluded.${col(r.kind)}, updated=excluded.updated`).run(r.date, r.slot, r.kwh, upd);
    for (const r of energy.daily)
      db.prepare(`INSERT INTO energy_daily (date, ${col(r.kind)}, updated) VALUES (?,?,?) ON CONFLICT(date) DO UPDATE SET ${col(r.kind)}=excluded.${col(r.kind)}, updated=excluded.updated`).run(r.date, r.kwh, upd);
    for (const r of energy.monthly)
      db.prepare(`INSERT INTO energy_monthly (month, ${col(r.kind)}, updated) VALUES (?,?,?) ON CONFLICT(month) DO UPDATE SET ${col(r.kind)}=excluded.${col(r.kind)}, updated=excluded.updated`).run(r.month, r.kwh, upd);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }

  const s = reading;
  return {
    warnings: energy.warnings,
    summary: `outdoor ${s.outdoor_c}C, flow ${s.leaving_water_c}C, room ${s.room_c}C, tank ${s.tank_c}C | rows: ${energy.h2.length} x2h, ${energy.daily.length} daily, ${energy.monthly.length} monthly`,
  };
}

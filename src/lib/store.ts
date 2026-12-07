// Turns a /gateway-devices response into rows.
//
// Array layout inferred from real Altherma data:
//   d: 24 slots of 2 hours -> [0..11] yesterday, [12..23] today (null = not yet reported)
//   w: 14 days, Monday-start -> [0..6] last week, [7..13] this week
//   m: 24 months           -> [0..11] last year, [12..23] this year

const TZ = 'Europe/London';
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

interface LocalParts {
  y: number;
  m: number;
  d: number;
  dow: number;
}

export function localParts(date: Date): LocalParts {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    y: +p.year,
    m: +p.month,
    d: +p.day,
    dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday),
  };
}

export const localDate = (date = new Date()): string => {
  const l = localParts(date);
  return `${l.y}-${pad(l.m)}-${pad(l.d)}`;
};

interface EnergyRow {
  kind: string;
  kwh: number;
  date?: string;
  slot?: number;
  month?: string;
}

interface EnergyOutput {
  h2: EnergyRow[];
  daily: EnergyRow[];
  monthly: EnergyRow[];
  warnings: string[];
}

interface EnergyArrays {
  d?: (number | null)[];
  w?: (number | null)[];
  m?: (number | null)[];
}

function mapEnergy(arrs: EnergyArrays | undefined, kind: string, now: Date, out: EnergyOutput) {
  if (!arrs) return;
  const lp = localParts(now);
  const today = Date.UTC(lp.y, lp.m - 1, lp.d);

  if (arrs.d?.length === 24) {
    arrs.d.forEach((kwh, i) => {
      if (kwh == null) return;
      out.h2.push({ kind, kwh, date: isoDate(today + (i < 12 ? -DAY : 0)), slot: i % 12 });
    });
  } else if (arrs.d) {
    out.warnings.push(`${kind}: unexpected d length ${arrs.d.length}`);
  }

  const todayIdx = 7 + lp.dow;
  if (arrs.w?.length === 14) {
    arrs.w.forEach((kwh, i) => {
      if (kwh == null) return;
      out.daily.push({ kind, kwh, date: isoDate(today + (i - todayIdx) * DAY) });
    });
  } else if (arrs.w) {
    out.warnings.push(`${kind}: unexpected w length ${arrs.w.length}`);
  }

  if (arrs.m?.length === 24) {
    arrs.m.forEach((kwh, i) => {
      if (kwh == null) return;
      out.monthly.push({ kind, kwh, month: `${lp.y + (i < 12 ? -1 : 0)}-${pad((i % 12) + 1)}` });
    });
  } else if (arrs.m) {
    out.warnings.push(`${kind}: unexpected m length ${arrs.m.length}`);
  }

  // Consistency: today's 2h buckets should roughly add up to today's daily value.
  if (arrs.d?.length === 24 && arrs.w?.length === 14 && arrs.w[todayIdx] != null) {
    const sum = arrs.d.slice(12).reduce((a: number, v) => a + (v ?? 0), 0);
    const dailyValue = arrs.w[todayIdx]!;
    if (Math.abs(sum - dailyValue) > 2) {
      out.warnings.push(
        `${kind}: today's 2h buckets sum to ${sum} but daily value is ${dailyValue}; array mapping may be off`
      );
    }
  }
}

export interface Reading {
  ts: string;
  outdoor_c: number | null;
  leaving_water_c: number | null;
  room_c: number | null;
  tank_c: number | null;
  lwt_offset: number | null;
  room_setpoint: number | null;
  dhw_setpoint: number | null;
  setpoint_mode: string | null;
  control_mode: string | null;
  dhw_heatup_mode: string | null;
  climate_on: string | null;
  dhw_on: string | null;
  state_flags: string | null;
  error_code: string | null;
}

export interface ParsedSnapshot {
  reading: Reading;
  energy: EnergyOutput;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseSnapshot(data: any[], now = new Date()): ParsedSnapshot {
  const dev =
    data.find((d) =>
      d.managementPoints?.some(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (mp: any) => mp.managementPointType === 'climateControl'
      )
    ) ?? data[0];
  if (!dev) throw new Error('No devices in response');

  const mps = dev.managementPoints ?? [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const climate = mps.find((m: any) => m.managementPointType === 'climateControl');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dhw = mps.find((m: any) => m.managementPointType === 'domesticHotWaterTank');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sv = (mp: any, k: string) => mp?.sensoryData?.value?.[k]?.value ?? null;
  const heatSp = climate?.temperatureControl?.value?.operationModes?.heating?.setpoints;
  const dhwSp = dhw?.temperatureControl?.value?.operationModes?.heating?.setpoints;

  const flags: string[] = [];
  for (const [mp, label] of [
    [climate, 'climate'],
    [dhw, 'dhw'],
  ] as const) {
    for (const [key, name] of [
      ['isInErrorState', 'error'],
      ['isInWarningState', 'warning'],
      ['isInEmergencyState', 'emergency'],
      ['isInInstallerState', 'installer'],
    ] as const) {
      if (mp?.[key]?.value === true) flags.push(`${label}:${name}`);
    }
  }

  const reading: Reading = {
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

  const energy: EnergyOutput = { h2: [], daily: [], monthly: [], warnings: [] };
  mapEnergy(climate?.consumptionData?.value?.electrical?.heating, 'heating', now, energy);
  mapEnergy(dhw?.consumptionData?.value?.electrical?.heating, 'dhw', now, energy);

  return { reading, energy };
}

export interface StoreResult {
  warnings: string[];
  summary: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function storeSnapshot(db: any, data: any[], now = new Date()): StoreResult {
  const { reading, energy } = parseSnapshot(data, now);
  const upd = now.toISOString();
  const col = (k: string) => (k === 'heating' ? 'heating_kwh' : 'dhw_kwh');

  db.exec('BEGIN');
  try {
    const cols = Object.keys(reading) as (keyof Reading)[];
    db.prepare(
      `INSERT OR REPLACE INTO readings (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`
    ).run(...cols.map((c) => reading[c]));

    for (const r of energy.h2) {
      db.prepare(
        `INSERT INTO energy_2h (date, slot, ${col(r.kind)}, updated) VALUES (?,?,?,?) ON CONFLICT(date, slot) DO UPDATE SET ${col(r.kind)}=excluded.${col(r.kind)}, updated=excluded.updated`
      ).run(r.date, r.slot, r.kwh, upd);
    }
    for (const r of energy.daily) {
      db.prepare(
        `INSERT INTO energy_daily (date, ${col(r.kind)}, updated) VALUES (?,?,?) ON CONFLICT(date) DO UPDATE SET ${col(r.kind)}=excluded.${col(r.kind)}, updated=excluded.updated`
      ).run(r.date, r.kwh, upd);
    }
    for (const r of energy.monthly) {
      db.prepare(
        `INSERT INTO energy_monthly (month, ${col(r.kind)}, updated) VALUES (?,?,?) ON CONFLICT(month) DO UPDATE SET ${col(r.kind)}=excluded.${col(r.kind)}, updated=excluded.updated`
      ).run(r.month, r.kwh, upd);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  const s = reading;
  return {
    warnings: energy.warnings,
    summary: `outdoor ${s.outdoor_c}C, flow ${s.leaving_water_c}C, room ${s.room_c}C, tank ${s.tank_c}C | rows: ${energy.h2.length} x2h, ${energy.daily.length} daily, ${energy.monthly.length} monthly`,
  };
}

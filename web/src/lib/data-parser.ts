/**
 * Parses Daikin API responses into structured data.
 * Port of store.mjs logic for the browser.
 */

import type { Reading, EnergyDaily, EnergyMonthly, Energy2h } from './idb';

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

function localParts(date: Date): LocalParts {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });
  const p = Object.fromEntries(
    f.formatToParts(date).map((x) => [x.type, x.value])
  );
  return {
    y: +p.year,
    m: +p.month,
    d: +p.day,
    dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday),
  };
}

interface EnergyArrays {
  d?: (number | null)[];
  w?: (number | null)[];
  m?: (number | null)[];
}

interface EnergyOutput {
  h2: Array<{ kind: string; kwh: number; date: string; slot: number }>;
  daily: Array<{ kind: string; kwh: number; date: string }>;
  monthly: Array<{ kind: string; kwh: number; month: string }>;
  warnings: string[];
}

function mapEnergy(
  arrs: EnergyArrays | undefined,
  kind: string,
  now: Date,
  out: EnergyOutput
): void {
  if (!arrs) return;

  const lp = localParts(now);
  const today = Date.UTC(lp.y, lp.m - 1, lp.d);

  // 2-hourly data: 24 slots, [0..11] yesterday, [12..23] today
  if (arrs.d?.length === 24) {
    arrs.d.forEach((kwh, i) => {
      if (kwh == null) return;
      out.h2.push({
        kind,
        kwh,
        date: isoDate(today + (i < 12 ? -DAY : 0)),
        slot: i % 12,
      });
    });
  } else if (arrs.d) {
    out.warnings.push(`${kind}: unexpected d length ${arrs.d.length}`);
  }

  // Weekly data: 14 days, Monday-start
  const todayIdx = 7 + lp.dow;
  if (arrs.w?.length === 14) {
    arrs.w.forEach((kwh, i) => {
      if (kwh == null) return;
      out.daily.push({
        kind,
        kwh,
        date: isoDate(today + (i - todayIdx) * DAY),
      });
    });
  } else if (arrs.w) {
    out.warnings.push(`${kind}: unexpected w length ${arrs.w.length}`);
  }

  // Monthly data: 24 months, [0..11] last year, [12..23] this year
  if (arrs.m?.length === 24) {
    arrs.m.forEach((kwh, i) => {
      if (kwh == null) return;
      out.monthly.push({
        kind,
        kwh,
        month: `${lp.y + (i < 12 ? -1 : 0)}-${pad((i % 12) + 1)}`,
      });
    });
  } else if (arrs.m) {
    out.warnings.push(`${kind}: unexpected m length ${arrs.m.length}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function sv(mp: any, key: string): number | null {
  return mp?.sensoryData?.value?.[key]?.value ?? null;
}

export interface ParsedSnapshot {
  reading: Reading;
  energy: {
    h2: Energy2h[];
    daily: EnergyDaily[];
    monthly: EnergyMonthly[];
  };
  warnings: string[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseSnapshot(data: any[], now: Date = new Date()): ParsedSnapshot {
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
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((mp as any)?.[key]?.value === true) flags.push(`${label}:${name}`);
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

  const energyRaw: EnergyOutput = { h2: [], daily: [], monthly: [], warnings: [] };
  mapEnergy(
    climate?.consumptionData?.value?.electrical?.heating,
    'heating',
    now,
    energyRaw
  );
  mapEnergy(
    dhw?.consumptionData?.value?.electrical?.heating,
    'dhw',
    now,
    energyRaw
  );

  // Convert to storage format
  const updated = now.toISOString();

  const h2Map = new Map<string, Energy2h>();
  for (const r of energyRaw.h2) {
    const key = `${r.date}-${r.slot}`;
    const existing = h2Map.get(key) ?? { date: r.date, slot: r.slot, heating_kwh: null, dhw_kwh: null, updated };
    if (r.kind === 'heating') existing.heating_kwh = r.kwh;
    else existing.dhw_kwh = r.kwh;
    h2Map.set(key, existing);
  }

  const dailyMap = new Map<string, EnergyDaily>();
  for (const r of energyRaw.daily) {
    const existing = dailyMap.get(r.date) ?? { date: r.date, heating_kwh: null, dhw_kwh: null, updated };
    if (r.kind === 'heating') existing.heating_kwh = r.kwh;
    else existing.dhw_kwh = r.kwh;
    dailyMap.set(r.date, existing);
  }

  const monthlyMap = new Map<string, EnergyMonthly>();
  for (const r of energyRaw.monthly) {
    const existing = monthlyMap.get(r.month) ?? { month: r.month, heating_kwh: null, dhw_kwh: null, updated };
    if (r.kind === 'heating') existing.heating_kwh = r.kwh;
    else existing.dhw_kwh = r.kwh;
    monthlyMap.set(r.month, existing);
  }

  return {
    reading,
    energy: {
      h2: Array.from(h2Map.values()),
      daily: Array.from(dailyMap.values()),
      monthly: Array.from(monthlyMap.values()),
    },
    warnings: energyRaw.warnings,
  };
}

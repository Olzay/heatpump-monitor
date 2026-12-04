/**
 * IndexedDB storage layer for heat pump data.
 * Replaces SQLite for browser-based storage.
 */

const DB_NAME = 'heatpump-monitor';
const DB_VERSION = 3; // Bump version for weather_daily store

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

export interface EnergyDaily {
  date: string;
  heating_kwh: number | null;
  dhw_kwh: number | null;
  updated: string;
}

export interface EnergyMonthly {
  month: string;
  heating_kwh: number | null;
  dhw_kwh: number | null;
  updated: string;
}

export interface Energy2h {
  date: string;
  slot: number;
  heating_kwh: number | null;
  dhw_kwh: number | null;
  updated: string;
}

export interface WeatherHourly {
  ts: string;
  temp_c: number | null;
  humidity: number | null;
  wind_kmh: number | null;
}

export interface WeatherDaily {
  date: string;
  temp_mean: number | null;
  temp_min: number | null;
  temp_max: number | null;
}

export interface ElectricityConsumption {
  interval_start: string;  // ISO timestamp (primary key)
  interval_end: string;
  consumption: number;     // kWh
  rate_pence?: number;     // Rate at time of consumption (pence/kWh)
}

let dbInstance: IDBDatabase | null = null;

export function openDatabase(): Promise<IDBDatabase> {
  if (dbInstance) return Promise.resolve(dbInstance);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);

    request.onsuccess = () => {
      dbInstance = request.result;
      resolve(dbInstance);
    };

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // Readings store - keyed by timestamp
      if (!db.objectStoreNames.contains('readings')) {
        const readings = db.createObjectStore('readings', { keyPath: 'ts' });
        readings.createIndex('by_date', 'ts');
      }

      // Energy daily - keyed by date
      if (!db.objectStoreNames.contains('energy_daily')) {
        db.createObjectStore('energy_daily', { keyPath: 'date' });
      }

      // Energy monthly - keyed by month
      if (!db.objectStoreNames.contains('energy_monthly')) {
        db.createObjectStore('energy_monthly', { keyPath: 'month' });
      }

      // Energy 2h - keyed by [date, slot]
      if (!db.objectStoreNames.contains('energy_2h')) {
        const energy2h = db.createObjectStore('energy_2h', { keyPath: ['date', 'slot'] });
        energy2h.createIndex('by_date', 'date');
      }

      // Weather hourly - keyed by timestamp
      if (!db.objectStoreNames.contains('weather_hourly')) {
        const weather = db.createObjectStore('weather_hourly', { keyPath: 'ts' });
        weather.createIndex('by_date', 'ts');
      }

      // Sync status
      if (!db.objectStoreNames.contains('sync_status')) {
        db.createObjectStore('sync_status', { keyPath: 'key' });
      }

      // Electricity consumption (from Octopus API)
      if (!db.objectStoreNames.contains('electricity_consumption')) {
        const elec = db.createObjectStore('electricity_consumption', { keyPath: 'interval_start' });
        elec.createIndex('by_date', 'interval_start');
      }

      // Weather daily - keyed by date (daily averages from API)
      if (!db.objectStoreNames.contains('weather_daily')) {
        db.createObjectStore('weather_daily', { keyPath: 'date' });
      }
    };
  });
}

// Generic helpers
async function getStore(storeName: string, mode: IDBTransactionMode = 'readonly'): Promise<IDBObjectStore> {
  const db = await openDatabase();
  return db.transaction(storeName, mode).objectStore(storeName);
}

async function putRecord<T>(storeName: string, record: T): Promise<void> {
  const store = await getStore(storeName, 'readwrite');
  return new Promise((resolve, reject) => {
    const request = store.put(record);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function getRecord<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  const store = await getStore(storeName);
  return new Promise((resolve, reject) => {
    const request = store.get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getAllRecords<T>(storeName: string): Promise<T[]> {
  const store = await getStore(storeName);
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getRecordsInRange<T>(
  storeName: string,
  indexName: string,
  lower: string,
  upper?: string
): Promise<T[]> {
  const store = await getStore(storeName);
  const index = store.index(indexName);
  const range = upper
    ? IDBKeyRange.bound(lower, upper)
    : IDBKeyRange.lowerBound(lower);

  return new Promise((resolve, reject) => {
    const request = index.getAll(range);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Reading operations
export async function saveReading(reading: Reading): Promise<void> {
  // Safeguard: Check if we already have a recent reading (within last 60 seconds)
  // This prevents rapid-fire duplicate saves from loops or multiple triggers
  const latest = await getLatestReading();
  if (latest) {
    const latestTime = new Date(latest.ts).getTime();
    const newTime = new Date(reading.ts).getTime();
    const diffSeconds = Math.abs(newTime - latestTime) / 1000;

    if (diffSeconds < 60) {
      console.log(`[IDB] Skipping save - already have reading from ${diffSeconds.toFixed(1)}s ago`);
      return;
    }
  }

  await putRecord('readings', reading);
  await putRecord('sync_status', { key: 'lastReading', value: reading.ts });
}

export async function getLatestReading(): Promise<Reading | null> {
  const readings = await getAllRecords<Reading>('readings');
  if (readings.length === 0) return null;
  return readings.sort((a, b) => b.ts.localeCompare(a.ts))[0];
}

export async function getReadingHistory(hours: number = 48): Promise<Reading[]> {
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  const readings = await getRecordsInRange<Reading>('readings', 'by_date', cutoff);

  console.log(`[IDB Debug] getReadingHistory(${hours}h): cutoff=${cutoff}, raw readings=${readings.length}`);

  const sorted = readings.sort((a, b) => a.ts.localeCompare(b.ts));

  // No deduplication - the saveReading function now prevents duplicates at write time
  console.log(`[IDB Debug] Returning ${sorted.length} readings`);
  if (sorted.length > 0) {
    console.log(`[IDB Debug] First: ${sorted[0].ts}, Last: ${sorted[sorted.length - 1].ts}`);
  }

  return sorted;
}

export async function getHourlyTemps(hours: number = 24): Promise<Array<{
  ts: string;
  outdoor: number | null;
  flow: number | null;
  room: number | null;
  roomSetpoint: number | null;
}>> {
  const readings = await getReadingHistory(hours);

  // Already deduplicated in getReadingHistory
  return readings.map(r => ({
    ts: r.ts,
    outdoor: r.outdoor_c,
    flow: r.leaving_water_c,
    room: r.room_c,
    roomSetpoint: r.room_setpoint,
  }));
}

// Energy operations
export async function saveEnergyDaily(record: EnergyDaily): Promise<void> {
  // Merge with existing record if present
  const existing = await getRecord<EnergyDaily>('energy_daily', record.date);
  const merged: EnergyDaily = {
    date: record.date,
    heating_kwh: record.heating_kwh ?? existing?.heating_kwh ?? null,
    dhw_kwh: record.dhw_kwh ?? existing?.dhw_kwh ?? null,
    updated: record.updated,
  };
  await putRecord('energy_daily', merged);
}

export async function saveEnergyMonthly(record: EnergyMonthly): Promise<void> {
  const existing = await getRecord<EnergyMonthly>('energy_monthly', record.month);
  const merged: EnergyMonthly = {
    month: record.month,
    heating_kwh: record.heating_kwh ?? existing?.heating_kwh ?? null,
    dhw_kwh: record.dhw_kwh ?? existing?.dhw_kwh ?? null,
    updated: record.updated,
  };
  await putRecord('energy_monthly', merged);
}

export async function saveEnergy2h(record: Energy2h): Promise<void> {
  const existing = await getRecord<Energy2h>('energy_2h', [record.date, record.slot]);
  const merged: Energy2h = {
    date: record.date,
    slot: record.slot,
    heating_kwh: record.heating_kwh ?? existing?.heating_kwh ?? null,
    dhw_kwh: record.dhw_kwh ?? existing?.dhw_kwh ?? null,
    updated: record.updated,
  };
  await putRecord('energy_2h', merged);
}

export async function getEnergyDaily(days: number = 14): Promise<EnergyDaily[]> {
  const all = await getAllRecords<EnergyDaily>('energy_daily');
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return all
    .filter(r => r.date >= cutoff)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function getEnergyMonthly(): Promise<EnergyMonthly[]> {
  const all = await getAllRecords<EnergyMonthly>('energy_monthly');
  return all.sort((a, b) => a.month.localeCompare(b.month));
}

// Weather operations
export async function saveWeather(record: WeatherHourly): Promise<void> {
  await putRecord('weather_hourly', record);
  await putRecord('sync_status', { key: 'lastWeather', value: record.ts });
}

export async function saveWeatherDaily(record: WeatherDaily): Promise<void> {
  await putRecord('weather_daily', record);
}

export async function getWeatherDaily(): Promise<WeatherDaily[]> {
  return getAllRecords<WeatherDaily>('weather_daily');
}

export async function getWeatherHistory(days: number = 14): Promise<WeatherHourly[]> {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  return getRecordsInRange<WeatherHourly>('weather_hourly', 'by_date', cutoff);
}

// Daily temps aggregation (for heating curve analysis)
export async function getDailyTemps(days: number = 14): Promise<Array<{
  date: string;
  avg_outdoor: number | null;
  min_outdoor: number | null;
  max_outdoor: number | null;
  avg_flow: number | null;
  max_flow: number | null;
  avg_room: number | null;
}>> {
  const readings = await getReadingHistory(days * 24);

  // Group by date
  const byDate = new Map<string, Reading[]>();
  for (const r of readings) {
    const date = r.ts.slice(0, 10);
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date)!.push(r);
  }

  const result: Array<{
    date: string;
    avg_outdoor: number | null;
    min_outdoor: number | null;
    max_outdoor: number | null;
    avg_flow: number | null;
    max_flow: number | null;
    avg_room: number | null;
  }> = [];

  for (const [date, dayReadings] of byDate) {
    const outdoors = dayReadings.map(r => r.outdoor_c).filter((v): v is number => v !== null);
    const flows = dayReadings.map(r => r.leaving_water_c).filter((v): v is number => v !== null);
    const rooms = dayReadings.map(r => r.room_c).filter((v): v is number => v !== null);

    result.push({
      date,
      avg_outdoor: outdoors.length ? Math.round(outdoors.reduce((a, b) => a + b, 0) / outdoors.length * 10) / 10 : null,
      min_outdoor: outdoors.length ? Math.min(...outdoors) : null,
      max_outdoor: outdoors.length ? Math.max(...outdoors) : null,
      avg_flow: flows.length ? Math.round(flows.reduce((a, b) => a + b, 0) / flows.length * 10) / 10 : null,
      max_flow: flows.length ? Math.max(...flows) : null,
      avg_room: rooms.length ? Math.round(rooms.reduce((a, b) => a + b, 0) / rooms.length * 10) / 10 : null,
    });
  }

  return result.sort((a, b) => a.date.localeCompare(b.date));
}

// Electricity consumption operations
export async function saveElectricityConsumption(records: ElectricityConsumption[]): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('electricity_consumption', 'readwrite');
  const store = tx.objectStore('electricity_consumption');

  for (const record of records) {
    store.put(record);
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  // Update last sync timestamp
  await putRecord('sync_status', { key: 'lastElectricity', value: new Date().toISOString() });
}

export async function getElectricityConsumption(days: number = 7): Promise<ElectricityConsumption[]> {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  return getRecordsInRange<ElectricityConsumption>('electricity_consumption', 'by_date', cutoff);
}

export async function getLatestElectricityReading(): Promise<ElectricityConsumption | null> {
  const readings = await getAllRecords<ElectricityConsumption>('electricity_consumption');
  if (readings.length === 0) return null;
  return readings.sort((a, b) => b.interval_start.localeCompare(a.interval_start))[0];
}

export async function getElectricityDailySummary(days: number = 14): Promise<Array<{
  date: string;
  totalKwh: number;
  cheapKwh: number;
  peakKwh: number;
  readings: number;
}>> {
  const consumption = await getElectricityConsumption(days);

  const byDay = new Map<string, { total: number; cheap: number; peak: number; count: number }>();

  for (const reading of consumption) {
    const date = reading.interval_start.slice(0, 10);
    const existing = byDay.get(date) ?? { total: 0, cheap: 0, peak: 0, count: 0 };

    // Classify by rate if available, otherwise by time
    const hour = new Date(reading.interval_start).getHours();
    const isCheap = reading.rate_pence
      ? reading.rate_pence < 10
      : (hour >= 23 || hour < 6); // Fallback: 23:00-05:30 approximation

    byDay.set(date, {
      total: existing.total + reading.consumption,
      cheap: existing.cheap + (isCheap ? reading.consumption : 0),
      peak: existing.peak + (isCheap ? 0 : reading.consumption),
      count: existing.count + 1,
    });
  }

  return Array.from(byDay.entries())
    .map(([date, data]) => ({
      date,
      totalKwh: Math.round(data.total * 100) / 100,
      cheapKwh: Math.round(data.cheap * 100) / 100,
      peakKwh: Math.round(data.peak * 100) / 100,
      readings: data.count,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Stats
export async function getStats(): Promise<{
  totalHeating: number;
  totalDHW: number;
  lastReading: string | null;
  lastWeather: string | null;
  oldestReading: string | null;
  readingCount: number;
  lastElectricity: string | null;
  electricityReadingCount: number;
}> {
  const monthly = await getAllRecords<EnergyMonthly>('energy_monthly');
  const totalHeating = monthly.reduce((sum, r) => sum + (r.heating_kwh ?? 0), 0);
  const totalDHW = monthly.reduce((sum, r) => sum + (r.dhw_kwh ?? 0), 0);

  const lastReadingStatus = await getRecord<{ key: string; value: string }>('sync_status', 'lastReading');
  const lastWeatherStatus = await getRecord<{ key: string; value: string }>('sync_status', 'lastWeather');
  const lastElectricityStatus = await getRecord<{ key: string; value: string }>('sync_status', 'lastElectricity');

  // Get the oldest reading to calculate data age
  const allReadings = await getAllRecords<Reading>('readings');
  const oldestReading = allReadings.length > 0
    ? allReadings.sort((a, b) => a.ts.localeCompare(b.ts))[0].ts
    : null;

  // Get electricity reading count
  const electricityReadings = await getAllRecords<ElectricityConsumption>('electricity_consumption');

  return {
    totalHeating: Math.round(totalHeating),
    totalDHW: Math.round(totalDHW),
    lastReading: lastReadingStatus?.value ?? null,
    lastWeather: lastWeatherStatus?.value ?? null,
    oldestReading,
    readingCount: allReadings.length,
    lastElectricity: lastElectricityStatus?.value ?? null,
    electricityReadingCount: electricityReadings.length,
  };
}

// Clear all data (for testing/reset)
export async function clearAllData(): Promise<void> {
  const db = await openDatabase();
  const storeNames = ['readings', 'energy_daily', 'energy_monthly', 'energy_2h', 'weather_hourly', 'weather_daily', 'sync_status', 'electricity_consumption'];

  for (const storeName of storeNames) {
    if (db.objectStoreNames.contains(storeName)) {
      const store = db.transaction(storeName, 'readwrite').objectStore(storeName);
      await new Promise<void>((resolve, reject) => {
        const request = store.clear();
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    }
  }
}

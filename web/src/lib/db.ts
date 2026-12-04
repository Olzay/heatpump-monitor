import Database from 'better-sqlite3';
import path from 'path';

const DB_PATH = path.join(process.cwd(), '..', 'data', 'heatpump.db');

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!db) {
    db = new Database(DB_PATH, { readonly: true });
  }
  return db;
}

export function getWriteDb(): Database.Database {
  return new Database(DB_PATH);
}

export interface MonthlyRow {
  month: string;
  heating: number | null;
  dhw: number | null;
  hdd: number | null;
  heating_per_hdd: number | null;
  avg_temp: number | null;
}

export interface DailyRow {
  date: string;
  heating: number | null;
  dhw: number | null;
  mean_outdoor_c: number | null;
  hdd: number | null;
  heating_per_hdd: number | null;
}

export interface CurrentReading {
  ts: string;
  outdoor_c: number | null;
  leaving_water_c: number | null;
  room_c: number | null;
  tank_c: number | null;
  room_setpoint: number | null;
  dhw_setpoint: number | null;
  climate_on: string | null;
  dhw_on: string | null;
  state_flags: string | null;
  error_code: string | null;
}

export interface TwoHourlyRow {
  date: string;
  slot: number;
  heating_kwh: number | null;
  dhw_kwh: number | null;
}

export interface WeatherRow {
  ts: string;
  temp_c: number | null;
  humidity: number | null;
  wind_kmh: number | null;
}

export interface ReadingHistoryRow {
  ts: string;
  outdoor_c: number | null;
  room_c: number | null;
  tank_c: number | null;
  leaving_water_c: number | null;
}

const HDD_BASE = 15.5;

function localDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMonthlyReport(): MonthlyRow[] {
  const db = getDb();

  // Check if weather_daily table exists, fall back to weather_hourly if not
  const hasWeatherDaily = db.prepare(`
    SELECT name FROM sqlite_master WHERE type='table' AND name='weather_daily'
  `).get();

  if (hasWeatherDaily) {
    // Use weather_daily table (direct daily averages from API)
    const rows = db.prepare(`
      SELECT m.month, m.heating_kwh AS heating, m.dhw_kwh AS dhw,
             ROUND(SUM(MAX(0, ${HDD_BASE} - wd.temp_mean)), 0) AS hdd,
             ROUND(m.heating_kwh / NULLIF(SUM(MAX(0, ${HDD_BASE} - wd.temp_mean)), 0), 2) AS heating_per_hdd,
             ROUND(AVG(wd.temp_mean), 1) AS avg_temp
      FROM energy_monthly m 
      LEFT JOIN weather_daily wd ON substr(wd.date, 1, 7) = m.month
      GROUP BY m.month ORDER BY m.month
    `).all() as MonthlyRow[];
    return rows;
  }

  // Fallback: calculate from hourly data
  const DM = `WITH dm AS (SELECT substr(ts,1,10) d, AVG(temp_c) mean_c, COUNT(*) n FROM weather_hourly GROUP BY 1 HAVING n >= 20)`;
  const rows = db.prepare(`${DM}
    SELECT m.month, m.heating_kwh AS heating, m.dhw_kwh AS dhw,
           ROUND(SUM(MAX(0, ${HDD_BASE} - dm.mean_c)), 0) AS hdd,
           ROUND(m.heating_kwh / NULLIF(SUM(MAX(0, ${HDD_BASE} - dm.mean_c)), 0), 2) AS heating_per_hdd,
           ROUND(AVG(dm.mean_c), 1) AS avg_temp
    FROM energy_monthly m LEFT JOIN dm ON substr(dm.d,1,7) = m.month
    GROUP BY m.month ORDER BY m.month`).all() as MonthlyRow[];

  return rows;
}

export function getDailyReport(): DailyRow[] {
  const db = getDb();
  const today = localDate();

  // Check if weather_daily table exists
  const hasWeatherDaily = db.prepare(`
    SELECT name FROM sqlite_master WHERE type='table' AND name='weather_daily'
  `).get();

  if (hasWeatherDaily) {
    // Use weather_daily table (direct daily averages from API)
    const rows = db.prepare(`
      SELECT e.date, e.heating_kwh AS heating, e.dhw_kwh AS dhw, 
             ROUND(wd.temp_mean, 1) AS mean_outdoor_c,
             ROUND(MAX(0, ${HDD_BASE} - wd.temp_mean), 1) AS hdd,
             ROUND(e.heating_kwh / NULLIF(MAX(0, ${HDD_BASE} - wd.temp_mean), 0), 2) AS heating_per_hdd
      FROM energy_daily e 
      LEFT JOIN weather_daily wd ON wd.date = e.date
      WHERE e.date < ? ORDER BY e.date DESC LIMIT 14
    `).all(today) as DailyRow[];
    return rows;
  }

  // Fallback: calculate from hourly data
  const DM = `WITH dm AS (SELECT substr(ts,1,10) d, AVG(temp_c) mean_c, COUNT(*) n FROM weather_hourly GROUP BY 1 HAVING n >= 20)`;
  const rows = db.prepare(`${DM}
    SELECT e.date, e.heating_kwh AS heating, e.dhw_kwh AS dhw, ROUND(dm.mean_c, 1) AS mean_outdoor_c,
           ROUND(MAX(0, ${HDD_BASE} - dm.mean_c), 1) AS hdd,
           ROUND(e.heating_kwh / NULLIF(MAX(0, ${HDD_BASE} - dm.mean_c), 0), 2) AS heating_per_hdd
    FROM energy_daily e LEFT JOIN dm ON dm.d = e.date
    WHERE e.date < ? ORDER BY e.date DESC LIMIT 14`).all(today) as DailyRow[];

  return rows;
}

export function getLatestReading(): CurrentReading | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT ts, outdoor_c, leaving_water_c, room_c, tank_c, 
           room_setpoint, dhw_setpoint, climate_on, dhw_on, 
           state_flags, error_code
    FROM readings 
    ORDER BY ts DESC 
    LIMIT 1
  `).get() as CurrentReading | undefined;

  return row ?? null;
}

export function getTwoHourlyData(days: number = 7): TwoHourlyRow[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT date, slot, heating_kwh, dhw_kwh
    FROM energy_2h
    WHERE date >= date('now', '-${days} days')
    ORDER BY date, slot
  `).all() as TwoHourlyRow[];

  return rows;
}

export function getWeatherHistory(days: number = 7): WeatherRow[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT ts, temp_c, humidity, wind_kmh
    FROM weather_hourly
    WHERE ts >= datetime('now', '-${days} days')
    ORDER BY ts
  `).all() as WeatherRow[];

  return rows;
}

export function getReadingHistory(hours: number = 48): ReadingHistoryRow[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT ts, outdoor_c, room_c, tank_c, leaving_water_c
    FROM readings
    WHERE ts >= datetime('now', '-${hours} hours')
    ORDER BY ts
  `).all() as ReadingHistoryRow[];

  return rows;
}

export interface DailyTempsRow {
  date: string;
  avg_outdoor: number | null;
  min_outdoor: number | null;
  max_outdoor: number | null;
  avg_flow: number | null;
  max_flow: number | null;
  avg_room: number | null;
}

export function getDailyTemps(days: number = 14): DailyTempsRow[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT 
      substr(ts, 1, 10) as date,
      ROUND(AVG(outdoor_c), 1) as avg_outdoor,
      ROUND(MIN(outdoor_c), 1) as min_outdoor,
      ROUND(MAX(outdoor_c), 1) as max_outdoor,
      ROUND(AVG(leaving_water_c), 1) as avg_flow,
      ROUND(MAX(leaving_water_c), 1) as max_flow,
      ROUND(AVG(room_c), 1) as avg_room
    FROM readings
    WHERE ts >= datetime('now', '-${days} days')
      AND outdoor_c IS NOT NULL
    GROUP BY substr(ts, 1, 10)
    ORDER BY date
  `).all() as DailyTempsRow[];

  return rows;
}

export interface HourlyTempsRow {
  ts: string;
  outdoor: number | null;
  flow: number | null;
  room: number | null;
  roomSetpoint: number | null;
}

export function getHourlyTemps(hours: number = 24): HourlyTempsRow[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT 
      ts,
      outdoor_c as outdoor,
      leaving_water_c as flow,
      room_c as room,
      room_setpoint as roomSetpoint
    FROM readings
    WHERE ts >= datetime('now', '-${hours} hours')
      AND outdoor_c IS NOT NULL
    ORDER BY ts
  `).all() as HourlyTempsRow[];

  return rows;
}

export function getStats() {
  const db = getDb();

  const totalEnergy = db.prepare(`
    SELECT 
      SUM(heating_kwh) as total_heating,
      SUM(dhw_kwh) as total_dhw
    FROM energy_monthly
  `).get() as { total_heating: number; total_dhw: number } | undefined;

  const lastSync = db.prepare(`
    SELECT MAX(ts) as last_reading FROM readings
  `).get() as { last_reading: string } | undefined;

  const lastWeather = db.prepare(`
    SELECT MAX(ts) as last_weather FROM weather_hourly
  `).get() as { last_weather: string } | undefined;

  return {
    totalHeating: totalEnergy?.total_heating ?? 0,
    totalDHW: totalEnergy?.total_dhw ?? 0,
    lastReading: lastSync?.last_reading ?? null,
    lastWeather: lastWeather?.last_weather ?? null,
  };
}

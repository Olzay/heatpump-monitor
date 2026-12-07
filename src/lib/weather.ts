// Weather data from Open-Meteo (free, no key). Local time, Europe/London.
import { localDate } from './store';
import type Database from 'better-sqlite3';

const HOURLY_VARS = 'temperature_2m,relative_humidity_2m,wind_speed_10m';
const DAILY_VARS = 'temperature_2m_mean,temperature_2m_min,temperature_2m_max';
const DAY = 86_400_000;

const shift = (iso: string, days: number): string =>
  new Date(Date.parse(iso + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);

interface HourlyRow {
  ts: string;
  temp_c: number;
  humidity: number;
  wind_kmh: number;
}

interface DailyRow {
  date: string;
  temp_mean: number;
  temp_min: number;
  temp_max: number;
}

async function fetchHourly(url: string): Promise<HourlyRow[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}: ${await res.text()}`);
  const { hourly } = await res.json();
  return hourly.time
    .map((t: string, i: number) => ({
      ts: t.slice(0, 13) + ':00',
      temp_c: hourly.temperature_2m[i],
      humidity: hourly.relative_humidity_2m[i],
      wind_kmh: hourly.wind_speed_10m[i],
    }))
    .filter((r: HourlyRow) => r.temp_c != null);
}

async function fetchDaily(url: string): Promise<DailyRow[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo daily ${res.status}: ${await res.text()}`);
  const { daily } = await res.json();
  return daily.time
    .map((date: string, i: number) => ({
      date,
      temp_mean: daily.temperature_2m_mean[i],
      temp_min: daily.temperature_2m_min[i],
      temp_max: daily.temperature_2m_max[i],
    }))
    .filter((r: DailyRow) => r.temp_mean != null);
}

function saveHourly(db: Database.Database, rows: HourlyRow[], source: string): number {
  const st = db.prepare(
    'INSERT OR REPLACE INTO weather_hourly (ts, temp_c, humidity, wind_kmh, source) VALUES (?,?,?,?,?)'
  );
  db.exec('BEGIN');
  try {
    for (const r of rows) {
      st.run(r.ts, r.temp_c, r.humidity, r.wind_kmh, source);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return rows.length;
}

function saveDaily(db: Database.Database, rows: DailyRow[], source: string): number {
  // Ensure weather_daily table exists
  db.exec(`CREATE TABLE IF NOT EXISTS weather_daily (
    date TEXT PRIMARY KEY,
    temp_mean REAL,
    temp_min REAL,
    temp_max REAL,
    source TEXT
  )`);
  const st = db.prepare(
    'INSERT OR REPLACE INTO weather_daily (date, temp_mean, temp_min, temp_max, source) VALUES (?,?,?,?,?)'
  );
  db.exec('BEGIN');
  try {
    for (const r of rows) {
      st.run(r.date, r.temp_mean, r.temp_min, r.temp_max, source);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return rows.length;
}

export async function updateWeather(
  db: Database.Database,
  lat: string | number,
  lon: string | number
): Promise<void> {
  const today = localDate();
  const firstMonth = (
    db.prepare('SELECT MIN(month) m FROM energy_monthly').get() as { m?: string } | undefined
  )?.m;
  const lastWx = (
    db.prepare('SELECT MAX(substr(ts,1,10)) d FROM weather_hourly').get() as { d?: string } | undefined
  )?.d;

  let start = firstMonth ? `${firstMonth}-01` : shift(today, -30);
  if (lastWx && lastWx > start) start = shift(lastWx, -3); // refresh the tail

  const archiveEnd = shift(today, -6); // the archive lags real time by several days

  // Fetch hourly data (for detailed charts)
  if (start <= archiveEnd) {
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${archiveEnd}&hourly=${HOURLY_VARS}&timezone=Europe%2FLondon`;
    console.log(
      `Archive hourly ${start} to ${archiveEnd}: ${saveHourly(db, await fetchHourly(url), 'archive')} hours`
    );
  }

  const hourlyUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${HOURLY_VARS}&past_days=14&forecast_days=1&timezone=Europe%2FLondon`;
  console.log(`Recent hourly: ${saveHourly(db, await fetchHourly(hourlyUrl), 'forecast')} hours`);

  // Fetch daily averages (for monthly summaries) - always from first energy month
  const dailyStart = firstMonth ? `${firstMonth}-01` : shift(today, -30);
  if (dailyStart <= archiveEnd) {
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${dailyStart}&end_date=${archiveEnd}&daily=${DAILY_VARS}&timezone=Europe%2FLondon`;
    console.log(
      `Archive daily ${dailyStart} to ${archiveEnd}: ${saveDaily(db, await fetchDaily(url), 'archive')} days`
    );
  }

  const dailyUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=${DAILY_VARS}&past_days=14&forecast_days=1&timezone=Europe%2FLondon`;
  console.log(`Recent daily: ${saveDaily(db, await fetchDaily(dailyUrl), 'forecast')} days`);
}

// Backfill all historical daily weather data for months with energy data
export async function backfillDailyWeather(
  db: Database.Database,
  lat: string | number,
  lon: string | number
): Promise<void> {
  const today = localDate();
  const firstMonth = (
    db.prepare('SELECT MIN(month) m FROM energy_monthly').get() as { m?: string } | undefined
  )?.m;

  if (!firstMonth) {
    console.log('No energy data to backfill weather for');
    return;
  }

  const start = `${firstMonth}-01`;
  const archiveEnd = shift(today, -6);

  console.log(`Backfilling daily weather from ${start} to ${archiveEnd}...`);

  // Ensure table exists
  db.exec(`CREATE TABLE IF NOT EXISTS weather_daily (
    date TEXT PRIMARY KEY,
    temp_mean REAL,
    temp_min REAL,
    temp_max REAL,
    source TEXT
  )`);

  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${archiveEnd}&daily=${DAILY_VARS}&timezone=Europe%2FLondon`;
  const days = saveDaily(db, await fetchDaily(url), 'archive');
  console.log(`Backfilled ${days} days of daily weather data`);

  // Also fetch recent
  const dailyUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=${DAILY_VARS}&past_days=14&forecast_days=1&timezone=Europe%2FLondon`;
  const recent = saveDaily(db, await fetchDaily(dailyUrl), 'forecast');
  console.log(`Added ${recent} recent days`);
}

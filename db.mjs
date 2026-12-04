// Opens the SQLite database. Uses better-sqlite3 if installed (npm install),
// otherwise falls back to Node's built-in node:sqlite (Node >= 22.5).
import { mkdirSync } from 'node:fs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS readings (
  ts TEXT PRIMARY KEY,            -- UTC ISO timestamp of the poll
  outdoor_c REAL, leaving_water_c REAL, room_c REAL, tank_c REAL,
  lwt_offset REAL, room_setpoint REAL, dhw_setpoint REAL,
  setpoint_mode TEXT, control_mode TEXT, dhw_heatup_mode TEXT,
  climate_on TEXT, dhw_on TEXT, state_flags TEXT, error_code TEXT
);
CREATE TABLE IF NOT EXISTS energy_2h (   -- 2-hour buckets (kWh, whole numbers)
  date TEXT, slot INTEGER,               -- local date, slot 0 = 00:00-02:00
  heating_kwh REAL, dhw_kwh REAL, updated TEXT,
  PRIMARY KEY (date, slot)
);
CREATE TABLE IF NOT EXISTS energy_daily (
  date TEXT PRIMARY KEY, heating_kwh REAL, dhw_kwh REAL, updated TEXT
);
CREATE TABLE IF NOT EXISTS energy_monthly (
  month TEXT PRIMARY KEY, heating_kwh REAL, dhw_kwh REAL, updated TEXT
);
CREATE TABLE IF NOT EXISTS weather_hourly (
  ts TEXT PRIMARY KEY,                   -- local time, YYYY-MM-DDTHH:00
  temp_c REAL, humidity REAL, wind_kmh REAL, source TEXT
);
`;

export async function openDb(file = 'data/heatpump.db') {
  mkdirSync('data', { recursive: true });
  let db;
  try {
    const { default: Database } = await import('better-sqlite3');
    db = new Database(file);
  } catch {
    try {
      const { DatabaseSync } = await import('node:sqlite');
      db = new DatabaseSync(file);
    } catch {
      throw new Error('No SQLite driver. Run: npm install   (or use Node >= 22.5)');
    }
  }
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

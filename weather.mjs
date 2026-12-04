// Hourly outside weather from Open-Meteo (free, no key). Local time, Europe/London.
import { localDate } from './store.mjs';

const VARS = 'temperature_2m,relative_humidity_2m,wind_speed_10m';
const DAY = 86_400_000;
const shift = (iso, days) => new Date(Date.parse(iso + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);

async function fetchHourly(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}: ${await res.text()}`);
  const { hourly } = await res.json();
  return hourly.time.map((t, i) => ({
    ts: t.slice(0, 13) + ':00',
    temp_c: hourly.temperature_2m[i], humidity: hourly.relative_humidity_2m[i], wind_kmh: hourly.wind_speed_10m[i],
  })).filter(r => r.temp_c != null);
}

function save(db, rows, source) {
  const st = db.prepare('INSERT OR REPLACE INTO weather_hourly (ts, temp_c, humidity, wind_kmh, source) VALUES (?,?,?,?,?)');
  db.exec('BEGIN');
  try { for (const r of rows) st.run(r.ts, r.temp_c, r.humidity, r.wind_kmh, source); db.exec('COMMIT'); }
  catch (e) { db.exec('ROLLBACK'); throw e; }
  return rows.length;
}

export async function updateWeather(db, lat, lon) {
  const today = localDate();
  const firstMonth = db.prepare('SELECT MIN(month) m FROM energy_monthly').get()?.m;
  const lastWx = db.prepare('SELECT MAX(substr(ts,1,10)) d FROM weather_hourly').get()?.d;
  let start = firstMonth ? `${firstMonth}-01` : shift(today, -30);
  if (lastWx && lastWx > start) start = shift(lastWx, -3);   // refresh the tail

  const archiveEnd = shift(today, -6);  // the archive lags real time by several days
  if (start <= archiveEnd) {
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${archiveEnd}&hourly=${VARS}&timezone=Europe%2FLondon`;
    console.log(`Archive ${start} to ${archiveEnd}: ${save(db, await fetchHourly(url), 'archive')} hours`);
  }
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${VARS}&past_days=14&forecast_days=1&timezone=Europe%2FLondon`;
  console.log(`Recent (model): ${save(db, await fetchHourly(url), 'forecast')} hours`);
}

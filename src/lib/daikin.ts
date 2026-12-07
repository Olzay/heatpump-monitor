// Daikin Onecta Cloud API client for Next.js
import { readFile, writeFile, mkdir } from 'fs/promises';
import path from 'path';
import Database from 'better-sqlite3';
import { storeSnapshot } from './store';
import { updateWeather, backfillDailyWeather } from './weather';

// Verify these against the Daikin Developer Portal docs.
const IDP = 'https://idp.onecta.daikineurope.com/v1/oidc';
const API = 'https://api.onecta.daikineurope.com/v1';

// Paths relative to project root
const DATA_DIR = path.join(process.cwd(), 'data');
const TOKEN_FILE = path.join(DATA_DIR, 'tokens.json');
const DB_FILE = path.join(DATA_DIR, 'heatpump.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS readings (
  ts TEXT PRIMARY KEY,
  outdoor_c REAL, leaving_water_c REAL, room_c REAL, tank_c REAL,
  lwt_offset REAL, room_setpoint REAL, dhw_setpoint REAL,
  setpoint_mode TEXT, control_mode TEXT, dhw_heatup_mode TEXT,
  climate_on TEXT, dhw_on TEXT, state_flags TEXT, error_code TEXT
);
CREATE TABLE IF NOT EXISTS energy_2h (
  date TEXT, slot INTEGER,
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
  ts TEXT PRIMARY KEY,
  temp_c REAL, humidity REAL, wind_kmh REAL, source TEXT
);
`;

interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
}

function getEnvVar(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name} in environment`);
  return value;
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
  const clientId = getEnvVar('DAIKIN_CLIENT_ID');
  const clientSecret = getEnvVar('DAIKIN_CLIENT_SECRET');

  const res = await fetch(`${IDP}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      ...params,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Token request failed ${res.status}: ${JSON.stringify(body)}`);
  }
  return body;
}

async function saveTokens(
  t: Record<string, unknown>,
  previous: Partial<Tokens> = {}
): Promise<Tokens> {
  const tokens: Tokens = {
    access_token: t.access_token as string,
    refresh_token: (t.refresh_token as string) ?? previous.refresh_token ?? '',
    expires_at: Date.now() + ((t.expires_in as number) ?? 3600) * 1000,
  };
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(TOKEN_FILE, JSON.stringify(tokens, null, 2), { mode: 0o600 });
  return tokens;
}

async function getAccessToken(): Promise<string> {
  let tokens: Tokens;
  try {
    tokens = JSON.parse(await readFile(TOKEN_FILE, 'utf8'));
  } catch {
    throw new Error('No tokens yet. Complete OAuth flow first.');
  }

  if (tokens.expires_at - 60_000 > Date.now()) {
    return tokens.access_token;
  }

  console.log('Access token expired, refreshing...');
  const t = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh_token,
  });
  return (await saveTokens(t, tokens)).access_token;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchGateway(): Promise<any[]> {
  const token = await getAccessToken();
  const res = await fetch(`${API}/gateway-devices`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  const remaining = res.headers.get('x-ratelimit-remaining-day');
  if (remaining != null) console.log(`API calls left today: ${remaining}`);

  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return res.json();
}

export function openDb(): Database.Database {
  const db = new Database(DB_FILE);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

export interface PollResult {
  success: boolean;
  summary?: string;
  warnings?: string[];
  error?: string;
}

export async function poll(): Promise<PollResult> {
  try {
    const db = openDb();
    const stamp = new Date().toISOString();

    const data = await fetchGateway();

    // Keep one raw copy per day
    const rawDir = path.join(DATA_DIR, 'raw');
    const rawFile = path.join(rawDir, `${stamp.slice(0, 10)}.json`);
    await mkdir(rawDir, { recursive: true });
    try {
      await readFile(rawFile);
    } catch {
      await writeFile(rawFile, JSON.stringify(data, null, 2));
    }

    const r = storeSnapshot(db, data);
    db.close();

    console.log(stamp, r.summary);
    for (const w of r.warnings) console.warn('  WARNING:', w);

    return { success: true, summary: r.summary, warnings: r.warnings };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Unknown error';
    console.error('Poll error:', message);
    return { success: false, error: message };
  }
}

export interface WeatherResult {
  success: boolean;
  error?: string;
}

export async function fetchWeather(): Promise<WeatherResult> {
  try {
    const db = openDb();
    // Default to central UK (Stoke-on-Trent area)
    // Users set their location via the Settings UI for browser-side features
    const lat = '52.98';
    const lon = '-2.18';

    await updateWeather(db, lat, lon);
    db.close();

    return { success: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Unknown error';
    console.error('Weather error:', message);
    return { success: false, error: message };
  }
}

export async function backfillWeather(): Promise<WeatherResult> {
  try {
    const db = openDb();
    // Default to central UK (Stoke-on-Trent area)
    const lat = '52.98';
    const lon = '-2.18';

    await backfillDailyWeather(db, lat, lon);
    db.close();

    return { success: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Unknown error';
    console.error('Backfill error:', message);
    return { success: false, error: message };
  }
}

// OAuth helpers for the auth flow
export function getAuthUrl(redirectUri: string): string {
  const clientId = getEnvVar('DAIKIN_CLIENT_ID');
  const state = Math.random().toString(36).substring(2);
  const scope = 'openid onecta:basic.integration offline_access';

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    state,
  });

  return `${IDP}/authorize?${params.toString()}`;
}

export async function exchangeCode(code: string, redirectUri: string): Promise<Tokens> {
  const t = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  });
  return saveTokens(t);
}

export async function hasValidTokens(): Promise<boolean> {
  try {
    const tokens = JSON.parse(await readFile(TOKEN_FILE, 'utf8'));
    return !!tokens.access_token && !!tokens.refresh_token;
  } catch {
    return false;
  }
}

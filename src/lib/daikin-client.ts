/**
 * Daikin API client for browser use.
 * Uses a proxy to avoid CORS issues.
 * 
 * For now, we'll use a mock mode for local development.
 * The proxy endpoint can be configured via environment variable.
 */

import {
  getCredentials,
  getTokens,
  saveTokens,
  isTokenExpired,
  type Credentials,
  type Tokens,
} from './credentials';
import { parseSnapshot, type ParsedSnapshot } from './data-parser';
import {
  saveReading,
  saveEnergyDaily,
  saveEnergyMonthly,
  saveEnergy2h,
  saveWeather,
} from './idb';
import { getLocation } from './credentials';

// API endpoints - these will go through a proxy in production
const IDP = 'https://idp.onecta.daikineurope.com/v1/oidc';
const API = 'https://api.onecta.daikineurope.com/v1';

// Proxy endpoint - will be set up later
const PROXY_URL = process.env.NEXT_PUBLIC_PROXY_URL || '/api/proxy';

// Weather API (Open-Meteo, no proxy needed - has CORS support)
const WEATHER_API = 'https://api.open-meteo.com/v1/forecast';

interface ProxyRequest {
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  credentials?: Credentials;
  tokens?: Tokens;
}

interface ProxyResponse {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
  newTokens?: Tokens;
}

/**
 * Make a request through the proxy.
 * In development/mock mode, this simulates responses.
 */
async function proxyFetch(request: ProxyRequest): Promise<ProxyResponse> {
  // For now, use the local API route as proxy
  const res = await fetch(PROXY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });

  if (!res.ok) {
    const error = await res.text();
    throw new Error(`Proxy error: ${res.status} - ${error}`);
  }

  return res.json();
}

/**
 * Exchange authorization code for tokens.
 */
export async function exchangeCodeForTokens(
  code: string,
  redirectUri: string
): Promise<Tokens> {
  const credentials = getCredentials();
  if (!credentials) throw new Error('No credentials configured');

  const response = await proxyFetch({
    url: `${IDP}/token`,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
    }).toString(),
  });

  if (response.status !== 200) {
    throw new Error(`Token exchange failed: ${JSON.stringify(response.data)}`);
  }

  const data = response.data as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };

  const tokens: Tokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };

  saveTokens(tokens);
  return tokens;
}

/**
 * Refresh the access token.
 */
export async function refreshAccessToken(): Promise<Tokens> {
  const credentials = getCredentials();
  const currentTokens = getTokens();

  if (!credentials) throw new Error('No credentials configured');
  if (!currentTokens) throw new Error('No tokens to refresh');

  const response = await proxyFetch({
    url: `${IDP}/token`,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: currentTokens.refreshToken,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
    }).toString(),
  });

  if (response.status !== 200) {
    throw new Error(`Token refresh failed: ${JSON.stringify(response.data)}`);
  }

  const data = response.data as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  const tokens: Tokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? currentTokens.refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
  };

  saveTokens(tokens);
  return tokens;
}

/**
 * Get a valid access token, refreshing if needed.
 */
export async function getValidAccessToken(): Promise<string> {
  if (isTokenExpired()) {
    const tokens = await refreshAccessToken();
    return tokens.accessToken;
  }

  const tokens = getTokens();
  if (!tokens) throw new Error('No tokens available');
  return tokens.accessToken;
}

/**
 * Fetch device data from Daikin API and store it.
 */
export async function fetchAndStoreDeviceData(): Promise<{
  success: boolean;
  summary?: string;
  warnings?: string[];
  error?: string;
  rateLimitRemaining?: string;
}> {
  try {
    const accessToken = await getValidAccessToken();

    const response = await proxyFetch({
      url: `${API}/gateway-devices`,
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (response.status !== 200) {
      return {
        success: false,
        error: `API error: ${response.status}`,
      };
    }

    const data = response.data as unknown[];
    const parsed = parseSnapshot(data);

    // Store all data
    await saveReading(parsed.reading);

    for (const record of parsed.energy.daily) {
      await saveEnergyDaily(record);
    }

    for (const record of parsed.energy.monthly) {
      await saveEnergyMonthly(record);
    }

    for (const record of parsed.energy.h2) {
      await saveEnergy2h(record);
    }

    const r = parsed.reading;
    const summary = `outdoor ${r.outdoor_c}°C, flow ${r.leaving_water_c}°C, room ${r.room_c}°C, tank ${r.tank_c}°C`;

    return {
      success: true,
      summary,
      warnings: parsed.warnings,
      rateLimitRemaining: response.headers?.['x-ratelimit-remaining-day'],
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Fetch weather data and store it.
 * Open-Meteo API has CORS support, so no proxy needed.
 */
export async function fetchAndStoreWeather(): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const location = getLocation();

    // Fetch hourly data (for detailed charts)
    const hourlyUrl = new URL(WEATHER_API);
    hourlyUrl.searchParams.set('latitude', location.latitude);
    hourlyUrl.searchParams.set('longitude', location.longitude);
    hourlyUrl.searchParams.set('hourly', 'temperature_2m,relative_humidity_2m,wind_speed_10m');
    hourlyUrl.searchParams.set('past_days', '7');
    hourlyUrl.searchParams.set('forecast_days', '1');
    hourlyUrl.searchParams.set('timezone', 'Europe/London');

    const hourlyRes = await fetch(hourlyUrl.toString());
    if (!hourlyRes.ok) {
      throw new Error(`Weather API error: ${hourlyRes.status}`);
    }

    const hourlyData = await hourlyRes.json();
    const hourly = hourlyData.hourly;

    if (!hourly?.time?.length) {
      throw new Error('No weather data in response');
    }

    // Store each hourly reading
    for (let i = 0; i < hourly.time.length; i++) {
      await saveWeather({
        ts: hourly.time[i] + ':00.000Z', // Add seconds and Z for ISO format
        temp_c: hourly.temperature_2m?.[i] ?? null,
        humidity: hourly.relative_humidity_2m?.[i] ?? null,
        wind_kmh: hourly.wind_speed_10m?.[i] ?? null,
      });
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Generate the OAuth authorization URL.
 */
export function getAuthorizationUrl(redirectUri: string): string {
  const credentials = getCredentials();
  if (!credentials) throw new Error('No credentials configured');

  // Generate state - use randomUUID if available, fallback to random string
  const state = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).substring(2) + Date.now().toString(36);
  // Store state for verification
  sessionStorage.setItem('oauth_state', state);

  const url = new URL(`${IDP}/authorize`);
  const params = {
    response_type: 'code',
    client_id: credentials.clientId,
    redirect_uri: redirectUri,
    scope: 'openid onecta:basic.integration offline_access',
    state,
  };

  url.search = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

  return url.toString();
}

/**
 * Verify OAuth state parameter.
 */
export function verifyOAuthState(state: string): boolean {
  const stored = sessionStorage.getItem('oauth_state');
  sessionStorage.removeItem('oauth_state');
  return stored === state;
}


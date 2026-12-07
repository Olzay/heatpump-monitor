/**
 * Credentials and token management using localStorage.
 * All sensitive data stays in the user's browser.
 */

const STORAGE_KEYS = {
  clientId: 'daikin_client_id',
  clientSecret: 'daikin_client_secret',
  accessToken: 'daikin_access_token',
  refreshToken: 'daikin_refresh_token',
  tokenExpiry: 'daikin_token_expiry',
  latitude: 'weather_latitude',
  longitude: 'weather_longitude',
  locationName: 'weather_location_name',
  // Octopus Energy
  octopusApiKey: 'octopus_api_key',
  octopusAccountNumber: 'octopus_account_number',
  octopusMpan: 'octopus_mpan',
  octopusMeterSerial: 'octopus_meter_serial',
  octopusPeakRate: 'octopus_peak_rate',
  octopusOffPeakRate: 'octopus_offpeak_rate',
} as const;

export interface Credentials {
  clientId: string;
  clientSecret: string;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix timestamp in ms
}

export interface Location {
  latitude: string;
  longitude: string;
  name?: string;
}

export interface OctopusCredentials {
  apiKey: string;
  accountNumber?: string;
  mpan: string;
  meterSerial: string;
  peakRate?: number;   // pence/kWh
  offPeakRate?: number; // pence/kWh
}

// Credentials
export function getCredentials(): Credentials | null {
  if (typeof window === 'undefined') return null;

  const clientId = localStorage.getItem(STORAGE_KEYS.clientId);
  const clientSecret = localStorage.getItem(STORAGE_KEYS.clientSecret);

  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function saveCredentials(credentials: Credentials): void {
  localStorage.setItem(STORAGE_KEYS.clientId, credentials.clientId);
  localStorage.setItem(STORAGE_KEYS.clientSecret, credentials.clientSecret);
}

export function clearCredentials(): void {
  localStorage.removeItem(STORAGE_KEYS.clientId);
  localStorage.removeItem(STORAGE_KEYS.clientSecret);
  clearTokens();
}

// Tokens
export function getTokens(): Tokens | null {
  if (typeof window === 'undefined') return null;

  const accessToken = localStorage.getItem(STORAGE_KEYS.accessToken);
  const refreshToken = localStorage.getItem(STORAGE_KEYS.refreshToken);
  const expiryStr = localStorage.getItem(STORAGE_KEYS.tokenExpiry);

  if (!accessToken || !refreshToken || !expiryStr) return null;

  return {
    accessToken,
    refreshToken,
    expiresAt: parseInt(expiryStr, 10),
  };
}

export function saveTokens(tokens: Tokens): void {
  localStorage.setItem(STORAGE_KEYS.accessToken, tokens.accessToken);
  localStorage.setItem(STORAGE_KEYS.refreshToken, tokens.refreshToken);
  localStorage.setItem(STORAGE_KEYS.tokenExpiry, tokens.expiresAt.toString());
}

export function clearTokens(): void {
  localStorage.removeItem(STORAGE_KEYS.accessToken);
  localStorage.removeItem(STORAGE_KEYS.refreshToken);
  localStorage.removeItem(STORAGE_KEYS.tokenExpiry);
}

export function isTokenExpired(): boolean {
  const tokens = getTokens();
  if (!tokens) return true;
  // Consider expired 60 seconds before actual expiry
  return tokens.expiresAt - 60000 < Date.now();
}

// Location for weather
export function getLocation(): Location {
  if (typeof window === 'undefined') {
    return { latitude: '53.0027', longitude: '-2.1794', name: 'Stoke-on-Trent, UK' }; // Default UK location
  }

  return {
    latitude: localStorage.getItem(STORAGE_KEYS.latitude) ?? '53.0027',
    longitude: localStorage.getItem(STORAGE_KEYS.longitude) ?? '-2.1794',
    name: localStorage.getItem(STORAGE_KEYS.locationName) ?? undefined,
  };
}

export function saveLocation(location: Location): void {
  localStorage.setItem(STORAGE_KEYS.latitude, location.latitude);
  localStorage.setItem(STORAGE_KEYS.longitude, location.longitude);
  if (location.name) {
    localStorage.setItem(STORAGE_KEYS.locationName, location.name);
  }
}

// Check if setup is complete
export function isSetupComplete(): boolean {
  const creds = getCredentials();
  const tokens = getTokens();
  return creds !== null && tokens !== null;
}

// Get setup status for UI
export function getSetupStatus(): {
  hasCredentials: boolean;
  hasTokens: boolean;
  isAuthenticated: boolean;
  hasOctopus: boolean;
} {
  const creds = getCredentials();
  const tokens = getTokens();
  const octopus = getOctopusCredentials();

  return {
    hasCredentials: creds !== null,
    hasTokens: tokens !== null,
    isAuthenticated: tokens !== null && !isTokenExpired(),
    hasOctopus: octopus !== null,
  };
}

// Octopus Energy credentials
export function getOctopusCredentials(): OctopusCredentials | null {
  if (typeof window === 'undefined') return null;

  const apiKey = localStorage.getItem(STORAGE_KEYS.octopusApiKey);
  const accountNumber = localStorage.getItem(STORAGE_KEYS.octopusAccountNumber);
  const mpan = localStorage.getItem(STORAGE_KEYS.octopusMpan);
  const meterSerial = localStorage.getItem(STORAGE_KEYS.octopusMeterSerial);
  const peakRateStr = localStorage.getItem(STORAGE_KEYS.octopusPeakRate);
  const offPeakRateStr = localStorage.getItem(STORAGE_KEYS.octopusOffPeakRate);

  if (!apiKey || !mpan || !meterSerial) return null;

  return {
    apiKey,
    accountNumber: accountNumber ?? undefined,
    mpan,
    meterSerial,
    peakRate: peakRateStr ? parseFloat(peakRateStr) : undefined,
    offPeakRate: offPeakRateStr ? parseFloat(offPeakRateStr) : undefined,
  };
}

export function saveOctopusCredentials(credentials: OctopusCredentials): void {
  localStorage.setItem(STORAGE_KEYS.octopusApiKey, credentials.apiKey);
  if (credentials.accountNumber) {
    localStorage.setItem(STORAGE_KEYS.octopusAccountNumber, credentials.accountNumber);
  } else {
    localStorage.removeItem(STORAGE_KEYS.octopusAccountNumber);
  }
  localStorage.setItem(STORAGE_KEYS.octopusMpan, credentials.mpan);
  localStorage.setItem(STORAGE_KEYS.octopusMeterSerial, credentials.meterSerial);
  if (credentials.peakRate !== undefined) {
    localStorage.setItem(STORAGE_KEYS.octopusPeakRate, credentials.peakRate.toString());
  } else {
    localStorage.removeItem(STORAGE_KEYS.octopusPeakRate);
  }
  if (credentials.offPeakRate !== undefined) {
    localStorage.setItem(STORAGE_KEYS.octopusOffPeakRate, credentials.offPeakRate.toString());
  } else {
    localStorage.removeItem(STORAGE_KEYS.octopusOffPeakRate);
  }
}

export function clearOctopusCredentials(): void {
  localStorage.removeItem(STORAGE_KEYS.octopusApiKey);
  localStorage.removeItem(STORAGE_KEYS.octopusAccountNumber);
  localStorage.removeItem(STORAGE_KEYS.octopusMpan);
  localStorage.removeItem(STORAGE_KEYS.octopusMeterSerial);
  localStorage.removeItem(STORAGE_KEYS.octopusPeakRate);
  localStorage.removeItem(STORAGE_KEYS.octopusOffPeakRate);
}

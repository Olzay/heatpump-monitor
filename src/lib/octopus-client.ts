/**
 * Octopus Energy API client for fetching electricity consumption and tariff data.
 * 
 * API Documentation: https://developer.octopus.energy/docs/api/
 * 
 * Intelligent Octopus Go tariff times (typical):
 * - Cheap rate (7p): 23:30 - 05:30 (6 hours)
 * - Peak rate (~32p): 05:30 - 23:30 (rest of day)
 * 
 * Note: Actual tariff windows may vary - we fetch the real rates from the API.
 */

import { getOctopusCredentials } from './credentials';

const API_BASE = 'https://api.octopus.energy/v1';

// Types for Octopus API responses
export interface ConsumptionReading {
  consumption: number;        // kWh
  interval_start: string;     // ISO timestamp
  interval_end: string;       // ISO timestamp
}

export interface TariffRate {
  value_exc_vat: number;      // pence per kWh (excl VAT)
  value_inc_vat: number;      // pence per kWh (incl VAT)
  valid_from: string;         // ISO timestamp
  valid_to: string | null;    // ISO timestamp or null if ongoing
}

export interface ConsumptionResponse {
  count: number;
  next: string | null;
  previous: string | null;
  results: ConsumptionReading[];
}

export interface TariffRatesResponse {
  count: number;
  next: string | null;
  previous: string | null;
  results: TariffRate[];
}

export interface Agreement {
  tariff_code: string;
  valid_from: string;
  valid_to: string | null;
}

export interface MeterPoint {
  mpan: string;
  meters: Array<{
    serial_number: string;
  }>;
  agreements: Agreement[];
  is_export?: boolean;
}

export interface AccountInfo {
  number: string;
  properties: Array<{
    electricity_meter_points: MeterPoint[];
  }>;
}

export interface CurrentRates {
  peakRate: number;
  offPeakRate: number;
  tariffCode: string;
}

export interface AccountDetails {
  mpan: string;
  meterSerial: string;
  tariffCode: string;
  peakRate: number;
  offPeakRate: number;
}

// Helper to create Basic auth header
function getAuthHeader(apiKey: string): string {
  // Octopus uses API key as username with empty password
  return 'Basic ' + btoa(apiKey + ':');
}

// Fetch wrapper with auth
async function octopusFetch<T>(endpoint: string, apiKey: string): Promise<T> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    headers: {
      'Authorization': getAuthHeader(apiKey),
      'Accept': 'application/json',
    },
  });

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Invalid Octopus API key');
    }
    if (response.status === 404) {
      throw new Error('Meter or tariff not found - check MPAN and serial number');
    }
    throw new Error(`Octopus API error: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * Fetch account details including tariff info.
 */
export async function getAccountInfo(apiKey: string, accountNumber: string): Promise<AccountInfo> {
  return octopusFetch<AccountInfo>(`/accounts/${accountNumber}/`, apiKey);
}

/**
 * Extract MPAN, meter serial, and tariff from account info.
 * Returns the first electricity meter point that is not an export meter.
 */
export function extractMeterInfo(accountInfo: AccountInfo): {
  mpan: string;
  meterSerial: string;
  tariffCode: string;
} | null {
  const now = new Date();

  for (const property of accountInfo.properties) {
    for (const meterPoint of property.electricity_meter_points) {
      // Skip export meters
      if (meterPoint.is_export) continue;

      // Find the current agreement (valid_to is null or in the future)
      const currentAgreement = meterPoint.agreements.find(agreement => {
        const validFrom = new Date(agreement.valid_from);
        const validTo = agreement.valid_to ? new Date(agreement.valid_to) : null;
        return validFrom <= now && (validTo === null || validTo > now);
      });

      if (!currentAgreement) continue;

      // Get the first meter's serial number
      const meterSerial = meterPoint.meters[0]?.serial_number;
      if (!meterSerial) continue;

      return {
        mpan: meterPoint.mpan,
        meterSerial,
        tariffCode: currentAgreement.tariff_code,
      };
    }
  }

  return null;
}

/**
 * Fetch all account details: MPAN, meter serial, tariff, and rates.
 * This is the main function to call when setting up Octopus integration.
 */
export async function fetchAccountDetails(
  apiKey: string,
  accountNumber: string
): Promise<AccountDetails | null> {
  try {
    console.log('[Octopus] Fetching account info for:', accountNumber);
    const accountInfo = await getAccountInfo(apiKey, accountNumber);

    const meterInfo = extractMeterInfo(accountInfo);
    if (!meterInfo) {
      console.error('[Octopus] No electricity meter found in account');
      return null;
    }

    console.log('[Octopus] Found meter:', meterInfo);

    // Now fetch the rates
    const rates = await getTariffRates(apiKey, meterInfo.tariffCode);
    if (rates.length === 0) {
      console.error('[Octopus] No rates returned from API');
      return null;
    }

    console.log('[Octopus] Rates from API:', rates);

    // Sort rates by value to find peak and off-peak
    const sortedRates = [...rates].sort((a, b) => a.value_inc_vat - b.value_inc_vat);

    let peakRate: number;
    let offPeakRate: number;

    if (sortedRates.length >= 2) {
      offPeakRate = sortedRates[0].value_inc_vat;
      peakRate = sortedRates[sortedRates.length - 1].value_inc_vat;
    } else {
      // Single rate tariff
      offPeakRate = sortedRates[0].value_inc_vat;
      peakRate = sortedRates[0].value_inc_vat;
    }

    return {
      mpan: meterInfo.mpan,
      meterSerial: meterInfo.meterSerial,
      tariffCode: meterInfo.tariffCode,
      peakRate,
      offPeakRate,
    };
  } catch (e) {
    console.error('[Octopus] Failed to fetch account details:', e);
    throw e;
  }
}

/**
 * Get the current tariff code for a given MPAN from account info.
 */
export function getCurrentTariffCode(accountInfo: AccountInfo, mpan: string): string | null {
  const now = new Date();

  for (const property of accountInfo.properties) {
    for (const meterPoint of property.electricity_meter_points) {
      if (meterPoint.mpan === mpan) {
        // Find the current agreement (valid_to is null or in the future)
        const currentAgreement = meterPoint.agreements.find(agreement => {
          const validFrom = new Date(agreement.valid_from);
          const validTo = agreement.valid_to ? new Date(agreement.valid_to) : null;
          return validFrom <= now && (validTo === null || validTo > now);
        });

        return currentAgreement?.tariff_code ?? null;
      }
    }
  }

  return null;
}

/**
 * Extract product code from tariff code.
 * e.g., "E-1R-INTELLI-VAR-22-10-14-A" -> "INTELLI-VAR-22-10-14"
 */
function extractProductCode(tariffCode: string): string {
  // Tariff code format: E-1R-<PRODUCT>-<REGION>
  // Remove the prefix (E-1R- or E-2R-) and the suffix (-A, -B, etc.)
  const parts = tariffCode.split('-');
  if (parts.length < 4) {
    console.log('[Octopus] Tariff code too short, using as-is:', tariffCode);
    return tariffCode;
  }

  // Skip first two parts (E, 1R) and last part (region letter)
  const productParts = parts.slice(2, -1);
  const productCode = productParts.join('-');
  console.log('[Octopus] Extracted product code:', productCode, 'from tariff:', tariffCode);
  return productCode;
}

/**
 * Check if tariff is an Intelligent Octopus Go (four-rate EV) tariff.
 */
function isIntelligentOctopusGo(tariffCode: string): boolean {
  return tariffCode.includes('IOG') || tariffCode.includes('INTELLI');
}

/**
 * Extract region letter from tariff code (last character).
 */
function extractRegion(tariffCode: string): string {
  return tariffCode.slice(-1);
}

/**
 * Fetch tariff rates from the API.
 * For IOG tariffs, fetches from the product endpoint directly.
 */
export async function getTariffRates(
  apiKey: string,
  tariffCode: string
): Promise<TariffRate[]> {
  const productCode = extractProductCode(tariffCode);

  // For Intelligent Octopus Go, the rates are embedded in the product info
  if (isIntelligentOctopusGo(tariffCode)) {
    console.log('[Octopus] IOG tariff detected, fetching product info...');
    const productEndpoint = `/products/${productCode}/`;

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const product = await octopusFetch<any>(productEndpoint, apiKey);
      const region = `_${extractRegion(tariffCode)}`;

      const fourRateTariffs = product.four_rate_ev_electricity_tariffs;
      if (fourRateTariffs && fourRateTariffs[region]) {
        const regionData = fourRateTariffs[region].direct_debit_monthly;
        if (regionData) {
          console.log('[Octopus] Found IOG rates for region', region);
          // Create synthetic rate entries from the product data
          const rates: TariffRate[] = [
            {
              value_exc_vat: regionData.day_unit_rate_exc_vat,
              value_inc_vat: regionData.day_unit_rate_inc_vat,
              valid_from: new Date().toISOString(),
              valid_to: null,
            },
            {
              value_exc_vat: regionData.night_unit_rate_exc_vat,
              value_inc_vat: regionData.night_unit_rate_inc_vat,
              valid_from: new Date().toISOString(),
              valid_to: null,
            },
          ];
          return rates;
        }
      }
      console.error('[Octopus] Could not find IOG rates for region', region);
    } catch (e) {
      console.error('[Octopus] Failed to fetch IOG product info:', e);
    }
    return [];
  }

  // Standard tariff - fetch from rates endpoint
  const periodFrom = new Date();
  periodFrom.setHours(periodFrom.getHours() - 24);

  const periodTo = new Date();
  periodTo.setHours(periodTo.getHours() + 24);

  const endpoint = `/products/${productCode}/electricity-tariffs/${tariffCode}/standard-unit-rates/?period_from=${periodFrom.toISOString()}&period_to=${periodTo.toISOString()}`;

  console.log('[Octopus] Fetching rates from:', endpoint);

  try {
    const data = await octopusFetch<TariffRatesResponse>(endpoint, apiKey);
    console.log('[Octopus] Got', data.results.length, 'rate entries');
    return data.results;
  } catch (e) {
    console.error('[Octopus] Failed to fetch rates, trying without period filter...');
    // Try without date filter - some tariffs don't have rates for all periods
    try {
      const fallbackEndpoint = `/products/${productCode}/electricity-tariffs/${tariffCode}/standard-unit-rates/`;
      console.log('[Octopus] Fallback endpoint:', fallbackEndpoint);
      const data = await octopusFetch<TariffRatesResponse>(fallbackEndpoint, apiKey);
      console.log('[Octopus] Fallback got', data.results.length, 'rate entries');
      return data.results;
    } catch (e2) {
      console.error('[Octopus] Fallback also failed:', e2);
      throw e;
    }
  }
}

/**
 * Get current peak and off-peak rates from the API.
 * Returns null if unable to fetch.
 */
export async function fetchCurrentRates(
  apiKey: string,
  accountNumber: string,
  mpan: string
): Promise<CurrentRates | null> {
  try {
    console.log('[Octopus] Fetching account info for:', accountNumber);
    const accountInfo = await getAccountInfo(apiKey, accountNumber);

    const tariffCode = getCurrentTariffCode(accountInfo, mpan);
    if (!tariffCode) {
      console.error('[Octopus] No current tariff found for MPAN:', mpan);
      return null;
    }

    console.log('[Octopus] Found tariff code:', tariffCode);

    const rates = await getTariffRates(apiKey, tariffCode);
    if (rates.length === 0) {
      console.error('[Octopus] No rates returned from API');
      return null;
    }

    console.log('[Octopus] Rates from API:', rates);

    // Sort rates by value to find peak and off-peak
    // For time-of-use tariffs, there will typically be 2 rates
    const sortedRates = [...rates].sort((a, b) => a.value_inc_vat - b.value_inc_vat);

    if (sortedRates.length >= 2) {
      return {
        offPeakRate: sortedRates[0].value_inc_vat,
        peakRate: sortedRates[sortedRates.length - 1].value_inc_vat,
        tariffCode,
      };
    } else if (sortedRates.length === 1) {
      // Single rate tariff
      return {
        offPeakRate: sortedRates[0].value_inc_vat,
        peakRate: sortedRates[0].value_inc_vat,
        tariffCode,
      };
    }

    return null;
  } catch (e) {
    console.error('[Octopus] Failed to fetch rates:', e);
    return null;
  }
}

/**
 * Fetch electricity consumption for a date range.
 * Returns half-hourly readings.
 * 
 * @param periodFrom - Start date (ISO string or Date)
 * @param periodTo - End date (ISO string or Date)
 * @param pageSize - Number of results per page (max 25000)
 */
export async function getConsumption(
  periodFrom?: Date,
  periodTo?: Date,
  pageSize: number = 2000
): Promise<ConsumptionReading[]> {
  const creds = getOctopusCredentials();
  if (!creds) {
    throw new Error('Octopus credentials not configured');
  }

  const { apiKey, mpan, meterSerial } = creds;

  let endpoint = `/electricity-meter-points/${mpan}/meters/${meterSerial}/consumption/?page_size=${pageSize}&order_by=period`;

  if (periodFrom) {
    endpoint += `&period_from=${periodFrom.toISOString()}`;
  }
  if (periodTo) {
    endpoint += `&period_to=${periodTo.toISOString()}`;
  }

  const data = await octopusFetch<ConsumptionResponse>(endpoint, apiKey);

  // The API returns in ascending order when we use order_by=period
  return data.results;
}

/**
 * Fetch the last N days of consumption.
 */
export async function getRecentConsumption(days: number = 7): Promise<ConsumptionReading[]> {
  const periodFrom = new Date();
  periodFrom.setDate(periodFrom.getDate() - days);
  periodFrom.setHours(0, 0, 0, 0);

  return getConsumption(periodFrom);
}

/**
 * Test the connection with provided credentials.
 */
export async function testConnection(
  apiKey: string,
  mpan: string,
  meterSerial: string
): Promise<{ success: boolean; error?: string; latestReading?: ConsumptionReading }> {
  try {
    // Try to fetch just one recent reading
    const endpoint = `/electricity-meter-points/${mpan}/meters/${meterSerial}/consumption/?page_size=1`;
    const data = await octopusFetch<ConsumptionResponse>(endpoint, apiKey);

    return {
      success: true,
      latestReading: data.results[0],
    };
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : 'Connection failed',
    };
  }
}

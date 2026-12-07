/**
 * Client-side report generation using IndexedDB data.
 * Mirrors the structure of the server-side /api/report endpoint.
 */

import {
  getLatestReading,
  getReadingHistory,
  getEnergyDaily,
  getEnergyMonthly,
  getHourlyTemps,
  getDailyTemps,
  getStats,
  getWeatherHistory,
  type Reading,
  type EnergyDaily,
  type EnergyMonthly,
  type WeatherHourly,
} from './idb';
import { getLocation } from './credentials';

const HDD_BASE = 15.5;

export interface ReportData {
  monthly: Array<{
    month: string;
    heating: number | null;
    dhw: number | null;
    hdd: number | null;
    heating_per_hdd: number | null;
    avg_temp: number | null;
  }>;
  daily: Array<{
    date: string;
    heating: number | null;
    dhw: number | null;
    mean_outdoor_c: number | null;
    hdd: number | null;
    heating_per_hdd: number | null;
  }>;
  current: {
    ts: string;
    outdoor_c: number | null;
    leaving_water_c: number | null;
    room_c: number | null;
    tank_c: number | null;
    room_setpoint: number | null;
    dhw_setpoint: number | null;
    climate_on: string | null;
    dhw_on: string | null;
  } | null;
  readings: Array<{
    ts: string;
    outdoor_c: number | null;
    room_c: number | null;
    tank_c: number | null;
    leaving_water_c: number | null;
  }>;
  dailyTemps: Array<{
    date: string;
    avg_outdoor: number | null;
    min_outdoor: number | null;
    max_outdoor: number | null;
    avg_flow: number | null;
    max_flow: number | null;
    avg_room: number | null;
  }>;
  hourlyTemps: Array<{
    ts: string;
    outdoor: number | null;
    flow: number | null;
    room: number | null;
    roomSetpoint: number | null;
  }>;
  stats: {
    totalHeating: number;
    totalDHW: number;
    lastReading: string | null;
    lastWeather: string | null;
    oldestReading: string | null;
    readingCount: number;
    lastElectricity?: string | null;
    electricityReadingCount?: number;
  };
}

function localDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Fetch daily weather data from Open-Meteo for a date range.
 * Returns a map of date -> mean temperature.
 */
async function fetchWeatherForRange(startDate: string, endDate: string): Promise<Map<string, number>> {
  const location = getLocation();
  const result = new Map<string, number>();

  try {
    // Use archive API for historical data, forecast API for recent
    const today = new Date();
    const archiveEnd = new Date(today);
    archiveEnd.setDate(archiveEnd.getDate() - 7); // Archive lags by ~7 days

    const start = new Date(startDate);
    const end = new Date(endDate);

    // Fetch from archive API if needed
    if (start < archiveEnd) {
      const archiveEndStr = end < archiveEnd
        ? endDate
        : archiveEnd.toISOString().slice(0, 10);

      const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${location.latitude}&longitude=${location.longitude}&start_date=${startDate}&end_date=${archiveEndStr}&daily=temperature_2m_mean&timezone=Europe/London`;

      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.daily?.time) {
          for (let i = 0; i < data.daily.time.length; i++) {
            const temp = data.daily.temperature_2m_mean?.[i];
            if (temp != null) {
              result.set(data.daily.time[i], temp);
            }
          }
        }
      }
    }

    // Fetch from forecast API for recent days
    if (end >= archiveEnd) {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${location.latitude}&longitude=${location.longitude}&daily=temperature_2m_mean&past_days=14&forecast_days=1&timezone=Europe/London`;

      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.daily?.time) {
          for (let i = 0; i < data.daily.time.length; i++) {
            const temp = data.daily.temperature_2m_mean?.[i];
            if (temp != null) {
              result.set(data.daily.time[i], temp);
            }
          }
        }
      }
    }
  } catch (e) {
    console.error('Failed to fetch weather data:', e);
  }

  return result;
}

export async function generateReport(): Promise<ReportData> {
  const [
    latestReading,
    readings,
    energyDaily,
    energyMonthly,
    hourlyTemps,
    dailyTemps,
    stats,
    weather,
  ] = await Promise.all([
    getLatestReading(),
    getReadingHistory(48),
    getEnergyDaily(14),
    getEnergyMonthly(),
    getHourlyTemps(48),
    getDailyTemps(14),
    getStats(),
    getWeatherHistory(14),
  ]);

  // Calculate date range needed for weather data
  const months = energyMonthly.map(e => e.month).sort();
  const startDate = months.length > 0 ? `${months[0]}-01` : localDate();
  const endDate = localDate();

  // Fetch weather data for the full range we need
  const weatherData = await fetchWeatherForRange(startDate, endDate);

  // Build daily report with HDD calculations
  const today = localDate();
  const daily = energyDaily
    .filter(e => e.date < today)
    .slice(0, 14)
    .map(e => {
      const meanOutdoor = weatherData.get(e.date);
      const hdd = meanOutdoor !== undefined ? Math.max(0, HDD_BASE - meanOutdoor) : null;
      const heatingPerHdd = hdd && hdd > 0 && e.heating_kwh
        ? Math.round((e.heating_kwh / hdd) * 100) / 100
        : null;

      return {
        date: e.date,
        heating: e.heating_kwh,
        dhw: e.dhw_kwh,
        mean_outdoor_c: meanOutdoor !== undefined ? Math.round(meanOutdoor * 10) / 10 : null,
        hdd: hdd !== null ? Math.round(hdd * 10) / 10 : null,
        heating_per_hdd: heatingPerHdd,
      };
    });

  // Build monthly report with HDD calculations
  const monthly = energyMonthly.map(e => {
    // Sum HDD and collect temps for all days in this month
    let monthHdd = 0;
    const monthTemps: number[] = [];
    for (const [date, meanTemp] of weatherData) {
      if (date.startsWith(e.month)) {
        monthHdd += Math.max(0, HDD_BASE - meanTemp);
        monthTemps.push(meanTemp);
      }
    }

    const heatingPerHdd = monthHdd > 0 && e.heating_kwh
      ? Math.round((e.heating_kwh / monthHdd) * 100) / 100
      : null;

    const avgTemp = monthTemps.length > 0
      ? Math.round((monthTemps.reduce((a, b) => a + b, 0) / monthTemps.length) * 10) / 10
      : null;

    return {
      month: e.month,
      heating: e.heating_kwh,
      dhw: e.dhw_kwh,
      hdd: monthHdd > 0 ? Math.round(monthHdd) : null,
      heating_per_hdd: heatingPerHdd,
      avg_temp: avgTemp,
    };
  });

  // Format current reading
  const current = latestReading ? {
    ts: latestReading.ts,
    outdoor_c: latestReading.outdoor_c,
    leaving_water_c: latestReading.leaving_water_c,
    room_c: latestReading.room_c,
    tank_c: latestReading.tank_c,
    room_setpoint: latestReading.room_setpoint,
    dhw_setpoint: latestReading.dhw_setpoint,
    climate_on: latestReading.climate_on,
    dhw_on: latestReading.dhw_on,
  } : null;

  // Format readings for chart
  const readingsForChart = readings.map(r => ({
    ts: r.ts,
    outdoor_c: r.outdoor_c,
    room_c: r.room_c,
    tank_c: r.tank_c,
    leaving_water_c: r.leaving_water_c,
  }));

  return {
    monthly,
    daily,
    current,
    readings: readingsForChart,
    dailyTemps,
    hourlyTemps,
    stats,
  };
}

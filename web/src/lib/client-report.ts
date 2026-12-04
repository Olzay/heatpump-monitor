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

const HDD_BASE = 15.5;

export interface ReportData {
  monthly: Array<{
    month: string;
    heating: number | null;
    dhw: number | null;
    hdd: number | null;
    heating_per_hdd: number | null;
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

  // Calculate mean outdoor temp per day from weather data
  const weatherByDate = new Map<string, number[]>();
  for (const w of weather) {
    if (w.temp_c === null) continue;
    const date = w.ts.slice(0, 10);
    if (!weatherByDate.has(date)) weatherByDate.set(date, []);
    weatherByDate.get(date)!.push(w.temp_c);
  }

  const meanTempByDate = new Map<string, number>();
  for (const [date, temps] of weatherByDate) {
    if (temps.length >= 20) {
      meanTempByDate.set(date, temps.reduce((a, b) => a + b, 0) / temps.length);
    }
  }

  // Build daily report with HDD calculations
  const today = localDate();
  const daily = energyDaily
    .filter(e => e.date < today)
    .slice(0, 14)
    .map(e => {
      const meanOutdoor = meanTempByDate.get(e.date);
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
    // Sum HDD for all days in this month
    let monthHdd = 0;
    for (const [date, meanTemp] of meanTempByDate) {
      if (date.startsWith(e.month)) {
        monthHdd += Math.max(0, HDD_BASE - meanTemp);
      }
    }

    const heatingPerHdd = monthHdd > 0 && e.heating_kwh
      ? Math.round((e.heating_kwh / monthHdd) * 100) / 100
      : null;

    return {
      month: e.month,
      heating: e.heating_kwh,
      dhw: e.dhw_kwh,
      hdd: monthHdd > 0 ? Math.round(monthHdd) : null,
      heating_per_hdd: heatingPerHdd,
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

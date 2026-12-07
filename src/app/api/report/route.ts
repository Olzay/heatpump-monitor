import { NextResponse } from 'next/server';
import {
  getMonthlyReport,
  getDailyReport,
  getLatestReading,
  getTwoHourlyData,
  getWeatherHistory,
  getReadingHistory,
  getDailyTemps,
  getHourlyTemps,
  getStats,
} from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const monthly = getMonthlyReport();
    const daily = getDailyReport();
    const current = getLatestReading();
    const hourly = getTwoHourlyData(7);
    const weather = getWeatherHistory(7);
    const readings = getReadingHistory(48);
    const dailyTemps = getDailyTemps(14);
    const hourlyTemps = getHourlyTemps(48);
    const stats = getStats();

    return NextResponse.json({
      monthly,
      daily,
      current,
      hourly,
      weather,
      readings,
      dailyTemps,
      hourlyTemps,
      stats,
    });
  } catch (error) {
    console.error('Error fetching report:', error);
    return NextResponse.json(
      { error: 'Failed to fetch report data' },
      { status: 500 }
    );
  }
}

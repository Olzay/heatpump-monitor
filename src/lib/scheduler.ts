import cron from 'node-cron';
import { poll, fetchWeather } from './daikin';

let isSchedulerStarted = false;

async function runPoll() {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] Running Daikin poll...`);
  try {
    const result = await poll();
    if (result.success) {
      console.log(`[poll] ${result.summary}`);
      if (result.warnings?.length) {
        result.warnings.forEach((w) => console.warn(`[poll warning] ${w}`));
      }
    } else {
      console.error(`[poll error] ${result.error}`);
    }
  } catch (error) {
    console.error(`[${timestamp}] Poll failed:`, error);
  }
}

async function runWeather() {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] Fetching weather data...`);
  try {
    const result = await fetchWeather();
    if (result.success) {
      console.log(`[weather] Success`);
    } else {
      console.error(`[weather error] ${result.error}`);
    }
  } catch (error) {
    console.error(`[${timestamp}] Weather fetch failed:`, error);
  }
}

export function startScheduler() {
  if (isSchedulerStarted) {
    return;
  }
  isSchedulerStarted = true;

  console.log('🕐 Starting Daikin scheduler...');

  // Poll every 15 minutes
  cron.schedule('*/15 * * * *', () => {
    runPoll();
  });

  // Fetch weather every hour at minute 5
  cron.schedule('5 * * * *', () => {
    runWeather();
  });

  // Run immediately on startup
  console.log('📡 Running initial poll...');
  runPoll();
  runWeather();

  console.log('✅ Scheduler started: poll every 15 min, weather every hour');
}

import cron from 'node-cron';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';

const execAsync = promisify(exec);

const PROJECT_ROOT = path.join(process.cwd(), '..');

// Load environment variables from parent directory's .env
function loadEnv() {
  const envPath = path.join(PROJECT_ROOT, '.env');
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    const lines = envContent.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const [key, ...valueParts] = trimmed.split('=');
        if (key && valueParts.length > 0) {
          const value = valueParts.join('=');
          process.env[key] = value;
        }
      }
    }
  }
}

async function runPoll() {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] Running Daikin poll...`);
  try {
    const { stdout, stderr } = await execAsync(`node daikin.mjs poll`, {
      cwd: PROJECT_ROOT,
      env: { ...process.env },
    });
    if (stdout) console.log(`[poll] ${stdout.trim()}`);
    if (stderr) console.error(`[poll error] ${stderr.trim()}`);
  } catch (error) {
    console.error(`[${timestamp}] Poll failed:`, error);
  }
}

async function runWeather() {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] Fetching weather data...`);
  try {
    const { stdout, stderr } = await execAsync(`node daikin.mjs weather`, {
      cwd: PROJECT_ROOT,
      env: { ...process.env },
    });
    if (stdout) console.log(`[weather] ${stdout.trim()}`);
    if (stderr) console.error(`[weather error] ${stderr.trim()}`);
  } catch (error) {
    console.error(`[${timestamp}] Weather fetch failed:`, error);
  }
}

let isSchedulerStarted = false;

export function startScheduler() {
  if (isSchedulerStarted) {
    return;
  }
  isSchedulerStarted = true;

  // Load .env from parent directory
  loadEnv();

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

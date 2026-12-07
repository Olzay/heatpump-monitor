# Daikin Heat Pump Monitor

A monitoring dashboard for Daikin Altherma heat pumps with Octopus Energy integration. Track your heat pump's performance, electricity costs, and get efficiency insights.

## Features

### 🌡️ Real-Time Monitoring

- **Current temperatures**: Outdoor, room, flow (leaving water), and hot water tank
- **System status**: Heating and hot water on/off indicators
- **Setpoints**: Room and DHW target temperatures

### 📊 Energy Tracking

- **Daily & monthly energy consumption** from Daikin API
- **Heating vs DHW breakdown**
- **Historical trends**

### ⚡ Octopus Energy Integration

- **Auto-fetch account details** from API key and account number
- **Real-time tariff rates** from your actual tariff (e.g., Intelligent Octopus Go)
- **Peak vs off-peak usage analysis** (23:30-05:30 cheap rate hours)
- **Cost calculations** based on your actual rates

### 💡 Efficiency Insights

- **Estimated COP** based on flow and outdoor temperatures
- **Off-peak usage score**
- **kWh per Heating Degree Day** (HDD base 15.5°C)
- **Smart tips** to improve efficiency

## Prerequisites

- **Daikin Altherma heat pump** with Daikin Cloud connectivity
- **Daikin Developer Account** - [Register here](https://developer.cloud.daikineurope.com/)
- **Octopus Energy account** (optional)
- **Node.js 20+**

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

Required variables:

- `DAIKIN_CLIENT_ID` - From Daikin Developer Portal
- `DAIKIN_CLIENT_SECRET` - From Daikin Developer Portal
- `REDIRECT_URI` - OAuth callback URL (e.g., `http://localhost:3000/auth/callback`)
- `LATITUDE` / `LONGITUDE` - Your location for weather data

### 3. Daikin API Setup

1. Go to [Daikin Developer Portal](https://developer.cloud.daikineurope.com/)
2. Create a new application
3. Add redirect URI: `http://localhost:3000/auth/callback`
4. Note your Client ID and Client Secret

### 4. Run Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

### 5. Authenticate

1. Click the **Settings** icon in the header
2. Click **Authenticate with Daikin**
3. Authorize access to your heat pump data

## Architecture

```
├── data/                    # SQLite database and raw API responses
│   ├── heatpump.db         # Main database
│   └── raw/                # Daily API response backups
├── src/
│   ├── app/                # Next.js App Router
│   │   ├── api/            # API routes
│   │   │   ├── proxy/      # Daikin API proxy
│   │   │   ├── report/     # Dashboard data endpoint
│   │   │   └── sync/       # Data sync endpoints (poll, weather)
│   │   └── auth/callback/  # OAuth callback handler
│   ├── components/
│   │   ├── Dashboard.tsx
│   │   ├── ElectricityCosts.tsx
│   │   ├── EfficiencyInsights.tsx
│   │   └── Settings.tsx
│   └── lib/
│       ├── daikin.ts       # Daikin API client & polling
│       ├── store.ts        # Data parsing & storage
│       ├── weather.ts      # Open-Meteo weather client
│       ├── db.ts           # SQLite queries
│       └── scheduler.ts    # Cron-based polling
```

## Data Collection

The app automatically:

- **Polls Daikin API** every 15 minutes for readings and energy data
- **Fetches weather data** hourly from Open-Meteo
- **Stores everything** in a local SQLite database

The scheduler starts automatically with the Next.js server via `instrumentation.ts`.

## Database Schema

- `readings` - Temperature readings and system state (per poll)
- `energy_2h` - 2-hour energy buckets
- `energy_daily` - Daily energy totals
- `energy_monthly` - Monthly energy totals
- `weather_hourly` - Hourly weather data
- `weather_daily` - Daily weather averages

## Deployment

### Vercel

The app can be deployed to Vercel, but note:

- Vercel serverless functions have execution limits
- For reliable background polling, consider a separate scheduler (cron job, etc.)

### Self-Hosted (Recommended)

```bash
npm run build
npm start
```

This runs the full Next.js server with the built-in scheduler.

## Privacy

- All data is stored locally in SQLite
- Direct API calls to Daikin and Open-Meteo
- No analytics or tracking

## License

MIT

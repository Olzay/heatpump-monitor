# Daikin Heat Pump Monitor

A browser-based monitoring dashboard for Daikin Altherma heat pumps with Octopus Energy integration. Track your heat pump's performance, electricity costs, and get efficiency insights to optimize your home heating.

![Dashboard Preview](https://via.placeholder.com/800x400?text=Dashboard+Preview)

## Features

### 🌡️ Real-Time Monitoring

- **Current temperatures**: Outdoor, room, flow (leaving water), and hot water tank
- **System status**: Heating and hot water on/off indicators
- **Setpoints**: Room and DHW target temperatures

### 📊 Energy Tracking

- **Daily & monthly energy consumption** from Daikin API
- **Heating vs DHW breakdown** - see where your energy goes
- **Historical trends** - track usage patterns over time

### ⚡ Octopus Energy Integration

- **Auto-fetch account details** - just enter API key and account number
- **Real-time tariff rates** from your actual tariff (e.g., Intelligent Octopus Go)
- **Peak vs off-peak usage analysis** - see how much you use during cheap rate hours (23:30-05:30)
- **Cost calculations** based on your actual rates
- **Time period views** - Week, Month, Year

### 💡 Efficiency Insights

- **Estimated COP** (Coefficient of Performance) based on flow and outdoor temperatures
- **Off-peak usage score** - percentage of electricity used during cheap rate
- **kWh per Heating Degree Day** - measure your home's insulation efficiency
- **Smart tips** - actionable advice to improve efficiency
- **Potential savings calculator** - see how much you could save by shifting usage

### 📈 Heating Curve Analysis

- **Flow temperature vs outdoor temperature** correlation
- **Hourly, daily, and weekly views**
- **COP trends over time**

## Prerequisites

- **Daikin Altherma heat pump** with Daikin Cloud connectivity
- **Daikin Developer Account** - [Register here](https://developer.cloud.daikineurope.com/)
- **Octopus Energy account** (optional, for electricity cost tracking)
- **Node.js 18+**

## Setup

### 1. Clone and Install

```bash
git clone https://github.com/yourusername/daikin-energy.git
cd daikin-energy/web
npm install
```

### 2. Daikin API Credentials

1. Go to [Daikin Developer Portal](https://developer.cloud.daikineurope.com/)
2. Create a new application
3. Add the redirect URI: `http://localhost:3000/auth/callback`
4. Note your **Client ID** and **Client Secret**

### 3. Run the Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Configure in the App

1. Click the **Settings** icon (gear) in the header
2. Enter your Daikin **Client ID** and **Client Secret**
3. Click **Save Credentials**, then **Authenticate with Daikin**
4. Authorize access to your heat pump data

### 5. Octopus Energy Setup (Optional)

1. Get your API key from [Octopus Developer Dashboard](https://octopus.energy/dashboard/new/accounts/personal-details/api-access)
2. Find your account number (e.g., `A-1234ABCD`) at the top of your Octopus dashboard
3. In Settings → Octopus Energy:
   - Enter your **API Key**
   - Enter your **Account Number**
   - Click **Fetch Account Details** - this auto-fills your MPAN, meter serial, and current tariff rates

## Architecture

```
web/
├── src/
│   ├── app/                    # Next.js App Router
│   │   ├── api/                # API routes
│   │   │   ├── proxy/          # Daikin API proxy
│   │   │   ├── report/         # Dashboard data endpoint
│   │   │   └── sync/           # Data sync endpoints
│   │   └── auth/callback/      # OAuth callback handler
│   ├── components/
│   │   ├── Dashboard.tsx       # Main dashboard UI
│   │   ├── ElectricityCosts.tsx # Octopus energy tracking
│   │   ├── EfficiencyInsights.tsx # Smart tips & scores
│   │   └── Settings.tsx        # Configuration modal
│   └── lib/
│       ├── credentials.ts      # localStorage management
│       ├── daikin-client.ts    # Daikin API client
│       ├── octopus-client.ts   # Octopus Energy API client
│       └── idb.ts              # IndexedDB storage
```

## Data Storage

All data is stored **locally in your browser**:

- **Credentials** - localStorage (never sent to any server except Daikin/Octopus)
- **Readings & energy data** - IndexedDB
- **No backend database** - this is a fully client-side app

## API Integrations

### Daikin Cloud API

- OAuth 2.0 authentication
- Real-time device data polling
- Energy consumption (daily, monthly, 2-hour intervals)

### Octopus Energy API

- Account details & meter info
- Half-hourly consumption data
- Tariff rates (supports time-of-use tariffs like Intelligent Go)

## Tariff Support

Currently optimized for **Intelligent Octopus Go** with:

- Off-peak hours: 23:30 - 05:30 UTC
- Automatic rate detection from your tariff

Other Octopus tariffs should work but off-peak hours may need adjustment.

## Development

```bash
# Run development server
npm run dev

# Build for production
npm run build

# Run production build
npm start

# Lint
npm run lint
```

## Deployment

### Vercel (Recommended)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/yourusername/daikin-energy)

1. Push to GitHub
2. Import to Vercel
3. Deploy (no environment variables needed - all config is in browser)

### Self-Hosted

```bash
npm run build
npm start
```

Or use Docker, PM2, or your preferred hosting method.

## Privacy

- **All data stays in your browser** - credentials and readings are stored locally
- **Direct API calls** - the app calls Daikin and Octopus APIs directly from your browser
- **No analytics or tracking** - completely private

## Contributing

Contributions welcome! Please open an issue or PR.

## License

MIT

## Acknowledgments

- [Daikin Cloud API](https://developer.cloud.daikineurope.com/)
- [Octopus Energy API](https://developer.octopus.energy/)
- Built with [Next.js](https://nextjs.org/) and [Recharts](https://recharts.org/)

"use client";

import { useState, useEffect, useMemo } from "react";
import {
  TrendingUp,
  Thermometer,
  Zap,
  Calculator,
  CloudSun,
} from "lucide-react";
import {
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { getLocation } from "@/lib/credentials";
import { useIsMobile } from "@/lib/useIsMobile";

interface FuturePredictionsProps {
  // Historical data for predictions
  lastYearHeatingKwh: number | null; // Total heating kWh from last 12 months
  lastYearAvgTemp: number | null; // Average outdoor temp last 12 months
  currentRates: {
    peakRate: number; // pence/kWh
    offPeakRate: number; // pence/kWh
    offPeakPercentage: number; // % of usage at off-peak
  } | null;
  // Monthly breakdown for seasonal distribution
  monthlyData?: Array<{
    month: string;
    heating: number | null;
    dhw: number | null;
    avg_temp: number | null;
  }>;
}

interface SeasonalForecast {
  avgAnomaly: number; // Average temperature anomaly for next 6 months
  winterAnomaly: number; // Anomaly for winter months specifically
  confidence: string; // "low" | "medium" | "high"
  source: string;
}

// UK typical heating pattern by month (relative to peak demand)
// Jan=1.0 (peak), Jul=0.0 (no heating), etc.
const UK_HEATING_PATTERN: Record<string, number> = {
  Jan: 1.0,
  Feb: 0.9,
  Mar: 0.7,
  Apr: 0.4,
  May: 0.15,
  Jun: 0.02,
  Jul: 0.0,
  Aug: 0.0,
  Sep: 0.1,
  Oct: 0.4,
  Nov: 0.7,
  Dec: 0.95,
};

async function fetchSeasonalForecast(): Promise<SeasonalForecast | null> {
  try {
    const location = getLocation();

    // Fetch monthly temperature anomalies for next 6 months
    const url = `https://seasonal-api.open-meteo.com/v1/seasonal?latitude=${location.latitude}&longitude=${location.longitude}&monthly=temperature_2m_anomaly&forecast_months=6`;

    const res = await fetch(url);
    if (!res.ok) {
      console.error("Seasonal API error:", res.status);
      return null;
    }

    const data = await res.json();

    if (!data.monthly?.temperature_2m_anomaly) {
      return null;
    }

    const anomalies = data.monthly.temperature_2m_anomaly;
    const times = data.monthly.time;

    // Calculate average anomaly across all months
    const validAnomalies = anomalies.filter((a: number | null) => a !== null);
    if (validAnomalies.length === 0) return null;

    const avgAnomaly =
      validAnomalies.reduce((sum: number, a: number) => sum + a, 0) /
      validAnomalies.length;

    // Find winter months (Nov, Dec, Jan, Feb, Mar) and calculate their average
    const winterMonths = ["11", "12", "01", "02", "03"];
    let winterSum = 0;
    let winterCount = 0;

    for (let i = 0; i < times.length; i++) {
      const month = times[i].slice(5, 7);
      if (winterMonths.includes(month) && anomalies[i] !== null) {
        winterSum += anomalies[i];
        winterCount++;
      }
    }

    const winterAnomaly =
      winterCount > 0 ? winterSum / winterCount : avgAnomaly;

    return {
      avgAnomaly: Math.round(avgAnomaly * 10) / 10,
      winterAnomaly: Math.round(winterAnomaly * 10) / 10,
      confidence: Math.abs(avgAnomaly) > 1 ? "medium" : "low",
      source: "ECMWF SEAS5",
    };
  } catch (error) {
    console.error("Failed to fetch seasonal forecast:", error);
    return null;
  }
}

export default function FuturePredictions({
  lastYearHeatingKwh,
  lastYearAvgTemp,
  currentRates,
  monthlyData,
}: FuturePredictionsProps) {
  const [priceIncrease, setPriceIncrease] = useState(25); // %
  const [tempChange, setTempChange] = useState(0); // degrees
  const [forecast, setForecast] = useState<SeasonalForecast | null>(null);
  const [loadingForecast, setLoadingForecast] = useState(true);
  const isMobile = useIsMobile();

  // Fetch seasonal forecast on mount
  useEffect(() => {
    fetchSeasonalForecast().then((result) => {
      setForecast(result);
      // Pre-populate the temperature slider with the forecast
      if (result) {
        setTempChange(result.winterAnomaly);
      }
      setLoadingForecast(false);
    });
  }, []);

  // Calculate average rate
  const avgRate = currentRates
    ? (currentRates.offPeakRate * currentRates.offPeakPercentage) / 100 +
      (currentRates.peakRate * (100 - currentRates.offPeakPercentage)) / 100
    : 25; // Default 25p/kWh if no rates

  // Build 12-month prediction chart data
  const chartData = useMemo(() => {
    if (!lastYearHeatingKwh || lastYearHeatingKwh === 0) return [];

    // Get month order starting from current month
    const now = new Date();
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];

    // Build lookup of historical monthly data
    const historicalByMonth: Record<string, number> = {};
    if (monthlyData) {
      for (const m of monthlyData) {
        // m.month is like "2024-01"
        const monthNum = parseInt(m.month.slice(5, 7), 10);
        const monthName = months[monthNum - 1];
        if (m.heating !== null) {
          // Accumulate if multiple years of same month
          historicalByMonth[monthName] =
            (historicalByMonth[monthName] || 0) + m.heating;
        }
      }
    }

    // If we have historical monthly data, use actual distribution
    // Otherwise fall back to UK typical pattern
    const hasHistorical = Object.keys(historicalByMonth).length >= 6;
    const totalHistorical = hasHistorical
      ? Object.values(historicalByMonth).reduce((a, b) => a + b, 0)
      : 0;

    // Calculate distribution percentages
    const distribution: Record<string, number> = {};
    if (hasHistorical && totalHistorical > 0) {
      for (const month of months) {
        distribution[month] = (historicalByMonth[month] || 0) / totalHistorical;
      }
    } else {
      // Use UK typical pattern, normalized
      const patternTotal = Object.values(UK_HEATING_PATTERN).reduce(
        (a, b) => a + b,
        0,
      );
      for (const month of months) {
        distribution[month] = UK_HEATING_PATTERN[month] / patternTotal;
      }
    }

    // Build lookup of last year's actual monthly kWh (most recent 12 months)
    const lastYearByMonth: Record<string, number> = {};
    if (monthlyData && monthlyData.length > 0) {
      // Sort by date descending and take last 12 months
      const sorted = [...monthlyData].sort((a, b) =>
        b.month.localeCompare(a.month),
      );
      const last12 = sorted.slice(0, 12);
      for (const m of last12) {
        const monthNum = parseInt(m.month.slice(5, 7), 10);
        const monthName = months[monthNum - 1];
        if (m.heating !== null) {
          lastYearByMonth[monthName] = m.heating;
        }
      }
    }

    // Build 12-month forecast starting from current month
    const startMonth = now.getMonth(); // 0-indexed
    const data = [];
    const futureRate = avgRate * (1 + priceIncrease / 100);

    // Temperature impact: ~7% energy increase per 1°C colder
    const tempImpact = tempChange * -7; // If 2° colder, +14% energy
    const energyMultiplier = 1 + tempImpact / 100;

    for (let i = 0; i < 12; i++) {
      const monthIndex = (startMonth + i) % 12;
      const monthName = months[monthIndex];
      const year = now.getFullYear() + (startMonth + i >= 12 ? 1 : 0);

      // Predicted kWh for this month
      const baseKwh = lastYearHeatingKwh * distribution[monthName];
      const predictedKwh = baseKwh * energyMultiplier;

      // Cost in £
      const predictedCost = (predictedKwh * futureRate) / 100;

      // Last year's actual for the same month (if available)
      const lastYearKwh = lastYearByMonth[monthName] ?? null;
      const lastYearCost =
        lastYearKwh !== null ? (lastYearKwh * avgRate) / 100 : null;

      data.push({
        month: monthName,
        label: `${monthName} ${year.toString().slice(2)}`,
        kWh: Math.round(predictedKwh),
        cost: Math.round(predictedCost * 100) / 100,
        lastYearKwh: lastYearKwh !== null ? Math.round(lastYearKwh) : null,
        lastYearCost:
          lastYearCost !== null ? Math.round(lastYearCost * 100) / 100 : null,
      });
    }

    return data;
  }, [lastYearHeatingKwh, monthlyData, priceIncrease, tempChange, avgRate]);

  // Can't make predictions without data
  if (!lastYearHeatingKwh || lastYearHeatingKwh === 0) {
    return (
      <div
        style={{
          background: "#111",
          border: "1px solid #222",
          borderRadius: 12,
          padding: 20,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <Calculator style={{ width: 18, height: 18, color: "#a855f7" }} />
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
            Future Cost Predictions
          </h3>
        </div>
        <p style={{ color: "#666", fontSize: 13, margin: 0 }}>
          Need at least one year of heating data to make predictions.
        </p>
      </div>
    );
  }

  // Calculate totals
  const currentCost = (lastYearHeatingKwh * avgRate) / 100;
  const tempImpact = tempChange * -7;
  const predictedKwh = lastYearHeatingKwh * (1 + tempImpact / 100);
  const futureRate = avgRate * (1 + priceIncrease / 100);
  const predictedCost = (predictedKwh * futureRate) / 100;
  const costDifference = predictedCost - currentCost;
  const percentChange = ((predictedCost - currentCost) / currentCost) * 100;

  return (
    <div
      style={{
        background: "#111",
        border: "1px solid #222",
        borderRadius: 12,
        padding: 20,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: isMobile ? "flex-start" : "center",
          flexDirection: isMobile ? "column" : "row",
          justifyContent: "space-between",
          gap: isMobile ? 12 : 0,
          marginBottom: 16,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Calculator style={{ width: 18, height: 18, color: "#a855f7" }} />
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
            Future Cost Predictions
          </h3>
        </div>

        {/* Forecast Badge */}
        {forecast && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 10px",
              background:
                forecast.winterAnomaly < 0
                  ? "rgba(6, 182, 212, 0.15)"
                  : "rgba(249, 115, 22, 0.15)",
              border: `1px solid ${forecast.winterAnomaly < 0 ? "rgba(6, 182, 212, 0.3)" : "rgba(249, 115, 22, 0.3)"}`,
              borderRadius: 6,
              fontSize: 11,
              color: forecast.winterAnomaly < 0 ? "#06b6d4" : "#f97316",
            }}
          >
            <CloudSun style={{ width: 12, height: 12 }} />
            <span>
              Forecast: {forecast.winterAnomaly > 0 ? "+" : ""}
              {forecast.winterAnomaly}°C vs normal
            </span>
          </div>
        )}
      </div>

      {/* Forecast Info Banner */}
      {forecast && (
        <div
          style={{
            padding: 12,
            marginBottom: 16,
            background: "rgba(168, 85, 247, 0.1)",
            border: "1px solid rgba(168, 85, 247, 0.2)",
            borderRadius: 8,
            fontSize: 12,
            color: "#a855f7",
          }}
        >
          <strong>Seasonal forecast ({forecast.source}):</strong>{" "}
          {forecast.winterAnomaly < -0.5 ? (
            <>
              The coming months are predicted to be{" "}
              <strong>{Math.abs(forecast.winterAnomaly)}°C colder</strong> than
              average. This could increase your heating costs.
            </>
          ) : forecast.winterAnomaly > 0.5 ? (
            <>
              The coming months are predicted to be{" "}
              <strong>{forecast.winterAnomaly}°C warmer</strong> than average.
              This could reduce your heating costs.
            </>
          ) : (
            <>
              The coming months are predicted to be{" "}
              <strong>near average</strong> temperatures.
            </>
          )}
        </div>
      )}

      {/* Scenario Controls */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
          gap: 16,
          marginBottom: 20,
        }}
      >
        {/* Price Increase Slider */}
        <div>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
              color: "#888",
              marginBottom: 8,
            }}
          >
            <Zap style={{ width: 14, height: 14, color: "#f59e0b" }} />
            Energy price change
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <input
              type="range"
              min="-50"
              max="100"
              value={priceIncrease}
              onChange={(e) => setPriceIncrease(Number(e.target.value))}
              style={{ flex: 1, accentColor: "#f59e0b" }}
            />
            <span
              style={{
                fontSize: 14,
                fontWeight: 600,
                color:
                  priceIncrease > 0
                    ? "#ef4444"
                    : priceIncrease < 0
                      ? "#22c55e"
                      : "#888",
                minWidth: 50,
                textAlign: "right",
              }}
            >
              {priceIncrease > 0 ? "+" : ""}
              {priceIncrease}%
            </span>
          </div>
        </div>

        {/* Temperature Change Slider */}
        <div>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
              color: "#888",
              marginBottom: 8,
            }}
          >
            <Thermometer style={{ width: 14, height: 14, color: "#06b6d4" }} />
            Temperature vs last year
            {forecast && !loadingForecast && (
              <button
                onClick={() => setTempChange(forecast.winterAnomaly)}
                style={{
                  marginLeft: "auto",
                  padding: "2px 6px",
                  background: "rgba(168, 85, 247, 0.2)",
                  border: "1px solid rgba(168, 85, 247, 0.3)",
                  borderRadius: 4,
                  fontSize: 10,
                  color: "#a855f7",
                  cursor: "pointer",
                }}
                title="Use seasonal forecast prediction"
              >
                Use forecast
              </button>
            )}
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <input
              type="range"
              min="-5"
              max="5"
              step="0.5"
              value={tempChange}
              onChange={(e) => setTempChange(Number(e.target.value))}
              style={{ flex: 1, accentColor: "#06b6d4" }}
            />
            <span
              style={{
                fontSize: 14,
                fontWeight: 600,
                color:
                  tempChange < 0
                    ? "#06b6d4"
                    : tempChange > 0
                      ? "#f97316"
                      : "#888",
                minWidth: 50,
                textAlign: "right",
              }}
            >
              {tempChange > 0 ? "+" : ""}
              {tempChange}°C
            </span>
          </div>
        </div>
      </div>

      {/* 12-Month Prediction Chart */}
      {chartData.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, color: "#888", marginBottom: 8 }}>
            Predicted Monthly Energy &amp; Cost (Next 12 Months)
          </div>
          <div style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="kwhGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#a855f7" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#666", fontSize: 10 }}
                  interval={1}
                />
                <YAxis
                  yAxisId="kwh"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#666", fontSize: 10 }}
                  tickFormatter={(v) => `${v}`}
                  width={40}
                />
                <YAxis
                  yAxisId="cost"
                  orientation="right"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#666", fontSize: 10 }}
                  tickFormatter={(v) => `£${v}`}
                  width={40}
                />
                <Tooltip
                  contentStyle={{
                    background: "#1a1a1a",
                    border: "1px solid #333",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  formatter={(value, name) => {
                    const v = Number(value);
                    if (name === "kWh") return [`${v} kWh`, "Predicted Energy"];
                    if (name === "cost")
                      return [`£${v.toFixed(2)}`, "Predicted Cost"];
                    if (name === "lastYearKwh")
                      return [`${v} kWh`, "Last Year Energy"];
                    if (name === "lastYearCost")
                      return [`£${v.toFixed(2)}`, "Last Year Cost"];
                    return [v, String(name)];
                  }}
                />
                <Legend
                  verticalAlign="top"
                  height={24}
                  formatter={(value) => {
                    if (value === "kWh") return "Predicted kWh";
                    if (value === "cost") return "Predicted £";
                    if (value === "lastYearKwh") return "Last Year kWh";
                    if (value === "lastYearCost") return "Last Year £";
                    return value;
                  }}
                  wrapperStyle={{ fontSize: 11 }}
                />
                {/* Last Year - solid lines (known data) */}
                <Area
                  yAxisId="kwh"
                  type="monotone"
                  dataKey="lastYearKwh"
                  stroke="#a855f7"
                  strokeWidth={2}
                  fill="url(#kwhGradient)"
                  name="lastYearKwh"
                  connectNulls
                />
                <Line
                  yAxisId="cost"
                  type="monotone"
                  dataKey="lastYearCost"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  dot={false}
                  name="lastYearCost"
                  connectNulls
                />
                {/* Predicted - dashed lines (uncertain/future) */}
                <Line
                  yAxisId="kwh"
                  type="monotone"
                  dataKey="kWh"
                  stroke="#c084fc"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                  name="kWh"
                />
                <Line
                  yAxisId="cost"
                  type="monotone"
                  dataKey="cost"
                  stroke="#fbbf24"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                  name="cost"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Results */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "1fr auto 1fr" : "1fr 1fr 1fr",
          gap: isMobile ? 8 : 16,
          padding: isMobile ? 12 : 16,
          background: "#0a0a0a",
          borderRadius: 8,
        }}
      >
        {/* Last Year */}
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 11, color: "#666", marginBottom: 4 }}>
            Last 12 Months
          </div>
          <div
            style={{
              fontSize: isMobile ? 20 : 24,
              fontWeight: 700,
              color: "#888",
            }}
          >
            £{currentCost.toFixed(0)}
          </div>
          <div style={{ fontSize: 11, color: "#555" }}>
            {lastYearHeatingKwh.toLocaleString()} kWh
          </div>
        </div>

        {/* Arrow with difference */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 2,
          }}
        >
          <TrendingUp
            style={{
              width: isMobile ? 24 : 32,
              height: isMobile ? 24 : 32,
              color:
                costDifference > 0
                  ? "#ef4444"
                  : costDifference < 0
                    ? "#22c55e"
                    : "#888",
              transform: costDifference < 0 ? "scaleY(-1)" : undefined,
            }}
          />
          {costDifference !== 0 && (
            <>
              <div
                style={{
                  fontSize: isMobile ? 12 : 14,
                  fontWeight: 600,
                  color: costDifference > 0 ? "#ef4444" : "#22c55e",
                }}
              >
                {costDifference > 0 ? "+" : ""}£
                {Math.abs(costDifference).toFixed(0)}
              </div>
              <div
                style={{
                  fontSize: isMobile ? 10 : 11,
                  color: "#666",
                }}
              >
                ({Math.abs(percentChange).toFixed(0)}%{" "}
                {costDifference > 0 ? "more" : "less"})
              </div>
            </>
          )}
        </div>

        {/* Predicted */}
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 11, color: "#666", marginBottom: 4 }}>
            Predicted Year
          </div>
          <div
            style={{
              fontSize: isMobile ? 20 : 24,
              fontWeight: 700,
              color:
                costDifference > 0
                  ? "#ef4444"
                  : costDifference < 0
                    ? "#22c55e"
                    : "#888",
            }}
          >
            £{predictedCost.toFixed(0)}
          </div>
          <div style={{ fontSize: 11, color: "#555" }}>
            {predictedKwh.toLocaleString(undefined, {
              maximumFractionDigits: 0,
            })}{" "}
            kWh
          </div>
        </div>
      </div>

      {/* Assumptions */}
      <div style={{ marginTop: 12, fontSize: 10, color: "#555" }}>
        Based on {lastYearHeatingKwh.toLocaleString()} kWh heating usage.
        Assumes ~7% energy increase per 1°C colder average temperature.
        {currentRates && ` Current avg rate: ${avgRate.toFixed(1)}p/kWh.`}
        {forecast && ` Seasonal forecast from ${forecast.source}.`}
      </div>
    </div>
  );
}

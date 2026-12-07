"use client";

import { useState, useEffect } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Zap, TrendingDown, Clock, RefreshCw } from "lucide-react";
import {
  format,
  parseISO,
  startOfWeek,
  startOfMonth,
  startOfYear,
} from "date-fns";
import {
  getElectricityDailySummary,
  saveElectricityConsumption,
  type ElectricityConsumption,
} from "@/lib/idb";
import { getOctopusCredentials } from "@/lib/credentials";
import {
  getRecentConsumption,
  type ConsumptionReading,
} from "@/lib/octopus-client";
import { useIsMobile } from "@/lib/useIsMobile";

// Fallback rates if API fetch fails
const DEFAULT_CHEAP_RATE = 7.62;
const DEFAULT_PEAK_RATE = 31.74;

type TimePeriod = "week" | "month" | "year";

interface ElectricityCostsProps {
  hasEnoughData: boolean;
}

interface TariffRates {
  peakRate: number;
  offPeakRate: number;
  tariffCode?: string;
  fromApi: boolean;
}

interface DailySummary {
  date: string;
  totalKwh: number;
  cheapKwh: number;
  peakKwh: number;
  readings: number;
}

export default function ElectricityCosts({
  hasEnoughData,
}: ElectricityCostsProps) {
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [rawData, setRawData] = useState<DailySummary[]>([]);
  const [period, setPeriod] = useState<TimePeriod>("week");
  const [error, setError] = useState<string | null>(null);
  const [hasOctopus, setHasOctopus] = useState(false);
  const [rates, setRates] = useState<TariffRates>({
    peakRate: DEFAULT_PEAK_RATE,
    offPeakRate: DEFAULT_CHEAP_RATE,
    fromApi: false,
  });
  const isMobile = useIsMobile();

  // Load data on mount
  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const creds = getOctopusCredentials();
      setHasOctopus(creds !== null);

      // Fetch more data to support all time periods (up to 365 days)
      const summary = await getElectricityDailySummary(365);
      setRawData(summary);

      // Use rates from credentials if manually configured, otherwise use defaults
      if (creds?.peakRate && creds?.offPeakRate) {
        console.log(
          "[Electricity] Using manually configured rates:",
          creds.peakRate,
          creds.offPeakRate,
        );
        setRates({
          peakRate: creds.peakRate,
          offPeakRate: creds.offPeakRate,
          fromApi: true, // "fromApi" here means "not defaults"
        });
      } else {
        console.log("[Electricity] Using default rates");
        // Keep defaults
      }

      setError(null);
    } catch (e) {
      console.error("Failed to load electricity data:", e);
      setError(e instanceof Error ? e.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  };

  // Filter and aggregate data based on selected period
  const { data, periodLabel, chartFormat } = (() => {
    const now = new Date();

    switch (period) {
      case "week": {
        // Last 7 days
        const cutoff = new Date(now);
        cutoff.setDate(cutoff.getDate() - 7);
        const filtered = rawData.filter((d) => new Date(d.date) >= cutoff);
        return {
          data: filtered,
          periodLabel: "7-Day",
          chartFormat: "dd",
        };
      }
      case "month": {
        // Last 30 days
        const cutoff = new Date(now);
        cutoff.setDate(cutoff.getDate() - 30);
        const filtered = rawData.filter((d) => new Date(d.date) >= cutoff);
        return {
          data: filtered,
          periodLabel: "30-Day",
          chartFormat: "dd MMM",
        };
      }
      case "year": {
        // Group by month for year view
        const cutoff = new Date(now);
        cutoff.setFullYear(cutoff.getFullYear() - 1);
        const filtered = rawData.filter((d) => new Date(d.date) >= cutoff);

        // Aggregate by month
        const byMonth = new Map<string, DailySummary>();
        for (const day of filtered) {
          const monthKey = day.date.slice(0, 7); // "2024-01"
          const existing = byMonth.get(monthKey);
          if (existing) {
            existing.totalKwh += day.totalKwh;
            existing.cheapKwh += day.cheapKwh;
            existing.peakKwh += day.peakKwh;
            existing.readings += day.readings;
          } else {
            byMonth.set(monthKey, { ...day, date: monthKey + "-01" });
          }
        }

        return {
          data: Array.from(byMonth.values()).sort((a, b) =>
            a.date.localeCompare(b.date),
          ),
          periodLabel: "12-Month",
          chartFormat: "MMM",
        };
      }
      default:
        return { data: rawData, periodLabel: "7-Day", chartFormat: "dd" };
    }
  })();

  const handleSync = async () => {
    if (syncing) return;

    const creds = getOctopusCredentials();
    if (!creds) {
      setError("Octopus credentials not configured");
      return;
    }

    setSyncing(true);
    try {
      // Fetch last 30 days of consumption (can extend for more history)
      const consumption = await getRecentConsumption(30);

      // Convert to our format and store
      const records: ElectricityConsumption[] = consumption.map(
        (r: ConsumptionReading) => ({
          interval_start: r.interval_start,
          interval_end: r.interval_end,
          consumption: r.consumption,
        }),
      );

      await saveElectricityConsumption(records);

      // Reload data
      await loadData();
    } catch (e) {
      console.error("Failed to sync electricity data:", e);
      setError(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  // If Octopus not configured, show setup prompt
  if (!hasOctopus && !loading) {
    return (
      <Card>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 16,
          }}
        >
          <Zap style={{ width: 18, height: 18, color: "#a855f7" }} />
          <CardLabel>Electricity Costs</CardLabel>
        </div>
        <div
          style={{
            padding: 24,
            textAlign: "center",
            background: "rgba(168, 85, 247, 0.05)",
            borderRadius: 8,
            border: "1px dashed rgba(168, 85, 247, 0.3)",
          }}
        >
          <p style={{ color: "#888", marginBottom: 12, fontSize: 13 }}>
            Connect your Octopus Energy account to track electricity costs and
            optimize usage.
          </p>
          <p style={{ color: "#666", fontSize: 12 }}>
            Go to Settings → Octopus Energy to set up
          </p>
        </div>
      </Card>
    );
  }

  // Calculate totals
  const totals = data.reduce(
    (acc, d) => ({
      total: acc.total + d.totalKwh,
      cheap: acc.cheap + d.cheapKwh,
      peak: acc.peak + d.peakKwh,
    }),
    { total: 0, cheap: 0, peak: 0 },
  );

  // Estimate costs using actual rates from API
  const estimatedCost = {
    cheap: (totals.cheap * rates.offPeakRate) / 100,
    peak: (totals.peak * rates.peakRate) / 100,
    total:
      (totals.cheap * rates.offPeakRate + totals.peak * rates.peakRate) / 100,
  };

  // Calculate savings from using cheap rate
  const savingsFromCheap =
    (totals.cheap * (rates.peakRate - rates.offPeakRate)) / 100;

  // Percentage of usage on cheap rate
  const cheapPercent =
    totals.total > 0 ? Math.round((totals.cheap / totals.total) * 100) : 0;

  // Chart data
  const chartData = data.map((d) => ({
    date: format(parseISO(d.date), period === "year" ? "MMM" : "dd"),
    cheap: d.cheapKwh,
    peak: d.peakKwh,
    total: d.totalKwh,
  }));

  return (
    <Card>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          marginBottom: 16,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Zap style={{ width: 18, height: 18, color: "#a855f7" }} />
          <CardLabel>Electricity Costs</CardLabel>
          {data.length === 0 && !loading && (
            <span style={{ fontSize: 11, color: "#666", marginLeft: 8 }}>
              No data yet - sync to fetch
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {/* Period Selector */}
          <div style={{ display: "flex", gap: 2 }}>
            {(["week", "month", "year"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                style={{
                  padding: "4px 8px",
                  fontSize: 10,
                  fontWeight: 500,
                  background: period === p ? "#a855f7" : "transparent",
                  border: "1px solid #333",
                  borderRadius: 4,
                  color: period === p ? "#fff" : "#666",
                  cursor: "pointer",
                  textTransform: "capitalize",
                }}
              >
                {p === "week" ? "Week" : p === "month" ? "Month" : "Year"}
              </button>
            ))}
          </div>

          <button
            onClick={handleSync}
            disabled={syncing}
            style={{
              padding: "6px 12px",
              background: syncing ? "#1a1a1a" : "#222",
              border: "1px solid #333",
              borderRadius: 6,
              color: syncing ? "#666" : "#fff",
              cursor: syncing ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 11,
            }}
          >
            <RefreshCw
              style={{
                width: 12,
                height: 12,
                animation: syncing ? "spin 1s linear infinite" : "none",
              }}
            />
            {syncing ? "Syncing..." : "Sync"}
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{
            padding: 12,
            marginBottom: 16,
            background: "rgba(239, 68, 68, 0.1)",
            border: "1px solid rgba(239, 68, 68, 0.3)",
            borderRadius: 8,
            color: "#ef4444",
            fontSize: 12,
          }}
        >
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: 40, textAlign: "center" }}>
          <RefreshCw
            style={{
              width: 24,
              height: 24,
              color: "#666",
              animation: "spin 1s linear infinite",
            }}
          />
        </div>
      ) : data.length > 0 ? (
        <>
          {/* Stats Row */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: isMobile
                ? "repeat(2, 1fr)"
                : "repeat(4, 1fr)",
              gap: isMobile ? 8 : 12,
              marginBottom: 20,
            }}
          >
            <StatBox
              label={`${periodLabel} Total`}
              value={`${totals.total.toFixed(1)} kWh`}
              subValue={`£${estimatedCost.total.toFixed(2)}`}
              color="#a855f7"
            />
            <StatBox
              label="Off-Peak Usage"
              value={`${cheapPercent}%`}
              subValue={`${totals.cheap.toFixed(1)} kWh`}
              color="#22c55e"
            />
            <StatBox
              label="Peak Usage"
              value={`${100 - cheapPercent}%`}
              subValue={`${totals.peak.toFixed(1)} kWh`}
              color="#f97316"
            />
            <StatBox
              label="Saved vs Peak"
              value={`£${savingsFromCheap.toFixed(2)}`}
              subValue="by using off-peak"
              color="#22c55e"
              icon={<TrendingDown style={{ width: 14, height: 14 }} />}
            />
          </div>

          {/* Chart */}
          <div style={{ height: 160 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: "#666" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "#666" }}
                  axisLine={false}
                  tickLine={false}
                  unit=" kWh"
                />
                <Tooltip
                  contentStyle={{
                    background: "#1a1a1a",
                    border: "1px solid #333",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  formatter={(value, name) => [
                    `${Number(value).toFixed(2)} kWh`,
                    name === "Off-Peak" ? "Off-Peak" : "Peak",
                  ]}
                />
                <Bar
                  dataKey="cheap"
                  stackId="a"
                  fill="#22c55e"
                  radius={[0, 0, 0, 0]}
                  name="Off-Peak"
                />
                <Bar
                  dataKey="peak"
                  stackId="a"
                  fill="#f97316"
                  radius={[4, 4, 0, 0]}
                  name="Peak"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Legend & Tips */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: 12,
              paddingTop: 12,
              borderTop: "1px solid #222",
            }}
          >
            <div style={{ display: "flex", gap: 16, fontSize: 11 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <div
                  style={{
                    width: 10,
                    height: 10,
                    background: "#22c55e",
                    borderRadius: 2,
                  }}
                />
                <span style={{ color: "#888" }}>
                  Off-Peak ({rates.offPeakRate}p/kWh)
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <div
                  style={{
                    width: 10,
                    height: 10,
                    background: "#f97316",
                    borderRadius: 2,
                  }}
                />
                <span style={{ color: "#888" }}>
                  Peak ({rates.peakRate}p/kWh)
                </span>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                color: "#666",
              }}
            >
              <Clock style={{ width: 12, height: 12 }} />
              <span>Intelligent Go: 23:30-05:30</span>
              {rates.fromApi && (
                <span style={{ color: "#22c55e", marginLeft: 8 }}>
                  ✓ Rates from API
                </span>
              )}
              {!rates.fromApi && (
                <span style={{ color: "#f59e0b", marginLeft: 8 }}>
                  ⚠ Default rates
                </span>
              )}
            </div>
          </div>
        </>
      ) : (
        <div
          style={{
            padding: 40,
            textAlign: "center",
            color: "#666",
            fontSize: 13,
          }}
        >
          Click Sync to fetch your electricity usage data
        </div>
      )}

      <style jsx global>{`
        @keyframes spin {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }
      `}</style>
    </Card>
  );
}

function Card({
  children,
  style = {},
}: {
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        background: "#111",
        border: "1px solid #222",
        borderRadius: 12,
        padding: 16,
        overflow: "hidden",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function CardLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 13, color: "#888", fontWeight: 500 }}>
      {children}
    </div>
  );
}

function StatBox({
  label,
  value,
  subValue,
  color,
  icon,
}: {
  label: string;
  value: string;
  subValue: string;
  color: string;
  icon?: React.ReactNode;
}) {
  return (
    <div
      style={{
        background: "#0a0a0a",
        borderRadius: 8,
        padding: 12,
        border: "1px solid #222",
      }}
    >
      <div style={{ fontSize: 10, color: "#666", marginBottom: 4 }}>
        {label}
      </div>
      <div
        style={{
          fontSize: 18,
          fontWeight: 700,
          color,
          display: "flex",
          alignItems: "center",
          gap: 4,
        }}
      >
        {icon}
        {value}
      </div>
      <div style={{ fontSize: 11, color: "#555", marginTop: 2 }}>
        {subValue}
      </div>
    </div>
  );
}

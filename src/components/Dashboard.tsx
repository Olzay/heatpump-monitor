"use client";

import { useState, useEffect, useCallback } from "react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  ComposedChart,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { RefreshCw, Flame, Info, Clock, Database, FlaskConical } from "lucide-react";
import { format, parseISO } from "date-fns";
import ElectricityCosts from "./ElectricityCosts";
import EfficiencyInsights from "./EfficiencyInsights";
import FuturePredictions from "./FuturePredictions";
import { getOctopusCredentials } from "@/lib/credentials";
import { useIsMobile } from "@/lib/useIsMobile";

interface ReportData {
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
    oldestReading?: string | null;
    readingCount?: number;
  };
}

interface DashboardProps {
  initialData?: ReportData;
  useClientData?: boolean;
  showDemoBanner?: boolean;
  onOpenSettings?: () => void;
}

export default function Dashboard({
  initialData,
  useClientData = false,
  showDemoBanner = false,
  onOpenSettings,
}: DashboardProps = {}) {
  const [data, setData] = useState<ReportData | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [curveView, setCurveView] = useState<"hourly" | "daily" | "weekly">(
    "hourly",
  );
  const isMobile = useIsMobile();

  const fetchData = useCallback(async () => {
    // Check for client-injected data first
    const clientDataEl = document.getElementById("client-data");
    if (clientDataEl) {
      const dataStr = clientDataEl.getAttribute("data-report");
      if (dataStr) {
        try {
          setData(JSON.parse(dataStr));
          setError(null);
          setLoading(false);
          return;
        } catch (e) {
          console.error("Failed to parse client data:", e);
        }
      }
    }

    // Fall back to server API
    try {
      const res = await fetch("/api/report");
      if (!res.ok) throw new Error("Failed to fetch");
      setData(await res.json());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Set up MutationObserver to watch for client data changes
    const observer = new MutationObserver(() => {
      fetchData();
    });

    const clientDataEl = document.getElementById("client-data");
    if (clientDataEl) {
      observer.observe(clientDataEl, {
        attributes: true,
        attributeFilter: ["data-report"],
      });
    }

    fetchData();
    const interval = setInterval(fetchData, 60000);
    return () => {
      clearInterval(interval);
      observer.disconnect();
    };
  }, [fetchData]);

  if (loading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background: "#0a0a0a",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <RefreshCw
          style={{
            width: 32,
            height: 32,
            color: "#666",
            animation: "spin 1s linear infinite",
          }}
        />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background: "#0a0a0a",
          padding: 40,
          color: "#fff",
        }}
      >
        <div
          style={{
            maxWidth: 400,
            margin: "0 auto",
            textAlign: "center",
            padding: 40,
            background: "#111",
            borderRadius: 12,
          }}
        >
          <h2 style={{ marginBottom: 16 }}>Unable to Load Data</h2>
          <p style={{ color: "#888", marginBottom: 16 }}>{error}</p>
          <code
            style={{
              background: "#222",
              padding: "8px 12px",
              borderRadius: 6,
              fontSize: 13,
            }}
          >
            npm run poll
          </code>
        </div>
      </div>
    );
  }

  const { current, stats, daily, monthly, readings, dailyTemps, hourlyTemps } =
    data;

  // Prepare chart data
  const dailyChart = [...daily].reverse().map((d) => ({
    date: format(parseISO(d.date), "dd"),
    heating: d.heating ?? 0,
    dhw: d.dhw ?? 0,
  }));

  const monthlyChart = monthly.slice(-12).map((m) => ({
    month: format(parseISO(m.month + "-01"), "MMM"),
    heating: m.heating ?? 0,
    dhw: m.dhw ?? 0,
    avgTemp: m.avg_temp,
  }));

  const tempChart = readings.map((r) => {
    const date = parseISO(r.ts);
    return {
      time: format(date, "dd/MM HH:mm"),
      outdoor: r.outdoor_c,
      room: r.room_c,
      flow: r.leaving_water_c,
      tank: r.tank_c,
    };
  });

  // Energy usage chart data - shows real kWh with temperature context
  const energyChartData = [...daily].reverse().map((d) => ({
    date: format(parseISO(d.date), "dd MMM"),
    heating: d.heating ?? 0,
    dhw: d.dhw ?? 0,
    total: (d.heating ?? 0) + (d.dhw ?? 0),
    outdoor: d.mean_outdoor_c,
    kwhHdd: d.heating_per_hdd ? Math.round(d.heating_per_hdd * 10) / 10 : null,
  }));

  // Calculate average kWh/HDD for comparison
  const validKwhHdd = energyChartData.filter(
    (d) => d.kwhHdd !== null && d.kwhHdd > 0,
  );
  const avgKwhHdd =
    validKwhHdd.length > 0
      ? Math.round(
          (validKwhHdd.reduce((sum, d) => sum + (d.kwhHdd || 0), 0) /
            validKwhHdd.length) *
            10,
        ) / 10
      : null;

  // Calculate total energy for the period
  const totalPeriodEnergy = Math.round(
    energyChartData.reduce((sum, d) => sum + d.total, 0),
  );

  // Find coldest day and its energy usage
  const coldestDay = energyChartData.reduce(
    (min, d) =>
      d.outdoor !== null && (min.outdoor === null || d.outdoor < min.outdoor)
        ? d
        : min,
    energyChartData[0],
  );

  // Find warmest day
  const warmestDay = energyChartData.reduce(
    (max, d) =>
      d.outdoor !== null && (max.outdoor === null || d.outdoor > max.outdoor)
        ? d
        : max,
    energyChartData[0],
  );

  // Estimate COP from temperatures using Carnot efficiency
  // COP_carnot = T_hot / (T_hot - T_cold) where temps are in Kelvin
  // Real heat pumps achieve ~30-45% of Carnot efficiency depending on age/model
  // Using 35% as a conservative estimate for typical UK installations
  const CARNOT_EFFICIENCY = 0.35;

  const estimateCOP = (
    flowTemp: number | null,
    outdoorTemp: number | null,
  ): number | null => {
    if (flowTemp === null || outdoorTemp === null) return null;
    if (flowTemp <= outdoorTemp) return null; // Invalid - no temperature lift

    const tHot = flowTemp + 273.15; // Convert to Kelvin
    const tCold = outdoorTemp + 273.15;
    const copCarnot = tHot / (tHot - tCold);
    const copEstimated = copCarnot * CARNOT_EFFICIENCY;

    return Math.round(copEstimated * 10) / 10;
  };

  // Heating curve data - shows how flow temp relates to outdoor temp
  // Hourly view - raw readings
  const heatingCurveHourly = hourlyTemps.map((d) => {
    const date = parseISO(d.ts);
    return {
      label: format(date, "dd/MM HH:mm"),
      avgOutdoor: d.outdoor,
      avgFlow: d.flow,
      avgRoom: d.room,
      roomSetpoint: d.roomSetpoint,
      cop: estimateCOP(d.flow, d.outdoor),
      ts: d.ts,
    };
  });

  // Daily view - daily averages
  const heatingCurveDaily = dailyTemps.map((d) => ({
    label: format(parseISO(d.date), "dd MMM"),
    avgOutdoor: d.avg_outdoor,
    avgFlow: d.avg_flow,
    avgRoom: d.avg_room,
    cop: estimateCOP(d.avg_flow, d.avg_outdoor),
  }));

  // Weekly view - group daily data into weeks (7-day averages)
  const heatingCurveWeekly = (() => {
    const weeks: {
      label: string;
      avgOutdoor: number | null;
      avgFlow: number | null;
      avgRoom: number | null;
      cop: number | null;
    }[] = [];
    for (let i = 0; i < dailyTemps.length; i += 7) {
      const weekData = dailyTemps.slice(i, i + 7);
      if (weekData.length === 0) continue;
      const avgOutdoor =
        weekData.filter((d) => d.avg_outdoor !== null).length > 0
          ? Math.round(
              (weekData.reduce((sum, d) => sum + (d.avg_outdoor || 0), 0) /
                weekData.filter((d) => d.avg_outdoor !== null).length) *
                10,
            ) / 10
          : null;
      const avgFlow =
        weekData.filter((d) => d.avg_flow !== null).length > 0
          ? Math.round(
              (weekData.reduce((sum, d) => sum + (d.avg_flow || 0), 0) /
                weekData.filter((d) => d.avg_flow !== null).length) *
                10,
            ) / 10
          : null;
      const avgRoom =
        weekData.filter((d) => d.avg_room !== null).length > 0
          ? Math.round(
              (weekData.reduce((sum, d) => sum + (d.avg_room || 0), 0) /
                weekData.filter((d) => d.avg_room !== null).length) *
                10,
            ) / 10
          : null;
      weeks.push({
        label: `${format(parseISO(weekData[0].date), "dd MMM")}`,
        avgOutdoor,
        avgFlow,
        avgRoom,
        cop: estimateCOP(avgFlow, avgOutdoor),
      });
    }
    return weeks;
  })();

  // Select the data based on current view
  const heatingCurveData =
    curveView === "hourly"
      ? heatingCurveHourly
      : curveView === "daily"
        ? heatingCurveDaily
        : heatingCurveWeekly;

  // Check if we have enough data for meaningful analysis
  const getDataSpanHours = () => {
    if (heatingCurveHourly.length < 2) return 0;
    const first = heatingCurveHourly[0]?.ts;
    const last = heatingCurveHourly[heatingCurveHourly.length - 1]?.ts;
    if (!first || !last) return 0;

    const firstDate = parseISO(first);
    const lastDate = parseISO(last);
    const diffMs = lastDate.getTime() - firstDate.getTime();
    return diffMs / (1000 * 60 * 60); // Convert to hours
  };
  const dataSpanHours = getDataSpanHours();
  const hasEnoughData =
    curveView === "hourly"
      ? heatingCurveHourly.length >= 3
      : heatingCurveData.length >= 2;

  // Calculate average flow temp for the period
  const avgFlowTemp =
    heatingCurveData.length > 0
      ? Math.round(
          (heatingCurveData.reduce((sum, d) => sum + (d.avgFlow || 0), 0) /
            heatingCurveData.filter((d) => d.avgFlow !== null).length) *
            10,
        ) / 10
      : null;

  // Calculate average COP for the period
  const avgCOP =
    heatingCurveData.length > 0
      ? Math.round(
          (heatingCurveData.reduce((sum, d) => sum + (d.cop || 0), 0) /
            heatingCurveData.filter((d) => d.cop !== null).length) *
            10,
        ) / 10
      : null;

  // Current COP based on latest reading
  const currentCOP =
    current?.leaving_water_c && current?.outdoor_c
      ? estimateCOP(current.leaving_water_c, current.outdoor_c)
      : null;

  // Calculate potential COP improvement if flow temp reduced
  const copImprovement =
    avgFlowTemp && heatingCurveData.length > 0
      ? (() => {
          const avgOutdoor =
            heatingCurveData.reduce((sum, d) => sum + (d.avgOutdoor || 0), 0) /
            heatingCurveData.filter((d) => d.avgOutdoor !== null).length;
          const currentCopEst = estimateCOP(avgFlowTemp, avgOutdoor);
          const reducedCopEst = estimateCOP(avgFlowTemp - 2, avgOutdoor);
          if (currentCopEst && reducedCopEst) {
            const improvement = Math.round(
              ((reducedCopEst - currentCopEst) / currentCopEst) * 100,
            );
            return {
              currentCop: currentCopEst,
              reducedCop: reducedCopEst,
              percentImprovement: improvement,
            };
          }
          return null;
        })()
      : null;

  // Find the relationship between outdoor and flow temps
  // Lower flow temps at same outdoor temp = more efficient curve
  const flowTempInsight =
    heatingCurveDaily.length > 0
      ? (() => {
          const coldDays = heatingCurveDaily.filter(
            (d) => d.avgOutdoor !== null && d.avgOutdoor < 5,
          );
          const mildDays = heatingCurveDaily.filter(
            (d) =>
              d.avgOutdoor !== null && d.avgOutdoor >= 5 && d.avgOutdoor < 12,
          );

          const avgFlowCold =
            coldDays.length > 0
              ? Math.round(
                  coldDays.reduce((sum, d) => sum + (d.avgFlow || 0), 0) /
                    coldDays.length,
                )
              : null;
          const avgFlowMild =
            mildDays.length > 0
              ? Math.round(
                  mildDays.reduce((sum, d) => sum + (d.avgFlow || 0), 0) /
                    mildDays.length,
                )
              : null;

          return {
            avgFlowCold,
            avgFlowMild,
            coldDays: coldDays.length,
            mildDays: mildDays.length,
          };
        })()
      : null;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0a0a0a",
        color: "#e5e5e5",
        overflowX: "hidden",
      }}
    >
      {/* Header */}
      <header
        style={{
          background: "#111",
          borderBottom: "1px solid #222",
          padding: isMobile ? "12px 16px" : "16px 24px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          position: "sticky",
          top: 0,
          zIndex: 100,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: isMobile ? 8 : 12 }}>
          <div
            style={{
              width: isMobile ? 32 : 40,
              height: isMobile ? 32 : 40,
              background: "linear-gradient(135deg, #f97316, #ea580c)",
              borderRadius: isMobile ? 8 : 10,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <Flame style={{ width: isMobile ? 16 : 20, height: isMobile ? 16 : 20, color: "#fff" }} />
          </div>
          <div>
            <h1 style={{ fontSize: isMobile ? 14 : 18, fontWeight: 600, margin: 0, whiteSpace: "nowrap" }}>
              Heat Pump Monitor
            </h1>
            {!isMobile && (
              <p style={{ fontSize: 13, color: "#666", margin: 0 }}>
                Daikin Altherma
              </p>
            )}
          </div>
        </div>
      </header>

      {/* Sync Status Bar */}
      <SyncStatusBar
        lastReading={stats.lastReading}
        lastWeather={stats.lastWeather}
        oldestReading={stats.oldestReading}
        readingCount={stats.readingCount}
      />

      <main
        style={{
          padding: isMobile ? 12 : 24,
          maxWidth: 1400,
          margin: "0 auto",
          overflowX: "hidden",
        }}
      >
        {/* Current Status Row */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(auto-fit, minmax(${isMobile ? "140px" : "200px"}, 1fr))`,
            gap: isMobile ? 8 : 16,
            marginBottom: 24,
          }}
        >
          {/* System Status */}
          <Card showDemoTab={showDemoBanner}>
            <CardLabel>System Status</CardLabel>
            <div style={{ display: "flex", gap: 24, marginTop: 8 }}>
              <StatusIndicator
                on={current?.climate_on === "on"}
                label="Heating"
                color="#f97316"
              />
              <StatusIndicator
                on={current?.dhw_on === "on"}
                label="Hot Water"
                color="#3b82f6"
              />
            </div>
            {showDemoBanner && onOpenSettings && (
              <button
                onClick={onOpenSettings}
                style={{
                  marginTop: 12,
                  padding: "8px 12px",
                  background: "linear-gradient(135deg, #f97316, #ea580c)",
                  border: "none",
                  borderRadius: 6,
                  color: "#fff",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  width: "100%",
                }}
              >
                Connect Your Heat Pump
              </button>
            )}
          </Card>

          {/* Temperatures */}
          <Card showDemoTab={showDemoBanner}>
            <CardLabel>Outside</CardLabel>
            <BigNumber value={current?.outdoor_c} unit="°C" color="#06b6d4" />
          </Card>
          <Card showDemoTab={showDemoBanner}>
            <CardLabel>Room → {current?.room_setpoint ?? "—"}°C</CardLabel>
            <BigNumber value={current?.room_c} unit="°C" color="#22c55e" />
          </Card>
          <Card showDemoTab={showDemoBanner}>
            <CardLabel>Flow Temp</CardLabel>
            <BigNumber
              value={current?.leaving_water_c}
              unit="°C"
              color="#f97316"
            />
          </Card>
          <Card showDemoTab={showDemoBanner}>
            <CardLabel>Tank → {current?.dhw_setpoint ?? "—"}°C</CardLabel>
            <BigNumber value={current?.tank_c} unit="°C" color="#3b82f6" />
          </Card>
        </div>

        {/* Stats Row */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(auto-fit, minmax(${isMobile ? "100px" : "180px"}, 1fr))`,
            gap: isMobile ? 8 : 16,
            marginBottom: 24,
          }}
        >
          <Card accent="#f97316" showDemoTab={showDemoBanner}>
            <CardLabel>Total Heating</CardLabel>
            <BigNumber
              value={stats.totalHeating.toLocaleString()}
              unit="kWh"
              color="#f97316"
            />
          </Card>
          <Card accent="#3b82f6" showDemoTab={showDemoBanner}>
            <CardLabel>Total Hot Water</CardLabel>
            <BigNumber
              value={stats.totalDHW.toLocaleString()}
              unit="kWh"
              color="#3b82f6"
            />
          </Card>
          <Card accent="#8b5cf6" showDemoTab={showDemoBanner}>
            <CardLabel>Total Energy</CardLabel>
            <BigNumber
              value={(stats.totalHeating + stats.totalDHW).toLocaleString()}
              unit="kWh"
              color="#8b5cf6"
            />
          </Card>
        </div>

        {/* Electricity Costs - Primary insight */}
        <div style={{ marginBottom: 24 }}>
          <ElectricityCosts hasEnoughData={hasEnoughData} />
        </div>

        {/* Efficiency Insights */}
        <div style={{ marginBottom: 24 }}>
          <EfficiencyInsights
            avgFlowTemp={avgFlowTemp}
            avgOutdoorTemp={
              heatingCurveData.length > 0
                ? Math.round(
                    (heatingCurveData.reduce(
                      (sum, d) => sum + (d.avgOutdoor || 0),
                      0,
                    ) /
                      heatingCurveData.filter((d) => d.avgOutdoor !== null)
                        .length) *
                      10,
                  ) / 10
                : null
            }
            avgCOP={avgCOP}
            dailyEnergy={daily}
          />
        </div>

        {/* Future Cost Predictions */}
        <div style={{ marginBottom: 24 }}>
          <FuturePredictions
            lastYearHeatingKwh={stats.totalHeating}
            lastYearAvgTemp={
              heatingCurveData.length > 0
                ? Math.round(
                    (heatingCurveData.reduce(
                      (sum, d) => sum + (d.avgOutdoor || 0),
                      0,
                    ) /
                      heatingCurveData.filter((d) => d.avgOutdoor !== null)
                        .length) *
                      10,
                  ) / 10
                : null
            }
            currentRates={(() => {
              const creds = getOctopusCredentials();
              if (!creds?.peakRate || !creds?.offPeakRate) return null;
              return {
                peakRate: creds.peakRate,
                offPeakRate: creds.offPeakRate,
                offPeakPercentage: 50, // Estimate - could be refined with actual consumption data
              };
            })()}
            monthlyData={monthly}
          />
        </div>

        {/* Charts */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
            gap: 16,
            marginBottom: 24,
          }}
        >
          {/* Temperature Chart */}
          <Card showDemoTab={showDemoBanner}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CardLabel>Temperature History (24h)</CardLabel>
              <InfoTooltip text="Shows outdoor, room, flow, and tank temperatures over the last 24 hours. Flow temp is the water leaving the heat pump. Tank is your hot water cylinder." />
            </div>
            <div style={{ height: 200, marginTop: 16 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={tempChart}>
                  <XAxis
                    dataKey="time"
                    tick={{ fontSize: 11, fill: "#666" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#666" }}
                    axisLine={false}
                    tickLine={false}
                    domain={["auto", "auto"]}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#1a1a1a",
                      border: "1px solid #333",
                      borderRadius: 8,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="outdoor"
                    stroke="#06b6d4"
                    strokeWidth={2}
                    dot={false}
                    name="Outside"
                  />
                  <Line
                    type="monotone"
                    dataKey="room"
                    stroke="#22c55e"
                    strokeWidth={2}
                    dot={false}
                    name="Room"
                  />
                  <Line
                    type="monotone"
                    dataKey="flow"
                    stroke="#f97316"
                    strokeWidth={2}
                    dot={false}
                    name="Flow"
                  />
                  <Line
                    type="monotone"
                    dataKey="tank"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    dot={false}
                    name="Tank"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Daily Energy Chart */}
          <Card showDemoTab={showDemoBanner}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CardLabel>Daily Energy (14 days)</CardLabel>
              <InfoTooltip text="Daily electricity consumption split by heating and hot water (DHW). Useful to see day-to-day variation." />
            </div>
            <div style={{ height: 200, marginTop: 16 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChart}>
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
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#1a1a1a",
                      border: "1px solid #333",
                      borderRadius: 8,
                    }}
                  />
                  <Bar
                    dataKey="heating"
                    fill="#f97316"
                    radius={[4, 4, 0, 0]}
                    name="Heating"
                  />
                  <Bar
                    dataKey="dhw"
                    fill="#3b82f6"
                    radius={[4, 4, 0, 0]}
                    name="Hot Water"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>

        {/* Energy Usage & Weather */}
        <Card style={{ marginBottom: 24 }} showDemoTab={showDemoBanner}>
          <div
            style={{
              display: "flex",
              flexDirection: isMobile ? "column" : "row",
              justifyContent: "space-between",
              alignItems: isMobile ? "stretch" : "flex-start",
              gap: isMobile ? 8 : 0,
              marginBottom: 16,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CardLabel>Energy Usage vs Weather</CardLabel>
              <InfoTooltip
                text={`Shows your daily energy consumption (kWh) alongside outdoor temperature.\n\nColder days need more heating, so you'll see the orange heating area rise when the cyan temperature line drops.`}
              />
            </div>
            <div
              style={{
                display: "flex",
                gap: 24,
                textAlign: isMobile ? "left" : "right",
              }}
            >
              <div>
                <div style={{ fontSize: 11, color: "#666" }}>14-Day Total</div>
                <div
                  style={{
                    fontSize: isMobile ? 20 : 28,
                    fontWeight: 700,
                    color: "#f97316",
                  }}
                >
                  {totalPeriodEnergy}
                  <span
                    style={{ fontSize: 14, fontWeight: 400, color: "#888" }}
                  >
                    {" "}
                    kWh
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div style={{ height: isMobile ? 180 : 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={energyChartData}>
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: isMobile ? 9 : 11, fill: "#666" }}
                  axisLine={false}
                  tickLine={false}
                  interval={isMobile ? "preserveStartEnd" : 0}
                />
                <YAxis
                  yAxisId="kwh"
                  tick={{ fontSize: isMobile ? 9 : 11, fill: "#666" }}
                  axisLine={false}
                  tickLine={false}
                  width={isMobile ? 30 : 35}
                  unit=" kWh"
                />
                <YAxis
                  yAxisId="temp"
                  orientation="right"
                  tick={{ fontSize: isMobile ? 9 : 11, fill: "#06b6d4" }}
                  axisLine={false}
                  tickLine={false}
                  domain={[-5, 20]}
                  width={isMobile ? 28 : 35}
                  unit="°C"
                />
                <Tooltip
                  contentStyle={{
                    background: "#1a1a1a",
                    border: "1px solid #333",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Area
                  yAxisId="kwh"
                  type="monotone"
                  dataKey="heating"
                  fill="#f97316"
                  fillOpacity={0.2}
                  stroke="#f97316"
                  strokeWidth={2}
                  dot={isMobile ? false : { r: 3, fill: "#f97316" }}
                  name="Heating"
                />
                <Area
                  yAxisId="kwh"
                  type="monotone"
                  dataKey="dhw"
                  fill="#3b82f6"
                  fillOpacity={0.2}
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={isMobile ? false : { r: 3, fill: "#3b82f6" }}
                  name="Hot Water"
                />
                <Line
                  yAxisId="temp"
                  type="monotone"
                  dataKey="outdoor"
                  stroke="#06b6d4"
                  strokeWidth={2}
                  dot={isMobile ? false : { r: 3, fill: "#06b6d4" }}
                  name="Outdoor °C"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div
            style={{
              display: "flex",
              gap: 20,
              marginTop: 12,
              fontSize: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 12,
                  height: 12,
                  background: "#f97316",
                  borderRadius: 2,
                }}
              />
              <span style={{ color: "#ccc" }}>Heating (kWh)</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 12,
                  height: 12,
                  background: "#3b82f6",
                  borderRadius: 2,
                }}
              />
              <span style={{ color: "#888" }}>Hot Water (kWh)</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 14,
                  height: 3,
                  background: "#06b6d4",
                  borderRadius: 2,
                }}
              />
              <span style={{ color: "#888" }}>Temperature</span>
            </div>
          </div>
        </Card>

        {/* Heating Curve Analysis */}
        <Card style={{ marginBottom: 24 }} showDemoTab={showDemoBanner}>
          <div
            style={{
              display: "flex",
              flexDirection: isMobile ? "column" : "row",
              justifyContent: "space-between",
              alignItems: isMobile ? "stretch" : "flex-start",
              gap: isMobile ? 12 : 0,
              marginBottom: 16,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <CardLabel>Heating Curve Analysis</CardLabel>
              <InfoTooltip
                text={`Shows flow temp, outdoor temp, and estimated COP over time.\n\nCOP (Coefficient of Performance) is estimated from the temperature lift (flow - outdoor). Lower flow temps = smaller lift = better COP.\n\nThe purple line shows estimated COP based on thermodynamics. Values above 3 (dashed line) are good.\n\n⚠️ COP shown is a rough estimate based on Carnot efficiency (35% factor). Actual COP depends on your specific unit, installation, and operating conditions. For accurate COP, you'd need to measure heat output directly.\n\nTip: If your room stays comfortable, try lowering your heating curve to improve efficiency.`}
              />
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: isMobile ? 8 : 16,
                justifyContent: isMobile ? "space-between" : "flex-end",
                flexWrap: "wrap",
              }}
            >
              {/* View Toggle */}
              <div style={{ display: "flex", gap: 4 }}>
                {(["hourly", "daily", "weekly"] as const).map((view) => (
                  <button
                    key={view}
                    onClick={() => setCurveView(view)}
                    style={{
                      padding: isMobile ? "4px 8px" : "4px 10px",
                      fontSize: 11,
                      fontWeight: 500,
                      background: curveView === view ? "#333" : "transparent",
                      border: "1px solid #333",
                      borderRadius: 4,
                      color: curveView === view ? "#fff" : "#666",
                      cursor: "pointer",
                      textTransform: "capitalize",
                    }}
                  >
                    {view}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: isMobile ? 12 : 20 }}>
                {hasEnoughData && avgCOP && (
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 10, color: "#666" }}>Est. COP</div>
                    <div
                      style={{
                        fontSize: isMobile ? 20 : 28,
                        fontWeight: 700,
                        color:
                          avgCOP >= 4.5
                            ? "#22c55e"
                            : avgCOP >= 3.5
                              ? "#84cc16"
                              : avgCOP >= 2.5
                                ? "#f59e0b"
                                : "#ef4444",
                      }}
                    >
                      {avgCOP}
                    </div>
                  </div>
                )}
                {hasEnoughData && avgFlowTemp && (
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 10, color: "#666" }}>Avg Flow</div>
                    <div
                      style={{
                        fontSize: isMobile ? 20 : 28,
                        fontWeight: 700,
                        color:
                          avgFlowTemp <= 35
                            ? "#22c55e"
                            : avgFlowTemp <= 45
                              ? "#f59e0b"
                              : "#ef4444",
                      }}
                    >
                      {avgFlowTemp}
                      <span
                        style={{ fontSize: 14, fontWeight: 400, color: "#888" }}
                      >
                        °C
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div style={{ height: 280 }}>
            {!hasEnoughData ? (
              <div
                style={{
                  height: "100%",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#666",
                  textAlign: "center",
                }}
              >
                <Clock
                  style={{
                    width: 40,
                    height: 40,
                    marginBottom: 20,
                    color: "#555",
                  }}
                />

                <div
                  style={{
                    fontSize: 17,
                    marginBottom: 8,
                    color: "#ccc",
                    fontWeight: 500,
                  }}
                >
                  Collecting data...
                </div>

                <div style={{ fontSize: 13, color: "#666", marginBottom: 20 }}>
                  {curveView === "hourly"
                    ? `${heatingCurveHourly.length} of 3 readings needed`
                    : `${heatingCurveData.length} data points`}
                </div>

                <div style={{ fontSize: 13, color: "#555", marginBottom: 6 }}>
                  {(stats.readingCount ?? 0) < 10 ? (
                    <>
                      <span style={{ color: "#22c55e" }}>● Fast mode</span> —
                      syncing every minute
                    </>
                  ) : (stats.readingCount ?? 0) < 30 ? (
                    <>
                      <span style={{ color: "#f59e0b" }}>● Building</span> —
                      syncing every 5 mins
                    </>
                  ) : (
                    <>
                      <span style={{ color: "#3b82f6" }}>● Normal</span> —
                      syncing every 15 mins
                    </>
                  )}
                </div>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={
                    isMobile && curveView === "hourly"
                      ? heatingCurveData.filter((_, i) => i % 2 === 0)
                      : heatingCurveData
                  }
                >
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: isMobile ? 9 : 11, fill: "#666" }}
                    axisLine={false}
                    tickLine={false}
                    interval={isMobile ? "preserveStartEnd" : 0}
                  />
                  <YAxis
                    yAxisId="temp"
                    tick={{ fontSize: isMobile ? 9 : 11, fill: "#666" }}
                    axisLine={false}
                    tickLine={false}
                    domain={[0, 50]}
                    width={isMobile ? 30 : 35}
                    unit="°C"
                  />
                  <YAxis
                    yAxisId="cop"
                    orientation="right"
                    tick={{ fontSize: isMobile ? 9 : 11, fill: "#a855f7" }}
                    axisLine={false}
                    tickLine={false}
                    domain={[0, 8]}
                    width={isMobile ? 24 : 30}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#1a1a1a",
                      border: "1px solid #333",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <ReferenceLine
                    yAxisId="cop"
                    y={3}
                    stroke="#444"
                    strokeDasharray="3 3"
                  />
                  <Area
                    yAxisId="temp"
                    type="monotone"
                    dataKey="avgFlow"
                    fill="#f97316"
                    fillOpacity={0.2}
                    stroke="#f97316"
                    strokeWidth={2}
                    dot={isMobile ? false : { r: 3, fill: "#f97316" }}
                    name="Flow Temp"
                  />
                  <Line
                    yAxisId="temp"
                    type="monotone"
                    dataKey="avgOutdoor"
                    stroke="#06b6d4"
                    strokeWidth={2}
                    dot={isMobile ? false : { r: 3, fill: "#06b6d4" }}
                    name="Outdoor Temp"
                  />
                  <Line
                    yAxisId="temp"
                    type="monotone"
                    dataKey="avgRoom"
                    stroke="#22c55e"
                    strokeWidth={2}
                    strokeDasharray="4 2"
                    dot={isMobile ? false : { r: 2, fill: "#22c55e" }}
                    name="Room Temp"
                  />
                  {curveView === "hourly" && (
                    <Line
                      yAxisId="temp"
                      type="stepAfter"
                      dataKey="roomSetpoint"
                      stroke="#84cc16"
                      strokeWidth={1.5}
                      strokeDasharray="6 3"
                      dot={false}
                      name="Target Temp"
                    />
                  )}
                  <Line
                    yAxisId="cop"
                    type="monotone"
                    dataKey="cop"
                    stroke="#a855f7"
                    strokeWidth={2.5}
                    dot={isMobile ? false : { r: 4, fill: "#a855f7" }}
                    name="Est. COP"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>

          <div
            style={{
              display: "flex",
              gap: 20,
              marginTop: 12,
              fontSize: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 12,
                  height: 12,
                  background: "#f97316",
                  borderRadius: 2,
                }}
              />
              <span style={{ color: "#ccc" }}>Flow Temp</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 14,
                  height: 3,
                  background: "#06b6d4",
                  borderRadius: 2,
                }}
              />
              <span style={{ color: "#888" }}>Outdoor Temp</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 14,
                  height: 0,
                  borderTop: "2px dashed #22c55e",
                }}
              />
              <span style={{ color: "#888" }}>Room Temp</span>
            </div>
            {curveView === "hourly" && (
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div
                  style={{
                    width: 14,
                    height: 0,
                    borderTop: "1.5px dashed #84cc16",
                  }}
                />
                <span style={{ color: "#888" }}>Target Temp</span>
              </div>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 14,
                  height: 3,
                  background: "#a855f7",
                  borderRadius: 2,
                }}
              />
              <span style={{ color: "#a855f7" }}>Est. COP (right axis)</span>
            </div>
          </div>

          {/* COP Improvement Insight - only show when we have enough data */}
        </Card>

        {/* Monthly Chart - Full Width */}
        <Card style={{ marginBottom: 24 }} showDemoTab={showDemoBanner}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <CardLabel>Monthly Energy Trends</CardLabel>
            <InfoTooltip text="Monthly total energy usage alongside average outdoor temperature. Energy rises as temperature drops in winter." />
          </div>
          <div style={{ height: 220, marginTop: 16 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={monthlyChart}>
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 11, fill: "#666" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="kwh"
                  tick={{ fontSize: 11, fill: "#666" }}
                  axisLine={false}
                  tickLine={false}
                  width={40}
                  unit=" kWh"
                />
                <YAxis
                  yAxisId="temp"
                  orientation="right"
                  tick={{ fontSize: 11, fill: "#06b6d4" }}
                  axisLine={false}
                  tickLine={false}
                  domain={[-5, 25]}
                  width={35}
                  unit="°C"
                />
                <Tooltip
                  contentStyle={{
                    background: "#1a1a1a",
                    border: "1px solid #333",
                    borderRadius: 8,
                  }}
                  formatter={(value, name) => {
                    if (name === "Avg Temp")
                      return value != null ? [`${value}°C`, name] : ["—", name];
                    return [value, name];
                  }}
                />
                <Area
                  yAxisId="kwh"
                  type="monotone"
                  dataKey="heating"
                  fill="#f97316"
                  fillOpacity={0.15}
                  stroke="#f97316"
                  strokeWidth={2}
                  name="Heating"
                />
                <Area
                  yAxisId="kwh"
                  type="monotone"
                  dataKey="dhw"
                  fill="#3b82f6"
                  fillOpacity={0.15}
                  stroke="#3b82f6"
                  strokeWidth={2}
                  name="Hot Water"
                />
                <Line
                  yAxisId="temp"
                  type="monotone"
                  dataKey="avgTemp"
                  stroke="#06b6d4"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#06b6d4" }}
                  name="Avg Temp"
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div
            style={{
              display: "flex",
              gap: 20,
              marginTop: 8,
              fontSize: 12,
              justifyContent: "center",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 12,
                  height: 12,
                  background: "#f97316",
                  borderRadius: 2,
                }}
              />
              <span style={{ color: "#888" }}>Heating</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 12,
                  height: 12,
                  background: "#3b82f6",
                  borderRadius: 2,
                }}
              />
              <span style={{ color: "#888" }}>Hot Water</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div
                style={{
                  width: 14,
                  height: 3,
                  background: "#06b6d4",
                  borderRadius: 2,
                }}
              />
              <span style={{ color: "#888" }}>Avg Temp</span>
            </div>
          </div>
        </Card>

        {/* Tables */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
            gap: 16,
          }}
        >
          {/* Daily Table */}
          <Card showDemoTab={showDemoBanner}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CardLabel>Daily Breakdown</CardLabel>
              <InfoTooltip text="Eff. = kWh per degree of heat demand. Lower is more efficient. Days with no heating demand may show unusual values." />
            </div>
            <div
              style={{
                marginTop: 12,
                maxHeight: 300,
                overflowY: "auto",
                overflowX: "auto",
              }}
            >
              <table
                style={{
                  width: "100%",
                  fontSize: isMobile ? 11 : 13,
                  borderCollapse: "collapse",
                  minWidth: isMobile ? 350 : undefined,
                }}
              >
                <thead>
                  <tr style={{ borderBottom: "1px solid #333" }}>
                    <th
                      style={{
                        textAlign: "left",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      Date
                    </th>
                    <th
                      style={{
                        textAlign: "right",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      Heating
                    </th>
                    <th
                      style={{
                        textAlign: "right",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      DHW
                    </th>
                    <th
                      style={{
                        textAlign: "right",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      Outdoor
                    </th>
                    <th
                      style={{
                        textAlign: "right",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      Eff.
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((row) => (
                    <tr
                      key={row.date}
                      style={{ borderBottom: "1px solid #222" }}
                    >
                      <td style={{ padding: "10px 0" }}>
                        {format(parseISO(row.date), "EEE d MMM")}
                      </td>
                      <td
                        style={{
                          padding: "10px 0",
                          textAlign: "right",
                          color: "#f97316",
                        }}
                      >
                        {row.heating ?? "—"}
                      </td>
                      <td
                        style={{
                          padding: "10px 0",
                          textAlign: "right",
                          color: "#3b82f6",
                        }}
                      >
                        {row.dhw ?? "—"}
                      </td>
                      <td
                        style={{
                          padding: "10px 0",
                          textAlign: "right",
                          color: "#888",
                        }}
                      >
                        {row.mean_outdoor_c ?? "—"}°
                      </td>
                      <td style={{ padding: "10px 0", textAlign: "right" }}>
                        <EfficiencyBadge value={row.heating_per_hdd} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Monthly Table */}
          <Card showDemoTab={showDemoBanner}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CardLabel>Monthly Breakdown</CardLabel>
              <InfoTooltip text="Avg Temp = average outdoor temperature. Heat Demand = total temperature gap to overcome (colder = higher). Eff. = kWh per degree of demand (lower is better)." />
            </div>
            <div
              style={{
                marginTop: 12,
                maxHeight: 300,
                overflowY: "auto",
                overflowX: "auto",
              }}
            >
              <table
                style={{
                  width: "100%",
                  fontSize: isMobile ? 11 : 13,
                  borderCollapse: "collapse",
                  minWidth: isMobile ? 350 : undefined,
                }}
              >
                <thead>
                  <tr style={{ borderBottom: "1px solid #333" }}>
                    <th
                      style={{
                        textAlign: "left",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      Month
                    </th>
                    <th
                      style={{
                        textAlign: "right",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      Heating
                    </th>
                    <th
                      style={{
                        textAlign: "right",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      DHW
                    </th>
                    <th
                      style={{
                        textAlign: "right",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      Avg Temp
                    </th>
                    <th
                      style={{
                        textAlign: "right",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      Heat Demand
                    </th>
                    <th
                      style={{
                        textAlign: "right",
                        padding: "8px 0",
                        color: "#888",
                        fontWeight: 500,
                      }}
                    >
                      Eff.
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...monthly].reverse().map((row) => (
                    <tr
                      key={row.month}
                      style={{ borderBottom: "1px solid #222" }}
                    >
                      <td style={{ padding: "10px 0" }}>
                        {format(parseISO(row.month + "-01"), "MMM yyyy")}
                      </td>
                      <td
                        style={{
                          padding: "10px 0",
                          textAlign: "right",
                          color: "#f97316",
                        }}
                      >
                        {row.heating ?? "—"}
                      </td>
                      <td
                        style={{
                          padding: "10px 0",
                          textAlign: "right",
                          color: "#3b82f6",
                        }}
                      >
                        {row.dhw ?? "—"}
                      </td>
                      <td
                        style={{
                          padding: "10px 0",
                          textAlign: "right",
                          color: "#06b6d4",
                        }}
                      >
                        {row.avg_temp != null ? `${row.avg_temp}°C` : "—"}
                      </td>
                      <td
                        style={{
                          padding: "10px 0",
                          textAlign: "right",
                          color: "#888",
                        }}
                      >
                        {row.hdd ?? "—"}
                      </td>
                      <td style={{ padding: "10px 0", textAlign: "right" }}>
                        <EfficiencyBadge value={row.heating_per_hdd} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {/* Footer */}
        <footer
          style={{
            textAlign: "center",
            padding: "32px 0 16px",
            color: "#555",
            fontSize: 12,
          }}
        >
          Heat Demand = temperature gap × days (base 15.5°C) · Lower Eff. = more
          efficient
        </footer>
      </main>
    </div>
  );
}

// Reusable components

function Card({
  children,
  accent,
  style,
  showDemoTab,
}: {
  children: React.ReactNode;
  accent?: string;
  style?: React.CSSProperties;
  showDemoTab?: boolean;
}) {
  return (
    <div
      style={{
        background: "#111",
        border: "1px solid #222",
        borderRadius: 12,
        padding: 16,
        borderTop: accent ? `3px solid ${accent}` : undefined,
        overflow: "visible",
        minWidth: 0,
        position: "relative",
        ...style,
      }}
    >
      {showDemoTab && (
        <div
          style={{
            position: "absolute",
            top: 12,
            right: -8,
            background: "linear-gradient(135deg, #f97316, #ea580c)",
            color: "#fff",
            fontSize: 9,
            fontWeight: 700,
            padding: "4px 8px 4px 6px",
            borderRadius: "4px 0 0 4px",
            letterSpacing: "0.5px",
            boxShadow: "0 2px 4px rgba(0,0,0,0.3)",
            display: "flex",
            alignItems: "center",
            gap: 3,
          }}
        >
          <FlaskConical style={{ width: 10, height: 10 }} />
          DEMO
        </div>
      )}
      {children}
    </div>
  );
}

function CardLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: 12,
        color: "#888",
        textTransform: "uppercase",
        letterSpacing: "0.5px",
      }}
    >
      {children}
    </div>
  );
}

function BigNumber({
  value,
  unit,
  color,
}: {
  value: number | string | null | undefined;
  unit: string;
  color: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 4,
        marginTop: 8,
        flexWrap: "wrap",
      }}
    >
      <span
        style={{ fontSize: "clamp(20px, 5vw, 32px)", fontWeight: 600, color }}
      >
        {value ?? "—"}
      </span>
      <span style={{ fontSize: 14, color: "#666" }}>{unit}</span>
    </div>
  );
}

function StatusIndicator({
  on,
  label,
  color,
}: {
  on: boolean;
  label: string;
  color: string;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div
        style={{
          width: 12,
          height: 12,
          borderRadius: "50%",
          background: on ? color : "#333",
          boxShadow: on ? `0 0 8px ${color}` : "none",
          flexShrink: 0,
        }}
      />
      <span
        style={{ fontSize: 14, color: on ? "#fff" : "#666", lineHeight: 1 }}
      >
        {label}
      </span>
    </div>
  );
}

function EfficiencyBadge({ value }: { value: number | null }) {
  if (value === null) return <span style={{ color: "#555" }}>—</span>;

  let color = "#22c55e";
  if (value > 3) color = "#eab308";
  if (value > 5) color = "#ef4444";

  return (
    <span
      style={{
        color,
        fontWeight: 500,
      }}
    >
      {value.toFixed(2)}
    </span>
  );
}

function SyncStatusBar({
  lastReading,
  lastWeather,
  oldestReading,
  readingCount,
}: {
  lastReading: string | null;
  lastWeather: string | null;
  oldestReading?: string | null;
  readingCount?: number;
}) {
  const [now, setNow] = useState(new Date());

  // Update "now" every minute to keep the countdown fresh
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(interval);
  }, []);

  // Calculate sync interval based on reading count (matches ClientDashboard logic)
  const getSyncIntervalMins = (count: number | undefined): number => {
    if (!count || count < 10) return 1; // 1 minute - bootstrap quickly
    if (count < 30) return 5; // 5 minutes - still building
    return 15; // 15 minutes - normal operation
  };

  const formatTimeAgo = (timestamp: string | null): string => {
    if (!timestamp) return "Never";
    const date = parseISO(timestamp);
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);

    if (diffMins < 1) return "Just now";
    if (diffMins === 1) return "1 min ago";
    if (diffMins < 60) return `${diffMins} mins ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours === 1) return "1 hour ago";
    if (diffHours < 24) return `${diffHours} hours ago`;
    return format(date, "dd MMM HH:mm");
  };

  const formatDataAge = (
    oldest: string | null | undefined,
    count?: number,
  ): string => {
    if (!oldest || !count) return "No data yet";
    const date = parseISO(oldest);
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    let timeSpan: string;
    if (diffMins < 5) {
      timeSpan = "just started";
    } else if (diffMins < 60) {
      timeSpan = `collecting for ${diffMins} mins`;
    } else if (diffHours < 24) {
      timeSpan = `collecting for ${diffHours}h`;
    } else {
      timeSpan = `collecting for ${diffDays}d`;
    }

    return `${count} reading${count === 1 ? "" : "s"}, ${timeSpan}`;
  };

  const getNextSync = (
    lastSync: string | null,
    intervalMins: number,
  ): string => {
    if (!lastSync) return "Soon";
    const lastDate = parseISO(lastSync);
    const nextDate = new Date(lastDate.getTime() + intervalMins * 60000);
    const diffMs = nextDate.getTime() - now.getTime();
    const diffMins = Math.floor(diffMs / 60000);

    if (diffMins <= 0) return "Any moment";
    if (diffMins === 1) return "In 1 min";
    if (diffMins < 60) return `In ${diffMins} mins`;
    return `In ${Math.floor(diffMins / 60)}h ${diffMins % 60}m`;
  };

  const syncIntervalMins = getSyncIntervalMins(readingCount);

  const isStale = (
    timestamp: string | null,
    thresholdMins: number,
  ): boolean => {
    if (!timestamp) return true;
    const date = parseISO(timestamp);
    const diffMs = now.getTime() - date.getTime();
    return diffMs > thresholdMins * 60000;
  };

  const readingStale = isStale(lastReading, 20); // Stale if > 20 mins
  const weatherStale = isStale(lastWeather, 70); // Stale if > 70 mins

  return (
    <div
      style={{
        background: "#0d0d0d",
        borderBottom: "1px solid #222",
        padding: "8px 12px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        fontSize: 11,
        color: "#666",
        flexWrap: "wrap",
        overflowX: "hidden",
      }}
    >
      {/* Data Age Indicator */}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <Database style={{ width: 12, height: 12, color: "#8b5cf6" }} />
        <span style={{ color: "#888" }}>History:</span>
        <span style={{ color: "#a78bfa" }}>
          {formatDataAge(oldestReading, readingCount)}
        </span>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <div
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: readingStale ? "#ef4444" : "#22c55e",
              boxShadow: readingStale ? "0 0 4px #ef4444" : "0 0 4px #22c55e",
            }}
          />
          <span style={{ color: "#888" }}>Last sync:</span>
          <span style={{ color: readingStale ? "#ef4444" : "#aaa" }}>
            {formatTimeAgo(lastReading)}
          </span>
          <span style={{ color: "#555" }}>•</span>
          <span style={{ color: "#666" }}>
            Next: {getNextSync(lastReading, syncIntervalMins)}
          </span>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <div
          style={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: weatherStale ? "#ef4444" : "#22c55e",
            boxShadow: weatherStale ? "0 0 4px #ef4444" : "0 0 4px #22c55e",
          }}
        />
        <span style={{ color: "#888" }}>Weather:</span>
        <span style={{ color: weatherStale ? "#ef4444" : "#aaa" }}>
          {formatTimeAgo(lastWeather)}
        </span>
        <span style={{ color: "#555" }}>•</span>
        <span style={{ color: "#666" }}>
          Next: {getNextSync(lastWeather, 60)}
        </span>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <Clock style={{ width: 12, height: 12, color: "#555" }} />
        <span style={{ color: "#555" }}>Auto-sync active</span>
      </div>
    </div>
  );
}

function InfoTooltip({ text }: { text: string }) {
  const [show, setShow] = useState(false);
  const isMobile = useIsMobile();

  // Desktop: simple hover tooltip
  if (!isMobile) {
    return (
      <div
        style={{ position: "relative", display: "inline-block" }}
        onMouseEnter={() => setShow(true)}
        onMouseLeave={() => setShow(false)}
      >
        <Info
          style={{
            width: 14,
            height: 14,
            color: "#666",
            cursor: "help",
          }}
        />
        {show && (
          <div
            style={{
              position: "absolute",
              top: "100%",
              left: 0,
              marginTop: 8,
              padding: 12,
              background: "#1a1a1a",
              border: "1px solid #333",
              borderRadius: 8,
              fontSize: 12,
              color: "#ccc",
              whiteSpace: "pre-line",
              lineHeight: 1.5,
              width: 280,
              zIndex: 1000,
              boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
            }}
          >
            {text}
          </div>
        )}
      </div>
    );
  }

  // Mobile: centered modal overlay (tap to open/close)
  return (
    <div
      style={{ position: "relative", display: "inline-block" }}
      onClick={() => setShow(!show)}
    >
      <Info
        style={{
          width: 14,
          height: 14,
          color: "#666",
          cursor: "pointer",
        }}
      />
      {show && (
        <>
          <div
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(0,0,0,0.5)",
              zIndex: 1000,
            }}
            onClick={() => setShow(false)}
          />
          <div
            style={{
              position: "fixed",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              padding: 16,
              background: "#1a1a1a",
              border: "1px solid #333",
              borderRadius: 12,
              fontSize: 13,
              color: "#ccc",
              whiteSpace: "pre-line",
              lineHeight: 1.6,
              width: "min(320px, calc(100vw - 32px))",
              maxHeight: "80vh",
              overflowY: "auto",
              zIndex: 1001,
              boxShadow: "0 8px 32px rgba(0,0,0,0.6)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {text}
            <button
              onClick={() => setShow(false)}
              style={{
                display: "block",
                marginTop: 12,
                padding: "8px 16px",
                background: "#333",
                border: "none",
                borderRadius: 6,
                color: "#fff",
                fontSize: 12,
                cursor: "pointer",
                width: "100%",
              }}
            >
              Close
            </button>
          </div>
        </>
      )}
    </div>
  );
}

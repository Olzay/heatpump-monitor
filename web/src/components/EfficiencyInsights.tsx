"use client";

import { useState, useEffect } from "react";
import {
  TrendingUp,
  TrendingDown,
  Zap,
  Clock,
  Thermometer,
  Lightbulb,
  CheckCircle,
  AlertTriangle,
  Target,
} from "lucide-react";
import { getElectricityConsumption, getEnergyDaily, type ElectricityConsumption, type EnergyDaily } from "@/lib/idb";
import { getOctopusCredentials } from "@/lib/credentials";

interface EfficiencyInsightsProps {
  avgFlowTemp: number | null;
  avgOutdoorTemp: number | null;
  avgCOP: number | null;
  dailyEnergy: Array<{
    date: string;
    heating: number | null;
    dhw: number | null;
    mean_outdoor_c: number | null;
  }>;
}

interface InsightTip {
  type: "success" | "warning" | "info";
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: string;
}

// Off-peak hours for Intelligent Octopus Go (23:30-05:30 UTC)
const isOffPeak = (date: Date): boolean => {
  const hour = date.getUTCHours();
  const minute = date.getUTCMinutes();
  // 23:30 to 05:30 UTC
  return (hour === 23 && minute >= 30) || (hour >= 0 && hour < 5) || (hour === 5 && minute < 30);
};

export default function EfficiencyInsights({
  avgFlowTemp,
  avgOutdoorTemp,
  avgCOP,
  dailyEnergy,
}: EfficiencyInsightsProps) {
  const [electricityData, setElectricityData] = useState<ElectricityConsumption[]>([]);
  const [heatPumpEnergy, setHeatPumpEnergy] = useState<EnergyDaily[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasOctopus, setHasOctopus] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const creds = getOctopusCredentials();
      setHasOctopus(creds !== null);

      const [elec, energy] = await Promise.all([
        getElectricityConsumption(14),
        getEnergyDaily(14),
      ]);
      
      setElectricityData(elec);
      setHeatPumpEnergy(energy);
    } catch (e) {
      console.error("Failed to load efficiency data:", e);
    } finally {
      setLoading(false);
    }
  };

  // Calculate off-peak usage percentage
  const offPeakStats = (() => {
    if (electricityData.length === 0) return null;

    let offPeakKwh = 0;
    let peakKwh = 0;

    for (const reading of electricityData) {
      const date = new Date(reading.interval_start);
      if (isOffPeak(date)) {
        offPeakKwh += reading.consumption;
      } else {
        peakKwh += reading.consumption;
      }
    }

    const total = offPeakKwh + peakKwh;
    const offPeakPercent = total > 0 ? Math.round((offPeakKwh / total) * 100) : 0;

    return {
      offPeakKwh: Math.round(offPeakKwh * 10) / 10,
      peakKwh: Math.round(peakKwh * 10) / 10,
      total: Math.round(total * 10) / 10,
      offPeakPercent,
    };
  })();

  // Calculate energy per degree day (efficiency metric)
  const energyPerDegree = (() => {
    if (dailyEnergy.length === 0) return null;

    const validDays = dailyEnergy.filter(
      d => d.heating !== null && d.mean_outdoor_c !== null && d.mean_outdoor_c < 15
    );

    if (validDays.length === 0) return null;

    // Calculate heating degree days (base 15.5°C is UK standard)
    const BASE_TEMP = 15.5;
    let totalHDD = 0;
    let totalHeating = 0;

    for (const day of validDays) {
      const hdd = Math.max(0, BASE_TEMP - (day.mean_outdoor_c ?? 0));
      totalHDD += hdd;
      totalHeating += day.heating ?? 0;
    }

    if (totalHDD === 0) return null;

    return {
      kwhPerHdd: Math.round((totalHeating / totalHDD) * 10) / 10,
      totalHDD: Math.round(totalHDD),
      totalHeating: Math.round(totalHeating),
      days: validDays.length,
    };
  })();

  // Calculate DHW efficiency (% running off-peak)
  const dhwOffPeakStats = (() => {
    if (electricityData.length === 0 || heatPumpEnergy.length === 0) return null;

    // Group electricity by date and time period
    const byDateAndPeriod = new Map<string, { offPeak: number; peak: number }>();
    
    for (const reading of electricityData) {
      const date = reading.interval_start.slice(0, 10);
      const isOff = isOffPeak(new Date(reading.interval_start));
      
      const existing = byDateAndPeriod.get(date) ?? { offPeak: 0, peak: 0 };
      if (isOff) {
        existing.offPeak += reading.consumption;
      } else {
        existing.peak += reading.consumption;
      }
      byDateAndPeriod.set(date, existing);
    }

    // We can't directly measure DHW timing, but we can look at early morning usage
    // as a proxy (DHW typically scheduled for off-peak hours)
    let earlyMorningKwh = 0;
    let totalKwh = 0;

    for (const reading of electricityData) {
      const hour = new Date(reading.interval_start).getUTCHours();
      totalKwh += reading.consumption;
      // 04:00-06:00 is typical DHW boost time
      if (hour >= 4 && hour < 6) {
        earlyMorningKwh += reading.consumption;
      }
    }

    return {
      earlyMorningKwh: Math.round(earlyMorningKwh * 10) / 10,
      earlyMorningPercent: totalKwh > 0 ? Math.round((earlyMorningKwh / totalKwh) * 100) : 0,
    };
  })();

  // Generate smart tips based on data
  const tips: InsightTip[] = [];

  // Flow temperature tip
  if (avgFlowTemp !== null) {
    if (avgFlowTemp > 45) {
      tips.push({
        type: "warning",
        icon: <Thermometer style={{ width: 16, height: 16 }} />,
        title: "Flow temperature is high",
        description: `Your average flow temp is ${avgFlowTemp}°C. If your rooms reach setpoint quickly, try lowering by 2-3°C.`,
        action: "Could improve COP by ~10%",
      });
    } else if (avgFlowTemp <= 40) {
      tips.push({
        type: "success",
        icon: <Thermometer style={{ width: 16, height: 16 }} />,
        title: "Flow temperature is efficient",
        description: `Your average flow temp of ${avgFlowTemp}°C is good for efficiency. Keep it up!`,
      });
    }
  }

  // Off-peak usage tip
  if (offPeakStats) {
    if (offPeakStats.offPeakPercent < 30) {
      tips.push({
        type: "warning",
        icon: <Clock style={{ width: 16, height: 16 }} />,
        title: "Low off-peak usage",
        description: `Only ${offPeakStats.offPeakPercent}% of electricity used during cheap rate (23:30-05:30).`,
        action: "Consider pre-heating before 05:30",
      });
    } else if (offPeakStats.offPeakPercent >= 50) {
      tips.push({
        type: "success",
        icon: <Clock style={{ width: 16, height: 16 }} />,
        title: "Good off-peak usage",
        description: `${offPeakStats.offPeakPercent}% of electricity used during cheap rate. Great scheduling!`,
      });
    }
  }

  // COP tip
  if (avgCOP !== null) {
    if (avgCOP < 2.5) {
      tips.push({
        type: "warning",
        icon: <TrendingDown style={{ width: 16, height: 16 }} />,
        title: "COP could be improved",
        description: `Estimated COP of ${avgCOP} is below optimal. Lower flow temps improve efficiency.`,
        action: "Target COP above 3.0",
      });
    } else if (avgCOP >= 3.5) {
      tips.push({
        type: "success",
        icon: <TrendingUp style={{ width: 16, height: 16 }} />,
        title: "Excellent efficiency",
        description: `Estimated COP of ${avgCOP} is very good. Your heat pump is running efficiently.`,
      });
    }
  }

  // Energy per HDD tip
  if (energyPerDegree && energyPerDegree.kwhPerHdd > 0) {
    if (energyPerDegree.kwhPerHdd > 5) {
      tips.push({
        type: "info",
        icon: <Target style={{ width: 16, height: 16 }} />,
        title: "High energy per degree-day",
        description: `Using ${energyPerDegree.kwhPerHdd} kWh per heating degree day. Check insulation and air leaks.`,
        action: "Well-insulated homes use 2-3 kWh/HDD",
      });
    } else if (energyPerDegree.kwhPerHdd <= 3) {
      tips.push({
        type: "success",
        icon: <Target style={{ width: 16, height: 16 }} />,
        title: "Good insulation efficiency",
        description: `${energyPerDegree.kwhPerHdd} kWh per heating degree day suggests good insulation.`,
      });
    }
  }

  // Calculate potential savings
  const potentialSavings = (() => {
    if (!offPeakStats || !hasOctopus) return null;

    const creds = getOctopusCredentials();
    if (!creds?.peakRate || !creds?.offPeakRate) return null;

    const currentCost = (offPeakStats.offPeakKwh * creds.offPeakRate + offPeakStats.peakKwh * creds.peakRate) / 100;
    
    // If we shifted 20% more to off-peak
    const shiftableKwh = offPeakStats.peakKwh * 0.2;
    const improvedCost = ((offPeakStats.offPeakKwh + shiftableKwh) * creds.offPeakRate + 
                         (offPeakStats.peakKwh - shiftableKwh) * creds.peakRate) / 100;
    
    const weeklyDays = 14;
    const monthlyMultiplier = 30 / weeklyDays;

    return {
      currentCost: Math.round(currentCost * 100) / 100,
      potentialCost: Math.round(improvedCost * 100) / 100,
      monthlySavings: Math.round((currentCost - improvedCost) * monthlyMultiplier * 100) / 100,
    };
  })();

  if (loading) {
    return (
      <Card>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
          <Lightbulb style={{ width: 18, height: 18, color: "#eab308" }} />
          <CardLabel>Efficiency Insights</CardLabel>
        </div>
        <div style={{ padding: 20, textAlign: "center", color: "#666" }}>
          Loading insights...
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
        <Lightbulb style={{ width: 18, height: 18, color: "#eab308" }} />
        <CardLabel>Efficiency Insights</CardLabel>
      </div>

      {/* Score Cards Row */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          gap: 12,
          marginBottom: 20,
        }}
      >
        {/* COP Score */}
        {avgCOP !== null && (
          <ScoreCard
            label="Est. COP"
            value={avgCOP.toString()}
            status={avgCOP >= 3.5 ? "good" : avgCOP >= 2.5 ? "ok" : "poor"}
            hint="Target: >3.0"
          />
        )}

        {/* Off-Peak Usage */}
        {offPeakStats && (
          <ScoreCard
            label="Off-Peak Usage"
            value={`${offPeakStats.offPeakPercent}%`}
            status={offPeakStats.offPeakPercent >= 50 ? "good" : offPeakStats.offPeakPercent >= 30 ? "ok" : "poor"}
            hint="23:30-05:30"
          />
        )}

        {/* Flow Temp */}
        {avgFlowTemp !== null && (
          <ScoreCard
            label="Avg Flow Temp"
            value={`${avgFlowTemp}°C`}
            status={avgFlowTemp <= 40 ? "good" : avgFlowTemp <= 45 ? "ok" : "poor"}
            hint="Lower = better"
          />
        )}

        {/* kWh per HDD */}
        {energyPerDegree && (
          <ScoreCard
            label="kWh per HDD"
            value={energyPerDegree.kwhPerHdd.toString()}
            status={energyPerDegree.kwhPerHdd <= 3 ? "good" : energyPerDegree.kwhPerHdd <= 5 ? "ok" : "poor"}
            hint="Insulation metric"
          />
        )}
      </div>

      {/* Potential Savings */}
      {potentialSavings && potentialSavings.monthlySavings > 1 && (
        <div
          style={{
            padding: 16,
            marginBottom: 16,
            borderRadius: 8,
            background: "linear-gradient(135deg, rgba(34, 197, 94, 0.1), rgba(16, 185, 129, 0.05))",
            border: "1px solid rgba(34, 197, 94, 0.2)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Zap style={{ width: 16, height: 16, color: "#22c55e" }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: "#22c55e" }}>
              Potential Savings
            </span>
          </div>
          <div style={{ fontSize: 12, color: "#888", lineHeight: 1.5 }}>
            By shifting 20% more usage to off-peak hours, you could save approximately{" "}
            <strong style={{ color: "#22c55e" }}>£{potentialSavings.monthlySavings}/month</strong>.
          </div>
        </div>
      )}

      {/* Tips */}
      {tips.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {tips.map((tip, i) => (
            <TipCard key={i} tip={tip} />
          ))}
        </div>
      )}

      {/* No tips state */}
      {tips.length === 0 && !loading && (
        <div
          style={{
            padding: 24,
            textAlign: "center",
            color: "#666",
            fontSize: 13,
          }}
        >
          <CheckCircle style={{ width: 24, height: 24, color: "#22c55e", marginBottom: 8 }} />
          <p>Your system is running well! Keep monitoring for optimization opportunities.</p>
        </div>
      )}
    </Card>
  );
}

function ScoreCard({
  label,
  value,
  status,
  hint,
}: {
  label: string;
  value: string;
  status: "good" | "ok" | "poor";
  hint?: string;
}) {
  const colors = {
    good: "#22c55e",
    ok: "#f59e0b",
    poor: "#ef4444",
  };

  return (
    <div
      style={{
        padding: 12,
        background: "#0a0a0a",
        borderRadius: 8,
        border: "1px solid #222",
      }}
    >
      <div style={{ fontSize: 10, color: "#666", marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, color: colors[status] }}>{value}</div>
      {hint && <div style={{ fontSize: 10, color: "#555", marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

function TipCard({ tip }: { tip: InsightTip }) {
  const bgColors = {
    success: "rgba(34, 197, 94, 0.1)",
    warning: "rgba(245, 158, 11, 0.1)",
    info: "rgba(59, 130, 246, 0.1)",
  };
  const borderColors = {
    success: "rgba(34, 197, 94, 0.2)",
    warning: "rgba(245, 158, 11, 0.2)",
    info: "rgba(59, 130, 246, 0.2)",
  };
  const iconColors = {
    success: "#22c55e",
    warning: "#f59e0b",
    info: "#3b82f6",
  };

  return (
    <div
      style={{
        padding: 12,
        borderRadius: 8,
        background: bgColors[tip.type],
        border: `1px solid ${borderColors[tip.type]}`,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <div style={{ color: iconColors[tip.type], marginTop: 1 }}>{tip.icon}</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#e5e5e5", marginBottom: 4 }}>
            {tip.title}
          </div>
          <div style={{ fontSize: 12, color: "#888", lineHeight: 1.4 }}>{tip.description}</div>
          {tip.action && (
            <div style={{ fontSize: 11, color: iconColors[tip.type], marginTop: 6, fontWeight: 500 }}>
              💡 {tip.action}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Card({ children, style = {} }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div
      style={{
        background: "#111",
        border: "1px solid #222",
        borderRadius: 12,
        padding: 20,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function CardLabel({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 13, color: "#888", fontWeight: 500 }}>{children}</div>;
}

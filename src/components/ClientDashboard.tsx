"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  RefreshCw,
  Settings as SettingsIcon,
  Flame,
  Wifi,
  WifiOff,
} from "lucide-react";
import Dashboard from "./Dashboard";
import Settings from "./Settings";
import { isSetupComplete, getSetupStatus } from "@/lib/credentials";
import { generateReport, type ReportData } from "@/lib/client-report";
import {
  fetchAndStoreDeviceData,
  fetchAndStoreWeather,
} from "@/lib/daikin-client";
import { getOctopusCredentials } from "@/lib/credentials";
import {
  getRecentConsumption,
  type ConsumptionReading,
} from "@/lib/octopus-client";
import {
  saveElectricityConsumption,
  type ElectricityConsumption,
} from "@/lib/idb";
import { useIsMobile } from "@/lib/useIsMobile";

type Mode = "setup" | "loading" | "dashboard" | "error";

export default function ClientDashboard() {
  const [mode, setMode] = useState<Mode>("loading");
  const [showSettings, setShowSettings] = useState(false);
  const [usingDummyData, setUsingDummyData] = useState(false);
  const isMobile = useIsMobile();
  const [data, setData] = useState<ReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [syncCooldown, setSyncCooldown] = useState(0); // Seconds remaining in cooldown
  const initialSyncDone = useRef(false);
  const syncIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Calculate sync interval based on reading count (bootstrap mode)
  const getSyncInterval = (readingCount: number): number => {
    if (readingCount < 10) return 60 * 1000; // 1 minute - bootstrap quickly
    if (readingCount < 30) return 5 * 60 * 1000; // 5 minutes - still building
    return 15 * 60 * 1000; // 15 minutes - normal operation
  };

  // Calculate cooldown based on reading count
  const getCooldownSeconds = (readingCount: number): number => {
    if (readingCount < 10) return 30; // 30 seconds during bootstrap
    if (readingCount < 30) return 60; // 1 minute while building
    return 60; // 1 minute normal
  };

  // Cooldown timer - counts down every second
  useEffect(() => {
    if (syncCooldown <= 0) return;
    const timer = setTimeout(() => setSyncCooldown(syncCooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [syncCooldown]);

  // Check if we're in dev mode (localhost)
  const isDevMode = typeof window !== "undefined" && 
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

  // Dummy data for dev mode
  const dummyData: ReportData = {
    monthly: [
      { month: "2024-10", heating: 320, dhw: 45, hdd: 180, heating_per_hdd: 1.78, avg_temp: 12 },
      { month: "2024-11", heating: 480, dhw: 52, hdd: 280, heating_per_hdd: 1.71, avg_temp: 8 },
      { month: "2024-12", heating: 620, dhw: 58, hdd: 350, heating_per_hdd: 1.77, avg_temp: 5 },
    ],
    daily: Array.from({ length: 14 }, (_, i) => {
      const date = new Date();
      date.setDate(date.getDate() - (13 - i));
      return {
        date: date.toISOString().slice(0, 10),
        heating: Math.round((15 + Math.random() * 20) * 10) / 10,
        dhw: Math.round((1.5 + Math.random() * 1) * 10) / 10,
        mean_outdoor_c: Math.round((3 + Math.random() * 8) * 10) / 10,
        hdd: Math.round((10 + Math.random() * 5) * 10) / 10,
        heating_per_hdd: Math.round((1.5 + Math.random() * 0.5) * 100) / 100,
      };
    }),
    current: {
      ts: new Date().toISOString(),
      outdoor_c: 6.5,
      leaving_water_c: 38,
      room_c: 20.5,
      tank_c: 48,
      room_setpoint: 21,
      dhw_setpoint: 50,
      climate_on: "on",
      dhw_on: "off",
    },
    readings: Array.from({ length: 48 }, (_, i) => {
      const date = new Date();
      date.setHours(date.getHours() - (47 - i));
      return {
        ts: date.toISOString(),
        outdoor_c: Math.round((4 + Math.random() * 6) * 10) / 10,
        room_c: Math.round((19.5 + Math.random() * 2) * 10) / 10,
        tank_c: Math.round((45 + Math.random() * 8) * 10) / 10,
        leaving_water_c: Math.round((35 + Math.random() * 10) * 10) / 10,
      };
    }),
    dailyTemps: Array.from({ length: 14 }, (_, i) => {
      const date = new Date();
      date.setDate(date.getDate() - (13 - i));
      return {
        date: date.toISOString().slice(0, 10),
        avg_outdoor: Math.round((5 + Math.random() * 5) * 10) / 10,
        min_outdoor: Math.round((1 + Math.random() * 3) * 10) / 10,
        max_outdoor: Math.round((8 + Math.random() * 5) * 10) / 10,
        avg_flow: Math.round((36 + Math.random() * 6) * 10) / 10,
        max_flow: Math.round((42 + Math.random() * 5) * 10) / 10,
        avg_room: Math.round((20 + Math.random() * 1) * 10) / 10,
      };
    }),
    hourlyTemps: Array.from({ length: 48 }, (_, i) => {
      const date = new Date();
      date.setHours(date.getHours() - (47 - i));
      return {
        ts: date.toISOString(),
        outdoor: Math.round((4 + Math.random() * 6) * 10) / 10,
        flow: Math.round((35 + Math.random() * 10) * 10) / 10,
        room: Math.round((19.5 + Math.random() * 2) * 10) / 10,
        roomSetpoint: 21,
      };
    }),
    stats: {
      totalHeating: 1420,
      totalDHW: 155,
      lastReading: new Date().toISOString(),
      lastWeather: new Date().toISOString(),
      oldestReading: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      readingCount: 2880,
    },
  };

  // Check setup status on mount
  useEffect(() => {
    const checkSetup = async () => {
      // Small delay to ensure localStorage is available
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Dev mode: always show dashboard with dummy data
      if (isDevMode && !isSetupComplete()) {
        console.log("[Dev Mode] Showing dashboard with dummy data");
        setData(dummyData);
        setUsingDummyData(true);
        setMode("dashboard");
        return;
      }

      if (!isSetupComplete()) {
        setMode("setup");
        setShowSettings(true);
      } else {
        // Load data from IndexedDB
        setUsingDummyData(false);
        await loadData();
      }
    };

    checkSetup();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadData = useCallback(async () => {
    try {
      const report = await generateReport();
      setData(report);
      setMode("dashboard");
      setError(null);
    } catch (e) {
      console.error("Failed to load data:", e);
      setError(e instanceof Error ? e.message : "Failed to load data");
      setMode("error");
    }
  }, []);

  const handleSync = useCallback(async () => {
    if (syncing || syncCooldown > 0) return;

    // Check if we're rate limited
    const rateLimitedUntil = localStorage.getItem("daikin_rate_limited_until");
    if (rateLimitedUntil && Date.now() < parseInt(rateLimitedUntil, 10)) {
      const resetTime = new Date(parseInt(rateLimitedUntil, 10));
      console.log(
        `Rate limited until ${resetTime.toLocaleString()}. Skipping sync.`,
      );
      return;
    }

    setSyncing(true);
    try {
      // Fetch device data
      const deviceResult = await fetchAndStoreDeviceData();
      if (!deviceResult.success) {
        // Check for rate limit (429)
        if (deviceResult.error?.includes("429")) {
          // Set rate limit flag for 1 hour (Daikin resets daily, but we'll retry in an hour)
          const resetTime = Date.now() + 60 * 60 * 1000;
          localStorage.setItem(
            "daikin_rate_limited_until",
            resetTime.toString(),
          );
          console.warn("Daikin API rate limit hit. Will retry in 1 hour.");
        } else {
          console.error("Device sync failed:", deviceResult.error);
        }
      } else {
        // Clear rate limit on success
        localStorage.removeItem("daikin_rate_limited_until");
      }

      // Fetch weather data
      const weatherResult = await fetchAndStoreWeather();
      if (!weatherResult.success) {
        console.error("Weather sync failed:", weatherResult.error);
      }

      // Fetch electricity data (if Octopus is configured)
      const octopusCreds = getOctopusCredentials();
      if (octopusCreds) {
        try {
          const consumption = await getRecentConsumption(7);
          const records: ElectricityConsumption[] = consumption.map(
            (r: ConsumptionReading) => ({
              interval_start: r.interval_start,
              interval_end: r.interval_end,
              consumption: r.consumption,
            }),
          );
          await saveElectricityConsumption(records);
          console.log(`[Sync] Saved ${records.length} electricity readings`);
        } catch (e) {
          console.error("Electricity sync failed:", e);
          // Don't fail the whole sync if Octopus fails
        }
      }

      // Reload data
      await loadData();
      setLastSync(new Date());

      // Set cooldown based on current reading count (use updated data)
      const readingCount = data?.stats?.readingCount ?? 0;
      setSyncCooldown(getCooldownSeconds(readingCount));
    } catch (e) {
      console.error("Sync failed:", e);
    } finally {
      setSyncing(false);
    }
  }, [syncing, syncCooldown, loadData, data?.stats?.readingCount]);

  // Auto-sync with dynamic interval based on reading count
  useEffect(() => {
    if (!isSetupComplete()) return;
    if (initialSyncDone.current) return; // Prevent double sync in strict mode
    initialSyncDone.current = true;

    // Initial sync (only once on mount)
    handleSync();

    return () => {
      if (syncIntervalRef.current) {
        clearInterval(syncIntervalRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Run only on mount

  // Update sync interval when reading count changes
  useEffect(() => {
    if (!isSetupComplete() || !data) return;

    // Clear existing interval
    if (syncIntervalRef.current) {
      clearInterval(syncIntervalRef.current);
    }

    const readingCount = data.stats?.readingCount ?? 0;
    const interval = getSyncInterval(readingCount);

    console.log(
      `[Sync] Reading count: ${readingCount}, sync interval: ${interval / 1000}s`,
    );

    syncIntervalRef.current = setInterval(() => {
      handleSync();
    }, interval);

    return () => {
      if (syncIntervalRef.current) {
        clearInterval(syncIntervalRef.current);
      }
    };
  }, [data?.stats?.readingCount, handleSync]);

  const handleSettingsClose = () => {
    setShowSettings(false);

    // Check if setup is now complete
    if (isSetupComplete()) {
      setMode("loading");
      loadData();
    }
  };

  // Setup mode - show welcome screen
  if (mode === "setup" && !showSettings) {
    return <WelcomeScreen onGetStarted={() => setShowSettings(true)} />;
  }

  // Loading mode
  if (mode === "loading") {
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
      </div>
    );
  }

  // Error mode
  if (mode === "error" || !data) {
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
          <p style={{ color: "#888", marginBottom: 16 }}>
            {error || "No data available"}
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
            <button
              onClick={() => loadData()}
              style={{
                padding: "10px 20px",
                background: "#333",
                border: "none",
                borderRadius: 8,
                color: "#fff",
                cursor: "pointer",
              }}
            >
              Retry
            </button>
            <button
              onClick={() => setShowSettings(true)}
              style={{
                padding: "10px 20px",
                background: "#3b82f6",
                border: "none",
                borderRadius: 8,
                color: "#fff",
                cursor: "pointer",
              }}
            >
              Settings
            </button>
          </div>
        </div>

        {showSettings && <Settings onClose={handleSettingsClose} />}
      </div>
    );
  }

  // Dashboard mode - render with client-side controls
  return (
    <>
      {/* Client Controls Bar */}
      <div
        style={{
          position: "fixed",
          top: isMobile ? 8 : 0,
          right: isMobile ? 8 : 0,
          zIndex: 1001,
          padding: isMobile ? 0 : 12,
          display: "flex",
          gap: 6,
        }}
      >
        <a
          href="https://buymeacoffee.com/olzay"
          target="_blank"
          rel="noopener noreferrer"
          style={{
            padding: isMobile ? "6px 8px" : "8px 12px",
            background: "#FFDD00",
            border: "none",
            borderRadius: 8,
            color: "#000",
            textDecoration: "none",
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12,
            fontWeight: 600,
          }}
          title="Buy me a coffee"
        >
          <span style={{ fontSize: isMobile ? 12 : 14 }}>☕</span>
        </a>

        <button
          onClick={handleSync}
          disabled={syncing || syncCooldown > 0}
          style={{
            padding: isMobile ? "6px 8px" : "8px 12px",
            background: syncing || syncCooldown > 0 ? "#1a1a1a" : "#222",
            border: "1px solid #333",
            borderRadius: 8,
            color: syncing || syncCooldown > 0 ? "#666" : "#fff",
            cursor: syncing || syncCooldown > 0 ? "not-allowed" : "pointer",
            display: "flex",
            alignItems: "center",
            gap: 4,
            fontSize: isMobile ? 11 : 12,
            minWidth: isMobile ? 0 : 80,
          }}
          title={
            syncCooldown > 0
              ? `Wait ${syncCooldown}s before syncing again`
              : "Sync now"
          }
        >
          <RefreshCw
            style={{
              width: isMobile ? 12 : 14,
              height: isMobile ? 12 : 14,
              animation: syncing ? "spin 1s linear infinite" : "none",
            }}
          />
          {!isMobile && (syncing
            ? "Syncing..."
            : syncCooldown > 0
              ? `Wait ${syncCooldown}s`
              : "Sync")}
        </button>

        <button
          onClick={() => setShowSettings(true)}
          style={{
            padding: isMobile ? "6px 8px" : "8px 12px",
            background: "#222",
            border: "1px solid #333",
            borderRadius: 8,
            color: "#fff",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12,
          }}
          title="Settings"
        >
          <SettingsIcon style={{ width: isMobile ? 12 : 14, height: isMobile ? 12 : 14 }} />
        </button>
      </div>

      {/* Demo Mode Banner */}
      {usingDummyData && (
        <div
          style={{
            position: "fixed",
            top: isMobile ? 52 : 60,
            left: 0,
            right: 0,
            zIndex: 1000,
            background: "linear-gradient(90deg, #f59e0b, #d97706)",
            padding: "8px 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span style={{ color: "#000", fontSize: 13, fontWeight: 500 }}>
            📊 Demo Mode — Showing sample data
          </span>
          <button
            onClick={() => setShowSettings(true)}
            style={{
              padding: "4px 12px",
              background: "#000",
              border: "none",
              borderRadius: 6,
              color: "#fff",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Connect Your Heat Pump
          </button>
        </div>
      )}

      {/* Inject data into Dashboard via context or props */}
      <DashboardWithData data={data} />

      {showSettings && <Settings onClose={handleSettingsClose} />}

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
    </>
  );
}

function WelcomeScreen({ onGetStarted }: { onGetStarted: () => void }) {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0a0a0a",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <div
        style={{
          maxWidth: 500,
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: 80,
            height: 80,
            background: "linear-gradient(135deg, #f97316, #ea580c)",
            borderRadius: 20,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            margin: "0 auto 24px",
          }}
        >
          <Flame style={{ width: 40, height: 40, color: "#fff" }} />
        </div>

        <h1 style={{ color: "#fff", fontSize: 28, margin: "0 0 12px 0" }}>
          Heat Pump Monitor
        </h1>
        <p
          style={{
            color: "#888",
            fontSize: 16,
            margin: "0 0 32px 0",
            lineHeight: 1.6,
          }}
        >
          Track your Daikin Altherma heat pump's energy usage, temperatures, and
          efficiency — all in your browser.
        </p>

        <div
          style={{
            background: "#111",
            border: "1px solid #333",
            borderRadius: 12,
            padding: 24,
            marginBottom: 24,
            textAlign: "left",
          }}
        >
          <h3 style={{ color: "#fff", margin: "0 0 16px 0", fontSize: 16 }}>
            Before you start, you'll need:
          </h3>
          <ul
            style={{
              color: "#888",
              margin: 0,
              padding: "0 0 0 20px",
              lineHeight: 1.8,
            }}
          >
            <li>A Daikin Onecta account with a registered heat pump</li>
            <li>
              API credentials from the{" "}
              <a
                href="https://developer.cloud.daikineurope.com/"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "#3b82f6" }}
              >
                Daikin Developer Portal
              </a>
            </li>
          </ul>
        </div>

        <div
          style={{
            background: "rgba(34, 197, 94, 0.1)",
            border: "1px solid rgba(34, 197, 94, 0.3)",
            borderRadius: 12,
            padding: 16,
            marginBottom: 32,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              justifyContent: "center",
            }}
          >
            <WifiOff style={{ width: 20, height: 20, color: "#22c55e" }} />
            <span style={{ color: "#22c55e", fontSize: 14 }}>
              Your data stays on your device. Nothing is stored on our servers.
            </span>
          </div>
        </div>

        <button
          onClick={onGetStarted}
          style={{
            padding: "14px 32px",
            background: "linear-gradient(135deg, #f97316, #ea580c)",
            border: "none",
            borderRadius: 10,
            color: "#fff",
            fontSize: 16,
            fontWeight: 600,
            cursor: "pointer",
            marginBottom: 24,
          }}
        >
          Get Started
        </button>

        <div>
          <a
            href="https://buymeacoffee.com/olzay"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "8px 16px",
              background: "#FFDD00",
              borderRadius: 8,
              color: "#000",
              textDecoration: "none",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <span style={{ fontSize: 16 }}>☕</span>
            <span>Buy me a coffee</span>
          </a>
        </div>
      </div>
    </div>
  );
}

/**
 * Dashboard wrapper that passes data as props.
 * For now, we pass data directly. The original Dashboard fetches its own data,
 * so we need to modify it to accept data as props.
 */
function DashboardWithData({ data }: { data: ReportData }) {
  // Update the hidden element whenever data changes
  useEffect(() => {
    const el = document.getElementById("client-data");
    if (el) {
      el.setAttribute("data-report", JSON.stringify(data));
    }
  }, [data]);

  return (
    <>
      {/* Hidden element that Dashboard reads from */}
      <div
        id="client-data"
        data-report={JSON.stringify(data)}
        style={{ display: "none" }}
      />
      <Dashboard />
    </>
  );
}

"use client";

import { useState, useEffect } from "react";
import {
  Settings as SettingsIcon,
  Key,
  MapPin,
  Trash2,
  ExternalLink,
  AlertTriangle,
  CheckCircle,
  XCircle,
  RefreshCw,
  Zap,
} from "lucide-react";
import {
  getCredentials,
  saveCredentials,
  clearCredentials,
  getTokens,
  getLocation,
  saveLocation,
  getSetupStatus,
  getOctopusCredentials,
  saveOctopusCredentials,
  clearOctopusCredentials,
  type Credentials,
  type Location,
  type OctopusCredentials,
} from "@/lib/credentials";
import { clearAllData } from "@/lib/idb";
import { getAuthorizationUrl } from "@/lib/daikin-client";
import {
  testConnection as testOctopusConnection,
  fetchAccountDetails,
} from "@/lib/octopus-client";

interface SettingsProps {
  onClose: () => void;
  onSetupComplete?: () => void;
}

export default function Settings({ onClose, onSetupComplete }: SettingsProps) {
  const [credentials, setCredentials] = useState<Credentials>({
    clientId: "",
    clientSecret: "",
  });
  const [location, setLocation] = useState<Location>({
    latitude: "53.0027",
    longitude: "-2.1794",
  });
  const [octopus, setOctopus] = useState<OctopusCredentials>({
    apiKey: "",
    accountNumber: "",
    mpan: "",
    meterSerial: "",
    peakRate: 31.74,
    offPeakRate: 7.62,
  });
  const [status, setStatus] = useState(getSetupStatus());
  const [saving, setSaving] = useState(false);
  const [testingOctopus, setTestingOctopus] = useState(false);
  const [fetchingRates, setFetchingRates] = useState(false);
  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [octopusMessage, setOctopusMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  // Lock body scroll when modal is open
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  useEffect(() => {
    const creds = getCredentials();
    if (creds) setCredentials(creds);

    const loc = getLocation();
    setLocation(loc);

    const oct = getOctopusCredentials();
    if (oct)
      setOctopus({
        ...oct,
        accountNumber: oct.accountNumber ?? "",
        peakRate: oct.peakRate ?? 31.74,
        offPeakRate: oct.offPeakRate ?? 7.62,
      });

    setStatus(getSetupStatus());
  }, []);

  const handleSaveCredentials = () => {
    if (!credentials.clientId.trim() || !credentials.clientSecret.trim()) {
      setMessage({
        type: "error",
        text: "Please enter both Client ID and Client Secret",
      });
      return;
    }

    setSaving(true);
    try {
      saveCredentials(credentials);
      setStatus(getSetupStatus());
      setMessage({ type: "success", text: "Credentials saved" });
    } catch (e) {
      setMessage({ type: "error", text: "Failed to save credentials" });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLocation = () => {
    setSaving(true);
    try {
      saveLocation(location);
      setMessage({ type: "success", text: "Location saved" });
    } catch (e) {
      setMessage({ type: "error", text: "Failed to save location" });
    } finally {
      setSaving(false);
    }
  };

  const handleStartAuth = () => {
    try {
      // Use the current page as redirect URI for the OAuth callback
      const redirectUri = `${window.location.origin}/auth/callback`;
      const authUrl = getAuthorizationUrl(redirectUri);
      window.location.href = authUrl;
    } catch (e) {
      setMessage({
        type: "error",
        text: e instanceof Error ? e.message : "Failed to start authentication",
      });
    }
  };

  const handleClearData = async () => {
    try {
      await clearAllData();
      clearCredentials();
      clearOctopusCredentials();
      setCredentials({ clientId: "", clientSecret: "" });
      setOctopus({
        apiKey: "",
        accountNumber: "",
        mpan: "",
        meterSerial: "",
        peakRate: 31.74,
        offPeakRate: 7.62,
      });
      setStatus(getSetupStatus());
      setShowClearConfirm(false);
      setMessage({ type: "success", text: "All data cleared" });
    } catch (e) {
      setMessage({ type: "error", text: "Failed to clear data" });
    }
  };

  const handleSaveOctopus = async () => {
    if (
      !octopus.apiKey.trim() ||
      !octopus.mpan.trim() ||
      !octopus.meterSerial.trim()
    ) {
      setOctopusMessage({
        type: "error",
        text: "Please enter API Key, MPAN, and Meter Serial Number",
      });
      return;
    }

    setSaving(true);
    try {
      saveOctopusCredentials(octopus);
      setStatus(getSetupStatus());
      setOctopusMessage({ type: "success", text: "Octopus credentials saved" });
    } catch (e) {
      setOctopusMessage({
        type: "error",
        text: "Failed to save Octopus credentials",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestOctopus = async () => {
    if (
      !octopus.apiKey.trim() ||
      !octopus.mpan.trim() ||
      !octopus.meterSerial.trim()
    ) {
      setOctopusMessage({
        type: "error",
        text: "Please enter API Key, MPAN, and Meter Serial Number first",
      });
      return;
    }

    setTestingOctopus(true);
    setOctopusMessage(null);
    try {
      const result = await testOctopusConnection(
        octopus.apiKey,
        octopus.mpan,
        octopus.meterSerial,
      );

      if (result.success) {
        const reading = result.latestReading;
        const readingInfo = reading
          ? ` Latest reading: ${reading.consumption.toFixed(3)} kWh at ${new Date(reading.interval_start).toLocaleString()}`
          : "";
        setOctopusMessage({
          type: "success",
          text: `Connection successful!${readingInfo}`,
        });
      } else {
        setOctopusMessage({
          type: "error",
          text: result.error ?? "Connection failed",
        });
      }
    } catch (e) {
      setOctopusMessage({
        type: "error",
        text: e instanceof Error ? e.message : "Connection test failed",
      });
    } finally {
      setTestingOctopus(false);
    }
  };

  const handleClearOctopus = () => {
    clearOctopusCredentials();
    setOctopus({
      apiKey: "",
      accountNumber: "",
      mpan: "",
      meterSerial: "",
      peakRate: 31.74,
      offPeakRate: 7.62,
    });
    setStatus(getSetupStatus());
    setOctopusMessage({ type: "success", text: "Octopus credentials cleared" });
  };

  const handleFetchAccountDetails = async () => {
    if (!octopus.apiKey.trim() || !octopus.accountNumber?.trim()) {
      setOctopusMessage({
        type: "error",
        text: "Please enter API Key and Account Number first",
      });
      return;
    }

    setFetchingRates(true);
    setOctopusMessage(null);
    try {
      const details = await fetchAccountDetails(
        octopus.apiKey,
        octopus.accountNumber,
      );

      if (details) {
        const updatedOctopus = {
          ...octopus,
          mpan: details.mpan,
          meterSerial: details.meterSerial,
          peakRate: Math.round(details.peakRate * 100) / 100,
          offPeakRate: Math.round(details.offPeakRate * 100) / 100,
        };
        setOctopus(updatedOctopus);
        // Auto-save the credentials
        saveOctopusCredentials(updatedOctopus);
        setStatus(getSetupStatus());
        setOctopusMessage({
          type: "success",
          text: `Saved! Found meter ${details.meterSerial} on ${details.tariffCode}. Peak: ${details.peakRate.toFixed(2)}p, Off-Peak: ${details.offPeakRate.toFixed(2)}p`,
        });
      } else {
        setOctopusMessage({
          type: "error",
          text: "Could not fetch account details - check API key and account number",
        });
      }
    } catch (e) {
      setOctopusMessage({
        type: "error",
        text:
          e instanceof Error ? e.message : "Failed to fetch account details",
      });
    } finally {
      setFetchingRates(false);
    }
  };

  const tokens = getTokens();
  const tokenExpiry = tokens
    ? new Date(tokens.expiresAt).toLocaleString()
    : null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.8)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        zIndex: 1000,
        padding: 16,
        paddingTop: "max(16px, env(safe-area-inset-top))",
        paddingBottom: "max(16px, env(safe-area-inset-bottom))",
        overflowY: "auto",
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        style={{
          background: "#111",
          border: "1px solid #333",
          borderRadius: 16,
          width: "100%",
          maxWidth: 500,
          maxHeight:
            "calc(100dvh - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          marginTop: 16,
          marginBottom: 16,
        }}
      >
        {/* Header - sticky */}
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid #222",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            background: "#111",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <SettingsIcon style={{ width: 20, height: 20, color: "#888" }} />
            <h2
              style={{
                margin: 0,
                fontSize: 18,
                fontWeight: 600,
                color: "#fff",
              }}
            >
              Settings
            </h2>
          </div>
          <button
            onClick={onClose}
            style={{
              background: "#222",
              border: "none",
              color: "#aaa",
              fontSize: 20,
              cursor: "pointer",
              padding: "4px 10px",
              borderRadius: 6,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        {/* Scrollable content */}
        <div
          style={{ padding: 20, paddingBottom: 32, overflowY: "auto", flex: 1 }}
        >
          {/* Message */}
          {message && (
            <div
              style={{
                padding: 12,
                marginBottom: 20,
                borderRadius: 8,
                background:
                  message.type === "success"
                    ? "rgba(34, 197, 94, 0.1)"
                    : "rgba(239, 68, 68, 0.1)",
                border: `1px solid ${message.type === "success" ? "#22c55e" : "#ef4444"}`,
                color: message.type === "success" ? "#22c55e" : "#ef4444",
                fontSize: 13,
              }}
            >
              {message.text}
            </div>
          )}

          {/* Privacy Notice */}
          <div
            style={{
              padding: 12,
              marginBottom: 20,
              borderRadius: 8,
              background: "rgba(59, 130, 246, 0.1)",
              border: "1px solid rgba(59, 130, 246, 0.2)",
            }}
          >
            <div style={{ fontSize: 12, color: "#93c5fd", lineHeight: 1.5 }}>
              <strong>Your data stays local.</strong> Credentials and readings
              are stored in your browser only. They never leave your device
              except to authenticate with Daikin and Octopus.
            </div>
          </div>

          {/* Status Overview */}
          <div
            style={{
              padding: 16,
              marginBottom: 24,
              borderRadius: 12,
              background: "#1a1a1a",
              border: "1px solid #333",
            }}
          >
            <div
              style={{
                fontSize: 12,
                color: "#888",
                marginBottom: 12,
                textTransform: "uppercase",
              }}
            >
              Setup Status
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <StatusItem label="Credentials" ok={status.hasCredentials} />
              <StatusItem label="Authenticated" ok={status.hasTokens} />
              <StatusItem label="Token Valid" ok={status.isAuthenticated} />
              <StatusItem label="Octopus Energy" ok={status.hasOctopus} />
            </div>
            {tokenExpiry && (
              <div style={{ marginTop: 12, fontSize: 11, color: "#666" }}>
                Token expires: {tokenExpiry}
              </div>
            )}
          </div>

          {/* Credentials Section */}
          <Section
            title="Daikin API Credentials"
            icon={<Key style={{ width: 16, height: 16 }} />}
          >
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: "#888", marginBottom: 8 }}>
                Get these from the{" "}
                <a
                  href="https://developer.cloud.daikineurope.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "#3b82f6", textDecoration: "none" }}
                >
                  Daikin Developer Portal{" "}
                  <ExternalLink
                    style={{ width: 10, height: 10, display: "inline" }}
                  />
                </a>
              </div>
            </div>

            {/* Redirect URI info box */}
            <div
              style={{
                padding: 12,
                marginBottom: 16,
                borderRadius: 8,
                background: "rgba(59, 130, 246, 0.1)",
                border: "1px solid rgba(59, 130, 246, 0.3)",
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  color: "#3b82f6",
                  marginBottom: 6,
                  fontWeight: 500,
                }}
              >
                Redirect URI (add this in Daikin Developer Portal)
              </div>
              <code
                style={{
                  display: "block",
                  padding: "8px 10px",
                  background: "#0a0a0a",
                  borderRadius: 6,
                  fontSize: 12,
                  color: "#fff",
                  wordBreak: "break-all",
                  cursor: "pointer",
                }}
                onClick={() => {
                  const uri = `${window.location.origin}/auth/callback`;
                  navigator.clipboard.writeText(uri);
                  setMessage({
                    type: "success",
                    text: "Redirect URI copied to clipboard",
                  });
                }}
                title="Click to copy"
              >
                {typeof window !== "undefined"
                  ? `${window.location.origin}/auth/callback`
                  : "/auth/callback"}
              </code>
              <div style={{ fontSize: 10, color: "#666", marginTop: 6 }}>
                Click to copy. Add this as an allowed redirect URI in your
                Daikin app settings.
              </div>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label
                style={{
                  display: "block",
                  fontSize: 12,
                  color: "#888",
                  marginBottom: 6,
                }}
              >
                Client ID
              </label>
              <input
                type="text"
                value={credentials.clientId}
                onChange={(e) =>
                  setCredentials({ ...credentials, clientId: e.target.value })
                }
                placeholder="Enter your Client ID"
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  background: "#0a0a0a",
                  border: "1px solid #333",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 13,
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label
                style={{
                  display: "block",
                  fontSize: 12,
                  color: "#888",
                  marginBottom: 6,
                }}
              >
                Client Secret
              </label>
              <input
                type="password"
                value={credentials.clientSecret}
                onChange={(e) =>
                  setCredentials({
                    ...credentials,
                    clientSecret: e.target.value,
                  })
                }
                placeholder="Enter your Client Secret"
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  background: "#0a0a0a",
                  border: "1px solid #333",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 13,
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button
                onClick={handleSaveCredentials}
                disabled={saving}
                style={{
                  padding: "10px 16px",
                  background: "#3b82f6",
                  border: "none",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: saving ? "wait" : "pointer",
                  opacity: saving ? 0.7 : 1,
                }}
              >
                Save Credentials
              </button>

              {status.hasCredentials && !status.hasTokens && (
                <button
                  onClick={handleStartAuth}
                  style={{
                    padding: "10px 16px",
                    background: "#22c55e",
                    border: "none",
                    borderRadius: 8,
                    color: "#fff",
                    fontSize: 13,
                    fontWeight: 500,
                    cursor: "pointer",
                  }}
                >
                  Authenticate with Daikin
                </button>
              )}
            </div>
          </Section>

          {/* Location Section */}
          <Section
            title="Weather Location"
            icon={<MapPin style={{ width: 16, height: 16 }} />}
          >
            <div style={{ fontSize: 12, color: "#888", marginBottom: 12 }}>
              Search for your city or town to get local weather data.
            </div>

            <LocationSearch
              currentLocation={location}
              onLocationSelect={(loc) => {
                setLocation(loc);
                saveLocation(loc);
                setMessage({
                  type: "success",
                  text: `Location set to ${loc.name}`,
                });
              }}
            />
          </Section>

          {/* Octopus Energy Section */}
          <Section
            title="Octopus Energy"
            icon={<Zap style={{ width: 16, height: 16, color: "#a855f7" }} />}
          >
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: "#888", marginBottom: 8 }}>
                Connect your Octopus Energy account to track electricity costs.
                Get your API key from{" "}
                <a
                  href="https://octopus.energy/dashboard/new/accounts/personal-details/api-access"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "#a855f7", textDecoration: "none" }}
                >
                  Developer Dashboard{" "}
                  <ExternalLink
                    style={{ width: 10, height: 10, display: "inline" }}
                  />
                </a>
              </div>
            </div>

            {/* Help box for finding MPAN and Serial */}
            <div
              style={{
                padding: 12,
                marginBottom: 16,
                borderRadius: 8,
                background: "rgba(168, 85, 247, 0.1)",
                border: "1px solid rgba(168, 85, 247, 0.3)",
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  color: "#a855f7",
                  marginBottom: 6,
                  fontWeight: 500,
                }}
              >
                Finding your Account Number
              </div>
              <div style={{ fontSize: 11, color: "#888", lineHeight: 1.5 }}>
                Your account number (e.g., A-1234ABCD) is at the top of your{" "}
                <a
                  href="https://octopus.energy/dashboard/new/accounts/personal-details/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "#a855f7", textDecoration: "none" }}
                >
                  Octopus account dashboard
                </a>{" "}
                or on your bill. We&apos;ll fetch your meter details and rates
                automatically.
              </div>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label
                style={{
                  display: "block",
                  fontSize: 12,
                  color: "#888",
                  marginBottom: 6,
                }}
              >
                API Key
              </label>
              <input
                type="password"
                value={octopus.apiKey}
                onChange={(e) =>
                  setOctopus({ ...octopus, apiKey: e.target.value })
                }
                placeholder="sk_live_..."
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  background: "#0a0a0a",
                  border: "1px solid #333",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 13,
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div style={{ marginBottom: 12 }}>
              <label
                style={{
                  display: "block",
                  fontSize: 12,
                  color: "#888",
                  marginBottom: 6,
                }}
              >
                Account Number
              </label>
              <input
                type="text"
                value={octopus.accountNumber ?? ""}
                onChange={(e) =>
                  setOctopus({ ...octopus, accountNumber: e.target.value })
                }
                placeholder="A-1234ABCD"
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  background: "#0a0a0a",
                  border: "1px solid #333",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 13,
                  boxSizing: "border-box",
                }}
              />
            </div>

            {/* Fetch Account Details Button */}
            <div style={{ marginBottom: 16 }}>
              <button
                onClick={handleFetchAccountDetails}
                disabled={fetchingRates}
                style={{
                  padding: "10px 16px",
                  background: "#a855f7",
                  border: "none",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: fetchingRates ? "wait" : "pointer",
                  opacity: fetchingRates ? 0.7 : 1,
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {fetchingRates && (
                  <RefreshCw
                    style={{
                      width: 14,
                      height: 14,
                      animation: "spin 1s linear infinite",
                    }}
                  />
                )}
                Fetch Account Details
              </button>
              <div style={{ fontSize: 10, color: "#666", marginTop: 6 }}>
                This will auto-fill your meter details and current rates
              </div>
            </div>

            {/* Auto-filled details (shown when populated) */}
            {octopus.mpan && (
              <div
                style={{
                  padding: 12,
                  marginBottom: 16,
                  borderRadius: 8,
                  background: "rgba(34, 197, 94, 0.1)",
                  border: "1px solid rgba(34, 197, 94, 0.3)",
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    color: "#22c55e",
                    marginBottom: 8,
                    fontWeight: 500,
                  }}
                >
                  ✓ Account Details Loaded
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 8,
                    fontSize: 12,
                    color: "#888",
                  }}
                >
                  <div>
                    <span style={{ color: "#666" }}>MPAN:</span> {octopus.mpan}
                  </div>
                  <div>
                    <span style={{ color: "#666" }}>Meter:</span>{" "}
                    {octopus.meterSerial}
                  </div>
                  <div>
                    <span style={{ color: "#666" }}>Peak:</span>{" "}
                    {octopus.peakRate?.toFixed(2)}p/kWh
                  </div>
                  <div>
                    <span style={{ color: "#666" }}>Off-Peak:</span>{" "}
                    {octopus.offPeakRate?.toFixed(2)}p/kWh
                  </div>
                </div>
              </div>
            )}

            {/* Octopus-specific message notification */}
            {octopusMessage && (
              <div
                style={{
                  padding: 12,
                  marginBottom: 12,
                  borderRadius: 8,
                  background:
                    octopusMessage.type === "success"
                      ? "rgba(34, 197, 94, 0.1)"
                      : "rgba(239, 68, 68, 0.1)",
                  border: `1px solid ${octopusMessage.type === "success" ? "#22c55e" : "#ef4444"}`,
                  color:
                    octopusMessage.type === "success" ? "#22c55e" : "#ef4444",
                  fontSize: 13,
                }}
              >
                {octopusMessage.text}
              </div>
            )}

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                onClick={handleSaveOctopus}
                disabled={saving}
                style={{
                  padding: "10px 16px",
                  background: "#333",
                  border: "1px solid #555",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: saving ? "wait" : "pointer",
                  opacity: saving ? 0.7 : 1,
                }}
              >
                Save
              </button>

              <button
                onClick={handleTestOctopus}
                disabled={testingOctopus}
                style={{
                  padding: "10px 16px",
                  background: "#333",
                  border: "1px solid #555",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: testingOctopus ? "wait" : "pointer",
                  opacity: testingOctopus ? 0.7 : 1,
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {testingOctopus && (
                  <RefreshCw
                    style={{
                      width: 14,
                      height: 14,
                      animation: "spin 1s linear infinite",
                    }}
                  />
                )}
                Test Connection
              </button>

              {status.hasOctopus && (
                <button
                  onClick={handleClearOctopus}
                  style={{
                    padding: "10px 16px",
                    background: "transparent",
                    border: "1px solid #666",
                    borderRadius: 8,
                    color: "#888",
                    fontSize: 13,
                    fontWeight: 500,
                    cursor: "pointer",
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </Section>

          {/* Setup Complete Banner */}
          {status.isAuthenticated && status.hasOctopus && (
            <div
              style={{
                padding: 16,
                marginBottom: 24,
                borderRadius: 12,
                background:
                  "linear-gradient(135deg, rgba(34, 197, 94, 0.15) 0%, rgba(59, 130, 246, 0.15) 100%)",
                border: "1px solid rgba(34, 197, 94, 0.4)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                <CheckCircle
                  style={{ width: 20, height: 20, color: "#22c55e" }}
                />
                <span style={{ fontSize: 15, fontWeight: 600, color: "#fff" }}>
                  Setup Complete!
                </span>
              </div>
              <p
                style={{
                  fontSize: 13,
                  color: "#aaa",
                  margin: 0,
                  marginBottom: 12,
                }}
              >
                Your Daikin heat pump and Octopus Energy accounts are connected.
                Your dashboard is ready to view.
              </p>
              <button
                onClick={() => {
                  onClose();
                  onSetupComplete?.();
                }}
                style={{
                  padding: "10px 20px",
                  background: "#22c55e",
                  border: "none",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                View Dashboard
                <ExternalLink style={{ width: 14, height: 14 }} />
              </button>
            </div>
          )}

          {/* Partial Setup Banner - Daikin only */}
          {status.isAuthenticated && !status.hasOctopus && (
            <div
              style={{
                padding: 16,
                marginBottom: 24,
                borderRadius: 12,
                background: "rgba(59, 130, 246, 0.1)",
                border: "1px solid rgba(59, 130, 246, 0.3)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  marginBottom: 8,
                }}
              >
                <CheckCircle
                  style={{ width: 18, height: 18, color: "#3b82f6" }}
                />
                <span style={{ fontSize: 14, fontWeight: 500, color: "#fff" }}>
                  Daikin Connected
                </span>
              </div>
              <p
                style={{
                  fontSize: 12,
                  color: "#888",
                  margin: 0,
                  marginBottom: 12,
                }}
              >
                Your heat pump data is being collected. Add Octopus Energy above
                for electricity cost tracking, or view your dashboard now.
              </p>
              <button
                onClick={() => {
                  onClose();
                  onSetupComplete?.();
                }}
                style={{
                  padding: "8px 16px",
                  background: "#3b82f6",
                  border: "none",
                  borderRadius: 8,
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                View Dashboard
              </button>
            </div>
          )}

          {/* Danger Zone */}
          <Section
            title="Danger Zone"
            icon={
              <Trash2 style={{ width: 16, height: 16, color: "#ef4444" }} />
            }
          >
            {!showClearConfirm ? (
              <button
                onClick={() => setShowClearConfirm(true)}
                style={{
                  padding: "10px 16px",
                  background: "rgba(239, 68, 68, 0.1)",
                  border: "1px solid #ef4444",
                  borderRadius: 8,
                  color: "#ef4444",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                Clear All Data
              </button>
            ) : (
              <div>
                <p style={{ color: "#ef4444", fontSize: 13, marginBottom: 12 }}>
                  This will delete all stored readings, credentials, and
                  settings. This cannot be undone.
                </p>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    onClick={handleClearData}
                    style={{
                      padding: "10px 16px",
                      background: "#ef4444",
                      border: "none",
                      borderRadius: 8,
                      color: "#fff",
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: "pointer",
                    }}
                  >
                    Yes, Delete Everything
                  </button>
                  <button
                    onClick={() => setShowClearConfirm(false)}
                    style={{
                      padding: "10px 16px",
                      background: "#333",
                      border: "none",
                      borderRadius: 8,
                      color: "#fff",
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: "pointer",
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 24 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          marginBottom: 12,
          color: "#888",
        }}
      >
        {icon}
        <span
          style={{ fontSize: 13, fontWeight: 500, textTransform: "uppercase" }}
        >
          {title}
        </span>
      </div>
      {children}
    </div>
  );
}

function StatusItem({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      {ok ? (
        <CheckCircle style={{ width: 14, height: 14, color: "#22c55e" }} />
      ) : (
        <XCircle style={{ width: 14, height: 14, color: "#666" }} />
      )}
      <span style={{ fontSize: 13, color: ok ? "#fff" : "#666" }}>{label}</span>
    </div>
  );
}

interface GeocodingResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country: string;
  admin1?: string; // State/region
  admin2?: string; // County
}

function LocationSearch({
  currentLocation,
  onLocationSelect,
}: {
  currentLocation: Location;
  onLocationSelect: (location: Location) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodingResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);

  const searchLocation = async (searchQuery: string) => {
    if (searchQuery.length < 2) {
      setResults([]);
      return;
    }

    setSearching(true);
    try {
      const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
      url.searchParams.set("name", searchQuery);
      url.searchParams.set("count", "5");
      url.searchParams.set("language", "en");
      url.searchParams.set("format", "json");

      const res = await fetch(url.toString());
      if (!res.ok) throw new Error("Search failed");

      const data = await res.json();
      setResults(data.results || []);
      setShowResults(true);
    } catch (e) {
      console.error("Location search failed:", e);
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (query) searchLocation(query);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const handleSelect = (result: GeocodingResult) => {
    const locationName = [result.name, result.admin1, result.country]
      .filter(Boolean)
      .join(", ");

    onLocationSelect({
      latitude: result.latitude.toString(),
      longitude: result.longitude.toString(),
      name: locationName,
    });

    setQuery("");
    setResults([]);
    setShowResults(false);
  };

  return (
    <div style={{ position: "relative" }}>
      {/* Current location display */}
      {currentLocation.name && (
        <div
          style={{
            padding: "10px 12px",
            marginBottom: 12,
            background: "#1a1a1a",
            border: "1px solid #333",
            borderRadius: 8,
            fontSize: 13,
            color: "#fff",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <MapPin style={{ width: 14, height: 14, color: "#22c55e" }} />
          {currentLocation.name}
        </div>
      )}

      {/* Search input */}
      <div style={{ position: "relative" }}>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => results.length > 0 && setShowResults(true)}
          placeholder="Search for a city or town..."
          style={{
            width: "100%",
            padding: "10px 12px",
            paddingRight: 36,
            background: "#0a0a0a",
            border: "1px solid #333",
            borderRadius: 8,
            color: "#fff",
            fontSize: 13,
            boxSizing: "border-box",
          }}
        />
        {searching && (
          <div
            style={{
              position: "absolute",
              right: 12,
              top: "50%",
              transform: "translateY(-50%)",
            }}
          >
            <RefreshCw
              style={{
                width: 14,
                height: 14,
                color: "#666",
                animation: "spin 1s linear infinite",
              }}
            />
          </div>
        )}
      </div>

      {/* Results dropdown */}
      {showResults && results.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            marginTop: 4,
            background: "#1a1a1a",
            border: "1px solid #333",
            borderRadius: 8,
            overflow: "hidden",
            zIndex: 10,
            boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
          }}
        >
          {results.map((result) => (
            <button
              key={result.id}
              onClick={() => handleSelect(result)}
              style={{
                width: "100%",
                padding: "10px 12px",
                background: "transparent",
                border: "none",
                borderBottom: "1px solid #222",
                color: "#fff",
                fontSize: 13,
                textAlign: "left",
                cursor: "pointer",
                display: "block",
              }}
              onMouseEnter={(e) =>
                (e.currentTarget.style.background = "#252525")
              }
              onMouseLeave={(e) =>
                (e.currentTarget.style.background = "transparent")
              }
            >
              <div style={{ fontWeight: 500 }}>{result.name}</div>
              <div style={{ fontSize: 11, color: "#888", marginTop: 2 }}>
                {[result.admin1, result.country].filter(Boolean).join(", ")}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Click outside to close */}
      {showResults && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 5,
          }}
          onClick={() => setShowResults(false)}
        />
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
    </div>
  );
}

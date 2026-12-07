"use client";

import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Suspense } from "react";
import { CheckCircle, XCircle, Loader2 } from "lucide-react";
import { exchangeCodeForTokens, verifyOAuthState } from "@/lib/daikin-client";

function CallbackContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleCallback = async () => {
      const code = searchParams.get("code");
      const state = searchParams.get("state");
      const errorParam = searchParams.get("error");
      const errorDescription = searchParams.get("error_description");

      if (errorParam) {
        setStatus("error");
        setError(errorDescription || errorParam);
        return;
      }

      if (!code) {
        setStatus("error");
        setError("No authorization code received");
        return;
      }

      if (!state || !verifyOAuthState(state)) {
        setStatus("error");
        setError("Invalid state parameter - possible CSRF attack");
        return;
      }

      try {
        const redirectUri = `${window.location.origin}/auth/callback`;
        await exchangeCodeForTokens(code, redirectUri);
        setStatus("success");
        
        // Redirect to dashboard after short delay
        setTimeout(() => {
          router.push("/");
        }, 2000);
      } catch (e) {
        setStatus("error");
        setError(e instanceof Error ? e.message : "Failed to exchange code for tokens");
      }
    };

    handleCallback();
  }, [searchParams, router]);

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
          background: "#111",
          border: "1px solid #333",
          borderRadius: 16,
          padding: 40,
          textAlign: "center",
          maxWidth: 400,
        }}
      >
        {status === "loading" && (
          <>
            <Loader2
              style={{
                width: 48,
                height: 48,
                color: "#3b82f6",
                animation: "spin 1s linear infinite",
                marginBottom: 20,
              }}
            />
            <h2 style={{ color: "#fff", margin: "0 0 12px 0", fontSize: 20 }}>
              Completing Authentication
            </h2>
            <p style={{ color: "#888", margin: 0, fontSize: 14 }}>
              Exchanging authorization code for tokens...
            </p>
          </>
        )}

        {status === "success" && (
          <>
            <CheckCircle
              style={{
                width: 48,
                height: 48,
                color: "#22c55e",
                marginBottom: 20,
              }}
            />
            <h2 style={{ color: "#fff", margin: "0 0 12px 0", fontSize: 20 }}>
              Authentication Successful
            </h2>
            <p style={{ color: "#888", margin: 0, fontSize: 14 }}>
              Redirecting to dashboard...
            </p>
          </>
        )}

        {status === "error" && (
          <>
            <XCircle
              style={{
                width: 48,
                height: 48,
                color: "#ef4444",
                marginBottom: 20,
              }}
            />
            <h2 style={{ color: "#fff", margin: "0 0 12px 0", fontSize: 20 }}>
              Authentication Failed
            </h2>
            <p style={{ color: "#ef4444", margin: "0 0 20px 0", fontSize: 14 }}>
              {error}
            </p>
            <button
              onClick={() => router.push("/")}
              style={{
                padding: "12px 24px",
                background: "#333",
                border: "none",
                borderRadius: 8,
                color: "#fff",
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              Back to Dashboard
            </button>
          </>
        )}
      </div>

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

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            minHeight: "100vh",
            background: "#0a0a0a",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Loader2
            style={{
              width: 48,
              height: 48,
              color: "#3b82f6",
              animation: "spin 1s linear infinite",
            }}
          />
        </div>
      }
    >
      <CallbackContent />
    </Suspense>
  );
}

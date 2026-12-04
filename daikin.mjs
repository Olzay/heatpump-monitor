// Minimal Daikin Onecta Cloud API explorer. No dependencies (Node >= 20.6).
// Commands: auth | snapshot | redact
import http from "node:http";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import readline from "node:readline/promises";

// Verify these against the Daikin Developer Portal docs.
const IDP = "https://idp.onecta.daikineurope.com/v1/oidc";
const API = "https://api.onecta.daikineurope.com/v1";
const SCOPE = "openid onecta:basic.integration offline_access";

const TOKEN_FILE = "data/tokens.json";
const SNAP_DIR = "data/snapshots";
const {
  DAIKIN_CLIENT_ID: ID,
  DAIKIN_CLIENT_SECRET: SECRET,
  REDIRECT_URI,
  PORT = "8080",
} = process.env;

const need = (v, name) => {
  if (!v) throw new Error(`Missing ${name} in .env`);
  return v;
};

async function tokenRequest(params) {
  need(ID, "DAIKIN_CLIENT_ID");
  need(SECRET, "DAIKIN_CLIENT_SECRET");
  const res = await fetch(`${IDP}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    // Daikin's docs pass client_id and client_secret as parameters.
    body: new URLSearchParams({
      ...params,
      client_id: ID,
      client_secret: SECRET,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new Error(
      `Token request failed ${res.status}: ${JSON.stringify(body)}`,
    );
  return body;
}

async function saveTokens(t, previous = {}) {
  const tokens = {
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? previous.refresh_token,
    expires_at: Date.now() + (t.expires_in ?? 3600) * 1000,
  };
  await mkdir("data", { recursive: true });
  await writeFile(TOKEN_FILE, JSON.stringify(tokens, null, 2), { mode: 0o600 });
  return tokens;
}

async function getAccessToken() {
  let tokens;
  try {
    tokens = JSON.parse(await readFile(TOKEN_FILE, "utf8"));
  } catch {
    throw new Error("No tokens yet. Run: npm run auth");
  }
  if (tokens.expires_at - 60_000 > Date.now()) return tokens.access_token;
  console.log("Access token expired, refreshing...");
  const t = await tokenRequest({
    grant_type: "refresh_token",
    refresh_token: tokens.refresh_token,
  });
  return (await saveTokens(t, tokens)).access_token;
}

function auth() {
  need(REDIRECT_URI, "REDIRECT_URI");
  const state = randomBytes(16).toString("hex");
  const url = new URL(`${IDP}/authorize`);
  // Encode spaces as %20 (not '+'): Daikin's IDP may not accept '+' in the scope.
  const q = {
    response_type: "code",
    client_id: need(ID, "DAIKIN_CLIENT_ID"),
    redirect_uri: REDIRECT_URI,
    scope: SCOPE,
    state,
  };
  url.search = Object.entries(q)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  const callbackPath = new URL(REDIRECT_URI).pathname;

  // Manual mode: no tunnel needed. Register any https URL you control as the
  // redirect URI; after login the browser lands there (a 404 is fine). Copy the
  // full URL from the address bar and paste it here.
  if (process.argv[3] === "--manual") {
    console.log(
      "Open this URL in your browser and log in with your Onecta account:\n",
    );
    console.log(url.toString(), "\n");
    return (async () => {
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      const pasted = await rl.question(
        "Paste the full URL you were redirected to: ",
      );
      rl.close();
      const u = new URL(pasted.trim());
      if (u.searchParams.get("state") !== state)
        throw new Error("State mismatch");
      const code = u.searchParams.get("code");
      if (!code) throw new Error(`No code in URL: ${u.search}`);
      const t = await tokenRequest({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
      });
      await saveTokens(t);
      console.log("Tokens saved to", TOKEN_FILE);
    })();
  }

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://localhost");
    if (u.pathname !== callbackPath) {
      res.writeHead(404).end();
      return;
    }
    try {
      if (u.searchParams.get("state") !== state)
        throw new Error("State mismatch");
      const code = u.searchParams.get("code");
      if (!code) throw new Error(`No code returned: ${u.search}`);
      const t = await tokenRequest({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
      });
      await saveTokens(t);
      res
        .writeHead(200, { "Content-Type": "text/plain" })
        .end("Authorised. You can close this tab.");
      console.log("Tokens saved to", TOKEN_FILE);
    } catch (e) {
      res
        .writeHead(500, { "Content-Type": "text/plain" })
        .end(String(e.message));
      console.error(e);
    } finally {
      server.close();
    }
  });
  server.listen(Number(PORT), () => {
    console.log(
      `Listening on :${PORT}. Make sure your https tunnel forwards to it.\n`,
    );
    console.log(
      "Open this URL in your browser and log in with your Onecta account:\n",
    );
    console.log(url.toString(), "\n");
  });
}

async function fetchGateway() {
  const token = await getAccessToken();
  const res = await fetch(`${API}/gateway-devices`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const remaining = res.headers.get("x-ratelimit-remaining-day");
  if (remaining != null) console.log(`API calls left today: ${remaining}`);
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return res.json();
}

async function snapshot() {
  const token = await getAccessToken();
  const res = await fetch(`${API}/gateway-devices`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  // Show whatever rate-limit headers Daikin sends.
  for (const [k, v] of res.headers)
    if (/ratelimit|retry-after/i.test(k)) console.log(`${k}: ${v}`);

  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  const data = await res.json();

  await mkdir(SNAP_DIR, { recursive: true });
  const file = `${SNAP_DIR}/${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  await writeFile(file, JSON.stringify(data, null, 2));
  console.log("Saved", file, "\n");

  for (const d of Array.isArray(data) ? data : []) {
    console.log(`Device: ${d.deviceModel ?? d.type ?? "unknown"}`);
    for (const mp of d.managementPoints ?? []) {
      const keys = Object.keys(mp).filter(
        (k) =>
          ![
            "embeddedId",
            "managementPointType",
            "managementPointSubType",
            "managementPointCategory",
          ].includes(k),
      );
      console.log(
        `  ${mp.managementPointType}${mp.managementPointSubType ? "/" + mp.managementPointSubType : ""}: ${keys.join(", ")}`,
      );
    }
  }
}

const SENSITIVE =
  /(^id$|deviceid|mac|ssid|serial|ipaddress|^ip$|name|address|lat|lon|firmware|wifi|token|pin)/i;
function redactValue(v, key = "") {
  if (Array.isArray(v)) return v.map((x) => redactValue(x, key));
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, redactValue(x, k)]),
    );
  }
  return SENSITIVE.test(key) && typeof v === "string" ? "<redacted>" : v;
}

async function redact() {
  const files = (await readdir(SNAP_DIR))
    .filter((f) => f.endsWith(".json"))
    .sort();
  if (!files.length) throw new Error("No snapshots. Run: npm run snapshot");
  const latest = files.at(-1);
  const data = JSON.parse(await readFile(`${SNAP_DIR}/${latest}`, "utf8"));
  await writeFile(
    "data/latest.redacted.json",
    JSON.stringify(redactValue(data), null, 2),
  );
  console.log(
    `Wrote data/latest.redacted.json from ${latest}. Skim it before sharing.`,
  );
}

async function poll() {
  const { openDb } = await import("./db.mjs");
  const { storeSnapshot } = await import("./store.mjs");
  const db = await openDb();
  const i = process.argv.indexOf("--loop");
  const loop = i !== -1;
  const minutes = Math.max(Number(process.argv[i + 1]) || 15, 5); // never faster than every 5 min

  const once = async () => {
    const stamp = new Date().toISOString();
    try {
      const data = await fetchGateway();
      const rawFile = `data/raw/${stamp.slice(0, 10)}.json`; // keep one raw copy per day
      await mkdir("data/raw", { recursive: true });
      try {
        await readFile(rawFile);
      } catch {
        await writeFile(rawFile, JSON.stringify(data, null, 2));
      }
      const r = storeSnapshot(db, data);
      console.log(stamp, r.summary);
      for (const w of r.warnings) console.warn("  WARNING:", w);
    } catch (e) {
      console.error(stamp, e.message);
    }
  };
  await once();
  if (loop) {
    console.log(`Polling every ${minutes} min. Ctrl+C to stop.`);
    setInterval(once, minutes * 60_000);
  } else db.close();
}

async function weather() {
  const { openDb } = await import("./db.mjs");
  const { updateWeather } = await import("./weather.mjs");
  const db = await openDb();
  await updateWeather(
    db,
    process.env.LATITUDE ?? "53.0027",
    process.env.LONGITUDE ?? "-2.1794",
  );
  db.close();
}

async function backfill() {
  const { openDb } = await import("./db.mjs");
  const { backfillDailyWeather } = await import("./weather.mjs");
  const db = await openDb();
  await backfillDailyWeather(
    db,
    process.env.LATITUDE ?? "53.0027",
    process.env.LONGITUDE ?? "-2.1794",
  );
  db.close();
}

async function report() {
  const { openDb } = await import("./db.mjs");
  const { report: run } = await import("./report.mjs");
  const db = await openDb();
  run(db);
  db.close();
}

const cmd = process.argv[2];
const commands = { auth, snapshot, redact, poll, weather, backfill, report };
if (!commands[cmd]) {
  console.log(
    "Usage: node daikin.mjs <auth|snapshot|redact|poll|weather|backfill|report>",
  );
  process.exit(1);
}
Promise.resolve(commands[cmd]()).catch((e) => {
  console.error(e.message);
  process.exit(1);
});

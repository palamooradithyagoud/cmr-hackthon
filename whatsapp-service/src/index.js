import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pino from "pino";
import QRCode from "qrcode";
import {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeWASocket,
  useMultiFileAuthState,
} from "baileys";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function normalizeDigits(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) {
    digits = `91${digits}`;
  }
  return digits;
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const PORT = Number(process.env.PORT || 3001);
const BOT_NUMBER = normalizeDigits(process.env.WHATSAPP_BOT_NUMBER || "917330602101");
const BASE_AUTH_PATH = path.resolve(
  process.env.WWEBJS_AUTH_PATH || path.join(__dirname, "..", ".wwebjs_auth")
);
const AUTH_PATH = path.join(BASE_AUTH_PATH, "baileys_auth");
const BACKEND_WEBHOOK_URL = (
  process.env.BACKEND_WEBHOOK_URL ||
  "http://127.0.0.1:8000/api/auth/whatsapp/webhook"
).trim();
const WEBHOOK_SECRET = (process.env.WHATSAPP_WEBHOOK_SECRET || "").trim();
const ADMIN_TOKEN = (process.env.WHATSAPP_ADMIN_TOKEN || "").trim();

fs.mkdirSync(AUTH_PATH, { recursive: true });

let sock = null;
let clientStatus = "initializing";
let isReady = false;
let connectedNumber = null;
let latestQrDataUrl = null;
let latestPairingCode = null;
let lastError = null;
let reconnectTimer = null;
let starting = false;

function formatPairingCode(code) {
  const clean = String(code || "").replace(/[^A-Za-z0-9]/g, "");
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return clean;
}

function extractJidDigits(jid) {
  if (!jid) return "";
  const userPart = String(jid).split("@")[0];
  const baseDigits = userPart.split(":")[0];
  return normalizeDigits(baseDigits);
}

function extractMessageText(msg) {
  const m = msg?.message;
  if (!m) return "";
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    ""
  ).trim();
}

async function startWhatsApp() {
  if (starting) return;
  starting = true;
  clientStatus = "initializing";
  lastError = null;

  try {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_PATH);
    let version;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      version = undefined;
    }

    sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: pino({ level: "silent" }),
      browser: Browsers.ubuntu("Chrome"),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        isReady = false;
        clientStatus = "awaiting_qr_scan";
        lastError = null;
        try {
          latestQrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
        } catch (err) {
          console.error("[whatsapp] QR render error:", err.message);
        }
        console.log(`[whatsapp] Fresh QR code ready at http://127.0.0.1:${PORT}/qr`);
      }

      if (connection === "open") {
        isReady = true;
        clientStatus = "ready";
        latestQrDataUrl = null;
        latestPairingCode = null;
        lastError = null;
        connectedNumber = extractJidDigits(sock?.user?.id) || BOT_NUMBER;
        console.log(`[whatsapp] Connected & ready as +${connectedNumber}`);
      }

      if (connection === "close") {
        isReady = false;
        connectedNumber = null;
        const statusCode =
          lastDisconnect?.error?.output?.statusCode ??
          lastDisconnect?.error?.statusCode;
        const errMsg = lastDisconnect?.error?.message || "Connection closed";
        lastError = errMsg;

        const isLoggedOut = statusCode === DisconnectReason.loggedOut;
        if (isLoggedOut) {
          clientStatus = "logged_out_restarting";
          console.warn("[whatsapp] Logged out — clearing session for fresh QR...");
          latestQrDataUrl = null;
          latestPairingCode = null;
          fs.rmSync(AUTH_PATH, { recursive: true, force: true });
          fs.mkdirSync(AUTH_PATH, { recursive: true });
        } else {
          clientStatus = `reconnecting:${statusCode || "closed"}`;
          console.warn(`[whatsapp] Connection closed (${statusCode}): ${errMsg}`);
        }

        if (!reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            startWhatsApp().catch((e) => {
              lastError = e.message;
              console.error("[whatsapp] Reconnect failed:", e.message);
            });
          }, isLoggedOut ? 1500 : 3000);
        }
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify" || !Array.isArray(messages)) return;

      for (const msg of messages) {
        try {
          if (!msg?.key || msg.key.fromMe) continue;
          const remoteJid = msg.key.remoteJid || "";
          if (!remoteJid || remoteJid.endsWith("@g.us") || remoteJid === "status@broadcast") {
            continue;
          }

          const body = extractMessageText(msg);
          if (!body) continue;

          const upper = body.toUpperCase();
          const looksLikeVerify =
            upper.includes("VERIFY") ||
            upper.includes("ANGADI") ||
            /\b[A-Z0-9]{6}\b/.test(upper);

          if (!looksLikeVerify) continue;

          const preferredJid =
            msg.key.remoteJidAlt && msg.key.remoteJidAlt.includes("@s.whatsapp.net")
              ? msg.key.remoteJidAlt
              : remoteJid;
          const senderDigits = extractJidDigits(preferredJid);
          if (!senderDigits) continue;

          const headers = { "Content-Type": "application/json" };
          if (WEBHOOK_SECRET) {
            headers["x-whatsapp-secret"] = WEBHOOK_SECRET;
          }

          const resp = await fetch(BACKEND_WEBHOOK_URL, {
            method: "POST",
            headers,
            body: JSON.stringify({
              sender_digits: senderDigits,
              message: body,
            }),
          });

          if (resp.ok) {
            const data = await resp.json();
            if (data && data.verified && sock) {
              await sock.sendMessage(remoteJid, {
                text: "✅ ANGADI verification complete! You can return to the app — your account is now verified.",
              });
            }
          }
        } catch (err) {
          console.error("[whatsapp] Inbound message error:", err.message);
        }
      }
    });
  } catch (err) {
    clientStatus = "init_error";
    lastError = err.message;
    console.error("[whatsapp] Launch error:", err.message);
  } finally {
    starting = false;
  }
}

const app = express();
app.use(express.json());

function verifySecret(req, res, next) {
  if (!WEBHOOK_SECRET) return next();
  const provided = String(req.headers["x-whatsapp-secret"] || "").trim();
  if (provided !== WEBHOOK_SECRET) {
    return res.status(401).json({ detail: "Unauthorized WhatsApp service request" });
  }
  return next();
}

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    engine: "baileys",
    status: clientStatus,
    ready: isReady,
    bot_number: BOT_NUMBER,
    connected_number: connectedNumber,
    has_qr: Boolean(latestQrDataUrl),
    pairing_code: latestPairingCode,
    auth_path: AUTH_PATH,
    error: lastError,
  });
});

app.post("/pair-code", async (req, res) => {
  if (ADMIN_TOKEN && req.query.token !== ADMIN_TOKEN) {
    return res.status(401).json({ detail: "Unauthorized" });
  }
  if (isReady) {
    return res.json({ already_connected: true, connected_number: connectedNumber });
  }
  if (!sock) {
    return res.status(503).json({ detail: "WhatsApp socket initializing, try again in 3s." });
  }
  try {
    const targetDigits = normalizeDigits(req.body?.phone || BOT_NUMBER);
    const rawCode = await sock.requestPairingCode(targetDigits);
    latestPairingCode = formatPairingCode(rawCode);
    return res.json({ pairing_code: latestPairingCode, phone: targetDigits });
  } catch (err) {
    return res.status(500).json({ detail: err.message || "Failed to generate pairing code" });
  }
});

app.get("/qr", (req, res) => {
  if (ADMIN_TOKEN && req.query.token !== ADMIN_TOKEN) {
    return res
      .status(401)
      .send("<h2>Unauthorized</h2><p>Append ?token=YOUR_WHATSAPP_ADMIN_TOKEN</p>");
  }

  const tokenQs = ADMIN_TOKEN ? `?token=${encodeURIComponent(ADMIN_TOKEN)}` : "";
  const refreshTag = isReady ? "" : '<meta http-equiv="refresh" content="6" />';
  const pairingHtml = latestPairingCode
    ? `<div style="margin:18px auto;padding:14px 18px;border-radius:14px;background:#f5f3ff;border:1px solid #ddd6fe;">
         <div style="font-size:12px;color:#5b21b6;font-weight:600;margin-bottom:4px;">8-DIGIT PAIRING CODE</div>
         <div style="font-size:26px;font-weight:800;letter-spacing:4px;color:#171717;">${escapeHtml(latestPairingCode)}</div>
         <div style="font-size:12px;color:#525252;margin-top:6px;">WhatsApp &rarr; Linked Devices &rarr; Link a Device &rarr; Link with phone number instead</div>
       </div>`
    : `<form method="post" action="/pair-code-ui${tokenQs}" style="margin-top:14px;">
         <button type="submit" style="padding:10px 16px;border-radius:12px;border:1px solid #d4d4d4;background:#171717;color:#fff;font-weight:600;font-size:13px;cursor:pointer;">
           Get 8-Digit Phone Pairing Code (+${escapeHtml(BOT_NUMBER)})
         </button>
       </form>`;

  const bodyHtml = isReady
    ? `<div style="color:#065f46;background:#d1fae5;padding:16px 20px;border-radius:14px;font-weight:600;">
         Connected to WhatsApp (+${escapeHtml(connectedNumber || BOT_NUMBER)})
       </div>
       <p style="margin-top:12px;color:#525252;">Session is persisted at <code>${escapeHtml(AUTH_PATH)}</code>.</p>`
    : latestQrDataUrl
      ? `<p style="color:#525252;">Open WhatsApp on <strong>+${escapeHtml(BOT_NUMBER)}</strong> &rarr; Linked Devices &rarr; Link a Device:</p>
         <img src="${latestQrDataUrl}" alt="WhatsApp QR Code" style="width:280px;height:280px;border:1px solid #e5e5e5;border-radius:16px;padding:12px;background:#fff;" />
         ${pairingHtml}
         <p style="margin-top:12px;font-size:13px;color:#737373;">Auto-refreshing every 6 seconds...</p>`
      : `<p style="color:#525252;">Status: <strong>${escapeHtml(clientStatus)}</strong></p>
         ${lastError ? `<p style="color:#b91c1c;">Note: ${escapeHtml(lastError)}</p>` : ""}
         ${pairingHtml}
         <p style="font-size:13px;color:#737373;">Connecting to WhatsApp servers...</p>`;

  return res.send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    ${refreshTag}
    <title>ANGADI WhatsApp OTP Bridge</title>
  </head>
  <body style="font-family:system-ui,-apple-system,sans-serif;max-width:440px;margin:40px auto;padding:0 20px;text-align:center;color:#171717;">
    <h1 style="font-size:22px;margin-bottom:8px;">ANGADI WhatsApp OTP Service</h1>
    <p style="font-size:14px;color:#525252;margin-bottom:20px;">Configured Sender: +${escapeHtml(BOT_NUMBER)}</p>
    ${bodyHtml}
  </body>
</html>`);
});

app.post("/pair-code-ui", async (req, res) => {
  if (ADMIN_TOKEN && req.query.token !== ADMIN_TOKEN) {
    return res.status(401).send("Unauthorized");
  }
  const tokenQs = ADMIN_TOKEN ? `?token=${encodeURIComponent(ADMIN_TOKEN)}` : "";
  if (sock && !isReady) {
    try {
      const rawCode = await sock.requestPairingCode(BOT_NUMBER);
      latestPairingCode = formatPairingCode(rawCode);
    } catch (err) {
      lastError = err.message;
    }
  }
  return res.redirect(`/qr${tokenQs}`);
});

app.post("/send-otp", verifySecret, async (req, res) => {
  if (!isReady || !sock) {
    return res.status(503).json({
      detail: `WhatsApp session not ready (${clientStatus}). Scan QR or enter pairing code at /qr first.`,
      status: clientStatus,
    });
  }

  const digits = normalizeDigits(req.body?.phone);
  const otp = String(req.body?.otp || "").trim();
  const roleLabel = req.body?.role === "business" ? "Business" : "User";

  if (!digits || digits.length < 11) {
    return res.status(400).json({ detail: "Invalid recipient phone number." });
  }
  if (!otp) {
    return res.status(400).json({ detail: "Missing OTP code." });
  }

  try {
    const results = await sock.onWhatsApp(digits);
    const match = Array.isArray(results) ? results.find((r) => r?.exists) : null;
    const targetJid = match?.jid || `${digits}@s.whatsapp.net`;

    if (!match?.exists) {
      return res.status(400).json({
        detail: `Number +${digits} is not registered on WhatsApp.`,
      });
    }

    const messageText = [
      `Your *ANGADI* ${roleLabel} verification OTP is: *${otp}*`,
      "",
      "Valid for 5 minutes. Do not share this code with anyone.",
    ].join("\n");

    await sock.sendMessage(targetJid, { text: messageText });
    return res.json({
      sent: true,
      to: digits,
      bot_number: connectedNumber || BOT_NUMBER,
    });
  } catch (err) {
    console.error("[whatsapp] send-otp failed:", err.message);
    return res.status(502).json({
      detail: `Failed to deliver WhatsApp OTP: ${err.message}`,
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`[whatsapp] Baileys HTTP bridge listening on 0.0.0.0:${PORT}`);
  console.log(`[whatsapp] Auth storage: ${AUTH_PATH}`);
  console.log(`[whatsapp] Configured bot number: +${BOT_NUMBER}`);
});

startWhatsApp().catch((err) => {
  lastError = err.message;
  console.error("[whatsapp] Startup error:", err.message);
});

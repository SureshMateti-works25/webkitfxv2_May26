import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import pino from "pino";
import QRCode from "qrcode";

const PORT = Number(process.env.PORT ?? "8080");
const COMMERCE_API_URL = (process.env.COMMERCE_API_URL ?? "http://localhost:5050").replace(/\/+$/, "");
const INGEST_SECRET = (process.env.WHATSAPP_INGEST_SECRET ?? "").trim();
const AUTH_DIR = path.resolve(process.env.AUTH_DIR ?? "./auth_info");
const BATCH_WINDOW_MS = Math.max(5000, Number(process.env.BATCH_WINDOW_MS ?? "90000"));
const INGEST_SELF = (process.env.INGEST_SELF ?? "false").toLowerCase() === "true";
const ALLOWED_GROUP_JIDS = new Set(
  (process.env.ALLOWED_GROUP_JIDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
);

interface BufferedMedia {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}

interface PendingBatch {
  groupJid: string;
  senderJid: string;
  senderPhone: string;
  texts: string[];
  media: BufferedMedia[];
  timer: NodeJS.Timeout;
  createdAt: number;
}

const pendingBatches = new Map<string, PendingBatch>();
let currentQr: string | null = null;
let isConnected = false;
let sock: WASocket | null = null;
let lastError: string | null = null;

function extractDigits(jid: string): string {
  const local = jid.split("@")[0] ?? jid;
  return local.replace(/\D/g, "");
}

function extractText(msg: WAMessage): string {
  const m = msg.message;
  if (!m) return "";
  return (
    m.conversation ??
    m.extendedTextMessage?.text ??
    m.imageMessage?.caption ??
    m.videoMessage?.caption ??
    m.documentMessage?.caption ??
    ""
  ).trim();
}

function guessExtension(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes("png")) return ".png";
  if (lower.includes("webp")) return ".webp";
  if (lower.includes("mp4")) return ".mp4";
  if (lower.includes("quicktime") || lower.includes("mov")) return ".mov";
  return ".jpg";
}

async function flushBatch(batchKey: string): Promise<void> {
  const batch = pendingBatches.get(batchKey);
  if (!batch) return;
  pendingBatches.delete(batchKey);
  clearTimeout(batch.timer);

  const combinedText = batch.texts.filter(Boolean).join("\n\n").trim();
  if (!combinedText && batch.media.length === 0) {
    return;
  }

  const form = new FormData();
  form.append("sourceType", "group");
  form.append("sourceKey", batch.groupJid);
  form.append("senderPhone", batch.senderPhone);
  form.append("text", combinedText);

  batch.media.forEach((item, idx) => {
    const blob = new Blob([new Uint8Array(item.buffer)], { type: item.mimeType });
    form.append("files", blob, item.fileName || `media-${idx + 1}${guessExtension(item.mimeType)}`);
  });

  const headers: Record<string, string> = {
    "X-Tenant-Id": process.env.TENANT_ID ?? "t1",
  };
  if (INGEST_SECRET) {
    headers["X-WhatsApp-Ingest-Secret"] = INGEST_SECRET;
  }

  try {
    const res = await fetch(`${COMMERCE_API_URL}/api/v1/webhooks/whatsapp/ingest`, {
      method: "POST",
      headers,
      body: form,
    });
    const bodyText = await res.text();
    console.log(
      `[ingest] group=${batch.groupJid} sender=${batch.senderPhone} media=${batch.media.length} status=${res.status} body=${bodyText.slice(0, 300)}`
    );
  } catch (err) {
    console.error(`[ingest] failed for group=${batch.groupJid}:`, err);
  }
}

async function enqueueMessage(msg: WAMessage): Promise<void> {
  const remoteJid = msg.key.remoteJid ?? "";
  if (!remoteJid.endsWith("@g.us")) return;
  if (msg.key.fromMe && !INGEST_SELF) return;
  if (ALLOWED_GROUP_JIDS.size > 0 && !ALLOWED_GROUP_JIDS.has(remoteJid)) return;
  if (!msg.message) return;

  const senderJid = msg.key.participant ?? remoteJid;
  const senderPhone = extractDigits(senderJid);
  const text = extractText(msg);

  let mediaItem: BufferedMedia | null = null;
  const imageMsg = msg.message.imageMessage;
  const videoMsg = msg.message.videoMessage;

  if (imageMsg || videoMsg) {
    try {
      const buffer = (await downloadMediaMessage(
        msg,
        "buffer",
        {},
        {
          logger: pino({ level: "silent" }),
          reuploadRequest: sock!.updateMediaMessage,
        }
      )) as Buffer;
      const mimeType = imageMsg?.mimetype ?? videoMsg?.mimetype ?? (videoMsg ? "video/mp4" : "image/jpeg");
      const ext = guessExtension(mimeType);
      mediaItem = {
        buffer,
        mimeType,
        fileName: `${msg.key.id ?? Date.now()}${ext}`,
      };
    } catch (err) {
      console.warn(`[media] download failed for msg=${msg.key.id}:`, err);
    }
  }

  if (!text && !mediaItem) return;

  const batchKey = `${remoteJid}::${senderJid}`;
  const existing = pendingBatches.get(batchKey);
  if (existing) {
    clearTimeout(existing.timer);
    if (text) existing.texts.push(text);
    if (mediaItem) existing.media.push(mediaItem);
    existing.timer = setTimeout(() => {
      void flushBatch(batchKey);
    }, BATCH_WINDOW_MS);
  } else {
    const timer = setTimeout(() => {
      void flushBatch(batchKey);
    }, BATCH_WINDOW_MS);
    pendingBatches.set(batchKey, {
      groupJid: remoteJid,
      senderJid,
      senderPhone,
      texts: text ? [text] : [],
      media: mediaItem ? [mediaItem] : [],
      timer,
      createdAt: Date.now(),
    });
  }
}

async function startSocket(): Promise<void> {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: true,
    syncFullHistory: false,
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      currentQr = qr;
      isConnected = false;
      console.log("[baileys] New QR code generated. Open /qr to scan.");
    }
    if (connection === "open") {
      currentQr = null;
      isConnected = true;
      lastError = null;
      console.log("[baileys] Connected to WhatsApp.");
    } else if (connection === "close") {
      isConnected = false;
      const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      lastError = `Disconnected (code=${statusCode ?? "unknown"})`;
      console.warn(`[baileys] ${lastError}. loggedOut=${loggedOut}`);
      if (loggedOut) {
        currentQr = null;
        try {
          if (fs.existsSync(AUTH_DIR)) {
            for (const entry of fs.readdirSync(AUTH_DIR)) {
              fs.rmSync(path.join(AUTH_DIR, entry), { recursive: true, force: true });
            }
          }
          console.log("[baileys] Cleared logged-out auth_info contents; generating fresh QR.");
        } catch (err) {
          console.error("[baileys] Failed to clear auth_info:", err);
        }
      }
      setTimeout(() => {
        void startSocket();
      }, 3000);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      try {
        await enqueueMessage(msg);
      } catch (err) {
        console.error("[baileys] enqueue error:", err);
      }
    }
  });
}

function startHttpServer(): void {
  const server = http.createServer(async (req, res) => {
    const url = req.url ?? "/";

    if (url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          connected: isConnected,
          qrReady: Boolean(currentQr),
          pendingBatches: pendingBatches.size,
          lastError,
        })
      );
      return;
    }

    if (url === "/groups") {
      if (!sock || !isConnected) {
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "WhatsApp not connected yet. Scan /qr first." }));
        return;
      }
      try {
        const groups = await sock.groupFetchAllParticipating();
        const list = Object.values(groups).map((g) => ({
          jid: g.id,
          subject: g.subject,
          participantsCount: g.participants?.length ?? 0,
        }));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(list, null, 2));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(err) }));
      }
      return;
    }

    if (url === "/flush" && req.method === "POST") {
      const keys = Array.from(pendingBatches.keys());
      await Promise.all(keys.map((k) => flushBatch(k)));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ flushed: keys.length }));
      return;
    }

    if (url === "/qr" || url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      if (isConnected) {
        res.end(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;">
          <h2>WhatsApp Group Listener: Connected</h2>
          <p>Session is active. View your Group JIDs at <a href="/groups">/groups</a>.</p>
        </body></html>`);
        return;
      }
      if (!currentQr) {
        res.end(`<!doctype html><html><head><meta http-equiv="refresh" content="3"></head>
          <body style="font-family:sans-serif;padding:24px;">
          <h2>Generating QR Code...</h2>
          <p>Refreshing automatically in 3 seconds.</p>
          ${lastError ? `<p style="color:#b91c1c">${lastError}</p>` : ""}
        </body></html>`);
        return;
      }
      const dataUrl = await QRCode.toDataURL(currentQr, { width: 320, margin: 2 });
      res.end(`<!doctype html><html><head><meta http-equiv="refresh" content="15"></head>
        <body style="font-family:sans-serif;padding:24px;">
        <h2>Scan with WhatsApp -> Linked Devices</h2>
        <img src="${dataUrl}" alt="WhatsApp QR Code" style="border:1px solid #ccc;border-radius:8px;" />
        <p style="color:#555;">This page refreshes every 15 seconds.</p>
      </body></html>`);
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  server.listen(PORT, () => {
    console.log(`[http] listening on :${PORT} (/health, /qr, /groups)`);
  });
}

startHttpServer();
void startSocket();

import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { attachHandlers, maintainPresence } from './handler.js';
import { getCachedMessage } from './utils/privacyFeatures.js';
import {
  saveSession,
  loadSession,
  deleteSession,
  getAllSettings
} from './database.js';

const logger = pino({ level: config.logLevel });
const sessions = new Map();

async function waitForSocketReady(sock, timeoutMs = 8000) {
  if (sock.ws?.readyState === 1) return true;
  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => { if (!done) { done = true; resolve(val); } };
    const onUpdate = (update) => {
      if (update.connection === 'connecting' || update.connection === 'open') {
        sock.ev.off('connection.update', onUpdate);
        finish(true);
      }
    };
    sock.ev.on('connection.update', onUpdate);
    setTimeout(() => {
      sock.ev.off('connection.update', onUpdate);
      finish(sock.ws?.readyState === 1);
    }, timeoutMs);
  });
}

function normalizePhone(phone) {
  let n = String(phone || '').replace(/\D/g, '');
  if (n.startsWith('0')) n = '254' + n.slice(1);
  return n;
}

export function getSession(sessionId) {
  return sessions.get(sessionId);
}

export function getAllSessions() {
  return Array.from(sessions.entries()).map(([id, s]) => ({
    sessionId: id,
    status: s.status || 'unknown',
    user: s.sock?.user?.id || null
  }));
}

export function getConnectedCount() {
  return Array.from(sessions.values()).filter(s => s.status === 'connected').length;
}

export function getSessionCount() {
  return sessions.size;
}

export async function startSession(sessionIdOrPhone, forceNew = false) {
  const sessionId = normalizePhone(sessionIdOrPhone) || 'main';
  const clean = sessionId;

  if (sessions.has(sessionId) && !forceNew) {
    const existing = sessions.get(sessionId);
    if (existing.pairingCode) return { sessionId, pairingCode: existing.pairingCode };
    return { sessionId, status: existing.status || 'connected' };
  }

  if (forceNew && sessions.has(sessionId)) {
    try { sessions.get(sessionId).sock?.end?.(); } catch {}
    sessions.delete(sessionId);
  }

  const sessionsDir = path.join(process.cwd(), 'sessions', sessionId);
  if (!fs.existsSync(sessionsDir)) fs.mkdirSync(sessionsDir, { recursive: true });

  const mongoCreds = await loadSession(sessionId);
  const { state, saveCreds } = await useMultiFileAuthState(sessionsDir);

  if (mongoCreds && !state.creds.registered) {
    try {
      Object.assign(state.creds, mongoCreds);
      console.log(`♻️ Restored session ${sessionId} from MongoDB`);
    } catch {}
  }

  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger,
    auth: state,
    printQRInTerminal: false,
    browser: ['MROFFLINE CONNECT', 'Chrome', '1.0.0'],
    syncFullHistory: false,
    markOnlineOnConnect: true,
    generateHighQualityLinkPreview: true,
    // FIXED: Return cached message so .vv / quoted / retries can fetch original
    getMessage: async (key) => {
      if (!key?.id) return undefined;
      const cached = getCachedMessage(key.id);
      return cached?.message;
    },
  });

  const sessionObj = { sock, status: 'connecting', pairingCode: null };
  sessions.set(sessionId, sessionObj);

  sock.ev.on('creds.update', async () => {
    try {
      await saveCreds();
      await saveSession(sessionId, state.creds);
    } catch (e) {
      console.log('creds.update save error:', e.message);
    }
  });

  attachHandlers(sock);

  // FIXED: Keep alwaysonline alive
  const presenceTimer = setInterval(() => {
    maintainPresence(sock).catch(() => {});
  }, 30000);
  sessionObj.presenceTimer = presenceTimer;

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === 'open') {
      sessionObj.status = 'connected';
      sessionObj.pairingCode = null;
      console.log(`✅ Connected: ${sock.user?.id} (session ${sessionId})`);
      try { await saveSession(sessionId, state.creds); } catch {}
      maintainPresence(sock).catch(() => {});
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log(`🔌 Connection closed for ${sessionId}, code=${statusCode}, reconnect=${shouldReconnect}`);
      sessionObj.status = 'disconnected';
      if (sessionObj.presenceTimer) clearInterval(sessionObj.presenceTimer);
      sessions.delete(sessionId);
      if (shouldReconnect) {
        setTimeout(() => startSession(sessionId).catch(e => console.log('Reconnect failed:', e.message)), 3000);
      } else {
        await deleteSession(sessionId);
        try { fs.rmSync(sessionsDir, { recursive: true, force: true }); } catch {}
      }
    }
  });

  if (!state.creds.registered) {
    console.log(`⏳ Waiting for WhatsApp connection for ${clean}...`);
    await waitForSocketReady(sock, 8000);
    await new Promise(r => setTimeout(r, 2000));
    let code = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        code = await sock.requestPairingCode(clean);
        console.log(`✅ Pairing code generated (attempt ${attempt}) for ${clean}`);
        break;
      } catch (e) {
        console.log(`Pairing attempt ${attempt} failed: ${e.message}, retrying...`);
        if (attempt < 3) {
          await waitForSocketReady(sock, 5000);
          await new Promise(r => setTimeout(r, 3000));
        }
      }
    }
    if (!code) {
      sessions.delete(sessionId);
      throw new Error('Could not generate pairing code. Socket not connected. Try again.');
    }
    sessionObj.pairingCode = code;
    sessionObj.status = 'pairing';
    return { sessionId, pairingCode: code };
  }

  await new Promise(r => setTimeout(r, 1000));
  return { sessionId, status: 'connected' };
}

export async function restoreAllSessions() {
  console.log('♻️ Restoring sessions...');
  const ownerPhone = normalizePhone(config.ownerNumber);
  const candidates = [ownerPhone, 'main'].filter(Boolean);
  for (const id of candidates) {
    try {
      const creds = await loadSession(id);
      if (creds?.registered) {
        console.log(`Found saved session for ${id}, restoring...`);
        await startSession(id);
      }
    } catch (e) {
      console.log(`Restore ${id} failed:`, e.message);
    }
  }
  try {
    const base = path.join(process.cwd(), 'sessions');
    if (fs.existsSync(base)) {
      const dirs = fs.readdirSync(base).filter(d => {
        try { return fs.statSync(path.join(base, d)).isDirectory(); } catch { return false; }
      });
      for (const dir of dirs) {
        if (sessions.has(dir)) continue;
        try {
          const credsFile = path.join(base, dir, 'creds.json');
          if (fs.existsSync(credsFile)) {
            const data = JSON.parse(fs.readFileSync(credsFile, 'utf8'));
            if (data?.registered) {
              console.log(`Found local session ${dir}, restoring...`);
              await startSession(dir);
            }
          }
        } catch {}
      }
    }
  } catch (e) { console.log('Local restore scan failed:', e.message); }
  console.log(`♻️ Restore done. Active sessions: ${sessions.size}`);
  return sessions.size;
}

export async function logoutSession(sessionId) {
  const s = sessions.get(sessionId);
  if (s?.presenceTimer) clearInterval(s.presenceTimer);
  if (s?.sock) {
    try { await s.sock.logout(); } catch {}
  }
  sessions.delete(sessionId);
  await deleteSession(sessionId);
  return true;
}

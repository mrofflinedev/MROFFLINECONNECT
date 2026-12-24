import {
  makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  DisconnectReason
} from '@whiskeysockets/baileys';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { getAllSettings, saveSession } from './database.js';
import { handleMessage } from './handler.js';

const sessions = new Map();
// AntiDelete cache: msgId -> { chat, sender, text, message }
const messageCache = new Map();
const logger = pino({ level: config.logLevel });

export function getConnectedCount() {
  let count = 0;
  for (const s of sessions.values()) if (s.sock?.user) count++;
  return count;
}

function getTextFromMessage(message = {}) {
  if (!message) return '';
  return message.conversation
    || message.extendedTextMessage?.text
    || message.imageMessage?.caption
    || message.videoMessage?.caption
    || message.documentMessage?.caption
    || message.stickerMessage?.caption
    || '[media]';
}

function getViewOnceInner(message = {}) {
  // Unwrap ephemeral + viewOnce
  let m = message;
  if (m.ephemeralMessage?.message) m = m.ephemeralMessage.message;
  return m.viewOnceMessage?.message
    || m.viewOnceMessageV2?.message
    || m.viewOnceMessageV2Extension?.message
    || null;
}

export async function startSession(phoneNumber, forceNew = false) {
  const clean = phoneNumber.replace(/\D/g, '');
  const sessionId = clean;
  if (sessions.has(sessionId) && !forceNew) return { sessionId, status: 'exists' };

  const authPath = path.join(process.cwd(), 'sessions', sessionId);
  fs.mkdirSync(authPath, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(authPath);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    printQRInTerminal: false,
    browser: ['MROFFLINECONNECT', 'Chrome', '1.0'],
    syncFullHistory: false,
    markOnlineOnConnect: true,
  });

  sessions.set(sessionId, { sock, phoneNumber: clean });
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'open') {
      logger.info(`✅ Connected: ${clean}`);
      try { await saveSession(sessionId, state.creds); } catch {}
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) {
        setTimeout(() => startSession(phoneNumber, true), 5000);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    let settings;
    try { settings = await getAllSettings(); } catch { settings = {}; }

    for (const msg of messages) {
      try {
        if (!msg.message) continue;
        const chat = msg.key.remoteJid;
        const sender = msg.key.participant || msg.key.remoteJid;

        // ===== 1. AUTO VIEW STATUS - INSTANT =====
        if (chat === 'status@broadcast') {
          if (settings.autostatus && !msg.key.fromMe) {
            try { await sock.readMessages([msg.key]); } catch {}
            // Auto-like status if autolike is on
            if (settings.autolike) {
              try {
                await sock.sendMessage(chat, { react: { key: msg.key, text: settings.autolikeEmoji || '❤️' } });
              } catch {}
            }
          }
          continue; // never run commands on status
        }

        // ===== 2. ANTI DELETE - Detect REVOKE =====
        const proto = msg.message?.protocolMessage;
        if (proto?.type === 0 && proto?.key?.id) {
          if (settings.antidelete) {
            const cached = messageCache.get(proto.key.id);
            if (cached) {
              const deleter = sender;
              // Send to same chat
              await sock.sendMessage(cached.chat, {
                text: `🗑️ *Anti Delete*\n@${deleter.split('@')[0]} deleted a message:\n\n${cached.text}`
              }, { mentions: [deleter] });
              // If it was media, resend media too
              if (cached.message && cached.text === '[media]') {
                try { await sock.sendMessage(cached.chat, cached.message); } catch {}
              }
              // Also to owner DM if deleted in group
              if (cached.chat.endsWith('@g.us')) {
                try {
                  await sock.sendMessage(config.ownerJid, {
                    text: `🗑️ *Anti Delete* in ${cached.chat}\n@${deleter.split('@')[0]} deleted:\n\n${cached.text}`
                  }, { mentions: [deleter] });
                } catch {}
              }
            }
          }
          continue;
        }

        // ===== 3. SAVE TO CACHE FOR ANTI DELETE =====
        if (settings.antidelete && msg.key.id && !msg.key.fromMe) {
          messageCache.set(msg.key.id, {
            chat,
            sender,
            text: getTextFromMessage(msg.message),
            message: JSON.parse(JSON.stringify(msg.message || {})),
            time: Date.now()
          });
          if (messageCache.size > 1000) {
            const first = messageCache.keys().next().value;
            messageCache.delete(first);
          }
        }

        // ===== 4. ANTI VIEW ONCE =====
        if (settings.antiviewonce && !msg.key.fromMe) {
          const inner = getViewOnceInner(msg.message);
          if (inner) {
            const from = sender;
            await sock.sendMessage(chat, {
              text: `👁️ *Anti ViewOnce*\nFrom: @${from.split('@')[0]}\n_Saved below:_`
            }, { mentions: [from] });
            await sock.sendMessage(chat, inner);
            // Also forward to owner so you never miss it
            if (chat !== config.ownerJid) {
              await sock.sendMessage(config.ownerJid, {
                text: `👁️ *Anti ViewOnce*\nFrom: @${from.split('@')[0]} in ${chat}`
              }, { mentions: [from] });
              await sock.sendMessage(config.ownerJid, inner);
            }
          }
        }

        // ===== 5. NORMAL COMMANDS =====
        await handleMessage(sock, msg, { sessionId });

      } catch (e) {
        logger.error({ err: e }, 'upsert handler error');
      }
    }
  });

  // ===== PAIRING CODE =====
  if (!state.creds.registered) {
    const code = await sock.requestPairingCode(clean);
    return { sessionId, pairingCode: code };
  }
  return { sessionId, status: 'connected' };
}

export async function restoreAllSessions() {
  const dir = path.join(process.cwd(), 'sessions');
  if (!fs.existsSync(dir)) return;
  for (const folder of fs.readdirSync(dir)) {
    try { await startSession(folder, false); } catch {}
  }
}
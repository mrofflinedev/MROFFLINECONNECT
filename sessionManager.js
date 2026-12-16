import pino from 'pino';
import makeWASocket, { Browsers, DisconnectReason, delay } from '@whiskeysockets/baileys';
import { config } from './config.js';
import { getActiveSessionIds, useMultiUserMongoAuthState } from './database.js';
import { attachHandlers, maintainPresence } from './handler.js';

const logger = pino({ level: config.logLevel });
const activeSockets = new Map();
const presenceTimers = new Map();
const expiryTimers = new Map();

export async function startSession(phoneNumber, isNewPairing = false) {
  const cleanNumber = phoneNumber.replace(/\D/g, '');
  if (cleanNumber.length < 10 || cleanNumber.length > 15) {
    throw new Error('Invalid phone number format. Use international format e.g. 254712345678');
  }

  // Close existing unlinked socket if user requests a fresh code
  if (activeSockets.has(cleanNumber)) {
    const existing = activeSockets.get(cleanNumber);
    if (existing?.user && !isNewPairing) {
      return { status: 'already_connected', number: cleanNumber };
    }
    try {
      existing.end(new Error('Restarting session'));
    } catch {}
    activeSockets.delete(cleanNumber);
  }

  const { state, saveCreds, clearSession } = await useMultiUserMongoAuthState(cleanNumber);

  const sock = makeWASocket({
    auth: state,
    browser: Browsers.ubuntu('Chrome'),
    logger,
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false
  });

  activeSockets.set(cleanNumber, sock);
  attachHandlers(sock);

  sock.ev.on('creds.update', () => {
    saveCreds().catch((err) => logger.error({ err, user: cleanNumber }, 'Failed saving creds'));
  });

  sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      clearTimeout(expiryTimers.get(cleanNumber));
      expiryTimers.delete(cleanNumber);
      logger.info({ user: cleanNumber }, 'WhatsApp account linked and active!');

      clearInterval(presenceTimers.get(cleanNumber));
      const timer = setInterval(() => {
        maintainPresence(sock).catch(() => {});
      }, 4 * 60 * 1000);
      presenceTimers.set(cleanNumber, timer);
      maintainPresence(sock).catch(() => {});
    }

    if (connection === 'close') {
      clearInterval(presenceTimers.get(cleanNumber));
      presenceTimers.delete(cleanNumber);
      const statusCode = lastDisconnect?.error?.output?.statusCode;

      if (statusCode === DisconnectReason.loggedOut) {
        logger.warn({ user: cleanNumber }, 'Session logged out. Cleaning up database...');
        activeSockets.delete(cleanNumber);
        await clearSession();
        return;
      }

      // Auto-reconnect if already registered
      if (state.creds.registered) {
        setTimeout(() => startSession(cleanNumber, false).catch(() => {}), 5000);
      }
    }
  });

  // If not yet linked, generate pairing code and start 10-minute expiration timer
  if (!state.creds.registered) {
    await delay(2500); // Wait briefly for socket handshake
    const rawCode = await sock.requestPairingCode(cleanNumber);
    const formattedCode = rawCode?.match(/.{1,4}/g)?.join('-') || rawCode;

    // Auto-expire after 10 minutes (600,000 ms) if not linked
    clearTimeout(expiryTimers.get(cleanNumber));
    const expTimer = setTimeout(async () => {
      if (!sock.user) {
        logger.info({ user: cleanNumber }, 'Pairing code expired after 10 minutes.');
        try {
          sock.end(new Error('Pairing code expired'));
        } catch {}
        activeSockets.delete(cleanNumber);
        await clearSession();
      }
    }, 10 * 60 * 1000);
    expiryTimers.set(cleanNumber, expTimer);

    return {
      status: 'pairing',
      code: formattedCode,
      expiresAt: Date.now() + 10 * 60 * 1000
    };
  }

  return { status: 'connected', number: cleanNumber };
}

export async function restoreAllSessions() {
  const sessionIds = await getActiveSessionIds();
  logger.info({ count: sessionIds.length }, 'Restoring linked WhatsApp accounts from MongoDB...');
  for (const id of sessionIds) {
    startSession(id, false).catch((err) =>
      logger.error({ err, id }, 'Failed to restore session')
    );
  }
}

export function getConnectedCount() {
  let count = 0;
  for (const sock of activeSockets.values()) {
    if (sock?.user) count++;
  }
  return count;
}

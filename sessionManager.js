import pino from 'pino';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  delay
} from '@whiskeysockets/baileys';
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

  // Close any existing socket for this number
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

  // Wipe stale half-paired credentials when user explicitly requests a new code
  if (isNewPairing) {
    const tempAuth = await useMultiUserMongoAuthState(cleanNumber);
    await tempAuth.clearSession();
  }

  const { state, saveCreds, clearSession } = await useMultiUserMongoAuthState(cleanNumber);

  const sock = makeWASocket({
    auth: state,
    browser: Browsers.ubuntu('Chrome'),
    logger,
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    connectTimeoutMs: 30000,
    keepAliveIntervalMs: 20000
  });

  activeSockets.set(cleanNumber, sock);
  attachHandlers(sock);

  sock.ev.on('creds.update', async () => {
    try {
      await saveCreds();
    } catch (err) {
      logger.error({ err, user: cleanNumber }, 'Failed saving creds');
    }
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
      logger.warn({ user: cleanNumber, statusCode }, 'Session connection closed');

      if (statusCode === DisconnectReason.loggedOut) {
        logger.warn({ user: cleanNumber }, 'Session logged out. Cleaning up database...');
        activeSockets.delete(cleanNumber);
        await clearSession();
        return;
      }

      // Immediately reconnect on 515 (restartRequired) right after user enters pairing code
      const isPairingRestart = statusCode === DisconnectReason.restartRequired || statusCode === 515;
      if (isPairingRestart || state.creds.registered || expiryTimers.has(cleanNumber)) {
        const waitMs = isPairingRestart ? 200 : 2500;
        setTimeout(() => startSession(cleanNumber, false).catch(() => {}), waitMs);
      }
    }
  });

  if (!state.creds.registered && isNewPairing) {
    // Wait until socket starts connecting before requesting code
    await delay(1500);
    const rawCode = await sock.requestPairingCode(cleanNumber);
    const formattedCode = rawCode?.match(/.{1,4}/g)?.join('-') || rawCode;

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

import pino from 'pino';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore
} from '@whiskeysockets/baileys';
import { config } from './config.js';
import { getActiveSessionIds, useMultiUserMongoAuthState } from './database.js';
import { attachHandlers, maintainPresence } from './handler.js';

const logger = pino({ level: config.logLevel });
const activeSockets = new Map();
const presenceTimers = new Map();
const expiryTimers = new Map();

let cachedVersion = null;
async function getWaVersion() {
  if (cachedVersion) return cachedVersion;
  try {
    const { version } = await fetchLatestBaileysVersion();
    cachedVersion = version;
    return version;
  } catch {
    return undefined;
  }
}

function clearPresenceTimer(number) {
  const t = presenceTimers.get(number);
  if (t) clearInterval(t);
  presenceTimers.delete(number);
}

function clearExpiryTimer(number) {
  const t = expiryTimers.get(number);
  if (t) clearTimeout(t);
  expiryTimers.delete(number);
}

export async function startSession(phoneNumber, isNewPairing = false) {
  const cleanNumber = String(phoneNumber || '').replace(/\D/g, '');
  if (cleanNumber.length < 10 || cleanNumber.length > 15) {
    throw new Error('Invalid phone number format. Use international format e.g. 254712345678');
  }

  // 1. Kill any existing socket for this number first
  if (activeSockets.has(cleanNumber)) {
    const existing = activeSockets.get(cleanNumber);
    if (existing?.user && !isNewPairing) {
      return { status: 'already_connected', number: cleanNumber };
    }
    try { existing.end(new Error('Restarting session')); } catch {}
    activeSockets.delete(cleanNumber);
  }
  clearPresenceTimer(cleanNumber);
  clearExpiryTimer(cleanNumber);

  // 2. For new pairing, wipe old creds from MongoDB
  if (isNewPairing) {
    const tempAuth = await useMultiUserMongoAuthState(cleanNumber);
    await tempAuth.clearSession();
  }

  const { state, saveCreds, clearSession } = await useMultiUserMongoAuthState(cleanNumber);
  const version = await getWaVersion();

  // Track pending MongoDB writes so 515 reconnect never reads stale creds
  let pendingSave = Promise.resolve();
  let isPairingFlow = isNewPairing && !state.creds.registered;

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger)
    },
    browser: Browsers.ubuntu('Chrome'),
    logger,
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    keepAliveIntervalMs: 25000
  });

  activeSockets.set(cleanNumber, sock);
  attachHandlers(sock);

  sock.ev.on('creds.update', () => {
    pendingSave = pendingSave
      .then(() => saveCreds())
      .catch((err) => logger.error({ err, user: cleanNumber }, 'Failed saving creds'));
  });

  // 3. Wait for handshake - DO NOT reject on 515, that's normal
  const readyForPairing = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('WhatsApp handshake timed out. Try again.')), 30000);
    const listener = ({ connection, lastDisconnect }) => {
      if (connection === 'connecting' || connection === 'open') {
        clearTimeout(timeout);
        sock.ev.off('connection.update', listener);
        resolve();
      } else if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        // 515 / restartRequired = WhatsApp closing to apply new creds - NOT an error
        if (code === 515 || code === DisconnectReason.restartRequired) {
          clearTimeout(timeout);
          sock.ev.off('connection.update', listener);
          resolve();
          return;
        }
        clearTimeout(timeout);
        sock.ev.off('connection.update', listener);
        reject(new Error(`Connection closed early (${code || 'unknown'})`));
      }
    };
    sock.ev.on('connection.update', listener);
  });

  sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      clearExpiryTimer(cleanNumber);
      isPairingFlow = false;
      logger.info({ user: cleanNumber }, 'WhatsApp account linked and active!');

      clearPresenceTimer(cleanNumber);
      const timer = setInterval(() => {
        maintainPresence(sock).catch(() => {});
      }, 4 * 60 * 1000);
      presenceTimers.set(cleanNumber, timer);
      maintainPresence(sock).catch(() => {});
    }

    if (connection === 'close') {
      clearPresenceTimer(cleanNumber);
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      logger.warn({ user: cleanNumber, statusCode }, 'Session connection closed');

      // Logged out from phone - wipe DB
      if (statusCode === DisconnectReason.loggedOut) {
        logger.warn({ user: cleanNumber }, 'Session logged out. Cleaning up database...');
        activeSockets.delete(cleanNumber);
        clearExpiryTimer(cleanNumber);
        await clearSession();
        return;
      }

      // 401 = bad creds, don't loop forever
      if (statusCode === DisconnectReason.badSession) {
        activeSockets.delete(cleanNumber);
        clearExpiryTimer(cleanNumber);
        await clearSession();
        return;
      }

      // Wait for MongoDB write to finish BEFORE reconnecting
      await pendingSave;

      const isPairingRestart = statusCode === DisconnectReason.restartRequired || statusCode === 515;
      const shouldReconnect = isPairingRestart || state.creds.registered || expiryTimers.has(cleanNumber);

      if (shouldReconnect) {
        // If we are in pairing flow, user just entered code - reconnect fast
        const waitMs = isPairingRestart ? 500 : 2500;
        // Don't reconnect if this socket was replaced
        if (activeSockets.get(cleanNumber) === sock) {
          activeSockets.delete(cleanNumber);
          setTimeout(() => startSession(cleanNumber, false).catch(() => {}), waitMs);
        }
      } else {
        activeSockets.delete(cleanNumber);
      }
    }
  });

  // 4. Generate pairing code
  if (!state.creds.registered && isNewPairing) {
    await readyForPairing;
    // Small delay so socket is fully ready
    await new Promise((r) => setTimeout(r, 1000));
    const rawCode = await sock.requestPairingCode(cleanNumber);
    const formattedCode = rawCode?.match(/.{1,4}/g)?.join('-') || rawCode;

    // REAL WhatsApp expiry is ~60 seconds, not 10 minutes
    clearExpiryTimer(cleanNumber);
    const expTimer = setTimeout(async () => {
      if (!sock.user && activeSockets.get(cleanNumber) === sock) {
        logger.info({ user: cleanNumber }, 'Pairing code expired after 60 seconds.');
        try { sock.end(new Error('Pairing code expired')); } catch {}
        activeSockets.delete(cleanNumber);
        await clearSession();
      }
    }, 60 * 1000);
    expiryTimers.set(cleanNumber, expTimer);

    return {
      status: 'pairing',
      code: formattedCode,
      expiresAt: Date.now() + 60 * 1000,
      expiresInSeconds: 60
    };
  }

  return { status: 'connected', number: cleanNumber };
}

export async function restoreAllSessions() {
  await getWaVersion();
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
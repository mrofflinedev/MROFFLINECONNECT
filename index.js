import express from 'express';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import makeWASocket, {
  Browsers,
  DisconnectReason
} from '@whiskeysockets/baileys';
import { config } from './config.js';
import {
  connectDatabase,
  enableDefaultStatusAutomation,
  getAllSettings,
  useMongoAuthState
} from './database.js';
import { attachHandlers, maintainPresence } from './handler.js';
import { getBrandImage } from './utils/branding.js';
import { attachDashboard } from './dashboard.js';

const logger = pino({ level: config.logLevel });
const app = express();
app.disable('x-powered-by');
app.get('/health', (_request, response) => response.status(200).json({ status: 'ok' }));

let activeSocket;
let reconnectTimer;
let presenceTimer;
let shuttingDown = false;
let pairingRequested = false;
let profilePictureUpdated = false;

attachDashboard(app, { getSocket: () => activeSocket, logger });

const server = app.listen(config.port, '0.0.0.0', () => {
  logger.info({ port: config.port }, 'Health-check and dashboard server listening');
});

async function requestPairingCodeWithRetry(sock, state) {
  if (pairingRequested) return;
  if (state.creds.registered) return;
  if (config.pairingMethod !== 'code') return;
  if (!config.phoneNumber) {
    logger.warn('PHONE_NUMBER is empty; set PAIRING_METHOD=qr or provide PHONE_NUMBER for pairing code.');
    return;
  }

  pairingRequested = true;

  // Wait for socket to be ready before asking WhatsApp
  await new Promise((r) => setTimeout(r, 3000));

  // Clean number: 2547..., no +, no spaces
  const cleanNumber = String(config.phoneNumber).replace(/[^0-9]/g, '');
  logger.info({ phoneNumber: cleanNumber }, 'Requesting pairing code...');

  try {
    const code = await sock.requestPairingCode(cleanNumber);
    logger.info(`Pairing code: ${code}`);
    logger.info('On your phone, open WhatsApp > Linked devices > Link a device > Link with phone number instead.');
    logger.info('Enter the code fast - it expires in about 30 seconds.');
  } catch (error) {
    logger.error({ err: error }, 'Pairing code request failed, will retry on next reconnect');
    pairingRequested = false; // allow retry on next connection.update / reconnect
  }
}

async function startWhatsApp() {
  if (shuttingDown) return;
  const { state, saveCreds } = await useMongoAuthState();
  const sock = makeWASocket({
    auth: state,
    browser: Browsers.ubuntu('Chrome'),
    logger,
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false
  });
  activeSocket = sock;
  attachHandlers(sock);

  sock.ev.on('creds.update', () => {
    saveCreds().catch((error) => logger.error({ err: error }, 'Failed to persist WhatsApp credentials'));
  });

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && config.pairingMethod === 'qr') {
      logger.info('Scan this QR code from WhatsApp > Linked devices > Link a device:');
      qrcode.generate(qr, { small: true });
    }

    // FIX: Only ask for pairing code AFTER WhatsApp starts connecting
    // NOT immediately after makeWASocket - that caused 428 Connection Closed
    if (connection === 'connecting') {
      await requestPairingCodeWithRetry(sock, state);
    }

    if (connection === 'open') {
      pairingRequested = false;
      logger.info({ user: sock.user?.id }, 'WhatsApp connection established');
      if (!profilePictureUpdated) {
        try {
          await sock.updateProfilePicture(sock.user.id, await getBrandImage());
          profilePictureUpdated = true;
          logger.info('Branded MR Offline Dev profile picture applied');
        } catch (error) {
          logger.error({ err: error }, 'Failed to apply the branded profile picture');
        }
      }
      clearInterval(presenceTimer);
      presenceTimer = setInterval(() => {
        maintainPresence(sock).catch((error) => logger.warn({ err: error }, 'Presence update failed'));
      }, 4 * 60 * 1000);
      try {
        await maintainPresence(sock);
      } catch (error) {
        logger.warn({ err: error }, 'Initial presence update failed');
      }
    }

    if (connection === 'close') {
      clearInterval(presenceTimer);
      pairingRequested = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      logger.warn({ code }, 'WhatsApp connection closed');
      if (code === DisconnectReason.loggedOut) {
        logger.error('WhatsApp session was logged out. Remove the MongoDB auth records and pair again.');
        return;
      }
      if (!shuttingDown) {
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          startWhatsApp().catch((error) => logger.error({ err: error }, 'Reconnect failed'));
        }, 5000);
      }
    }
  });
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down');
  clearTimeout(reconnectTimer);
  clearInterval(presenceTimer);
  activeSocket?.end(new Error(`Process received ${signal}`));
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

try {
  await connectDatabase();
  logger.info('MongoDB connected; WhatsApp auth and settings are persisted.');
  await enableDefaultStatusAutomation();
  await getAllSettings();
  await startWhatsApp();
} catch (error) {
  // FIX: Don't kill the whole app if WhatsApp pairing fails once.
  // Keep health server alive so Render doesn't send 502, and let reconnect retry.
  logger.error({ err: error }, 'Startup error, health server stays alive, will retry WhatsApp');
  if (!shuttingDown) {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      startWhatsApp().catch((e) => logger.error({ err: e }, 'Reconnect failed'));
    }, 5000);
  }
    }

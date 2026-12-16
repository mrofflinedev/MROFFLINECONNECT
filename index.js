import express from 'express';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import makeWASocket, { Browsers, DisconnectReason } from '@whiskeysockets/baileys';
import { config } from './config.js';
import { connectDatabase, useMongoAuthState } from './database.js';
import { handleGroupParticipants, handleMessageUpdates, handleMessages } from './handler.js';
import { getSettings } from './database.js';

const app = express();
app.disable('x-powered-by');
app.get(['/', '/health'], (_request, response) => {
  response.status(200).type('text/plain').send('MROFFLINECONNECT is Alive!');
});

const server = app.listen(config.port, '0.0.0.0', () => {
  console.info(`Health server listening on port ${config.port}.`);
});

let socket;
let closing = false;
let reconnectTimer;
let presenceTimer;
const logger = pino({ level: process.env.LOG_LEVEL || 'info' });

function scheduleReconnect(delay = 2000) {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(async () => {
    if (closing) return;
    try {
      await startWhatsApp();
    } catch (error) {
      logger.error({ err: error }, 'WhatsApp reconnect failed');
      scheduleReconnect(Math.min(delay * 2, 30_000));
    }
  }, delay);
}

async function handleConnectionUpdate(update) {
  const { connection, lastDisconnect, qr } = update;
  if (qr) {
    console.info('Pairing QR fallback: scan this code from WhatsApp > Linked devices.');
    qrcode.generate(qr, { small: true });
  }
  if (connection === 'open') {
    console.info(`WhatsApp connected as ${socket.user?.id || 'unknown account'}.`);
    if (presenceTimer) clearInterval(presenceTimer);
    presenceTimer = setInterval(async () => {
      try {
        if ((await getSettings(config.ownerJid)).alwaysonline) {
          await socket.sendPresenceUpdate('available');
        }
      } catch (error) {
        logger.warn({ err: error }, 'Unable to refresh online presence');
      }
    }, 60_000);
    if ((await getSettings(config.ownerJid)).alwaysonline) {
      await socket.sendPresenceUpdate('available');
    }
  }
  if (connection === 'close' && !closing) {
    const status = lastDisconnect?.error?.output?.statusCode;
    const loggedOut = status === DisconnectReason.loggedOut;
    console.warn(`WhatsApp connection closed (${status ?? 'unknown status'}).`);
    if (!loggedOut) scheduleReconnect();
    else console.error('WhatsApp logged out. Remove the stored MongoDB auth state and pair again.');
  }
}

async function startWhatsApp() {
  const { state, saveCreds } = await useMongoAuthState();
  socket = makeWASocket({
    auth: state,
    logger,
    browser: Browsers.macOS('Chrome'),
    printQRInTerminal: false,
    markOnlineOnConnect: true,
    syncFullHistory: false
  });

  socket.ev.on('creds.update', saveCreds);
  socket.ev.on('messages.upsert', update => {
    void handleMessages(socket, update);
  });
  socket.ev.on('messages.update', updates => {
    void handleMessageUpdates(socket, updates).catch(error =>
      console.error('Deleted-message recovery error:', error)
    );
  });
  socket.ev.on('group-participants.update', update => {
    void handleGroupParticipants(socket, update).catch(error =>
      console.error('Welcome message error:', error)
    );
  });
  socket.ev.on('connection.update', update => {
    void handleConnectionUpdate(update).catch(error =>
      logger.error({ err: error }, 'Connection update handler failed')
    );
  });

  if (!state.creds.registered && config.autoPair) {
    if (!config.phoneNumber) {
      console.info('Set PHONE_NUMBER (international format, digits only) to request a pairing code; QR fallback remains available.');
    } else {
      const currentSocket = socket;
      setTimeout(async () => {
        if (closing || socket !== currentSocket) return;
        try {
          const code = await currentSocket.requestPairingCode(config.phoneNumber);
          console.info(`WhatsApp pairing code: ${code}`);
          console.info('Enter this code on the phone: WhatsApp > Linked devices > Link a device > Link with phone number instead.');
        } catch (error) {
          console.error('Could not request a WhatsApp pairing code:', error.message);
        }
      }, 5000);
    }
  }
}

async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.info(`Received ${signal}; shutting down.`);
  clearTimeout(reconnectTimer);
  clearInterval(presenceTimer);
  try {
    socket?.end(undefined);
  } catch (error) {
    logger.warn({ err: error }, 'WhatsApp socket shutdown error');
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await connectDatabase(config.mongodbUri);
  await startWhatsApp();
} catch (error) {
  console.error('Startup failed:', error);
  server.close(() => process.exit(1));
}

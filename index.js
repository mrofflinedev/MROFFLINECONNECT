import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import pino from 'pino';
import { config } from './config.js';
import {
  connectDatabase,
  enableDefaultStatusAutomation,
  getAllSettings
} from './database.js';
import {
  getConnectedCount,
  restoreAllSessions,
  startSession
} from './sessionManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const logger = pino({ level: config.logLevel });
const app = express();

app.disable('x-powered-by');
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok', activeUsers: getConnectedCount() });
});

app.post('/api/pair', async (request, response) => {
  try {
    const { phoneNumber } = request.body || {};
    if (!phoneNumber) {
      return response.status(400).json({ error: 'Phone number is required.' });
    }
    const result = await startSession(phoneNumber, true);
    response.status(200).json(result);
  } catch (error) {
    logger.error({ err: error }, 'Pairing request failed');
    response.status(400).json({ error: error.message || 'Could not generate pairing code.' });
  }
});

app.get('/', (_request, response) => {
  response.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const server = app.listen(config.port, '0.0.0.0', () => {
  logger.info({ port: config.port }, 'MROFFLINECONNECT multi-user pairing server listening');
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down');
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
  await restoreAllSessions();
} catch (error) {
  logger.error({ err: error }, 'Startup error, web server stays alive');
}

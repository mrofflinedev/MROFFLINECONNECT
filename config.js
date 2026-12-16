import 'dotenv/config';

const required = ['MONGODB_URI', 'OWNER_NUMBER'];
const missing = required.filter((name) => !process.env[name]?.trim());

if (missing.length) {
  throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
}

const ownerNumber = process.env.OWNER_NUMBER.replace(/\D/g, '');

if (ownerNumber.length < 7 || ownerNumber.length > 15) {
  throw new Error('OWNER_NUMBER must contain 7 to 15 international-format digits.');
}

export const config = Object.freeze({
  appName: 'MROFFLINECONNECT',
  ownerName: process.env.OWNER_NAME?.trim() || 'mrofflinedev',
  ownerNumber,
  ownerJid: `${ownerNumber}@s.whatsapp.net`,
  prefix: process.env.PREFIX || '.',
  port: Number.parseInt(process.env.PORT || '3000', 10),
  mongoUri: process.env.MONGODB_URI,
  phoneNumber: process.env.PHONE_NUMBER?.replace(/\D/g, '') || '',
  pairingMethod: (process.env.PAIRING_METHOD || 'code').toLowerCase(),
  logLevel: process.env.LOG_LEVEL || 'info',
  aiApiKey: process.env.AI_API_KEY || '',
  aiBaseUrl: process.env.AI_BASE_URL || 'https://api.groq.com/openai/v1/chat/completions',
  aiModel: process.env.AI_MODEL || 'llama-3.3-70b-versatile',
  welcomeImageUrl: process.env.WELCOME_IMAGE_URL || '',
  dashboardPassword: process.env.DASHBOARD_PASSWORD || ''
});

if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
  throw new Error('PORT must be a valid TCP port.');
}

if (!['code', 'qr'].includes(config.pairingMethod)) {
  throw new Error('PAIRING_METHOD must be either "code" or "qr".');
}

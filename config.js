import 'dotenv/config';

const required = ['MONGODB_URI', 'OWNER_NUMBER'];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Missing required environment variable: ${name}`);
}

const ownerNumber = process.env.OWNER_NUMBER.replace(/\D/g, '');
if (!/^\d{7,15}$/.test(ownerNumber)) throw new Error('OWNER_NUMBER must contain 7–15 digits, including its country code.');
const port = Number.parseInt(process.env.PORT || '3000', 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');

export const config = Object.freeze({
  mongodbUri: process.env.MONGODB_URI,
  ownerNumber,
  ownerJid: `${ownerNumber}@s.whatsapp.net`,
  phoneNumber: process.env.PHONE_NUMBER?.replace(/\D/g, ''),
  prefix: process.env.PREFIX || '.',
  port,
  autoPair: process.env.AUTO_PAIR !== 'false',
  aiApiKey: process.env.AI_API_KEY,
  aiApiUrl: process.env.AI_API_URL,
  aiModel: process.env.AI_MODEL || 'llama-3.3-70b-versatile',
  weatherApiKey: process.env.WEATHER_API_KEY
});

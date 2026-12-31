import dotenv from 'dotenv';
dotenv.config();

function clean(v) {
  return String(v || '').trim().replace(/^["']|["']$/g, '');
}

export const config = {
  // ✅ BOT IDENTITY - FIXED
  botName: clean(process.env.BOT_NAME || 'MROFFLINE_MD'),
  appName: clean(process.env.APP_NAME || process.env.BOT_NAME || 'MROFFLINE_MD'),
  ownerName: clean(process.env.OWNER_NAME || 'MR OFFLINE DEV'),
  ownerNumber: clean(process.env.OWNER_NUMBER || '254796943289'),
  prefix: process.env.PREFIX || '.',
  mongoUri: clean(process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/mroffline'),
  port: Number(process.env.PORT || 3000),
  logLevel: process.env.LOG_LEVEL || 'info',
  sessionId: clean(process.env.SESSION_ID || 'main'),

  // ✅ AI - reads ANY of these names, so it can't miss
  aiApiKey: clean(
    process.env.AI_API_KEY ||
    process.env.GROQ_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.GEMINI_APIKEY ||
    ''
  ),
  aiProvider: clean(process.env.AI_PROVIDER || 'groq').toLowerCase(),
  aiModel: clean(process.env.AI_MODEL || 'llama-3.3-70b-versatile'),
};

// Debug log on startup - check Render Logs for this line
console.log(`🔑 AI Key loaded: ${config.aiApiKey ? 'YES (' + config.aiApiKey.slice(0, 7) + '...)' : 'NO - MISSING!'}`);
console.log(`🤖 Bot loaded: ${config.botName} | Powered by ${config.ownerName}`);
console.log(`📱 App Name: ${config.appName}`);

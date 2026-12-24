import mongoose from 'mongoose';
import { config } from './config.js';

// ===== SETTINGS MODEL =====
const settingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: mongoose.Schema.Types.Mixed, default: null }
}, { timestamps: true });

const Setting = mongoose.models.Setting || mongoose.model('Setting', settingSchema);

// ===== SESSION MODEL (WhatsApp auth) =====
const sessionSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true },
  creds: { type: mongoose.Schema.Types.Mixed, default: {} },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true });

const Session = mongoose.models.Session || mongoose.model('Session', sessionSchema);

// ===== DEFAULTS =====
export const DEFAULT_SETTINGS = {
  mode: 'private',

  // Status
  autostatus: true,
  autolike: false,
  autolikeEmoji: '❤️',

  // Presence
  alwaysonline: false,
  autotyping: false,
  autorecording: false,

  // Auto reply / AI
  autoreply: false,
  autoreplies: [],
  aichat: false,
  away: false,

  // Protection - NEW
  antiviewonce: true,
  antidelete: true,

  // Group
  antilink: 'off',
  welcome: false,
  welcomeText: 'Welcome @user to @group 🎉',
  badwords: [],
};

let cachedSettings = null;

export async function connectDatabase() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  await mongoose.connect(config.mongoUri, {
    serverSelectionTimeoutMS: 10000,
  });
  console.log('✅ MongoDB connected');
  return mongoose.connection;
}

export async function getAllSettings() {
  if (cachedSettings) return cachedSettings;

  await connectDatabase();
  const docs = await Setting.find({}).lean();
  const settings = { ...DEFAULT_SETTINGS };

  for (const doc of docs) {
    settings[doc.key] = doc.value;
  }

  cachedSettings = settings;
  return settings;
}

export async function getSetting(key) {
  const settings = await getAllSettings();
  if (key in settings) return settings[key];
  return DEFAULT_SETTINGS[key] ?? null;
}

export async function setSetting(key, value) {
  await connectDatabase();
  await Setting.findOneAndUpdate(
    { key },
    { key, value },
    { upsert: true, new: true }
  );
  // Update cache instantly so .autostatus on works without restart
  if (!cachedSettings) cachedSettings = { ...DEFAULT_SETTINGS };
  cachedSettings[key] = value;
  return value;
}

export async function setMultipleSettings(obj) {
  for (const [k, v] of Object.entries(obj)) {
    await setSetting(k, v);
  }
}

// Called on startup - ensures new features are ON by default
// without wiping user's existing choices
export async function enableDefaultStatusAutomation() {
  await connectDatabase();
  const settings = await getAllSettings();

  const toEnsure = {
    autostatus: true,
    antiviewonce: true,
    antidelete: true,
  };

  for (const [key, defaultValue] of Object.entries(toEnsure)) {
    const existing = await Setting.findOne({ key }).lean();
    if (!existing) {
      await Setting.create({ key, value: defaultValue });
      if (cachedSettings) cachedSettings[key] = defaultValue;
      console.log(`⚙️ Default enabled: ${key} = ${defaultValue}`);
    }
  }
  return settings;
}

// ===== SESSION PERSISTENCE (for Render - survives restart) =====
export async function saveSession(sessionId, creds) {
  try {
    await connectDatabase();
    // FIX: Mongoose can't store Buffer directly in Mixed sometimes
    // Convert Buffers to base64-safe JSON
    const safeCreds = JSON.parse(JSON.stringify(creds, (k, v) => {
      if (v && v.type === 'Buffer' && Array.isArray(v.data)) {
        return { __buffer: true, data: Buffer.from(v.data).toString('base64') };
      }
      return v;
    }));
    await Session.findOneAndUpdate(
      { sessionId },
      { sessionId, creds: safeCreds, updatedAt: new Date() },
      { upsert: true, new: true }
    );
  } catch (e) {
    console.log('saveSession error:', e.message);
  }
}

export async function loadSession(sessionId) {
  try {
    await connectDatabase();
    const doc = await Session.findOne({ sessionId }).lean();
    if (!doc?.creds) return null;
    // Restore Buffers
    const restored = JSON.parse(JSON.stringify(doc.creds), (k, v) => {
      if (v && v.__buffer) return Buffer.from(v.data, 'base64');
      return v;
    });
    return restored;
  } catch (e) {
    console.log('loadSession error:', e.message);
    return null;
  }
}

export async function deleteSession(sessionId) {
  try {
    await connectDatabase();
    await Session.deleteOne({ sessionId });
    cachedSettings = null;
  } catch {}
}

export function clearSettingsCache() {
  cachedSettings = null;
}
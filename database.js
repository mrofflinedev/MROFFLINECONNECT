import mongoose from 'mongoose';
import { config } from './config.js';

// ===== MODELS =====
const settingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: mongoose.Schema.Types.Mixed, default: null }
}, { timestamps: true });
const Setting = mongoose.models.Setting || mongoose.model('Setting', settingSchema);

const sessionSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true },
  creds: { type: mongoose.Schema.Types.Mixed, default: {} },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true });
const Session = mongoose.models.Session || mongoose.model('Session', sessionSchema);

const groupSchema = new mongoose.Schema({
  chatId: { type: String, required: true, unique: true },
  antiLink: { type: String, default: 'off' },
  badWords: { type: [String], default: [] },
  welcome: { type: Boolean, default: false },
  welcomeText: { type: String, default: 'Welcome @user to @group 🎉' },
  warnings: { type: Map, of: Number, default: {} }
}, { timestamps: true });
const GroupConfig = mongoose.models.GroupConfig || mongoose.model('GroupConfig', groupSchema);

// ===== DEFAULTS =====
export const DEFAULT_SETTINGS = {
  mode: 'private',
  autostatus: true,
  autolike: false,
  autolikeEmoji: '💚',
  alwaysonline: false,
  autotyping: false,
  autorecording: false,
  autoreply: false,
  autoreplies: [],
  keywordReplies: [],
  aichat: false,
  away: false,
  awayMessage: '',
  antiviewonce: true,
  antidelete: true,
  antilink: 'off',
  welcome: false,
  welcomeText: 'Welcome @user to @group 🎉',
  badwords: [],
};

let cachedSettings = null;

export async function connectDatabase() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });
  console.log('✅ MongoDB connected');
  return mongoose.connection;
}

export async function getAllSettings() {
  if (cachedSettings) return cachedSettings;
  await connectDatabase();
  const docs = await Setting.find({}).lean();
  const settings = { ...DEFAULT_SETTINGS };
  for (const doc of docs) settings[doc.key] = doc.value;
  cachedSettings = settings;
  return settings;
}

export async function getSetting(key) {
  const s = await getAllSettings();
  return key in s ? s[key] : (DEFAULT_SETTINGS[key] ?? null);
}

export async function setSetting(key, value) {
  await connectDatabase();
  await Setting.findOneAndUpdate({ key }, { key, value }, { upsert: true, new: true });
  if (!cachedSettings) cachedSettings = { ...DEFAULT_SETTINGS };
  cachedSettings[key] = value;
  return value;
}

export async function setMultipleSettings(obj) {
  for (const [k, v] of Object.entries(obj)) await setSetting(k, v);
}

export async function enableDefaultStatusAutomation() {
  await connectDatabase();
  const toEnsure = { autostatus: true, antiviewonce: true, antidelete: true };
  for (const [key, val] of Object.entries(toEnsure)) {
    const existing = await Setting.findOne({ key }).lean();
    if (!existing) {
      await Setting.create({ key, value: val });
      if (cachedSettings) cachedSettings[key] = val;
    }
  }
  return await getAllSettings();
}

export function clearSettingsCache() { cachedSettings = null; }

// ===== SESSIONS =====
export async function saveSession(sessionId, creds) {
  try {
    await connectDatabase();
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
  } catch (e) { console.log('saveSession error:', e.message); }
}

export async function loadSession(sessionId) {
  try {
    await connectDatabase();
    const doc = await Session.findOne({ sessionId }).lean();
    if (!doc?.creds) return null;
    return JSON.parse(JSON.stringify(doc.creds), (k, v) => {
      if (v && v.__buffer) return Buffer.from(v.data, 'base64');
      return v;
    });
  } catch (e) { console.log('loadSession error:', e.message); return null; }
}

export async function deleteSession(sessionId) {
  try { await connectDatabase(); await Session.deleteOne({ sessionId }); } catch {}
}

// ===== GROUP CONFIG =====
export async function getGroupConfig(chatId) {
  await connectDatabase();
  let doc = await GroupConfig.findOne({ chatId }).lean();
  if (!doc) {
    doc = await GroupConfig.create({ chatId });
    doc = doc.toObject();
  }
  return {
    chatId: doc.chatId,
    antiLink: doc.antiLink || 'off',
    antilink: doc.antiLink || 'off',
    badWords: doc.badWords || [],
    badwords: doc.badWords || [],
    welcome: doc.welcome || false,
    welcomeText: doc.welcomeText || DEFAULT_SETTINGS.welcomeText,
    warnings: doc.warnings || {},
  };
}

export async function setGroupConfig(chatId, updates) {
  await connectDatabase();
  const doc = await GroupConfig.findOneAndUpdate({ chatId }, { $set: updates }, { upsert: true, new: true }).lean();
  return doc;
}

// Alias - group.js imports updateGroupConfig, not setGroupConfig
export const updateGroupConfig = setGroupConfig;

export async function incrementWarning(chatId, userJid) {
  await connectDatabase();
  const key = `warnings.${userJid}`;
  const doc = await GroupConfig.findOneAndUpdate(
    { chatId },
    { $inc: { [key]: 1 } },
    { upsert: true, new: true }
  ).lean();
  const count = doc?.warnings?.[userJid] || doc?.warnings?.get?.(userJid) || 1;
  return { count: Number(count) || 1 };
}

export async function clearWarnings(chatId, userJid) {
  await connectDatabase();
  if (userJid) {
    await GroupConfig.updateOne({ chatId }, { $unset: { [`warnings.${userJid}`]: '' } });
  } else {
    await GroupConfig.updateOne({ chatId }, { $set: { warnings: {} } });
  }
}
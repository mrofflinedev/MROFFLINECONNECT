import mongoose from 'mongoose';
import { initAuthCreds, BufferJSON, proto, makeCacheableSignalKeyStore } from '@whiskeysockets/baileys';

const { Schema } = mongoose;
const Mixed = Schema.Types.Mixed;

const authSchema = new Schema({ _id: String, data: Mixed }, { versionKey: false });
const settingsSchema = new Schema({
  _id: String,
  values: { type: Mixed, default: {} }
}, { versionKey: false });
const groupSchema = new Schema({
  _id: String,
  antilink: { type: String, default: 'off' },
  welcome: { type: Boolean, default: false },
  welcomeMessage: { type: String, default: 'Welcome @user to @group!' }
}, { versionKey: false });
const warningSchema = new Schema({
  _id: String,
  count: { type: Number, default: 0 }
}, { versionKey: false });
const cachedMessageSchema = new Schema({
  _id: String,
  chat: { type: String, required: true },
  data: { type: Mixed, required: true },
  createdAt: { type: Date, default: Date.now, expires: 604800 }
}, { versionKey: false });

const AuthDocument = mongoose.models.AuthDocument || mongoose.model('AuthDocument', authSchema);
const SettingDocument = mongoose.models.BotSetting || mongoose.model('BotSetting', settingsSchema);
const GroupDocument = mongoose.models.GroupConfig || mongoose.model('GroupConfig', groupSchema);
const WarningDocument = mongoose.models.AntiLinkWarning || mongoose.model('AntiLinkWarning', warningSchema);
const CachedMessage = mongoose.models.CachedMessage || mongoose.model('CachedMessage', cachedMessageSchema);

const defaultSettings = {
  mode: 'public',
  antiviewonce: false,
  antidelete: false,
  autostatus: false,
  autolike: false,
  likeEmoji: '💚',
  alwaysonline: false,
  autotyping: false,
  autorecording: false,
  autoreply: false,
  aichat: false,
  away: false,
  awayMessage: 'I am away right now. I will get back to you soon.',
  prefix: process.env.PREFIX || '.',
  replies: {
    hi: 'Hello! How can I help?',
    help: 'Send .menu to see what I can do.',
    price: 'Please contact the owner for pricing information.'
  }
};

const encode = value => JSON.parse(JSON.stringify(value, BufferJSON.replacer));
const decode = value => JSON.parse(JSON.stringify(value), BufferJSON.reviver);

export async function connectDatabase(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  console.info('Connected to MongoDB.');
}

export async function useMongoAuthState() {
  const credsDoc = await AuthDocument.findById('creds').lean();
  const creds = credsDoc?.data ? decode(credsDoc.data) : initAuthCreds();

  const keys = {
    async get(type, ids) {
      if (!ids.length) return {};
      const docs = await AuthDocument.find({
        _id: { $in: ids.map(id => `key:${type}:${id}`) }
      }).lean();
      const stored = new Map(docs.map(doc => [doc._id, decode(doc.data)]));
      const result = {};
      for (const id of ids) {
        let value = stored.get(`key:${type}:${id}`) ?? null;
        if (value && type === 'app-state-sync-key') {
          value = proto.Message.AppStateSyncKeyData.fromObject(value);
        }
        result[id] = value;
      }
      return result;
    },
    async set(data) {
      const operations = [];
      for (const [type, entries] of Object.entries(data)) {
        for (const [id, value] of Object.entries(entries)) {
          const _id = `key:${type}:${id}`;
          if (value == null) operations.push({ deleteOne: { filter: { _id } } });
          else operations.push({
            updateOne: {
              filter: { _id },
              update: { $set: { data: encode(value) } },
              upsert: true
            }
          });
        }
      }
      if (operations.length) await AuthDocument.bulkWrite(operations);
    }
  };

  return {
    state: { creds, keys: makeCacheableSignalKeyStore(keys, undefined) },
    async saveCreds() {
      await AuthDocument.updateOne(
        { _id: 'creds' },
        { $set: { data: encode(creds) } },
        { upsert: true }
      );
    }
  };
}

export async function getSettings(ownerJid) {
  const record = await SettingDocument.findById(ownerJid).lean();
  return { ...defaultSettings, ...(record?.values || {}) };
}

export async function isAntiDeleteEnabled(ownerJid) {
  const record = await SettingDocument.findById(ownerJid).select('values.antidelete').lean();
  return Boolean(record?.values?.antidelete);
}

export function updateSettings(ownerJid, values) {
  const update = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [`values.${key}`, value])
  );
  return SettingDocument.findByIdAndUpdate(
    ownerJid,
    { $set: update },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

export async function getGroupConfig(jid) {
  const record = await GroupDocument.findById(jid).lean();
  return {
    antilink: 'off',
    welcome: false,
    welcomeMessage: 'Welcome @user to @group!',
    ...(record || {})
  };
}

export async function updateGroupConfig(jid, values) {
  return GroupDocument.findByIdAndUpdate(jid, { $set: values }, { upsert: true, new: true });
}

export async function addWarning(jid, participant) {
  const warning = await WarningDocument.findByIdAndUpdate(
    `${jid}:${participant}`,
    { $inc: { count: 1 } },
    { upsert: true, new: true }
  ).lean();
  return warning.count;
}

export async function cacheMessage(message) {
  const id = message?.key?.id;
  const chat = message?.key?.remoteJid;
  if (!id || !chat) return;
  const cacheId = `${chat}:${id}`;
  await CachedMessage.updateOne(
    { _id: cacheId },
    { $set: { chat, data: encode(message), createdAt: new Date() } },
    { upsert: true }
  );
}

export async function getCachedMessage(id, chat) {
  const record = await CachedMessage.findOne({ _id: `${chat}:${id}`, chat }).lean();
  return record?.data ? decode(record.data) : undefined;
}

import mongoose from 'mongoose';
import { initAuthCreds, proto } from '@whiskeysockets/baileys';
import { config } from './config.js';

const authSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  value: { type: String, required: true }
}, { versionKey: false });

const settingSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  value: { type: mongoose.Schema.Types.Mixed, required: true }
}, { versionKey: false });

const groupSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  antiLink: { type: String, enum: ['off', 'warn', 'kick'], default: 'off' },
  badWords: { type: [String], default: [] },
  welcomeEnabled: { type: Boolean, default: false },
  welcomeText: {
    type: String,
    default: 'Welcome @user to *{group}*! — MROFFLINECONNECT by mrofflinedev'
  }
}, { versionKey: false });

const warningSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  groupJid: { type: String, required: true },
  userJid: { type: String, required: true },
  count: { type: Number, default: 0 },
  updatedAt: { type: Date, default: Date.now }
}, { versionKey: false });

const AuthDocument = mongoose.model('AuthDocument', authSchema);
const Setting = mongoose.model('Setting', settingSchema);
const GroupConfig = mongoose.model('GroupConfig', groupSchema);
const Warning = mongoose.model('Warning', warningSchema);

export async function connectDatabase() {
  await mongoose.connect(config.mongoUri, {
    serverSelectionTimeoutMS: 15000,
    maxPoolSize: 10
  });
  await Promise.all([
    AuthDocument.init(),
    Setting.init(),
    GroupConfig.init(),
    Warning.init()
  ]);
}

const defaults = {
  mode: 'private',
  autostatus: true,
  autolike: true,
  autolikeEmoji: '💚',
  alwaysonline: false,
  autotyping: false,
  autorecording: false,
  autoreply: false,
  aichat: false,
  away: false,
  awayMessage: 'I am currently away. I will get back to you soon.',
  keywordReplies: [
    { trigger: 'hi', reply: 'Hello! Welcome to MROFFLINECONNECT. How can I help?' },
    { trigger: 'price', reply: 'Please share the item or service you are asking about.' },
    { trigger: 'help', reply: 'Send .menu to see what I can do.' }
  ]
};

const statusAutomationMigrationId = '__system_status_automation_defaults_v1';

export async function enableDefaultStatusAutomation() {
  const migration = await Setting.findById(statusAutomationMigrationId).lean();
  if (migration) return;

  await Setting.bulkWrite([
    ...['autostatus', 'autolike'].map((key) => ({
      updateOne: {
        filter: { _id: key },
        update: { $set: { value: true } },
        upsert: true
      }
    })),
    {
      updateOne: {
        filter: { _id: statusAutomationMigrationId },
        update: { $set: { value: true } },
        upsert: true
      }
    }
  ], { ordered: true });
}

export async function getSetting(key) {
  const doc = await Setting.findById(key).lean();
  return doc ? doc.value : defaults[key];
}

export async function setSetting(key, value) {
  await Setting.updateOne({ _id: key }, { $set: { value } }, { upsert: true });
  return value;
}

export async function setSettings(settings) {
  const operations = Object.entries(settings).map(([key, value]) => ({
    updateOne: {
      filter: { _id: key },
      update: { $set: { value } },
      upsert: true
    }
  }));
  if (operations.length) await Setting.bulkWrite(operations, { ordered: true });
}

export async function getAllSettings() {
  const stored = await Setting.find().lean();
  const userSettings = stored.filter(({ _id }) => !_id.startsWith('__system_'));
  return { ...defaults, ...Object.fromEntries(userSettings.map(({ _id, value }) => [_id, value])) };
}

export async function getGroupConfig(groupJid) {
  const doc = await GroupConfig.findById(groupJid).lean();
  return doc || {
    _id: groupJid,
    antiLink: 'off',
    badWords: [],
    welcomeEnabled: false,
    welcomeText: 'Welcome @user to *{group}*! — MROFFLINECONNECT by mrofflinedev'
  };
}

export async function updateGroupConfig(groupJid, update) {
  return GroupConfig.findByIdAndUpdate(
    groupJid,
    { $set: update },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
}

export async function incrementWarning(groupJid, userJid) {
  return Warning.findByIdAndUpdate(
    `${groupJid}:${userJid}`,
    {
      $set: { groupJid, userJid, updatedAt: new Date() },
      $inc: { count: 1 }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
}

export async function clearWarnings(groupJid, userJid) {
  await Warning.deleteOne({ _id: `${groupJid}:${userJid}` });
}

function encode(value) {
  return JSON.stringify(value, BufferJSON.replacer);
}

function decode(value) {
  return JSON.parse(value, BufferJSON.reviver);
}

const BufferJSON = {
  replacer: (_key, value) => {
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
      return { type: 'Buffer', data: Buffer.from(value).toString('base64') };
    }
    if (value?.type === 'Buffer' && Array.isArray(value.data)) {
      return { type: 'Buffer', data: Buffer.from(value.data).toString('base64') };
    }
    return value;
  },
  reviver: (_key, value) => {
    if (value?.type === 'Buffer' && typeof value.data === 'string') {
      return Buffer.from(value.data, 'base64');
    }
    return value;
  }
};

export async function useMongoAuthState() {
  let creds = await AuthDocument.findById('creds').lean();
  const stateCreds = creds ? decode(creds.value) : initAuthCreds();
  let credentialWrite = Promise.resolve();

  const keys = {
    async get(type, ids) {
      if (!ids.length) return {};
      const docs = await AuthDocument.find({
        _id: { $in: ids.map((id) => `key:${type}:${id}`) }
      }).lean();
      const values = new Map(docs.map((doc) => [doc._id, decode(doc.value)]));
      return Object.fromEntries(ids.map((id) => {
        let value = values.get(`key:${type}:${id}`);
        if (type === 'app-state-sync-key' && value) {
          value = proto.Message.AppStateSyncKeyData.fromObject(value);
        }
        return [id, value];
      }));
    },
    async set(data) {
      const operations = [];
      for (const [type, entries] of Object.entries(data)) {
        for (const [id, value] of Object.entries(entries)) {
          const _id = `key:${type}:${id}`;
          if (value === null) {
            operations.push({ deleteOne: { filter: { _id } } });
          } else {
            operations.push({
              updateOne: {
                filter: { _id },
                update: { $set: { value: encode(value) } },
                upsert: true
              }
            });
          }
        }
      }
      if (operations.length) await AuthDocument.bulkWrite(operations, { ordered: false });
    }
  };

  return {
    state: { creds: stateCreds, keys },
    async saveCreds() {
      const write = credentialWrite.then(() => AuthDocument.updateOne(
        { _id: 'creds' },
        { $set: { value: encode(stateCreds) } },
        { upsert: true }
      ));
      credentialWrite = write.catch(() => {});
      await write;
    }
  };
}
import mongoose from 'mongoose';
import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';

// Schema to store separate Baileys sessions per phone number
const multiSessionSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, index: true },
  keyId: { type: String, required: true },
  data: { type: String, required: true }
});
multiSessionSchema.index({ sessionId: 1, keyId: 1 }, { unique: true });

const MultiSession = mongoose.models.MultiSession || mongoose.model('MultiSession', multiSessionSchema);

export async function useMultiUserMongoAuthState(sessionId) {
  const writeData = async (data, keyId) => {
    const serialized = JSON.stringify(data, BufferJSON.replacer);
    await MultiSession.findOneAndUpdate(
      { sessionId, keyId },
      { sessionId, keyId, data: serialized },
      { upsert: true, new: true }
    );
  };

  const readData = async (keyId) => {
    const doc = await MultiSession.findOne({ sessionId, keyId }).lean();
    if (!doc) return null;
    return JSON.parse(doc.data, BufferJSON.reviver);
  };

  const removeData = async (keyId) => {
    await MultiSession.deleteOne({ sessionId, keyId });
  };

  const creds = (await readData('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`${type}-${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              data[id] = value;
            })
          );
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              const keyId = `${category}-${id}`;
              tasks.push(value ? writeData(value, keyId) : removeData(keyId));
            }
          }
          await Promise.all(tasks);
        }
      }
    },
    saveCreds: () => writeData(creds, 'creds'),
    clearSession: () => MultiSession.deleteMany({ sessionId })
  };
}

export async function getActiveSessionIds() {
  const docs = await MultiSession.find({ keyId: 'creds' }).select('sessionId').lean();
  return docs.map((d) => d.sessionId);
}

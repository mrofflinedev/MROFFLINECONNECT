import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import express from 'express';
import { test } from 'node:test';

process.env.MONGODB_URI = 'mongodb://127.0.0.1/test';
process.env.OWNER_NUMBER = '15551234567';
process.env.DASHBOARD_PASSWORD = 'a-unique-test-password-long';
process.env.LOG_LEVEL = 'silent';

const { enableDefaultStatusAutomation, getAllSettings } = await import('../database.js');
const mongoose = (await import('mongoose')).default;
const { attachDashboard } = await import('../dashboard.js');
const { generalCommands } = await import('../commands/general.js');
const { attachHandlers } = await import('../handler.js');

const storedSettings = { mode: 'public' };
const storedGroups = {};
const dashboardLogs = [];
const profileChanges = [];
const groupId = '120363000000000000-123456@g.us';

async function waitForItem(items, predicate, description) {
  const deadline = Date.now() + 1500;
  while (Date.now() < deadline) {
    if (items.some(predicate)) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`Expected ${description}`);
}

mongoose.models.Setting.find = () => ({
  lean: async () => Object.entries(storedSettings).map(([key, value]) => ({ _id: key, value }))
});
mongoose.models.Setting.findById = (id) => ({
  lean: async () => Object.hasOwn(storedSettings, id) ? { _id: id, value: storedSettings[id] } : null
});
mongoose.models.Setting.bulkWrite = async (operations) => {
  for (const { updateOne } of operations) {
    storedSettings[updateOne.filter._id] = updateOne.update.$set.value;
  }
};
mongoose.models.GroupConfig.findById = (id) => ({
  lean: async () => storedGroups[id] ? { _id: id, ...storedGroups[id] } : null
});
mongoose.models.GroupConfig.findByIdAndUpdate = (id, update) => ({
  lean: async () => {
    storedGroups[id] = {
      antiLink: 'off',
      badWords: [],
      welcomeEnabled: false,
      welcomeText: 'Welcome @user to {group}!',
      ...storedGroups[id],
      ...update.$set
    };
    return { _id: id, ...storedGroups[id] };
  }
});

test('phone dashboard, role menus, and command reactions work end to end', async (context) => {
  storedSettings.autostatus = false;
  storedSettings.autolike = false;
  await enableDefaultStatusAutomation();
  const initialSettings = await getAllSettings();
  assert.equal(initialSettings.autostatus, true);
  assert.equal(initialSettings.autolike, true);
  assert.equal(Object.keys(initialSettings).some((key) => key.startsWith('__system_')), false);
  storedSettings.autostatus = false;
  await enableDefaultStatusAutomation();
  assert.equal((await getAllSettings()).autostatus, false);
  storedSettings.autostatus = true;

  const socket = {
    user: { id: '15551234567@s.whatsapp.net', name: 'Test bot' },
    groupFetchAllParticipating: async () => ({
      [groupId]: { id: groupId, subject: 'Test group' }
    }),
    updateProfileName: async (name) => profileChanges.push(['name', name]),
    updateProfileStatus: async (about) => profileChanges.push(['about', about]),
    updateProfilePicture: async (_id, image) => profileChanges.push(['logo', image.length])
  };
  const app = express();
  attachDashboard(app, {
    getSocket: () => socket,
    logger: { error: (...args) => dashboardLogs.push(args) }
  });
  const server = app.listen(0, '127.0.0.1');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /CONTROL ROOM/);
  assert.equal((await fetch(`${baseUrl}/dashboard-assets/engineer-workspace.svg`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/brand.svg`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/dashboard`)).status, 401);

  const login = await fetch(`${baseUrl}/api/session`, {
    method: 'POST',
    headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: process.env.DASHBOARD_PASSWORD })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  const call = (path, method = 'GET', body, origin = baseUrl) => fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Cookie: cookie,
      ...(origin ? { Origin: origin } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  assert.equal((await call('/api/settings', 'PATCH', { mode: 'private' }, 'https://other.example')).status, 403);
  assert.equal((await call('/api/settings', 'PATCH', { autotyping: true })).status, 200);
  assert.equal(storedSettings.autotyping, true);
  assert.equal(storedSettings.autorecording, false);
  assert.equal((await call('/api/settings', 'PATCH', {
    autotyping: true,
    autorecording: true
  })).status, 400);
  assert.equal((await call('/api/settings', 'PATCH', { unknown: true })).status, 400);

  const groups = await call('/api/groups');
  assert.equal((await groups.json()).groups[0].id, groupId);
  assert.equal((await call(`/api/groups/${encodeURIComponent(groupId)}`)).status, 200);
  assert.equal((await call(`/api/groups/${encodeURIComponent('999-123@g.us')}`)).status, 404);
  const groupUpdate = await call(`/api/groups/${encodeURIComponent(groupId)}`, 'PATCH', {
    antiLink: 'warn',
    welcomeEnabled: true,
    welcomeText: 'Welcome @user to {group}!',
    badWords: ['spam']
  });
  assert.equal(groupUpdate.status, 200);
  assert.equal(storedGroups[groupId].antiLink, 'warn');

  assert.equal((await call('/api/profile', 'PATCH', { name: 'New bot', about: 'Online' })).status, 200);
  assert.equal((await call('/api/profile/logo', 'POST')).status, 200);
  assert.equal(profileChanges.length, 3);
  assert.equal((await call('/api/session', 'DELETE')).status, 204);
  assert.equal((await call('/api/dashboard')).status, 401);

  const menuMessages = [];
  const menu = generalCommands.find((command) => command.name === 'menu');
  const menuContext = {
    chat: 'test-chat',
    msg: {},
    sender: '15557654321@s.whatsapp.net',
    isOwner: false,
    isGroup: false,
    sock: { sendMessage: async (_chat, message) => { menuMessages.push(message); } }
  };
  await menu.execute(menuContext, []);
  const memberList = menuMessages.find((message) => message.list);
  assert.ok(memberList);
  assert.deepEqual(memberList.list.sections[0].rows.map((row) => row.id), [
    'mroffline-menu:media',
    'mroffline-menu:ai'
  ]);
  assert.match(menuMessages[0].caption, /Role: \*Member\*/);
  await menu.execute({ ...menuContext, isOwner: true }, []);
  const ownerList = menuMessages.filter((message) => message.list).at(-1);
  assert.equal(ownerList.list.sections[0].rows.length, 5);
  await menu.execute({
    ...menuContext,
    isGroup: true,
    sock: {
      ...menuContext.sock,
      groupMetadata: async () => ({
        participants: [{ id: menuContext.sender, admin: 'admin' }]
      })
    }
  }, []);
  const groupAdminList = menuMessages.filter((message) => message.list).at(-1);
  assert.ok(groupAdminList.list.sections[0].rows.some((row) => row.id === 'mroffline-menu:group'));

  const events = new EventEmitter();
  const reactions = [];
  const handlerSocket = {
    ev: { on: events.on.bind(events) },
    user: { id: '15551234567@s.whatsapp.net' },
    sendMessage: async (_chat, message) => reactions.push(message),
    readMessages: async (keys) => reactions.push({ read: keys })
  };
  attachHandlers(handlerSocket);
  events.emit('messages.upsert', {
    type: 'notify',
    messages: [{
      key: { remoteJid: '15557654321@s.whatsapp.net', fromMe: false },
      message: { conversation: '.alive' }
    }]
  });
  await waitForItem(reactions, (message) => message.react?.text === '✅', 'success reaction');
  events.emit('messages.upsert', {
    type: 'notify',
    messages: [{
      key: { remoteJid: '15557654321@s.whatsapp.net', fromMe: false },
      message: { conversation: '.setname Someone else' }
    }]
  });
  await waitForItem(reactions, (message) => message.react?.text === '❌', 'denied-command reaction');
  const previousImages = reactions.filter((message) => message.image).length;
  events.emit('messages.upsert', {
    type: 'notify',
    messages: [{
      key: { remoteJid: '15557654321@s.whatsapp.net', fromMe: false },
      message: {
        listResponseMessage: {
          title: 'AI',
          singleSelectReply: { selectedRowId: 'mroffline-menu:ai' }
        }
      }
    }]
  });
  await waitForItem(
    reactions,
    (message) => message.image && message.caption.includes('🧠 *AI*'),
    'submenu opened from the selected dropdown row'
  );
  assert.equal(reactions.filter((message) => message.image).length, previousImages + 1);
  const statusKey = {
    remoteJid: 'status@broadcast',
    id: 'status-message',
    participant: '15557654321@s.whatsapp.net'
  };
  events.emit('messages.upsert', {
    type: 'notify',
    messages: [{ key: statusKey, message: { conversation: 'status update' } }]
  });
  await waitForItem(
    reactions,
    (message) => message.react?.key.id === statusKey.id,
    'automatic status reaction'
  );
  assert.ok(reactions.some((message) => message.read?.[0]?.id === statusKey.id));
  assert.ok(reactions.some((message) => message.react?.text === '💚'));
  assert.deepEqual(dashboardLogs.length, 1);
});

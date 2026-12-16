import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config } from './config.js';
import {
  getAllSettings,
  getGroupConfig,
  setSettings,
  updateGroupConfig
} from './database.js';
import { getBrandImage } from './utils/branding.js';

const sessionCookie = 'mroffline_dashboard';
const sessionLifetimeMs = 12 * 60 * 60 * 1000;
const sessionLifetimeSeconds = sessionLifetimeMs / 1000;
const sessions = new Map();
const loginAttempts = new Map();
const booleanSettings = [
  'autostatus',
  'autolike',
  'alwaysonline',
  'autotyping',
  'autorecording',
  'autoreply',
  'aichat',
  'away'
];
const allowedSettings = new Set([
  ...booleanSettings,
  'mode',
  'autolikeEmoji',
  'awayMessage',
  'keywordReplies'
]);
const publicDirectory = fileURLToPath(new URL('./public/', import.meta.url));
const logoPath = fileURLToPath(new URL('./assets/mrofflinedev-logo.svg', import.meta.url));

export function attachDashboard(app, { getSocket, logger }) {
  app.set('trust proxy', 1);
  app.use((_request, response, next) => {
    response.set('Content-Security-Policy', "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'; object-src 'none'");
    response.set('Referrer-Policy', 'no-referrer');
    response.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(express.json({ limit: '64kb' }));
  app.use('/dashboard-assets', express.static(publicDirectory, { maxAge: '5m' }));
  app.get('/brand.svg', (_request, response) => response.sendFile(logoPath));
  app.get('/', (_request, response) => response.sendFile(`${publicDirectory}/dashboard.html`));

  app.get('/api/session', (request, response) => {
    response.set('Cache-Control', 'no-store');
    if (!dashboardPasswordReady()) return response.status(503).json({ error: dashboardSetupMessage() });
    response.json({ authenticated: Boolean(getSession(request)) });
  });

  app.post('/api/session', requireSameOrigin, (request, response) => {
    response.set('Cache-Control', 'no-store');
    if (!dashboardPasswordReady()) return response.status(503).json({ error: dashboardSetupMessage() });
    if (isRateLimited(request.ip)) {
      response.set('Retry-After', '900');
      return response.status(429).json({ error: 'Too many login attempts. Try again in 15 minutes.' });
    }
    if (!safePasswordMatch(request.body?.password)) {
      recordFailedLogin(request.ip);
      return response.status(401).json({ error: 'That password did not match.' });
    }

    loginAttempts.delete(request.ip);
    pruneSessions();
    const token = randomBytes(32).toString('base64url');
    sessions.set(token, Date.now() + sessionLifetimeMs);
    response.set('Set-Cookie', sessionCookieValue(request, token, sessionLifetimeSeconds));
    response.json({ authenticated: true });
  });

  app.delete('/api/session', requireSameOrigin, requireDashboardAuth, (request, response) => {
    const token = readCookie(request, sessionCookie);
    if (token) sessions.delete(token);
    response.set('Set-Cookie', sessionCookieValue(request, '', 0));
    response.status(204).end();
  });

  app.get('/api/dashboard', requireDashboardAuth, async (_request, response) => {
    const socket = getSocket();
    response.json({
      appName: config.appName,
      ownerName: config.ownerName,
      profileName: socket?.user?.name || config.ownerName,
      connected: Boolean(socket?.user?.id),
      aiConfigured: Boolean(config.aiApiKey),
      settings: await getAllSettings()
    });
  });

  app.patch('/api/settings', requireSameOrigin, requireDashboardAuth, async (request, response) => {
    const validation = validateSettings(request.body);
    if (validation.error) return response.status(400).json({ error: validation.error });
    if (validation.values.aichat === true && !config.aiApiKey) {
      return response.status(400).json({ error: 'Set AI_API_KEY in the deployment environment before enabling AI chat.' });
    }

    if (validation.values.autotyping === true && validation.values.autorecording === true) {
      return response.status(400).json({ error: 'Typing and recording indicators cannot both be enabled.' });
    }
    if (validation.values.autotyping === true) validation.values.autorecording = false;
    if (validation.values.autorecording === true) validation.values.autotyping = false;

    await setSettings(validation.values);
    response.json({ settings: await getAllSettings() });
  });

  app.get('/api/groups', requireDashboardAuth, async (_request, response) => {
    const groups = await getJoinedGroups(getSocket());
    response.json({ groups });
  });

  app.get('/api/groups/:jid', requireDashboardAuth, async (request, response) => {
    const joinedGroup = await requireJoinedGroup(getSocket(), request.params.jid);
    const group = await getGroupConfig(joinedGroup.id);
    response.json({
      id: joinedGroup.id,
      subject: joinedGroup.subject,
      group: {
        antiLink: group.antiLink,
        badWords: group.badWords,
        welcomeEnabled: group.welcomeEnabled,
        welcomeText: group.welcomeText
      }
    });
  });

  app.patch('/api/groups/:jid', requireSameOrigin, requireDashboardAuth, async (request, response) => {
    const joinedGroup = await requireJoinedGroup(getSocket(), request.params.jid);
    const validation = validateGroupSettings(request.body);
    if (validation.error) return response.status(400).json({ error: validation.error });
    const group = await updateGroupConfig(joinedGroup.id, validation.values);
    response.json({
      id: joinedGroup.id,
      group: {
        antiLink: group.antiLink,
        badWords: group.badWords,
        welcomeEnabled: group.welcomeEnabled,
        welcomeText: group.welcomeText
      }
    });
  });

  app.patch('/api/profile', requireSameOrigin, requireDashboardAuth, async (request, response) => {
    const validation = validateProfile(request.body);
    if (validation.error) return response.status(400).json({ error: validation.error });
    const socket = getConnectedSocket(getSocket(), response);
    if (!socket) return;

    if (validation.values.name !== undefined) {
      await socket.updateProfileName(validation.values.name);
    }
    if (validation.values.about !== undefined) {
      await socket.updateProfileStatus(validation.values.about);
    }
    response.json({ updated: true });
  });

  app.post('/api/profile/logo', requireSameOrigin, requireDashboardAuth, async (_request, response) => {
    const socket = getConnectedSocket(getSocket(), response);
    if (!socket) return;
    await socket.updateProfilePicture(socket.user.id, await getBrandImage());
    response.json({ updated: true });
  });

  app.use((error, request, response, next) => {
    if (response.headersSent) return next(error);
    logger.error({ err: error, path: request.path }, 'Dashboard request failed');
    response.status(error.status || 500).json({
      error: error.status ? error.message : 'The request could not be completed.'
    });
  });
}

function dashboardPasswordReady() {
  return Buffer.byteLength(config.dashboardPassword) >= 16;
}

function dashboardSetupMessage() {
  return 'Set a unique DASHBOARD_PASSWORD of at least 16 characters in the deployment environment.';
}

function safePasswordMatch(candidate) {
  if (typeof candidate !== 'string') return false;
  const expected = Buffer.from(config.dashboardPassword);
  const received = Buffer.from(candidate);
  return expected.length >= 16
    && expected.length === received.length
    && timingSafeEqual(expected, received);
}

function sessionCookieValue(request, token, maxAge) {
  const secure = request.secure ? '; Secure' : '';
  return `${sessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

function readCookie(request, name) {
  const pair = request.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}

function getSession(request) {
  const token = readCookie(request, sessionCookie);
  if (!token) return false;
  const expiresAt = sessions.get(token);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function requireDashboardAuth(request, response, next) {
  response.set('Cache-Control', 'no-store');
  if (!dashboardPasswordReady()) {
    return response.status(503).json({ error: dashboardSetupMessage() });
  }
  if (!getSession(request)) return response.status(401).json({ error: 'Sign in to use the dashboard.' });
  next();
}

function requireSameOrigin(request, response, next) {
  const origin = request.get('origin');
  if (!origin) return response.status(403).json({ error: 'A same-origin request is required.' });
  try {
    const requestOrigin = new URL(`${request.protocol}://${request.get('host')}`).origin;
    if (new URL(origin).origin !== requestOrigin) {
      return response.status(403).json({ error: 'Cross-origin requests are not allowed.' });
    }
  } catch {
    return response.status(403).json({ error: 'Invalid request origin.' });
  }
  next();
}

function isRateLimited(ip) {
  const attempts = loginAttempts.get(ip);
  if (!attempts) return false;
  if (attempts.resetAt <= Date.now()) {
    loginAttempts.delete(ip);
    return false;
  }
  return attempts.count >= 8;
}

function recordFailedLogin(ip) {
  const now = Date.now();
  for (const [address, attempts] of loginAttempts) {
    if (attempts.resetAt <= now) loginAttempts.delete(address);
  }
  if (loginAttempts.size >= 10000 && !loginAttempts.has(ip)) {
    loginAttempts.delete(loginAttempts.keys().next().value);
  }
  const attempts = loginAttempts.get(ip);
  if (!attempts || attempts.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return;
  }
  attempts.count += 1;
}

function pruneSessions() {
  const now = Date.now();
  for (const [token, expiresAt] of sessions) {
    if (expiresAt <= now) sessions.delete(token);
  }
}

function validateSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Provide a settings object.' };
  }
  const entries = Object.entries(input);
  if (!entries.length) return { error: 'Choose at least one setting to update.' };
  const values = {};

  for (const [key, value] of entries) {
    if (!allowedSettings.has(key)) return { error: `Unsupported setting: ${key}.` };
    if (booleanSettings.includes(key)) {
      if (typeof value !== 'boolean') return { error: `${key} must be on or off.` };
      values[key] = value;
      continue;
    }
    if (key === 'mode') {
      if (!['private', 'public'].includes(value)) return { error: 'Mode must be private or public.' };
      values.mode = value;
      continue;
    }
    if (key === 'autolikeEmoji') {
      if (typeof value !== 'string' || [...value].length > 8) {
        return { error: 'The reaction emoji must be 8 characters or fewer.' };
      }
      values.autolikeEmoji = value;
      continue;
    }
    if (key === 'awayMessage') {
      if (typeof value !== 'string' || value.length > 500) {
        return { error: 'The away message must be 500 characters or fewer.' };
      }
      values.awayMessage = value;
      continue;
    }
    if (key === 'keywordReplies') {
      const error = validateKeywordReplies(value);
      if (error) return { error };
      values.keywordReplies = value;
    }
  }
  return { values };
}

function validateKeywordReplies(value) {
  if (!Array.isArray(value) || value.length > 50) {
    return 'Auto-replies must be a list with no more than 50 entries.';
  }
  const triggers = new Set();
  for (const item of value) {
    if (!item || typeof item.trigger !== 'string' || typeof item.reply !== 'string') {
      return 'Each auto-reply needs a trigger and a reply.';
    }
    const trigger = item.trigger.trim().toLowerCase();
    if (!trigger || trigger.length > 80 || item.reply.length > 500) {
      return 'Auto-reply triggers must be 1–80 characters and replies 500 characters or fewer.';
    }
    if (triggers.has(trigger)) return `Duplicate auto-reply trigger: ${trigger}.`;
    triggers.add(trigger);
  }
  return '';
}

function validateGroupSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Provide group settings.' };
  }
  const allowed = new Set(['antiLink', 'badWords', 'welcomeEnabled', 'welcomeText']);
  const values = {};
  for (const [key, value] of Object.entries(input)) {
    if (!allowed.has(key)) return { error: `Unsupported group setting: ${key}.` };
    if (key === 'antiLink') {
      if (!['off', 'warn', 'kick'].includes(value)) return { error: 'Anti-link mode must be off, warn, or kick.' };
      values.antiLink = value;
    } else if (key === 'badWords') {
      if (!Array.isArray(value) || value.length > 100
        || value.some((word) => typeof word !== 'string' || !word.trim() || word.trim().length > 60)) {
        return { error: 'Banned words must be a list of up to 100 phrases, each 1–60 characters.' };
      }
      values.badWords = [...new Set(value.map((word) => word.trim().toLowerCase()))];
    } else if (key === 'welcomeEnabled') {
      if (typeof value !== 'boolean') return { error: 'Welcome messages must be on or off.' };
      values.welcomeEnabled = value;
    } else if (key === 'welcomeText') {
      if (typeof value !== 'string' || !value.trim() || value.length > 500) {
        return { error: 'Welcome text must be 1–500 characters.' };
      }
      values.welcomeText = value.trim();
    }
  }
  if (!Object.keys(values).length) return { error: 'Choose at least one group setting to update.' };
  return { values };
}

function validateProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Provide profile fields.' };
  }
  const values = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === 'name') {
      if (typeof value !== 'string' || !value.trim() || value.trim().length > 25) {
        return { error: 'Profile name must be 1–25 characters.' };
      }
      values.name = value.trim();
    } else if (key === 'about') {
      if (typeof value !== 'string' || value.length > 139) {
        return { error: 'Profile bio must be 139 characters or fewer.' };
      }
      values.about = value;
    } else {
      return { error: `Unsupported profile field: ${key}.` };
    }
  }
  if (!Object.keys(values).length) return { error: 'Choose a profile name or bio to update.' };
  return { values };
}

function getConnectedSocket(socket, response) {
  if (!socket?.user?.id) {
    response.status(503).json({ error: 'Connect the WhatsApp account before changing its profile.' });
    return null;
  }
  return socket;
}

async function getJoinedGroups(socket) {
  if (!socket?.user?.id) {
    const error = new Error('Connect the WhatsApp account to load its groups.');
    error.status = 503;
    throw error;
  }
  const participating = await socket.groupFetchAllParticipating();
  return Object.entries(participating).map(([id, group]) => ({
    id: group.id || id,
    subject: group.subject || group.id || id
  })).sort((left, right) => left.subject.localeCompare(right.subject));
}

async function requireJoinedGroup(socket, groupId) {
  if (!/^[\d-]+@g\.us$/.test(groupId)) {
    const error = new Error('Choose a valid WhatsApp group.');
    error.status = 400;
    throw error;
  }
  const groups = await getJoinedGroups(socket);
  const group = groups.find((candidate) => candidate.id === groupId);
  if (!group) {
    const error = new Error('The bot is not a member of that group.');
    error.status = 404;
    throw error;
  }
  return group;
}

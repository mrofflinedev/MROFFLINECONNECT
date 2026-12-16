const loginView = document.querySelector('#loginView');
const dashboardView = document.querySelector('#dashboardView');
const loginForm = document.querySelector('#loginForm');
const loginMessage = document.querySelector('#loginMessage');
const connectionBadge = document.querySelector('#connectionBadge');
const logoutButton = document.querySelector('#logoutButton');
const toast = document.querySelector('#toast');

let dashboard = null;
let groupLoaded = false;
let toastTimer;

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });
  if (response.status === 204) return null;
  const body = await response.json();
  if (!response.ok) {
    if (response.status === 401) showLogin();
    throw new Error(body.error || 'The request could not be completed.');
  }
  return body;
}

function showLogin(message = '') {
  dashboardView.hidden = true;
  loginView.hidden = false;
  logoutButton.hidden = true;
  loginMessage.textContent = message;
  connectionBadge.className = 'connection-badge';
  connectionBadge.lastElementChild.textContent = 'Sign in required';
}

function showDashboard() {
  loginView.hidden = true;
  dashboardView.hidden = false;
  logoutButton.hidden = false;
}

function notify(message, error = false) {
  toast.textContent = message;
  toast.classList.toggle('error', error);
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3200);
}

function setConnectionStatus(connected) {
  connectionBadge.className = `connection-badge ${connected ? 'online' : 'offline'}`;
  connectionBadge.lastElementChild.textContent = connected ? 'WhatsApp connected' : 'WhatsApp offline';
  document.querySelector('#connectionTitle').textContent = connected ? 'Connected' : 'Not connected';
  document.querySelector('#connectionDetail').textContent = connected
    ? 'Your linked device is ready.'
    : 'Open the deployment logs and reconnect your linked device.';
}

function toggleCard(key, title, detail, disabled = false) {
  const label = document.createElement('label');
  label.className = 'toggle-card';
  const copy = document.createElement('span');
  const heading = document.createElement('strong');
  heading.textContent = title;
  const description = document.createElement('small');
  description.textContent = detail;
  copy.append(heading, description);
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.dataset.setting = key;
  input.disabled = disabled;
  input.checked = Boolean(dashboard.settings[key]);
  const slider = document.createElement('span');
  slider.className = 'switch';
  slider.setAttribute('aria-hidden', 'true');
  label.append(copy, input, slider);
  input.addEventListener('change', () => saveSetting(key, input.checked));
  return label;
}

function renderToggles() {
  const toggleDefinitions = [
    ['autostatus', 'Read statuses', 'Mark new WhatsApp statuses as seen.'],
    ['autolike', 'React to statuses', 'Send your selected reaction emoji.'],
    ['alwaysonline', 'Show as available', 'Keep online presence updated.'],
    ['autotyping', 'Show typing', 'Keep the typing indicator up while replying.'],
    ['autorecording', 'Show recording', 'Show a voice-note recording indicator.'],
    ['autoreply', 'Keyword replies', 'Respond to saved trigger phrases.'],
    ['aichat', 'AI chat replies', 'Reply with AI in DMs and when mentioned.', !dashboard.aiConfigured],
    ['away', 'Away message', 'Send your away note in direct messages.']
  ];
  const quickToggles = document.querySelector('#quickToggles');
  const automationToggles = document.querySelector('#automationToggles');
  quickToggles.replaceChildren(...toggleDefinitions.slice(0, 4).map((definition) => toggleCard(...definition)));
  automationToggles.replaceChildren(...toggleDefinitions.map((definition) => toggleCard(...definition)));
  document.querySelector('#aiNotice').hidden = dashboard.aiConfigured;
  document.querySelector('#activeCount').textContent =
    `${toggleDefinitions.filter(([key]) => dashboard.settings[key]).length} running`;
  document.querySelector('#modeSelect').value = dashboard.settings.mode;
  document.querySelector('#reactionEmoji').value = dashboard.settings.autolikeEmoji || '💚';
  document.querySelector('#awayMessage').value = dashboard.settings.awayMessage || '';
}

function renderReplies() {
  const list = document.querySelector('#replyList');
  const rows = dashboard.settings.keywordReplies || [];
  list.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No keyword replies yet. Add one to get started.';
    list.append(empty);
    return;
  }
  rows.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'reply-row';
    const triggerLabel = document.createElement('label');
    triggerLabel.textContent = 'Trigger';
    const trigger = document.createElement('input');
    trigger.maxLength = 80;
    trigger.value = item.trigger;
    triggerLabel.append(trigger);
    const responseLabel = document.createElement('label');
    responseLabel.textContent = 'Reply';
    const response = document.createElement('input');
    response.maxLength = 500;
    response.value = item.reply;
    responseLabel.append(response);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-button';
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      const updated = rows.filter((_entry, rowIndex) => rowIndex !== index);
      saveSetting('keywordReplies', updated);
    });
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'secondary-button';
    save.textContent = 'Save';
    save.addEventListener('click', () => {
      const updated = rows.map((entry, rowIndex) => rowIndex === index
        ? { trigger: trigger.value.trim(), reply: response.value }
        : entry);
      saveSetting('keywordReplies', updated);
    });
    const actions = document.createElement('div');
    actions.className = 'reply-actions';
    actions.append(save, remove);
    row.append(triggerLabel, responseLabel, actions);
    list.append(row);
  });
}

async function saveSetting(key, value) {
  try {
    const result = await request('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ [key]: value })
    });
    dashboard.settings = result.settings;
    renderToggles();
    notify('Setting saved.');
  } catch (error) {
    renderToggles();
    notify(error.message, true);
  }
}

async function loadDashboard() {
  dashboard = await request('/api/dashboard');
  showDashboard();
  setConnectionStatus(dashboard.connected);
  document.querySelector('#ownerName').textContent = dashboard.ownerName;
  document.querySelector('#profileName').value = dashboard.profileName;
  document.querySelector('#todayLabel').textContent = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  }).format(new Date()).toUpperCase();
  document.querySelector('#footerYear').textContent = new Date().getFullYear();
  renderToggles();
  renderReplies();
}

async function loadGroups() {
  const select = document.querySelector('#groupSelect');
  const help = document.querySelector('#groupHelp');
  try {
    const result = await request('/api/groups');
    select.replaceChildren(new Option('Choose a group…', ''));
    for (const group of result.groups) {
      const option = new Option(group.subject, group.id);
      select.add(option);
    }
    if (!result.groups.length) {
      select.replaceChildren(new Option('No groups found', ''));
      help.textContent = 'The bot needs to be connected and a member of at least one group.';
    } else {
      help.textContent = 'Settings apply only to groups this bot is currently in.';
    }
    groupLoaded = true;
  } catch (error) {
    select.replaceChildren(new Option('Could not load groups', ''));
    help.textContent = error.message;
  }
}

async function loadGroupSettings(groupId) {
  const fields = document.querySelector('#groupFields');
  if (!groupId) {
    fields.hidden = true;
    return;
  }
  try {
    const result = await request(`/api/groups/${encodeURIComponent(groupId)}`);
    document.querySelector('#antiLinkSelect').value = result.group.antiLink;
    document.querySelector('#welcomeEnabled').checked = result.group.welcomeEnabled;
    document.querySelector('#welcomeText').value = result.group.welcomeText;
    document.querySelector('#badWords').value = result.group.badWords.join('\n');
    fields.hidden = false;
  } catch (error) {
    fields.hidden = true;
    notify(error.message, true);
  }
}

const sectionDescriptions = {
  overview: 'Connection status and quick controls.',
  automation: 'Switch automatic replies and presence features on or off.',
  groups: 'Set moderation and welcome messages for your groups.',
  replies: 'Create and edit keyword-based replies.',
  profile: 'Update the bot profile and apply its logo.'
};

document.querySelector('#sectionSelect').addEventListener('change', async (event) => {
  const section = event.target.value;
  document.querySelectorAll('.panel').forEach((panel) => {
    panel.hidden = panel.id !== `panel-${section}`;
  });
  document.querySelector('#sectionDescription').textContent = sectionDescriptions[section];
  if (section === 'groups' && !groupLoaded) await loadGroups();
});

document.querySelector('#loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  loginMessage.textContent = '';
  try {
    await request('/api/session', {
      method: 'POST',
      body: JSON.stringify({ password: document.querySelector('#passwordInput').value })
    });
    document.querySelector('#passwordInput').value = '';
    await loadDashboard();
  } catch (error) {
    showLogin(error.message);
  } finally {
    button.disabled = false;
  }
});

document.querySelector('#logoutButton').addEventListener('click', async () => {
  try { await request('/api/session', { method: 'DELETE' }); } catch { /* Continue to sign-out locally. */ }
  showLogin('You have signed out.');
});

document.querySelector('#modeSelect').addEventListener('change', (event) => saveSetting('mode', event.target.value));
document.querySelector('#saveEmojiButton').addEventListener('click', () =>
  saveSetting('autolikeEmoji', document.querySelector('#reactionEmoji').value.trim()));
document.querySelector('#saveAwayButton').addEventListener('click', () =>
  saveSetting('awayMessage', document.querySelector('#awayMessage').value));
document.querySelector('#refreshButton').addEventListener('click', async () => {
  try { await loadDashboard(); notify('Status refreshed.'); } catch (error) { notify(error.message, true); }
});
document.querySelector('#groupSelect').addEventListener('change', (event) => loadGroupSettings(event.target.value));
document.querySelector('#saveGroupButton').addEventListener('click', async () => {
  const groupId = document.querySelector('#groupSelect').value;
  if (!groupId) return;
  const settings = {
    antiLink: document.querySelector('#antiLinkSelect').value,
    welcomeEnabled: document.querySelector('#welcomeEnabled').checked,
    welcomeText: document.querySelector('#welcomeText').value,
    badWords: document.querySelector('#badWords').value.split('\n').map((word) => word.trim()).filter(Boolean)
  };
  try {
    await request(`/api/groups/${encodeURIComponent(groupId)}`, {
      method: 'PATCH',
      body: JSON.stringify(settings)
    });
    notify('Group settings saved.');
  } catch (error) {
    notify(error.message, true);
  }
});

document.querySelector('#addReplyButton').addEventListener('click', async () => {
  const rows = dashboard.settings.keywordReplies || [];
  try {
    const result = await request('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ keywordReplies: [...rows, { trigger: 'new trigger', reply: 'Your reply' }] })
    });
    dashboard.settings = result.settings;
    renderReplies();
    notify('Reply added. Edit the new row and save it.');
  } catch (error) {
    notify(error.message, true);
  }
});

document.querySelector('#saveProfileButton').addEventListener('click', async () => {
  try {
    await request('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        name: document.querySelector('#profileName').value,
        about: document.querySelector('#profileAbout').value
      })
    });
    notify('WhatsApp profile updated.');
  } catch (error) {
    notify(error.message, true);
  }
});

document.querySelector('#applyLogoButton').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await request('/api/profile/logo', { method: 'POST' });
    notify('MR Offline Dev logo applied to WhatsApp.');
  } catch (error) {
    notify(error.message, true);
  } finally {
    button.disabled = false;
  }
});

async function start() {
  try {
    const session = await request('/api/session');
    if (session.authenticated) await loadDashboard();
    else showLogin();
  } catch (error) {
    showLogin(error.message);
    if (error.message.includes('DASHBOARD_PASSWORD')) {
      document.querySelector('#loginForm button').disabled = true;
    }
  }
}

start();

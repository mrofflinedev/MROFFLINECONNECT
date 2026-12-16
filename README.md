# MROFFLINECONNECT

Welcome! MROFFLINECONNECT is a modular WhatsApp assistant from **mrofflinedev**. It uses Node.js ES modules, Baileys, MongoDB Atlas for authentication/settings persistence, and Express for a phone-friendly, password-protected control dashboard.

The bot includes group moderation, configurable welcome messages, status reactions, presence features, keyword and AI replies, profile controls, stickers, TTS, weather, and YouTube search links. **It does not recover View Once media or deleted messages.** Music and video commands provide links to YouTube search results; they do not download media.

## Requirements

- Node.js 22 or newer
- A MongoDB Atlas cluster and database user
- A WhatsApp account that you control
- A Render Web Service (free instances may sleep)

## Run locally

1. Copy `.env.example` to `.env` and set `MONGODB_URI`, `OWNER_NUMBER`, and a unique `DASHBOARD_PASSWORD` of at least 16 characters.
2. Set `PHONE_NUMBER` to your own number in international digits, or set `PAIRING_METHOD=qr`.
3. Install and start:

   ```sh
   npm ci
   npm start
   ```

4. Pair using the code printed in the terminal, or scan the terminal QR code. On WhatsApp, open **Linked devices** and select **Link a device**. For a pairing code, choose **Link with phone number instead**.

## Render deployment

### 1. Create a MongoDB Atlas database

1. Create an Atlas project and a free shared cluster.
2. Create a database user with a strong password. Do not reuse your Atlas account password.
3. In **Network Access**, allow connections from Render. For a quick test, Atlas can allow `0.0.0.0/0`; use stricter network access where your deployment supports stable egress IPs.
4. Copy the application connection string and replace the username, password, and database name. URL-encode special characters in the password.

MongoDB stores the Baileys credentials and encryption keys as well as bot settings, group configurations, and moderation warnings. Restrict access to this database: possession of linked-device credentials can grant access to the WhatsApp account.

### 2. Create the Render Web Service

1. Push this project to a GitHub repository and create a **Web Service** in Render from that repository.
2. Select a Node runtime. Set:
   - **Build Command:** `npm ci`
   - **Start Command:** `npm start`
3. Add environment variables in Render:
   - `MONGODB_URI`: Atlas application connection string
   - `OWNER_NUMBER`: your own international phone number, digits only
   - `OWNER_NAME`: contact-card name (optional; defaults to `mrofflinedev`)
   - `DASHBOARD_PASSWORD`: a unique passphrase of at least 16 characters; required to sign in to the dashboard
   - `PHONE_NUMBER`: the same account number for pairing by code
   - `PAIRING_METHOD`: `code` (or `qr`)
   - `PREFIX`: `.` (optional)
   - `PORT`: Render supplies this automatically; the app defaults to `3000`
   - `AI_API_KEY`: optional; leave blank to disable AI commands
   - `AI_BASE_URL` and `AI_MODEL`: optional, if using a compatible AI provider
4. Deploy and open the service logs. Copy the pairing code shown there, then link the account in WhatsApp under **Settings → Linked devices → Link a device → Link with phone number instead**. If using QR, set `PAIRING_METHOD=qr` and scan the QR shown in the logs.
5. After pairing, open `https://YOUR-SERVICE.onrender.com/` on your phone and sign in with `DASHBOARD_PASSWORD`. The health check remains available at `https://YOUR-SERVICE.onrender.com/health`.

### 3. Availability and session notes

MongoDB persistence retains authentication state across restarts and deploys; it cannot prevent WhatsApp from logging the device out or guarantee an uninterrupted connection. Dashboard sessions are held in memory, expire after 12 hours, and are cleared on restart. Render's free Web Services can spin down when idle, so they are not a 24/7 hosting guarantee. An external health monitor may check `/health`, but should not be treated as a guarantee against sleep, platform limits, or WhatsApp disconnects. Use an always-on plan for continuous availability.

Do not commit `.env`, pairing codes, MongoDB credentials, or MongoDB auth data. If a number is logged out, inspect logs first; remove only this bot's auth records from MongoDB before pairing again.

## Commands

Run `.menu` in WhatsApp for a role-aware guide. Open one of its five submenus with `.menu owner`, `.menu automation`, `.menu group`, `.menu media`, or `.menu ai`. Owner-only menus are hidden from other roles; the group menu is available to group admins. The default mode is `private`; the owner can use `.mode public` to allow general commands to everyone. Profile changes and automation controls remain owner-only. Group administration commands require group-admin permissions, and enforcement actions also require the bot to be a group admin. Recognized commands get a ✅ reaction after handling, or ❌ if they fail or are denied.

Useful commands include:

- General: `.menu`, `.alive`, `.owner`, `.jid`, `.mode`
- Account: `.setpp` (reply to your image), `.setname`, `.setbio`, `.block`, `.unblock`
- Automation: `.settings` (view/change preferences), `.autostatus`, `.autolike`, `.alwaysonline`, `.autotyping`, `.autorecording`, `.autoreply`, `.aichat`, `.away`
- Auto-replies: `.autoreplyadd trigger|reply`, `.autoreplydel trigger`
- Groups: `.antilink`, `.badwords`, `.welcome`, `.setwelcome`, `.kick`, `.add`, `.promote`, `.demote`, `.mute`, `.unmute`, `.tagall`, `.hidetag`, `.revoke`, `.invite`
- Utilities: `.sticker`, `.toimg`, `.ai`, `.play`, `.video`, `.tts`, `.weather`

The phone dashboard manages global automation toggles, keyword replies, per-group moderation and welcome settings, and WhatsApp profile details. It also lets you re-apply the branded logo to the WhatsApp profile. Dashboard login is disabled until a unique `DASHBOARD_PASSWORD` (at least 16 characters) is set. The dashboard has an original coding-workspace illustration and serves the project's custom MR Offline Dev logo. When WhatsApp connects, the logo is applied as the account profile picture; `.menu` also sends it with the illustrated command guide. This replaces the account's existing profile picture. To use a different picture, reply to an image with `.setpp` after the bot connects. Default group greeting: `Welcome @user to {group}! — MROFFLINECONNECT by mrofflinedev`. Set a group-specific message with `.setwelcome`, and optionally configure `WELCOME_IMAGE_URL` in the Render environment.

On the first start after this update, automatic status views and 💚 reactions are enabled. You can turn either off or choose another reaction from the dashboard or with `.autostatus off` and `.autolike off`.

Use `.settings` to list saved preferences and their current values. Set one with `.settings <name> on|off`, for example `.settings autotyping on`; use `.settings mode public|private` for command access. Typing and recording presence are shown to the person or group while the bot handles an incoming message, then cleared after its response. The two presence modes are mutually exclusive, so enabling one disables the other. Settings are persisted in MongoDB.

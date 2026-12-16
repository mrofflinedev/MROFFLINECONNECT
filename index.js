<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MROFFLINECONNECT — MR Offline Dev</title>
  <link rel="preconnect" href="https://googleapis.com">
  <link rel="preconnect" href="https://gstatic.com" crossorigin>
  <link href="https://googleapis.com" rel="stylesheet">
  <style>
    :root {
      --bg-base: #0a0d12;
      --surface: #121721;
      --surface-elevated: #18202c;
      --border: #263040;
      --accent: #22c55e;
      --accent-hover: #16a34a;
      --text-main: #f1f5f9;
      --text-muted: #94a3b8;
      --font-sans: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      --font-mono: 'JetBrains Mono', monospace;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      font-family: var(--font-sans);
      background-color: var(--bg-base);
      color: var(--text-main);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: relative;
      overflow-x: hidden;
    }

    /* Software Engineer Coding Background + Dark Slate Scrim */
    .bg-photo {
      position: fixed;
      inset: 0;
      background-image: url('https://unsplash.com');
      background-size: cover;
      background-position: center;
      filter: grayscale(25%) contrast(105%);
      z-index: -2;
    }

    .bg-overlay {
      position: fixed;
      inset: 0;
      background: linear-gradient(160deg, rgba(10, 13, 18, 0.88) 0%, rgba(10, 13, 18, 0.94) 60%, rgba(10, 13, 18, 0.98) 100%);
      z-index: -1;
    }

    /* Header Bar */
    header {
      width: 100%;
      max-width: 1080px;
      margin: 0 auto;
      padding: 20px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      text-decoration: none;
      color: var(--text-main);
    }

    .brand-title {
      display: flex;
      flex-direction: column;
    }

    .brand-title strong {
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.4px;
    }

    .brand-title span {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--accent);
    }

    .music-btn {
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--text-main);
      padding: 8px 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: none;
      align-items: center;
      gap: 8px;
      transition: border-color 0.2s, background 0.2s;
    }

    .music-btn:hover {
      border-color: var(--accent);
      background: var(--surface-elevated);
    }

    /* Main Workspace Card */
    main {
      width: 100%;
      max-width: 440px;
      margin: 20px auto;
      padding: 0 20px;
    }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 32px 28px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.55);
    }

    .status-line {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-muted);
      margin-bottom: 14px;
    }

    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--accent);
    }

    h1 {
      font-size: 23px;
      font-weight: 700;
      letter-spacing: -0.3px;
      margin-bottom: 8px;
    }

    .lead {
      font-size: 14px;
      color: var(--text-muted);
      line-height: 1.55;
      margin-bottom: 24px;
    }

    label {
      display: block;
      font-size: 13px;
      font-weight: 600;
      color: #cbd5e1;
      margin-bottom: 8px;
    }

    input {
      width: 100%;
      background: var(--bg-base);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 13px 15px;
      color: var(--text-main);
      font-family: var(--font-mono);
      font-size: 15px;
      outline: none;
      margin-bottom: 16px;
      transition: border-color 0.2s;
    }

    input:focus {
      border-color: var(--accent);
    }

    .btn-submit {
      width: 100%;
      background: var(--accent);
      color: #052e16;
      border: none;
      border-radius: 10px;
      padding: 13px 16px;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s;
    }

    .btn-submit:hover {
      background: var(--accent-hover);
    }

    .error-banner {
      display: none;
      background: rgba(220, 38, 38, 0.14);
      border: 1px solid rgba(220, 38, 38, 0.45);
      color: #fca5a5;
      font-size: 13px;
      padding: 11px 14px;
      border-radius: 8px;
      margin-bottom: 16px;
      line-height: 1.4;
    }

    /* Spinner State */
    .loader-state {
      display: none;
      text-align: center;
      padding: 24px 8px;
    }

    .spinner {
      width: 40px;
      height: 40px;
      border: 3px solid var(--border);
      border-top-color: var(--accent);
      border-radius: 50%;
      animation: spin 0.85s linear infinite;
      margin: 0 auto 16px;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .loader-state p {
      font-size: 14px;
      font-weight: 600;
    }

    .loader-state span {
      display: block;
      font-size: 12px;
      color: var(--text-muted);
      margin-top: 6px;
    }

    /* Code Output State */
    .result-state {
      display: none;
      background: var(--bg-base);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
      text-align: center;
    }

    .code-label {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.8px;
    }

    .pair-code {
      font-family: var(--font-mono);
      font-size: 28px;
      font-weight: 700;
      color: var(--accent);
      letter-spacing: 4px;
      margin: 12px 0;
      user-select: all;
    }

    .countdown {
      font-family: var(--font-mono);
      font-size: 12px;
      color: #f59e0b;
      margin-bottom: 14px;
    }

    .btn-copy {
      background: var(--surface-elevated);
      color: var(--text-main);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 9px 16px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-copy:hover {
      border-color: var(--text-muted);
    }

    .instructions {
      margin-top: 18px;
      padding-top: 14px;
      border-top: 1px solid var(--border);
      text-align: left;
      font-size: 12.5px;
      color: var(--text-muted);
      line-height: 1.65;
    }

    /* Entry Audio Preference Modal */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(6, 9, 14, 0.86);
      backdrop-filter: blur(6px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      z-index: 100;
    }

    .modal-box {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 26px 24px;
      max-width: 370px;
      width: 100%;
    }

    .modal-box h2 {
      font-size: 18px;
      margin: 12px 0 6px;
    }

    .modal-box p {
      font-size: 13.5px;
      color: var(--text-muted);
      line-height: 1.5;
      margin-bottom: 20px;
    }

    .modal-btns {
      display: flex;
      gap: 10px;
    }

    .modal-btns button {
      flex: 1;
      padding: 11px 12px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid var(--border);
    }

    .btn-music-yes {
      background: var(--accent);
      color: #052e16;
      border-color: var(--accent) !important;
    }

    .btn-music-no {
      background: var(--surface-elevated);
      color: var(--text-main);
    }

    footer {
      text-align: center;
      padding: 20px;
      font-size: 12px;
      color: var(--text-muted);
    }
  </style>
</head>
<body>

  <div class="bg-photo"></div>
  <div class="bg-overlay"></div>

  <!-- Entry Audio Preference Modal -->
  <div id="musicModal" class="modal-backdrop">
    <div class="modal-box">
      <svg width="38" height="38" viewBox="0 0 40 40" fill="none" xmlns="http://w3.org">
        <rect width="40" height="40" rx="10" fill="#18202c" stroke="#263040" stroke-width="1.5"/>
        <path d="M10 27V13L15.5 20L21 13V27" stroke="#22c55e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M25 15H30M25 20H29M25 25H30" stroke="#f1f5f9" stroke-width="2.2" stroke-linecap="round"/>
      </svg>
      <h2>Audio Preference</h2>
      <p>Play chill lo-fi background music while pairing your WhatsApp device?</p>
      <div class="modal-btns">
        <button class="btn-music-yes" onclick="chooseMusic(true)">Play Music</button>
        <button class="btn-music-no" onclick="chooseMusic(false)">No Music</button>
      </div>
    </div>
  </div>

  <!-- Header with MR OFFLINE DEV Logo -->
  <header>
    <a href="/" class="brand">
      <svg width="36" height="36" viewBox="0 0 40 40" fill="none" xmlns="http://w3.org">
        <rect width="40" height="40" rx="9" fill="#121721" stroke="#263040" stroke-width="1.5"/>
        <path d="M10 27V13L15.5 20L21 13V27" stroke="#22c55e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M25 15H30M25 20H29M25 25H30" stroke="#f1f5f9" stroke-width="2.2" stroke-linecap="round"/>
      </svg>
            <div class="brand-title">
        <strong>MR OFFLINE DEV</strong>
        <span>MROFFLINECONNECT v2</span>
      </div>
    </a>
    <button id="musicToggle" class="music-btn" onclick="toggleMusic()">Music: Off</button>
  </header>

  <main>
    <div class="card">
      <div class="status-line">
        <span class="status-dot"></span>
        <span>Multi-Session Gateway Ready</span>
      </div>

      <h1>Link WhatsApp Account</h1>
      <p class="lead">Enter your phone number in international format to pair your account with MROFFLINECONNECT.</p>

      <div id="errorBox" class="error-banner"></div>

      <form id="pairForm" onsubmit="requestCode(event)">
        <label for="phoneInput">Phone Number (254XXXXXXXXX)</label>
        <input id="phoneInput" type="tel" placeholder="254712345678" required pattern="[0-9]{10,15}" />
        <button type="submit" class="btn-submit" id="submitBtn">Get Pairing Code</button>
      </form>

      <div id="loaderBox" class="loader-state">
        <div class="spinner"></div>
        <p>Just a minute, your code is being generated...</p>
        <span>Establishing handshake with WhatsApp servers</span>
      </div>

      <div id="codeBox" class="result-state">
        <div class="code-label">Your 8-Digit Pair Code</div>
        <div id="pairCodeDisplay" class="pair-code">---- ----</div>
        <div id="countdownDisplay" class="countdown">Expires in 10:00</div>
        <button type="button" class="btn-copy" onclick="copyCode()" id="copyBtn">Copy Code</button>

        <div class="instructions">
          1. Open <strong>WhatsApp</strong> on your phone.<br>
          2. Go to <strong>Linked Devices &rarr; Link a Device</strong>.<br>
          3. Tap <strong>Link with phone number instead</strong> and enter the code above.
        </div>
      </div>
    </div>
  </main>

  <footer>
    Built by <strong>MR OFFLINE DEV</strong> &middot; MROFFLINECONNECT
  </footer>

  <script>
    const musicToggle = document.getElementById('musicToggle');
    let audioCtx = null;
    let musicPlaying = false;
    let chordTimer = null;
    let countdownInterval = null;

    function startAmbientMusic() {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!audioCtx) {
        audioCtx = new AudioContextClass();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      if (musicPlaying) return;
      musicPlaying = true;

      const progression = [
        { bass: 130.81, notes: [261.63, 329.63, 392.00, 493.88] },
        { bass: 110.00, notes: [220.00, 261.63, 329.63, 392.00] },
        { bass: 87.31,  notes: [174.61, 220.00, 261.63, 329.63] },
        { bass: 98.00,  notes: [196.00, 246.94, 293.66, 392.00] }
      ];
      let step = 0;

      const playStep = () => {
        if (!musicPlaying || !audioCtx) return;
        const now = audioCtx.currentTime;
        const current = progression[step % progression.length];
        step++;

        const bassOsc = audioCtx.createOscillator();
        const bassGain = audioCtx.createGain();
        bassOsc.type = 'triangle';
        bassOsc.frequency.setValueAtTime(current.bass, now);
        bassGain.gain.setValueAtTime(0.001, now);
        bassGain.gain.linearRampToValueAtTime(0.22, now + 0.12);
        bassGain.gain.exponentialRampToValueAtTime(0.001, now + 2.8);
        bassOsc.connect(bassGain);
        bassGain.connect(audioCtx.destination);
        bassOsc.start(now);
        bassOsc.stop(now + 2.9);

        current.notes.forEach((freq, idx) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          const startAt = now + idx * 0.25;
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, startAt);

          gain.gain.setValueAtTime(0.001, startAt);
          gain.gain.linearRampToValueAtTime(0.14, startAt + 0.18);
          gain.gain.exponentialRampToValueAtTime(0.001, startAt + 2.6);

          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(startAt);
          osc.stop(startAt + 2.7);
        });
      };

      playStep();
      chordTimer = setInterval(playStep, 3000);
    }

    function stopAmbientMusic() {
      musicPlaying = false;
      clearInterval(chordTimer);
      if (audioCtx && audioCtx.state === 'running') {
        audioCtx.suspend();
      }
    }

    function chooseMusic(play) {
      document.getElementById('musicModal').style.display = 'none';
      musicToggle.style.display = 'inline-flex';
      if (play) {
        startAmbientMusic();
        musicToggle.textContent = 'Music: On';
      } else {
        stopAmbientMusic();
        musicToggle.textContent = 'Music: Off';
      }
    }

    function toggleMusic() {
      if (!musicPlaying) {
        startAmbientMusic();
        musicToggle.textContent = 'Music: On';
      } else {
        stopAmbientMusic();
        musicToggle.textContent = 'Music: Off';
      }
    }

    async function requestCode(e) {
      e.preventDefault();
      const raw = document.getElementById('phoneInput').value.replace(/\D/g, '');
      const errorBox = document.getElementById('errorBox');
      errorBox.style.display = 'none';

      if (!raw.startsWith('254') || raw.length !== 12) {
        errorBox.textContent = 'Enter a valid 12-digit number starting with 254 (e.g. 254712345678).';
        errorBox.style.display = 'block';
        return;
      }

      document.getElementById('pairForm').style.display = 'none';
      document.getElementById('loaderBox').style.display = 'block';

      try {
        const res = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneNumber: raw })
        });
        const data = await res.json();

        document.getElementById('loaderBox').style.display = 'none';

        if (!res.ok) {
          throw new Error(data.error || 'Could not generate pairing code.');
        }

        if (data.status === 'already_connected' || data.status === 'connected') {
          document.getElementById('codeBox').style.display = 'block';
          document.getElementById('pairCodeDisplay').textContent = 'LINKED';
          document.getElementById('countdownDisplay').textContent = 'This WhatsApp account is already active.';
          document.getElementById('copyBtn').style.display = 'none';
          return;
        }

        document.getElementById('codeBox').style.display = 'block';
        document.getElementById('pairCodeDisplay').textContent = data.code;
        startCountdown(data.expiresAt);
      } catch (err) {
        document.getElementById('loaderBox').style.display = 'none';
        document.getElementById('pairForm').style.display = 'block';
        errorBox.textContent = err.message;
        errorBox.style.display = 'block';
      }
    }

    function startCountdown(expiresAt) {
      clearInterval(countdownInterval);
      const display = document.getElementById('countdownDisplay');
      countdownInterval = setInterval(() => {
        const remaining = expiresAt - Date.now();
        if (remaining <= 0) {
          clearInterval(countdownInterval);
          display.textContent = 'Code expired. Reload the page to request a new code.';
          display.style.color = '#f87171';
          document.getElementById('pairCodeDisplay').style.opacity = '0.35';
          return;
        }
        const mins = String(Math.floor(remaining / 60000)).padStart(2, '0');
        const secs = String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0');
        display.textContent = `Expires in ${mins}:${secs}`;
      }, 1000);
    }

    function copyCode() {
      const code = document.getElementById('pairCodeDisplay').textContent.replace(/-/g, '');
      navigator.clipboard.writeText(code);
      const btn = document.getElementById('copyBtn');
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = 'Copy Code'; }, 2000);
    }
  </script>
</body>
</html>


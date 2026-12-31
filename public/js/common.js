export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function apiFetch(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = { ...(options.headers || {}) };
  if (!isFormData && options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function showToast(message, duration = 3000) {
  let wrap = document.getElementById('toastWrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'toastWrap';
    wrap.className = 'toast-wrap';
    document.body.appendChild(wrap);
  }
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, duration);
}

export function applyThemeFromStorage() {
  const saved = localStorage.getItem('siyam_theme');
  if (saved === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

export function toggleTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('siyam_theme', isDark ? 'dark' : 'light');
  const sw = document.getElementById('menuTheme');
  if (sw) sw.setAttribute('aria-checked', String(isDark));
}

export function initSnowEffect(enabled) {
  if (!enabled) {
    document.body.classList.remove('snow-on');
    return;
  }
  document.body.classList.add('snow-on');
  if (document.getElementById('snowCanvas')) return;

  const canvas = document.createElement('canvas');
  canvas.id = 'snowCanvas';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let width = (canvas.width = window.innerWidth);
  let height = (canvas.height = window.innerHeight);

  window.addEventListener('resize', () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  });

  const flakes = Array.from({ length: 42 }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    r: 1.2 + Math.random() * 2.4,
    speedY: 0.45 + Math.random() * 0.9,
    drift: (Math.random() - 0.5) * 0.45,
    alpha: 0.35 + Math.random() * 0.45
  }));

  function tick() {
    ctx.clearRect(0, 0, width, height);
    const isDark = document.documentElement.classList.contains('dark');
    for (const f of flakes) {
      f.y += f.speedY;
      f.x += f.drift;
      if (f.y > height + 6) {
        f.y = -6;
        f.x = Math.random() * width;
      }
      if (f.x > width + 6) f.x = -6;
      if (f.x < -6) f.x = width + 6;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = isDark
        ? `rgba(226, 232, 240, ${f.alpha * 0.7})`
        : `rgba(148, 163, 184, ${f.alpha * 0.55})`;
      ctx.fill();
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

// Gentle Web Audio ambient music synthesizer (works 100% offline with zero broken external audio links)
function initMusicWidget(settings) {
  if (settings?.music_enabled === 'false') return;
  if (document.getElementById('mpFab')) return;

  const tracks = [
    {
      title: settings?.music_title || 'Midnight Chill — Ambient Synth',
      notes: [220, 261.63, 329.63, 392.0, 329.63, 293.66],
      tempo: 650
    },
    {
      title: 'Cyber Drift — Lo-Fi Pad',
      notes: [196, 246.94, 293.66, 369.99, 293.66, 246.94],
      tempo: 720
    },
    {
      title: 'Skyline Pulse — Focus Loop',
      notes: [261.63, 329.63, 392.0, 493.88, 392.0, 329.63],
      tempo: 580
    }
  ];

  let trackIdx = 0;
  let playing = false;
  let audioCtx = null;
  let timer = null;
  let step = 0;

  const fab = document.createElement('button');
  fab.id = 'mpFab';
  fab.className = 'mp-fab';
  fab.type = 'button';
  fab.title = 'Music Player';
  fab.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;

  const card = document.createElement('div');
  card.id = 'mpCard';
  card.className = 'mp-card';
  card.innerHTML = `
    <div class="mp-top">
      <span class="mp-label">Now Playing</span>
      <button type="button" id="mpClose" class="drawer-close" style="width:26px;height:26px;font-size:12px;">✕</button>
    </div>
    <div class="mp-track" id="mpTrackTitle">${escapeHtml(tracks[0].title)}</div>
    <input type="range" id="mpProgress" min="0" max="100" value="0" style="width:100%;accent-color:var(--blue);" />
    <div class="mp-controls">
      <button type="button" id="mpPrev" class="btn btn-outline btn-sm">Prev</button>
      <button type="button" id="mpPlayPause" class="btn btn-blue btn-sm">Play</button>
      <button type="button" id="mpNext" class="btn btn-outline btn-sm">Next</button>
    </div>
  `;

  document.body.appendChild(fab);
  document.body.appendChild(card);

  const trackEl = card.querySelector('#mpTrackTitle');
  const playBtn = card.querySelector('#mpPlayPause');
  const progEl = card.querySelector('#mpProgress');

  function playNote(freq) {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.001, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.045, audioCtx.currentTime + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.55);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.58);
  }

  function startLoop() {
    clearInterval(timer);
    const t = tracks[trackIdx];
    playing = true;
    fab.classList.add('playing');
    playBtn.textContent = 'Pause';
    playNote(t.notes[step % t.notes.length]);
    timer = setInterval(() => {
      step++;
      progEl.value = String((step * 12) % 100);
      playNote(tracks[trackIdx].notes[step % tracks[trackIdx].notes.length]);
    }, t.tempo);
  }

  function stopLoop() {
    clearInterval(timer);
    playing = false;
    fab.classList.remove('playing');
    playBtn.textContent = 'Play';
  }

  fab.addEventListener('click', () => {
    card.classList.toggle('open');
  });
  card.querySelector('#mpClose').addEventListener('click', () => {
    card.classList.remove('open');
  });
  playBtn.addEventListener('click', () => {
    if (playing) stopLoop();
    else startLoop();
  });
  card.querySelector('#mpPrev').addEventListener('click', () => {
    trackIdx = (trackIdx - 1 + tracks.length) % tracks.length;
    trackEl.textContent = tracks[trackIdx].title;
    if (playing) startLoop();
  });
  card.querySelector('#mpNext').addEventListener('click', () => {
    trackIdx = (trackIdx + 1) % tracks.length;
    trackEl.textContent = tracks[trackIdx].title;
    if (playing) startLoop();
  });
}

function initSupportFab(settings) {
  if (document.getElementById('supportFab')) return;
  const href = settings?.support_url || settings?.telegram_url || '#';
  const a = document.createElement('a');
  a.id = 'supportFab';
  a.className = 'support-fab';
  a.href = href;
  if (href.startsWith('http')) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  a.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
    <span>Support</span>
    <span class="support-fab-icon">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M21.9 3.6c-.4-.3-.9-.4-1.4-.2L2.9 10.6c-.7.3-.9 1.2-.2 1.7l4.3 2.9 1.9 5.3c.2.6.9.8 1.4.4l2.9-2.4 4.5 3.3c.5.4 1.3.1 1.4-.5l3.2-16.2c.1-.6-.1-1.2-.4-1.5z"/></svg>
    </span>
  `;
  document.body.appendChild(a);
}

export async function mountShell({ activeNav = 'home' } = {}) {
  applyThemeFromStorage();

  let meData = { user: null, settings: {} };
  try {
    meData = await apiFetch('/api/me');
  } catch {
    // ignore offline fallback
  }

  const user = meData.user;
  const settings = meData.settings || {};
  const storeName = settings.store_name || 'SIYAM SHOP';
  const logoUrl = settings.logo_url || '/assets/logo.jpg';
  const supportUrl = settings.support_url || settings.telegram_url || '#';
  const isDark = document.documentElement.classList.contains('dark');

  // Topbar
  const headerMount = document.getElementById('shellHeader');
  if (headerMount) {
    const parts = storeName.trim().split(/\s+/);
    const firstWord = parts[0] || 'SIYAM';
    const restWords = parts.slice(1).join(' ');

    headerMount.innerHTML = `
      <div class="topbar">
        <nav class="nav" aria-label="Primary Navigation">
          <div class="nav-left">
            <button type="button" class="icon-btn" id="menuBtn" aria-label="Open menu">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>
            </button>
            <a href="/" class="brand-link">
              <span class="logo-ring"><img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(storeName)} logo" /></span>
              <span class="brand-wordmark">${escapeHtml(firstWord)} ${restWords ? `<span>${escapeHtml(restWords)}</span>` : ''}</span>
            </a>
          </div>
          <div class="nav-right">
            ${
              user
                ? `
                  <a href="/wallet" class="wallet-pill tabular" title="Wallet Balance">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M16 13h2"/></svg>
                    $${Number(user.wallet_balance || 0).toFixed(2)}
                  </a>
                  ${user.role === 'admin' ? `<a href="/admin" class="admin-pill">Admin</a>` : ''}
                  <a href="/account" class="login-pill auth-account-pill">Account</a>
                `
                : `<a href="/login" class="login-pill">Login &rarr;</a>`
            }
          </div>
        </nav>
      </div>

      <div class="drawer-backdrop" id="drawerBackdrop"></div>
      <aside class="drawer" id="drawer" role="dialog" aria-label="Menu">
        <div class="drawer-head">
          <strong style="font-size:1rem;">${escapeHtml(storeName)}</strong>
          <button type="button" class="drawer-close" id="drawerClose" aria-label="Close menu">✕</button>
        </div>
        <div class="drawer-user">
          <img src="${escapeHtml(logoUrl)}" alt="Avatar" />
          <div style="min-width:0;">
            <div style="font-weight:800;font-size:0.95rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${user ? escapeHtml(user.name) : 'Welcome! 👋'}
            </div>
            <div style="font-size:0.78rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${user ? `Balance: $${Number(user.wallet_balance).toFixed(2)}` : 'Log in to buy and track orders'}
            </div>
          </div>
        </div>
        <div class="drawer-links">
          <a href="/" class="drawer-item">
            <span class="drawer-item-left">🏠 Home</span>
          </a>
          ${
            user
              ? `
                <a href="/account" class="drawer-item"><span class="drawer-item-left">👤 My Account &amp; Orders</span></a>
                <a href="/wallet" class="drawer-item"><span class="drawer-item-left">💳 Top Up Wallet</span></a>
              `
              : `
                <a href="/login" class="drawer-item"><span class="drawer-item-left">🔐 Login</span></a>
                <a href="/register" class="drawer-item"><span class="drawer-item-left">📝 Register</span></a>
              `
          }
          <a href="/key-reset" class="drawer-item"><span class="drawer-item-left">🔑 Reset Key</span></a>
          <a href="/admin" class="drawer-item"><span class="drawer-item-left">⚙️ Admin Panel</span></a>
          <button type="button" class="drawer-item" id="menuTheme" role="switch" aria-checked="${isDark}">
            <span class="drawer-item-left">🌗 Dark / Day Mode</span>
            <span class="theme-switch"></span>
          </button>
          <a href="${escapeHtml(supportUrl)}" ${supportUrl.startsWith('http') ? 'target="_blank" rel="noopener noreferrer"' : ''} class="drawer-item">
            <span class="drawer-item-left">💬 Support</span>
          </a>
          ${
            user
              ? `<button type="button" class="drawer-item" id="drawerLogoutBtn" style="color:var(--red);"><span class="drawer-item-left">🚪 Logout</span></button>`
              : ''
          }
        </div>
      </aside>

      <nav class="bottom-nav" aria-label="Mobile Navigation">
        <a href="/" class="bn-item ${activeNav === 'home' ? 'active' : ''}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 10.5L12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>
          <span>Home</span>
        </a>
        <a href="/wallet" class="bn-item ${activeNav === 'wallet' ? 'active' : ''}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M16 13h2"/></svg>
          <span>Wallet</span>
        </a>
        <a href="${user ? '/account' : '/login'}" class="bn-item ${activeNav === 'account' ? 'active' : ''}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>
          <span>Account</span>
        </a>
        ${
          user?.role === 'admin'
            ? `<a href="/admin" class="bn-item ${activeNav === 'admin' ? 'active' : ''}">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                <span>Admin</span>
              </a>`
            : ''
        }
      </nav>
    `;

    const drawer = document.getElementById('drawer');
    const backdrop = document.getElementById('drawerBackdrop');
    const openDrawer = () => {
      drawer.classList.add('open');
      backdrop.classList.add('open');
    };
    const closeDrawer = () => {
      drawer.classList.remove('open');
      backdrop.classList.remove('open');
    };
    document.getElementById('menuBtn')?.addEventListener('click', openDrawer);
    document.getElementById('drawerClose')?.addEventListener('click', closeDrawer);
    backdrop?.addEventListener('click', closeDrawer);
    document.getElementById('menuTheme')?.addEventListener('click', toggleTheme);
    document.getElementById('drawerLogoutBtn')?.addEventListener('click', async () => {
      await apiFetch('/api/auth/logout', { method: 'POST' });
      window.location.href = '/';
    });
  }

  // Footer
  const footerMount = document.getElementById('shellFooter');
  if (footerMount) {
    footerMount.innerHTML = `
      <footer class="site-footer">
        <div>${escapeHtml(settings.footer_copyright || `© 2026 ${storeName}. All Rights Reserved.`)}</div>
        <div class="dev-credit">
          <span>${escapeHtml(settings.footer_dev_label || `Developed by ${storeName}`)}</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="var(--blue)"><path d="M12 2l2.4 2.1 3.2-.3.9 3.1 2.7 1.7-.9 3.1.9 3.1-2.7 1.7-.9 3.1-3.2-.3L12 22l-2.4-2.1-3.2.3-.9-3.1-2.7-1.7.9-3.1-.9-3.1 2.7-1.7.9-3.1 3.2.3L12 2zm-1.2 13.2l5.2-5.2-1.4-1.4-3.8 3.8-1.6-1.6-1.4 1.4 3 3z"/></svg>
        </div>
        <div class="footer-links">
          <a href="/terms">Terms of Service</a>
          <a href="/privacy">Privacy Policy</a>
          <a href="/key-reset">Key Reset</a>
          <a href="/admin">Admin Panel</a>
        </div>
      </footer>
    `;
  }

  initSnowEffect(settings.snow_enabled !== 'false');
  initMusicWidget(settings);
  initSupportFab(settings);

  return meData;
}

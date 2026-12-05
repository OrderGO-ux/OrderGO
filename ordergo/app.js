/* =========================================================
   OrderGO Int'l Express — Live Full-Stack Client
   Connects to Railway Express API + Supabase + SSE Realtime
   ========================================================= */

const STORAGE_TOKEN_KEY = 'ordergo_jwt_v3';
const STORAGE_USER_KEY = 'ordergo_profile_v3';
const STORAGE_THEME_KEY = 'ordergo_theme_mode_v3';

const STEPS_5 = ['Label Created', 'Shipment Received', 'In Transit', 'Out for Delivery', 'Delivered'];

let authToken = localStorage.getItem(STORAGE_TOKEN_KEY) || '';
let currentUser = loadJSON(STORAGE_USER_KEY, null);
let themeMode = localStorage.getItem(STORAGE_THEME_KEY) || 'auto';
let activeOrderId = '';
let pendingVerifyEmail = '';
let pendingAvatarDataUrl = '';
let inAccountWorkspace = false;
let sseSource = null;

let mapInstance = null;
let mapTileLayer = null;
let routeLayerGroup = null;

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}

let toastTimer = null;
function showToast(msg) {
  const toast = document.getElementById('toast-banner');
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3400);
}

/* =========================================================
   THEME ENGINE (Device Time Default + Switchable)
   ========================================================= */
function resolveEffectiveTheme(mode) {
  if (mode === 'light' || mode === 'dark') return mode;
  const hour = new Date().getHours();
  return hour >= 6 && hour < 18 ? 'light' : 'dark';
}

function applyTheme(mode) {
  themeMode = mode;
  localStorage.setItem(STORAGE_THEME_KEY, mode);
  const resolved = resolveEffectiveTheme(mode);
  document.documentElement.setAttribute('data-theme', resolved);

  const logoSrc = resolved === 'light' ? 'assets/logo-ordergo-light.png' : 'assets/logo-ordergo.png';
  const hLogo = document.getElementById('header-logo-img');
  const fLogo = document.getElementById('footer-logo-img');
  if (hLogo) hLogo.src = logoSrc;
  if (fLogo) fLogo.src = logoSrc;

  const iconEl = document.getElementById('header-theme-icon');
  if (iconEl) {
    iconEl.innerHTML =
      resolved === 'light'
        ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'
        : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>';
  }

  document.querySelectorAll('.theme-option-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.themeChoice === mode);
  });

  const timeLabel = document.getElementById('device-time-label');
  if (timeLabel) {
    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    timeLabel.textContent = `${nowStr} (${resolved === 'light' ? 'Daylight' : 'Night'})`;
  }

  updateMapTiles(resolved);
}

function cycleHeaderTheme() {
  const order = ['auto', 'dark', 'light'];
  const next = order[(order.indexOf(themeMode) + 1) % order.length];
  applyTheme(next);
  showToast(next === 'auto' ? `Theme: Auto (${resolveEffectiveTheme('auto')})` : `Theme: ${next.toUpperCase()} Glass`);
}

/* =========================================================
   GLASS SURFACE SVG DISPLACEMENT
   ========================================================= */
function initGlassSurfaces() {
  const isWebkit = /Safari/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent);
  const isFirefox = /Firefox/.test(navigator.userAgent);
  const testEl = document.createElement('div');
  testEl.style.backdropFilter = 'url(#glass-test)';
  const supportsSvg = !isWebkit && !isFirefox && testEl.style.backdropFilter !== '';

  document.querySelectorAll('.glass-surface').forEach((el, idx) => {
    const radius = parseInt(el.dataset.radius || '22', 10);
    const blur = parseFloat(el.dataset.blur || '11');
    const distortion = parseFloat(el.dataset.distortion || '-130');

    if (supportsSvg) {
      el.classList.add('glass-surface--svg');
      const filterId = `glass-filter-${idx}`;
      const w = el.offsetWidth || 320;
      const h = el.offsetHeight || 68;
      const edge = Math.min(w, h) * 0.035;
      const mapSvg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="rg-${idx}" x1="100%" y1="0%" x2="0%" y2="0%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="red"/></linearGradient>
          <linearGradient id="bg-${idx}" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="blue"/></linearGradient>
          <filter id="sb-${idx}" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${blur}"/></filter>
        </defs>
        <rect width="${w}" height="${h}" fill="black"/>
        <rect width="${w}" height="${h}" rx="${radius}" fill="url(#rg-${idx})"/>
        <rect width="${w}" height="${h}" rx="${radius}" fill="url(#bg-${idx})" style="mix-blend-mode:difference"/>
        <rect x="${edge}" y="${edge}" width="${Math.max(10, w - edge * 2)}" height="${Math.max(10, h - edge * 2)}" rx="${radius}" fill="hsl(0 0% 50% / 0.92)" filter="url(#sb-${idx})"/>
      </svg>`;

      const svgEl = el.querySelector('.glass-surface__filter');
      if (svgEl) {
        svgEl.innerHTML = `<defs>
          <filter id="${filterId}" color-interpolation-filters="sRGB" x="0%" y="0%" width="100%" height="100%">
            <feImage href="data:image/svg+xml,${encodeURIComponent(mapSvg)}" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map"/>
            <feDisplacementMap in="SourceGraphic" in2="map" scale="${distortion}" xChannelSelector="R" yChannelSelector="G" result="dispRed"/>
            <feColorMatrix in="dispRed" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red"/>
            <feDisplacementMap in="SourceGraphic" in2="map" scale="${distortion + 10}" xChannelSelector="R" yChannelSelector="G" result="dispGreen"/>
            <feColorMatrix in="dispGreen" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green"/>
            <feDisplacementMap in="SourceGraphic" in2="map" scale="${distortion + 20}" xChannelSelector="R" yChannelSelector="G" result="dispBlue"/>
            <feColorMatrix in="dispBlue" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue"/>
            <feBlend in="red" in2="green" mode="screen" result="rg"/>
            <feBlend in="rg" in2="blue" mode="screen" result="output"/>
            <feGaussianBlur in="output" stdDeviation="0.5"/>
          </filter>
        </defs>`;
        el.style.setProperty('--filter-id', `url(#${filterId})`);
      }
    } else {
      el.classList.add('glass-surface--fallback');
    }
  });
}

/* =========================================================
   LEAFLET LIVE MAP & 7-SECTION TRACKING DRAWER
   ========================================================= */
function ensureMap() {
  if (mapInstance || typeof L === 'undefined') return;
  mapInstance = L.map('tracking-map', { zoomControl: true, attributionControl: false }).setView([20, 0], 2);
  routeLayerGroup = L.layerGroup().addTo(mapInstance);
  updateMapTiles(resolveEffectiveTheme(themeMode));
}

function updateMapTiles(resolved) {
  if (!mapInstance || typeof L === 'undefined') return;
  if (mapTileLayer) mapInstance.removeLayer(mapTileLayer);
  const url =
    resolved === 'light'
      ? 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
  mapTileLayer = L.tileLayer(url, { maxZoom: 18 }).addTo(mapInstance);
}

function getBadgeClass(status) {
  if (status === 'Delivered') return 'status-badge--delivered';
  if (status === 'Label Created') return 'status-badge--packed';
  if (status === 'Shipment Received') return 'status-badge--shipped';
  return 'status-badge--transit';
}

async function lookupAndOpenTrackingDrawer(orderId) {
  const cleanId = (orderId || '').trim().toUpperCase();
  if (!cleanId) {
    showToast('Enter a valid OrderGO tracking number.');
    return;
  }

  try {
    showToast(`Fetching live data for ${cleanId}...`);
    const res = await fetch(`/api/shipments/${encodeURIComponent(cleanId)}`);
    const data = await res.json();
    if (!res.ok || !data.shipment) {
      showToast(data.error || `Tracking # ${cleanId} not found.`);
      return;
    }

    const s = data.shipment;
    const events = data.events || [];
    activeOrderId = s.id;

    // 1. Shipment Overview
    document.getElementById('drawer-order-id').textContent = s.id;
    document.getElementById('drawer-placed-date').textContent = `Shipped Date: ${s.placed_date}`;
    const badge = document.getElementById('drawer-status-badge');
    badge.textContent = s.status;
    badge.className = `status-badge ${getBadgeClass(s.status)}`;

    const issueBox = document.getElementById('drawer-issue-box');
    if (s.issue_note) {
      issueBox.style.display = 'block';
      issueBox.textContent = `Notice: ${s.issue_note}`;
    } else {
      issueBox.style.display = 'none';
    }

    // 2. Shipment Progress (5 Steps)
    const stepIdx = Math.max(0, STEPS_5.indexOf(s.status));
    document.querySelectorAll('#drawer-stepper .step-node').forEach((node, i) => {
      node.classList.toggle('done', i < stepIdx);
      node.classList.toggle('active', i === stepIdx);
    });
    document.getElementById('drawer-stepper-fill').style.width = ['0%', '20%', '40%', '60%', '80%'][stepIdx] || '0%';

    // 3. Origin & Destination
    document.getElementById('drawer-from-city').textContent = `${s.from_city}, ${s.from_country}`;
    document.getElementById('drawer-from-addr').textContent = s.from_address;
    document.getElementById('drawer-to-city').textContent = `${s.to_city}, ${s.to_country}`;
    document.getElementById('drawer-to-addr').textContent = s.to_address;

    // 4 & 6. Estimated Delivery Date & Shipment Details
    document.getElementById('drawer-est-date').textContent = s.estimated_date;
    document.getElementById('drawer-weight-dim').textContent = `${s.weight} • ${s.dimensions}`;
    document.getElementById('drawer-service-type').textContent = s.service_type;

    // 5. Delivery Information (Admin-uploaded Courier Photo)
    document.getElementById('drawer-partner-name').textContent = s.partner_name;
    document.getElementById('drawer-partner-photo').src = s.partner_avatar || 'assets/courier-parcel.png';
    document.getElementById('drawer-call-btn').dataset.phone = s.partner_phone || '';

    // 7. Tracking History
    document.getElementById('drawer-timeline-list').innerHTML = events.length
      ? events
          .map(
            ev => `<div class="timeline-item">
              <span class="timeline-dot"></span>
              <div>
                <strong>${ev.status} — ${ev.location}</strong>
                <div style="font-size:12px;color:var(--text-secondary);">${ev.note}</div>
                <div style="font-size:11px;color:var(--text-muted);">${ev.event_time}</div>
              </div>
            </div>`
          )
          .join('')
      : '<p style="font-size:12px;color:var(--text-muted);">No scan events logged yet.</p>';

    document.getElementById('map-live-label').textContent = `${s.current_city || s.from_city}, ${s.current_country || s.from_country} • ${s.status}`;
    document.getElementById('hero-btn-track-number').textContent = s.id;
    document.getElementById('tracking-drawer').classList.add('open');

    // Render Large Map with Realistic Traced Route
    ensureMap();
    setTimeout(() => {
      if (!mapInstance || !routeLayerGroup) return;
      mapInstance.invalidateSize();
      routeLayerGroup.clearLayers();

      const origin = [s.origin_lat, s.origin_lng];
      const current = [s.current_lat, s.current_lng];
      const dest = [s.dest_lat, s.dest_lng];

      if (Array.isArray(s.route_coords) && s.route_coords.length > 1) {
        L.polyline(s.route_coords, { color: '#f97316', weight: 4.5, opacity: 0.92 }).addTo(routeLayerGroup);
      } else {
        L.polyline([origin, current, dest], { color: '#f97316', weight: 4, dashArray: '7, 8' }).addTo(routeLayerGroup);
      }

      L.circleMarker(origin, { radius: 7, color: '#7c3aed', fillColor: '#7c3aed', fillOpacity: 1 })
        .bindTooltip(`Origin: ${s.from_city}`)
        .addTo(routeLayerGroup);
      L.circleMarker(dest, { radius: 7, color: '#22c55e', fillColor: '#22c55e', fillOpacity: 1 })
        .bindTooltip(`Destination: ${s.to_city}`)
        .addTo(routeLayerGroup);

      const pulseIcon = L.divIcon({
        className: '',
        html: `<div style="width:18px;height:18px;border-radius:50%;background:#f97316;border:3px solid #fff;box-shadow:0 0 20px #f97316;"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      });
      L.marker(current, { icon: pulseIcon })
        .bindTooltip(`Live Location: ${s.current_city || s.from_city} (${s.status})`)
        .addTo(routeLayerGroup);

      mapInstance.fitBounds(L.latLngBounds([origin, current, dest]), { padding: [44, 44] });
    }, 150);
  } catch (err) {
    showToast('Unable to connect to tracking server.');
  }
}

/* =========================================================
   USER SESSION, ACCOUNT WORKSPACE & LIVE SSE SUPPORT
   ========================================================= */
function updateUIForSession() {
  const authBtns = document.getElementById('header-auth-buttons');
  const userPill = document.getElementById('user-account-pill');

  if (currentUser && authToken) {
    authBtns.style.display = 'none';
    userPill.classList.add('active');
    const first = (currentUser.name || 'User').split(' ')[0];

    document.getElementById('user-pill-name').textContent = `Hi, ${first}`;
    document.getElementById('user-pill-city').textContent = `${currentUser.city || ''}`;
    document.getElementById('acct-greeting-name').textContent = `Hi, ${first}`;
    document.getElementById('acct-greeting-city').textContent = `${currentUser.city}, ${currentUser.country} • Verified`;
    document.getElementById('settings-user-email').textContent = currentUser.email;

    if (currentUser.avatar_url) {
      document.getElementById('header-avatar-img').src = currentUser.avatar_url;
      document.getElementById('header-avatar-img').style.display = 'block';
      document.getElementById('user-avatar-initial').style.display = 'none';
      document.getElementById('acct-avatar-photo').src = currentUser.avatar_url;
      document.getElementById('acct-avatar-photo').style.display = 'block';
      document.getElementById('acct-avatar-lg').style.display = 'none';
      document.getElementById('onboard-avatar-preview').src = currentUser.avatar_url;
    } else {
      document.getElementById('user-avatar-initial').textContent = first[0].toUpperCase();
      document.getElementById('acct-avatar-lg').textContent = first[0].toUpperCase();
    }

    connectSupportStream();
    loadSupportHistory();
  } else {
    authBtns.style.display = 'flex';
    userPill.classList.remove('active');
    setWorkspaceMode(false);
    if (sseSource) {
      sseSource.close();
      sseSource = null;
    }
  }
}

function setWorkspaceMode(openAccount) {
  inAccountWorkspace = openAccount && Boolean(currentUser && authToken);
  document.getElementById('account-shell').classList.toggle('active', inAccountWorkspace);
  document.getElementById('public-shell').classList.toggle('hidden', inAccountWorkspace);
  const toggleBtn = document.getElementById('btn-toggle-workspace');
  if (toggleBtn) toggleBtn.textContent = inAccountWorkspace ? 'Public' : 'Account';
  if (inAccountWorkspace) fetchMyShipments();
}

async function fetchMyShipments() {
  if (!authToken) return;
  const listEl = document.getElementById('acct-shipments-list');
  try {
    const res = await fetch('/api/my-shipments', { headers: { Authorization: `Bearer ${authToken}` } });
    const data = await res.json();
    const rows = data.shipments || [];
    if (!rows.length) {
      listEl.innerHTML = `<div class="shipment-card"><p style="font-size:13px;color:var(--text-secondary);">No shipments linked to ${currentUser.email} yet. Enter any tracking # above to view live progress.</p></div>`;
      return;
    }

    listEl.innerHTML = rows
      .map(s => {
        const idx = Math.max(0, STEPS_5.indexOf(s.status));
        const fill = ['0%', '20%', '40%', '60%', '80%'][idx] || '0%';
        return `<article class="shipment-card" data-open-order="${s.id}">
          <div class="card-head">
            <span class="card-order-id">${s.id}</span>
            <span class="status-badge ${getBadgeClass(s.status)}">${s.status}</span>
          </div>
          <div class="card-grid-2">
            <div><span class="card-meta-lbl">From</span><span class="card-meta-val">${s.from_city}, ${s.from_country}</span></div>
            <div><span class="card-meta-lbl">To</span><span class="card-meta-val">${s.to_city}, ${s.to_country}</span></div>
          </div>
          <div class="card-grid-2">
            <div><span class="card-meta-lbl">Placed</span><span class="card-meta-val">${s.placed_date}</span></div>
            <div><span class="card-meta-lbl">Estimated</span><span class="card-meta-val">${s.estimated_date}</span></div>
          </div>
          <div class="stepper-track stepper-5">
            <div class="stepper-line-bg"></div>
            <div class="stepper-line-fill" style="width:${fill};"></div>
            ${STEPS_5.map(
              (lbl, i) => `<div class="step-node ${i < idx ? 'done' : i === idx ? 'active' : ''}">
                <span class="step-dot"></span><span class="step-label">${lbl}</span>
              </div>`
            ).join('')}
          </div>
        </article>`;
      })
      .join('');

    listEl.querySelectorAll('[data-open-order]').forEach(el => {
      el.addEventListener('click', () => lookupAndOpenTrackingDrawer(el.dataset.openOrder));
    });
  } catch {
    listEl.innerHTML = '<div class="shipment-card"><p style="font-size:13px;">Could not load shipments.</p></div>';
  }
}

/* =========================================================
   LIVE SUPPORT CHAT (SSE + Telegram + Gmail)
   ========================================================= */
function appendChatMessageToUI(sender, text) {
  [document.getElementById('chat-messages-box'), document.getElementById('acct-chat-messages')].forEach(box => {
    if (!box) return;
    const div = document.createElement('div');
    div.className = `chat-bubble ${sender === 'user' ? 'user' : 'bot'}`;
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  });
}

async function loadSupportHistory() {
  if (!authToken) return;
  try {
    const res = await fetch('/api/support/messages', { headers: { Authorization: `Bearer ${authToken}` } });
    const data = await res.json();
    [document.getElementById('chat-messages-box'), document.getElementById('acct-chat-messages')].forEach(box => {
      if (!box) return;
      box.innerHTML = `<div class="chat-bubble bot">Connected! Messages route to <strong>customersupportordergo@gmail.com</strong> &amp; Telegram Dispatch.</div>`;
    });
    (data.messages || []).forEach(m => {
      appendChatMessageToUI(m.sender, m.sender === 'agent' ? `${m.sender_label}: ${m.body}` : m.body);
    });
  } catch {
    // ignore
  }
}

function connectSupportStream() {
  if (!authToken || sseSource) return;
  sseSource = new EventSource(`/api/support/stream?token=${encodeURIComponent(authToken)}`);
  sseSource.onmessage = event => {
    const msg = JSON.parse(event.data);
    appendChatMessageToUI('agent', `${msg.sender_label}: ${msg.body}`);
    showToast(`New message from ${msg.sender_label}`);
  };
}

async function sendSupportMessage(rawText, orderId) {
  const text = (rawText || '').trim();
  if (!text) return;
  appendChatMessageToUI('user', text);

  const res = await fetch('/api/support/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
    body: JSON.stringify({ orderId: orderId || activeOrderId || null, message: text })
  });
  if (!res.ok) {
    showToast('Could not send message. Please sign in again.');
    return;
  }
  showToast('Message delivered to Telegram Support & Gmail');
}

function requireSignedInForChat(onAuthorized) {
  if (!currentUser || !authToken) {
    showToast('Sign in to your verified account to chat with Customer Service.');
    document.getElementById('auth-modal').classList.add('open');
    return;
  }
  onAuthorized();
}

/* =========================================================
   BOOT & EVENT WIRING
   ========================================================= */
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(themeMode);
  initGlassSurfaces();
  updateUIForSession();

  // Populate Country + Flag + City Dropdowns on Signup
  window.OrderGOGeo.populateCountryCityPair(
    document.getElementById('auth-country'),
    document.getElementById('auth-city'),
    document.getElementById('auth-country-flag'),
    'United States'
  );

  document.getElementById('btn-header-theme').addEventListener('click', cycleHeaderTheme);
  document.querySelectorAll('.theme-option-btn').forEach(btn => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
  });

  // Hero Track Form
  const trackInput = document.getElementById('hero-track-input');
  const btnPill = document.getElementById('hero-btn-track-number');
  trackInput.addEventListener('input', () => {
    btnPill.textContent = trackInput.value.trim().toUpperCase() || 'LIVE LOOKUP';
  });
  document.getElementById('hero-track-form').addEventListener('submit', e => {
    e.preventDefault();
    lookupAndOpenTrackingDrawer(trackInput.value);
  });

  // Drawer Close & Expand Map
  document.getElementById('btn-close-drawer').addEventListener('click', () => {
    document.getElementById('tracking-drawer').classList.remove('open');
  });
  document.getElementById('tracking-drawer').addEventListener('click', e => {
    if (e.target.id === 'tracking-drawer') e.currentTarget.classList.remove('open');
  });
  document.getElementById('btn-expand-map').addEventListener('click', () => {
    const panel = document.getElementById('tracking-drawer-panel');
    const expanded = panel.classList.toggle('map-expanded');
    document.getElementById('btn-expand-map').textContent = expanded ? 'Compact Map' : 'Expand Map';
    setTimeout(() => mapInstance?.invalidateSize(), 260);
  });

  // Auth Modal
  const authModal = document.getElementById('auth-modal');
  const openAuth = mode => {
    authModal.classList.add('open');
    document.querySelectorAll('.auth-tab').forEach(t => t.classList.toggle('active', t.dataset.authTab === mode));
    document.getElementById('signup-extra-fields').style.display = mode === 'signup' ? 'flex' : 'none';
    document.getElementById('auth-submit-btn').textContent = mode === 'signup' ? 'Create Account & Email Code' : 'Sign In to OrderGO';
    document.getElementById('auth-form').dataset.mode = mode;
  };
  document.getElementById('btn-open-login').addEventListener('click', () => openAuth('login'));
  document.getElementById('btn-open-signup').addEventListener('click', () => openAuth('signup'));
  document.querySelectorAll('.auth-tab').forEach(tab => tab.addEventListener('click', () => openAuth(tab.dataset.authTab)));

  document.getElementById('auth-form').addEventListener('submit', async e => {
    e.preventDefault();
    const mode = e.currentTarget.dataset.mode || 'login';
    const email = document.getElementById('auth-email').value.trim().toLowerCase();
    const password = document.getElementById('auth-password').value;

    if (mode === 'signup') {
      const fullName = document.getElementById('auth-name').value.trim();
      const country = document.getElementById('auth-country').value;
      const city = document.getElementById('auth-city').value;

      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, password, country, city })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Signup failed');
        return;
      }
      pendingVerifyEmail = email;
      document.getElementById('verify-target-email').textContent = email;
      document.getElementById('verify-code-input').value = '';
      authModal.classList.remove('open');
      document.getElementById('verify-modal').classList.add('open');
      showToast('Verification code sent to your email inbox!');
      return;
    }

    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (res.status === 403 && data.needsVerification) {
      pendingVerifyEmail = email;
      document.getElementById('verify-target-email').textContent = email;
      authModal.classList.remove('open');
      document.getElementById('verify-modal').classList.add('open');
      showToast('Please verify the code sent to your email first.');
      return;
    }
    if (!res.ok) {
      showToast(data.error || 'Invalid credentials');
      return;
    }

    authToken = data.token;
    currentUser = data.user;
    localStorage.setItem(STORAGE_TOKEN_KEY, authToken);
    saveJSON(STORAGE_USER_KEY, currentUser);
    authModal.classList.remove('open');
    updateUIForSession();
    setWorkspaceMode(true);
    showToast(`Welcome back, ${currentUser.name}!`);
  });

  // Email Code Verification (Never shown on page)
  document.getElementById('verify-form').addEventListener('submit', async e => {
    e.preventDefault();
    const code = document.getElementById('verify-code-input').value.trim().toUpperCase();
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingVerifyEmail, code })
    });
    const data = await res.json();
    if (!res.ok || !data.verified) {
      showToast(data.error || 'Invalid verification code');
      return;
    }

    authToken = data.token;
    currentUser = data.user;
    localStorage.setItem(STORAGE_TOKEN_KEY, authToken);
    saveJSON(STORAGE_USER_KEY, currentUser);
    document.getElementById('verify-modal').classList.remove('open');
    updateUIForSession();

    // Open Glassic Profile Picture Onboarding!
    document.getElementById('onboarding-modal').classList.add('open');
    showToast('Email verified! Upload your profile picture.');
  });

  document.getElementById('btn-resend-code').addEventListener('click', async () => {
    if (!pendingVerifyEmail) return;
    await fetch('/api/auth/resend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingVerifyEmail })
    });
    showToast('A fresh verification code was sent to your email.');
  });

  // Glassic Profile Picture Onboarding
  document.getElementById('onboard-file-input').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      pendingAvatarDataUrl = reader.result;
      document.getElementById('onboard-avatar-preview').src = pendingAvatarDataUrl;
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('onboarding-form').addEventListener('submit', async e => {
    e.preventDefault();
    if (pendingAvatarDataUrl) {
      const res = await fetch('/api/profile/onboarding', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ avatar_url: pendingAvatarDataUrl })
      });
      const data = await res.json();
      if (res.ok && data.user) {
        currentUser = data.user;
        saveJSON(STORAGE_USER_KEY, currentUser);
      }
    }
    document.getElementById('onboarding-modal').classList.remove('open');
    updateUIForSession();
    setWorkspaceMode(true);
    showToast('Profile saved!');
  });

  document.getElementById('btn-open-onboarding-edit').addEventListener('click', () => {
    document.getElementById('onboarding-modal').classList.add('open');
  });

  // Workspace Switchers & Bottom Tabs
  document.getElementById('btn-toggle-workspace').addEventListener('click', () => setWorkspaceMode(!inAccountWorkspace));
  document.getElementById('btn-back-public').addEventListener('click', () => setWorkspaceMode(false));
  document.getElementById('btn-refresh-my-orders').addEventListener('click', fetchMyShipments);
  document.getElementById('acct-track-lookup-form').addEventListener('submit', e => {
    e.preventDefault();
    lookupAndOpenTrackingDrawer(document.getElementById('acct-search-input').value);
  });

  document.getElementById('btn-acct-logout').addEventListener('click', () => {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_USER_KEY);
    authToken = '';
    currentUser = null;
    updateUIForSession();
    showToast('Signed out of OrderGO');
  });

  document.querySelectorAll('.bottom-tab-btn[data-acct-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.acctTab;
      document.querySelectorAll('.bottom-tab-btn').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.acct-tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${target}`));
    });
  });

  // Support Chat Triggers
  const openChatModal = () => {
    requireSignedInForChat(() => {
      document.getElementById('chat-active-order-tag').textContent = activeOrderId || 'General';
      document.getElementById('chat-unread-dot').style.display = 'none';
      document.getElementById('chat-modal').classList.add('open');
    });
  };
  document.getElementById('floating-chat-btn').addEventListener('click', openChatModal);
  document.getElementById('footer-open-chat-link').addEventListener('click', openChatModal);
  document.getElementById('drawer-chat-btn').addEventListener('click', () => {
    document.getElementById('tracking-drawer').classList.remove('open');
    openChatModal();
  });
  document.getElementById('drawer-call-btn').addEventListener('click', e => {
    const phone = e.currentTarget.dataset.phone || '+1 (800) 555-0194';
    showToast(`Courier phone: ${phone}`);
  });

  document.getElementById('chat-form').addEventListener('submit', e => {
    e.preventDefault();
    const inp = document.getElementById('chat-message-input');
    sendSupportMessage(inp.value, activeOrderId);
    inp.value = '';
  });

  document.getElementById('acct-chat-form').addEventListener('submit', e => {
    e.preventDefault();
    const inp = document.getElementById('acct-chat-input');
    const ref = document.getElementById('acct-chat-order-ref').value.trim().toUpperCase();
    sendSupportMessage(inp.value, ref || activeOrderId);
    inp.value = '';
  });

  document.getElementById('footer-newsletter-form').addEventListener('submit', e => {
    e.preventDefault();
    showToast('Subscribed to OrderGO alerts!');
    e.target.reset();
  });

  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => btn.closest('.modal-backdrop').classList.remove('open'));
  });
  document.querySelectorAll('.modal-backdrop').forEach(b => {
    b.addEventListener('click', e => {
      if (e.target === b) b.classList.remove('open');
    });
  });

  const obs = new IntersectionObserver(
    entries => {
      entries.forEach(en => {
        if (en.isIntersecting) {
          en.target.classList.add('in-view');
          obs.unobserve(en.target);
        }
      });
    },
    { threshold: 0.1 }
  );
  document.querySelectorAll('.reveal').forEach(el => obs.observe(el));
});

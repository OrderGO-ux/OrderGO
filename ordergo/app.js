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
  const currentResolved = resolveEffectiveTheme(themeMode);
  const next = currentResolved === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  showToast(`Theme switched to ${next === 'dark' ? 'Dark' : 'Light'} Glass`);
}

/* =========================================================
   GLASS SURFACE SVG DISPLACEMENT
   ========================================================= */
function initGlassSurfaces() {
  document.querySelectorAll('.glass-surface').forEach(el => {
    el.classList.add('glass-surface--fallback');
  });
}

function compressImageToDataUrl(file, maxSize = 256, quality = 0.82) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* =========================================================
   LEAFLET LIVE MAP & 7-SECTION TRACKING DRAWER
   ========================================================= */
let geoConfig = {
  invertDark: true,
  tileUrlLight: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
  tileUrlDark: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
};

function ensureMap() {
  if (mapInstance || typeof L === 'undefined') return;
  mapInstance = L.map('tracking-map', { zoomControl: true, attributionControl: false }).setView([20, 0], 2);
  routeLayerGroup = L.layerGroup().addTo(mapInstance);
  updateMapTiles(resolveEffectiveTheme(themeMode));
  fetch('/api/geo/config')
    .then(r => r.json())
    .then(cfg => {
      if (cfg?.tileUrlLight) {
        geoConfig = cfg;
        updateMapTiles(resolveEffectiveTheme(themeMode));
      }
    })
    .catch(() => {});
}

function updateMapTiles(resolved) {
  if (!mapInstance || typeof L === 'undefined') return;
  document.documentElement.setAttribute('data-map-invert', geoConfig.invertDark ? 'true' : 'false');
  if (mapTileLayer) mapInstance.removeLayer(mapTileLayer);
  const url = resolved === 'light' ? geoConfig.tileUrlLight : geoConfig.tileUrlDark;
  mapTileLayer = L.tileLayer(url, { maxZoom: 19 }).addTo(mapInstance);
}

function getBadgeClass(status) {
  if (status === 'Delivered') return 'status-badge--delivered';
  if (status === 'Label Created') return 'status-badge--packed';
  if (status === 'Shipment Received') return 'status-badge--shipped';
  return 'status-badge--transit';
}

let liveMoveTimer = null;

function stopLiveVehicleTimer() {
  if (liveMoveTimer) {
    clearInterval(liveMoveTimer);
    liveMoveTimer = null;
  }
}

function calcKmBetween(p1, p2) {
  const toRad = d => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(p2[0] - p1[0]);
  const dLng = toRad(p2[1] - p1[1]);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(p1[0])) * Math.cos(toRad(p2[0])) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

let mapSoundEnabled = localStorage.getItem('ordergo_map_sound_v1') !== 'off';
let radarAudioCtx = null;

function playRadarPing(isArrival = false) {
  if (!mapSoundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!radarAudioCtx) radarAudioCtx = new AudioCtx();
    if (radarAudioCtx.state === 'suspended') {
      radarAudioCtx.resume().catch(() => {});
    }
    const now = radarAudioCtx.currentTime;
    const playTone = (freq, start, dur, vol) => {
      const osc = radarAudioCtx.createOscillator();
      const gain = radarAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(vol, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(radarAudioCtx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    };
    if (isArrival) {
      playTone(660, now, 0.16, 0.055);
      playTone(880, now + 0.14, 0.24, 0.06);
    } else {
      playTone(840, now, 0.09, 0.028);
    }
  } catch {
    // ignore autoplay restriction until user clicks
  }
}

function parseEstMs(estStr) {
  if (!estStr) return null;
  const raw = String(estStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const ms = new Date(`${raw}T23:59:59`).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(raw) || /Z$|[+-]\d{2}:\d{2}$/.test(raw)) {
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function formatEstDateDisplay(estStr) {
  const ms = parseEstMs(estStr);
  if (!ms) return estStr || '—';
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatLiveCountdown(diffMs) {
  if (diffMs <= 0) return 'Arriving now';
  const sec = Math.floor(diffMs / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = n => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}h ${pad(m)}m left`;
  return `${pad(h)}:${pad(m)}:${pad(s)} left`;
}

function calcHeadingTransform(serviceType = '', fromPt, toPt) {
  const s = serviceType.toLowerCase();
  const midLat = ((fromPt[0] + toPt[0]) / 2) * (Math.PI / 180);
  const dx = (toPt[1] - fromPt[1]) * Math.max(0.25, Math.cos(midLat));
  const dy = toPt[0] - fromPt[0];
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return '';

  const bearingDeg = (Math.atan2(dx, dy) * 180) / Math.PI;
  if (!s.includes('ocean') && !s.includes('ship') && !s.includes('sea') && !s.includes('ground') && !s.includes('truck') && !s.includes('road')) {
    return `rotate(${Math.round(bearingDeg - 45)}deg)`;
  }

  const flip = dx < 0 ? 'scaleX(-1) ' : '';
  const tilt = dx >= 0 ? Math.max(-22, Math.min(22, -dy * 1.4)) : Math.max(-22, Math.min(22, dy * 1.4));
  return `${flip}rotate(${Math.round(tilt)}deg)`;
}

function getVehicleMeta(serviceType = '') {
  const s = serviceType.toLowerCase();
  if (s.includes('ocean') || s.includes('ship') || s.includes('sea')) {
    return {
      label: 'Ocean Ship',
      speedKmh: 38,
      svg: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/><path d="M12 10v4"/><path d="M12 2v3"/></svg>`
    };
  }
  if (s.includes('ground') || s.includes('truck') || s.includes('road')) {
    return {
      label: 'Express Truck',
      speedKmh: 78,
      svg: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>`
    };
  }
  return {
    label: 'Air Express',
    speedKmh: 820,
    svg: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>`
  };
}

function buildVehicleDivIcon(vehicle, serviceType, fromPt, toPt) {
  const tfm = calcHeadingTransform(serviceType, fromPt, toPt);
  return L.divIcon({
    className: '',
    html: `<div class="live-vehicle-pin" title="${vehicle.label}"><div class="vehicle-rotator" style="transform:${tfm};">${vehicle.svg}</div></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });
}

function interpolateRoute(coords, t) {
  if (!Array.isArray(coords) || coords.length < 2) return coords?.[0] || [0, 0];
  const clamped = Math.max(0, Math.min(1, t));
  const exactIdx = clamped * (coords.length - 1);
  const i0 = Math.floor(exactIdx);
  const i1 = Math.min(coords.length - 1, i0 + 1);
  const f = exactIdx - i0;
  return [
    coords[i0][0] + (coords[i1][0] - coords[i0][0]) * f,
    coords[i0][1] + (coords[i1][1] - coords[i0][1]) * f
  ];
}

function formatEtaDuration(hoursFloat) {
  if (hoursFloat <= 0.05) return 'Arriving now';
  const totalMins = Math.round(hoursFloat * 60);
  const days = Math.floor(totalMins / (60 * 24));
  const hrs = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hrs}h left`;
  if (hrs > 0) return `${hrs}h ${mins}m left`;
  return `${mins}m left`;
}

async function lookupAndOpenTrackingDrawer(orderId, silentToast = false) {
  const cleanId = (orderId || '').trim().toUpperCase();
  if (!cleanId) {
    showToast('Enter a valid OrderGO tracking number.');
    return;
  }

  try {
    if (!silentToast) showToast(`Fetching live data for ${cleanId}...`);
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
    const distEl = document.getElementById('drawer-distance-badge');
    if (distEl && s.distance_km) {
      distEl.style.display = 'block';
      distEl.textContent = `Route Distance: ${Number(s.distance_km).toLocaleString()} km (${Number(s.distance_miles || Math.round(s.distance_km * 0.621371)).toLocaleString()} mi)`;
    } else if (distEl) {
      distEl.style.display = 'none';
    }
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

    // 4 & 6. Estimated Delivery Date/Time & Shipment Details
    const targetMs = parseEstMs(s.estimated_date);
    document.getElementById('drawer-est-date').textContent = formatEstDateDisplay(s.estimated_date);
    document.getElementById('drawer-weight-dim').textContent = `${s.weight} • ${s.dimensions}`;
    document.getElementById('drawer-service-type').textContent = s.service_type;

    const countdownEl = document.getElementById('drawer-est-countdown');
    const updateCountdownBadge = () => {
      if (!countdownEl) return;
      if (stepIdx >= 4) {
        countdownEl.style.display = 'inline-flex';
        countdownEl.textContent = 'Delivered';
      } else if (targetMs) {
        countdownEl.style.display = 'inline-flex';
        countdownEl.textContent = formatLiveCountdown(targetMs - Date.now());
      } else {
        countdownEl.style.display = 'none';
      }
    };
    updateCountdownBadge();

    // 5. Delivery Information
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

    // Render Large Map with Realistic Traced Route, Heading Orientation & Time-Based Movement
    ensureMap();
    stopLiveVehicleTimer();
    setTimeout(() => {
      if (!mapInstance || !routeLayerGroup) return;
      mapInstance.invalidateSize();
      routeLayerGroup.clearLayers();

      const origin = [s.origin_lat, s.origin_lng];
      const current = [s.current_lat, s.current_lng];
      const dest = [s.dest_lat, s.dest_lng];
      const fullRoute = Array.isArray(s.route_coords) && s.route_coords.length > 1 ? s.route_coords : [origin, current, dest];

      L.polyline(fullRoute, { color: 'rgba(249, 115, 22, 0.38)', weight: 4, dashArray: '6, 8' }).addTo(routeLayerGroup);

      L.circleMarker(origin, { radius: 7, color: '#7c3aed', fillColor: '#7c3aed', fillOpacity: 1 })
        .bindTooltip(`Origin: ${s.from_city}`)
        .addTo(routeLayerGroup);
      L.circleMarker(dest, { radius: 7, color: '#22c55e', fillColor: '#22c55e', fillOpacity: 1 })
        .bindTooltip(`Destination: ${s.to_city}`)
        .addTo(routeLayerGroup);

      const vehicle = getVehicleMeta(s.service_type);
      const startMs = s.updated_at
        ? new Date(s.updated_at).getTime()
        : s.created_at
          ? new Date(s.created_at).getTime()
          : Date.now();
      const baseFractions = [0.02, 0.14, 0.34, 0.68, 1.0];

      const computeLiveT = () => {
        if (stepIdx === 0) return 0.02;
        if (stepIdx >= 4) return 1.0;
        if (targetMs && targetMs > startMs) {
          const ratio = Math.max(0, Math.min(1, (Date.now() - startMs) / (targetMs - startMs)));
          const floor = baseFractions[stepIdx] ?? 0.14;
          return Math.min(1.0, floor + (1.0 - floor) * ratio);
        }
        return baseFractions[stepIdx] ?? 0.2;
      };

      let liveT = computeLiveT();
      let livePos = stepIdx >= 4 ? dest : interpolateRoute(fullRoute, liveT);
      let aheadPos = liveT >= 0.99 ? dest : interpolateRoute(fullRoute, Math.min(1, liveT + 0.025));

      const traveledLine = L.polyline([origin, livePos], { color: '#f97316', weight: 4.5 }).addTo(routeLayerGroup);
      const vehicleMarker = L.marker(livePos, {
        icon: buildVehicleDivIcon(vehicle, s.service_type, livePos, aheadPos)
      })
        .bindTooltip(`${vehicle.label} • ${s.status}`)
        .addTo(routeLayerGroup);

      const etaPill = document.getElementById('map-eta-pill');
      const updateEtaHud = () => {
        if (!etaPill) return;
        const remKm = stepIdx >= 4 ? 0 : Math.round(calcKmBetween(livePos, dest));
        const remMi = Math.round(remKm * 0.621371);
        const etaStr =
          stepIdx >= 4
            ? 'Delivered'
            : targetMs
              ? formatLiveCountdown(targetMs - Date.now())
              : formatEtaDuration(remKm / vehicle.speedKmh);
        etaPill.style.display = 'flex';
        etaPill.innerHTML = `<span>${vehicle.label}</span><span>•</span><span>${remKm.toLocaleString()} km (${remMi.toLocaleString()} mi) left</span><span>•</span><span style="color:#fdba74;">${etaStr}</span>`;
        updateCountdownBadge();
      };
      updateEtaHud();

      if (stepIdx >= 1 && stepIdx < 4) {
        let tickCount = 0;
        let arrivalSynced = false;
        liveMoveTimer = setInterval(() => {
          if (!document.getElementById('tracking-drawer').classList.contains('open')) {
            stopLiveVehicleTimer();
            return;
          }
          tickCount += 1;
          if (targetMs) {
            liveT = computeLiveT();
          } else {
            const nextCap = baseFractions[Math.min(4, stepIdx + 1)] ?? 0.95;
            liveT = Math.min(nextCap - 0.015, liveT + 0.0012);
          }
          livePos = interpolateRoute(fullRoute, liveT);
          aheadPos = liveT >= 0.99 ? dest : interpolateRoute(fullRoute, Math.min(1, liveT + 0.025));

          vehicleMarker.setLatLng(livePos);
          vehicleMarker.setIcon(buildVehicleDivIcon(vehicle, s.service_type, livePos, aheadPos));
          const sliceIdx = Math.max(1, Math.floor(liveT * fullRoute.length));
          traveledLine.setLatLngs([...fullRoute.slice(0, sliceIdx), livePos]);
          updateEtaHud();

          if (tickCount % 4 === 0) {
            playRadarPing(false);
          }

          if (targetMs && Date.now() >= targetMs && !arrivalSynced) {
            arrivalSynced = true;
            stopLiveVehicleTimer();
            playRadarPing(true);
            showToast(`${s.id} has arrived at ${s.to_city}!`);
            setTimeout(() => lookupAndOpenTrackingDrawer(s.id, true), 600);
          }
        }, 1000);
      }

      mapInstance.fitBounds(L.latLngBounds([origin, livePos, dest]), { padding: [46, 46] });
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
      const obPlaceholder = document.getElementById('onboard-avatar-placeholder');
      if (obPlaceholder) obPlaceholder.style.display = 'none';
      const obPrev = document.getElementById('onboard-avatar-preview');
      obPrev.src = currentUser.avatar_url;
      obPrev.style.display = 'block';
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
            <div><span class="card-meta-lbl">Estimated Arrival</span><span class="card-meta-val">${formatEstDateDisplay(s.estimated_date)}</span></div>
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

const STORAGE_READ_COUNT_KEY = 'ordergo_read_agent_msgs_v3';
let knownAgentMsgs = 0;

function isChatCurrentlyOpen() {
  const modalOpen = document.getElementById('chat-modal')?.classList.contains('open');
  const tabChatActive =
    document.getElementById('account-shell')?.classList.contains('active') &&
    document.getElementById('tab-chat')?.classList.contains('active');
  return Boolean(modalOpen || tabChatActive);
}

function updateUnreadBadge() {
  const dot = document.getElementById('chat-unread-dot');
  if (!dot) return;
  const readCount = parseInt(localStorage.getItem(STORAGE_READ_COUNT_KEY) || '0', 10);
  const unread = Math.max(0, knownAgentMsgs - readCount);
  if (unread > 0 && !isChatCurrentlyOpen()) {
    dot.textContent = unread > 9 ? '9+' : String(unread);
    dot.style.display = 'grid';
  } else {
    dot.style.display = 'none';
  }
}

function markChatRead() {
  localStorage.setItem(STORAGE_READ_COUNT_KEY, String(knownAgentMsgs));
  const dot = document.getElementById('chat-unread-dot');
  if (dot) dot.style.display = 'none';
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
    const list = data.messages || [];
    knownAgentMsgs = list.filter(m => m.sender === 'agent').length;
    list.forEach(m => {
      appendChatMessageToUI(m.sender, m.sender === 'agent' ? `${m.sender_label}: ${m.body}` : m.body);
    });
    if (isChatCurrentlyOpen()) markChatRead();
    else updateUnreadBadge();
  } catch {
    // ignore
  }
}

function connectSupportStream() {
  if (!authToken || sseSource) return;
  sseSource = new EventSource(`/api/support/stream?token=${encodeURIComponent(authToken)}`);
  sseSource.onmessage = event => {
    const msg = JSON.parse(event.data);
    knownAgentMsgs += 1;
    appendChatMessageToUI('agent', `${msg.sender_label}: ${msg.body}`);
    if (isChatCurrentlyOpen()) markChatRead();
    else updateUnreadBadge();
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
    stopLiveVehicleTimer();
    document.getElementById('tracking-drawer').classList.remove('open');
  });
  document.getElementById('tracking-drawer').addEventListener('click', e => {
    if (e.target.id === 'tracking-drawer') {
      stopLiveVehicleTimer();
      e.currentTarget.classList.remove('open');
    }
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
    const submitBtn = document.getElementById('auth-submit-btn');
    const prevText = submitBtn.textContent;
    const email = document.getElementById('auth-email').value.trim().toLowerCase();
    const password = document.getElementById('auth-password').value;

    submitBtn.disabled = true;
    submitBtn.textContent = mode === 'signup' ? 'Creating Account...' : 'Signing In...';

    try {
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
    } catch {
      showToast('Network error — please try again.');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = prevText;
    }
  });

  // Email Code Verification (Never shown on page)
  document.getElementById('verify-form').addEventListener('submit', async e => {
    e.preventDefault();
    const code = document.getElementById('verify-code-input').value.trim().toUpperCase();
    const btn = e.currentTarget.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Verifying...';
    try {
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

      // Open Glassic Profile Picture Onboarding
      document.getElementById('onboarding-modal').classList.add('open');
      showToast('Email verified! Upload your profile picture.');
    } catch {
      showToast('Verification failed — please retry.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Verify Email & Continue';
    }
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

  // Glassic Profile Picture Onboarding (Auto-Compressed 256x256)
  document.getElementById('onboard-file-input').addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    pendingAvatarDataUrl = await compressImageToDataUrl(file, 256, 0.82);
    const placeholder = document.getElementById('onboard-avatar-placeholder');
    if (placeholder) placeholder.style.display = 'none';
    const prev = document.getElementById('onboard-avatar-preview');
    prev.src = pendingAvatarDataUrl;
    prev.style.display = 'block';
  });

  const finishOnboarding = async savePhoto => {
    if (savePhoto && pendingAvatarDataUrl) {
      try {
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
      } catch {
        // continue into account even if photo upload fails
      }
    }
    document.getElementById('onboarding-modal').classList.remove('open');
    updateUIForSession();
    setWorkspaceMode(true);
    showToast('Welcome to your OrderGO Account!');
  };

  document.getElementById('onboarding-form').addEventListener('submit', e => {
    e.preventDefault();
    finishOnboarding(true);
  });

  document.getElementById('btn-skip-onboarding')?.addEventListener('click', () => finishOnboarding(false));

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
      if (target === 'chat') markChatRead();
    });
  });

  // Support Chat Triggers
  const openChatModal = () => {
    requireSignedInForChat(() => {
      document.getElementById('chat-active-order-tag').textContent = activeOrderId || 'General';
      markChatRead();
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

  const soundBtn = document.getElementById('btn-map-sound');
  if (soundBtn) {
    soundBtn.classList.toggle('active', mapSoundEnabled);
    soundBtn.textContent = mapSoundEnabled ? 'Ping: On' : 'Ping: Off';
    soundBtn.addEventListener('click', () => {
      mapSoundEnabled = !mapSoundEnabled;
      localStorage.setItem('ordergo_map_sound_v1', mapSoundEnabled ? 'on' : 'off');
      soundBtn.classList.toggle('active', mapSoundEnabled);
      soundBtn.textContent = mapSoundEnabled ? 'Ping: On' : 'Ping: Off';
      if (mapSoundEnabled) playRadarPing(false);
    });
  }

  const deepTrack = new URLSearchParams(window.location.search).get('track');
  if (deepTrack && deepTrack.trim()) {
    const heroInp = document.getElementById('hero-track-input');
    if (heroInp) heroInp.value = deepTrack.trim().toUpperCase();
    lookupAndOpenTrackingDrawer(deepTrack.trim());
  }
});

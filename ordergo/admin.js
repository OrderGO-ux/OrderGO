// OrderGO Admin / Agent Pro Dispatch Controller
const ADMIN_THEME_STORAGE = 'ordergo_theme_mode_v3';
const ADMIN_STEPS_5 = ['Label Created', 'Shipment Received', 'In Transit', 'Out for Delivery', 'Delivered'];

let adminKey = sessionStorage.getItem('ordergo_admin_key') || '';
let adminThemeMode = localStorage.getItem(ADMIN_THEME_STORAGE) || 'auto';
let adminShipments = [];
let selectedStatus = 'Label Created';
let uploadedAgentAvatar = null;
let adminMap = null;
let adminTileLayer = null;
let adminRouteLayer = null;
let adminGeoConfig = null;
let adminMoveTimer = null;

function resolveAdminTheme(mode) {
  if (mode === 'light' || mode === 'dark') return mode;
  const hour = new Date().getHours();
  return hour >= 6 && hour < 18 ? 'light' : 'dark';
}

function updateAdminMapTiles(resolvedTheme) {
  if (!adminMap) return;
  const theme = resolvedTheme || resolveAdminTheme(adminThemeMode);
  const defaultStreet = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';

  let url = defaultStreet;
  let invert = theme === 'dark';

  if (adminGeoConfig) {
    if (theme === 'dark') {
      url = adminGeoConfig.tileUrlDark || defaultStreet;
      invert = Boolean(adminGeoConfig.invertDark);
    } else {
      url = adminGeoConfig.tileUrlLight || defaultStreet;
      invert = false;
    }
  }

  document.documentElement.setAttribute('data-map-invert', invert ? 'true' : 'false');
  if (adminTileLayer) adminMap.removeLayer(adminTileLayer);
  adminTileLayer = L.tileLayer(url, { maxZoom: 19 }).addTo(adminMap);
}

function applyAdminTheme(mode) {
  adminThemeMode = mode;
  localStorage.setItem(ADMIN_THEME_STORAGE, mode);
  const resolved = resolveAdminTheme(mode);
  document.documentElement.setAttribute('data-theme', resolved);

  const logoEl = document.getElementById('admin-logo-img');
  if (logoEl) {
    logoEl.src = resolved === 'light' ? 'assets/logo-ordergo-light.png' : 'assets/logo-ordergo.png';
  }

  const iconEl = document.getElementById('admin-theme-icon');
  if (iconEl) {
    iconEl.innerHTML =
      resolved === 'light'
        ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'
        : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>';
  }

  updateAdminMapTiles(resolved);
}

function cycleAdminTheme() {
  const current = resolveAdminTheme(adminThemeMode);
  const next = current === 'dark' ? 'light' : 'dark';
  applyAdminTheme(next);
  showAdminToast(`Admin theme: ${next === 'dark' ? 'Dark' : 'Light'} Mode`);
}

function showAdminToast(msg) {
  const el = document.getElementById('toast-banner');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3400);
}

function switchAdminMobileTab(panelName) {
  document.querySelectorAll('.admin-seg-btn[data-mobile-panel]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mobilePanel === panelName);
  });
  document.getElementById('panel-control')?.classList.toggle('mobile-active', panelName === 'control');
  document.getElementById('panel-create')?.classList.toggle('mobile-active', panelName === 'create');
  if (panelName === 'control') {
    setTimeout(() => adminMap?.invalidateSize(), 120);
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

function toLocalDatetimeInput(msOrStr) {
  const ms = typeof msOrStr === 'number' ? msOrStr : parseEstMs(msOrStr);
  if (!ms) return '';
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(val) {
  if (!val) return '';
  const d = new Date(val);
  return Number.isFinite(d.getTime()) ? d.toISOString() : val;
}

function formatCountdownMs(diffMs) {
  if (diffMs <= 0) return 'Arrived';
  const sec = Math.floor(diffMs / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = n => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}h ${pad(m)}m`;
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function stopAdminMoveTimer() {
  if (adminMoveTimer) {
    clearInterval(adminMoveTimer);
    adminMoveTimer = null;
  }
}

function initAdminMap() {
  if (typeof L === 'undefined') return;
  if (!adminMap) {
    adminMap = L.map('admin-map', { zoomControl: true, attributionControl: false }).setView([36, -15], 2);
    adminRouteLayer = L.layerGroup().addTo(adminMap);
    updateAdminMapTiles(resolveAdminTheme(adminThemeMode));

    fetch('/api/geo/config')
      .then(r => r.json())
      .then(cfg => {
        adminGeoConfig = cfg;
        updateAdminMapTiles(resolveAdminTheme(adminThemeMode));
      })
      .catch(() => {});
  }
  setTimeout(() => adminMap?.invalidateSize(), 180);
}

function calcHaversineKm(p1, p2) {
  const toRad = d => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(p2[0] - p1[0]);
  const dLng = toRad(p2[1] - p1[1]);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(p1[0])) * Math.cos(toRad(p2[0])) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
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

function calcHeadingTransform(serviceType = '', fromPt, toPt) {
  const s = serviceType.toLowerCase();
  const midLat = ((fromPt[0] + toPt[0]) / 2) * (Math.PI / 180);
  const dx = (toPt[1] - fromPt[1]) * Math.max(0.25, Math.cos(midLat));
  const dy = toPt[0] - fromPt[0];
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return '';

  // Screen clockwise angle from North (Up = 0deg, East = 90deg, South = 180deg, West = -90deg)
  const bearingDeg = (Math.atan2(dx, dy) * 180) / Math.PI;

  if (!s.includes('ocean') && !s.includes('ship') && !s.includes('sea') && !s.includes('ground') && !s.includes('truck') && !s.includes('road')) {
    // Plane SVG natively points NE (+45deg clockwise from North)
    return `rotate(${Math.round(bearingDeg - 45)}deg)`;
  }

  // Truck & Ship SVGs naturally face East (Right). Flip horizontally if moving West (dx < 0)
  const flip = dx < 0 ? 'scaleX(-1) ' : '';
  const tilt = dx >= 0 ? Math.max(-22, Math.min(22, -dy * 1.4)) : Math.max(-22, Math.min(22, dy * 1.4));
  return `${flip}rotate(${Math.round(tilt)}deg)`;
}

function getAdminVehicleMeta(serviceType = '') {
  const s = serviceType.toLowerCase();
  if (s.includes('ocean') || s.includes('ship') || s.includes('sea')) {
    return {
      label: 'Ocean Ship',
      svg: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/><path d="M12 10v4"/></svg>`
    };
  }
  if (s.includes('ground') || s.includes('truck') || s.includes('road')) {
    return {
      label: 'Express Truck',
      svg: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>`
    };
  }
  return {
    label: 'Air Express',
    svg: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>`
  };
}

function buildAdminVehicleDivIcon(serviceType, fromPt, toPt) {
  const meta = getAdminVehicleMeta(serviceType);
  const tfm = calcHeadingTransform(serviceType, fromPt, toPt);
  return L.divIcon({
    className: '',
    html: `<div class="live-vehicle-pin"><div class="vehicle-rotator" style="transform:${tfm};">${meta.svg}</div></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });
}

function drawPointsOnAdminMap({
  origin,
  current,
  dest,
  routeCoords,
  originLabel,
  currentLabel,
  destLabel,
  distanceKm,
  routeMode,
  serviceType,
  shipment
}) {
  initAdminMap();
  stopAdminMoveTimer();
  if (!adminMap || !adminRouteLayer) return;
  adminRouteLayer.clearLayers();

  const svc = serviceType || document.getElementById('c-service')?.value || 'OrderGO Air Express';
  const fullRoute = Array.isArray(routeCoords) && routeCoords.length > 1 ? routeCoords : [origin, current, dest];

  L.polyline(fullRoute, { color: 'rgba(249, 115, 22, 0.38)', weight: 4, dashArray: '6, 8' }).addTo(adminRouteLayer);

  L.circleMarker(origin, { radius: 7, color: '#a855f7', fillColor: '#a855f7', fillOpacity: 1 })
    .bindTooltip(originLabel || 'Origin')
    .addTo(adminRouteLayer);
  L.circleMarker(dest, { radius: 7, color: '#22c55e', fillColor: '#22c55e', fillOpacity: 1 })
    .bindTooltip(destLabel || 'Destination')
    .addTo(adminRouteLayer);

  const stepIdx = shipment ? Math.max(0, ADMIN_STEPS_5.indexOf(shipment.status)) : 0;
  const startMs = shipment?.updated_at
    ? new Date(shipment.updated_at).getTime()
    : shipment?.created_at
      ? new Date(shipment.created_at).getTime()
      : Date.now();
  const targetMs = shipment ? parseEstMs(shipment.estimated_date) : null;

  const computeLiveT = () => {
    if (!shipment || stepIdx === 0) return 0.02;
    if (stepIdx >= 4) return 1.0;
    if (targetMs && targetMs > startMs) {
      const ratio = Math.max(0, Math.min(1, (Date.now() - startMs) / (targetMs - startMs)));
      const floor = [0.02, 0.12, 0.3, 0.65, 1.0][stepIdx] || 0.15;
      return Math.min(1.0, floor + (1.0 - floor) * ratio);
    }
    return [0.02, 0.25, 0.55, 0.84, 1.0][stepIdx] || 0.2;
  };

  let liveT = shipment ? computeLiveT() : 0.02;
  let livePos = shipment ? (stepIdx >= 4 ? dest : interpolateRoute(fullRoute, liveT)) : current;
  let aheadPos = liveT >= 0.99 ? dest : interpolateRoute(fullRoute, Math.min(1, liveT + 0.02));

  const traveledLine = L.polyline([origin, livePos], { color: '#f97316', weight: 4.5 }).addTo(adminRouteLayer);
  const vehicleMarker = L.marker(livePos, { icon: buildAdminVehicleDivIcon(svc, livePos, aheadPos) })
    .bindTooltip(currentLabel || 'Current Checkpoint')
    .addTo(adminRouteLayer);

  const km = distanceKm || calcHaversineKm(origin, dest);
  const mi = Math.round(km * 0.621371);
  document.getElementById('admin-distance-badge').textContent = `Distance: ${km.toLocaleString()} km (${mi.toLocaleString()} mi)`;
  if (routeMode) document.getElementById('admin-route-mode').textContent = routeMode;

  const hud = document.getElementById('admin-map-eta-pill');
  const updateHud = () => {
    if (!hud) return;
    if (!shipment) {
      hud.style.display = 'none';
      return;
    }
    const remKm = stepIdx >= 4 ? 0 : calcHaversineKm(livePos, dest);
    const meta = getAdminVehicleMeta(svc);
    const leftText = stepIdx >= 4 ? 'Delivered' : targetMs ? formatCountdownMs(targetMs - Date.now()) : shipment.status;
    hud.style.display = 'flex';
    hud.innerHTML = `<span>${meta.label}</span><span>•</span><span>${remKm.toLocaleString()} km left</span><span>•</span><span style="color:#fdba74;">${leftText}</span>`;
  };
  updateHud();

  if (shipment && stepIdx >= 1 && stepIdx < 4) {
    adminMoveTimer = setInterval(() => {
      if (targetMs) {
        liveT = computeLiveT();
      } else {
        liveT = Math.min(0.95, liveT + 0.0015);
      }
      livePos = interpolateRoute(fullRoute, liveT);
      aheadPos = liveT >= 0.99 ? dest : interpolateRoute(fullRoute, Math.min(1, liveT + 0.02));
      vehicleMarker.setLatLng(livePos);
      vehicleMarker.setIcon(buildAdminVehicleDivIcon(svc, livePos, aheadPos));
      const sliceIdx = Math.max(1, Math.floor(liveT * fullRoute.length));
      traveledLine.setLatLngs([...fullRoute.slice(0, sliceIdx), livePos]);
      updateHud();

      if (targetMs && Date.now() >= targetMs) {
        stopAdminMoveTimer();
        fetchAdminShipments(shipment.id);
      }
    }, 1000);
  }

  adminMap.fitBounds(L.latLngBounds([origin, livePos, dest]), { padding: [36, 36] });
  setTimeout(() => adminMap.invalidateSize(), 120);
}

function drawAdminRoute(shipment) {
  if (!shipment) return;
  drawPointsOnAdminMap({
    origin: [shipment.origin_lat, shipment.origin_lng],
    current: [shipment.current_lat, shipment.current_lng],
    dest: [shipment.dest_lat, shipment.dest_lng],
    routeCoords: shipment.route_coords,
    originLabel: `Origin: ${shipment.from_city}`,
    currentLabel: `Current: ${shipment.current_city || shipment.from_city} (${shipment.status})`,
    destLabel: `Destination: ${shipment.to_city}`,
    distanceKm: shipment.distance_km,
    serviceType: shipment.service_type,
    shipment
  });
}

function updateAdminKpis() {
  const total = adminShipments.length;
  const transit = adminShipments.filter(s => s.status === 'In Transit' || s.status === 'Shipment Received').length;
  const out = adminShipments.filter(s => s.status === 'Out for Delivery').length;
  const delivered = adminShipments.filter(s => s.status === 'Delivered').length;

  document.getElementById('kpi-total').textContent = String(total);
  document.getElementById('kpi-transit').textContent = String(transit);
  document.getElementById('kpi-out').textContent = String(out);
  document.getElementById('kpi-delivered').textContent = String(delivered);
}

function renderOrderSelectOptions(preferredId) {
  const select = document.getElementById('e-select-order');
  const query = (document.getElementById('e-search-order')?.value || '').trim().toLowerCase();
  const filtered = adminShipments.filter(s => {
    if (!query) return true;
    const hay = `${s.id} ${s.status} ${s.from_city} ${s.to_city} ${s.owner_email || ''}`.toLowerCase();
    return hay.includes(query);
  });

  if (!filtered.length) {
    select.innerHTML = adminShipments.length
      ? '<option value="">No matching shipments</option>'
      : '<option value="">No shipments created yet (+ New Tracking)</option>';
    document.getElementById('selected-order-banner').style.display = 'none';
    return;
  }

  select.innerHTML = filtered
    .map(s => `<option value="${s.id}">${s.id} • ${s.status} (${s.from_city} → ${s.to_city})</option>`)
    .join('');

  if (preferredId && filtered.some(s => s.id === preferredId)) {
    select.value = preferredId;
  }
  populateEditorFromSelected();
}

async function fetchAdminShipments(preferredId) {
  const res = await fetch('/api/admin/shipments', { headers: { 'x-admin-key': adminKey } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load shipments');
  adminShipments = data.shipments || [];
  updateAdminKpis();
  renderOrderSelectOptions(preferredId);
}

function populateEditorFromSelected() {
  const id = document.getElementById('e-select-order').value;
  const s = adminShipments.find(x => x.id === id);
  const banner = document.getElementById('selected-order-banner');

  if (!s) {
    if (banner) banner.style.display = 'none';
    return;
  }

  if (banner) {
    banner.style.display = 'flex';
    document.getElementById('banner-order-id').textContent = `${s.id} • ${s.status}`;
    document.getElementById('banner-order-route').textContent = `${s.from_city}, ${s.from_country} → ${s.to_city}, ${s.to_country} • ${s.service_type || 'Air Express'}`;
  }

  selectedStatus = s.status;
  document.querySelectorAll('#e-milestone-pills .milestone-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.status === selectedStatus);
  });

  // Sync checkpoint Country + Flag + City to actual shipment location
  const curCountryEl = document.getElementById('e-cur-country');
  curCountryEl?._setGeoValue?.(s.current_country || s.from_country, s.current_city || s.from_city);

  document.getElementById('e-cur-addr').value = s.current_address || s.from_address || '';
  document.getElementById('e-issue-note').value = s.issue_note || '';
  document.getElementById('e-est-date').value = toLocalDatetimeInput(s.estimated_date) || '';
  drawAdminRoute(s);
}

async function unlockAdmin(key) {
  const res = await fetch('/api/admin/verify-key', {
    method: 'POST',
    headers: { 'x-admin-key': key }
  });
  if (!res.ok) {
    showAdminToast('Invalid Admin Access Key');
    return;
  }
  adminKey = key;
  sessionStorage.setItem('ordergo_admin_key', key);
  document.getElementById('admin-gate-card').style.display = 'none';
  document.getElementById('admin-workspace').style.display = 'block';
  document.getElementById('btn-admin-lock').style.display = 'inline-flex';
  initAdminMap();
  await fetchAdminShipments();
}

document.addEventListener('DOMContentLoaded', () => {
  applyAdminTheme(adminThemeMode);
  document.getElementById('btn-admin-theme')?.addEventListener('click', cycleAdminTheme);

  const keyInp = document.getElementById('admin-key-input');
  document.getElementById('btn-toggle-key-vis')?.addEventListener('click', () => {
    if (!keyInp) return;
    keyInp.type = keyInp.type === 'password' ? 'text' : 'password';
  });

  document.getElementById('btn-admin-lock')?.addEventListener('click', () => {
    stopAdminMoveTimer();
    sessionStorage.removeItem('ordergo_admin_key');
    adminKey = '';
    document.getElementById('admin-workspace').style.display = 'none';
    document.getElementById('admin-gate-card').style.display = 'block';
    document.getElementById('btn-admin-lock').style.display = 'none';
    if (keyInp) keyInp.value = '';
    showAdminToast('Dispatch console locked');
  });

  document.querySelectorAll('.admin-seg-btn[data-mobile-panel]').forEach(btn => {
    btn.addEventListener('click', () => switchAdminMobileTab(btn.dataset.mobilePanel));
  });

  // Quick ETA preset chips
  document.querySelectorAll('.eta-preset-chip[data-eta-target]').forEach(chip => {
    chip.addEventListener('click', () => {
      const targetEl = document.getElementById(chip.dataset.etaTarget);
      const mins = Number(chip.dataset.etaMins || 60);
      if (targetEl) {
        targetEl.value = toLocalDatetimeInput(Date.now() + mins * 60000);
        showAdminToast(`Arrival set to +${mins >= 1440 ? `${mins / 1440}d` : mins >= 60 ? `${mins / 60}h` : `${mins}m`}`);
      }
    });
  });

  const genId = () => `ORD-${Math.floor(100000000 + Math.random() * 900000000)}`;
  document.getElementById('c-id').value = genId();
  document.getElementById('btn-admin-new-id').addEventListener('click', () => {
    document.getElementById('c-id').value = genId();
  });

  // Default Create Estimated Arrival (+2 days from now with exact time)
  const estEl = document.getElementById('c-est-date');
  if (estEl && !estEl.value) {
    estEl.value = toLocalDatetimeInput(Date.now() + 2 * 86400000);
  }

  window.OrderGOGeo.populateCountryCityPair(
    document.getElementById('c-from-country'),
    document.getElementById('c-from-city'),
    document.getElementById('c-from-flag'),
    'United States'
  );
  window.OrderGOGeo.populateCountryCityPair(
    document.getElementById('c-to-country'),
    document.getElementById('c-to-city'),
    document.getElementById('c-to-flag'),
    'United Kingdom'
  );
  window.OrderGOGeo.populateCountryCityPair(
    document.getElementById('e-cur-country'),
    document.getElementById('e-cur-city'),
    document.getElementById('e-cur-flag'),
    'United States'
  );

  // Delivery Agent Image Upload Preview
  const resetAgentAvatar = () => {
    uploadedAgentAvatar = null;
    document.getElementById('c-agent-file').value = '';
    document.getElementById('c-agent-placeholder').style.display = 'grid';
    const prevImg = document.getElementById('c-agent-preview');
    prevImg.src = '';
    prevImg.style.display = 'none';
    document.getElementById('btn-clear-agent-photo').style.display = 'none';
  };
  document.getElementById('btn-clear-agent-photo')?.addEventListener('click', resetAgentAvatar);

  document.getElementById('c-agent-file').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 256 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        uploadedAgentAvatar = canvas.toDataURL('image/jpeg', 0.82);
        document.getElementById('c-agent-placeholder').style.display = 'none';
        const prevImg = document.getElementById('c-agent-preview');
        prevImg.src = uploadedAgentAvatar;
        prevImg.style.display = 'block';
        document.getElementById('btn-clear-agent-photo').style.display = 'inline-flex';
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  if (adminKey) unlockAdmin(adminKey);

  document.getElementById('admin-login-form').addEventListener('submit', e => {
    e.preventDefault();
    unlockAdmin(document.getElementById('admin-key-input').value.trim());
  });

  document.getElementById('e-search-order')?.addEventListener('input', () => renderOrderSelectOptions());
  document.getElementById('e-select-order').addEventListener('change', populateEditorFromSelected);
  document.getElementById('btn-refresh-list').addEventListener('click', () => fetchAdminShipments(document.getElementById('e-select-order').value));

  document.getElementById('btn-copy-track-link')?.addEventListener('click', async () => {
    const id = document.getElementById('e-select-order').value;
    if (!id) return;
    const url = `${window.location.origin}/?track=${encodeURIComponent(id)}`;
    try {
      await navigator.clipboard.writeText(url);
      showAdminToast(`Copied tracking link for ${id}`);
    } catch {
      showAdminToast(url);
    }
  });

  document.querySelectorAll('#e-milestone-pills .milestone-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedStatus = btn.dataset.status;
      document.querySelectorAll('#e-milestone-pills .milestone-btn').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  // Preview Route & Calculate Distance on Map
  document.getElementById('btn-preview-route').addEventListener('click', async () => {
    const btn = document.getElementById('btn-preview-route');
    btn.disabled = true;
    btn.textContent = 'Calculating...';
    try {
      const res = await fetch('/api/geo/preview-route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from_country: document.getElementById('c-from-country').value,
          from_city: document.getElementById('c-from-city').value,
          from_address: document.getElementById('c-from-addr').value.trim(),
          to_country: document.getElementById('c-to-country').value,
          to_city: document.getElementById('c-to-city').value,
          to_address: document.getElementById('c-to-addr').value.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showAdminToast(data.error || 'Could not calculate route.');
        return;
      }
      switchAdminMobileTab('control');
      drawPointsOnAdminMap({
        origin: data.originPt,
        current: data.currentPt,
        dest: data.destPt,
        routeCoords: data.route_coords,
        originLabel: `Origin: ${document.getElementById('c-from-city').value}`,
        currentLabel: 'Dispatch Hub',
        destLabel: `Destination: ${document.getElementById('c-to-city').value}`,
        distanceKm: data.distance_km,
        routeMode: data.route_mode,
        serviceType: document.getElementById('c-service').value
      });
      showAdminToast(`Route traced: ${data.distance_km.toLocaleString()} km (${data.distance_miles.toLocaleString()} mi)`);
    } catch {
      showAdminToast('Route calculation failed — check network.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Preview Route & Distance';
    }
  });

  // Create Shipment
  document.getElementById('admin-create-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = document.getElementById('btn-create-shipment');
    btn.disabled = true;
    btn.textContent = 'Tracing & Saving...';
    try {
      const payload = {
        id: document.getElementById('c-id').value.trim().toUpperCase(),
        owner_email: document.getElementById('c-owner-email').value.trim(),
        status: 'Label Created',
        from_country: document.getElementById('c-from-country').value,
        from_city: document.getElementById('c-from-city').value,
        from_address: document.getElementById('c-from-addr').value.trim(),
        to_country: document.getElementById('c-to-country').value,
        to_city: document.getElementById('c-to-city').value,
        to_address: document.getElementById('c-to-addr').value.trim(),
        weight: document.getElementById('c-weight').value.trim(),
        dimensions: document.getElementById('c-dimensions').value.trim(),
        service_type: document.getElementById('c-service').value,
        estimated_date: localInputToIso(document.getElementById('c-est-date').value),
        partner_name: document.getElementById('c-agent-name').value.trim(),
        partner_phone: document.getElementById('c-agent-phone').value.trim(),
        partner_avatar: uploadedAgentAvatar
      };

      const res = await fetch('/api/admin/shipments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-key': adminKey },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showAdminToast(data.error || 'Could not create shipment');
        return;
      }
      showAdminToast(`Created ${data.shipment.id} • ${data.shipment.distance_km.toLocaleString()} km!`);
      document.getElementById('c-id').value = genId();
      switchAdminMobileTab('control');
      await fetchAdminShipments(data.shipment.id);
    } catch {
      showAdminToast('Error creating shipment — check server logs.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Generate & Save';
    }
  });

  // Update Progress, Arrival Schedule & Map Route
  document.getElementById('admin-edit-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = document.getElementById('e-select-order').value;
    if (!id) {
      showAdminToast('Create a shipment first (+ New Tracking), then select it here!');
      return;
    }
    const btn = document.getElementById('btn-save-progress');
    btn.disabled = true;
    btn.textContent = 'Updating Map...';
    try {
      const estInput = document.getElementById('e-est-date').value;
      const payload = {
        status: selectedStatus,
        estimated_date: estInput ? localInputToIso(estInput) : undefined,
        current_country: document.getElementById('e-cur-country').value,
        current_city: document.getElementById('e-cur-city').value,
        current_address: document.getElementById('e-cur-addr').value.trim(),
        scan_note: document.getElementById('e-scan-note').value.trim(),
        issue_note: document.getElementById('e-issue-note').value.trim(),
        notify_email: document.getElementById('e-notify-email').checked
      };

      const res = await fetch(`/api/admin/shipments/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-admin-key': adminKey },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showAdminToast(data.error || 'Update failed');
        return;
      }
      showAdminToast(`Updated ${id} → ${selectedStatus}`);
      await fetchAdminShipments(id);
    } catch {
      showAdminToast('Failed to save progress.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Progress & Update Map';
    }
  });
});

// OrderGO Admin / Agent Dispatch Controller
let adminKey = sessionStorage.getItem('ordergo_admin_key') || '';
let adminShipments = [];
let selectedStatus = 'Label Created';
let uploadedAgentAvatar = null;
let adminMap = null;
let adminRouteLayer = null;

function showAdminToast(msg) {
  const el = document.getElementById('toast-banner');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3400);
}

function initAdminMap() {
  if (typeof L === 'undefined') return;
  if (!adminMap) {
    adminMap = L.map('admin-map', { zoomControl: true, attributionControl: false }).setView([36, -15], 2);
    let tileLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19 }
    ).addTo(adminMap);
    document.documentElement.setAttribute('data-map-invert', 'true');
    adminRouteLayer = L.layerGroup().addTo(adminMap);

    fetch('/api/geo/config')
      .then(r => r.json())
      .then(cfg => {
        if (cfg?.tileUrlDark) {
          document.documentElement.setAttribute('data-map-invert', cfg.invertDark ? 'true' : 'false');
          adminMap.removeLayer(tileLayer);
          tileLayer = L.tileLayer(cfg.tileUrlDark, { maxZoom: 19 }).addTo(adminMap);
        }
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

function drawPointsOnAdminMap({ origin, current, dest, routeCoords, originLabel, currentLabel, destLabel, distanceKm, routeMode }) {
  initAdminMap();
  if (!adminMap || !adminRouteLayer) return;
  adminRouteLayer.clearLayers();

  if (Array.isArray(routeCoords) && routeCoords.length > 1) {
    L.polyline(routeCoords, { color: '#f97316', weight: 4.5 }).addTo(adminRouteLayer);
  } else {
    L.polyline([origin, current, dest], { color: '#f97316', weight: 4, dashArray: '6, 8' }).addTo(adminRouteLayer);
  }

  L.circleMarker(origin, { radius: 7, color: '#a855f7', fillColor: '#a855f7', fillOpacity: 1 })
    .bindTooltip(originLabel || 'Origin')
    .addTo(adminRouteLayer);
  L.circleMarker(dest, { radius: 7, color: '#22c55e', fillColor: '#22c55e', fillOpacity: 1 })
    .bindTooltip(destLabel || 'Destination')
    .addTo(adminRouteLayer);
  L.circleMarker(current, { radius: 8, color: '#ffffff', fillColor: '#f97316', fillOpacity: 1 })
    .bindTooltip(currentLabel || 'Current Checkpoint')
    .addTo(adminRouteLayer);

  const km = distanceKm || calcHaversineKm(origin, dest);
  const mi = Math.round(km * 0.621371);
  document.getElementById('admin-distance-badge').textContent = `Distance: ${km.toLocaleString()} km (${mi.toLocaleString()} mi)`;
  if (routeMode) document.getElementById('admin-route-mode').textContent = routeMode;

  adminMap.fitBounds(L.latLngBounds([origin, current, dest]), { padding: [38, 38] });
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
    distanceKm: shipment.distance_km
  });
}

async function fetchAdminShipments() {
  const res = await fetch('/api/admin/shipments', { headers: { 'x-admin-key': adminKey } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load shipments');
  adminShipments = data.shipments || [];

  const select = document.getElementById('e-select-order');
  if (!adminShipments.length) {
    select.innerHTML = '<option value="">No shipments created yet (Create one on the left)</option>';
    return;
  }
  select.innerHTML = adminShipments
    .map(s => `<option value="${s.id}">${s.id} • ${s.status} (${s.from_city} → ${s.to_city})</option>`)
    .join('');
  populateEditorFromSelected();
}

function populateEditorFromSelected() {
  const id = document.getElementById('e-select-order').value;
  const s = adminShipments.find(x => x.id === id);
  if (!s) return;

  selectedStatus = s.status;
  document.querySelectorAll('#e-milestone-pills .milestone-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.status === selectedStatus);
  });
  document.getElementById('e-cur-addr').value = s.current_address || s.from_address || '';
  document.getElementById('e-issue-note').value = s.issue_note || '';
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
  initAdminMap();
  await fetchAdminShipments();
}

document.addEventListener('DOMContentLoaded', () => {
  const genId = () => `ORD-${Math.floor(100000000 + Math.random() * 900000000)}`;
  document.getElementById('c-id').value = genId();
  document.getElementById('btn-admin-new-id').addEventListener('click', () => {
    document.getElementById('c-id').value = genId();
  });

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

  // Delivery Agent Image Upload Preview (Neutral icon until upload)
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

  document.getElementById('e-select-order').addEventListener('change', populateEditorFromSelected);
  document.getElementById('btn-refresh-list').addEventListener('click', fetchAdminShipments);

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
      drawPointsOnAdminMap({
        origin: data.originPt,
        current: data.currentPt,
        dest: data.destPt,
        routeCoords: data.route_coords,
        originLabel: `Origin: ${document.getElementById('c-from-city').value}`,
        currentLabel: 'Dispatch Hub',
        destLabel: `Destination: ${document.getElementById('c-to-city').value}`,
        distanceKm: data.distance_km,
        routeMode: data.route_mode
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
        estimated_date: document.getElementById('c-est-date').value,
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
      await fetchAdminShipments();
      document.getElementById('e-select-order').value = data.shipment.id;
      populateEditorFromSelected();
    } catch {
      showAdminToast('Error creating shipment — check server logs.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Generate & Save';
    }
  });

  // Update Progress & Map Route
  document.getElementById('admin-edit-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = document.getElementById('e-select-order').value;
    if (!id) {
      showAdminToast('Create a shipment on the left first, then select it here!');
      return;
    }
    const btn = document.getElementById('btn-save-progress');
    btn.disabled = true;
    btn.textContent = 'Updating Map...';
    try {
      const payload = {
        status: selectedStatus,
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
      await fetchAdminShipments();
      document.getElementById('e-select-order').value = id;
      populateEditorFromSelected();
    } catch {
      showAdminToast('Failed to save progress.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Progress & Update Map';
    }
  });
});

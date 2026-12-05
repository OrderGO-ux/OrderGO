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
  setTimeout(() => el.classList.remove('show'), 3200);
}

function initAdminMap() {
  if (adminMap || typeof L === 'undefined') return;
  adminMap = L.map('admin-map', { zoomControl: true, attributionControl: false }).setView([36, -96], 3);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { maxZoom: 18 }).addTo(adminMap);
  adminRouteLayer = L.layerGroup().addTo(adminMap);
}

function drawAdminRoute(shipment) {
  initAdminMap();
  if (!adminMap || !adminRouteLayer || !shipment) return;
  setTimeout(() => adminMap.invalidateSize(), 120);
  adminRouteLayer.clearLayers();

  const origin = [shipment.origin_lat, shipment.origin_lng];
  const current = [shipment.current_lat, shipment.current_lng];
  const dest = [shipment.dest_lat, shipment.dest_lng];

  if (Array.isArray(shipment.route_coords) && shipment.route_coords.length > 1) {
    L.polyline(shipment.route_coords, { color: '#f97316', weight: 4 }).addTo(adminRouteLayer);
  } else {
    L.polyline([origin, current, dest], { color: '#f97316', weight: 4, dashArray: '6, 8' }).addTo(adminRouteLayer);
  }

  L.circleMarker(origin, { radius: 7, color: '#a855f7', fillColor: '#a855f7', fillOpacity: 1 })
    .bindTooltip(`Origin: ${shipment.from_city}`)
    .addTo(adminRouteLayer);
  L.circleMarker(dest, { radius: 7, color: '#22c55e', fillColor: '#22c55e', fillOpacity: 1 })
    .bindTooltip(`Destination: ${shipment.to_city}`)
    .addTo(adminRouteLayer);
  L.circleMarker(current, { radius: 8, color: '#ffffff', fillColor: '#f97316', fillOpacity: 1 })
    .bindTooltip(`Current: ${shipment.current_city || shipment.from_city} (${shipment.status})`)
    .addTo(adminRouteLayer);

  adminMap.fitBounds(L.latLngBounds([origin, current, dest]), { padding: [36, 36] });
}

async function fetchAdminShipments() {
  const res = await fetch('/api/admin/shipments', { headers: { 'x-admin-key': adminKey } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load shipments');
  adminShipments = data.shipments || [];

  const select = document.getElementById('e-select-order');
  if (!adminShipments.length) {
    select.innerHTML = '<option value="">No shipments created yet</option>';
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

  // Populate Country + Flag + City Pairs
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

  // Delivery Agent Image Upload Preview (Compressed 256x256)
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
        document.getElementById('c-agent-preview').src = uploadedAgentAvatar;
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

  // Create Shipment
  document.getElementById('admin-create-form').addEventListener('submit', async e => {
    e.preventDefault();
    showAdminToast('Geocoding addresses & tracing route...');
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
    showAdminToast(`Created ${data.shipment.id} with live traced route!`);
    document.getElementById('c-id').value = genId();
    await fetchAdminShipments();
    document.getElementById('e-select-order').value = data.shipment.id;
    populateEditorFromSelected();
  });

  // Update Progress & Map Route
  document.getElementById('admin-edit-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = document.getElementById('e-select-order').value;
    if (!id) return;
    showAdminToast('Updating milestone & tracing checkpoint on map...');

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
  });
});

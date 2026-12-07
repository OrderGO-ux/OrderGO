require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'ordergo-dev-secret-change-in-railway';
const ADMIN_ACCESS_KEY = process.env.ADMIN_ACCESS_KEY || 'OrderGO-Admin-2026';

app.set('trust proxy', 1);
app.use(cors());
app.use((req, res, next) => {
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const host = (req.headers.host || '').split(':')[0];
  if (proto === 'http' && host && host !== 'localhost' && host !== '127.0.0.1' && req.path !== '/health') {
    return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
  }
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send('User-agent: *\nDisallow: /admin\nDisallow: /agent\nDisallow: /api/\nAllow: /\n');
});
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname)));

/* =========================================================
   DATABASE ADAPTER: Supabase Postgres (Primary) or JSON Store
   ========================================================= */
const rawSupabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/rest\/v1\/?$/i, '').replace(/\/$/, '');
const hasSupabase = Boolean(rawSupabaseUrl && process.env.SUPABASE_SERVICE_ROLE_KEY);
const supabase = hasSupabase
  ? createClient(rawSupabaseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY)
  : null;

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

function readLocalDB() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(
      DB_FILE,
      JSON.stringify({ profiles: [], verification_codes: [], shipments: [], shipment_events: [], support_tickets: [], support_messages: [] }, null, 2)
    );
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function writeLocalDB(db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

/* =========================================================
   GMAIL SMTP TRANSPORTER & ANTI-SPAM MAIL ENGINE
   ========================================================= */
function createMailer(channel = 'default') {
  const isSupport = channel === 'support';
  const rawPass = (
    (isSupport ? process.env.SUPPORT_GMAIL_APP_PASSWORD : '') ||
    process.env.GMAIL_APP_PASSWORD ||
    ''
  ).replace(/\s+/g, '');
  if (!rawPass) return null;

  const user =
    isSupport && process.env.SUPPORT_GMAIL_APP_PASSWORD
      ? process.env.SUPPORT_EMAIL || 'customersupportordergo@gmail.com'
      : process.env.GMAIL_USER || 'ordergointernationalexpress@gmail.com';

  return {
    user,
    transporter: nodemailer.createTransport({
      service: 'gmail',
      connectionTimeout: 7000,
      greetingTimeout: 7000,
      socketTimeout: 9000,
      auth: { user, pass: rawPass }
    })
  };
}

function htmlToPlainText(html = '') {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h1|h2|h3|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function buildBrandedEmailHtml({ badge = "ORDERGO INT'L EXPRESS", title, bodyHtml }) {
  return `
    <div style="margin:0;padding:28px 14px;background:#0b0914;font-family:'Segoe UI',Arial,sans-serif;color:#f8fafc;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#161026;border:1px solid #3b1d6a;border-radius:20px;overflow:hidden;">
        <tr>
          <td style="padding:24px 28px;background:linear-gradient(135deg,#241042,#161026);border-bottom:1px solid rgba(249,115,22,0.35);text-align:center;">
            <img src="cid:ordergo-logo" alt="OrderGO Int'l Express" width="150" style="display:block;margin:0 auto 10px;height:auto;" />
            <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(249,115,22,0.18);border:1px solid #f97316;color:#fdba74;font-size:11px;font-weight:700;letter-spacing:1.2px;">
              ${badge}
            </div>
          </td>
        </tr>
        <tr>
          <td style="padding:26px 28px;">
            <h1 style="margin:0 0 14px;font-size:21px;line-height:1.3;color:#ffffff;">${title}</h1>
            ${bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="padding:18px 28px;background:#100b1c;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;color:#94a3b8;line-height:1.5;">
            <strong style="color:#f97316;">OrderGO Int'l Express</strong> • Global Parcel &amp; Freight Logistics<br/>
            Verification Mail: ordergointernationalexpress@gmail.com<br/>
            Customer Care: customersupportordergo@gmail.com
          </td>
        </tr>
      </table>
    </div>
  `;
}

function buildVerificationEmailHtml(fullName, code) {
  return buildBrandedEmailHtml({
    badge: 'ACCOUNT SECURITY VERIFICATION',
    title: 'Verify Your OrderGO Email Address',
    bodyHtml: `
      <p style="margin:0 0 12px;font-size:14.5px;color:#e2e8f0;line-height:1.6;">
        Hello <strong>${fullName || 'Valued Customer'}</strong>,
      </p>
      <p style="margin:0 0 18px;font-size:14px;color:#cbd5e1;line-height:1.6;">
        Thank you for registering with <strong>OrderGO Int'l Express</strong>. Enter the 7-character verification code below on the verification screen to activate your account, upload your profile photo, and connect with live customer support:
      </p>
      <div style="margin:20px 0;padding:18px;background:#241342;border:2px dashed #f97316;border-radius:14px;text-align:center;">
        <div style="font-size:11px;color:#fdba74;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:6px;">Your Verification Code</div>
        <div style="font-size:32px;font-weight:800;letter-spacing:6px;color:#ffffff;font-family:Consolas,monospace;">${code}</div>
      </div>
      <p style="margin:0;font-size:12.5px;color:#94a3b8;line-height:1.5;">
        This code expires in <strong>15 minutes</strong>. If you did not request an OrderGO account, you may safely ignore this email.
      </p>
    `
  });
}

function resolvePublicHtmlImages(html) {
  let base = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/$/, '');
  if (base && !/^https?:\/\//i.test(base)) base = `https://${base}`;
  return base ? html.replace(/src="cid:ordergo-logo"/g, `src="${base}/assets/logo-ordergo.png"`) : html;
}

async function sendEmail({ to, subject, html, text, replyTo, channel = 'default' }) {
  const plainText = text || htmlToPlainText(html);
  const webhookUrl =
    channel === 'support' && process.env.SUPPORT_GMAIL_WEBHOOK_URL
      ? process.env.SUPPORT_GMAIL_WEBHOOK_URL.trim()
      : (process.env.GMAIL_WEBHOOK_URL || '').trim();

  // 1) HTTPS Google Apps Script Relay (Never blocked on Railway Free/Trial)
  if (webhookUrl) {
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to,
        subject,
        text: plainText,
        html: resolvePublicHtmlImages(html),
        fromName: channel === 'support' ? 'OrderGO Customer Support' : "OrderGO Int'l Express",
        replyTo: replyTo || undefined,
        secret: process.env.JWT_SECRET || ''
      })
    });
    if (!resp.ok) throw new Error(`Gmail HTTPS relay returned ${resp.status}`);
    return true;
  }

  // 2) HTTPS Resend API (Zero-spam when verified with ordergo.online DNS)
  if (process.env.RESEND_API_KEY) {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM || 'OrderGO <onboarding@resend.dev>',
        to: [to],
        subject,
        text: plainText,
        html: resolvePublicHtmlImages(html),
        reply_to: replyTo || process.env.SUPPORT_EMAIL || 'customersupportordergo@gmail.com'
      })
    });
    if (!resp.ok) throw new Error(`Resend API error ${resp.status}`);
    return true;
  }

  // 3) Direct Nodemailer SMTP (Railway Pro / App Password)
  const mailer = createMailer(channel);
  if (!mailer) {
    console.warn(`[MAIL SKIPPED — No mail transport set] To: ${to} | Subject: ${subject}`);
    return false;
  }
  const logoPath = path.join(__dirname, 'assets', 'logo-ordergo.png');
  const attachments =
    html.includes('cid:ordergo-logo') && fs.existsSync(logoPath)
      ? [{ filename: 'ordergo-logo.png', path: logoPath, cid: 'ordergo-logo' }]
      : [];

  await mailer.transporter.sendMail({
    from: `"${channel === 'support' ? 'OrderGO Customer Support' : "OrderGO Int'l Express"}" <${mailer.user}>`,
    to,
    replyTo: replyTo || mailer.user,
    subject,
    text: plainText,
    html,
    attachments
  });
  return true;
}

/* =========================================================
   SSE REALTIME CLIENTS (Push Telegram Replies Live to Web)
   ========================================================= */
const sseClients = new Map(); // email -> Set<res>

function pushRealtimeToUser(email, payload) {
  const set = sseClients.get(email.toLowerCase());
  if (!set) return;
  const line = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) {
    res.write(line);
  }
}

/* =========================================================
   AUTH & ADMIN MIDDLEWARE
   ========================================================= */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}

function requireAdmin(req, res, next) {
  const key = req.headers['x-admin-key'];
  if (!key || key !== ADMIN_ACCESS_KEY) {
    return res.status(403).json({ error: 'Invalid Admin / Agent Access Key' });
  }
  return next();
}

/* =========================================================
   GEO & REALISTIC ROUTE TRACING (Geoapify / Esri / Nominatim + OSRM)
   ========================================================= */
async function geocodeAddress(query) {
  const geoapifyKey = (process.env.GEOAPIFY_API_KEY || '').trim();
  if (geoapifyKey) {
    try {
      const gUrl = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(query)}&limit=1&apiKey=${encodeURIComponent(geoapifyKey)}`;
      const gRes = await fetch(gUrl);
      const gJson = await gRes.json();
      const feat = gJson?.features?.[0];
      if (feat?.geometry?.coordinates?.length >= 2) {
        return {
          lat: feat.geometry.coordinates[1],
          lng: feat.geometry.coordinates[0],
          displayName: feat.properties?.formatted || query
        };
      }
    } catch {
      // fall through to Nominatim
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
    const resp = await fetch(url, { headers: { 'User-Agent': 'OrderGO-Express/1.0 (dispatch@ordergo.express)' } });
    const rows = await resp.json();
    if (!Array.isArray(rows) || !rows.length) return null;
    return {
      lat: parseFloat(rows[0].lat),
      lng: parseFloat(rows[0].lon),
      displayName: rows[0].display_name
    };
  } catch {
    return null;
  }
}

async function geocodeAddressSmart(street, city, country) {
  const clean = s => (s || '').replace(/\.+$/g, '').trim();
  const candidates = [
    [clean(street), clean(city), clean(country)].filter(Boolean).join(', '),
    clean(street),
    [clean(city), clean(country)].filter(Boolean).join(', '),
    clean(country)
  ].filter(Boolean);

  for (const q of [...new Set(candidates)]) {
    const hit = await geocodeAddress(q);
    if (hit) return hit;
  }
  return null;
}

function calcDistanceKm(p1, p2) {
  const toRad = d => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(p2[0] - p1[0]);
  const dLng = toRad(p2[1] - p1[1]);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(p1[0])) * Math.cos(toRad(p2[0])) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function buildAirArc(p1, p2, steps = 40) {
  const coords = [];
  const dLat = p2[0] - p1[0];
  const dLng = p2[1] - p1[1];
  const dist = Math.hypot(dLat, dLng);
  const arch = Math.min(10, dist * 0.14);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const lat = p1[0] + dLat * t + Math.sin(Math.PI * t) * arch;
    const lng = p1[1] + dLng * t;
    coords.push([Number(lat.toFixed(5)), Number(lng.toFixed(5))]);
  }
  return coords;
}

async function traceRealisticRoute(origin, checkpoint, dest) {
  const straightKm = calcDistanceKm(origin, dest);
  const geoapifyKey = (process.env.GEOAPIFY_API_KEY || '').trim();

  // Only attempt road routing when origin & destination are within reasonable land distance
  if (straightKm < 3800) {
    if (geoapifyKey) {
      try {
        const wp = `${origin[0]},${origin[1]}|${checkpoint[0]},${checkpoint[1]}|${dest[0]},${dest[1]}`;
        const gUrl = `https://api.geoapify.com/v1/routing?waypoints=${encodeURIComponent(wp)}&mode=drive&apiKey=${encodeURIComponent(geoapifyKey)}`;
        const gr = await fetch(gUrl);
        const gData = await gr.json();
        const geom = gData?.features?.[0]?.geometry;
        if (geom?.coordinates?.length) {
          const flat = geom.type === 'MultiLineString' ? geom.coordinates.flat() : geom.coordinates;
          const coords = flat.map(([lng, lat]) => [lat, lng]);
          const endPt = coords[coords.length - 1];
          if (endPt && calcDistanceKm(endPt, dest) < 50) {
            return {
              coords,
              distanceKm: Math.round((gData.features[0].properties?.distance || 0) / 1000) || straightKm,
              mode: 'Geoapify Road Route'
            };
          }
        }
      } catch {
        // fall through to OSRM
      }
    }

    try {
      const pts = `${origin[1]},${origin[0]};${checkpoint[1]},${checkpoint[0]};${dest[1]},${dest[0]}`;
      const url = `https://router.project-osrm.org/route/v1/driving/${pts}?overview=full&geometries=geojson`;
      const r = await fetch(url);
      const data = await r.json();
      if (data?.code === 'Ok' && data.routes?.[0]?.geometry?.coordinates?.length) {
        const coords = data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        const endPt = coords[coords.length - 1];
        if (endPt && calcDistanceKm(endPt, dest) < 50) {
          return {
            coords,
            distanceKm: Math.round((data.routes[0].distance || 0) / 1000) || straightKm,
            mode: 'Road Route'
          };
        }
      }
    } catch {
      // Fallback to air express corridor arc
    }
  }

  return {
    coords: [...buildAirArc(origin, checkpoint, 28), ...buildAirArc(checkpoint, dest, 28).slice(1)],
    distanceKm: straightKm,
    mode: 'Air Express Corridor'
  };
}

app.get('/api/geo/config', (_req, res) => {
  const geoapifyKey = (process.env.GEOAPIFY_API_KEY || '').trim();
  if (geoapifyKey) {
    return res.json({
      provider: 'geoapify',
      invertDark: false,
      tileUrlLight: `https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${geoapifyKey}`,
      tileUrlDark: `https://maps.geoapify.com/v1/tile/dark-matter-purple-roads/{z}/{x}/{y}.png?apiKey=${geoapifyKey}`
    });
  }
  // 100% free, zero-API-key Esri World Street Map fallback (never gray or blocked!)
  return res.json({
    provider: 'esri',
    invertDark: true,
    tileUrlLight: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    tileUrlDark: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
  });
});

app.get('/api/geo/geocode', async (req, res) => {
  try {
    const q = (req.query.q || '').toString().trim();
    if (!q) return res.status(400).json({ error: 'Query required' });
    const result = await geocodeAddress(q);
    if (!result) return res.status(404).json({ error: 'Address not found on OpenStreetMap' });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

app.post('/api/geo/preview-route', async (req, res) => {
  try {
    const { from_address, from_city, from_country, to_address, to_city, to_country, current_address, current_city, current_country } = req.body;
    const originGeo = await geocodeAddressSmart(from_address, from_city, from_country);
    const destGeo = await geocodeAddressSmart(to_address, to_city, to_country);
    if (!originGeo || !destGeo) {
      return res.status(400).json({ error: 'Could not locate Origin or Destination on map.' });
    }
    const currentGeo = current_address || current_city ? await geocodeAddressSmart(current_address, current_city, current_country) : originGeo;
    const originPt = [originGeo.lat, originGeo.lng];
    const currentPt = currentGeo ? [currentGeo.lat, currentGeo.lng] : originPt;
    const destPt = [destGeo.lat, destGeo.lng];
    const traced = await traceRealisticRoute(originPt, currentPt, destPt);
    return res.json({
      originPt,
      currentPt,
      destPt,
      route_coords: traced.coords,
      distance_km: traced.distanceKm,
      distance_miles: Math.round(traced.distanceKm * 0.621371),
      route_mode: traced.mode
    });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

/* =========================================================
   AUTH ROUTES (Signup, Email Code Verify, Resend, Login, Avatar)
   ========================================================= */
function generateVerifyCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 7; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

app.post('/api/auth/signup', async (req, res) => {
  try {
    const { fullName, email, password, country, city } = req.body;
    if (!fullName || !email || !password) {
      return res.status(400).json({ error: 'Full name, email, and password are required' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(password, 10);
    const code = generateVerifyCode();

    if (hasSupabase) {
      const { data: existing } = await supabase.from('profiles').select('id, verified').eq('email', cleanEmail).maybeSingle();
      if (existing && existing.verified) {
        return res.status(409).json({ error: 'An account with this email already exists' });
      }
      if (existing && !existing.verified) {
        await supabase
          .from('profiles')
          .update({
            full_name: fullName,
            password_hash: passwordHash,
            country: country || 'United States',
            city: city || 'Los Angeles'
          })
          .eq('id', existing.id);
      } else {
        const { error: insErr } = await supabase.from('profiles').insert({
          full_name: fullName,
          email: cleanEmail,
          password_hash: passwordHash,
          country: country || 'United States',
          city: city || 'Los Angeles',
          verified: false
        });
        if (insErr) throw insErr;
      }

      await supabase.from('verification_codes').insert({ email: cleanEmail, code });
    } else {
      const db = readLocalDB();
      const existing = db.profiles.find(p => p.email === cleanEmail);
      if (existing && existing.verified) {
        return res.status(409).json({ error: 'An account with this email already exists' });
      }
      if (existing && !existing.verified) {
        existing.full_name = fullName;
        existing.password_hash = passwordHash;
        existing.country = country || 'United States';
        existing.city = city || 'Los Angeles';
      } else {
        db.profiles.push({
          id: `usr_${Date.now()}`,
          full_name: fullName,
          email: cleanEmail,
          password_hash: passwordHash,
          country: country || 'United States',
          city: city || 'Los Angeles',
          avatar_url: null,
          verified: false,
          role: 'customer'
        });
      }
      db.verification_codes.push({ email: cleanEmail, code, expires_at: Date.now() + 15 * 60 * 1000, used: false });
      writeLocalDB(db);
    }

    // Send code ONLY to user's email — never include `code` in HTTP response!
    try {
      await sendEmail({
        to: cleanEmail,
        subject: `OrderGO Verification Code: ${code}`,
        html: buildVerificationEmailHtml(fullName, code)
      });
    } catch (mailErr) {
      console.error('Signup email error:', mailErr);
      return res.status(502).json({
        error: 'Railway blocked SMTP email port. Set GMAIL_WEBHOOK_URL (HTTPS) in Railway Variables.'
      });
    }

    return res.json({ ok: true, message: 'Verification code emailed to your inbox.' });
  } catch (err) {
    return res.status(500).json({ error: err.message || String(err) });
  }
});

app.post('/api/auth/verify', async (req, res) => {
  try {
    const cleanEmail = (req.body.email || '').trim().toLowerCase();
    const entered = (req.body.code || '').trim().toUpperCase();
    if (!cleanEmail || !entered) return res.status(400).json({ error: 'Email and verification code required' });

    let profile = null;

    if (hasSupabase) {
      const { data: match } = await supabase
        .from('verification_codes')
        .select('*')
        .eq('email', cleanEmail)
        .eq('code', entered)
        .eq('used', false)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!match) return res.status(400).json({ error: 'Invalid or expired verification code' });

      await supabase.from('verification_codes').update({ used: true }).eq('id', match.id);
      const { data: updated } = await supabase
        .from('profiles')
        .update({ verified: true })
        .eq('email', cleanEmail)
        .select('*')
        .single();
      profile = updated;
    } else {
      const db = readLocalDB();
      const match = [...db.verification_codes]
        .reverse()
        .find(c => c.email === cleanEmail && c.code === entered && !c.used && c.expires_at > Date.now());
      if (!match) return res.status(400).json({ error: 'Invalid or expired verification code' });
      match.used = true;
      profile = db.profiles.find(p => p.email === cleanEmail);
      if (profile) profile.verified = true;
      writeLocalDB(db);
    }

    const token = jwt.sign({ id: profile.id, email: profile.email, name: profile.full_name }, JWT_SECRET, { expiresIn: '7d' });
    return res.json({
      verified: true,
      token,
      user: {
        id: profile.id,
        name: profile.full_name,
        email: profile.email,
        country: profile.country,
        city: profile.city,
        avatar_url: profile.avatar_url,
        verified: true
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || String(err) });
  }
});

app.post('/api/auth/resend', async (req, res) => {
  try {
    const cleanEmail = (req.body.email || '').trim().toLowerCase();
    if (!cleanEmail) return res.status(400).json({ error: 'Email required' });
    const code = generateVerifyCode();

    if (hasSupabase) {
      await supabase.from('verification_codes').insert({ email: cleanEmail, code });
    } else {
      const db = readLocalDB();
      db.verification_codes.push({ email: cleanEmail, code, expires_at: Date.now() + 15 * 60 * 1000, used: false });
      writeLocalDB(db);
    }

    await sendEmail({
      to: cleanEmail,
      subject: `Your New OrderGO Verification Code: ${code}`,
      html: buildVerificationEmailHtml(cleanEmail.split('@')[0], code)
    });

    return res.json({ ok: true, message: 'A new code was emailed to your inbox.' });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const cleanEmail = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';
    let profile = null;

    if (hasSupabase) {
      const { data } = await supabase.from('profiles').select('*').eq('email', cleanEmail).maybeSingle();
      profile = data;
    } else {
      const db = readLocalDB();
      profile = db.profiles.find(p => p.email === cleanEmail);
    }

    if (!profile || !(await bcrypt.compare(password, profile.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    if (!profile.verified) {
      return res.status(403).json({ error: 'Account not verified yet', needsVerification: true, email: profile.email });
    }

    const token = jwt.sign({ id: profile.id, email: profile.email, name: profile.full_name }, JWT_SECRET, { expiresIn: '7d' });
    return res.json({
      token,
      user: {
        id: profile.id,
        name: profile.full_name,
        email: profile.email,
        country: profile.country,
        city: profile.city,
        avatar_url: profile.avatar_url,
        verified: true
      }
    });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

app.put('/api/profile/onboarding', requireAuth, async (req, res) => {
  try {
    const { avatar_url, full_name, country, city } = req.body;
    const updates = {};
    if (avatar_url) updates.avatar_url = avatar_url;
    if (full_name) updates.full_name = full_name;
    if (country) updates.country = country;
    if (city) updates.city = city;

    let profile = null;
    if (hasSupabase) {
      const { data, error } = await supabase.from('profiles').update(updates).eq('email', req.user.email).select('*').single();
      if (error) throw error;
      profile = data;
    } else {
      const db = readLocalDB();
      profile = db.profiles.find(p => p.email === req.user.email);
      Object.assign(profile, updates);
      writeLocalDB(db);
    }

    return res.json({
      user: {
        id: profile.id,
        name: profile.full_name,
        email: profile.email,
        country: profile.country,
        city: profile.city,
        avatar_url: profile.avatar_url,
        verified: profile.verified
      }
    });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

/* =========================================================
   SCHEDULED ARRIVAL ENGINE & ADMIN TELEGRAM POP ALERTS
   ========================================================= */
function parseEstimatedTimestamp(estStr) {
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

async function sendTelegramAdminAlert(markdownText) {
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID) return false;
  try {
    await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: process.env.TELEGRAM_CHAT_ID,
        text: markdownText,
        parse_mode: 'Markdown'
      })
    });
    return true;
  } catch (err) {
    console.warn('Telegram admin alert skipped:', err.message);
    return false;
  }
}

const arrivalLocks = new Set();

async function processShipmentArrivalIfDue(shipment) {
  if (!shipment || shipment.step_index < 1 || shipment.step_index >= 4 || shipment.status === 'Delivered') {
    return { shipment, arrivedNow: false };
  }
  const targetMs = parseEstimatedTimestamp(shipment.estimated_date);
  if (!targetMs || Date.now() < targetMs) {
    return { shipment, arrivedNow: false };
  }
  if (arrivalLocks.has(shipment.id)) {
    return { shipment, arrivedNow: false };
  }

  arrivalLocks.add(shipment.id);
  try {
    const nowIso = new Date().toISOString();
    const patch = {
      status: 'Delivered',
      step_index: 4,
      current_country: shipment.to_country,
      current_city: shipment.to_city,
      current_address: shipment.to_address,
      current_lat: shipment.dest_lat,
      current_lng: shipment.dest_lng,
      updated_at: nowIso
    };
    const arrivalEvent = {
      shipment_id: shipment.id,
      status: 'Delivered',
      location: `${shipment.to_city}, ${shipment.to_country}`,
      note: 'Package arrived at destination on scheduled delivery time.',
      event_time: new Date().toLocaleString()
    };

    if (hasSupabase) {
      await supabase.from('shipments').update(patch).eq('id', shipment.id);
      await supabase.from('shipment_events').insert(arrivalEvent);
    } else {
      const db = readLocalDB();
      const row = db.shipments.find(s => s.id === shipment.id);
      if (row) Object.assign(row, patch);
      db.shipment_events.unshift(arrivalEvent);
      writeLocalDB(db);
    }

    const updatedShipment = { ...shipment, ...patch };
    await sendTelegramAdminAlert(
      `✅ *ORDERGO ARRIVAL POP*\n` +
        `Tracking: \`${shipment.id}\`\n` +
        `Status: *Delivered*\n` +
        `Route: ${shipment.from_city} → ${shipment.to_city}, ${shipment.to_country}\n` +
        `Address: ${shipment.to_address}\n` +
        `Arrived at: ${arrivalEvent.event_time}`
    );

    if (shipment.owner_email) {
      try {
        await sendEmail({
          to: shipment.owner_email,
          subject: `Delivered: Your OrderGO Shipment ${shipment.id} Has Arrived`,
          html: buildBrandedEmailHtml({
            badge: 'SHIPMENT DELIVERED',
            title: `${shipment.id} Has Arrived!`,
            bodyHtml: `
              <p style="color:#e2e8f0;">Your package has arrived at its destination in <strong>${shipment.to_city}, ${shipment.to_country}</strong>.</p>
              <p style="color:#cbd5e1;"><strong>Destination Address:</strong> ${shipment.to_address}</p>
            `
          })
        });
      } catch (mailErr) {
        console.warn('Auto-arrival customer email skipped:', mailErr.message);
      }
    }

    return { shipment: updatedShipment, arrivedNow: true, arrivalEvent };
  } finally {
    arrivalLocks.delete(shipment.id);
  }
}

async function sweepDueArrivals() {
  try {
    let rows = [];
    if (hasSupabase) {
      const { data } = await supabase
        .from('shipments')
        .select('*')
        .gte('step_index', 1)
        .lt('step_index', 4);
      rows = data || [];
    } else {
      const db = readLocalDB();
      rows = (db.shipments || []).filter(s => s.step_index >= 1 && s.step_index < 4);
    }
    for (const row of rows) {
      await processShipmentArrivalIfDue(row);
    }
  } catch (err) {
    console.warn('Arrival sweep error:', err.message);
  }
}

/* =========================================================
   PUBLIC & ACCOUNT TRACKING ROUTES
   ========================================================= */
app.get('/api/shipments/:id', async (req, res) => {
  try {
    const id = req.params.id.trim().toUpperCase();
    let shipment = null;
    let events = [];

    if (hasSupabase) {
      const { data: s } = await supabase.from('shipments').select('*').eq('id', id).maybeSingle();
      shipment = s;
      if (shipment) {
        const resArr = await processShipmentArrivalIfDue(shipment);
        shipment = resArr.shipment;
        const { data: ev } = await supabase
          .from('shipment_events')
          .select('*')
          .eq('shipment_id', id)
          .order('created_at', { ascending: false });
        events = ev || [];
      }
    } else {
      const db = readLocalDB();
      shipment = db.shipments.find(s => s.id === id);
      if (shipment) {
        const resArr = await processShipmentArrivalIfDue(shipment);
        shipment = resArr.shipment;
      }
      const freshDb = readLocalDB();
      events = freshDb.shipment_events.filter(e => e.shipment_id === id);
    }

    if (!shipment) return res.status(404).json({ error: `No shipment found for ${id}` });
    const distance_km = calcDistanceKm([shipment.origin_lat, shipment.origin_lng], [shipment.dest_lat, shipment.dest_lng]);
    return res.json({
      shipment: { ...shipment, distance_km, distance_miles: Math.round(distance_km * 0.621371) },
      events
    });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

app.get('/api/my-shipments', requireAuth, async (req, res) => {
  try {
    if (hasSupabase) {
      const { data } = await supabase
        .from('shipments')
        .select('*')
        .eq('owner_email', req.user.email)
        .order('created_at', { ascending: false });
      return res.json({ shipments: data || [] });
    }
    const db = readLocalDB();
    const list = db.shipments.filter(s => (s.owner_email || '').toLowerCase() === req.user.email.toLowerCase());
    return res.json({ shipments: list });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

/* =========================================================
   ADMIN / AGENT PORTAL ROUTES (/admin & /agent)
   ========================================================= */
const MILESTONES = [
  { status: 'Label Created', desc: 'Shipment information registered and tracking number generated.' },
  { status: 'Shipment Received', desc: 'Courier has received the package.' },
  { status: 'In Transit', desc: 'Package is moving through the courier network.' },
  { status: 'Out for Delivery', desc: 'Package is with the delivery agent for final delivery.' },
  { status: 'Delivered', desc: 'Package successfully delivered to the recipient.' }
];

app.post('/api/admin/verify-key', requireAdmin, (_req, res) => res.json({ ok: true }));

app.get('/api/admin/shipments', requireAdmin, async (_req, res) => {
  try {
    if (hasSupabase) {
      const { data } = await supabase.from('shipments').select('*').order('created_at', { ascending: false });
      return res.json({ shipments: data || [] });
    }
    const db = readLocalDB();
    return res.json({ shipments: db.shipments });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

app.post('/api/admin/shipments', requireAdmin, async (req, res) => {
  try {
    const b = req.body;
    const id = (b.id || `ORD-${Math.floor(100000000 + Math.random() * 900000000)}`).toUpperCase();
    const stepIndex = Math.max(0, MILESTONES.findIndex(m => m.status === b.status));
    const status = MILESTONES[stepIndex].status;

    const originGeo = b.originCoords || (await geocodeAddressSmart(b.from_address, b.from_city, b.from_country));
    const destGeo = b.destCoords || (await geocodeAddressSmart(b.to_address, b.to_city, b.to_country));
    const currentGeo =
      b.currentCoords ||
      (b.current_address || b.current_city
        ? await geocodeAddressSmart(b.current_address, b.current_city, b.current_country)
        : originGeo);

    if (!originGeo || !destGeo) {
      return res.status(400).json({ error: 'Could not locate Origin or Destination on map. Please verify Country & City.' });
    }

    const originPt = [originGeo.lat, originGeo.lng];
    const currentPt = currentGeo ? [currentGeo.lat, currentGeo.lng] : originPt;
    const destPt = [destGeo.lat, destGeo.lng];
    const traced = await traceRealisticRoute(originPt, currentPt, destPt);

    const shipment = {
      id,
      owner_email: (b.owner_email || '').trim().toLowerCase() || null,
      status,
      step_index: stepIndex,
      from_country: b.from_country,
      from_city: b.from_city,
      from_address: b.from_address,
      to_country: b.to_country,
      to_city: b.to_city,
      to_address: b.to_address,
      current_country: b.current_country || b.from_country,
      current_city: b.current_city || b.from_city,
      current_address: b.current_address || b.from_address,
      placed_date: b.placed_date || new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      estimated_date: b.estimated_date || 'In 5 Business Days',
      weight: b.weight || '2.4 kg',
      dimensions: b.dimensions || '35 x 25 x 18 cm',
      service_type: b.service_type || 'OrderGO Air Express',
      partner_name: b.partner_name || 'Michael Johnson',
      partner_phone: b.partner_phone || '+1 (800) 555-0194',
      partner_avatar: b.partner_avatar || null,
      issue_note: b.issue_note || null,
      origin_lat: originPt[0],
      origin_lng: originPt[1],
      current_lat: currentPt[0],
      current_lng: currentPt[1],
      dest_lat: destPt[0],
      dest_lng: destPt[1],
      route_coords: traced.coords
    };

    const firstEvent = {
      shipment_id: id,
      status,
      location: `${shipment.current_city}, ${shipment.current_country}`,
      note: MILESTONES[stepIndex].desc,
      event_time: new Date().toLocaleString()
    };

    if (hasSupabase) {
      const { error } = await supabase.from('shipments').insert(shipment);
      if (error) throw error;
      await supabase.from('shipment_events').insert(firstEvent);
    } else {
      const db = readLocalDB();
      db.shipments.unshift(shipment);
      db.shipment_events.unshift(firstEvent);
      writeLocalDB(db);
    }

    let emailSent = false;
    if (shipment.owner_email) {
      try {
        emailSent = await sendEmail({
          to: shipment.owner_email,
          subject: `OrderGO Tracking Created: ${shipment.id}`,
          html: buildBrandedEmailHtml({
            badge: 'SHIPMENT REGISTERED',
            title: `Tracking Ready: ${shipment.id}`,
            bodyHtml: `<p style="color:#e2e8f0;">Your shipment <strong>${shipment.id}</strong> (${shipment.status}) from <strong>${shipment.from_city}, ${shipment.from_country}</strong> to <strong>${shipment.to_city}, ${shipment.to_country}</strong> is now active. Distance: ~${traced.distanceKm} km. Estimated delivery: ${shipment.estimated_date}.</p>`
          })
        });
      } catch (mailErr) {
        console.warn('Create shipment email skipped:', mailErr.message);
      }
    }

    return res.json({
      ok: true,
      emailSent,
      shipment: { ...shipment, distance_km: traced.distanceKm, distance_miles: Math.round(traced.distanceKm * 0.621371), route_mode: traced.mode }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || String(err) });
  }
});

app.put('/api/admin/shipments/:id', requireAdmin, async (req, res) => {
  try {
    const id = req.params.id.toUpperCase();
    const b = req.body;
    let existing = null;

    if (hasSupabase) {
      const { data } = await supabase.from('shipments').select('*').eq('id', id).maybeSingle();
      existing = data;
    } else {
      const db = readLocalDB();
      existing = db.shipments.find(s => s.id === id);
    }
    if (!existing) return res.status(404).json({ error: 'Shipment not found' });

    const stepIndex = Math.max(0, MILESTONES.findIndex(m => m.status === (b.status || existing.status)));
    const newStatus = MILESTONES[stepIndex].status;

    let currentPt = [existing.current_lat, existing.current_lng];
    if (b.current_address || b.current_city || b.current_country) {
      const geo = await geocodeAddressSmart(
        b.current_address || existing.current_address,
        b.current_city || existing.current_city,
        b.current_country || existing.current_country
      );
      if (geo) currentPt = [geo.lat, geo.lng];
    }

    const traced = await traceRealisticRoute(
      [existing.origin_lat, existing.origin_lng],
      currentPt,
      [existing.dest_lat, existing.dest_lng]
    );

    const patch = {
      status: newStatus,
      step_index: stepIndex,
      current_country: b.current_country || existing.current_country,
      current_city: b.current_city || existing.current_city,
      current_address: b.current_address || existing.current_address,
      current_lat: currentPt[0],
      current_lng: currentPt[1],
      estimated_date: b.estimated_date || existing.estimated_date,
      partner_name: b.partner_name || existing.partner_name,
      partner_phone: b.partner_phone || existing.partner_phone,
      partner_avatar: b.partner_avatar || existing.partner_avatar,
      issue_note: b.issue_note !== undefined ? b.issue_note : existing.issue_note,
      route_coords: traced.coords,
      updated_at: new Date().toISOString()
    };

    const eventRow = {
      shipment_id: id,
      status: newStatus,
      location: `${patch.current_city}, ${patch.current_country}`,
      note: b.scan_note || patch.issue_note || MILESTONES[stepIndex].desc,
      event_time: new Date().toLocaleString()
    };

    if (hasSupabase) {
      await supabase.from('shipments').update(patch).eq('id', id);
      await supabase.from('shipment_events').insert(eventRow);
    } else {
      const db = readLocalDB();
      Object.assign(existing, patch);
      db.shipment_events.unshift(eventRow);
      writeLocalDB(db);
    }

    let emailSent = false;
    if (existing.owner_email && (b.notify_email || b.issue_note)) {
      try {
        emailSent = await sendEmail({
          to: existing.owner_email,
          subject: b.issue_note ? `Shipment Alert (${id}): Action / Update` : `OrderGO Update: ${id} is ${newStatus}`,
          html: buildBrandedEmailHtml({
            badge: b.issue_note ? 'SHIPMENT ALERT' : 'TRACKING UPDATE',
            title: `${id} • ${newStatus}`,
            bodyHtml: `
              <p style="color:#e2e8f0;"><strong>Current Location:</strong> ${eventRow.location}</p>
              ${patch.issue_note ? `<p style="color:#fca5a5;"><strong>Notice:</strong> ${patch.issue_note}</p>` : ''}
              <p style="color:#cbd5e1;">${eventRow.note}</p>
            `
          })
        });
      } catch (mailErr) {
        console.warn('Update shipment email skipped:', mailErr.message);
      }
    }

    return res.json({
      ok: true,
      emailSent,
      shipment: { ...existing, ...patch, distance_km: traced.distanceKm, distance_miles: Math.round(traced.distanceKm * 0.621371) },
      event: eventRow
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || String(err) });
  }
});

/* =========================================================
   CUSTOMER SERVICE SUPPORT BRIDGE (Signed-In User -> Telegram + Gmail)
   ========================================================= */
app.get('/api/support/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const key = req.user.email.toLowerCase();
  if (!sseClients.has(key)) sseClients.set(key, new Set());
  sseClients.get(key).add(res);

  req.on('close', () => {
    sseClients.get(key)?.delete(res);
  });
});

app.get('/api/support/messages', requireAuth, async (req, res) => {
  try {
    if (hasSupabase) {
      const { data: tickets } = await supabase.from('support_tickets').select('*').eq('user_email', req.user.email);
      const ticketIds = (tickets || []).map(t => t.id);
      if (!ticketIds.length) return res.json({ messages: [] });
      const { data: msgs } = await supabase
        .from('support_messages')
        .select('*')
        .in('ticket_id', ticketIds)
        .order('created_at', { ascending: true });
      return res.json({ messages: msgs || [] });
    }
    const db = readLocalDB();
    const myTickets = db.support_tickets.filter(t => t.user_email === req.user.email).map(t => t.id);
    const msgs = db.support_messages.filter(m => myTickets.includes(m.ticket_id));
    return res.json({ messages: msgs });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

app.post('/api/support/send', requireAuth, async (req, res) => {
  try {
    const { orderId, message } = req.body;
    if (!message || !message.trim()) return res.status(400).json({ error: 'Message cannot be empty' });

    const ticketId = `TKT-${Math.floor(100000 + Math.random() * 900000)}`;
    const userEmail = req.user.email;
    const userName = req.user.name || userEmail.split('@')[0];

    const msgObj = {
      ticket_id: ticketId,
      sender: 'user',
      sender_label: userName,
      body: message.trim()
    };

    let telegramMsgId = null;
    if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) {
      const tgResp = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: process.env.TELEGRAM_CHAT_ID,
          text:
            `📦 *OrderGO Customer Support*\n` +
            `Ticket: \`${ticketId}\`\n` +
            `Order: \`${orderId || 'General'}\`\n` +
            `From: ${userName} (${userEmail})\n\n` +
            `${message.trim()}\n\n_Reply directly to this message to answer live._`,
          parse_mode: 'Markdown'
        })
      });
      const tgData = await tgResp.json();
      telegramMsgId = tgData?.result?.message_id || null;
    }

    if (hasSupabase) {
      await supabase.from('support_tickets').insert({
        id: ticketId,
        user_email: userEmail,
        user_name: userName,
        order_id: orderId || null,
        telegram_message_id: telegramMsgId
      });
      await supabase.from('support_messages').insert(msgObj);
    } else {
      const db = readLocalDB();
      db.support_tickets.push({ id: ticketId, user_email: userEmail, user_name: userName, order_id: orderId || null, telegram_message_id: telegramMsgId });
      db.support_messages.push(msgObj);
      writeLocalDB(db);
    }

    try {
      await sendEmail({
        channel: 'support',
        to: process.env.SUPPORT_EMAIL || 'customersupportordergo@gmail.com',
        subject: `OrderGO Ticket ${ticketId}: ${userName}`,
        html: buildBrandedEmailHtml({
          badge: 'NEW SUPPORT TICKET',
          title: `Support Inquiry (${ticketId})`,
          bodyHtml: `
            <p style="margin:0 0 8px;font-size:14px;color:#e2e8f0;"><strong>Customer:</strong> ${userName} (<a href="mailto:${userEmail}" style="color:#fdba74;">${userEmail}</a>)</p>
            <p style="margin:0 0 12px;font-size:14px;color:#e2e8f0;"><strong>Order Reference:</strong> ${orderId || 'General'}</p>
            <div style="padding:15px;background:#241342;border-left:4px solid #f97316;border-radius:10px;margin:12px 0;font-size:14px;color:#ffffff;line-height:1.6;">
              ${message.trim()}
            </div>
            <p style="margin:0;font-size:12.5px;color:#94a3b8;">Reply to this ticket directly inside Telegram to push a live answer to the customer's web chat.</p>
          `
        })
      });
    } catch (mailErr) {
      console.warn('Support inbox email skipped:', mailErr.message);
    }

    return res.json({ ok: true, ticketId, message: msgObj });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

/* =========================================================
   TELEGRAM WEBHOOK -> LIVE WEB SSE + USER GMAIL NOTIFICATION
   ========================================================= */
app.post('/api/telegram/webhook', async (req, res) => {
  try {
    const msg = req.body?.message;
    if (!msg?.text) return res.sendStatus(200);

    const agentName = msg.from?.first_name ? `OrderGO Support (${msg.from.first_name})` : 'OrderGO Customer Support';
    let replyBody = msg.text.trim();
    let ticket = null;

    if (hasSupabase) {
      if (msg.reply_to_message?.message_id) {
        const { data } = await supabase
          .from('support_tickets')
          .select('*')
          .eq('telegram_message_id', msg.reply_to_message.message_id)
          .maybeSingle();
        ticket = data;
      } else if (replyBody.startsWith('/reply ')) {
        const parts = replyBody.split(' ');
        const targetId = parts[1];
        replyBody = parts.slice(2).join(' ').trim();
        const { data } = await supabase.from('support_tickets').select('*').eq('id', targetId).maybeSingle();
        ticket = data;
      }
      if (ticket && replyBody) {
        const row = { ticket_id: ticket.id, sender: 'agent', sender_label: agentName, body: replyBody };
        await supabase.from('support_messages').insert(row);
        pushRealtimeToUser(ticket.user_email, row);
      }
    } else {
      const db = readLocalDB();
      if (msg.reply_to_message?.message_id) {
        ticket = db.support_tickets.find(t => t.telegram_message_id === msg.reply_to_message.message_id);
      } else if (replyBody.startsWith('/reply ')) {
        const parts = replyBody.split(' ');
        const targetId = parts[1];
        replyBody = parts.slice(2).join(' ').trim();
        ticket = db.support_tickets.find(t => t.id === targetId);
      }
      if (ticket && replyBody) {
        const row = { ticket_id: ticket.id, sender: 'agent', sender_label: agentName, body: replyBody };
        db.support_messages.push(row);
        writeLocalDB(db);
        pushRealtimeToUser(ticket.user_email, row);
      }
    }

    if (ticket?.user_email && replyBody) {
      await sendEmail({
        channel: 'support',
        to: ticket.user_email,
        subject: `Reply from ${agentName} (Ticket ${ticket.id})`,
        html: buildBrandedEmailHtml({
          badge: 'CUSTOMER SUPPORT REPLY',
          title: `New Reply from ${agentName}`,
          bodyHtml: `
            <p style="margin:0 0 8px;font-size:13.5px;color:#cbd5e1;">
              <strong>Order / Ticket:</strong> ${ticket.order_id || 'General'} (${ticket.id})
            </p>
            <div style="padding:16px;background:#241342;border-left:4px solid #f97316;border-radius:10px;margin:14px 0;font-size:14.5px;color:#ffffff;line-height:1.6;">
              ${replyBody}
            </div>
            <p style="margin:0;font-size:12.5px;color:#94a3b8;">
              This reply is also live inside your OrderGO web account support chat.
            </p>
          `
        })
      });
    }

    return res.sendStatus(200);
  } catch (err) {
    console.error('Telegram webhook error:', err);
    return res.sendStatus(200);
  }
});

// Dedicated Legal & Admin / Agent Portal Routes
app.get(['/privacy', '/privacy-policy'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'privacy.html'));
});

app.get(['/terms', '/terms-and-conditions'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'terms.html'));
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'OrderGO', port: PORT });
});

app.get(['/admin', '/agent'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.listen(PORT, '0.0.0.0', async () => {
  console.log(`OrderGO Express server running on 0.0.0.0:${PORT}`);
  sweepDueArrivals();
  setInterval(sweepDueArrivals, 30000);
  if (process.env.PUBLIC_BASE_URL && process.env.TELEGRAM_BOT_TOKEN) {
    try {
      let base = process.env.PUBLIC_BASE_URL.trim().replace(/\/$/, '');
      if (!/^https?:\/\//i.test(base)) base = `https://${base}`;
      const webhookUrl = `${base}/api/telegram/webhook`;
      await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/setWebhook?url=${encodeURIComponent(webhookUrl)}`);
      console.log(`Telegram webhook registered: ${webhookUrl}`);
    } catch (e) {
      console.warn('Could not auto-register Telegram webhook:', e.message);
    }
  }
});

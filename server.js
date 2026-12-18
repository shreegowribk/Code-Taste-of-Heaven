import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AVAILABLE_TAGS,
  CATEGORIES,
  DELIVERY_FEE,
  DISH_IMAGE_PRESETS,
  FREE_DELIVERY_THRESHOLD,
  MENU_ITEMS,
  PROMO_CODES,
  TAX_RATE,
} from './menu-data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 8095;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const RUNTIME_STATE_PATH = path.join(DATA_DIR, 'sessions.json');
const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : process.env.DATA_DIR
    ? path.join(DATA_DIR, 'uploads')
    : path.join(__dirname, 'assets', 'images', 'uploads');
const SESSION_COOKIE = 'cth_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const CUSTOMER_SESSION_COOKIE = 'cth_customer_session';
const CUSTOMER_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const MAX_BODY_BYTES = 8 * 1024 * 1024; // 8 MB (supports dish photo upload)

const VALID_ORDER_STATUSES = [
  'Confirmed',
  'Preparing',
  'Ready / Out for Delivery',
  'Completed',
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const sessions = new Map();
const customerSessions = new Map();
const customerOtps = new Map();
const lastCustomerOtps = new Map();
const OTP_TTL_MS = 1000 * 60 * 5; // 5 minutes
const adminOrderStreams = new Set();

function loadRuntimeState() {
  try {
    if (!fs.existsSync(RUNTIME_STATE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(RUNTIME_STATE_PATH, 'utf8'));
    const now = Date.now();
    for (const [k, v] of Object.entries(raw.sessions || {})) {
      if (v && v.expiresAt > now) sessions.set(k, v);
    }
    for (const [k, v] of Object.entries(raw.customerSessions || {})) {
      if (v && v.expiresAt > now) customerSessions.set(k, v);
    }
    for (const [k, v] of Object.entries(raw.customerOtps || {})) {
      if (v && v.expiresAt > now) customerOtps.set(k, v);
    }
  } catch (err) {
    console.warn('Could not load runtime session state:', err.message);
  }
}

function saveRuntimeState() {
  try {
    ensureDirectories();
    const now = Date.now();
    const prune = (map) => {
      const out = {};
      for (const [k, v] of map.entries()) {
        if (v && v.expiresAt > now) out[k] = v;
        else map.delete(k);
      }
      return out;
    };
    const payload = {
      sessions: prune(sessions),
      customerSessions: prune(customerSessions),
      customerOtps: prune(customerOtps),
    };
    const tmpPath = `${RUNTIME_STATE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmpPath, RUNTIME_STATE_PATH);
  } catch (err) {
    console.warn('Could not persist runtime session state:', err.message);
  }
}

function buildCookieHeader(req, name, value, maxAgeSeconds) {
  const isHttps =
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https' ||
    Boolean(req.socket?.encrypted);
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}${
    isHttps ? '; Secure' : ''
  }`;
}

function generateFreshOtp(phoneKey) {
  const prev = lastCustomerOtps.get(phoneKey);
  let code = String(crypto.randomInt(100000, 1000000));
  while (code === prev) {
    code = String(crypto.randomInt(100000, 1000000));
  }
  lastCustomerOtps.set(phoneKey, code);
  return code;
}

function broadcastAdminEvent(eventName, payload) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of adminOrderStreams) {
    try {
      res.write(frame);
    } catch {
      adminOrderStreams.delete(res);
    }
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password, salt, expectedHashHex) {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function ensureDirectories() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function defaultPaymentConfig() {
  return {
    upiEnabled: true,
    upiId: '',
    upiPayeeName: 'Code Taste of Heaven',
    upiQrImage: '',
    requireUpiUtr: false,
    codEnabled: true,
    cardOnDeliveryEnabled: true,
  };
}

function publicPaymentSettings() {
  const cfg = db.payment || defaultPaymentConfig();
  return {
    upiEnabled: Boolean(cfg.upiEnabled),
    upiId: String(cfg.upiId || '').trim(),
    upiPayeeName: String(cfg.upiPayeeName || 'Code Taste of Heaven').trim(),
    upiQrImage: String(cfg.upiQrImage || '').trim(),
    requireUpiUtr: Boolean(cfg.requireUpiUtr),
    codEnabled: Boolean(cfg.codEnabled),
    cardOnDeliveryEnabled: Boolean(cfg.cardOnDeliveryEnabled),
  };
}

function defaultWhatsappConfig() {
  return {
    enabled: false,
    provider: 'callmebot',
    phone: '919148946374',
    callmebotApiKey: '',
    metaPhoneNumberId: '',
    metaAccessToken: '',
    webhookUrl: '',
  };
}

function defaultSmsConfig() {
  return {
    enabled: false,
    provider: 'fast2sms',
    fast2smsApiKey: '',
    fast2smsRoute: 'q',
    twilioAccountSid: '',
    twilioAuthToken: '',
    twilioFromNumber: '',
    msg91AuthKey: '',
    msg91TemplateId: '',
    webhookUrl: '',
  };
}

function publicSmsSettings() {
  const cfg = db.sms || defaultSmsConfig();
  return {
    enabled: Boolean(cfg.enabled),
    provider: cfg.provider || 'fast2sms',
    fast2smsRoute: cfg.fast2smsRoute || 'q',
    hasFast2smsKey: Boolean(cfg.fast2smsApiKey),
    twilioAccountSid: cfg.twilioAccountSid || '',
    hasTwilioToken: Boolean(cfg.twilioAuthToken),
    twilioFromNumber: cfg.twilioFromNumber || '',
    msg91TemplateId: cfg.msg91TemplateId || '',
    hasMsg91Key: Boolean(cfg.msg91AuthKey),
    webhookUrl: cfg.webhookUrl || '',
  };
}

function formatE164Phone(phoneRaw, phoneKey) {
  const raw = String(phoneRaw || '').trim();
  if (raw.startsWith('+')) {
    return '+' + raw.replace(/\D/g, '');
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length > 10) return `+${digits}`;
  return `+91${phoneKey}`;
}

function hasSmsCredentials(cfg) {
  if (!cfg) return false;
  if (cfg.provider === 'fast2sms') return Boolean(cfg.fast2smsApiKey);
  if (cfg.provider === 'twilio') {
    return Boolean(cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber);
  }
  if (cfg.provider === 'msg91') return Boolean(cfg.msg91AuthKey && cfg.msg91TemplateId);
  if (cfg.provider === 'webhook') return Boolean(cfg.webhookUrl);
  return false;
}

async function sendCustomerOtpSms(phoneRaw, phoneKey, otpCode) {
  const cfg = db.sms || defaultSmsConfig();
  if (!cfg.enabled) {
    return { sent: false, configured: false, reason: 'SMS OTP gateway is disabled in Admin.' };
  }
  if (!hasSmsCredentials(cfg)) {
    return { sent: false, configured: false, reason: 'Fast2SMS API key / provider credentials are missing.' };
  }

  const message = `Your Code Taste of Heaven login OTP is ${otpCode}. Valid for 5 minutes. Do not share this code.`;
  const e164 = formatE164Phone(phoneRaw, phoneKey);

  try {
    if (cfg.provider === 'fast2sms') {
      if (!cfg.fast2smsApiKey) {
        return { sent: false, configured: true, reason: 'Fast2SMS API key is missing.' };
      }
      const mobile10 = phoneKey.slice(-10);
      const payload =
        cfg.fast2smsRoute === 'otp'
          ? { route: 'otp', variables_values: otpCode, flash: 0, numbers: mobile10 }
          : { route: 'q', message, language: 'english', flash: 0, numbers: mobile10 };
      const resp = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          authorization: cfg.fast2smsApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data.return === false) {
        return {
          sent: false,
          configured: true,
          reason: data.message || `Fast2SMS error (${resp.status})`,
        };
      }
      return { sent: true, configured: true, provider: 'fast2sms' };
    }

    if (cfg.provider === 'twilio') {
      if (!cfg.twilioAccountSid || !cfg.twilioAuthToken || !cfg.twilioFromNumber) {
        return { sent: false, configured: true, reason: 'Twilio SID, Auth Token, or From Number is missing.' };
      }
      const form = new URLSearchParams({
        To: e164,
        From: cfg.twilioFromNumber,
        Body: message,
      });
      const authHeader = Buffer.from(`${cfg.twilioAccountSid}:${cfg.twilioAuthToken}`).toString('base64');
      const resp = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.twilioAccountSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        }
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          sent: false,
          configured: true,
          reason: data.message || `Twilio error (${resp.status})`,
        };
      }
      return { sent: true, configured: true, provider: 'twilio' };
    }

    if (cfg.provider === 'msg91') {
      if (!cfg.msg91AuthKey || !cfg.msg91TemplateId) {
        return { sent: false, configured: true, reason: 'MSG91 Auth Key or Template ID is missing.' };
      }
      const mobile = e164.replace(/^\+/, '');
      const resp = await fetch(
        `https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(
          cfg.msg91TemplateId
        )}&mobile=${encodeURIComponent(mobile)}&otp=${encodeURIComponent(otpCode)}`,
        {
          method: 'POST',
          headers: {
            authkey: cfg.msg91AuthKey,
            'Content-Type': 'application/json',
          },
        }
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data.type === 'error') {
        return {
          sent: false,
          configured: true,
          reason: data.message || `MSG91 error (${resp.status})`,
        };
      }
      return { sent: true, configured: true, provider: 'msg91' };
    }

    if (cfg.provider === 'webhook') {
      if (!cfg.webhookUrl) {
        return { sent: false, configured: true, reason: 'SMS Webhook URL is missing.' };
      }
      const resp = await fetch(cfg.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: e164,
          digits: phoneKey,
          otp: otpCode,
          message,
        }),
      });
      if (!resp.ok) {
        return { sent: false, configured: true, reason: `SMS Webhook returned ${resp.status}` };
      }
      return { sent: true, configured: true, provider: 'webhook' };
    }

    return { sent: false, configured: true, reason: `Unknown SMS provider: ${cfg.provider}` };
  } catch (err) {
    return { sent: false, configured: true, reason: err.message || 'Network error calling SMS API.' };
  }
}

function loadOrInitDb() {
  ensureDirectories();
  if (fs.existsSync(DB_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      if (parsed && Array.isArray(parsed.menuItems) && parsed.admin) {
        parsed.orders = Array.isArray(parsed.orders) ? parsed.orders : [];
        parsed.customers = Array.isArray(parsed.customers) ? parsed.customers : [];
        parsed.whatsapp = { ...defaultWhatsappConfig(), ...(parsed.whatsapp || {}) };
        parsed.sms = { ...defaultSmsConfig(), ...(parsed.sms || {}) };
        parsed.payment = { ...defaultPaymentConfig(), ...(parsed.payment || {}) };
        return parsed;
      }
    } catch (err) {
      console.error('Failed to parse db.json, re-initializing:', err);
    }
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const initialDb = {
    admin: {
      userId: 'nandan',
      salt,
      passwordHash: hashPassword('Heaven@2026', salt),
    },
    whatsapp: defaultWhatsappConfig(),
    sms: defaultSmsConfig(),
    payment: defaultPaymentConfig(),
    menuItems: structuredClone(MENU_ITEMS),
    customers: [],
    orders: [],
  };
  saveDb(initialDb);
  return initialDb;
}

function saveDb(database) {
  ensureDirectories();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(database, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

let db = loadOrInitDb();
loadRuntimeState();

setInterval(() => {
  saveRuntimeState();
}, 10 * 60 * 1000).unref();

function formatOrderWhatsAppText(order) {
  const phones = order.altPhone ? `${order.phone} / Alt: ${order.altPhone}` : order.phone;
  const deliveryLine =
    order.fulfillment === 'delivery'
      ? `Delivery: ${order.address}${order.landmark ? ` (${order.landmark})` : ''}`
      : 'Type: Takeaway Pickup';
  const mapLine =
    order.fulfillment === 'delivery' && order.location
      ? `Map Pin: https://maps.google.com/?q=${order.location.lat},${order.location.lng}`
      : '';

  const lines = [
    `*NEW ORDER #${order.id}* — Code Taste of Heaven`,
    `Guest: ${order.guestName} (${phones})`,
    deliveryLine,
    ...(mapLine ? [mapLine] : []),
    '',
    '*Items:*',
    ...order.items.map((item) => {
      const extras = [item.spice, ...(item.addons || []).map((a) => `+${a.label}`)].filter(Boolean).join(', ');
      const note = item.notes ? ` [Note: ${item.notes}]` : '';
      return `- ${item.qty}x ${item.name}${extras ? ` (${extras})` : ''}${note} = Rs.${(item.unitPrice * item.qty).toFixed(0)}`;
    }),
    '',
    `Total: Rs.${order.totals.total} (${order.paymentMethod} - ${order.paymentStatus}${order.utr ? ` · UTR: ${order.utr}` : ''})`,
  ];
  return lines.join('\n');
}

async function sendWhatsAppAlert(text, { force = false } = {}) {
  const cfg = db.whatsapp || defaultWhatsappConfig();
  if (!force && !cfg.enabled) {
    return { sent: false, reason: 'WhatsApp auto-alerts are disabled.' };
  }

  const phone = String(cfg.phone || '').replace(/[^0-9]/g, '');
  if (!phone) {
    return { sent: false, reason: 'WhatsApp phone number is not configured.' };
  }

  try {
    if (cfg.provider === 'callmebot') {
      if (!cfg.callmebotApiKey) {
        return { sent: false, reason: 'CallMeBot API key is missing.' };
      }
      const apiUrl = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(
        phone
      )}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(cfg.callmebotApiKey)}`;
      const resp = await fetch(apiUrl);
      const bodyText = await resp.text();
      if (!resp.ok) {
        return { sent: false, reason: `CallMeBot error (${resp.status}): ${bodyText.slice(0, 140)}` };
      }
      return { sent: true, provider: 'callmebot' };
    }

    if (cfg.provider === 'meta') {
      if (!cfg.metaPhoneNumberId || !cfg.metaAccessToken) {
        return { sent: false, reason: 'Meta Phone Number ID or Access Token is missing.' };
      }
      const resp = await fetch(
        `https://graph.facebook.com/v20.0/${encodeURIComponent(cfg.metaPhoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.metaAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: phone,
            type: 'text',
            text: { body: text },
          }),
        }
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          sent: false,
          reason: data?.error?.message || `Meta WhatsApp API error (${resp.status})`,
        };
      }
      return { sent: true, provider: 'meta' };
    }

    if (cfg.provider === 'webhook') {
      if (!cfg.webhookUrl) {
        return { sent: false, reason: 'Webhook URL is missing.' };
      }
      const resp = await fetch(cfg.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, text }),
      });
      if (!resp.ok) {
        return { sent: false, reason: `Webhook returned ${resp.status}` };
      }
      return { sent: true, provider: 'webhook' };
    }

    return { sent: false, reason: `Unknown WhatsApp provider: ${cfg.provider}` };
  } catch (err) {
    return { sent: false, reason: err.message || 'Network error calling WhatsApp API.' };
  }
}

function publicWhatsappSettings() {
  const cfg = db.whatsapp || defaultWhatsappConfig();
  return {
    enabled: Boolean(cfg.enabled),
    provider: cfg.provider || 'callmebot',
    phone: cfg.phone || '919148946374',
    metaPhoneNumberId: cfg.metaPhoneNumberId || '',
    webhookUrl: cfg.webhookUrl || '',
    hasCallmebotKey: Boolean(cfg.callmebotApiKey),
    hasMetaToken: Boolean(cfg.metaAccessToken),
  };
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function persistDataUrlImageIfNeeded(imageInput, dishId) {
  const raw = String(imageInput || '').trim();
  if (!raw) return '';
  const match = raw.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return raw;

  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 5 * 1024 * 1024) {
    throw new Error('Uploaded image exceeds 5 MB limit.');
  }

  ensureDirectories();
  const safeBase = slugify(dishId) || 'dish';
  const filename = `${safeBase}-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
  return `./assets/images/uploads/${filename}`;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

function normalizePhone(raw) {
  let digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function getAuthenticatedCustomer(req) {
  const cookies = parseCookies(req);
  const token = cookies[CUSTOMER_SESSION_COOKIE];
  if (!token) return null;
  const session = customerSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    customerSessions.delete(token);
    return null;
  }
  return session;
}

function getAuthenticatedAdmin(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON request body'));
      }
    });
    req.on('error', reject);
  });
}

function normalizeDishPayload(body, existingId = null) {
  const name = String(body.name || '').trim();
  const price = Number(body.price);
  const validCategories = new Set(CATEGORIES.filter((c) => c.id !== 'all').map((c) => c.id));
  const category = validCategories.has(body.category) ? body.category : 'veg-starters';

  if (!name) throw new Error('Dish name is required.');
  if (!Number.isFinite(price) || price <= 0) throw new Error('Valid positive price is required.');

  const id = existingId || `${slugify(name) || 'dish'}-${Date.now().toString(36)}`;
  const tags = Array.isArray(body.tags)
    ? body.tags.filter((t) => AVAILABLE_TAGS.includes(t))
    : [];
  const spiceLabel = String(body.spiceLabel || 'Preparation').trim() || 'Preparation';
  const spiceLevels =
    Array.isArray(body.spiceLevels) && body.spiceLevels.length > 0
      ? body.spiceLevels.map((s) => String(s).trim()).filter(Boolean)
      : ['Standard'];
  const options = Array.isArray(body.options)
    ? body.options
        .map((opt, idx) => {
          const label = String(opt?.label || '').trim();
          const optPrice = Number(opt?.price) || 0;
          if (!label) return null;
          return {
            id: String(opt?.id || `${slugify(label) || 'addon'}-${idx + 1}`),
            label,
            price: Math.max(0, Math.round(optPrice * 100) / 100),
          };
        })
        .filter(Boolean)
    : [];

  const image = persistDataUrlImageIfNeeded(body.image, id);

  return {
    id,
    name,
    category,
    price: Math.round(price * 100) / 100,
    image,
    tags,
    spiceLabel,
    spiceLevels,
    options,
    visible: body.visible !== false,
  };
}

function generateOrderId() {
  let id;
  const existingIds = new Set(db.orders.map((o) => o.id));
  do {
    id = `CTH-${Math.floor(1000 + Math.random() * 9000)}`;
  } while (existingIds.has(id));
  return id;
}

function priceOrderServerSide(body) {
  const guestName = String(body.guestName || '').trim();
  const phone = String(body.phone || '').trim();
  const altPhone = String(body.altPhone || '').trim().slice(0, 24);
  const fulfillment = body.fulfillment === 'delivery' ? 'delivery' : 'pickup';
  const address = String(body.address || '').trim();
  const landmark = String(body.landmark || '').trim().slice(0, 160);
  let location = null;
  if (
    body.location &&
    Number.isFinite(Number(body.location.lat)) &&
    Number.isFinite(Number(body.location.lng))
  ) {
    const lat = Number(body.location.lat);
    const lng = Number(body.location.lng);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      location = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }
  const paymentCfg = publicPaymentSettings();
  const requestedMethod = String(body.paymentMethod || '').trim();
  const allowedMethods = [];
  if (paymentCfg.upiEnabled) allowedMethods.push('UPI / QR Pay');
  if (paymentCfg.codEnabled) allowedMethods.push('Cash on Delivery / Pickup');
  if (paymentCfg.cardOnDeliveryEnabled) allowedMethods.push('Card on Delivery / Pickup');

  let paymentMethod = allowedMethods[0] || 'Cash on Delivery / Pickup';
  if (allowedMethods.includes(requestedMethod)) {
    paymentMethod = requestedMethod;
  } else if (requestedMethod && allowedMethods.length === 0) {
    paymentMethod = requestedMethod;
  }

  const utr =
    paymentMethod === 'UPI / QR Pay'
      ? String(body.utr || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)
      : '';
  if (paymentMethod === 'UPI / QR Pay' && paymentCfg.requireUpiUtr && !utr) {
    throw new Error('Please pay on the UPI QR code and enter your UTR / Transaction ID.');
  }
  const paymentStatus =
    paymentMethod === 'UPI / QR Pay'
      ? utr
        ? 'Pending Verification'
        : 'Awaiting UPI Payment'
      : 'Pay on Delivery / Pickup';

  const rawItems = Array.isArray(body.items) ? body.items : [];

  if (!guestName) throw new Error('Full name is required.');
  if (!phone) throw new Error('Phone number is required.');
  if (fulfillment === 'delivery' && !address) {
    throw new Error('Delivery address is required for delivery orders.');
  }
  if (rawItems.length === 0) throw new Error('Order must contain at least one item.');

  const visibleMenuById = new Map(
    db.menuItems.filter((item) => item.visible !== false).map((item) => [item.id, item])
  );

  const pricedItems = rawItems.map((entry) => {
    const dish = visibleMenuById.get(entry.dishId);
    if (!dish) {
      throw new Error(`Dish "${entry.name || entry.dishId}" is unavailable.`);
    }
    const qty = Math.floor(Number(entry.qty));
    if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
      throw new Error(`Invalid quantity for "${dish.name}".`);
    }

    const validOptsById = new Map((dish.options || []).map((o) => [o.id, o]));
    const selectedAddons = Array.isArray(entry.addonIds)
      ? entry.addonIds.map((id) => validOptsById.get(id)).filter(Boolean)
      : [];

    const addonsCost = selectedAddons.reduce((sum, opt) => sum + opt.price, 0);
    const unitPrice = Math.round((dish.price + addonsCost) * 100) / 100;
    const spice = String(entry.spice || dish.spiceLevels?.[0] || 'Standard').trim();
    const notes = String(entry.notes || '').trim().slice(0, 300);

    return {
      dishId: dish.id,
      name: dish.name,
      image: dish.image || '',
      basePrice: dish.price,
      unitPrice,
      spice,
      addons: selectedAddons,
      notes,
      qty,
    };
  });

  const subtotal = pricedItems.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);

  let discount = 0;
  let appliedPromo = null;
  const rawPromo = String(body.promoCode || '').trim().toUpperCase();
  if (rawPromo && PROMO_CODES[rawPromo]) {
    const promo = PROMO_CODES[rawPromo];
    if (subtotal >= promo.minSubtotal) {
      appliedPromo = promo.code;
      discount =
        promo.type === 'percent' ? subtotal * (promo.value / 100) : Math.min(promo.value, subtotal);
    }
  }

  const discountedSubtotal = Math.max(0, subtotal - discount);
  const qualifiesFreeDelivery = subtotal >= FREE_DELIVERY_THRESHOLD;
  const deliveryFee = fulfillment === 'delivery' && !qualifiesFreeDelivery ? DELIVERY_FEE : 0;
  const tax = discountedSubtotal * TAX_RATE;

  let tip = 0;
  if (body.isCustomTip) {
    tip = Math.max(0, Number(body.customTip) || 0);
  } else {
    const pct = Math.max(0, Math.min(100, Number(body.tipPercent) || 0));
    tip = discountedSubtotal * (pct / 100);
  }

  const round2 = (n) => Math.round(n * 100) / 100;
  const total = discountedSubtotal + deliveryFee + tax + tip;

  return {
    id: generateOrderId(),
    guestName,
    phone,
    altPhone,
    address: fulfillment === 'delivery' ? address : '',
    landmark: fulfillment === 'delivery' ? landmark : '',
    location: fulfillment === 'delivery' ? location : null,
    paymentMethod,
    paymentStatus,
    utr,
    fulfillment,
    promoCode: appliedPromo,
    status: 'Confirmed',
    createdAt: new Date().toISOString(),
    items: pricedItems,
    totals: {
      subtotal: round2(subtotal),
      discount: round2(discount),
      deliveryFee: round2(deliveryFee),
      tax: round2(tax),
      tip: round2(tip),
      total: round2(total),
    },
  };
}

function serveStaticFile(reqPath, res) {
  if (reqPath.startsWith('/assets/images/uploads/')) {
    const fileName = path.basename(reqPath.slice('/assets/images/uploads/'.length));
    const uploadedPath = path.resolve(UPLOAD_DIR, fileName);
    if (uploadedPath.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(uploadedPath)) {
      const ext = path.extname(uploadedPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(uploadedPath).pipe(res);
      return;
    }
  }

  let cleanRel = reqPath.replace(/^\/+/, '');
  if (reqPath === '/') cleanRel = 'index.html';
  else if (reqPath === '/admin' || reqPath === '/admin/') cleanRel = 'admin.html';
  const resolved = path.resolve(__dirname, cleanRel);

  // Security: prevent path traversal & block sensitive backend files
  if (!resolved.startsWith(__dirname + path.sep) && resolved !== path.join(__dirname, 'index.html')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const relFromRoot = path.relative(__dirname, resolved);
  if (
    relFromRoot.startsWith('data') ||
    relFromRoot === 'server.js' ||
    relFromRoot === 'package.json' ||
    path.basename(relFromRoot).startsWith('.')
  ) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(resolved).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = (req.method || 'GET').toUpperCase();

  try {
    if (method === 'GET' && (pathname === '/healthz' || pathname === '/api/health')) {
      return sendJson(res, 200, {
        ok: true,
        status: 'healthy',
        uptimeSeconds: Math.floor(process.uptime()),
        menuCount: db.menuItems.length,
        orderCount: db.orders.length,
      });
    }

    // Public Menu & Config API
    if (method === 'GET' && pathname === '/api/menu') {
      const visibleItems = db.menuItems.filter((item) => item.visible !== false);
      return sendJson(res, 200, {
        menuItems: visibleItems,
        config: {
          categories: CATEGORIES,
          availableTags: AVAILABLE_TAGS,
          imagePresets: DISH_IMAGE_PRESETS,
          promoCodes: PROMO_CODES,
          taxRate: TAX_RATE,
          deliveryFee: DELIVERY_FEE,
          freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
          payment: publicPaymentSettings(),
        },
      });
    }

    // Geocode Proxy (OpenStreetMap Nominatim for Search & Reverse Geocode)
    if (method === 'GET' && pathname === '/api/geocode/search') {
      const q = String(url.searchParams.get('q') || '').trim();
      if (q.length < 2) return sendJson(res, 200, { results: [] });
      const nomUrl =
        `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=in` +
        `&viewbox=77.35,13.18,77.80,12.75&q=${encodeURIComponent(q)}`;
      const resp = await fetch(nomUrl, {
        headers: { 'User-Agent': 'CodeTasteOfHeaven/1.0 (nandancgiragp@gmail.com)' },
      });
      if (!resp.ok) return sendJson(res, 502, { error: 'Address search service unavailable.' });
      const rows = await resp.json();
      const results = Array.isArray(rows)
        ? rows.map((r) => ({
            displayName: r.display_name,
            lat: Number(r.lat),
            lon: Number(r.lon),
          }))
        : [];
      return sendJson(res, 200, { results });
    }

    if (method === 'GET' && pathname === '/api/geocode/reverse') {
      const lat = Number(url.searchParams.get('lat'));
      const lon = Number(url.searchParams.get('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return sendJson(res, 400, { error: 'Valid lat and lon are required.' });
      }
      const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lon)}`;
      const resp = await fetch(nomUrl, {
        headers: { 'User-Agent': 'CodeTasteOfHeaven/1.0 (nandancgiragp@gmail.com)' },
      });
      if (!resp.ok) return sendJson(res, 502, { error: 'Reverse geocode unavailable.' });
      const data = await resp.json();
      return sendJson(res, 200, {
        displayName: data.display_name || `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
        lat,
        lon,
      });
    }

    // Place Order (server-side price validation & persistence)
    if (method === 'POST' && pathname === '/api/orders') {
      const body = await readJsonBody(req);
      const order = priceOrderServerSide(body);
      const custSession = getAuthenticatedCustomer(req);
      if (custSession) {
        order.customerId = custSession.customerId;
        const custRecord = db.customers.find((c) => c.id === custSession.customerId);
        if (custRecord && !custRecord.name && order.guestName) {
          custRecord.name = order.guestName;
          custSession.name = order.guestName;
        }
      }
      db.orders.unshift(order);
      saveDb(db);
      console.log(`[NEW ORDER] #${order.id} · ${order.guestName} · ₹${order.totals.total} (${order.fulfillment})`);
      broadcastAdminEvent('new-order', { order });
      // Dispatch automatic WhatsApp alert asynchronously if configured & enabled
      sendWhatsAppAlert(formatOrderWhatsAppText(order)).then((result) => {
        if (result.sent) {
          console.log(`[WHATSAPP SENT] #${order.id} via ${result.provider}`);
        } else if (db.whatsapp?.enabled) {
          console.warn(`[WHATSAPP FAILED] #${order.id}: ${result.reason}`);
        }
      });
      return sendJson(res, 201, { order });
    }

    // Public single-order lookup for customer order status tracking
    if (method === 'GET' && pathname.startsWith('/api/orders/')) {
      const orderId = decodeURIComponent(pathname.slice('/api/orders/'.length)).trim();
      const order = db.orders.find((o) => o.id === orderId);
      if (!order) return sendJson(res, 404, { error: 'Order not found.' });
      return sendJson(res, 200, {
        id: order.id,
        status: order.status,
        fulfillment: order.fulfillment,
        createdAt: order.createdAt,
      });
    }

    // Customer Auth (Phone + OTP) & Order History Endpoints
    if (method === 'GET' && pathname === '/api/customer/session') {
      const cust = getAuthenticatedCustomer(req);
      return sendJson(res, 200, {
        authenticated: Boolean(cust),
        customer: cust ? { id: cust.customerId, name: cust.name, phone: cust.phone } : null,
      });
    }

    if (method === 'POST' && pathname === '/api/customer/send-otp') {
      const body = await readJsonBody(req);
      const phoneRaw = String(body.phone || '').trim();
      const phoneKey = normalizePhone(phoneRaw);
      if (phoneKey.length < 10 || phoneKey.length > 13) {
        return sendJson(res, 400, { error: 'Please enter a valid 10-digit phone number.' });
      }

      customerOtps.delete(phoneKey);
      saveRuntimeState();
      const code = generateFreshOtp(phoneKey);
      const nonce = crypto.randomBytes(6).toString('hex');
      const expiresAt = Date.now() + OTP_TTL_MS;
      customerOtps.set(phoneKey, {
        code,
        nonce,
        phoneRaw,
        expiresAt,
        attempts: 0,
      });
      saveRuntimeState();

      const smsResult = await sendCustomerOtpSms(phoneRaw, phoneKey, code);
      if (smsResult.configured && !smsResult.sent) {
        customerOtps.delete(phoneKey);
      saveRuntimeState();
        console.warn(`[CUSTOMER OTP SMS FAILED] ${phoneRaw}: ${smsResult.reason}`);
        return sendJson(res, 502, { error: `Failed to send OTP SMS: ${smsResult.reason}` });
      }

      console.log(
        `[CUSTOMER OTP] ${phoneRaw} (${phoneKey}) -> ${code} (SMS: ${
          smsResult.sent ? smsResult.provider : 'on-screen delivery'
        })`
      );

      const responseBody = {
        ok: true,
        phone: phoneRaw,
        smsSent: Boolean(smsResult.sent),
        provider: smsResult.sent ? smsResult.provider : null,
        nonce,
        expiresAt,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      };
      if (!smsResult.sent) {
        responseBody.fallbackOtp = code;
      }
      return sendJson(res, 200, responseBody);
    }

    if (method === 'POST' && pathname === '/api/customer/verify-otp') {
      const body = await readJsonBody(req);
      const phoneRaw = String(body.phone || '').trim();
      const phoneKey = normalizePhone(phoneRaw);
      const submittedOtp = String(body.otp || '').replace(/\D/g, '');

      if (phoneKey.length < 10 || phoneKey.length > 13) {
        return sendJson(res, 400, { error: 'Please enter a valid 10-digit phone number.' });
      }
      if (submittedOtp.length !== 6) {
        return sendJson(res, 400, { error: 'Please enter the 6-digit OTP.' });
      }

      const otpRecord = customerOtps.get(phoneKey);
      if (!otpRecord || otpRecord.expiresAt < Date.now()) {
        customerOtps.delete(phoneKey);
      saveRuntimeState();
        return sendJson(res, 401, { error: 'OTP expired or not requested. Please request a new OTP.' });
      }

      if (otpRecord.code !== submittedOtp) {
        otpRecord.attempts += 1;
        if (otpRecord.attempts >= 5) {
          customerOtps.delete(phoneKey);
      saveRuntimeState();
          return sendJson(res, 429, { error: 'Too many invalid attempts. Please generate a new OTP.' });
        }
        const left = 5 - otpRecord.attempts;
        return sendJson(res, 401, {
          error: `Incorrect OTP. ${left} attempt${left === 1 ? '' : 's'} left.`,
        });
      }

      customerOtps.delete(phoneKey);
      saveRuntimeState();

      let customer = db.customers.find((c) => c.phoneKey === phoneKey);
      if (!customer) {
        const pastOrder = db.orders.find((o) => normalizePhone(o.phone) === phoneKey && o.guestName);
        customer = {
          id: `CUST-${Date.now().toString(36)}`,
          name: pastOrder ? pastOrder.guestName : '',
          phone: otpRecord.phoneRaw || phoneRaw,
          phoneKey,
          createdAt: new Date().toISOString(),
        };
        db.customers.push(customer);
        saveDb(db);
      }

      const token = crypto.randomBytes(32).toString('hex');
      customerSessions.set(token, {
        customerId: customer.id,
        name: customer.name || '',
        phone: customer.phone,
        phoneKey: customer.phoneKey,
        expiresAt: Date.now() + CUSTOMER_SESSION_TTL_MS,
      });
      saveRuntimeState();

      return sendJson(
        res,
        200,
        {
          authenticated: true,
          customer: { id: customer.id, name: customer.name || '', phone: customer.phone },
        },
        {
          'Set-Cookie': buildCookieHeader(
            req,
            CUSTOMER_SESSION_COOKIE,
            token,
            Math.floor(CUSTOMER_SESSION_TTL_MS / 1000)
          ),
        }
      );
    }

    if (method === 'POST' && pathname === '/api/customer/logout') {
      const cookies = parseCookies(req);
      const token = cookies[CUSTOMER_SESSION_COOKIE];
      if (token) {
        const sess = customerSessions.get(token);
        if (sess?.phoneKey) {
          customerOtps.delete(sess.phoneKey);
        }
        customerSessions.delete(token);
        saveRuntimeState();
      }
      return sendJson(
        res,
        200,
        { authenticated: false, customer: null },
        {
          'Set-Cookie': buildCookieHeader(req, CUSTOMER_SESSION_COOKIE, '', 0),
        }
      );
    }

    if (method === 'GET' && pathname === '/api/customer/orders') {
      const cust = getAuthenticatedCustomer(req);
      if (!cust) {
        return sendJson(res, 401, { error: 'Please sign in to view your orders.' });
      }
      const myOrders = db.orders.filter(
        (o) => o.customerId === cust.customerId || normalizePhone(o.phone) === cust.phoneKey
      );
      return sendJson(res, 200, { orders: myOrders });
    }

    // Admin Auth Endpoints
    if (method === 'GET' && pathname === '/api/admin/session') {
      const session = getAuthenticatedAdmin(req);
      return sendJson(res, 200, {
        authenticated: Boolean(session),
        userId: session ? session.userId : null,
      });
    }

    if (method === 'POST' && pathname === '/api/admin/login') {
      const body = await readJsonBody(req);
      const userId = String(body.userId || '').trim().toLowerCase();
      const password = String(body.password || '');

      if (
        userId !== db.admin.userId.toLowerCase() ||
        !verifyPassword(password, db.admin.salt, db.admin.passwordHash)
      ) {
        return sendJson(res, 401, { error: 'Invalid User ID or Password.' });
      }

      const token = crypto.randomBytes(32).toString('hex');
      sessions.set(token, { userId: db.admin.userId, expiresAt: Date.now() + SESSION_TTL_MS });
      saveRuntimeState();

      return sendJson(
        res,
        200,
        { authenticated: true, userId: db.admin.userId },
        {
          'Set-Cookie': buildCookieHeader(req, SESSION_COOKIE, token, Math.floor(SESSION_TTL_MS / 1000)),
        }
      );
    }

    if (method === 'POST' && pathname === '/api/admin/logout') {
      const cookies = parseCookies(req);
      if (cookies[SESSION_COOKIE]) {
        sessions.delete(cookies[SESSION_COOKIE]);
        saveRuntimeState();
      }
      return sendJson(
        res,
        200,
        { authenticated: false },
        { 'Set-Cookie': buildCookieHeader(req, SESSION_COOKIE, '', 0) }
      );
    }

    // Protected Admin Endpoints
    if (pathname.startsWith('/api/admin/')) {
      const session = getAuthenticatedAdmin(req);
      if (!session) {
        return sendJson(res, 401, { error: 'Admin authentication required.' });
      }

      if (method === 'GET' && pathname === '/api/admin/payment') {
        return sendJson(res, 200, { payment: publicPaymentSettings() });
      }

      if (method === 'POST' && pathname === '/api/admin/payment') {
        const body = await readJsonBody(req);
        const upiEnabled = Boolean(body.upiEnabled);
        const codEnabled = Boolean(body.codEnabled);
        const cardOnDeliveryEnabled = Boolean(body.cardOnDeliveryEnabled);
        if (!upiEnabled && !codEnabled && !cardOnDeliveryEnabled) {
          return sendJson(res, 400, { error: 'Enable at least one payment method.' });
        }
        const upiId = String(body.upiId || '').trim();
        if (upiId && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(upiId)) {
          return sendJson(res, 400, { error: 'Enter a valid UPI ID (example: 9148946374@ybl).' });
        }
        const upiPayeeName =
          String(body.upiPayeeName || 'Code Taste of Heaven').trim() || 'Code Taste of Heaven';
        const curPay = db.payment || defaultPaymentConfig();
        const upiQrImage =
          body.upiQrImage !== undefined
            ? persistDataUrlImageIfNeeded(body.upiQrImage, 'upi-qr')
            : curPay.upiQrImage || '';
        const requireUpiUtr = Boolean(body.requireUpiUtr);

        db.payment = {
          upiEnabled,
          upiId,
          upiPayeeName,
          upiQrImage,
          requireUpiUtr,
          codEnabled,
          cardOnDeliveryEnabled,
        };
        saveDb(db);
        return sendJson(res, 200, { payment: publicPaymentSettings() });
      }

      if (method === 'GET' && pathname === '/api/admin/whatsapp') {
        return sendJson(res, 200, { whatsapp: publicWhatsappSettings() });
      }

      if (method === 'POST' && pathname === '/api/admin/whatsapp') {
        const body = await readJsonBody(req);
        const cur = db.whatsapp || defaultWhatsappConfig();
        const provider = ['callmebot', 'meta', 'webhook'].includes(body.provider)
          ? body.provider
          : cur.provider;
        const phone = String(body.phone ?? cur.phone).replace(/[^0-9]/g, '');
        if (!phone) {
          return sendJson(res, 400, { error: 'WhatsApp phone number with country code is required (e.g. 919148946374).' });
        }

        db.whatsapp = {
          enabled: Boolean(body.enabled),
          provider,
          phone,
          callmebotApiKey:
            typeof body.callmebotApiKey === 'string' && body.callmebotApiKey.trim()
              ? body.callmebotApiKey.trim()
              : cur.callmebotApiKey,
          metaPhoneNumberId:
            body.metaPhoneNumberId !== undefined
              ? String(body.metaPhoneNumberId).trim()
              : cur.metaPhoneNumberId,
          metaAccessToken:
            typeof body.metaAccessToken === 'string' && body.metaAccessToken.trim()
              ? body.metaAccessToken.trim()
              : cur.metaAccessToken,
          webhookUrl:
            body.webhookUrl !== undefined ? String(body.webhookUrl).trim() : cur.webhookUrl,
        };
        saveDb(db);
        return sendJson(res, 200, { whatsapp: publicWhatsappSettings() });
      }

      if (method === 'POST' && pathname === '/api/admin/whatsapp/test') {
        const result = await sendWhatsAppAlert(
          'Test Alert — Code Taste of Heaven Cloud Kitchen WhatsApp notifications are active!',
          { force: true }
        );
        if (!result.sent) {
          return sendJson(res, 400, { error: result.reason });
        }
        return sendJson(res, 200, { ok: true, provider: result.provider });
      }

      if (method === 'GET' && pathname === '/api/admin/sms') {
        return sendJson(res, 200, { sms: publicSmsSettings() });
      }

      if (method === 'POST' && pathname === '/api/admin/sms') {
        const body = await readJsonBody(req);
        const cur = db.sms || defaultSmsConfig();
        const provider = ['fast2sms', 'twilio', 'msg91', 'webhook'].includes(body.provider)
          ? body.provider
          : cur.provider;
        const fast2smsRoute = ['otp', 'q'].includes(body.fast2smsRoute)
          ? body.fast2smsRoute
          : cur.fast2smsRoute;

        const nextSms = {
          enabled: Boolean(body.enabled),
          provider,
          fast2smsRoute,
          fast2smsApiKey:
            typeof body.fast2smsApiKey === 'string' && body.fast2smsApiKey.trim()
              ? body.fast2smsApiKey.trim()
              : cur.fast2smsApiKey,
          twilioAccountSid:
            body.twilioAccountSid !== undefined
              ? String(body.twilioAccountSid).trim()
              : cur.twilioAccountSid,
          twilioAuthToken:
            typeof body.twilioAuthToken === 'string' && body.twilioAuthToken.trim()
              ? body.twilioAuthToken.trim()
              : cur.twilioAuthToken,
          twilioFromNumber:
            body.twilioFromNumber !== undefined
              ? String(body.twilioFromNumber).trim()
              : cur.twilioFromNumber,
          msg91AuthKey:
            typeof body.msg91AuthKey === 'string' && body.msg91AuthKey.trim()
              ? body.msg91AuthKey.trim()
              : cur.msg91AuthKey,
          msg91TemplateId:
            body.msg91TemplateId !== undefined
              ? String(body.msg91TemplateId).trim()
              : cur.msg91TemplateId,
          webhookUrl:
            body.webhookUrl !== undefined ? String(body.webhookUrl).trim() : cur.webhookUrl,
        };
        if (nextSms.enabled && !hasSmsCredentials(nextSms)) {
          return sendJson(res, 400, {
            error: 'Paste your Fast2SMS API key (or selected provider credentials) before enabling SMS OTP.',
          });
        }
        db.sms = nextSms;
        saveDb(db);
        return sendJson(res, 200, { sms: publicSmsSettings() });
      }

      if (method === 'POST' && pathname === '/api/admin/sms/test') {
        const body = await readJsonBody(req);
        const testPhone = String(body.phone || '9148946374').trim();
        const testKey = normalizePhone(testPhone);
        if (testKey.length < 10) {
          return sendJson(res, 400, { error: 'Enter a valid 10-digit test mobile number.' });
        }
        const testCode = String(crypto.randomInt(100000, 1000000));
        const cur = db.sms || defaultSmsConfig();
        if (!cur.enabled) {
          return sendJson(res, 400, { error: 'Enable SMS OTP Gateway and save settings first.' });
        }
        if (!hasSmsCredentials(cur)) {
          return sendJson(res, 400, {
            error: 'Paste your Fast2SMS API key and click Save SMS Settings first.',
          });
        }
        const result = await sendCustomerOtpSms(testPhone, testKey, testCode);
        if (!result.sent) {
          return sendJson(res, 400, { error: result.reason });
        }
        return sendJson(res, 200, { ok: true, provider: result.provider, phone: testPhone });
      }

      if (method === 'POST' && pathname === '/api/admin/password') {
        const body = await readJsonBody(req);
        const currentPassword = String(body.currentPassword || '');
        const newPassword = String(body.newPassword || '');
        if (!verifyPassword(currentPassword, db.admin.salt, db.admin.passwordHash)) {
          return sendJson(res, 400, { error: 'Current password is incorrect.' });
        }
        if (newPassword.length < 6) {
          return sendJson(res, 400, { error: 'New password must be at least 6 characters.' });
        }
        const newSalt = crypto.randomBytes(16).toString('hex');
        db.admin.salt = newSalt;
        db.admin.passwordHash = hashPassword(newPassword, newSalt);
        saveDb(db);
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'GET' && pathname === '/api/admin/menu') {
        return sendJson(res, 200, { menuItems: db.menuItems });
      }

      if (method === 'POST' && pathname === '/api/admin/menu') {
        const body = await readJsonBody(req);
        const dish = normalizeDishPayload(body);
        db.menuItems.unshift(dish);
        saveDb(db);
        return sendJson(res, 201, { dish, menuItems: db.menuItems });
      }

      if (method === 'POST' && pathname === '/api/admin/menu/import') {
        const body = await readJsonBody(req);
        if (!Array.isArray(body.menuItems)) {
          return sendJson(res, 400, { error: 'Expected menuItems array.' });
        }
        db.menuItems = body.menuItems.map((item) => normalizeDishPayload(item, item.id || null));
        saveDb(db);
        return sendJson(res, 200, { menuItems: db.menuItems });
      }

      if (method === 'DELETE' && pathname === '/api/admin/menu') {
        db.menuItems = [];
        saveDb(db);
        return sendJson(res, 200, { menuItems: [] });
      }

      if (method === 'PUT' && pathname.startsWith('/api/admin/menu/')) {
        const id = decodeURIComponent(pathname.slice('/api/admin/menu/'.length));
        const idx = db.menuItems.findIndex((d) => d.id === id);
        if (idx === -1) return sendJson(res, 404, { error: 'Dish not found.' });
        const body = await readJsonBody(req);
        const updated = normalizeDishPayload(body, id);
        db.menuItems[idx] = updated;
        saveDb(db);
        return sendJson(res, 200, { dish: updated, menuItems: db.menuItems });
      }

      if (
        method === 'PATCH' &&
        pathname.startsWith('/api/admin/menu/') &&
        pathname.endsWith('/visibility')
      ) {
        const id = decodeURIComponent(
          pathname.slice('/api/admin/menu/'.length, -'/visibility'.length)
        );
        const dish = db.menuItems.find((d) => d.id === id);
        if (!dish) return sendJson(res, 404, { error: 'Dish not found.' });
        dish.visible = dish.visible === false;
        saveDb(db);
        return sendJson(res, 200, { dish, menuItems: db.menuItems });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/admin/menu/')) {
        const id = decodeURIComponent(pathname.slice('/api/admin/menu/'.length));
        const prevLen = db.menuItems.length;
        db.menuItems = db.menuItems.filter((d) => d.id !== id);
        if (db.menuItems.length === prevLen) {
          return sendJson(res, 404, { error: 'Dish not found.' });
        }
        saveDb(db);
        return sendJson(res, 200, { menuItems: db.menuItems });
      }

      if (method === 'GET' && pathname === '/api/admin/orders/stream') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
        adminOrderStreams.add(res);
        const heartbeat = setInterval(() => {
          try {
            res.write(': ping\n\n');
          } catch {
            clearInterval(heartbeat);
            adminOrderStreams.delete(res);
          }
        }, 25000);
        req.on('close', () => {
          clearInterval(heartbeat);
          adminOrderStreams.delete(res);
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/orders') {
        return sendJson(res, 200, {
          orders: db.orders,
          validStatuses: VALID_ORDER_STATUSES,
        });
      }

      if (
        method === 'PATCH' &&
        pathname.startsWith('/api/admin/orders/') &&
        pathname.endsWith('/status')
      ) {
        const id = decodeURIComponent(
          pathname.slice('/api/admin/orders/'.length, -'/status'.length)
        );
        const order = db.orders.find((o) => o.id === id);
        if (!order) return sendJson(res, 404, { error: 'Order not found.' });
        const body = await readJsonBody(req);
        if (!VALID_ORDER_STATUSES.includes(body.status)) {
          return sendJson(res, 400, { error: 'Invalid order status.' });
        }
        order.status = body.status;
        saveDb(db);
        broadcastAdminEvent('order-updated', { order });
        return sendJson(res, 200, { order });
      }

      if (
        method === 'PATCH' &&
        pathname.startsWith('/api/admin/orders/') &&
        pathname.endsWith('/payment')
      ) {
        const id = decodeURIComponent(
          pathname.slice('/api/admin/orders/'.length, -'/payment'.length)
        );
        const order = db.orders.find((o) => o.id === id);
        if (!order) return sendJson(res, 404, { error: 'Order not found.' });
        const body = await readJsonBody(req);
        const allowed = ['Paid', 'Pending Verification', 'Awaiting UPI Payment', 'Pay on Delivery / Pickup'];
        if (!allowed.includes(body.paymentStatus)) {
          return sendJson(res, 400, { error: 'Invalid payment status.' });
        }
        order.paymentStatus = body.paymentStatus;
        saveDb(db);
        broadcastAdminEvent('order-updated', { order });
        return sendJson(res, 200, { order });
      }

      return sendJson(res, 404, { error: 'Unknown admin API endpoint.' });
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'Unknown API endpoint.' });
    }

    // Serve Static Frontend
    serveStaticFile(pathname, res);
  } catch (err) {
    console.error(`[${method} ${pathname}]`, err);
    sendJson(res, 400, { error: err.message || 'Request failed.' });
  }
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

function shutdownServer(signal) {
  console.log(`[SERVER] Received ${signal}, saving state and shutting down cleanly...`);
  saveRuntimeState();
  for (const stream of adminOrderStreams) {
    try {
      stream.end();
    } catch {
      // ignore closed stream
    }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', () => shutdownServer('SIGTERM'));
process.on('SIGINT', () => shutdownServer('SIGINT'));
process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED REJECTION]', reason);
});

server.listen(PORT, HOST, () => {
  console.log(`Code Taste of Heaven server running on http://${HOST}:${PORT}`);
});

import {
  AVAILABLE_TAGS,
  CATEGORIES,
  DISH_IMAGE_PRESETS,
} from './menu-data.js';
import { generateQrSvg } from './qr-code.js';

const state = {
  adminMenuItems: [],
  adminOrders: [],
  validOrderStatuses: ['Confirmed', 'Preparing', 'Ready / Out for Delivery', 'Completed'],
  authenticated: false,
  activeTab: null,
  editingDishId: null,
  soundEnabled: true,
  unreadOrders: 0,
  orderStream: null,
  whatsappPhone: '919148946374',
  selectedDayKey: '',
  filterOrdersByDay: false,
};

const DEFAULT_TITLE = 'Admin Portal — Code Taste of Heaven';

async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const fmt = (amount) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// DOM Elements
const loginViewEl = document.getElementById('adminLoginView');
const dashboardViewEl = document.getElementById('adminDashboardView');
const signOutBtnEl = document.getElementById('adminSignOutBtn');
const livePillEl = document.getElementById('adminLivePill');
const soundToggleBtnEl = document.getElementById('adminSoundToggleBtn');
const notifyBtnEl = document.getElementById('adminNotifyBtn');
const alertBannerEl = document.getElementById('newOrderAlertBanner');
const alertTitleEl = document.getElementById('newOrderAlertTitle');
const alertDetailsEl = document.getElementById('newOrderAlertDetails');
const waAlertBannerLinkEl = document.getElementById('waAlertBannerLink');

const loginFormEl = document.getElementById('adminLoginForm');
const userIdEl = document.getElementById('adminUserId');
const passwordEl = document.getElementById('adminPassword');
const loginErrorEl = document.getElementById('adminLoginError');
const togglePasswordBtnEl = document.getElementById('toggleAdminPasswordBtn');

const dishFormEl = document.getElementById('adminDishForm');
const formTitleEl = document.getElementById('adminFormTitle');
const cancelEditBtnEl = document.getElementById('adminCancelEditBtn');
const dishNameEl = document.getElementById('adminDishName');
const dishCategoryEl = document.getElementById('adminDishCategory');
const dishPriceEl = document.getElementById('adminDishPrice');
const imagePresetEl = document.getElementById('adminImagePreset');
const imageUrlEl = document.getElementById('adminImageUrl');
const imageFileEl = document.getElementById('adminImageFile');
const tagsGridEl = document.getElementById('adminTagsGrid');
const spiceLabelEl = document.getElementById('adminSpiceLabel');
const spiceLevelsEl = document.getElementById('adminSpiceLevels');
const addonsContainerEl = document.getElementById('adminAddonsContainer');
const dishVisibleEl = document.getElementById('adminDishVisible');
const saveDishBtnEl = document.getElementById('adminSaveDishBtn');
const inventoryStatsEl = document.getElementById('adminInventoryStats');
const inventoryListEl = document.getElementById('adminInventoryList');

const ordersCountEl = document.getElementById('adminOrdersCount');
const ordersListEl = document.getElementById('adminOrdersList');
const passwordFormEl = document.getElementById('adminPasswordForm');
const passwordMsgEl = document.getElementById('adminPasswordMsg');
const waFormEl = document.getElementById('adminWhatsappForm');
const waEnabledEl = document.getElementById('waEnabled');
const waPhoneEl = document.getElementById('waPhone');
const waProviderEl = document.getElementById('waProvider');
const waCallmebotKeyEl = document.getElementById('waCallmebotKey');
const waMetaPhoneIdEl = document.getElementById('waMetaPhoneId');
const waMetaTokenEl = document.getElementById('waMetaToken');
const waWebhookUrlEl = document.getElementById('waWebhookUrl');
const waStatusPillEl = document.getElementById('waStatusPill');
const waMsgEl = document.getElementById('waMsg');
const smsFormEl = document.getElementById('adminSmsForm');
const smsEnabledEl = document.getElementById('smsEnabled');
const smsProviderEl = document.getElementById('smsProvider');
const smsFast2smsRouteEl = document.getElementById('smsFast2smsRoute');
const smsFast2smsKeyEl = document.getElementById('smsFast2smsKey');
const smsTwilioSidEl = document.getElementById('smsTwilioSid');
const smsTwilioFromEl = document.getElementById('smsTwilioFrom');
const smsTwilioTokenEl = document.getElementById('smsTwilioToken');
const smsMsg91TemplateIdEl = document.getElementById('smsMsg91TemplateId');
const smsMsg91KeyEl = document.getElementById('smsMsg91Key');
const smsWebhookUrlEl = document.getElementById('smsWebhookUrl');
const smsTestPhoneEl = document.getElementById('smsTestPhone');
const smsStatusPillEl = document.getElementById('smsStatusPill');
const smsMsgEl = document.getElementById('smsMsg');
const payFormEl = document.getElementById('adminPaymentForm');
const payUpiEnabledEl = document.getElementById('payUpiEnabled');
const payUpiIdEl = document.getElementById('payUpiId');
const payUpiNameEl = document.getElementById('payUpiName');
const payQrImageUrlEl = document.getElementById('payQrImageUrl');
const payQrImageFileEl = document.getElementById('payQrImageFile');
const payRequireUtrEl = document.getElementById('payRequireUtr');
const adminQrPreviewBoxEl = document.getElementById('adminQrPreviewBox');
const payCodEnabledEl = document.getElementById('payCodEnabled');
const payCardEnabledEl = document.getElementById('payCardEnabled');
const payStatusPillEl = document.getElementById('payStatusPill');
const payMsgEl = document.getElementById('payMsg');
const toastEl = document.getElementById('toast');
const liveStorefrontLinkEl = document.getElementById('adminLiveStorefrontLink');
const livePortalLinkEl = document.getElementById('adminLivePortalLink');
const copyStorefrontUrlBtnEl = document.getElementById('copyStorefrontUrlBtn');
const copyAdminPortalUrlBtnEl = document.getElementById('copyAdminPortalUrlBtn');
const dailyOrdersLabelEl = document.getElementById('adminDailyOrdersLabel');
const dailyOrderCountEl = document.getElementById('adminDailyOrderCount');
const dailyOrdersSubEl = document.getElementById('adminDailyOrdersSub');
const dailyAmountLabelEl = document.getElementById('adminDailyAmountLabel');
const dailyRevenueAmountEl = document.getElementById('adminDailyRevenueAmount');
const dailyPaymentSubEl = document.getElementById('adminDailyPaymentSub');
const dailyDateInputEl = document.getElementById('adminDailyDateInput');
const dailyTodayBtnEl = document.getElementById('adminDailyTodayBtn');
const filterByDayCheckboxEl = document.getElementById('adminFilterByDayCheckbox');

let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function updateLiveAdminLinks() {
  const origin = window.location.origin;
  const storefrontUrl = `${origin}/`;
  const adminUrl = `${origin}/admin`;
  if (liveStorefrontLinkEl) {
    liveStorefrontLinkEl.href = storefrontUrl;
    liveStorefrontLinkEl.textContent = storefrontUrl;
  }
  if (livePortalLinkEl) {
    livePortalLinkEl.href = adminUrl;
    livePortalLinkEl.textContent = adminUrl;
  }
}

async function copyUrlWithToast(url, label) {
  try {
    await navigator.clipboard.writeText(url);
    showToast(`${label} copied!`);
  } catch {
    showToast(url);
  }
}

function getLocalDateKey(input = new Date()) {
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDayBadgeLabel(dayKey) {
  const todayKey = getLocalDateKey(new Date());
  if (dayKey === todayKey) return 'Today';
  const [y, m, d] = String(dayKey || '').split('-').map(Number);
  if (!y || !m || !d) return dayKey;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function renderDailyOrderSummary() {
  const todayKey = getLocalDateKey(new Date());
  if (!state.selectedDayKey) {
    state.selectedDayKey = todayKey;
  }
  if (dailyDateInputEl && dailyDateInputEl.value !== state.selectedDayKey) {
    dailyDateInputEl.value = state.selectedDayKey;
  }

  const dayOrders = state.adminOrders.filter(
    (order) => getLocalDateKey(order.createdAt || order.placedAt) === state.selectedDayKey
  );
  const dayTotal = dayOrders.reduce((sum, order) => sum + (Number(order.totals?.total) || 0), 0);
  const paidTotal = dayOrders
    .filter((o) => o.paymentStatus === 'Paid')
    .reduce((sum, o) => sum + (Number(o.totals?.total) || 0), 0);
  const pendingTotal = Math.max(0, dayTotal - paidTotal);

  const labelSuffix = formatDayBadgeLabel(state.selectedDayKey);
  dailyOrdersLabelEl.textContent = `Orders (${labelSuffix})`;
  dailyOrderCountEl.textContent = String(dayOrders.length);
  dailyOrdersSubEl.textContent = `${state.adminOrders.length} all-time total`;

  dailyAmountLabelEl.textContent = `Amount (${labelSuffix})`;
  dailyRevenueAmountEl.textContent = fmt(dayTotal);
  dailyPaymentSubEl.textContent = `Paid: ${fmt(paidTotal)} · Pending: ${fmt(pendingTotal)}`;

  return dayOrders;
}

function initAdminControls() {
  updateLiveAdminLinks();
  state.selectedDayKey = getLocalDateKey(new Date());
  if (dailyDateInputEl) dailyDateInputEl.value = state.selectedDayKey;
  renderDailyOrderSummary();
  const editableCategories = CATEGORIES.filter((c) => c.id !== 'all');
  dishCategoryEl.innerHTML = editableCategories
    .map((c) => `<option value="${c.id}">${c.label}</option>`)
    .join('');

  imagePresetEl.innerHTML =
    '<option value="">No Photo (Emblem)</option>' +
    DISH_IMAGE_PRESETS.map((p) => `<option value="${p.value}">${p.label}</option>`).join('');
  imageUrlEl.value = '';

  tagsGridEl.innerHTML = AVAILABLE_TAGS.map(
    (tag) => `
      <label class="admin-tag-option">
        <input type="checkbox" value="${escapeHtml(tag)}" />
        <span>${escapeHtml(tag)}</span>
      </label>
    `
  ).join('');
}

let audioCtx = null;
async function unlockAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

document.addEventListener('pointerdown', () => {
  unlockAudio();
}, { passive: true });

async function playOrderChime() {
  if (!state.soundEnabled) return;
  try {
    const ctx = await unlockAudio();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Dynamics compressor + boosted master gain for clear, high-volume kitchen alerts without clipping
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, now);
    compressor.knee.setValueAtTime(6, now);
    compressor.ratio.setValueAtTime(12, now);
    compressor.attack.setValueAtTime(0.002, now);
    compressor.release.setValueAtTime(0.15, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1.8, now);
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // Double ascending bell burst (A5 -> C#6 -> E6 -> A6) with bright overtones for mobile & laptop speakers
    const bursts = [0, 0.72];
    const notes = [880, 1108.73, 1318.51, 1760];

    bursts.forEach((burstOffset) => {
      notes.forEach((freq, idx) => {
        const start = now + burstOffset + idx * 0.11;
        const duration = idx === notes.length - 1 ? 0.48 : 0.28;

        const mainOsc = ctx.createOscillator();
        const harmonicOsc = ctx.createOscillator();
        const noteGain = ctx.createGain();
        const harmonicGain = ctx.createGain();

        mainOsc.type = 'triangle';
        mainOsc.frequency.setValueAtTime(freq, start);

        harmonicOsc.type = 'sine';
        harmonicOsc.frequency.setValueAtTime(freq * 2, start);

        noteGain.gain.setValueAtTime(0.001, start);
        noteGain.gain.exponentialRampToValueAtTime(0.85, start + 0.015);
        noteGain.gain.exponentialRampToValueAtTime(0.001, start + duration);

        harmonicGain.gain.setValueAtTime(0.001, start);
        harmonicGain.gain.exponentialRampToValueAtTime(0.45, start + 0.012);
        harmonicGain.gain.exponentialRampToValueAtTime(0.001, start + duration * 0.75);

        mainOsc.connect(noteGain);
        harmonicOsc.connect(harmonicGain);
        noteGain.connect(masterGain);
        harmonicGain.connect(masterGain);

        mainOsc.start(start);
        harmonicOsc.start(start);
        mainOsc.stop(start + duration + 0.03);
        harmonicOsc.stop(start + duration + 0.03);
      });
    });
  } catch {
    // ignore audio errors
  }
}

function updateNotifyButtonLabel() {
  if (!('Notification' in window)) {
    notifyBtnEl.style.display = 'none';
    return;
  }
  if (Notification.permission === 'granted') {
    notifyBtnEl.textContent = 'Desktop Alerts: ON';
    notifyBtnEl.style.borderColor = 'rgba(123, 214, 150, 0.5)';
    notifyBtnEl.style.color = '#7bd696';
  } else if (Notification.permission === 'denied') {
    notifyBtnEl.textContent = 'Alerts Blocked in Browser';
  } else {
    notifyBtnEl.textContent = 'Enable Desktop Alerts';
  }
}

function sendDesktopNotification(order) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const summary = order.items.map((i) => `${i.qty}x ${i.name}`).join(', ');
    const n = new Notification(`New Order #${order.id} · ${fmt(order.totals.total)}`, {
      body: `${order.guestName} (Delivery): ${summary}`,
      tag: `order-${order.id}`,
      requireInteraction: true,
    });
    n.onclick = () => {
      window.focus();
      setAdminTab('orders');
      n.close();
    };
  } catch {
    // ignore notification errors
  }
}

function buildWhatsAppShareUrl(order) {
  const phones = order.altPhone ? `${order.phone} / Alt: ${order.altPhone}` : order.phone;
  const deliveryLine = `Delivery: ${order.address}${order.landmark ? ` (${order.landmark})` : ''}`;
  const mapLine =
    order.fulfillment === 'delivery' && order.location
      ? `Map Pin: https://maps.google.com/?q=${order.location.lat},${order.location.lng}`
      : '';
  const lines = [
    `*ORDER #${order.id}* — Code Taste of Heaven`,
    `Guest: ${order.guestName} (${phones})`,
    deliveryLine,
    ...(mapLine ? [mapLine] : []),
    ...order.items.map((i) => {
      const extras = [i.spice, ...(i.addons || []).map((a) => `+${a.label}`)].filter(Boolean).join(', ');
      return `• ${i.qty}x ${i.name}${extras ? ` (${extras})` : ''} = ${fmt(i.unitPrice * i.qty)}`;
    }),
    `Total: ${fmt(order.totals.total)} (${order.paymentMethod})`,
  ];
  const phone = String(state.whatsappPhone || '919148946374').replace(/[^0-9]/g, '');
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function handleIncomingOrder(order) {
  if (!state.adminOrders.some((o) => o.id === order.id)) {
    state.adminOrders = [order, ...state.adminOrders];
  }
  renderOrders();
  playOrderChime();
  sendDesktopNotification(order);

  state.unreadOrders += 1;
  document.title = `(${state.unreadOrders}) New Order #${order.id} — Code Taste of Heaven`;

  const itemsSummary = order.items.map((i) => `${i.qty}x ${i.name}`).join(', ');
  alertTitleEl.textContent = `New Order #${order.id} · ${fmt(order.totals.total)}`;
  alertDetailsEl.textContent = `${order.guestName} (${order.phone}) · Delivery — ${itemsSummary}`;
  waAlertBannerLinkEl.href = buildWhatsAppShareUrl(order);
  alertBannerEl.style.display = 'flex';
  showToast(`New Order #${order.id} received!`);
}

function connectOrderStream() {
  disconnectOrderStream();
  if (!window.EventSource) return;

  const es = new EventSource('/api/admin/orders/stream');
  state.orderStream = es;

  es.addEventListener('connected', () => {
    livePillEl.style.display = 'inline-flex';
  });

  es.addEventListener('new-order', (e) => {
    try {
      const { order } = JSON.parse(e.data);
      if (order) handleIncomingOrder(order);
    } catch {
      // ignore parse errors
    }
  });

  es.addEventListener('order-updated', (e) => {
    try {
      const { order } = JSON.parse(e.data);
      if (!order) return;
      state.adminOrders = state.adminOrders.map((o) => (o.id === order.id ? order : o));
      renderOrders();
    } catch {
      // ignore
    }
  });

  es.onerror = () => {
    livePillEl.style.display = 'none';
  };
}

function disconnectOrderStream() {
  if (state.orderStream) {
    state.orderStream.close();
    state.orderStream = null;
  }
  livePillEl.style.display = 'none';
}

function setView(authenticated) {
  state.authenticated = authenticated;
  loginViewEl.style.display = authenticated ? 'none' : 'block';
  dashboardViewEl.style.display = authenticated ? 'block' : 'none';
  signOutBtnEl.style.display = authenticated ? 'inline-flex' : 'none';
  soundToggleBtnEl.style.display = authenticated ? 'inline-flex' : 'none';
  notifyBtnEl.style.display = authenticated ? 'inline-flex' : 'none';

  if (authenticated) {
    setAdminTab(null);
    updateNotifyButtonLabel();
    connectOrderStream();
  } else {
    setAdminTab(null);
    disconnectOrderStream();
    alertBannerEl.style.display = 'none';
    state.unreadOrders = 0;
    document.title = DEFAULT_TITLE;
    loginFormEl.reset();
    passwordEl.type = 'password';
    togglePasswordBtnEl.textContent = 'Show';
    loginErrorEl.textContent = '';
    userIdEl.focus();
  }
}

function setAdminTab(tab) {
  state.activeTab = tab || null;
  document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.classList.toggle('active', Boolean(tab) && btn.dataset.adminTab === tab);
  });
  const emptyStageEl = document.getElementById('adminEmptyStage');
  if (emptyStageEl) {
    emptyStageEl.style.display = tab ? 'none' : 'block';
  }
  document.getElementById('adminTabMenu').style.display = tab === 'menu' ? 'block' : 'none';
  document.getElementById('adminTabOrders').style.display = tab === 'orders' ? 'block' : 'none';
  document.getElementById('adminTabPayments').style.display = tab === 'payments' ? 'block' : 'none';
  document.getElementById('adminTabAlerts').style.display = tab === 'alerts' ? 'block' : 'none';
  document.getElementById('adminTabAccount').style.display = tab === 'account' ? 'block' : 'none';
  if (tab === 'orders') {
    state.unreadOrders = 0;
    document.title = DEFAULT_TITLE;
    alertBannerEl.style.display = 'none';
    refreshOrders();
  }
}

function addAddonRow(label = '', price = '') {
  const row = document.createElement('div');
  row.className = 'admin-addon-row';
  row.innerHTML = `
    <input type="text" class="addon-label-input" placeholder="Add-on name (e.g., Extra Cheese)" value="${escapeHtml(label)}" />
    <input type="number" class="addon-price-input" min="0" step="1" placeholder="₹ Price" value="${escapeHtml(price)}" />
    <button type="button" class="admin-mini-btn danger remove-addon-row" aria-label="Remove add-on">&times;</button>
  `;
  row.querySelector('.remove-addon-row').addEventListener('click', () => row.remove());
  addonsContainerEl.appendChild(row);
}

function resetForm() {
  state.editingDishId = null;
  dishFormEl.reset();
  formTitleEl.textContent = 'Add New Dish';
  saveDishBtnEl.textContent = 'Add Dish to Menu';
  cancelEditBtnEl.style.display = 'none';
  imagePresetEl.value = '';
  imageUrlEl.value = '';
  dishVisibleEl.checked = true;
  tagsGridEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = false;
  });
  addonsContainerEl.innerHTML = '';
}

function loadDishIntoForm(dishId) {
  const dish = state.adminMenuItems.find((d) => d.id === dishId);
  if (!dish) return;

  state.editingDishId = dish.id;
  formTitleEl.textContent = `Editing: ${dish.name}`;
  saveDishBtnEl.textContent = 'Save Changes';
  cancelEditBtnEl.style.display = 'inline-block';

  dishNameEl.value = dish.name;
  dishCategoryEl.value = dish.category;
  dishPriceEl.value = dish.price;
  imageUrlEl.value = dish.image || '';
  imagePresetEl.value = DISH_IMAGE_PRESETS.some((p) => p.value === dish.image) ? dish.image : '';
  spiceLabelEl.value = dish.spiceLabel || '';
  spiceLevelsEl.value = (dish.spiceLevels || []).join(', ');
  dishVisibleEl.checked = dish.visible !== false;

  const tagSet = new Set(dish.tags || []);
  tagsGridEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = tagSet.has(cb.value);
  });

  addonsContainerEl.innerHTML = '';
  (dish.options || []).forEach((opt) => addAddonRow(opt.label, opt.price));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderInventory() {
  const total = state.adminMenuItems.length;
  const visibleCount = state.adminMenuItems.filter((d) => d.visible !== false).length;
  const hiddenCount = total - visibleCount;

  inventoryStatsEl.textContent =
    total === 0 ? '0 dishes' : `${visibleCount} Visible · ${hiddenCount} Hidden`;

  if (total === 0) {
    inventoryListEl.innerHTML = `
      <div class="empty-state" style="padding: 1.8rem 1rem;">
        <h3 style="font-size: 1.25rem;">No dishes added yet</h3>
        <p style="font-size: 0.84rem; margin-bottom: 0;">Fill out the form on the left to add your first dish.</p>
      </div>
    `;
    return;
  }

  inventoryListEl.innerHTML = state.adminMenuItems
    .map((dish) => {
      const isVisible = dish.visible !== false;
      const catLabel = CATEGORIES.find((c) => c.id === dish.category)?.label || dish.category;

      return `
        <div class="admin-dish-row ${isVisible ? '' : 'is-hidden'}">
          ${dish.image ? `<img src="${escapeHtml(dish.image)}" alt="${escapeHtml(dish.name)}" />` : ''}
          <div>
            <div class="admin-dish-head">
              <strong>${escapeHtml(dish.name)}</strong>
              <span style="color: var(--gold-bright); font-weight: 700; font-size: 0.88rem;">${fmt(dish.price)}</span>
            </div>
            <div class="admin-dish-meta">
              ${escapeHtml(catLabel)} · ${isVisible ? 'Visible to Guests' : 'Hidden from Guests'} · ${
                dish.image ? 'Photo Added' : 'No Photo Yet'
              }
            </div>
            <div class="admin-dish-actions">
              <button type="button" class="admin-mini-btn" data-admin-toggle="${escapeHtml(dish.id)}">
                ${isVisible ? 'Hide' : 'Show'}
              </button>
              <button type="button" class="admin-mini-btn" data-admin-edit="${escapeHtml(dish.id)}">Edit</button>
              <button type="button" class="admin-mini-btn danger" data-admin-delete="${escapeHtml(dish.id)}">Delete</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderOrders() {
  const dayOrders = renderDailyOrderSummary();
  const visibleOrders = state.filterOrdersByDay ? dayOrders : state.adminOrders;
  ordersCountEl.textContent = visibleOrders.length;

  if (visibleOrders.length === 0) {
    ordersListEl.innerHTML = `
      <div class="empty-state" style="padding: 2rem 1rem;">
        <h3 style="font-size: 1.25rem;">${
          state.filterOrdersByDay
            ? `No orders on ${escapeHtml(formatDayBadgeLabel(state.selectedDayKey))}`
            : 'No incoming orders yet'
        }</h3>
        <p style="font-size: 0.86rem; margin-bottom: 0;">${
          state.filterOrdersByDay
            ? 'Uncheck "Show only this day" or pick another date above to view other orders.'
            : 'Orders placed by guests on the storefront will appear here.'
        }</p>
      </div>
    `;
    return;
  }

  ordersListEl.innerHTML = visibleOrders
    .map((order) => {
      const itemsText = order.items
        .map((i) => {
          const extras = [i.spice, ...(i.addons || []).map((a) => `+${a.label}`)].filter(Boolean).join(', ');
          return `${i.qty}x ${escapeHtml(i.name)}${extras ? ` (${escapeHtml(extras)})` : ''}`;
        })
        .join(' · ');

      const timeStr = new Date(order.createdAt || order.placedAt).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });

      const statusOptions = state.validOrderStatuses
        .map(
          (st) =>
            `<option value="${escapeHtml(st)}" ${order.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
        )
        .join('');

      const isPaid = order.paymentStatus === 'Paid';
      const payBadgeColor = isPaid ? '#7bd696' : 'var(--gold-bright)';

      return `
        <div class="admin-order-card">
          <div class="admin-order-head">
            <div>
              <strong style="color: var(--gold-bright);">#${escapeHtml(order.id)}</strong>
              <span style="margin-left: 0.5rem; font-weight: 600;">${escapeHtml(order.guestName)}</span>
              <span style="margin-left: 0.45rem; font-size: 0.8rem; color: var(--text-muted-light);">
                (${escapeHtml(order.phone)}${order.altPhone ? ` / Alt: ${escapeHtml(order.altPhone)}` : ''} · ${timeStr})
              </span>
            </div>
            <strong style="color: var(--gold-bright);">${fmt(order.totals.total)}</strong>
          </div>
          <div class="admin-order-items">${itemsText}</div>
          <div class="admin-order-footer">
            <span>
              ${`Delivery: ${escapeHtml(order.address)}${order.landmark ? ` (${escapeHtml(order.landmark)})` : ''}`} · ${escapeHtml(order.paymentMethod)}
              (<strong style="color: ${payBadgeColor};">${escapeHtml(order.paymentStatus || 'Pending')}</strong>${
        order.utr ? ` · UTR: ${escapeHtml(order.utr)}` : ''
      })
              ${
                order.fulfillment === 'delivery' && order.location
                  ? ` · <a href="https://maps.google.com/?q=${order.location.lat},${order.location.lng}" target="_blank" rel="noopener" style="color: var(--gold-bright); text-decoration: underline;">View Map Pin</a>`
                  : ''
              }
            </span>
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <button
                type="button"
                class="admin-mini-btn"
                data-order-payment="${escapeHtml(order.id)}"
                data-next-payment="${isPaid ? 'Pay on Delivery' : 'Paid'}"
                style="padding: 0.36rem 0.65rem;"
              >
                ${isPaid ? 'Mark Unpaid' : 'Mark Paid'}
              </button>
              <a
                href="${escapeHtml(buildWhatsAppShareUrl(order))}"
                target="_blank"
                rel="noopener"
                class="admin-mini-btn"
                style="padding: 0.36rem 0.65rem; border-color: rgba(123, 214, 150, 0.45); color: #7bd696;"
              >
                WhatsApp
              </a>
              <select class="admin-status-select" data-order-status="${escapeHtml(order.id)}" aria-label="Order status for ${escapeHtml(order.id)}">
                ${statusOptions}
              </select>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function syncWhatsappProviderFields() {
  const p = waProviderEl.value;
  document.getElementById('waCallmebotGroup').style.display = p === 'callmebot' ? 'flex' : 'none';
  document.getElementById('waMetaGroup').style.display = p === 'meta' ? 'flex' : 'none';
  document.getElementById('waWebhookGroup').style.display = p === 'webhook' ? 'flex' : 'none';
}

function applyWhatsappSettings(wa) {
  if (!wa) return;
  state.whatsappPhone = wa.phone || '919148946374';
  waEnabledEl.checked = Boolean(wa.enabled);
  waPhoneEl.value = wa.phone || '919148946374';
  waProviderEl.value = wa.provider || 'callmebot';
  waMetaPhoneIdEl.value = wa.metaPhoneNumberId || '';
  waWebhookUrlEl.value = wa.webhookUrl || '';
  waCallmebotKeyEl.value = '';
  waMetaTokenEl.value = '';
  waCallmebotKeyEl.placeholder = wa.hasCallmebotKey
    ? 'Saved ✓ (enter new key to replace)'
    : 'Paste CallMeBot API key';
  waMetaTokenEl.placeholder = wa.hasMetaToken
    ? 'Saved ✓ (enter new token to replace)'
    : 'Paste Meta permanent token';
  waStatusPillEl.textContent = wa.enabled ? 'Auto-Alerts ON' : 'Inactive';
  waStatusPillEl.style.color = wa.enabled ? '#7bd696' : 'var(--text-muted-light)';
  syncWhatsappProviderFields();
}

function syncSmsProviderFields() {
  const p = smsProviderEl.value;
  document.getElementById('smsFast2smsRouteGroup').style.display = p === 'fast2sms' ? 'flex' : 'none';
  document.getElementById('smsFast2smsGroup').style.display = p === 'fast2sms' ? 'flex' : 'none';
  document.getElementById('smsTwilioGroup').style.display = p === 'twilio' ? 'flex' : 'none';
  document.getElementById('smsMsg91Group').style.display = p === 'msg91' ? 'flex' : 'none';
  document.getElementById('smsWebhookGroup').style.display = p === 'webhook' ? 'flex' : 'none';
}

function applySmsSettings(sms) {
  if (!sms) return;
  smsEnabledEl.checked = Boolean(sms.enabled);
  smsProviderEl.value = sms.provider || 'fast2sms';
  smsFast2smsRouteEl.value = sms.fast2smsRoute || 'otp';
  smsTwilioSidEl.value = sms.twilioAccountSid || '';
  smsTwilioFromEl.value = sms.twilioFromNumber || '';
  smsMsg91TemplateIdEl.value = sms.msg91TemplateId || '';
  smsWebhookUrlEl.value = sms.webhookUrl || '';
  smsFast2smsKeyEl.value = '';
  smsTwilioTokenEl.value = '';
  smsMsg91KeyEl.value = '';
  smsFast2smsKeyEl.placeholder = sms.hasFast2smsKey
    ? 'Saved ✓ (enter new key to replace)'
    : 'Paste Fast2SMS API key';
  smsTwilioTokenEl.placeholder = sms.hasTwilioToken
    ? 'Saved ✓ (enter new token to replace)'
    : 'Paste Auth Token';
  smsMsg91KeyEl.placeholder = sms.hasMsg91Key
    ? 'Saved ✓ (enter new key to replace)'
    : 'Paste MSG91 Auth Key';
  smsStatusPillEl.textContent = sms.enabled ? 'SMS OTP Active' : 'Inactive';
  smsStatusPillEl.style.color = sms.enabled ? '#7bd696' : 'var(--text-muted-light)';
  syncSmsProviderFields();
}

function renderAdminQrPreview() {
  const customQr = payQrImageUrlEl.value.trim();
  const upiId = payUpiIdEl.value.trim();
  const name = payUpiNameEl.value.trim() || 'Code Taste of Heaven';

  if (customQr) {
    adminQrPreviewBoxEl.style.display = 'flex';
    adminQrPreviewBoxEl.innerHTML = `
      <div class="qr-card"><img src="${escapeHtml(customQr)}" alt="Uploaded UPI QR" /></div>
      <span class="qr-caption">Uploaded Static GPay / PhonePe QR</span>
    `;
    return;
  }

  if (upiId && /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(upiId)) {
    const uri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(name)}&cu=INR`;
    adminQrPreviewBoxEl.style.display = 'flex';
    adminQrPreviewBoxEl.innerHTML = `
      <div class="qr-card">${generateQrSvg(uri, { sizePx: 148 })}</div>
      <span class="qr-caption">Live Dynamic QR Preview (${escapeHtml(upiId)})</span>
    `;
    return;
  }

  adminQrPreviewBoxEl.style.display = 'none';
  adminQrPreviewBoxEl.innerHTML = '';
}

function applyPaymentSettings(pay) {
  if (!pay) return;
  payUpiEnabledEl.checked = Boolean(pay.upiEnabled);
  payUpiIdEl.value = pay.upiId || '';
  payUpiNameEl.value = pay.upiPayeeName || 'Code Taste of Heaven';
  payQrImageUrlEl.value = pay.upiQrImage || '';
  payRequireUtrEl.checked = Boolean(pay.requireUpiUtr);
  payCodEnabledEl.checked = Boolean(pay.codEnabled);
  payCardEnabledEl.checked = Boolean(pay.cardOnDeliveryEnabled);
  const count = [pay.upiEnabled, pay.codEnabled, pay.cardOnDeliveryEnabled].filter(Boolean).length;
  payStatusPillEl.textContent = `${count} Enabled`;
  renderAdminQrPreview();
}

async function refreshAdminData() {
  const [menuRes, ordersRes, waRes, smsRes, payRes] = await Promise.all([
    api('/api/admin/menu'),
    api('/api/admin/orders'),
    api('/api/admin/whatsapp'),
    api('/api/admin/sms'),
    api('/api/admin/payment'),
  ]);
  state.adminMenuItems = menuRes.menuItems || [];
  state.adminOrders = ordersRes.orders || [];
  if (Array.isArray(ordersRes.validStatuses)) {
    state.validOrderStatuses = ordersRes.validStatuses;
  }
  applyWhatsappSettings(waRes.whatsapp);
  applySmsSettings(smsRes.sms);
  applyPaymentSettings(payRes.payment);
  renderInventory();
  renderOrders();
}

async function refreshOrders() {
  try {
    const ordersRes = await api('/api/admin/orders');
    state.adminOrders = ordersRes.orders || [];
    renderOrders();
  } catch (err) {
    if (err.status === 401) setView(false);
    else showToast(err.message);
  }
}

async function bootstrap() {
  initAdminControls();
  try {
    const sess = await api('/api/admin/session');
    if (sess.authenticated) {
      setView(true);
      await refreshAdminData();
      return;
    }
  } catch {
    // ignore
  }
  setView(false);
}

// Event Listeners
togglePasswordBtnEl.addEventListener('click', () => {
  const isHidden = passwordEl.type === 'password';
  passwordEl.type = isHidden ? 'text' : 'password';
  togglePasswordBtnEl.textContent = isHidden ? 'Hide' : 'Show';
});

loginFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  unlockAudio();
  loginErrorEl.textContent = '';
  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({
        userId: userIdEl.value.trim(),
        password: passwordEl.value,
      }),
    });
    setView(true);
    showToast('Signed in to Kitchen Admin');
    await refreshAdminData();
  } catch (err) {
    loginErrorEl.textContent = err.message;
  }
});

signOutBtnEl.addEventListener('click', async () => {
  try {
    await api('/api/admin/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  setView(false);
  showToast('Signed out');
});

document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
  btn.addEventListener('click', () => setAdminTab(btn.dataset.adminTab));
});

soundToggleBtnEl.addEventListener('click', () => {
  state.soundEnabled = !state.soundEnabled;
  soundToggleBtnEl.textContent = state.soundEnabled ? 'Sound: ON' : 'Sound: OFF';
  if (state.soundEnabled) playOrderChime();
});

notifyBtnEl.addEventListener('click', async () => {
  if (!('Notification' in window)) return;
  const perm = await Notification.requestPermission();
  updateNotifyButtonLabel();
  if (perm === 'granted') showToast('Desktop order alerts enabled!');
});

document.getElementById('viewAlertOrderBtn').addEventListener('click', () => {
  setAdminTab('orders');
});

document.getElementById('dismissAlertBannerBtn').addEventListener('click', () => {
  alertBannerEl.style.display = 'none';
  state.unreadOrders = 0;
  document.title = DEFAULT_TITLE;
});

imagePresetEl.addEventListener('change', (e) => {
  imageUrlEl.value = e.target.value;
});

imageFileEl.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') {
      imageUrlEl.value = reader.result;
      showToast('Image ready — click Save/Add to upload to server');
    }
  };
  reader.readAsDataURL(file);
});

document.getElementById('adminAddAddonBtn').addEventListener('click', () => addAddonRow());
cancelEditBtnEl.addEventListener('click', resetForm);

dishFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();

  const name = dishNameEl.value.trim();
  const price = Number(dishPriceEl.value);
  if (!name || !(price > 0)) return;

  const tags = Array.from(tagsGridEl.querySelectorAll('input[type="checkbox"]:checked')).map(
    (cb) => cb.value
  );

  const spiceLevels = spiceLevelsEl.value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const options = Array.from(addonsContainerEl.querySelectorAll('.admin-addon-row'))
    .map((row, idx) => {
      const label = row.querySelector('.addon-label-input').value.trim();
      const optPrice = Number(row.querySelector('.addon-price-input').value) || 0;
      if (!label) return null;
      return {
        id: `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'addon'}-${idx + 1}`,
        label,
        price: Math.max(0, optPrice),
      };
    })
    .filter(Boolean);

  const dishPayload = {
    name,
    category: dishCategoryEl.value,
    price,
    image: imageUrlEl.value.trim(),
    tags,
    spiceLabel: spiceLabelEl.value.trim() || 'Preparation',
    spiceLevels: spiceLevels.length > 0 ? spiceLevels : ['Standard'],
    options,
    visible: dishVisibleEl.checked,
  };

  try {
    saveDishBtnEl.disabled = true;
    if (state.editingDishId) {
      const res = await api(`/api/admin/menu/${encodeURIComponent(state.editingDishId)}`, {
        method: 'PUT',
        body: JSON.stringify(dishPayload),
      });
      state.adminMenuItems = res.menuItems;
      showToast(`Updated "${name}"`);
    } else {
      const res = await api('/api/admin/menu', {
        method: 'POST',
        body: JSON.stringify(dishPayload),
      });
      state.adminMenuItems = res.menuItems;
      showToast(`Added "${name}" to menu`);
    }
    resetForm();
    renderInventory();
  } catch (err) {
    if (err.status === 401) setView(false);
    else showToast(err.message);
  } finally {
    saveDishBtnEl.disabled = false;
  }
});

inventoryListEl.addEventListener('click', async (e) => {
  const toggleBtn = e.target.closest('[data-admin-toggle]');
  const editBtn = e.target.closest('[data-admin-edit]');
  const deleteBtn = e.target.closest('[data-admin-delete]');

  try {
    if (toggleBtn) {
      const id = toggleBtn.dataset.adminToggle;
      const res = await api(`/api/admin/menu/${encodeURIComponent(id)}/visibility`, {
        method: 'PATCH',
      });
      state.adminMenuItems = res.menuItems;
      renderInventory();
    }

    if (editBtn) {
      loadDishIntoForm(editBtn.dataset.adminEdit);
    }

    if (deleteBtn) {
      const id = deleteBtn.dataset.adminDelete;
      const target = state.adminMenuItems.find((d) => d.id === id);
      const res = await api(`/api/admin/menu/${encodeURIComponent(id)}`, { method: 'DELETE' });
      state.adminMenuItems = res.menuItems;
      if (state.editingDishId === id) resetForm();
      renderInventory();
      if (target) showToast(`Removed "${target.name}"`);
    }
  } catch (err) {
    if (err.status === 401) setView(false);
    else showToast(err.message);
  }
});

ordersListEl.addEventListener('click', async (e) => {
  const payBtn = e.target.closest('[data-order-payment]');
  if (!payBtn) return;
  const id = payBtn.dataset.orderPayment;
  const nextStatus = payBtn.dataset.nextPayment;
  try {
    const res = await api(`/api/admin/orders/${encodeURIComponent(id)}/payment`, {
      method: 'PATCH',
      body: JSON.stringify({ paymentStatus: nextStatus }),
    });
    state.adminOrders = state.adminOrders.map((o) => (o.id === id ? res.order : o));
    renderOrders();
    showToast(`Order #${id} payment → ${res.order.paymentStatus}`);
  } catch (err) {
    if (err.status === 401) setView(false);
    else showToast(err.message);
  }
});

ordersListEl.addEventListener('change', async (e) => {
  const select = e.target.closest('[data-order-status]');
  if (!select) return;
  const id = select.dataset.orderStatus;
  try {
    const res = await api(`/api/admin/orders/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: select.value }),
    });
    state.adminOrders = state.adminOrders.map((o) => (o.id === id ? res.order : o));
    showToast(`Order #${id} → ${res.order.status}`);
  } catch (err) {
    if (err.status === 401) setView(false);
    else {
      showToast(err.message);
      refreshOrders();
    }
  }
});

document.getElementById('refreshOrdersBtn').addEventListener('click', refreshOrders);

document.getElementById('adminExportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state.adminMenuItems, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'code-taste-of-heaven-menu.json';
  link.click();
  URL.revokeObjectURL(url);
  showToast('Exported menu JSON');
});

document.getElementById('adminImportFile').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (!Array.isArray(parsed)) throw new Error('Expected an array of dishes');
      const res = await api('/api/admin/menu/import', {
        method: 'POST',
        body: JSON.stringify({ menuItems: parsed }),
      });
      state.adminMenuItems = res.menuItems;
      renderInventory();
      showToast(`Imported ${state.adminMenuItems.length} dishes`);
    } catch (err) {
      if (err.status === 401) setView(false);
      else showToast(err.message || 'Invalid JSON file.');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

document.getElementById('adminClearAllBtn').addEventListener('click', async () => {
  if (state.adminMenuItems.length === 0) return;
  if (!window.confirm('Remove all dishes from the menu?')) return;
  try {
    const res = await api('/api/admin/menu', { method: 'DELETE' });
    state.adminMenuItems = res.menuItems;
    resetForm();
    renderInventory();
    showToast('All dishes removed');
  } catch (err) {
    if (err.status === 401) setView(false);
    else showToast(err.message);
  }
});

payQrImageFileEl.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') {
      payQrImageUrlEl.value = reader.result;
      renderAdminQrPreview();
      showToast('QR image ready — click Save Payment Settings');
    }
  };
  reader.readAsDataURL(file);
});

document.getElementById('payClearQrBtn').addEventListener('click', () => {
  payQrImageUrlEl.value = '';
  renderAdminQrPreview();
});

payUpiIdEl.addEventListener('input', renderAdminQrPreview);
payUpiNameEl.addEventListener('input', renderAdminQrPreview);
payQrImageUrlEl.addEventListener('input', renderAdminQrPreview);

payFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  payMsgEl.style.color = '#eb8470';
  payMsgEl.textContent = '';
  try {
    const res = await api('/api/admin/payment', {
      method: 'POST',
      body: JSON.stringify({
        upiEnabled: payUpiEnabledEl.checked,
        upiId: payUpiIdEl.value.trim(),
        upiPayeeName: payUpiNameEl.value.trim(),
        upiQrImage: payQrImageUrlEl.value.trim(),
        requireUpiUtr: payRequireUtrEl.checked,
        codEnabled: payCodEnabledEl.checked,
        cardOnDeliveryEnabled: payCardEnabledEl.checked,
      }),
    });
    applyPaymentSettings(res.payment);
    payMsgEl.style.color = '#7bd696';
    payMsgEl.textContent = 'Payment settings saved and live on storefront.';
  } catch (err) {
    if (err.status === 401) setView(false);
    else payMsgEl.textContent = err.message;
  }
});

waProviderEl.addEventListener('change', syncWhatsappProviderFields);

waFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  waMsgEl.style.color = '#eb8470';
  waMsgEl.textContent = '';
  try {
    const res = await api('/api/admin/whatsapp', {
      method: 'POST',
      body: JSON.stringify({
        enabled: waEnabledEl.checked,
        phone: waPhoneEl.value.trim(),
        provider: waProviderEl.value,
        callmebotApiKey: waCallmebotKeyEl.value.trim(),
        metaPhoneNumberId: waMetaPhoneIdEl.value.trim(),
        metaAccessToken: waMetaTokenEl.value.trim(),
        webhookUrl: waWebhookUrlEl.value.trim(),
      }),
    });
    applyWhatsappSettings(res.whatsapp);
    renderOrders();
    waMsgEl.style.color = '#7bd696';
    waMsgEl.textContent = 'WhatsApp alert settings saved.';
  } catch (err) {
    if (err.status === 401) setView(false);
    else waMsgEl.textContent = err.message;
  }
});

document.getElementById('waTestBtn').addEventListener('click', async () => {
  waMsgEl.style.color = '#eb8470';
  waMsgEl.textContent = '';
  try {
    await api('/api/admin/whatsapp/test', { method: 'POST' });
    waMsgEl.style.color = '#7bd696';
    waMsgEl.textContent = 'Test WhatsApp alert sent! Check your WhatsApp.';
  } catch (err) {
    if (err.status === 401) setView(false);
    else waMsgEl.textContent = err.message;
  }
});

smsProviderEl.addEventListener('change', syncSmsProviderFields);

smsFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  smsMsgEl.style.color = '#eb8470';
  smsMsgEl.textContent = '';
  try {
    const res = await api('/api/admin/sms', {
      method: 'POST',
      body: JSON.stringify({
        enabled: smsEnabledEl.checked,
        provider: smsProviderEl.value,
        fast2smsRoute: smsFast2smsRouteEl.value,
        fast2smsApiKey: smsFast2smsKeyEl.value.trim(),
        twilioAccountSid: smsTwilioSidEl.value.trim(),
        twilioFromNumber: smsTwilioFromEl.value.trim(),
        twilioAuthToken: smsTwilioTokenEl.value.trim(),
        msg91TemplateId: smsMsg91TemplateIdEl.value.trim(),
        msg91AuthKey: smsMsg91KeyEl.value.trim(),
        webhookUrl: smsWebhookUrlEl.value.trim(),
      }),
    });
    applySmsSettings(res.sms);
    smsMsgEl.style.color = '#7bd696';
    smsMsgEl.textContent = 'SMS OTP settings saved.';
  } catch (err) {
    if (err.status === 401) setView(false);
    else smsMsgEl.textContent = err.message;
  }
});

document.getElementById('smsTestBtn').addEventListener('click', async () => {
  smsMsgEl.style.color = '#eb8470';
  smsMsgEl.textContent = '';
  try {
    const phone = smsTestPhoneEl.value.trim() || '9148946374';
    const res = await api('/api/admin/sms/test', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    });
    smsMsgEl.style.color = '#7bd696';
    smsMsgEl.textContent = `Test OTP SMS sent to ${res.phone} via ${res.provider}!`;
  } catch (err) {
    if (err.status === 401) setView(false);
    else smsMsgEl.textContent = err.message;
  }
});

passwordFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  passwordMsgEl.style.color = '#eb8470';
  passwordMsgEl.textContent = '';
  try {
    await api('/api/admin/password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: document.getElementById('currentAdminPassword').value,
        newPassword: document.getElementById('newAdminPassword').value,
      }),
    });
    passwordFormEl.reset();
    passwordMsgEl.style.color = '#7bd696';
    passwordMsgEl.textContent = 'Password updated successfully.';
  } catch (err) {
    if (err.status === 401) setView(false);
    else passwordMsgEl.textContent = err.message;
  }
});

bootstrap();

copyStorefrontUrlBtnEl?.addEventListener('click', () => {
  copyUrlWithToast(`${window.location.origin}/`, 'Storefront link');
});

copyAdminPortalUrlBtnEl?.addEventListener('click', () => {
  copyUrlWithToast(`${window.location.origin}/admin`, 'Admin Portal link');
});

dailyDateInputEl?.addEventListener('change', () => {
  state.selectedDayKey = dailyDateInputEl.value || getLocalDateKey(new Date());
  renderOrders();
});

dailyTodayBtnEl?.addEventListener('click', () => {
  state.selectedDayKey = getLocalDateKey(new Date());
  if (dailyDateInputEl) dailyDateInputEl.value = state.selectedDayKey;
  renderOrders();
});

filterByDayCheckboxEl?.addEventListener('change', () => {
  state.filterOrdersByDay = filterByDayCheckboxEl.checked;
  renderOrders();
});

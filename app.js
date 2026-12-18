import {
  CATEGORIES,
  DELIVERY_FEE,
  FREE_DELIVERY_THRESHOLD,
  MENU_ITEMS,
  PROMO_CODES,
  TAX_RATE,
} from './menu-data.js';
import { generateQrSvg } from './qr-code.js';

const CART_STORAGE_KEY = 'code_taste_of_heaven_cart_inr_v4';
const VALID_ORDER_STATUSES = ['Confirmed', 'Preparing', 'Ready / Out for Delivery', 'Completed'];

const state = {
  category: 'all',
  search: '',
  selectedTags: new Set(),
  sortBy: 'featured',
  fulfillment: 'delivery',
  promoCode: null,
  tipPercent: 15,
  customTip: 0,
  isCustomTip: false,
  menuItems: [...MENU_ITEMS],
  paymentConfig: {
    upiEnabled: true,
    upiId: '',
    upiPayeeName: 'Code Taste of Heaven',
    upiQrImage: '',
    requireUpiUtr: false,
    codEnabled: true,
    cardOnDeliveryEnabled: true,
  },
  selectedPaymentMethod: 'UPI / QR Pay',
  cart: loadCart(),
  modalDish: null,
  modalSpice: '',
  modalAddons: new Set(),
  modalQty: 1,
  deliveryLocation: null, // { lat, lng }
  tempMapCoords: { lat: 12.961, lng: 77.508 }, // Mallathalli, Bengaluru default
  tempMapAddress: '',
  leafletMap: null,
  leafletMarker: null,
  customer: null,
  customerOrders: [],
  otpPendingPhone: '',
};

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

function loadCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveCart() {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart));
  } catch {
    // ignore storage errors
  }
}

function syncCartWithMenu() {
  const visibleById = new Map(
    state.menuItems.filter((item) => item.visible !== false).map((item) => [item.id, item])
  );
  const nextCart = [];
  let changed = false;

  for (const entry of state.cart) {
    const dish = visibleById.get(entry.dishId);
    if (!dish) {
      changed = true;
      continue;
    }
    const validOptsById = new Map((dish.options || []).map((o) => [o.id, o]));
    const syncedAddons = (entry.addons || [])
      .map((a) => validOptsById.get(a.id))
      .filter(Boolean);
    const addonsCost = syncedAddons.reduce((sum, o) => sum + o.price, 0);
    const syncedUnitPrice = dish.price + addonsCost;

    if (
      entry.name !== dish.name ||
      entry.unitPrice !== syncedUnitPrice ||
      entry.image !== (dish.image || '')
    ) {
      changed = true;
    }

    nextCart.push({
      ...entry,
      name: dish.name,
      image: dish.image || '',
      basePrice: dish.price,
      addons: syncedAddons,
      unitPrice: syncedUnitPrice,
    });
  }

  if (changed) {
    state.cart = nextCart;
    saveCart();
  }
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
const categoryTabsEl = document.getElementById('categoryTabs');
const categoryAboutCardEl = document.getElementById('categoryAboutCard');
const activeCategoryTitleEl = document.getElementById('activeCategoryTitle');
const activeCategoryCountEl = document.getElementById('activeCategoryCount');
const activeCategorySummaryEl = document.getElementById('activeCategorySummary');
const menuGridEl = document.getElementById('menuGrid');
const searchInputEl = document.getElementById('searchInput');
const dietaryFiltersEl = document.getElementById('dietaryFilters');
const sortSelectEl = document.getElementById('sortSelect');

const headerCartTotalEl = document.getElementById('headerCartTotal');
const headerCartCountEl = document.getElementById('headerCartCount');
const mobileCartBarEl = document.getElementById('mobileCartBar');
const mobileCartSummaryEl = document.getElementById('mobileCartSummary');
const mobileCartTotalEl = document.getElementById('mobileCartTotal');

const backdropEl = document.getElementById('backdrop');
const cartDrawerEl = document.getElementById('cartDrawer');
const cartItemsContainerEl = document.getElementById('cartItemsContainer');
const deliveryBannerEl = document.getElementById('deliveryBanner');
const orderExtrasEl = document.getElementById('orderExtras');
const costSummaryEl = document.getElementById('costSummary');
const placeOrderBtnEl = document.getElementById('placeOrderBtn');

const promoInputEl = document.getElementById('promoInput');
const promoFeedbackEl = document.getElementById('promoFeedback');
const tipOptionsEl = document.getElementById('tipOptions');
const customTipFieldEl = document.getElementById('customTipField');
const customTipInputEl = document.getElementById('customTipInput');

const checkoutFormEl = document.getElementById('checkoutForm');
const addressFieldEl = document.getElementById('addressField');
const guestAltPhoneEl = document.getElementById('guestAltPhone');
const guestAddressEl = document.getElementById('guestAddress');
const guestLandmarkEl = document.getElementById('guestLandmark');
const useMyLocationBtnEl = document.getElementById('useMyLocationBtn');
const openMapPickerBtnEl = document.getElementById('openMapPickerBtn');
const pinnedLocationStatusEl = document.getElementById('pinnedLocationStatus');
const paymentMethodsGroupEl = document.getElementById('paymentMethodsGroup');
const upiDetailsBoxEl = document.getElementById('upiDetailsBox');

const mapPickerModalEl = document.getElementById('mapPickerModal');
const mapSearchInputEl = document.getElementById('mapSearchInput');
const mapSearchBtnEl = document.getElementById('mapSearchBtn');
const mapGpsBtnEl = document.getElementById('mapGpsBtn');
const mapSearchResultsEl = document.getElementById('mapSearchResults');
const mapSelectedAddressEl = document.getElementById('mapSelectedAddress');

const customizeModalEl = document.getElementById('customizeModal');
const receiptModalEl = document.getElementById('receiptModal');
const receiptBodyEl = document.getElementById('receiptBody');
const toastEl = document.getElementById('toast');

const otpGateSectionEl = document.getElementById('otpGateSection');
const otpGateSubtitleEl = document.getElementById('otpGateSubtitle');
const otpPhoneFormEl = document.getElementById('otpPhoneForm');
const otpPhoneInputEl = document.getElementById('otpPhoneInput');
const sendOtpBtnEl = document.getElementById('sendOtpBtn');
const otpVerifyFormEl = document.getElementById('otpVerifyForm');
const otpSentPhoneLabelEl = document.getElementById('otpSentPhoneLabel');
const changeOtpPhoneBtnEl = document.getElementById('changeOtpPhoneBtn');
const otpSmsStatusNoteEl = document.getElementById('otpSmsStatusNote');
const generatedOtpBannerEl = document.getElementById('generatedOtpBanner');
const generatedOtpCodeEl = document.getElementById('generatedOtpCode');
const autoFillOtpBtnEl = document.getElementById('autoFillOtpBtn');
const otpExpiryTimerEl = document.getElementById('otpExpiryTimer');
const otpCodeInputEl = document.getElementById('otpCodeInput');
const verifyOtpBtnEl = document.getElementById('verifyOtpBtn');
const resendOtpBtnEl = document.getElementById('resendOtpBtn');
const otpGateErrorEl = document.getElementById('otpGateError');

const openCustomerBtnEl = document.getElementById('openCustomerBtn');
const openCustomerBtnLabelEl = document.getElementById('openCustomerBtnLabel');
const customerModalEl = document.getElementById('customerModal');
const closeCustomerBtnEl = document.getElementById('closeCustomerBtn');
const customerModalEyebrowEl = document.getElementById('customerModalEyebrow');
const customerModalHeadingEl = document.getElementById('customerModalHeading');
const customerOrdersViewEl = document.getElementById('customerOrdersView');
const customerProfileSummaryEl = document.getElementById('customerProfileSummary');
const refreshCustomerOrdersBtnEl = document.getElementById('refreshCustomerOrdersBtn');
const customerLogoutBtnEl = document.getElementById('customerLogoutBtn');
const customerOrdersListEl = document.getElementById('customerOrdersList');

let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

// Calculations (mirrors server-side order pricing)
function calculateTotals() {
  const subtotal = state.cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
  const itemCount = state.cart.reduce((sum, item) => sum + item.qty, 0);

  let discount = 0;
  let activePromo = null;
  if (state.promoCode && PROMO_CODES[state.promoCode]) {
    const promo = PROMO_CODES[state.promoCode];
    if (subtotal >= promo.minSubtotal && subtotal > 0) {
      activePromo = promo;
      discount =
        promo.type === 'percent' ? subtotal * (promo.value / 100) : Math.min(promo.value, subtotal);
    }
  }

  const discountedSubtotal = Math.max(0, subtotal - discount);
  const qualifiesFreeDelivery = subtotal >= FREE_DELIVERY_THRESHOLD;
  const deliveryFee =
    state.fulfillment === 'delivery' && subtotal > 0 && !qualifiesFreeDelivery ? DELIVERY_FEE : 0;

  const tax = discountedSubtotal * TAX_RATE;
  const tip =
    subtotal === 0
      ? 0
      : state.isCustomTip
        ? Math.max(0, Number(state.customTip) || 0)
        : discountedSubtotal * (state.tipPercent / 100);

  const total = discountedSubtotal + deliveryFee + tax + tip;

  return {
    itemCount,
    subtotal,
    discount,
    activePromo,
    deliveryFee,
    qualifiesFreeDelivery,
    tax,
    tip,
    total,
  };
}

const CATEGORY_DESCRIPTIONS = {
  all: 'Explore our complete cloud kitchen menu across veg starters, non-veg starters, coastal seafood, and fresh rice & biryani mains.',
  'veg-starters':
    'Pan-tossed paneer and mushroom starters cooked fresh with cracked black pepper, green chilli, mint pudina, and house spices.',
  'nonveg-starters':
    'Sizzling chicken starters including crisp kababs, tikka, Andhra & Guntur spice roasts, hariyali, pepper chicken, and cashew chicken.',
  'seafood-starters':
    'Coastal style tawa and ghee-roasted seafood featuring spiced fish slice, crispy Bangda rava, Bangda oil fry, and seasonal prawns ghee roast.',
  'veg-mains':
    'Aromatic wok-tossed veg, schezwan, mushroom, and paneer fried rice paired with fragrant jeera rice and veg biryani.',
  'nonveg-mains':
    'Hearty egg and chicken fried rice, spicy schezwan bowls, classic chicken biryani, and on-demand mutton biryani.',
};

function renderActiveCategoryAbout() {
  const activeCat = CATEGORIES.find((c) => c.id === state.category) || CATEGORIES[0];
  const visibleCatalog = getVisibleDishes();
  const catItems =
    activeCat.id === 'all'
      ? visibleCatalog
      : visibleCatalog.filter((item) => item.category === activeCat.id);

  activeCategoryTitleEl.textContent = activeCat.label;

  if (catItems.length > 0) {
    const prices = catItems.map((i) => Number(i.price) || 0);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const priceRange = minP === maxP ? fmt(minP) : `${fmt(minP)} – ${fmt(maxP)}`;
    activeCategoryCountEl.textContent = `${catItems.length} ${catItems.length === 1 ? 'dish' : 'dishes'} · ${priceRange}`;
  } else {
    activeCategoryCountEl.textContent = '0 dishes';
  }

  activeCategorySummaryEl.textContent =
    CATEGORY_DESCRIPTIONS[activeCat.id] || `Freshly prepared ${activeCat.label.toLowerCase()} made to order.`;
}

function renderCategories() {
  const visibleCatalog = getVisibleDishes();
  categoryTabsEl.innerHTML = CATEGORIES.map((cat) => {
    const count =
      cat.id === 'all'
        ? visibleCatalog.length
        : visibleCatalog.filter((item) => item.category === cat.id).length;
    return `
      <button
        type="button"
        class="category-tab ${state.category === cat.id ? 'active' : ''}"
        data-category="${cat.id}"
        role="tab"
        aria-selected="${state.category === cat.id}"
      >
        <span>${cat.label}</span>
        <span class="category-tab-count">${count}</span>
      </button>
    `;
  }).join('');
  renderActiveCategoryAbout();
}

function getVisibleDishes() {
  return state.menuItems.filter((item) => item.visible !== false);
}

function getFilteredMenu() {
  const query = state.search.trim().toLowerCase();

  let items = getVisibleDishes().filter((item) => {
    const matchCategory = state.category === 'all' || item.category === state.category;
    const matchQuery =
      !query ||
      item.name.toLowerCase().includes(query) ||
      (item.tags || []).some((tag) => tag.toLowerCase().includes(query));
    const matchTags =
      state.selectedTags.size === 0 ||
      Array.from(state.selectedTags).every((tag) => (item.tags || []).includes(tag));

    return matchCategory && matchQuery && matchTags;
  });

  if (state.sortBy === 'price-asc') {
    items = [...items].sort((a, b) => a.price - b.price);
  } else if (state.sortBy === 'price-desc') {
    items = [...items].sort((a, b) => b.price - a.price);
  }

  return items;
}

function getItemQtyInCart(dishId) {
  return state.cart
    .filter((entry) => entry.dishId === dishId)
    .reduce((sum, entry) => sum + entry.qty, 0);
}

function renderMenu() {
  const visibleCatalog = getVisibleDishes();
  const items = getFilteredMenu();

  if (visibleCatalog.length === 0) {
    menuGridEl.innerHTML = `
      <div class="empty-state">
        <h3>Menu Updating Shortly</h3>
        <p style="margin-bottom: 0;">Our kitchen is currently updating today&rsquo;s dishes. Please check back soon or call us to order.</p>
      </div>
    `;
    return;
  }

  if (items.length === 0) {
    menuGridEl.innerHTML = `
      <div class="empty-state">
        <h3>No dishes match your current filters</h3>
        <p>Try clearing your search or dietary filters to explore our menu.</p>
        <button type="button" class="btn-primary" id="resetFiltersBtn">Show All Dishes</button>
      </div>
    `;
    document.getElementById('resetFiltersBtn')?.addEventListener('click', () => {
      state.category = 'all';
      state.search = '';
      state.selectedTags.clear();
      searchInputEl.value = '';
      dietaryFiltersEl.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
      renderCategories();
      renderMenu();
    });
    return;
  }

  menuGridEl.innerHTML = items
    .map((item) => {
      const qtyInCart = getItemQtyInCart(item.id);
      const badgesHtml = (item.tags || [])
        .map((tag) => {
          const cls = tag === 'Spicy' ? 'badge spicy' : 'badge';
          return `<span class="${cls}">${escapeHtml(tag)}</span>`;
        })
        .join('');

      const actionHtml =
        qtyInCart > 0
          ? `
          <div class="qty-stepper" aria-label="Quantity for ${escapeHtml(item.name)}">
            <button type="button" data-action="dec-dish" data-id="${escapeHtml(item.id)}" aria-label="Decrease quantity">-</button>
            <span>${qtyInCart}</span>
            <button type="button" data-action="inc-dish" data-id="${escapeHtml(item.id)}" aria-label="Increase quantity">+</button>
          </div>
        `
          : `
          <button type="button" class="btn-quick-add" data-action="quick-add" data-id="${escapeHtml(item.id)}">
            + Quick Add
          </button>
        `;

      const mediaHtml = item.image
        ? `
          <div class="card-media">
            <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" loading="lazy" />
          </div>
        `
        : `
          <div class="card-media card-media-emblem" aria-hidden="true">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4">
              <path d="M3 18h18" />
              <path d="M5 18a7 7 0 0 1 14 0" />
              <path d="M12 11V8" />
              <circle cx="12" cy="7" r="1" />
            </svg>
          </div>
        `;

      return `
        <article class="menu-card">
          ${mediaHtml}
          <div class="card-body">
            <div class="card-top">
              <div class="card-badges">${badgesHtml}</div>
              <div class="card-price-tag">${fmt(item.price)}</div>
            </div>
            <h3 class="card-title">${escapeHtml(item.name)}</h3>
            <div class="card-actions" style="margin-top: auto;">
              <button type="button" class="btn-customize" data-action="customize" data-id="${escapeHtml(item.id)}">
                Customize
              </button>
              ${actionHtml}
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function addToCart({ dish, spice, addons, notes, qty }) {
  const addonsCost = addons.reduce((sum, opt) => sum + opt.price, 0);
  const unitPrice = dish.price + addonsCost;
  const addonIds = addons.map((a) => a.id).sort().join(',');
  const signature = `${dish.id}|${spice}|${addonIds}|${notes.trim()}`;

  const existing = state.cart.find((item) => item.signature === signature);
  if (existing) {
    existing.qty += qty;
  } else {
    state.cart.push({
      signature,
      dishId: dish.id,
      name: dish.name,
      image: dish.image || '',
      basePrice: dish.price,
      unitPrice,
      spice,
      addons,
      notes: notes.trim(),
      qty,
    });
  }

  saveCart();
  renderAll();
  showToast(`Added ${qty}x ${dish.name} to your order`);
}

function quickAddDish(dishId) {
  const dish = getVisibleDishes().find((item) => item.id === dishId);
  if (!dish) return;
  addToCart({
    dish,
    spice: dish.spiceLevels?.[0] || 'Standard',
    addons: [],
    notes: '',
    qty: 1,
  });
}

function adjustDishQtyFromCard(dishId, delta) {
  const matches = state.cart.filter((item) => item.dishId === dishId);
  if (matches.length === 0) return;
  const target = matches[matches.length - 1];
  target.qty += delta;
  if (target.qty <= 0) {
    state.cart = state.cart.filter((item) => item !== target);
  }
  saveCart();
  renderAll();
}

function adjustCartItem(signature, delta) {
  const target = state.cart.find((item) => item.signature === signature);
  if (!target) return;
  target.qty += delta;
  if (target.qty <= 0) {
    state.cart = state.cart.filter((item) => item.signature !== signature);
  }
  saveCart();
  renderAll();
}

function renderCart() {
  const totals = calculateTotals();

  headerCartCountEl.textContent = totals.itemCount;
  headerCartTotalEl.textContent = fmt(totals.total);

  if (totals.itemCount > 0) {
    mobileCartBarEl.classList.remove('hidden');
    mobileCartSummaryEl.textContent = `${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'}`;
    mobileCartTotalEl.textContent = `View Order · ${fmt(totals.total)}`;
  } else {
    mobileCartBarEl.classList.add('hidden');
  }

  if (totals.qualifiesFreeDelivery) {
    deliveryBannerEl.textContent = 'Free delivery unlocked! (₹1,500+ order)';
  } else {
    const remaining = Math.max(0, FREE_DELIVERY_THRESHOLD - totals.subtotal);
    deliveryBannerEl.textContent = `Add ${fmt(remaining)} more to unlock free delivery.`;
  }

  addressFieldEl.style.display = 'flex';
  guestAddressEl.required = true;

  if (state.cart.length === 0) {
    cartItemsContainerEl.innerHTML = `
      <div class="empty-state" style="padding: 2.2rem 1rem;">
        <h3>Your order bag is empty</h3>
        <p style="margin-bottom: 0;">Add dishes from the menu to start calculating your order.</p>
      </div>
    `;
    orderExtrasEl.style.display = 'none';
    placeOrderBtnEl.disabled = true;
    placeOrderBtnEl.textContent = 'Place Order · ₹0';
    return;
  }

  orderExtrasEl.style.display = 'flex';
  placeOrderBtnEl.disabled = false;
  placeOrderBtnEl.textContent = `Place Order · ${fmt(totals.total)}`;

  cartItemsContainerEl.innerHTML = state.cart
    .map((item) => {
      const details = [];
      if (item.spice) details.push(escapeHtml(item.spice));
      if (item.addons.length > 0) {
        details.push(item.addons.map((a) => `+ ${escapeHtml(a.label)} (${fmt(a.price)})`).join(', '));
      }
      if (item.notes) details.push(`Note: "${escapeHtml(item.notes)}"`);

      return `
        <div class="cart-item">
          ${item.image ? `<img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" />` : ''}
          <div>
            <div class="cart-item-top">
              <span class="cart-item-title">${escapeHtml(item.name)}</span>
              <span class="cart-item-price">${fmt(item.unitPrice * item.qty)}</span>
            </div>
            ${details.length > 0 ? `<div class="cart-item-meta">${details.join(' · ')}</div>` : ''}
            <div class="cart-item-controls">
              <div class="qty-stepper" style="padding: 0.15rem 0.35rem;">
                <button type="button" data-cart-dec="${encodeURIComponent(item.signature)}" aria-label="Decrease item quantity">-</button>
                <span>${item.qty}</span>
                <button type="button" data-cart-inc="${encodeURIComponent(item.signature)}" aria-label="Increase item quantity">+</button>
              </div>
              <button type="button" class="remove-btn" data-cart-remove="${encodeURIComponent(item.signature)}">Remove</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const rows = [
    `<div class="cost-row"><span>Items Subtotal</span><span>${fmt(totals.subtotal)}</span></div>`,
  ];

  if (totals.discount > 0 && totals.activePromo) {
    rows.push(
      `<div class="cost-row discount"><span>Promo (${totals.activePromo.code})</span><span>-${fmt(totals.discount)}</span></div>`
    );
  }

  if (state.fulfillment === 'delivery') {
    rows.push(
      `<div class="cost-row"><span>Delivery Fee</span><span>${totals.deliveryFee === 0 ? 'FREE' : fmt(totals.deliveryFee)
      }</span></div>`
    );
  }

  rows.push(
    `<div class="cost-row"><span>Estimated GST (${(TAX_RATE * 100).toFixed(0)}%)</span><span>${fmt(totals.tax)}</span></div>`,
    `<div class="cost-row"><span>Kitchen &amp; Service Tip</span><span>${fmt(totals.tip)}</span></div>`,
    `<div class="cost-row total"><span>Total Due</span><span>${fmt(totals.total)}</span></div>`
  );

  costSummaryEl.innerHTML = rows.join('');

  if (state.promoCode && PROMO_CODES[state.promoCode]) {
    const promo = PROMO_CODES[state.promoCode];
    if (totals.subtotal < promo.minSubtotal) {
      promoFeedbackEl.className = 'promo-feedback error';
      promoFeedbackEl.textContent = `${promo.code} requires a ${fmt(promo.minSubtotal)} minimum subtotal.`;
    } else {
      promoFeedbackEl.className = 'promo-feedback success';
      promoFeedbackEl.textContent = `Applied ${promo.code}: ${promo.label}`;
    }
  }

  renderPaymentOptions(totals.total);
}

function getEnabledPaymentOptions() {
  const pay = state.paymentConfig;
  const opts = [];
  if (pay.upiEnabled) {
    opts.push({
      id: 'UPI / QR Pay',
      label: 'UPI / QR Pay',
      sub: 'GPay, PhonePe, Paytm',
    });
  }
  if (pay.codEnabled) {
    opts.push({
      id: 'Cash on Delivery',
      label: 'Cash on Delivery',
      sub: 'Pay in cash on arrival',
    });
  }
  if (pay.cardOnDeliveryEnabled) {
    opts.push({
      id: 'Card on Delivery',
      label: 'Card on Delivery',
      sub: 'Debit or Credit Card',
    });
  }
  if (opts.length === 0) {
    opts.push({
      id: 'Cash on Delivery',
      label: 'Cash on Delivery',
      sub: 'Pay in cash on arrival',
    });
  }
  return opts;
}

function buildUpiUri(amount, note = 'Code Taste of Heaven Order') {
  const pa = encodeURIComponent(state.paymentConfig.upiId || '');
  const pn = encodeURIComponent(state.paymentConfig.upiPayeeName || 'Code Taste of Heaven');
  const am = encodeURIComponent(Number(amount).toFixed(2));
  const tn = encodeURIComponent(note);
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tn=${tn}`;
}

function renderPaymentOptions(totalAmount) {
  const opts = getEnabledPaymentOptions();
  if (!opts.some((o) => o.id === state.selectedPaymentMethod)) {
    state.selectedPaymentMethod = opts[0].id;
  }

  paymentMethodsGroupEl.innerHTML = opts
    .map(
      (opt) => `
      <button
        type="button"
        class="payment-option-btn ${state.selectedPaymentMethod === opt.id ? 'active' : ''}"
        data-pay-method="${escapeHtml(opt.id)}"
        role="radio"
        aria-checked="${state.selectedPaymentMethod === opt.id}"
      >
        <span>${escapeHtml(opt.label)}</span>
        <span class="payment-option-sub">${escapeHtml(opt.sub)}</span>
      </button>
    `
    )
    .join('');

  if (state.selectedPaymentMethod !== 'UPI / QR Pay') {
    upiDetailsBoxEl.style.display = 'none';
    return;
  }

  upiDetailsBoxEl.style.display = 'flex';
  const existingUtr = document.getElementById('upiUtrInput')?.value || '';
  const { upiId, upiQrImage, requireUpiUtr } = state.paymentConfig;
  const utrReqAttr = requireUpiUtr ? 'required' : '';
  const utrLabel = requireUpiUtr
    ? 'UPI Transaction / UTR ID * (Required after scanning)'
    : 'UPI Ref / UTR Number (Optional if paid now)';

  if (upiQrImage || upiId) {
    const upiUri = upiId ? buildUpiUri(totalAmount) : '';
    const qrMarkup = upiQrImage
      ? `<img src="${escapeHtml(upiQrImage)}" alt="Scan to pay via GPay, PhonePe, or Paytm" />`
      : generateQrSvg(upiUri, { sizePx: 168 });

    upiDetailsBoxEl.innerHTML = `
      <div style="text-align: center; color: var(--text-muted-light);">
        Scan &amp; pay <strong style="color: var(--gold-bright);">${fmt(totalAmount)}</strong> while ordering:
      </div>
      <div class="qr-preview-wrap">
        <div class="qr-card">${qrMarkup}</div>
        <div class="qr-apps-row">
          <span class="qr-app-pill">Google Pay</span>
          <span class="qr-app-pill">PhonePe</span>
          <span class="qr-app-pill">Paytm</span>
          <span class="qr-app-pill">BHIM UPI</span>
        </div>
      </div>
      ${upiId
        ? `<div class="upi-id-row">
              <code style="color: var(--gold-bright); font-weight: 700;">${escapeHtml(upiId)}</code>
              <button type="button" class="btn-link" id="copyUpiBtn">Copy ID</button>
            </div>
            <a href="${escapeHtml(upiUri)}" class="btn-secondary" style="padding: 0.55rem 0.85rem; font-size: 0.84rem; text-align: center;">
              Pay ${fmt(totalAmount)} in GPay / PhonePe App
            </a>`
        : ''
      }
      <div class="field">
        <label for="upiUtrInput">${utrLabel}</label>
        <input type="text" id="upiUtrInput" ${utrReqAttr} maxlength="40" value="${escapeHtml(existingUtr)}" placeholder="Enter 12-digit UTR / Ref No." />
      </div>
    `;
  } else {
    upiDetailsBoxEl.innerHTML = `
      <div style="color: var(--text-muted-light);">
        Scan &amp; pay <strong style="color: var(--gold-bright);">${fmt(totalAmount)}</strong> via Google Pay, PhonePe, or Paytm while ordering or on delivery.
      </div>
    `;
  }
}

function setFulfillment(mode) {
  state.fulfillment = mode;
  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  renderCart();
}

function openCartDrawer() {
  closeAllOverlays();
  backdropEl.classList.add('open');
  cartDrawerEl.classList.add('open');
  cartDrawerEl.setAttribute('aria-hidden', 'false');
}

function closeAllOverlays() {
  backdropEl.classList.remove('open');
  cartDrawerEl.classList.remove('open');
  cartDrawerEl.setAttribute('aria-hidden', 'true');
  customizeModalEl.classList.remove('open');
  receiptModalEl.classList.remove('open');
  mapPickerModalEl.classList.remove('open');
  customerModalEl.classList.remove('open');
}

function prefillCheckoutFromCustomer() {
  if (!state.customer) return;
  const nameInput = document.getElementById('guestName');
  const phoneInput = document.getElementById('guestPhone');
  if (nameInput && !nameInput.value.trim()) {
    nameInput.value = state.customer.name || '';
  }
  if (phoneInput && !phoneInput.value.trim()) {
    phoneInput.value = state.customer.phone || '';
  }
}

let otpCountdownTimer = null;
let currentFallbackOtp = '';

function stopOtpCountdown() {
  if (otpCountdownTimer) {
    clearInterval(otpCountdownTimer);
    otpCountdownTimer = null;
  }
}

function startOtpCountdown(expiresAtMs) {
  stopOtpCountdown();
  const resendReadyAt = Date.now() + 15000;

  const renderTick = () => {
    const now = Date.now();
    const remainSec = Math.max(0, Math.ceil((expiresAtMs - now) / 1000));
    const mins = String(Math.floor(remainSec / 60)).padStart(2, '0');
    const secs = String(remainSec % 60).padStart(2, '0');

    if (remainSec > 0) {
      otpExpiryTimerEl.classList.remove('expired');
      otpExpiryTimerEl.textContent = `Valid for ${mins}:${secs}`;
    } else {
      otpExpiryTimerEl.classList.add('expired');
      otpExpiryTimerEl.textContent = 'Expired — resend OTP';
      stopOtpCountdown();
    }

    const resendSec = Math.max(0, Math.ceil((resendReadyAt - now) / 1000));
    if (resendSec > 0) {
      resendOtpBtnEl.disabled = true;
      resendOtpBtnEl.textContent = `Resend Fresh OTP (${resendSec}s)`;
    } else {
      resendOtpBtnEl.disabled = false;
      resendOtpBtnEl.textContent = 'Resend Fresh OTP';
    }
  };

  renderTick();
  otpCountdownTimer = setInterval(renderTick, 1000);
}

function resetOtpGateToPhoneStep() {
  stopOtpCountdown();
  currentFallbackOtp = '';
  state.otpPendingPhone = '';
  otpGateErrorEl.textContent = '';
  otpPhoneFormEl.style.display = 'flex';
  otpVerifyFormEl.style.display = 'none';
  otpCodeInputEl.value = '';
  otpSmsStatusNoteEl.style.display = 'none';
  otpSmsStatusNoteEl.textContent = '';
  generatedOtpBannerEl.style.display = 'none';
  generatedOtpCodeEl.textContent = '------';
  otpExpiryTimerEl.classList.remove('expired');
  otpExpiryTimerEl.textContent = 'Valid for 05:00';
  resendOtpBtnEl.disabled = false;
  resendOtpBtnEl.textContent = 'Resend Fresh OTP';
}

function applyCustomerAuthUi() {
  if (state.customer) {
    document.body.classList.remove('auth-locked');
    otpGateSectionEl.setAttribute('aria-hidden', 'true');
    const displayLabel = state.customer.name
      ? state.customer.name.trim().split(/\s+/)[0]
      : state.customer.phone;
    openCustomerBtnLabelEl.textContent = `${displayLabel} · Orders`;
    customerModalEyebrowEl.textContent = 'Customer Account';
    customerModalHeadingEl.textContent = 'Your Order History';
    customerOrdersViewEl.style.display = 'block';
    customerProfileSummaryEl.innerHTML = state.customer.name
      ? `<strong>${escapeHtml(state.customer.name)}</strong> <span>· ${escapeHtml(state.customer.phone)}</span>`
      : `<strong>Signed In: ${escapeHtml(state.customer.phone)}</strong>`;
  } else {
    document.body.classList.add('auth-locked');
    otpGateSectionEl.setAttribute('aria-hidden', 'false');
    openCustomerBtnLabelEl.textContent = 'My Orders';
    customerProfileSummaryEl.innerHTML = '';
    state.customerOrders = [];
    customerOrdersListEl.innerHTML = '';
  }
}

async function sendOtpForPhone(phone) {
  otpGateErrorEl.textContent = '';
  sendOtpBtnEl.disabled = true;
  resendOtpBtnEl.disabled = true;
  sendOtpBtnEl.textContent = 'Generating OTP...';
  resendOtpBtnEl.textContent = 'Generating New OTP...';
  try {
    const res = await api('/api/customer/send-otp', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    });
    state.otpPendingPhone = res.phone || phone;
    otpSentPhoneLabelEl.textContent = state.otpPendingPhone;

    if (res.smsSent) {
      currentFallbackOtp = '';
      otpSmsStatusNoteEl.textContent = `Fresh 6-digit OTP sent via SMS to ${state.otpPendingPhone}.`;
      otpSmsStatusNoteEl.style.display = 'block';
      generatedOtpBannerEl.style.display = 'none';
      generatedOtpCodeEl.textContent = '------';
    } else {
      currentFallbackOtp = res.fallbackOtp || '';
      otpSmsStatusNoteEl.style.display = 'none';
      generatedOtpCodeEl.textContent = currentFallbackOtp || '------';
      generatedOtpBannerEl.style.display = currentFallbackOtp ? 'flex' : 'none';
    }

    otpPhoneFormEl.style.display = 'none';
    otpVerifyFormEl.style.display = 'flex';
    otpCodeInputEl.value = '';
    const expiresAtMs = res.expiresAt || Date.now() + (res.expiresInSeconds || 300) * 1000;
    startOtpCountdown(expiresAtMs);
    otpCodeInputEl.focus();
  } catch (err) {
    otpGateErrorEl.textContent = err.message || 'Unable to generate OTP.';
    resendOtpBtnEl.disabled = false;
    resendOtpBtnEl.textContent = 'Resend Fresh OTP';
  } finally {
    sendOtpBtnEl.disabled = false;
    sendOtpBtnEl.textContent = 'Generate OTP';
  }
}

async function refreshCustomerSession() {
  const res = await api('/api/customer/session');
  state.customer = res.authenticated ? res.customer : null;
  applyCustomerAuthUi();
  if (state.customer) {
    prefillCheckoutFromCustomer();
    await refreshPublicMenu();
  }
}

function formatOrderTimestamp(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function renderCustomerOrders() {
  if (!state.customer) {
    customerOrdersListEl.innerHTML = '';
    return;
  }

  if (!state.customerOrders.length) {
    customerOrdersListEl.innerHTML = `
      <div class="customer-orders-empty">
        <p style="margin: 0;">No orders found for ${escapeHtml(state.customer.phone)} yet.</p>
        <p style="margin: 0.45rem 0 0; font-size: 0.85rem; color: var(--text-muted-light);">
          Orders you place while signed in or with this phone number will appear here automatically.
        </p>
      </div>
    `;
    return;
  }

  customerOrdersListEl.innerHTML = state.customerOrders
    .map((order) => {
      const itemsSummary = (order.items || [])
        .map((item) => {
          const addonText =
            Array.isArray(item.addons) && item.addons.length > 0
              ? ` (${item.addons.map((a) => escapeHtml(a.label)).join(', ')})`
              : '';
          return `
            <div class="customer-order-item-row">
              <span>${item.qty}x ${escapeHtml(item.name)}${addonText}</span>
              <span>${fmt((item.unitPrice || 0) * (item.qty || 1))}</span>
            </div>
          `;
        })
        .join('');

      const fulfillmentText = `Delivery${order.address ? ` · ${escapeHtml(order.address)}` : ''}`;

      return `
        <article class="customer-order-card">
          <div class="customer-order-top">
            <div>
              <strong style="color: var(--gold-bright);">#${escapeHtml(order.id)}</strong>
              <div class="customer-order-date">${escapeHtml(formatOrderTimestamp(order.placedAt))}</div>
            </div>
            <div class="customer-order-badges">
              <span class="badge badge-status">${escapeHtml(order.status || 'Confirmed')}</span>
              <span class="badge badge-total">${fmt(order.totals?.total || 0)}</span>
            </div>
          </div>

          <div class="customer-order-meta">
            <span>${fulfillmentText}</span>
            <span>Payment: ${escapeHtml(order.paymentMethod || 'Counter / COD')}</span>
          </div>

          <div class="status-steps" style="margin: 0.65rem 0;">
            ${renderOrderStatusSteps(order)}
          </div>

          <div class="customer-order-items">
            ${itemsSummary}
          </div>

          <div class="customer-order-actions">
            <button type="button" class="btn-secondary" data-reorder="${escapeHtml(order.id)}" style="padding: 0.45rem 0.9rem; font-size: 0.84rem;">
              Reorder Items
            </button>
          </div>
        </article>
      `;
    })
    .join('');
}

async function fetchAndRenderCustomerOrders() {
  if (!state.customer) return;
  customerOrdersListEl.innerHTML =
    '<p style="color: var(--text-muted-light); text-align: center; padding: 1.5rem 0;">Loading your orders...</p>';
  try {
    const res = await api('/api/customer/orders');
    state.customerOrders = Array.isArray(res.orders) ? res.orders : [];
    renderCustomerOrders();
  } catch (err) {
    if (err.message && err.message.toLowerCase().includes('sign in')) {
      state.customer = null;
      applyCustomerAuthUi();
      return;
    }
    customerOrdersListEl.innerHTML = `<p class="form-error">${escapeHtml(err.message || 'Unable to load orders.')}</p>`;
  }
}

async function openCustomerModal() {
  if (!state.customer) return;
  closeAllOverlays();
  backdropEl.classList.add('open');
  customerModalEl.classList.add('open');
  applyCustomerAuthUi();
  await fetchAndRenderCustomerOrders();
}

function reorderItemsFromOrder(orderId) {
  const order = state.customerOrders.find((o) => o.id === orderId);
  if (!order || !Array.isArray(order.items) || order.items.length === 0) return;

  let addedCount = 0;
  for (const item of order.items) {
    const liveDish = getVisibleDishes().find((d) => d.id === item.dishId);
    if (!liveDish) continue;
    const dish = liveDish;
    const addons = Array.isArray(item.addons) ? item.addons : [];
    addToCart({
      dish,
      spice: item.spice || dish.spiceLevels?.[0] || 'Standard',
      addons,
      notes: item.notes || '',
      qty: item.qty || 1,
    });
    addedCount += item.qty || 1;
  }

  if (addedCount === 0) {
    showToast('Items from that order are currently unavailable.');
    return;
  }

  closeAllOverlays();
  openCartDrawer();
  showToast(`Added ${addedCount} item(s) from #${order.id} to your cart`);
}

function updatePinnedLocationBadge() {
  if (!state.deliveryLocation) {
    pinnedLocationStatusEl.style.display = 'none';
    pinnedLocationStatusEl.innerHTML = '';
    return;
  }
  const { lat, lng } = state.deliveryLocation;
  const gmaps = `https://maps.google.com/?q=${lat},${lng}`;
  pinnedLocationStatusEl.style.display = 'flex';
  pinnedLocationStatusEl.innerHTML = `
    <span>Current location chosen (${lat.toFixed(4)}, ${lng.toFixed(4)})</span>
    <a href="${gmaps}" target="_blank" rel="noopener" style="text-decoration: underline;">View Pin</a>
  `;
}

async function reverseGeocode(lat, lng) {
  try {
    const res = await api(
      `/api/geocode/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`
    );
    return res.displayName || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  } catch {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
}

async function setMapPin(lat, lng, knownAddress = null) {
  state.tempMapCoords = { lat: Number(lat), lng: Number(lng) };
  if (state.leafletMap && state.leafletMarker) {
    state.leafletMarker.setLatLng([lat, lng]);
    state.leafletMap.setView([lat, lng], Math.max(state.leafletMap.getZoom(), 16));
  }
  mapSelectedAddressEl.textContent = 'Resolving street address...';
  const addr = knownAddress || (await reverseGeocode(lat, lng));
  state.tempMapAddress = addr;
  mapSelectedAddressEl.textContent = addr;
}

function ensureLeafletMap() {
  if (!window.L) {
    document.getElementById('mapCanvas').innerHTML =
      '<div style="padding:2rem;text-align:center;color:var(--text-muted-light);">Map tiles unavailable right now. You can still use Address Search above or type your address directly.</div>';
    return;
  }
  if (!state.leafletMap) {
    const { lat, lng } = state.tempMapCoords;
    state.leafletMap = window.L.map('mapCanvas').setView([lat, lng], 15);
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(state.leafletMap);

    state.leafletMarker = window.L.marker([lat, lng], { draggable: true }).addTo(state.leafletMap);
    state.leafletMarker.on('dragend', () => {
      const pos = state.leafletMarker.getLatLng();
      setMapPin(pos.lat, pos.lng);
    });
    state.leafletMap.on('click', (e) => {
      setMapPin(e.latlng.lat, e.latlng.lng);
    });
  }
  setTimeout(() => state.leafletMap?.invalidateSize(), 200);
}

async function openMapPickerModal() {
  if (state.deliveryLocation) {
    state.tempMapCoords = { ...state.deliveryLocation };
  }
  closeAllOverlays();
  mapSearchResultsEl.style.display = 'none';
  mapSearchResultsEl.innerHTML = '';
  backdropEl.classList.add('open');
  mapPickerModalEl.classList.add('open');
  ensureLeafletMap();
  await setMapPin(state.tempMapCoords.lat, state.tempMapCoords.lng, guestAddressEl.value.trim() || null);
}

function getPositionWithFallback() {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, (err) => {
      // Retry with standard network/Wi-Fi location if high-accuracy GPS times out or is unavailable
      if (err && (err.code === 2 || err.code === 3)) {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 12000,
          maximumAge: 300000,
        });
      } else {
        reject(err);
      }
    }, {
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 60000,
    });
  });
}

async function requestUserLocation(onSuccess) {
  if (!navigator.geolocation) {
    showToast('Geolocation is not supported by your browser.');
    return;
  }
  if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    showToast('Location access requires HTTPS. Please open the HTTPS site link.');
    return;
  }

  useMyLocationBtnEl.disabled = true;
  mapGpsBtnEl.disabled = true;
  useMyLocationBtnEl.textContent = 'Detecting Location...';
  mapGpsBtnEl.textContent = 'Locating...';

  try {
    const pos = await getPositionWithFallback();
    await onSuccess(pos.coords.latitude, pos.coords.longitude);
  } catch (err) {
    if (err && err.code === 1) {
      showToast('Location permission denied. Allow location access or click "Choose on Map".');
    } else {
      showToast('Could not detect current location. Try "Choose on Map" or type your address.');
    }
  } finally {
    useMyLocationBtnEl.disabled = false;
    mapGpsBtnEl.disabled = false;
    useMyLocationBtnEl.textContent = 'Choose My Current Location';
    mapGpsBtnEl.textContent = 'Use GPS';
  }
}

async function runMapSearch() {
  const q = mapSearchInputEl.value.trim();
  if (q.length < 2) {
    showToast('Enter at least 2 characters to search an address.');
    return;
  }
  mapSearchBtnEl.disabled = true;
  mapSearchBtnEl.textContent = '...';
  try {
    const res = await api(`/api/geocode/search?q=${encodeURIComponent(q)}`);
    const rows = res.results || [];
    if (rows.length === 0) {
      mapSearchResultsEl.style.display = 'block';
      mapSearchResultsEl.innerHTML =
        '<div style="padding:0.45rem 0.6rem;font-size:0.8rem;color:var(--text-muted-light);">No matching places found. Try a nearby landmark or area name.</div>';
      return;
    }
    mapSearchResultsEl.style.display = 'flex';
    mapSearchResultsEl.innerHTML = rows
      .map(
        (r) => `
        <button
          type="button"
          class="map-result-item"
          data-lat="${r.lat}"
          data-lon="${r.lon}"
          data-name="${escapeHtml(r.displayName)}"
        >
          ${escapeHtml(r.displayName)}
        </button>
      `
      )
      .join('');
  } catch (err) {
    showToast(err.message);
  } finally {
    mapSearchBtnEl.disabled = false;
    mapSearchBtnEl.textContent = 'Find';
  }
}

function openCustomizeModal(dishId) {
  const dish = getVisibleDishes().find((item) => item.id === dishId);
  if (!dish) return;

  state.modalDish = dish;
  state.modalSpice = dish.spiceLevels?.[0] || 'Standard';
  state.modalAddons = new Set();
  state.modalQty = 1;

  document.getElementById('customizeCategory').textContent =
    CATEGORIES.find((c) => c.id === dish.category)?.label || 'Dish';
  document.getElementById('customizeTitle').textContent = dish.name;
  document.getElementById('dishNotes').value = '';
  document.getElementById('spiceGroupLabel').textContent = dish.spiceLabel || 'Preparation';

  renderCustomizeModalState();
  closeAllOverlays();
  backdropEl.classList.add('open');
  customizeModalEl.classList.add('open');
}

function renderCustomizeModalState() {
  const dish = state.modalDish;
  if (!dish) return;

  const spiceChoicesEl = document.getElementById('spiceChoices');
  const levels = dish.spiceLevels && dish.spiceLevels.length > 0 ? dish.spiceLevels : ['Standard'];
  spiceChoicesEl.innerHTML = levels
    .map(
      (level) => `
      <button type="button" class="pill-choice ${state.modalSpice === level ? 'active' : ''}" data-spice="${escapeHtml(level)}">
        ${escapeHtml(level)}
      </button>
    `
    )
    .join('');

  const addonsListEl = document.getElementById('addonsList');
  addonsListEl.innerHTML =
    dish.options && dish.options.length > 0
      ? dish.options
        .map(
          (opt) => `
          <div class="addon-row" data-addon-row="${escapeHtml(opt.id)}">
            <label>
              <input type="checkbox" value="${escapeHtml(opt.id)}" ${state.modalAddons.has(opt.id) ? 'checked' : ''} />
              ${escapeHtml(opt.label)}
            </label>
            <span>+${fmt(opt.price)}</span>
          </div>
        `
        )
        .join('')
      : '<p style="font-size:0.85rem;color:var(--text-muted-light);">No extra add-ons for this item.</p>';

  const addonsCost = (dish.options || [])
    .filter((o) => state.modalAddons.has(o.id))
    .reduce((sum, o) => sum + o.price, 0);
  const lineTotal = (dish.price + addonsCost) * state.modalQty;

  document.getElementById('modalQtyValue').textContent = state.modalQty;
  document.getElementById('modalAddBtn').textContent = `Add to Order · ${fmt(lineTotal)}`;
}

function applyPromoCode(rawCode) {
  const code = rawCode.trim().toUpperCase();
  if (!code) {
    state.promoCode = null;
    promoFeedbackEl.textContent = '';
    renderCart();
    return;
  }

  if (!PROMO_CODES[code]) {
    state.promoCode = null;
    promoFeedbackEl.className = 'promo-feedback error';
    promoFeedbackEl.textContent = `Code "${code}" not recognized. Try HEAVEN10 or FIRSTBITE.`;
    renderCart();
    return;
  }

  state.promoCode = code;
  promoInputEl.value = code;
  renderCart();
  showToast(`Promo ${code} applied!`);
}

function renderOrderStatusSteps(order) {
  const idx = Math.max(0, VALID_ORDER_STATUSES.indexOf(order.status || 'Confirmed'));
  const labels = [
    '1. Confirmed',
    '2. Preparing',
    '3. Out for Delivery',
    '4. Completed',
  ];
  return labels
    .map((label, i) => `<div class="status-step ${i <= idx ? 'active' : ''}">${label}</div>`)
    .join('');
}

function showReceiptModal(order) {
  closeAllOverlays();
  backdropEl.classList.add('open');
  receiptModalEl.classList.add('open');

  const itemsHtml = order.items
    .map(
      (item) => `
      <div class="cost-row" style="color: var(--text-light);">
        <span>${item.qty}x ${escapeHtml(item.name)}</span>
        <span>${fmt(item.unitPrice * item.qty)}</span>
      </div>
    `
    )
    .join('');

  receiptBodyEl.innerHTML = `
    <p style="color: var(--text-muted-light); font-size: 0.92rem;">
      Order <strong style="color: var(--gold-bright);">#${escapeHtml(order.id)}</strong> for <strong>${escapeHtml(order.guestName)}</strong>
      (${`Delivery to ${escapeHtml(order.address || 'your address')}${order.landmark ? ` (${escapeHtml(order.landmark)})` : ''}`}).
    </p>

    <div class="status-steps" id="receiptStatusSteps">
      ${renderOrderStatusSteps(order)}
    </div>

    <div class="cost-summary" style="margin-bottom: 1.15rem;">
      ${itemsHtml}
      <div class="cost-row" style="margin-top:0.5rem;padding-top:0.5rem;border-top:1px solid var(--border-dark);">
        <span>Subtotal</span><span>${fmt(order.totals.subtotal)}</span>
      </div>
      ${order.totals.discount > 0
      ? `<div class="cost-row discount"><span>Discount</span><span>-${fmt(order.totals.discount)}</span></div>`
      : ''
    }
      ${order.fulfillment === 'delivery'
      ? `<div class="cost-row"><span>Delivery</span><span>${order.totals.deliveryFee === 0 ? 'FREE' : fmt(order.totals.deliveryFee)
      }</span></div>`
      : ''
    }
      <div class="cost-row"><span>GST (5%)</span><span>${fmt(order.totals.tax)}</span></div>
      <div class="cost-row"><span>Tip</span><span>${fmt(order.totals.tip)}</span></div>
      <div class="cost-row total"><span>Total (${escapeHtml(order.paymentMethod)})</span><span>${fmt(order.totals.total)}</span></div>
      <div class="cost-row" style="font-size: 0.8rem;">
        <span>Payment Status</span>
        <span style="color: var(--gold-bright);">${escapeHtml(order.paymentStatus || 'Confirmed')}${order.utr ? ` (UTR: ${escapeHtml(order.utr)})` : ''
    }</span>
      </div>
    </div>

    ${order.paymentMethod === 'UPI / QR Pay' &&
      order.paymentStatus === 'Awaiting UPI Payment' &&
      (state.paymentConfig.upiQrImage || state.paymentConfig.upiId)
      ? `<div class="qr-preview-wrap" style="margin-bottom: 1rem;">
            <div class="qr-card">${state.paymentConfig.upiQrImage
        ? `<img src="${escapeHtml(state.paymentConfig.upiQrImage)}" alt="UPI Payment QR" />`
        : generateQrSvg(buildUpiUri(order.totals.total, `Order ${order.id}`), { sizePx: 156 })
      }</div>
            ${state.paymentConfig.upiId
        ? `<a href="${escapeHtml(buildUpiUri(order.totals.total, `Order ${order.id}`))}" class="btn-primary" style="width: 100%; padding: 0.65rem;">
                    Pay ${fmt(order.totals.total)} Now via GPay / PhonePe
                  </a>`
        : ''
      }
          </div>`
      : ''
    }

    <p style="font-size: 0.85rem; color: var(--text-muted-light); margin-bottom: 1.25rem;">
      Confirmation sent to ${escapeHtml(order.phone)}.
    </p>

    <div style="display: flex; flex-wrap: wrap; gap: 0.65rem;">
      <button type="button" class="btn-secondary" id="refreshOrderStatusBtn" style="flex: 1;">Refresh Status</button>
      <button type="button" class="btn-secondary" id="printReceiptBtn" style="flex: 1;">Print Receipt</button>
      <button type="button" class="btn-primary" id="doneReceiptBtn" style="flex: 1;">Done</button>
    </div>
  `;

  document.getElementById('refreshOrderStatusBtn')?.addEventListener('click', async () => {
    try {
      const latest = await api(`/api/orders/${encodeURIComponent(order.id)}`);
      const stepsEl = document.getElementById('receiptStatusSteps');
      if (stepsEl) stepsEl.innerHTML = renderOrderStatusSteps(latest);
      showToast(`Order #${order.id}: ${latest.status}`);
    } catch (err) {
      showToast(err.message);
    }
  });
  document.getElementById('printReceiptBtn')?.addEventListener('click', () => window.print());
  document.getElementById('doneReceiptBtn')?.addEventListener('click', closeAllOverlays);
}

function renderAll() {
  syncCartWithMenu();
  renderCategories();
  renderMenu();
  renderCart();
}

async function refreshPublicMenu() {
  const data = await api('/api/menu');
  state.menuItems = data.menuItems || [];
  if (data.config?.payment) {
    state.paymentConfig = data.config.payment;
  }
  renderAll();
}

// Event Listeners
categoryTabsEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-category]');
  if (!btn) return;
  state.category = btn.dataset.category;
  renderCategories();
  renderMenu();
  if (categoryAboutCardEl) {
    const rect = categoryAboutCardEl.getBoundingClientRect();
    if (rect.top < 84 || rect.top > window.innerHeight * 0.65) {
      categoryAboutCardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
});

searchInputEl.addEventListener('input', (e) => {
  state.search = e.target.value;
  renderMenu();
});

dietaryFiltersEl.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-tag]');
  if (!chip) return;
  const tag = chip.dataset.tag;
  if (state.selectedTags.has(tag)) {
    state.selectedTags.delete(tag);
    chip.classList.remove('active');
  } else {
    state.selectedTags.add(tag);
    chip.classList.add('active');
  }
  renderMenu();
});

sortSelectEl.addEventListener('change', (e) => {
  state.sortBy = e.target.value;
  renderMenu();
});

menuGridEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const { action, id } = btn.dataset;
  if (action === 'quick-add') quickAddDish(id);
  if (action === 'customize') openCustomizeModal(id);
  if (action === 'inc-dish') adjustDishQtyFromCard(id, 1);
  if (action === 'dec-dish') adjustDishQtyFromCard(id, -1);
});

cartItemsContainerEl.addEventListener('click', (e) => {
  const inc = e.target.closest('[data-cart-inc]');
  const dec = e.target.closest('[data-cart-dec]');
  const rem = e.target.closest('[data-cart-remove]');

  if (inc) adjustCartItem(decodeURIComponent(inc.dataset.cartInc), 1);
  if (dec) adjustCartItem(decodeURIComponent(dec.dataset.cartDec), -1);
  if (rem) {
    const sig = decodeURIComponent(rem.dataset.cartRemove);
    state.cart = state.cart.filter((item) => item.signature !== sig);
    saveCart();
    renderAll();
  }
});

document.querySelectorAll('[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => setFulfillment(btn.dataset.mode));
});

document.querySelectorAll('.promo-code-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    applyPromoCode(chip.dataset.promo);
    openCartDrawer();
  });
});

document.getElementById('applyPromoBtn').addEventListener('click', () => {
  applyPromoCode(promoInputEl.value);
});

tipOptionsEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tip]');
  if (!btn) return;
  tipOptionsEl.querySelectorAll('.tip-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');

  if (btn.dataset.tip === 'custom') {
    state.isCustomTip = true;
    customTipFieldEl.style.display = 'flex';
  } else {
    state.isCustomTip = false;
    state.tipPercent = Number(btn.dataset.tip);
    customTipFieldEl.style.display = 'none';
  }
  renderCart();
});

customTipInputEl.addEventListener('input', (e) => {
  state.customTip = Number(e.target.value) || 0;
  renderCart();
});

document.getElementById('spiceChoices').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-spice]');
  if (!btn) return;
  state.modalSpice = btn.dataset.spice;
  renderCustomizeModalState();
});

document.getElementById('addonsList').addEventListener('change', (e) => {
  const checkbox = e.target.closest('input[type="checkbox"]');
  if (!checkbox) return;
  if (checkbox.checked) state.modalAddons.add(checkbox.value);
  else state.modalAddons.delete(checkbox.value);
  renderCustomizeModalState();
});

document.getElementById('modalQtyMinus').addEventListener('click', () => {
  if (state.modalQty > 1) {
    state.modalQty -= 1;
    renderCustomizeModalState();
  }
});

document.getElementById('modalQtyPlus').addEventListener('click', () => {
  state.modalQty += 1;
  renderCustomizeModalState();
});

document.getElementById('modalAddBtn').addEventListener('click', () => {
  if (!state.modalDish) return;
  const selectedAddons = (state.modalDish.options || []).filter((o) =>
    state.modalAddons.has(o.id)
  );
  addToCart({
    dish: state.modalDish,
    spice: state.modalSpice,
    addons: selectedAddons,
    notes: document.getElementById('dishNotes').value,
    qty: state.modalQty,
  });
  closeAllOverlays();
});

document.getElementById('openCartBtn').addEventListener('click', openCartDrawer);
document.getElementById('heroViewOrderBtn').addEventListener('click', openCartDrawer);
mobileCartBarEl.addEventListener('click', openCartDrawer);
document.getElementById('closeCartBtn').addEventListener('click', closeAllOverlays);
document.getElementById('closeCustomizeBtn').addEventListener('click', closeAllOverlays);
document.getElementById('closeReceiptBtn').addEventListener('click', closeAllOverlays);
backdropEl.addEventListener('click', closeAllOverlays);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAllOverlays();
});

// Location & Map Picker Listeners
useMyLocationBtnEl.addEventListener('click', () => {
  requestUserLocation(async (lat, lng) => {
    state.deliveryLocation = { lat, lng };
    state.tempMapCoords = { lat, lng };
    updatePinnedLocationBadge();
    if (state.leafletMap && state.leafletMarker) {
      state.leafletMarker.setLatLng([lat, lng]);
      state.leafletMap.setView([lat, lng], 16);
    }
    useMyLocationBtnEl.textContent = 'Getting Address...';
    const addr = await reverseGeocode(lat, lng);
    state.tempMapAddress = addr;
    guestAddressEl.value = addr;
    updatePinnedLocationBadge();
    guestLandmarkEl.focus();
    showToast('Current location chosen!');
  });
});

openMapPickerBtnEl.addEventListener('click', openMapPickerModal);

mapGpsBtnEl.addEventListener('click', () => {
  requestUserLocation(async (lat, lng) => {
    await setMapPin(lat, lng);
  });
});

mapSearchBtnEl.addEventListener('click', runMapSearch);
mapSearchInputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    runMapSearch();
  }
});

mapSearchResultsEl.addEventListener('click', (e) => {
  const item = e.target.closest('[data-lat]');
  if (!item) return;
  const lat = Number(item.dataset.lat);
  const lon = Number(item.dataset.lon);
  const name = item.dataset.name;
  mapSearchResultsEl.style.display = 'none';
  setMapPin(lat, lon, name);
});

document.getElementById('confirmMapLocationBtn').addEventListener('click', () => {
  state.deliveryLocation = { ...state.tempMapCoords };
  if (state.tempMapAddress) {
    guestAddressEl.value = state.tempMapAddress;
  }
  updatePinnedLocationBadge();
  openCartDrawer();
  showToast('Delivery location pinned!');
});

document.getElementById('cancelMapPickerBtn').addEventListener('click', openCartDrawer);
document.getElementById('closeMapPickerBtn').addEventListener('click', openCartDrawer);

paymentMethodsGroupEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-pay-method]');
  if (!btn) return;
  state.selectedPaymentMethod = btn.dataset.payMethod;
  renderPaymentOptions(calculateTotals().total);
});

upiDetailsBoxEl.addEventListener('click', async (e) => {
  if (!e.target.closest('#copyUpiBtn')) return;
  try {
    await navigator.clipboard.writeText(state.paymentConfig.upiId);
    showToast('UPI ID copied!');
  } catch {
    showToast(state.paymentConfig.upiId);
  }
});

checkoutFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.cart.length === 0) return;

  try {
    placeOrderBtnEl.disabled = true;
    placeOrderBtnEl.textContent = 'Placing Order...';

    const payload = {
      guestName: document.getElementById('guestName').value.trim(),
      phone: document.getElementById('guestPhone').value.trim(),
      altPhone: guestAltPhoneEl.value.trim(),
      address: guestAddressEl.value.trim(),
      landmark: guestLandmarkEl.value.trim(),
      location: state.fulfillment === 'delivery' ? state.deliveryLocation : null,
      paymentMethod: state.selectedPaymentMethod,
      utr: document.getElementById('upiUtrInput')?.value.trim() || '',
      fulfillment: state.fulfillment,
      promoCode: state.promoCode,
      tipPercent: state.tipPercent,
      customTip: state.customTip,
      isCustomTip: state.isCustomTip,
      items: state.cart.map((item) => ({
        dishId: item.dishId,
        name: item.name,
        qty: item.qty,
        spice: item.spice,
        notes: item.notes,
        addonIds: (item.addons || []).map((a) => a.id),
      })),
    };

    const res = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    state.cart = [];
    state.promoCode = null;
    state.deliveryLocation = null;
    updatePinnedLocationBadge();
    promoInputEl.value = '';
    promoFeedbackEl.textContent = '';
    saveCart();
    checkoutFormEl.reset();
    if (state.customer && !state.customer.name && payload.guestName) {
      state.customer.name = payload.guestName;
      applyCustomerAuthUi();
    }
    prefillCheckoutFromCustomer();
    renderAll();
    showReceiptModal(res.order);
  } catch (err) {
    showToast(err.message);
    renderCart();
  }
});

otpPhoneFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  const phone = otpPhoneInputEl.value.trim();
  await sendOtpForPhone(phone);
});

otpCodeInputEl.addEventListener('input', () => {
  const cleaned = otpCodeInputEl.value.replace(/\D/g, '').slice(0, 6);
  if (otpCodeInputEl.value !== cleaned) {
    otpCodeInputEl.value = cleaned;
  }
});

autoFillOtpBtnEl.addEventListener('click', () => {
  if (!currentFallbackOtp) return;
  otpCodeInputEl.value = currentFallbackOtp;
  otpGateErrorEl.textContent = '';
  verifyOtpBtnEl.focus();
});

changeOtpPhoneBtnEl.addEventListener('click', () => {
  resetOtpGateToPhoneStep();
  otpPhoneInputEl.focus();
});

resendOtpBtnEl.addEventListener('click', async () => {
  if (!state.otpPendingPhone) return;
  await sendOtpForPhone(state.otpPendingPhone);
  showToast('Fresh OTP generated');
});

otpVerifyFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  otpGateErrorEl.textContent = '';
  verifyOtpBtnEl.disabled = true;
  verifyOtpBtnEl.textContent = 'Verifying...';
  try {
    const res = await api('/api/customer/verify-otp', {
      method: 'POST',
      body: JSON.stringify({
        phone: state.otpPendingPhone,
        otp: otpCodeInputEl.value.trim(),
      }),
    });
    state.customer = res.customer;
    otpPhoneFormEl.reset();
    resetOtpGateToPhoneStep();
    applyCustomerAuthUi();
    prefillCheckoutFromCustomer();
    await refreshPublicMenu().catch((err) => console.warn('Menu fetch fallback:', err));
    showToast('Verified! Welcome to Code Taste of Heaven.');
  } catch (err) {
    otpGateErrorEl.textContent = err.message || 'Invalid OTP.';
  } finally {
    verifyOtpBtnEl.disabled = false;
    verifyOtpBtnEl.textContent = 'Verify & View Menu';
  }
});

openCustomerBtnEl.addEventListener('click', openCustomerModal);
closeCustomerBtnEl.addEventListener('click', closeAllOverlays);

refreshCustomerOrdersBtnEl.addEventListener('click', fetchAndRenderCustomerOrders);

customerLogoutBtnEl.addEventListener('click', async () => {
  try {
    await api('/api/customer/logout', { method: 'POST' });
  } catch {
    // Clear UI state regardless
  }
  state.customer = null;
  closeAllOverlays();
  otpPhoneFormEl.reset();
  resetOtpGateToPhoneStep();
  otpGateSubtitleEl.textContent =
    'Signed out safely. Enter your phone number to receive a fresh OTP via SMS.';
  applyCustomerAuthUi();
  otpPhoneInputEl.focus();
  showToast('Signed out. Request a new OTP to sign back in.');
});

customerOrdersListEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-reorder]');
  if (!btn) return;
  reorderItemsFromOrder(btn.dataset.reorder);
});

renderAll();
refreshCustomerSession().catch((err) => {
  console.warn('Customer session check:', err);
  applyCustomerAuthUi();
});

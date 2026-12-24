/**
 * سامانه مدیریت اتوماسیون و ارتباطات - هسته پردازش منطق، دیتابیس و ارتباط با سخت‌افزار
 * سازگار با Cloudflare Pages، PWA و کارکرد ۱۰۰٪ آفلاین (Offline-First)
 */

// نسخه رسمی و سراسری پروژه - پس از هر بار تغییرات، این نسخه تغییر می‌یابد تا برنامه‌های نصب‌شده قدیمی بروزرسانی شوند
var APP_VERSION = '3.3.29';
window.APP_VERSION = APP_VERSION;

// ==========================================
// ۱. تبدیل تاریخ میلادی به هجری شمسی (Jalali)
// ==========================================
function gregorianToJalali(gy, gm, gd) {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = (gy <= 1600) ? 0 : 979;
  gy -= (gy <= 1600) ? 621 : 1600;
  const gy2 = (gm > 2) ? (gy + 1) : gy;
  let days = (365 * gy) + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) - 80 + gd + g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  jy += Math.floor((days - 1) / 365);
  if (days > 0) days = (days - 1) % 365;
  const jm = (days < 186) ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + ((days < 186) ? (days % 31) : ((days - 186) % 30));
  return { jy, jm, jd };
}

function getFormattedJalali(date = new Date()) {
  const { jy, jm, jd } = gregorianToJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const pad = (n) => String(n).padStart(2, '0');
  const daysOfWeek = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه'];
  const months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const dayName = daysOfWeek[date.getDay()];
  const monthName = months[jm - 1];
  const timeStr = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  const dateNumStr = `${jy}/${pad(jm)}/${pad(jd)}`;
  const fullPersian = `${dayName}، ${jd} ${monthName} ${jy} - ساعت ${timeStr.slice(0, 5)}`;
  return { jy, jm, jd, dateNumStr, timeStr, fullPersian };
}

// تابع امن سراسری escapeHtml جهت جلوگیری از حملات XSS و خطاهای ReferenceError
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
window.escapeHtml = escapeHtml;

// ==========================================
// ۲. مدیریت پایگاه داده مرکزی (Cloudflare D1 Bridge)
// ==========================================
function getCloudDB() {
  return (typeof window !== 'undefined' && window.CloudDB) ? window.CloudDB : null;
}

function getCloudState() {
  const c = getCloudDB();
  return c && typeof c.getState === 'function'
    ? c.getState()
    : {
        ready: false,
        d1Connected: false,
        d1ErrorCode: '',
        d1Error: '',
        signedIn: false,
        adminSignedIn: false,
        adminProfile: null,
        operatorProfile: null,
        graphs: [],
        admins: [],
        orgStructure: null,
        assets: [],
        personnelOverrides: [],
      };
}

function requireCloudAuth(promptIfMissing = true) {
  const st = getCloudState();
  if (st.d1Connected) return true;
  if (promptIfMissing) {
    if (st.d1ErrorCode === 'D1_NOT_BOUND') {
      if (typeof showToast === 'function') {
        showToast('دیتابیس کلادفلر (D1 با نام DB) به Worker متصل نشده است. لطفاً در Cloudflare Workers > Settings > Bindings دیتابیس D1 را با نام DB متصل کنید.', 'error');
      }
    } else if (st.d1ErrorCode === 'WORKER_INACTIVE') {
      if (typeof showToast === 'function') {
        showToast('سرویس API کلادفلر در این پیش‌نمایش فعال نیست؛ پس از استقرار روی Cloudflare Worker فعال می‌شود.', 'warning');
      }
    } else {
      if (typeof showToast === 'function') {
        showToast(st.d1Error || 'ارتباط با پایگاه داده کلادفلر (D1) برقرار نیست. لطفاً دکمه «بررسی اتصال» را بزنید.', 'error');
      }
      refreshCloudConnection(false);
    }
  }
  return false;
}

async function refreshCloudConnection(showFeedback = true) {
  const c = getCloudDB();
  if (!c || typeof c.refreshBootstrap !== 'function') {
    if (showFeedback && typeof showToast === 'function') {
      showToast('هسته اتصال کلادفلر هنوز بارگذاری نشده است.', 'warning');
    }
    return false;
  }
  const ok = await c.refreshBootstrap();
  updateCloudAuthUI();
  if (showFeedback && typeof showToast === 'function') {
    const st = getCloudState();
    if (ok) {
      showToast('اتصال به پایگاه داده مرکزی کلادفلر (D1) و فضای ذخیره عکس برقرار است.', 'success');
    } else if (st.d1ErrorCode === 'D1_NOT_BOUND') {
      showToast('دیتابیس D1 به Worker متصل نیست (Binding با نام DB یافت نشد).', 'error');
    } else if (st.d1ErrorCode === 'WORKER_INACTIVE') {
      showToast('در محیط پیش‌نمایش بدون Worker، API کلادفلر غیرفعال است.', 'warning');
    } else {
      showToast(st.d1Error || 'خطا در اتصال به دیتابیس کلادفلر (D1).', 'error');
    }
  }
  return ok;
}

async function handleCloudGoogleSignIn() {
  return refreshCloudConnection(true);
}

async function handleCloudGoogleSignOut() {
  return handleAdminLogout();
}

function handleCloudAuthAction() {
  return refreshCloudConnection(true);
}

function copyMyCloudUid() {
  // نگهداری جهت سازگاری با فراخوانی‌های قدیمی
}

function updateCloudAuthUI() {
  const st = getCloudState();
  const headerDot = document.getElementById('headerCloudAuthDot');
  const headerText = document.getElementById('headerCloudAuthText');
  const statusDot = document.getElementById('cloudStatusIndicatorDot');
  const statusTitle = document.getElementById('cloudStatusTitle');
  const statusSub = document.getElementById('cloudStatusSubtitle');
  const refreshBtn = document.getElementById('cloudRefreshBtn');

  if (!st.ready) {
    if (headerDot) headerDot.className = 'w-2 h-2 rounded-full bg-amber-400 animate-pulse';
    if (headerText) headerText.textContent = 'در حال اتصال...';
    if (statusDot) statusDot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse shrink-0';
    if (statusTitle) statusTitle.textContent = 'در حال بررسی اتصال به پایگاه داده کلادفلر (D1)...';
    if (statusSub) statusSub.textContent = 'تمام فعالیت‌ها، تنظیمات و تصاویر مستقیماً در پایگاه داده مرکزی کلادفلر ذخیره می‌شوند.';
    if (refreshBtn) refreshBtn.textContent = 'بررسی اتصال';
    return;
  }

  if (st.d1Connected) {
    if (headerDot) headerDot.className = 'w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]';
    if (headerText) headerText.textContent = st.adminSignedIn ? 'مدیر D1' : 'کلادفلر متصل';
    if (statusDot) statusDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] shrink-0';
    if (statusTitle) {
      statusTitle.textContent = 'متصل به پایگاه داده مرکزی و فضای ذخیره عکس کلادفلر (D1)';
    }
    if (statusSub) {
      statusSub.textContent = st.adminSignedIn && st.adminProfile
        ? `نشست مدیریت فعال: ${st.adminProfile.fullName || st.adminProfile.username} • داده‌ها و عکس‌ها در Cloudflare D1 همگام هستند`
        : 'تمامی فعالیت‌ها، عکس‌ها و تنظیمات مستقیماً در دیتابیس کلادفلر ذخیره و بین همه دستگاه‌ها همگام می‌شوند.';
    }
    if (refreshBtn) refreshBtn.textContent = 'بروزرسانی';
  } else if (st.d1ErrorCode === 'D1_NOT_BOUND') {
    if (headerDot) headerDot.className = 'w-2 h-2 rounded-full bg-rose-400 animate-pulse';
    if (headerText) headerText.textContent = 'D1 متصل نیست';
    if (statusDot) statusDot.className = 'w-2.5 h-2.5 rounded-full bg-rose-400 animate-pulse shrink-0';
    if (statusTitle) statusTitle.textContent = 'دیتابیس کلادفلر (D1) به Worker متصل نشده است';
    if (statusSub) statusSub.textContent = 'در پنل Cloudflare Worker > Settings > Bindings یک دیتابیس D1 با نام متغیر DB متصل کنید و دوباره Deploy نمایید.';
    if (refreshBtn) refreshBtn.textContent = 'بررسی مجدد';
  } else if (st.d1ErrorCode === 'WORKER_INACTIVE') {
    if (headerDot) headerDot.className = 'w-2 h-2 rounded-full bg-amber-400';
    if (headerText) headerText.textContent = 'پیش‌نمایش';
    if (statusDot) statusDot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0';
    if (statusTitle) statusTitle.textContent = 'در انتظار استقرار روی Cloudflare Worker';
    if (statusSub) statusSub.textContent = 'در محیط پیش‌نمایش موقت، Worker فعال نیست؛ پس از نصب روی Cloudflare Worker اتصال D1 برقرار می‌شود.';
    if (refreshBtn) refreshBtn.textContent = 'بررسی اتصال';
  } else {
    if (headerDot) headerDot.className = 'w-2 h-2 rounded-full bg-rose-400';
    if (headerText) headerText.textContent = 'قطع ارتباط';
    if (statusDot) statusDot.className = 'w-2.5 h-2.5 rounded-full bg-rose-400 shrink-0';
    if (statusTitle) statusTitle.textContent = 'خطا در اتصال به پایگاه داده کلادفلر (D1)';
    if (statusSub) statusSub.textContent = st.d1Error || 'ارتباط با سرور کلادفلر برقرار نشد.';
    if (refreshBtn) refreshBtn.textContent = 'تلاش مجدد';
  }
}

async function saveGraphRecord(record) {
  const c = getCloudDB();
  if (!c) throw new Error('CloudDB آماده نیست');
  return await c.saveGraphRecord(record);
}

async function getAllGraphRecords() {
  const c = getCloudDB();
  const st = getCloudState();
  if (!c || !st.d1Connected || !st.adminSignedIn) return [];
  return await c.getAllGraphRecords();
}

async function deleteGraphRecord(id) {
  const c = getCloudDB();
  if (!c) throw new Error('CloudDB آماده نیست');
  return await c.deleteGraphRecord(String(id));
}

async function updateGraphRecord(record) {
  const c = getCloudDB();
  if (!c) throw new Error('CloudDB آماده نیست');
  return await c.updateGraphRecord(record);
}

async function getAdminsList() {
  const c = getCloudDB();
  const st = getCloudState();
  if (!c || !st.d1Connected || !st.adminSignedIn) return [];
  return await c.getAdminsList();
}

async function saveAdminUser(admin) {
  const c = getCloudDB();
  if (!c) throw new Error('CloudDB آماده نیست');
  return await c.saveAdminUser(admin);
}

async function deleteAdminUser(username) {
  const c = getCloudDB();
  if (!c) throw new Error('CloudDB آماده نیست');
  return await c.deleteAdminUser(username);
}

async function getAllAssetRebuildableRecordsFromDB() {
  const c = getCloudDB();
  const st = getCloudState();
  if (!c || !st.d1Connected) {
    return st.assets && st.assets.length > 0 ? [...st.assets] : [...DEFAULT_ASSET_REBUILDABLES];
  }
  const items = await c.getAllAssetCatalogItems();
  return items && items.length > 0 ? items : [...DEFAULT_ASSET_REBUILDABLES];
}

async function saveAssetRebuildableRecordToDB(record) {
  const c = getCloudDB();
  if (!c) throw new Error('CloudDB آماده نیست');
  return await c.saveAssetRebuildableRecord(record);
}

async function updateAssetRebuildableRecordInDB(record) {
  return await saveAssetRebuildableRecordToDB(record);
}

async function saveMultipleAssetRebuildablesToDB(records) {
  const c = getCloudDB();
  if (!c) throw new Error('CloudDB آماده نیست');
  return await c.saveMultipleAssetRebuildables(records);
}

async function deleteAssetRebuildableRecordFromDB(id) {
  const c = getCloudDB();
  if (!c) throw new Error('CloudDB آماده نیست');
  return await c.deleteAssetRebuildableRecord(String(id));
}

function applyPersonnelOverrides() {
  const baseList = (typeof window !== 'undefined' && Array.isArray(window.INITIAL_PERSONNEL_DATA))
    ? window.INITIAL_PERSONNEL_DATA
    : [];
  const overrides = getCloudState().personnelOverrides || [];
  if (!overrides.length) {
    if (baseList.length > 0) initPersonnelState(baseList);
    return;
  }

  const byCode = new Map();
  baseList.forEach((p) => {
    const code = String(p.code || '').trim();
    if (code) byCode.set(code, { ...p });
  });

  overrides.forEach((ov) => {
    const code = String(ov.code || '').trim();
    if (!code) return;
    if (ov.action === 'delete') {
      byCode.delete(code);
    } else {
      const prev = byCode.get(code) || {};
      byCode.set(code, {
        ...prev,
        code,
        name: ov.name || prev.name || code,
        nationalId: ov.nationalId !== undefined && ov.nationalId !== '' ? ov.nationalId : (prev.nationalId || ''),
        mobile: ov.mobile !== undefined && ov.mobile !== '' ? ov.mobile : (prev.mobile || ''),
        management: ov.management || prev.management || 'مدیریت اتوماسیون و ارتباطات',
        supervision: ov.supervision !== undefined ? ov.supervision : (prev.supervision || ''),
        serviceUnit: ov.serviceUnit !== undefined ? ov.serviceUnit : (prev.serviceUnit || ''),
        jobTitle: ov.jobTitle !== undefined ? ov.jobTitle : (prev.jobTitle || ''),
      });
    }
  });

  initPersonnelState(Array.from(byCode.values()));
}

window.onCloudStateSync = function(reason) {
  updateCloudAuthUI();
  const st = getCloudState();

  if (reason === 'adminSignedIn' || reason === 'orgStructure') {
    populateOrgDropdowns();
    renderOrgManagementUI();
    updateAdminFilterDropdowns();
  }

  if (reason === 'operatorProfile') {
    if (st.operatorProfile && (st.operatorProfile.personnelId || st.operatorProfile.name)) {
      const cloudOp = enrichOperatorFromPersonnelDB({ ...st.operatorProfile });
      window.AppState.operator = cloudOp;
      persistOperatorPermanently(cloudOp);
      updateOperatorSummaryUI();
      populateAsettDatalist();
    }
  }

  if (reason === 'adminSignedIn' || reason === 'assets') {
    window.AppState.assetRecords = (st.assets && st.assets.length > 0)
      ? [...st.assets]
      : [...DEFAULT_ASSET_REBUILDABLES];
    populateAsettDatalist();
    if (window.AppState.currentView === 'admin' && typeof renderAssetRebuildableUI === 'function') {
      renderAssetRebuildableUI(true);
    }
  }

  if (reason === 'adminSignedIn' || reason === 'graphs') {
    if (typeof updatePendingQueueCount === 'function') updatePendingQueueCount();
    if (window.AppState.currentView === 'admin' && typeof loadAdminReports === 'function') {
      loadAdminReports(true);
    }
  }

  if (reason === 'adminSignedIn' || reason === 'admins') {
    if (st.adminSignedIn && st.adminProfile) {
      window.AppState.currentUser = { ...st.adminProfile };
      try {
        sessionStorage.setItem('automation_admin_session', JSON.stringify(window.AppState.currentUser));
      } catch (e) {}
    }
    if (window.AppState.currentView === 'admin' && canAccessAdminManage() && typeof loadAdminUsersList === 'function') {
      loadAdminUsersList();
    }
  }

  if (reason === 'adminSignedIn' || reason === 'personnelOverrides') {
    applyPersonnelOverrides();
    if (window.AppState.currentView === 'admin' && typeof renderPersonnelTable === 'function') {
      renderPersonnelTable();
    }
  }

  if (reason === 'adminSignedOut') {
    window.AppState.allReports = [];
    window.AppState.currentUser = null;
    try {
      sessionStorage.removeItem('automation_admin_session');
    } catch (e) {}
    if (window.AppState.currentView === 'admin' && typeof switchToHomeView === 'function') {
      switchToHomeView();
    }
    populateOrgDropdowns();
    populateAsettDatalist();
    if (typeof updatePendingQueueCount === 'function') updatePendingQueueCount();
  }
};

// ==========================================
// ۳. وضعیت برنامه، پوسته (تم) و متغیرهای سراسری
// ==========================================
window.AppState = window.AppState || {
  currentView: 'home',
  currentUser: null,
  operator: null,
  capturedImageBase64: null,
  capturedImages: [],
  addedActivities: [],
  currentLocation: { lat: null, lng: null, accuracy: null, timestamp: null },
  colleagues: [],
  personnel: [],
  personnelMap: new Map(),
  personnelSearchQuery: '',
  personnelCurrentPage: 1,
  personnelPageSize: 50,
  assetRecords: [],
  filteredAssetRecords: [],
  assetSearchQuery: '',
  assetFilterSupervision: '',
  assetFilterUnit: '',
  deferredPrompt: null,
  selectedQrTargetField: null,
  activeCameraStream: null,
  theme: localStorage.getItem('automation_app_theme') || 'dark',
};

if (!window.AppState.addedActivities) {
    window.AppState.addedActivities = [];
}

function applyTheme(themeName) {
  const isLight = themeName === 'light';
  window.AppState.theme = themeName;
  localStorage.setItem('automation_app_theme', themeName);

  if (isLight) {
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('light');
  } else {
    document.documentElement.classList.remove('light');
    document.documentElement.classList.add('dark');
  }

  // به‌روزرسانی دکمه و متای تم
  const themeText = document.getElementById('themeToggleText');
  const sunIcon = document.getElementById('themeSunIcon');
  const moonIcon = document.getElementById('themeMoonIcon');
  const metaThemeColor = document.querySelector('meta[name="theme-color"]');

  if (themeText) {
    themeText.textContent = isLight ? 'حالت شب' : 'حالت روز';
  }
  if (sunIcon && moonIcon) {
    if (isLight) {
      sunIcon.classList.add('hidden');
      moonIcon.classList.remove('hidden');
    } else {
      sunIcon.classList.remove('hidden');
      moonIcon.classList.add('hidden');
    }
  }
  if (metaThemeColor) {
    metaThemeColor.setAttribute('content', isLight ? '#f1f5f9' : '#0f172a');
  }
}

function toggleTheme() {
  const current = window.AppState.theme || (document.documentElement.classList.contains('dark') ? 'dark' : 'light');
  const nextTheme = current === 'dark' ? 'light' : 'dark';
  applyTheme(nextTheme);
  if (typeof showToast === 'function') {
    showToast(`حالت ${nextTheme === 'light' ? 'روز (روشن)' : 'شب (تاریک)'} فعال شد`, 'info');
  }
}

function initThemeUI() {
  const currentTheme = localStorage.getItem('automation_app_theme') || 'dark';
  applyTheme(currentTheme);
}

const OPERATOR_STORAGE_KEY = 'automation_operator_profile';
const OPERATOR_IDB_NAME = 'automation_pwa_persistent_db';
const OPERATOR_IDB_STORE = 'kv_store';
const PENDING_GRAPHS_IDB_STORE = 'pending_graphs';
const OFFLINE_IDB_VERSION = 2;

function openOperatorPersistDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
    const req = indexedDB.open(OPERATOR_IDB_NAME, OFFLINE_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OPERATOR_IDB_STORE)) {
        db.createObjectStore(OPERATOR_IDB_STORE);
      }
      if (!db.objectStoreNames.contains(PENDING_GRAPHS_IDB_STORE)) {
        const store = db.createObjectStore(PENDING_GRAPHS_IDB_STORE, { keyPath: 'offlineId' });
        store.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function isOfflineOrNetworkFailure(err) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  if (
    err.isNetworkError ||
    code === 'NETWORK_ERROR' ||
    code === 'WORKER_INACTIVE' ||
    code === 'D1_NOT_BOUND' ||
    code === 'CONNECTION_ERROR'
  ) {
    return true;
  }
  if (typeof err.status === 'number' && err.status >= 500) return true;
  if (err.status === undefined && (err.name === 'TypeError' || /fetch|network|offline|timeout/i.test(String(err.message || '')))) {
    return true;
  }
  return false;
}

async function enqueuePendingGraphRecord(record) {
  const offlineId = String(
    record.offlineId ||
    record.id ||
    `graph_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );
  const queuedRecord = {
    ...record,
    id: offlineId,
    offlineId,
    syncStatus: 'pending',
    syncedAt: '',
    queuedAt: record.queuedAt || new Date().toISOString(),
  };

  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(() => {});
    }
  } catch (e) {}

  const db = await openOperatorPersistDB();
  await new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(PENDING_GRAPHS_IDB_STORE, 'readwrite');
      tx.objectStore(PENDING_GRAPHS_IDB_STORE).put(queuedRecord);
      tx.oncomplete = () => {
        try { db.close(); } catch (e) {}
        resolve();
      };
      tx.onerror = () => {
        const err = tx.error;
        try { db.close(); } catch (e) {}
        reject(err || new Error('Failed to store offline graph'));
      };
    } catch (err) {
      try { db.close(); } catch (e) {}
      reject(err);
    }
  });

  try {
    if ('serviceWorker' in navigator && 'SyncManager' in window) {
      navigator.serviceWorker.ready
        .then((reg) => reg.sync && reg.sync.register('sync-pending-graphs'))
        .catch(() => {});
    }
  } catch (e) {}

  return offlineId;
}

async function getPendingGraphQueue() {
  try {
    const db = await openOperatorPersistDB();
    return await new Promise((resolve) => {
      try {
        if (!db.objectStoreNames.contains(PENDING_GRAPHS_IDB_STORE)) {
          try { db.close(); } catch (e) {}
          resolve([]);
          return;
        }
        const tx = db.transaction(PENDING_GRAPHS_IDB_STORE, 'readonly');
        const req = tx.objectStore(PENDING_GRAPHS_IDB_STORE).getAll();
        req.onsuccess = () => {
          try { db.close(); } catch (e) {}
          const list = Array.isArray(req.result) ? req.result : [];
          list.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
          resolve(list);
        };
        req.onerror = () => {
          try { db.close(); } catch (e) {}
          resolve([]);
        };
      } catch (e) {
        try { db.close(); } catch (err) {}
        resolve([]);
      }
    });
  } catch (e) {
    return [];
  }
}

async function removePendingGraphFromQueue(offlineId) {
  if (!offlineId) return;
  try {
    const db = await openOperatorPersistDB();
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(PENDING_GRAPHS_IDB_STORE, 'readwrite');
        tx.objectStore(PENDING_GRAPHS_IDB_STORE).delete(String(offlineId));
        tx.oncomplete = () => {
          try { db.close(); } catch (e) {}
          resolve();
        };
        tx.onerror = () => {
          try { db.close(); } catch (e) {}
          resolve();
        };
      } catch (e) {
        try { db.close(); } catch (err) {}
        resolve();
      }
    });
  } catch (e) {}
}

function enrichOperatorFromPersonnelDB(op) {
  if (!op || typeof op !== 'object') return op;
  const copy = { ...op };
  if (copy.personnelId && typeof findPersonnelByCode === 'function') {
    const match = findPersonnelByCode(copy.personnelId);
    if (match) {
      if (!copy.firstName || !copy.lastName) {
        copy.firstName = match.firstName || '';
        copy.lastName = match.lastName || '';
      }
      if (!copy.nationalId) copy.nationalId = match.nationalId || '';
      if (!copy.mobile) copy.mobile = match.mobile || '';
    }
  }
  return copy;
}

function persistOperatorPermanently(profile) {
  if (!profile || (!profile.personnelId && !profile.name)) return;
  const serialized = JSON.stringify(profile);
  try {
    localStorage.setItem(OPERATOR_STORAGE_KEY, serialized);
  } catch (e) {}
  try {
    sessionStorage.setItem(OPERATOR_STORAGE_KEY, serialized);
  } catch (e) {}
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(() => {});
    }
  } catch (e) {}
  openOperatorPersistDB()
    .then((db) => {
      try {
        const tx = db.transaction(OPERATOR_IDB_STORE, 'readwrite');
        tx.objectStore(OPERATOR_IDB_STORE).put(profile, OPERATOR_STORAGE_KEY);
        tx.oncomplete = () => { try { db.close(); } catch (e) {} };
        tx.onerror = () => { try { db.close(); } catch (e) {} };
      } catch (e) {
        try { db.close(); } catch (err) {}
      }
    })
    .catch(() => {});
}

async function loadPersistedOperatorFromIDB() {
  try {
    const db = await openOperatorPersistDB();
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(OPERATOR_IDB_STORE, 'readonly');
        const req = tx.objectStore(OPERATOR_IDB_STORE).get(OPERATOR_STORAGE_KEY);
        req.onsuccess = () => {
          try { db.close(); } catch (e) {}
          resolve(req.result || null);
        };
        req.onerror = () => {
          try { db.close(); } catch (e) {}
          resolve(null);
        };
      } catch (e) {
        try { db.close(); } catch (err) {}
        resolve(null);
      }
    });
  } catch (e) {
    return null;
  }
}

function loadOperatorProfile() {
  try {
    let op = null;
    try {
      const savedLocal = localStorage.getItem(OPERATOR_STORAGE_KEY);
      if (savedLocal) op = JSON.parse(savedLocal);
    } catch (e) {}

    if (!op) {
      const st = getCloudState();
      if (st && st.operatorProfile && (st.operatorProfile.personnelId || st.operatorProfile.name)) {
        op = { ...st.operatorProfile };
      }
    }

    if (!op) {
      try {
        const sess = sessionStorage.getItem(OPERATOR_STORAGE_KEY);
        if (sess) op = JSON.parse(sess);
      } catch (e) {}
    }

    if (op && (op.personnelId || op.name)) {
      op = enrichOperatorFromPersonnelDB(op);
      window.AppState.operator = op;
      persistOperatorPermanently(op);
      const c = getCloudDB();
      if (c && typeof c.saveUserOperatorProfile === 'function') {
        c.saveUserOperatorProfile(op).catch(() => {});
      }
    } else {
      // بازیابی پشتیبان از IndexedDB در صورت پاک شدن localStorage توسط مرورگر
      loadPersistedOperatorFromIDB().then((idbOp) => {
        if (idbOp && (idbOp.personnelId || idbOp.name) && (!window.AppState.operator || !window.AppState.operator.personnelId)) {
          const restored = enrichOperatorFromPersonnelDB(idbOp);
          window.AppState.operator = restored;
          persistOperatorPermanently(restored);
          const c = getCloudDB();
          if (c && typeof c.saveUserOperatorProfile === 'function') {
            c.saveUserOperatorProfile(restored).catch(() => {});
          }
          updateOperatorSummaryUI();
          if (typeof populateAsettDatalist === 'function') populateAsettDatalist();
        }
      });
    }
  } catch (e) {
    console.error('Error loading operator profile', e);
  }
  updateOperatorSummaryUI();
}

let _operatorAutoSaveTimer = null;
let _pendingOperatorData = null;

function toggleOperatorAccordion(forceState) {
  const acc = document.getElementById('operatorDetailsAccordion');
  const icon = document.getElementById('operatorAccordionIcon');
  const btnText = document.getElementById('operatorAccordionBtnText');
  if (!acc) return;

  const isCurrentlyOpen = !acc.classList.contains('hidden');
  const shouldOpen = forceState !== undefined ? forceState : !isCurrentlyOpen;

  if (shouldOpen) {
    acc.classList.remove('hidden');
    if (icon) icon.style.transform = 'rotate(180deg)';
    if (btnText) btnText.textContent = 'بستن مشخصات';
  } else {
    if (_operatorAutoSaveTimer) {
      clearInterval(_operatorAutoSaveTimer);
      _operatorAutoSaveTimer = null;
    }
    const noticeBox = document.getElementById('operatorAutoSaveNotice');
    if (noticeBox) noticeBox.classList.add('hidden');
    acc.classList.add('hidden');
    if (icon) icon.style.transform = 'rotate(0deg)';
    if (btnText) btnText.textContent = 'مشاهده مشخصات';
  }
}
window.toggleOperatorAccordion = toggleOperatorAccordion;

function renderOperatorFields(op) {
  if (!op) return;
  const fullName = op.name || `${op.firstName || ''} ${op.lastName || ''}`.trim() || '---';
  const pid = op.personnelId || op.code || '---';
  const nid = op.nationalId || '---';
  const mobile = op.mobile ? ('0' + String(op.mobile).replace(/^0+/, '')) : '---';
  const management = op.management || 'مدیریت اتوماسیون و ارتباطات';
  const supervision = op.supervision || '---';
  const unit = op.unit || op.serviceUnit || '---';
  const role = op.role || op.jobTitle || '---';

  const headerShortEl = document.getElementById('dispHeaderShortInfo');
  if (headerShortEl) {
    headerShortEl.textContent = `${fullName} (${pid})`;
  }

  const fnEl = document.getElementById('dispFullName');
  if (fnEl) fnEl.textContent = fullName;
  const pidEl = document.getElementById('dispPersonnelId');
  if (pidEl) pidEl.textContent = pid;
  const nidEl = document.getElementById('dispNationalId');
  if (nidEl) nidEl.textContent = nid;
  const mobEl = document.getElementById('dispMobile');
  if (mobEl) mobEl.textContent = mobile;
  const mgmtEl = document.getElementById('dispManagement');
  if (mgmtEl) mgmtEl.textContent = management;
  const supEl = document.getElementById('dispSupervision');
  if (supEl) supEl.textContent = supervision;
  const unitEl = document.getElementById('dispUnit');
  if (unitEl) unitEl.textContent = unit;
  const roleEl = document.getElementById('dispRole');
  if (roleEl) roleEl.textContent = role;

  // سازگاری با المان‌های قدیمی
  const opFn = document.getElementById('opFullName');
  if (opFn) opFn.textContent = fullName;
  const opPid = document.getElementById('opPersonnelId');
  if (opPid) opPid.textContent = pid;
  const opUnitEl = document.getElementById('opUnit');
  if (opUnitEl) opUnitEl.textContent = unit;
  const opSupEl = document.getElementById('opSupervision');
  if (opSupEl) opSupEl.textContent = supervision;
  const opRoleEl = document.getElementById('opRole');
  if (opRoleEl) opRoleEl.textContent = role;
}
window.renderOperatorFields = renderOperatorFields;

function updateOperatorSummaryUI() {
  const container = document.getElementById('operatorSummaryContainer');
  const alertBox = document.getElementById('operatorMissingAlert');
  const noticeBox = document.getElementById('operatorAutoSaveNotice');
  const commitNowBtn = document.getElementById('commitNowBtn');
  const statusBadge = document.getElementById('operatorStatusBadge');
  const op = window.AppState.operator;

  if (op && (op.firstName || op.name) && op.personnelId) {
    if (alertBox) alertBox.classList.add('hidden');
    if (container) container.classList.remove('hidden');
    if (noticeBox) noticeBox.classList.add('hidden');
    if (commitNowBtn) commitNowBtn.classList.add('hidden');
    if (statusBadge) {
      statusBadge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
      statusBadge.textContent = '✓ ثبت‌شده در سیستم';
    }
    renderOperatorFields(op);
    // وقتی مشخصات از قبل ذخیره شده باشد، به صورت پیش‌فرض در حالت کشوئی جمع‌شده قرار می‌گیرد
    toggleOperatorAccordion(false);
  } else {
    if (alertBox) alertBox.classList.remove('hidden');
    if (container) container.classList.add('hidden');
  }
}

async function commitOperatorNow(silentToast = false) {
  if (_operatorAutoSaveTimer) {
    clearInterval(_operatorAutoSaveTimer);
    _operatorAutoSaveTimer = null;
  }

  const profile = _pendingOperatorData || window.AppState.operator;
  if (!profile) return;

  window.AppState.operator = profile;
  persistOperatorPermanently(profile);

  const c = getCloudDB();
  if (c && typeof c.saveUserOperatorProfile === 'function') {
    try {
      await c.saveUserOperatorProfile(profile);
    } catch (err) {
      console.warn('Cloud operator save note:', err);
    }
  }

  const noticeBox = document.getElementById('operatorAutoSaveNotice');
  const commitNowBtn = document.getElementById('commitNowBtn');
  const statusBadge = document.getElementById('operatorStatusBadge');

  if (noticeBox) noticeBox.classList.add('hidden');
  if (commitNowBtn) commitNowBtn.classList.add('hidden');
  if (statusBadge) {
    statusBadge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
    statusBadge.textContent = '✓ ذخیره دائمی در دستگاه';
  }

  renderOperatorFields(profile);
  populateAsettDatalist();

  const currentAsett = document.getElementById('asettInput')?.value.trim();
  if (currentAsett && typeof syncRebuildablesForAsett === 'function') {
    syncRebuildablesForAsett(currentAsett);
  }

  // پس از ذخیره دائمی، جزئیات مشخصات مجری به صورت کشوئی جمع می‌شود
  toggleOperatorAccordion(false);

  if (!silentToast) {
    showToast(
      `✓ مشخصات مجری (${profile.name || profile.firstName}) به‌صورت دائمی در برنامه ذخیره شد و تا زمان تغییر مجری باقی می‌ماند.`,
      'success'
    );
  }
}
window.commitOperatorNow = commitOperatorNow;

function applyMatchedPersonnelToHome(match) {
  _pendingOperatorData = {
    firstName: match.firstName || '',
    lastName: match.lastName || '',
    name: match.name || `${match.firstName || ''} ${match.lastName || ''}`.trim(),
    personnelId: toEnglishDigits(String(match.code || '')).replace(/\D/g, ''),
    nationalId: toEnglishDigits(String(match.nationalId || '')).replace(/\D/g, ''),
    management: match.management || 'مدیریت اتوماسیون و ارتباطات',
    supervision: match.supervision || '',
    unit: match.serviceUnit || '',
    serviceUnit: match.serviceUnit || '',
    role: match.jobTitle || '',
    jobTitle: match.jobTitle || '',
    mobile: match.mobile ? ('0' + String(match.mobile).replace(/^0+/, '')) : ''
  };

  // ذخیره فوری و دائمی در لحظه ورود مشخصات تا با بستن برنامه نیز از بین نرود
  window.AppState.operator = { ..._pendingOperatorData };
  persistOperatorPermanently(_pendingOperatorData);
  const c = getCloudDB();
  if (c && typeof c.saveUserOperatorProfile === 'function') {
    c.saveUserOperatorProfile(_pendingOperatorData).catch(() => {});
  }

  // اسکرول نرم به سمت کارت مجری در صفحه اصلی
  const mainCard = document.getElementById('operatorMainCard');
  if (mainCard) {
    mainCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    mainCard.classList.add('ring-2', 'ring-amber-400');
    setTimeout(() => mainCard.classList.remove('ring-2', 'ring-amber-400'), 2500);
  }

  // نمایش مشخصات در صفحه اصلی و باز کردن کشو جهت مشاهده جزئیات
  renderOperatorFields(_pendingOperatorData);
  toggleOperatorAccordion(true);
  populateAsettDatalist();

  const currentAsett = document.getElementById('asettInput')?.value.trim();
  if (currentAsett && typeof syncRebuildablesForAsett === 'function') {
    syncRebuildablesForAsett(currentAsett);
  }

  const alertBox = document.getElementById('operatorMissingAlert');
  const container = document.getElementById('operatorSummaryContainer');
  if (alertBox) alertBox.classList.add('hidden');
  if (container) container.classList.remove('hidden');

  const noticeBox = document.getElementById('operatorAutoSaveNotice');
  const countdownText = document.getElementById('operatorAutoSaveCountdownText');
  const countdownNumber = document.getElementById('operatorCountdownNumber');
  const commitNowBtn = document.getElementById('commitNowBtn');
  const statusBadge = document.getElementById('operatorStatusBadge');

  if (commitNowBtn) commitNowBtn.classList.add('hidden');
  if (statusBadge) {
    statusBadge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
    statusBadge.textContent = '✓ ذخیره دائمی در دستگاه';
  }

  if (_operatorAutoSaveTimer) {
    clearInterval(_operatorAutoSaveTimer);
    _operatorAutoSaveTimer = null;
  }

  let timeLeft = 7;
  if (noticeBox) noticeBox.classList.remove('hidden');
  if (countdownNumber) countdownNumber.textContent = `${timeLeft}s`;
  if (countdownText) countdownText.textContent = `مشخصات مجری تأیید و ذخیره دائمی شد. بستن خودکار بخش مشخصات تا ${timeLeft} ثانیه دیگر...`;

  _operatorAutoSaveTimer = setInterval(() => {
    timeLeft--;
    if (timeLeft <= 0) {
      clearInterval(_operatorAutoSaveTimer);
      _operatorAutoSaveTimer = null;
      if (noticeBox) noticeBox.classList.add('hidden');
      toggleOperatorAccordion(false);
    } else {
      if (countdownNumber) countdownNumber.textContent = `${timeLeft}s`;
      if (countdownText) countdownText.textContent = `مشخصات مجری تأیید و ذخیره دائمی شد. بستن خودکار بخش مشخصات تا ${timeLeft} ثانیه دیگر...`;
    }
  }, 1000);

  showToast(`✓ مشخصات مجری (${_pendingOperatorData.name}) تأیید و به‌صورت دائمی در برنامه ذخیره شد.`, 'success');
}
window.applyMatchedPersonnelToHome = applyMatchedPersonnelToHome;



// ==========================================
// ۴. منطق فیلدهای شرطی نوار کشویی (Select) و افزودن فعالیت (دکمه ADD)
// ==========================================
window._warehouseTransferActive = false;
window._activeTransferPreset = null;

function getOperatorServiceUnitLabel() {
  const op = window.AppState && window.AppState.operator ? window.AppState.operator : {};
  return String(op.serviceUnit || op.unit || '').trim();
}

function normalizeEntityKey(str) {
  if (!str) return '';
  return String(str)
    .trim()
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/[آأإ]/g, 'ا')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/۰/g, '0').replace(/۱/g, '1').replace(/۲/g, '2').replace(/۳/g, '3').replace(/۴/g, '4')
    .replace(/۵/g, '5').replace(/۶/g, '6').replace(/۷/g, '7').replace(/۸/g, '8').replace(/۹/g, '9')
    .replace(/[\s\-_/\\,،.]+/g, ' ')
    .trim();
}

function compactEntityKey(str) {
  return normalizeEntityKey(str).replace(/\s+/g, '');
}

const UNIT_NAME_ALIASES = {
  'شبکهارتباطات': 'شبکهمخابرات',
  'اتوماسیونکارگاههایانرژی': 'اتوماسیونانرژی',
  'اتوماسیونککوموادشیمیایی': 'اتوماسیونککسازی',
  'تعمیرگاهمخابراتودیسپاچری': 'تعمیرگاهمخابرات',
  'سیستمهایصوتیوتصویری': 'صوتیوتصویری',
  'سیستماسکادا': 'اسکادا',
  'سیستمتوزین': 'توزین',
  'ازمایشگاهابزاردقیق': 'ابزاردقیق',
  'ازمایشگاهالکترونیکوکامپیوتر': 'ازمایشگاهالکترونیکوکامپیوتر',
};

function findUnitObjByName(unitName) {
  const target = String(unitName || '').trim();
  if (!target) return null;
  const units = getStoredUnits();
  const stripUnitPrefix = (s) => compactEntityKey(s).replace(/^واحد/, '');
  const targetCompactRaw = stripUnitPrefix(target);
  const targetCompact = UNIT_NAME_ALIASES[targetCompactRaw] || targetCompactRaw;

  const matchInList = (list) => {
    if (!Array.isArray(list)) return null;
    // ۱. جستجوی دقیق با نام واحد
    let found = list.find((u) => String(u.name || '').trim() === target);
    if (found) return found;
    // ۲. جستجوی نرمال‌سازی‌شده بدون پیشوند «واحد» و با نگاشت نام‌های معادل
    if (targetCompact) {
      found = list.find((u) => {
        const uCompact = stripUnitPrefix(u.name);
        return uCompact === targetCompact || uCompact === targetCompactRaw;
      });
      if (found) return found;
      // ۳. جستجوی زیررشته‌ای ایمن
      found = list.find((u) => {
        const uCompact = stripUnitPrefix(u.name);
        return uCompact.length >= 4 && targetCompact.length >= 4 &&
          (uCompact.includes(targetCompact) || targetCompact.includes(uCompact));
      });
    }
    return found || null;
  };

  return matchInList(units) || matchInList(DEFAULT_UNITS);
}

function getWarehouseAssetIdForUnit(unitName) {
  const found = findUnitObjByName(unitName);
  return found && found.warehouseAssetId ? String(found.warehouseAssetId).trim() : '';
}

function canonicalSupervisionName(rawSup, rawJobTitle) {
  const storedSups = typeof getStoredSupervisions === 'function' ? getStoredSupervisions() : DEFAULT_SUPERVISIONS;
  const stripSup = (s) => compactEntityKey(s).replace(/^سرپرستی/, '');
  const supCompact = stripSup(rawSup);
  const jobCompact = compactEntityKey(rawJobTitle);

  if (supCompact) {
    const direct = storedSups.find((s) => stripSup(s) === supCompact);
    if (direct) return direct;
  }

  const combined = `${supCompact} ${jobCompact}`;
  if (combined.includes('خدماتفنی')) {
    const m = storedSups.find((s) => stripSup(s).includes('خدماتفنی'));
    if (m) return m;
  }
  if (
    (combined.includes('مخابرات') || combined.includes('ارتباطات')) &&
    !supCompact.includes('مدیریتاتوماسیونوارتباطات')
  ) {
    const m = storedSups.find((s) => stripSup(s).includes('مخابرات'));
    if (m) return m;
  }
  if (combined.includes('کارگاه')) {
    const m = storedSups.find((s) => stripSup(s).includes('کارگاه'));
    if (m) return m;
  }
  if (supCompact) {
    const partial = storedSups.find((s) => {
      const sc = stripSup(s);
      return sc.length >= 4 && (sc.includes(supCompact) || supCompact.includes(sc));
    });
    if (partial) return partial;
  }
  return String(rawSup || '').trim();
}

function doSupervisionsMatch(supA, supB) {
  const isGlobalVal = (v) => {
    const k = compactEntityKey(v);
    return !k || k === 'همه' || k === 'همهسرپرستیها' || k === 'کلسرپرستیها';
  };
  if (isGlobalVal(supA) || isGlobalVal(supB)) return false;
  const canonA = canonicalSupervisionName(supA, '');
  const canonB = canonicalSupervisionName(supB, '');
  const keyA = compactEntityKey(canonA).replace(/^سرپرستی/, '');
  const keyB = compactEntityKey(canonB).replace(/^سرپرستی/, '');
  if (!keyA || !keyB) return false;
  return keyA === keyB;
}

function getWarehouseTransferAccessScope() {
  const st = getCloudState();
  let adminUser = null;
  if (st && st.adminSignedIn && st.adminProfile) {
    adminUser = st.adminProfile;
  } else if (window.AppState && window.AppState.currentUser && typeof checkAdminAuthSession === 'function' && checkAdminAuthSession()) {
    adminUser = window.AppState.currentUser;
  }

  const allUnits = getStoredUnits();

  if (adminUser) {
    const isSuper = typeof isMasterAdmin === 'function' && isMasterAdmin(adminUser);
    const adminSup = String(adminUser.supervision || '').trim();
    const adminUnit = String(adminUser.unit || '').trim();
    const supKey = compactEntityKey(adminSup);
    const unitKey = compactEntityKey(adminUnit);
    const isGlobalSup = isSuper || !supKey || supKey === 'همه' || supKey === 'همهسرپرستیها' || supKey === 'کلسرپرستیها';
    const isGlobalUnit = isSuper || !unitKey || unitKey === 'همه' || unitKey === 'همهواحدها' || unitKey === 'کلواحدها' || unitKey === 'همهواحدهایسرپرستی';

    if (isGlobalSup && isGlobalUnit) {
      return {
        mode: 'all',
        roleLabel: 'مدیر اتوماسیون / ادمین نرم‌افزار',
        supervision: '',
        unit: '',
        units: allUnits,
      };
    }

    if (!isGlobalSup && isGlobalUnit) {
      const canonSup = canonicalSupervisionName(adminSup, '');
      const scopedUnits = allUnits.filter((u) => doSupervisionsMatch(u.supervision, canonSup));
      return {
        mode: 'supervision',
        roleLabel: `سرپرست ${canonSup || adminSup}`,
        supervision: canonSup || adminSup,
        unit: '',
        units: scopedUnits,
      };
    }

    if (!isGlobalUnit) {
      const matchedUnit = findUnitObjByName(adminUnit);
      return {
        mode: 'unit',
        roleLabel: 'پرسنل واحد',
        supervision: adminSup,
        unit: matchedUnit ? matchedUnit.name : adminUnit,
        units: matchedUnit ? [matchedUnit] : [],
      };
    }
  }

  const op = window.AppState && window.AppState.operator ? window.AppState.operator : null;
  if (!op || !(op.personnelId || op.code || op.name)) {
    return {
      mode: 'missing_operator',
      roleLabel: '',
      supervision: '',
      unit: '',
      units: [],
    };
  }

  const pidNormalized = toEnglishDigits(String(op.personnelId || op.code || '')).replace(/\D/g, '').replace(/^0+/, '');
  const jobCompact = compactEntityKey(op.jobTitle || op.role || '');
  const opSup = String(op.supervision || '').trim();
  const opUnit = String(op.serviceUnit || op.unit || '').trim();

  // ۱. مدیر اتوماسیون و ادمین نرم‌افزار
  if (
    pidNormalized === '417734' ||
    pidNormalized === '417737' ||
    pidNormalized === '452891' ||
    jobCompact.includes('مدیراتوماسیون') ||
    jobCompact.includes('معاونمدیراتوماسیون') ||
    jobCompact.includes('مدیرنرمافزار') ||
    jobCompact === 'ادمین' ||
    jobCompact.includes('ادمیننرمافزار')
  ) {
    return {
      mode: 'all',
      roleLabel: 'مدیر اتوماسیون / ادمین نرم‌افزار',
      supervision: '',
      unit: '',
      units: allUnits,
    };
  }

  // ۲. سرپرستان هر بخش (فقط دسترسی به انبارک واحدهای زیرمجموعه سرپرستی خود)
  if (jobCompact.includes('سرپرست')) {
    const canonSup = canonicalSupervisionName(opSup, op.jobTitle || op.role || '');
    const scopedUnits = allUnits.filter((u) => doSupervisionsMatch(u.supervision, canonSup));
    return {
      mode: 'supervision',
      roleLabel: `سرپرست ${canonSup || opSup}`,
      supervision: canonSup || opSup,
      unit: opUnit,
      units: scopedUnits,
    };
  }

  // ۳. پرسنل عادی (فقط انبارک واحد خدمتی خود)
  if (!opUnit) {
    return {
      mode: 'missing_unit',
      roleLabel: 'پرسنل عادی',
      supervision: opSup,
      unit: '',
      units: [],
    };
  }

  const matchedUnit = findUnitObjByName(opUnit);
  return {
    mode: 'unit',
    roleLabel: 'پرسنل واحد',
    supervision: opSup,
    unit: matchedUnit ? matchedUnit.name : opUnit,
    units: matchedUnit ? [matchedUnit] : [],
  };
}

function getWarehouseDescriptionForOperator() {
  const unit = getOperatorServiceUnitLabel();
  return unit ? `انبارک ${unit}` : 'انبارک قسمت';
}

const DISASSEMBLY_TRANSFER_PRESETS = {
  warehouse: {
    type: 'warehouse',
    label: 'انتقال به انبارک بخش',
    getDescription: () => getWarehouseDescriptionForOperator(),
  },
};

function updateNewRebuildableOldHint() {
  const hintEl = document.getElementById('newRebuildableOldHint');
  if (!hintEl) return;
  const oldReb = getSelectedRebuildableValue();
  const selEl = document.getElementById('rebuildableSelect');
  const selOpt = selEl && selEl.selectedIndex >= 0 ? selEl.options[selEl.selectedIndex] : null;
  const optAssetShort = selOpt ? (selOpt.getAttribute('data-asset-short') || selOpt.getAttribute('data-asset') || '').trim() : '';
  const asettInpVal = (document.getElementById('asettInput')?.value || '').trim();
  const currentAsset = optAssetShort || asettInpVal;

  if (currentAsset || oldReb) {
    const parts = [];
    if (currentAsset) parts.push(`ASSET فعلی: ${currentAsset}`);
    if (oldReb) parts.push(`قطعه: ${oldReb}`);
    hintEl.textContent = parts.join(' | ');
    hintEl.classList.remove('hidden');
  } else {
    hintEl.textContent = '';
    hintEl.classList.add('hidden');
  }
}

function autoResizeMultilineInput(el) {
  if (!el) return;
  try {
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${el.scrollHeight}px`;
    }
  } catch (e) {}
}

function getWarehousePersianTitle(unitName = '') {
  const cleanUnit = String(unitName || '').trim().replace(/^انبارک\s+/u, '').trim();
  return cleanUnit ? `انبارک ${cleanUnit}` : 'انبارک قسمت';
}

function formatWarehouseInputDisplay(unitName = '', warehouseAssetId = '') {
  const title = getWarehousePersianTitle(unitName);
  const code = String(warehouseAssetId || '').trim();
  return code ? `${title} (${code})` : title;
}

function extractResolvedAssetIdFromDisassemblyInput(rawInput = '') {
  const val = String(rawInput || '').trim();
  if (!val) return '';

  const newRebInput = document.getElementById('newRebuildableInput');
  const active = window._activeTransferPreset;
  if (active) {
    const valUpper = val.toUpperCase();
    const codeUpper = String(active.code || '').trim().toUpperCase();
    const disp = String(active.displayValue || '').trim();
    if ((codeUpper && valUpper === codeUpper) || (disp && val === disp)) {
      return String(active.code || '').trim();
    }
  }

  if (newRebInput && newRebInput.dataset) {
    const dsCode = String(newRebInput.dataset.warehouseCode || '').trim();
    const dsDisp = String(newRebInput.dataset.warehouseDisplay || '').trim();
    if (dsCode && dsDisp && val === dsDisp) {
      return dsCode;
    }
  }

  // استخراج کد انبارک از انتهای عبارت مانند: «انبارک واحد ... (WH-...)»
  const parenWhMatch = val.match(/\((WH-[A-Za-z0-9_-]+)\)\s*$/i);
  if (parenWhMatch && parenWhMatch[1]) {
    return parenWhMatch[1].trim();
  }

  // تطبیق بر اساس عنوان فارسی واحد یا نام انبارک در لیست واحدهای سامانه
  const units = typeof getStoredUnits === 'function' ? getStoredUnits() : [];
  const normVal = normalizeEntityKey(val);
  const matchedUnit = (units || []).find((u) => {
    const wh = String(u?.warehouseAssetId || '').trim();
    if (!wh) return false;
    const whUpper = wh.toUpperCase();
    if (val.toUpperCase() === whUpper) return true;
    const title = getWarehousePersianTitle(u.name || '');
    const fullDisp = formatWarehouseInputDisplay(u.name || '', wh);
    return (
      normalizeEntityKey(fullDisp) === normVal ||
      normalizeEntityKey(title) === normVal ||
      normalizeEntityKey(u.name || '') === normVal
    );
  });
  if (matchedUnit && matchedUnit.warehouseAssetId) {
    return String(matchedUnit.warehouseAssetId).trim();
  }

  return val;
}

function clearWarehouseTransfer(clearInput = true) {
  window._warehouseTransferActive = false;
  window._activeTransferPreset = null;
  const notice = document.getElementById('warehouseTransferNotice');
  if (notice) notice.classList.add('hidden');
  const newRebInput = document.getElementById('newRebuildableInput');
  if (newRebInput) {
    if (newRebInput.dataset) {
      delete newRebInput.dataset.warehouseCode;
      delete newRebInput.dataset.warehouseDisplay;
    }
    if (clearInput) {
      newRebInput.value = '';
    }
    autoResizeMultilineInput(newRebInput);
  }
}

function handleNewRebuildableInput() {
  const newRebInput = document.getElementById('newRebuildableInput');
  autoResizeMultilineInput(newRebInput);
  const val = (newRebInput ? newRebInput.value : '').trim();
  const active = window._activeTransferPreset;
  if (active) {
    const matchesCode = active.code && val.toUpperCase() === String(active.code).trim().toUpperCase();
    const matchesDisplay = active.displayValue && val === String(active.displayValue).trim();
    if (!matchesCode && !matchesDisplay) {
      window._warehouseTransferActive = false;
      window._activeTransferPreset = null;
      if (newRebInput && newRebInput.dataset) {
        delete newRebInput.dataset.warehouseCode;
        delete newRebInput.dataset.warehouseDisplay;
      }
      const notice = document.getElementById('warehouseTransferNotice');
      if (notice) notice.classList.add('hidden');
    }
  }
}

function activateWarehousePresetForUnit(unitObj, fallbackUnitName = '') {
  const preset = DISASSEMBLY_TRANSFER_PRESETS.warehouse;
  const resolvedUnitName = (unitObj && unitObj.name) ? String(unitObj.name).trim() : String(fallbackUnitName || '').trim();
  let warehouseAssetId = (unitObj && unitObj.warehouseAssetId)
    ? String(unitObj.warehouseAssetId).trim()
    : getWarehouseAssetIdForUnit(resolvedUnitName);

  if (!warehouseAssetId) {
    if (typeof showToast === 'function') {
      showToast(`⚠️ برای واحد «${resolvedUnitName || 'نامشخص'}» هنوز Asset ID انبارک در پنل مدیران ثبت نشده است.`, 'warning');
    }
    return false;
  }

  const description = getWarehousePersianTitle(resolvedUnitName);
  const code = warehouseAssetId;
  const displayValue = formatWarehouseInputDisplay(resolvedUnitName, code);

  const newRebInput = document.getElementById('newRebuildableInput');
  if (newRebInput) {
    newRebInput.value = displayValue;
    if (newRebInput.dataset) {
      newRebInput.dataset.warehouseCode = code;
      newRebInput.dataset.warehouseDisplay = displayValue;
    }
    autoResizeMultilineInput(newRebInput);
  }
  window._warehouseTransferActive = true;
  window._activeTransferPreset = {
    type: preset.type,
    code,
    displayValue,
    label: preset.label,
    description,
    warehouseAssetId: code,
    warehouseUnit: resolvedUnitName,
    warehouseSupervision: unitObj && unitObj.supervision ? String(unitObj.supervision).trim() : '',
  };

  const notice = document.getElementById('warehouseTransferNotice');
  const noticeText = document.getElementById('warehouseTransferNoticeText');
  if (noticeText) {
    noticeText.innerHTML = `
      <div class="space-y-1">
        <div class="font-extrabold break-words whitespace-normal">${escapeHtml(preset.label)} فعال شد: ${escapeHtml(description)}</div>
        <div class="text-[11px] font-mono break-all whitespace-normal" dir="auto">کد انبارک: ${escapeHtml(code)} | وضعیت محل پس از ثبت: <span class="font-bold">AU-0000 (خالی)</span></div>
      </div>
    `;
  }
  if (notice) notice.classList.remove('hidden');
  if (typeof showToast === 'function') {
    showToast(`${preset.label}: ${description} (${code}) تنظیم شد.`, 'info');
  }
  return true;
}

window._warehousePickerScope = null;

function renderWarehousePickerList(searchTerm = '') {
  const container = document.getElementById('warehousePickerListContainer');
  if (!container) return;
  const scope = window._warehousePickerScope;
  const scopedUnits = scope && Array.isArray(scope.units) ? scope.units : [];
  const q = normalizeEntityKey(searchTerm);

  const filtered = scopedUnits.filter((u) => {
    if (!q) return true;
    const hay = normalizeEntityKey(`${u.name || ''} ${u.supervision || ''} ${u.warehouseAssetId || ''}`);
    return hay.includes(q);
  });

  if (scopedUnits.length === 0) {
    container.innerHTML = `
      <div class="p-4 rounded-xl bg-slate-950/70 border border-dashed border-slate-700 text-center space-y-1.5">
        <p class="text-xs font-bold text-amber-300">هیچ انبارکی در حوزه دسترسی شما تعریف نشده است</p>
        <p class="text-[11px] text-slate-400 leading-relaxed">
          ${scope && scope.mode === 'supervision'
            ? `برای سرپرستی «${escapeHtml(scope.supervision)}» هیچ واحد و Asset ID انبارکی در سامانه ثبت نشده است.`
            : 'لطفاً در پنل مدیران (تعریف سرپرستی‌ها و واحدها) برای واحدها Asset ID انبارک ثبت نمایید.'}
        </p>
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="p-4 rounded-xl bg-slate-950/70 border border-slate-800 text-center text-xs text-slate-400">
        انبارکی مطابق با جستجوی «${escapeHtml(searchTerm)}» در محدوده مجاز شما یافت نشد.
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map((u) => {
    const unitName = String(u.name || '').trim();
    const warehouseTitle = getWarehousePersianTitle(unitName);
    const supName = String(u.supervision || '').trim() || 'سایر';
    const whId = String(u.warehouseAssetId || '').trim();
    const activeCode = window._activeTransferPreset ? String(window._activeTransferPreset.code || '').trim() : '';
    const isSelected = whId && activeCode && whId.toUpperCase() === activeCode.toUpperCase();

    return `
      <button type="button" onclick="selectWarehouseFromPicker(decodeURIComponent('${encodeURIComponent(unitName)}'))" class="warehouse-picker-item w-full text-right p-3 rounded-xl border ${isSelected ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50' : 'border-slate-700/80 bg-slate-950/75 hover:border-amber-500/60 hover:bg-slate-800/70'} transition flex flex-col items-stretch gap-2 cursor-pointer">
        <div class="flex items-start justify-between gap-2 flex-wrap w-full">
          <div class="text-xs sm:text-sm font-extrabold text-slate-100 whitespace-normal break-words leading-relaxed flex-1 min-w-0">${escapeHtml(warehouseTitle)}</div>
          ${isSelected ? '<span class="text-[10px] font-bold text-emerald-300 whitespace-normal shrink-0">✓ انتخاب‌شده</span>' : ''}
        </div>
        <div class="flex items-center justify-between gap-1.5 flex-wrap w-full">
          ${whId
            ? `<span class="warehouse-picker-code-badge font-mono text-xs font-black px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/40 whitespace-normal break-all max-w-full" dir="ltr">${escapeHtml(whId)}</span>`
            : `<span class="text-[10px] font-bold px-2 py-1 rounded-lg bg-rose-500/10 text-rose-300 border border-rose-500/30 whitespace-normal">تعیین نشده</span>`}
          <span class="warehouse-picker-sup-badge text-[10px] px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700 font-medium whitespace-normal break-words max-w-full">${escapeHtml(supName)}</span>
        </div>
      </button>
    `;
  }).join('');
}

function filterWarehousePickerList() {
  const inp = document.getElementById('warehousePickerSearchInput');
  renderWarehousePickerList(inp ? inp.value : '');
}

function openWarehousePickerModal(scope) {
  window._warehousePickerScope = scope;
  const subtitleEl = document.getElementById('warehousePickerScopeSubtitle');
  if (subtitleEl) {
    if (scope.mode === 'all') {
      subtitleEl.textContent = `${scope.roleLabel}: دسترسی کامل به لیست انبارک‌های تمامی واحدها (${scope.units.length} واحد)`;
    } else if (scope.mode === 'supervision') {
      subtitleEl.textContent = `${scope.roleLabel}: فقط انبارک‌های زیرمجموعه «${scope.supervision}» (${scope.units.length} واحد)`;
    }
  }
  const searchInp = document.getElementById('warehousePickerSearchInput');
  if (searchInp) searchInp.value = '';
  renderWarehousePickerList('');
  if (typeof openModal === 'function') {
    openModal('warehousePickerModal');
  }
  setTimeout(() => {
    if (searchInp) searchInp.focus();
  }, 80);
}

function selectWarehouseFromPicker(unitName) {
  const scope = getWarehouseTransferAccessScope();
  if (scope.mode !== 'all' && scope.mode !== 'supervision') {
    if (typeof showToast === 'function') {
      showToast('دسترسی انتخاب انبارک برای شما فعال نیست.', 'error');
    }
    closeModal('warehousePickerModal');
    return;
  }

  // کنترل قطعی دسترسی: سرپرست فقط می‌تواند از بین واحدهای زیرمجموعه خود انتخاب کند
  const targetNorm = compactEntityKey(unitName);
  const allowedUnit = scope.units.find((u) => compactEntityKey(u.name) === targetNorm);
  if (!allowedUnit) {
    if (typeof showToast === 'function') {
      showToast('⛔ دسترسی غیرمجاز: شما مجاز به انتخاب انبارک سایر سرپرستی‌ها نیستید.', 'error');
    }
    return;
  }

  const ok = activateWarehousePresetForUnit(allowedUnit, allowedUnit.name);
  if (ok && typeof closeModal === 'function') {
    closeModal('warehousePickerModal');
  }
}

// ============================================================
// ماژول انتخاب قطعه از انبارک بخش برای فعالیت «مونتاژ تجهیزات»
// ============================================================
window._activeAssemblySelection = null;
window._assemblyPickerScope = null;
window._assemblyPickerSelectedWh = '';
window._assemblyPickerStock = [];

function isEmptyRebuildableSlotValue(val) {
  const up = String(val || '').trim().toUpperCase();
  return up === '' || up === 'AU-0000' || up === 'AU-00000';
}

function clearAssemblySelection() {
  window._activeAssemblySelection = null;
  const inp = document.getElementById('assemblyRebuildableInput');
  if (inp) {
    inp.value = '';
    autoResizeMultilineInput(inp);
  }
  const badge = document.getElementById('assemblyWarehouseBadge');
  if (badge) {
    badge.className = 'text-[10px] font-mono font-bold text-slate-300 bg-slate-900/80 px-2 py-0.5 rounded-lg border border-slate-700 max-w-full whitespace-normal break-words text-right leading-relaxed';
    badge.textContent = 'انبارک انتخاب نشده';
  }
}

function renderAssemblyWarehouseStockList() {
  const container = document.getElementById('assemblyWarehouseListContainer');
  if (!container) return;

  const allStock = Array.isArray(window._assemblyPickerStock) ? window._assemblyPickerStock : [];
  const selectedWh = String(window._assemblyPickerSelectedWh || '').trim().toUpperCase();
  const searchInp = document.getElementById('assemblyWarehouseSearchInput');
  const q = normalizeEntityKey(searchInp ? searchInp.value : '');

  const filtered = allStock.filter((item) => {
    if (selectedWh && String(item.warehouseAssetId || '').trim().toUpperCase() !== selectedWh) {
      return false;
    }
    if (!q) return true;
    const hay = normalizeEntityKey(
      `${item.rebuildable || ''} ${item.description || ''} ${item.warehouseAssetId || ''} ${item.warehouseUnit || ''} ${item.warehouseSupervision || ''}`
    );
    return hay.includes(q);
  });

  if (allStock.length === 0) {
    const scope = window._assemblyPickerScope;
    const hasAnyWh = scope && Array.isArray(scope.units) && scope.units.some((u) => String(u.warehouseAssetId || '').trim());
    container.innerHTML = `
      <div class="p-5 rounded-xl bg-slate-950/75 border border-dashed border-slate-700 text-center space-y-1.5">
        <p class="text-xs font-extrabold text-amber-300">هیچ قطعه‌ای در موجودی انبارک‌های مجاز یافت نشد</p>
        <p class="text-[11px] text-slate-400 leading-relaxed">
          ${hasAnyWh
            ? 'در حال حاضر هیچ Rebuildable ID فعالی در انبارک‌های تحت دسترسی شما موجود نیست.'
            : 'برای واحدهای تحت دسترسی شما هنوز Asset ID انبارک در پنل مدیران تعریف نشده است.'}
        </p>
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="p-4 rounded-xl bg-slate-950/75 border border-slate-800 text-center text-xs text-slate-400">
        قطعه‌ای مطابق با فیلتر انبارک یا عبارت جستجو یافت نشد.
      </div>
    `;
    return;
  }

  const activeSel = window._activeAssemblySelection;
  container.innerHTML = filtered.map((item, idx) => {
    const isSelected = Boolean(
      activeSel &&
      String(activeSel.warehouseAssetId || '').trim().toUpperCase() === String(item.warehouseAssetId || '').trim().toUpperCase() &&
      String(activeSel.rebuildable || '').trim().toUpperCase() === String(item.rebuildable || '').trim().toUpperCase()
    );
    return `
      <button type="button"
        data-asm-idx="${idx}"
        data-wh="${escapeHtml(item.warehouseAssetId)}"
        data-reb="${escapeHtml(item.rebuildable)}"
        data-desc="${escapeHtml(item.description || '')}"
        data-unit="${escapeHtml(item.warehouseUnit || '')}"
        data-sup="${escapeHtml(item.warehouseSupervision || '')}"
        data-rec="${escapeHtml(item.recordId || '')}"
        class="assembly-wh-item w-full text-right p-3 rounded-xl border ${isSelected ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50' : 'border-slate-700/80 bg-slate-950/80 hover:border-cyan-400/70 hover:bg-slate-800/75'} transition flex flex-col items-stretch gap-2 cursor-pointer">
        <div class="flex items-center justify-between gap-2 flex-wrap w-full">
          <div class="flex items-center gap-2 flex-wrap min-w-0">
            <span class="font-mono text-xs sm:text-sm font-black text-cyan-300 break-all" dir="ltr">${escapeHtml(item.rebuildable)}</span>
            ${isSelected ? '<span class="text-[10px] font-bold text-emerald-300 whitespace-normal">✓ انتخاب‌شده</span>' : ''}
          </div>
          <span class="text-[10px] text-emerald-300 font-bold shrink-0">موجود</span>
        </div>
        <div class="text-[11px] sm:text-xs text-slate-300 leading-relaxed break-words whitespace-normal w-full">${item.description ? escapeHtml(item.description) : '<span class="opacity-60">بدون توضیحات</span>'}</div>
        <div class="flex items-center gap-1.5 flex-wrap pt-0.5 w-full">
          <span class="font-mono text-[11px] font-black px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/40 whitespace-normal break-all max-w-full" dir="ltr">${escapeHtml(item.warehouseAssetId)}</span>
          ${item.warehouseUnit ? `<span class="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 text-slate-200 border border-slate-700 font-bold whitespace-normal break-words max-w-full">واحد: ${escapeHtml(item.warehouseUnit)}</span>` : ''}
          ${item.warehouseSupervision ? `<span class="text-[10px] px-2 py-0.5 rounded-md bg-slate-900 text-slate-400 border border-slate-700 whitespace-normal break-words max-w-full">${escapeHtml(item.warehouseSupervision)}</span>` : ''}
        </div>
      </button>
    `;
  }).join('');

  if (!container.dataset.boundClick) {
    container.addEventListener('click', (e) => {
      const btn = e.target.closest('.assembly-wh-item');
      if (!btn) return;
      selectAssemblyWarehouseItem(
        btn.getAttribute('data-wh') || '',
        btn.getAttribute('data-reb') || '',
        btn.getAttribute('data-desc') || '',
        btn.getAttribute('data-unit') || '',
        btn.getAttribute('data-sup') || '',
        btn.getAttribute('data-rec') || ''
      );
    });
    container.dataset.boundClick = '1';
  }
}

function onAssemblyWarehouseFilterChange() {
  const sel = document.getElementById('assemblyWarehouseFilterSelect');
  window._assemblyPickerSelectedWh = sel ? String(sel.value || '').trim() : '';
  renderAssemblyWarehouseStockList();
}

function filterAssemblyWarehouseList() {
  renderAssemblyWarehouseStockList();
}

function selectAssemblyWarehouseItem(whAssetId, rebCode, desc = '', unitName = '', supName = '', recId = '') {
  const scope = getWarehouseTransferAccessScope();
  if (scope.mode === 'missing_operator' || scope.mode === 'missing_unit') {
    showToast('⚠️ لطفاً ابتدا مشخصات و واحد خدمتی مجری را ثبت فرمایید.', 'warning');
    return;
  }

  const whNorm = String(whAssetId || '').trim().toUpperCase();
  const allowedUnits = (scope.units || []).filter((u) => String(u.warehouseAssetId || '').trim());
  const matchedUnit = allowedUnits.find((u) => String(u.warehouseAssetId || '').trim().toUpperCase() === whNorm);

  if (!matchedUnit) {
    showToast('⛔ دسترسی غیرمجاز: شما مجاز به انتخاب قطعه از انبارک سایر بخش‌ها نیستید.', 'error');
    return;
  }

  const finalWhId = String(matchedUnit.warehouseAssetId || whAssetId).trim();
  const finalUnit = String(matchedUnit.name || unitName || '').trim();
  const finalSup = String(matchedUnit.supervision || supName || '').trim();
  const cleanReb = String(rebCode || '').trim();
  const cleanDesc = String(desc || '').trim();

  if (!cleanReb || isEmptyRebuildableSlotValue(cleanReb)) {
    showToast('⚠️ کد Rebuildable انتخاب‌شده نامعتبر یا خالی است.', 'warning');
    return;
  }

  window._activeAssemblySelection = {
    warehouseAssetId: finalWhId,
    rebuildable: cleanReb,
    description: cleanDesc,
    warehouseUnit: finalUnit,
    warehouseSupervision: finalSup,
    warehouseRecordId: String(recId || '').trim(),
  };

  const inp = document.getElementById('assemblyRebuildableInput');
  if (inp) {
    inp.value = cleanDesc ? `${cleanReb} - ${cleanDesc}` : cleanReb;
    autoResizeMultilineInput(inp);
  }

  const badge = document.getElementById('assemblyWarehouseBadge');
  if (badge) {
    badge.className = 'text-[10px] font-mono font-bold text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-lg border border-amber-500/40 max-w-full whitespace-normal break-words text-right leading-relaxed';
    badge.textContent = finalUnit ? `انبارک ${finalUnit} (${finalWhId})` : `انبارک: ${finalWhId}`;
  }

  if (typeof closeModal === 'function') {
    closeModal('assemblyWarehousePickerModal');
  }
  showToast(`قطعه «${cleanReb}» از انبارک «${finalWhId}» جهت مونتاژ انتخاب شد.`, 'success');
}

async function openAssemblyWarehousePicker() {
  const actVal = document.getElementById('activityTypeSelect')?.value || '';
  if (actVal !== 'مونتاژ تجهیزات') return;

  const scope = getWarehouseTransferAccessScope();
  if (scope.mode === 'missing_operator' || scope.mode === 'missing_unit') {
    showToast('⚠️ لطفاً ابتدا در بخش پرسنل، مشخصات و واحد خدمتی مجری را ثبت فرمایید.', 'warning');
    if (typeof openModal === 'function') openModal('personnelModal');
    return;
  }

  const allowedUnits = (scope.units || []).filter((u) => String(u.warehouseAssetId || '').trim());
  if (scope.mode === 'unit' && allowedUnits.length === 0) {
    showToast(`⚠️ برای واحد «${scope.unit || 'نامشخص'}» هنوز Asset ID انبارک در پنل مدیران ثبت نشده است.`, 'warning');
    return;
  }

  window._assemblyPickerScope = { ...scope, units: allowedUnits };
  window._assemblyPickerSelectedWh = scope.mode === 'unit' && allowedUnits[0] ? String(allowedUnits[0].warehouseAssetId).trim() : '';

  const subtitleEl = document.getElementById('assemblyWarehousePickerSubtitle');
  if (subtitleEl) {
    if (scope.mode === 'all') {
      subtitleEl.textContent = `${scope.roleLabel}: دسترسی به موجودی تمامی انبارک‌های بخش (${allowedUnits.length} انبارک)`;
    } else if (scope.mode === 'supervision') {
      subtitleEl.textContent = `${scope.roleLabel}: فقط موجودی انبارک‌های زیرمجموعه «${scope.supervision}» (${allowedUnits.length} انبارک)`;
    } else {
      const u = allowedUnits[0];
      subtitleEl.textContent = `انبارک واحد «${u.name}» (${u.warehouseAssetId})`;
    }
  }

  const filterWrap = document.getElementById('assemblyWarehouseFilterWrap');
  const filterSel = document.getElementById('assemblyWarehouseFilterSelect');
  if (filterWrap && filterSel) {
    if (scope.mode === 'all' || scope.mode === 'supervision') {
      filterSel.innerHTML =
        `<option value="">همه انبارک‌های مجاز (${allowedUnits.length} انبارک)</option>` +
        allowedUnits
          .map((u) => {
            const wh = String(u.warehouseAssetId).trim();
            const label = `${wh} - ${u.name}${u.supervision ? ` (${u.supervision})` : ''}`;
            return `<option value="${escapeHtml(wh)}">${escapeHtml(label)}</option>`;
          })
          .join('');
      filterSel.value = '';
      filterWrap.classList.remove('hidden');
    } else {
      filterWrap.classList.add('hidden');
    }
  }

  const searchInp = document.getElementById('assemblyWarehouseSearchInput');
  if (searchInp) searchInp.value = '';

  const container = document.getElementById('assemblyWarehouseListContainer');
  if (container) {
    container.innerHTML = '<div class="p-4 text-center text-xs text-slate-400">در حال بارگذاری موجودی انبارک‌ها...</div>';
  }

  if (typeof openModal === 'function') {
    openModal('assemblyWarehousePickerModal');
  }

  const allowedByWh = new Map();
  allowedUnits.forEach((u) => {
    const wh = String(u.warehouseAssetId || '').trim();
    if (wh) allowedByWh.set(wh.toUpperCase(), u);
  });

  try {
    const allRecords = typeof getOrFetchAllAssetRebuildables === 'function'
      ? await getOrFetchAllAssetRebuildables(false)
      : (Array.isArray(window.AppState?.assetRecords) ? window.AppState.assetRecords : []);

    const stock = [];
    const seen = new Set();
    (allRecords || []).forEach((r) => {
      const reb = String(r?.rebuildable || '').trim();
      if (!reb || isEmptyRebuildableSlotValue(reb)) return;

      const aFullUp = String(r?.asset || '').trim().toUpperCase();
      const aShortUp = String(r?.assetShort || '').trim().toUpperCase();
      const matchedUnit = allowedByWh.get(aFullUp) || allowedByWh.get(aShortUp);
      if (!matchedUnit) return;

      const whId = String(matchedUnit.warehouseAssetId).trim();
      const dedupKey = `${whId.toUpperCase()}||${reb.toUpperCase()}`;
      if (seen.has(dedupKey)) return;
      seen.add(dedupKey);

      stock.push({
        warehouseAssetId: whId,
        warehouseUnit: String(matchedUnit.name || r.unit || '').trim(),
        warehouseSupervision: String(matchedUnit.supervision || r.supervision || '').trim(),
        rebuildable: reb,
        description: String(r?.description || '').trim(),
        recordId: String(r?.id || '').trim(),
      });
    });

    stock.sort((a, b) => {
      const whCmp = a.warehouseAssetId.localeCompare(b.warehouseAssetId, 'en');
      if (whCmp !== 0) return whCmp;
      return a.rebuildable.localeCompare(b.rebuildable, 'en');
    });

    window._assemblyPickerStock = stock;
    renderAssemblyWarehouseStockList();
  } catch (err) {
    console.warn('openAssemblyWarehousePicker error:', err);
    window._assemblyPickerStock = [];
    renderAssemblyWarehouseStockList();
  }

  setTimeout(() => {
    if (searchInp) searchInp.focus();
  }, 80);
}

function applyTransferPreset(presetKey) {
  const select = document.getElementById('activityTypeSelect');
  const actVal = select ? select.value : '';
  if (actVal !== 'دمونتاژ تجهیزات') {
    return;
  }
  const preset = DISASSEMBLY_TRANSFER_PRESETS[presetKey];
  if (!preset) return;

  const scope = getWarehouseTransferAccessScope();

  if (scope.mode === 'missing_operator' || scope.mode === 'missing_unit') {
    if (typeof showToast === 'function') {
      showToast('⚠️ لطفاً ابتدا در بخش پرسنل، مشخصات و واحد خدمتی مجری را ثبت فرمایید تا انبارک مربوطه تعیین گردد.', 'warning');
    }
    if (typeof openModal === 'function') {
      openModal('personnelModal');
    }
    return;
  }

  // مدیر اتوماسیون، ادمین نرم‌افزار و سرپرستان: باز شدن لیست انبارک‌های مجاز
  if (scope.mode === 'all' || scope.mode === 'supervision') {
    openWarehousePickerModal(scope);
    return;
  }

  // پرسنل عادی: ثبت خودکار انبارک واحد خدمتی خودشان
  const unitObj = scope.units && scope.units.length > 0 ? scope.units[0] : findUnitObjByName(scope.unit);
  activateWarehousePresetForUnit(unitObj, scope.unit || getOperatorServiceUnitLabel());
}

function applyTransferToWarehouse() {
  return applyTransferPreset('warehouse');
}

function applyTransferToElectronicsLab() {
  return applyTransferPreset('electronics_lab');
}

function applyTransferToRepairShop() {
  return applyTransferPreset('repair_shop');
}

function isWarehouseAssetCodeClient(assetCode) {
  const up = String(assetCode || '').trim().toUpperCase();
  if (!up) return false;
  if (up.startsWith('WH-')) return true;
  const units = typeof getStoredUnits === 'function' ? getStoredUnits() : [];
  return units.some((u) => String(u.warehouseAssetId || '').trim().toUpperCase() === up);
}

function isNonEquipmentRebuildablePlaceholder(val) {
  const raw = String(val || '').trim();
  const up = raw.toUpperCase();
  if (!raw || raw === '---' || raw === 'نامشخص' || raw === 'کسر از انبارک') return true;
  if (up === 'AU-0000' || up === 'AU-00000' || up === 'AU-0000100' || up === 'AU-0000200') return true;
  if (up.startsWith('WH-') || isWarehouseAssetCodeClient(raw)) return true;
  return false;
}

function pickRealRebuildableCode(candidates) {
  const list = Array.isArray(candidates) ? candidates : [candidates];
  for (const cand of list) {
    const clean = String(cand || '').trim();
    if (!isNonEquipmentRebuildablePlaceholder(clean)) {
      return clean;
    }
  }
  return '';
}

function recoverEquipmentMainRebuildable(fieldAsettRaw, hintDesc = '') {
  const cleanAsett = String(fieldAsettRaw || '').trim();
  if (!cleanAsett || cleanAsett === '---') return '';
  const norm = (v) => String(v || '').trim().toLowerCase();
  const targetNorm = norm(cleanAsett);
  const hintNorm = norm(hintDesc);

  const cloudSt = typeof getCloudState === 'function' ? getCloudState() : null;
  const liveAssets = (Array.isArray(window.AppState?.assetRecords) && window.AppState.assetRecords.length > 0)
    ? window.AppState.assetRecords
    : (Array.isArray(cloudSt?.assets) ? cloudSt.assets : []);
  const defAssets = Array.isArray(typeof DEFAULT_ASSET_REBUILDABLES !== 'undefined' ? DEFAULT_ASSET_REBUILDABLES : null)
    ? DEFAULT_ASSET_REBUILDABLES
    : [];

  const searchPool = (pool) => {
    const matches = (pool || []).filter((a) => {
      if (!a) return false;
      const aFull = norm(a.asset);
      const aShort = norm(a.assetShort);
      const reb = String(a.rebuildable || '').trim();
      if (isNonEquipmentRebuildablePlaceholder(reb)) return false;
      return aFull === targetNorm || (aShort && aShort === targetNorm);
    });
    if (matches.length === 0) return '';
    if (matches.length === 1) return String(matches[0].rebuildable).trim();
    if (hintNorm) {
      const byDesc = matches.find((a) => norm(a.description) === hintNorm);
      if (byDesc) return String(byDesc.rebuildable).trim();
    }
    const exactFull = matches.find((a) => norm(a.asset) === targetNorm);
    if (exactFull) return String(exactFull.rebuildable).trim();
    return '';
  };

  return searchPool(liveAssets) || searchPool(defAssets) || '';
}

function collectRebuildableReplacements(activities, defaultAsett, defaultRebuildable) {
  const defaultWarehouseDesc = getWarehouseDescriptionForOperator();
  const units = typeof getStoredUnits === 'function' ? getStoredUnits() : [];
  const replacements = [];
  const seen = new Set();

  (activities || []).forEach((act) => {
    const actType = String((act && act.type) || '').trim();
    const isDisassembly = actType.includes('دمونتاژ');
    const isAssembly = actType.includes('مونتاژ') && !isDisassembly;
    const c = (act && act.conditionalFields) || {};
    const rawNewAsset = String(c.newAssetId || '').trim();
    const rawNewReb = String(c.newRebuildable || '').trim();
    let transferredToWarehouse = !isAssembly && Boolean(c.transferredToWarehouse);
    let warehouseAssetId = String(c.warehouseAssetId || '').trim();

    if (isAssembly && warehouseAssetId) {
      const rebCode = String(c.rebuildable || c.oldRebuildable || act.rebuildable || '').trim();
      const assetName = String(c.asset || act.asett || defaultAsett || '').trim();
      const assetRecordId = String(c.assetRecordId || '').trim();
      if (!rebCode || !assetName) return;

      const matchedWhUnit = units.find((u) => String(u.warehouseAssetId || '').trim().toUpperCase() === warehouseAssetId.toUpperCase());
      const warehouseUnit = String(c.warehouseUnit || matchedWhUnit?.name || '').trim();
      const warehouseSupervision = String(c.warehouseSupervision || matchedWhUnit?.supervision || '').trim();
      const oldDescription = String(c.oldRebuildableDesc || act.rebuildableDesc || '').trim();
      const key = `asm|${assetRecordId}|${assetName.toLowerCase()}|${rebCode.toLowerCase()}|${warehouseAssetId.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);

      replacements.push({
        actionType: actType,
        assetRecordId,
        asset: assetName,
        rebuildable: rebCode,
        oldRebuildable: rebCode,
        oldDescription,
        slotRebuildable: String(c.slotRebuildable || '').trim(),
        previousRebuildable: String(c.previousRebuildable || '').trim(),
        previousRebuildableDesc: String(c.previousRebuildableDesc || '').trim(),
        occupiedSlotConflict: Boolean(c.occupiedSlotConflict),
        newAssetId: assetName,
        newRebuildable: '',
        transferredToWarehouse: false,
        warehouseAssetId,
        warehouseUnit,
        warehouseSupervision,
        warehouseRecordId: String(c.warehouseRecordId || '').trim(),
        newDescription: String(c.warehouseDescription || (warehouseUnit ? `انبارک ${warehouseUnit}` : 'انبارک بخش')).trim(),
      });
      return;
    }

    if (!transferredToWarehouse && isDisassembly && ((rawNewAsset && isWarehouseAssetCodeClient(rawNewAsset)) || (rawNewReb && isWarehouseAssetCodeClient(rawNewReb)))) {
      transferredToWarehouse = true;
      warehouseAssetId = rawNewAsset || rawNewReb;
    }
    if (transferredToWarehouse && !warehouseAssetId) {
      const candidate = rawNewAsset || rawNewReb;
      if (candidate && !['AU-0000', 'AU-00000'].includes(candidate.toUpperCase())) {
        warehouseAssetId = candidate;
      }
    }

    const targetAssetId = warehouseAssetId || rawNewAsset || (!['AU-0000', 'AU-00000', ''].includes(rawNewReb.toUpperCase()) ? rawNewReb : '');
    const fieldNewReb = (isDisassembly || transferredToWarehouse) ? 'AU-0000' : '';

    if (!isDisassembly && !targetAssetId && !warehouseAssetId) return;

    const rebCode = String(c.rebuildable || c.oldRebuildable || act.rebuildable || defaultRebuildable || '').trim();
    const oldDescription = String(c.oldRebuildableDesc || act.rebuildableDesc || '').trim();
    const assetName = String(c.asset || act.asett || defaultAsett || '').trim();
    const assetRecordId = String(c.assetRecordId || '').trim();
    if (isDisassembly && !rebCode && !assetName && !assetRecordId) return;

    const matchedWhUnit = warehouseAssetId
      ? units.find((u) => String(u.warehouseAssetId || '').trim().toUpperCase() === warehouseAssetId.toUpperCase())
      : null;
    const warehouseUnit = String(c.warehouseUnit || matchedWhUnit?.name || '').trim();
    const warehouseSupervision = String(c.warehouseSupervision || matchedWhUnit?.supervision || '').trim();
    const newDescription = transferredToWarehouse
      ? String(c.warehouseDescription || (warehouseUnit ? `انبارک ${warehouseUnit}` : defaultWarehouseDesc)).trim()
      : String(c.newAssetDesc || c.newRebuildableDesc || '').trim() || undefined;

    const key = `${actType}|${assetRecordId}|${assetName.toLowerCase()}|${rebCode.toLowerCase()}|${targetAssetId.toLowerCase()}|${transferredToWarehouse ? '1' : '0'}`;
    if (seen.has(key)) return;
    seen.add(key);
    replacements.push({
      actionType: actType,
      assetRecordId,
      asset: assetName,
      rebuildable: rebCode,
      oldRebuildable: rebCode,
      oldDescription,
      newAssetId: targetAssetId,
      newRebuildable: fieldNewReb,
      transferredToWarehouse,
      warehouseAssetId,
      warehouseUnit,
      warehouseSupervision,
      newDescription
    });
  });

  return replacements;
}

function applyLocalAssetReplacements(replacements) {
  if (!Array.isArray(replacements) || replacements.length === 0) return 0;
  let changed = 0;
  const norm = (v) => String(v || '').trim().toLowerCase();
  const units = typeof getStoredUnits === 'function' ? getStoredUnits() : [];

  if (Array.isArray(window.AppState.assetRecords)) {
    replacements.forEach((rep) => {
      const actionType = String(rep.actionType || '').trim();
      const partCode = String(rep.rebuildable || rep.oldRebuildable || '').trim();
      const partNorm = norm(partCode);
      const recId = String(rep.assetRecordId || '').trim();
      let srcDesc = String(rep.oldDescription || '').trim();
      const isDisassembly = actionType.includes('دمونتاژ') || !!rep.transferredToWarehouse;
      const isAssembly = actionType.includes('مونتاژ') && !isDisassembly;
      const warehouseSrcId = String(rep.warehouseAssetId || '').trim();

      if (isAssembly && warehouseSrcId && partCode) {
        const whNorm = norm(warehouseSrcId);
        const beforeLen = window.AppState.assetRecords.length;
        window.AppState.assetRecords = window.AppState.assetRecords.filter((item) => {
          const isChosenWh = norm(item.asset) === whNorm || (item.assetShort && norm(item.assetShort) === whNorm);
          const isTargetSlotId = recId && String(item.id) === recId;
          if (!isTargetSlotId && isChosenWh && norm(item.rebuildable) === partNorm) {
            return false;
          }
          return true;
        });
        if (window.AppState.assetRecords.length !== beforeLen) {
          changed += beforeLen - window.AppState.assetRecords.length;
        }

        const targetEqAsset = String(rep.asset || '').trim();
        if (targetEqAsset) {
          const targetNormEq = norm(targetEqAsset);
          const targetRows = window.AppState.assetRecords.filter(
            (a) => norm(a.asset) === targetNormEq || (a.assetShort && norm(a.assetShort) === targetNormEq)
          );
          const exactSlot = recId
            ? targetRows.find((a) => String(a.id) === recId)
            : null;
          const emptySlot = targetRows.find((a) => ['', 'au-0000', 'au-00000'].includes(norm(a.rebuildable)));
          const targetSlot = exactSlot || emptySlot;
          if (targetSlot) {
            targetSlot.rebuildable = partCode;
            if (!targetSlot.description && srcDesc) targetSlot.description = srcDesc;
            changed += 1;
          } else {
            const tpl = targetRows[0];
            window.AppState.assetRecords.unshift({
              id: `asm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              asset: tpl?.asset || targetEqAsset,
              assetShort: tpl?.assetShort || targetEqAsset,
              rebuildable: partCode,
              description: tpl?.description || srcDesc || 'قطعه مونتاژشده',
              supervision: tpl?.supervision || '',
              unit: tpl?.unit || '',
              importedFromExcel: false,
              createdAt: new Date().toISOString()
            });
            changed += 1;
          }
        }
        return;
      }

      const rawNewAsset = String(rep.newAssetId || '').trim();
      const rawNewReb = String(rep.newRebuildable || '').trim();
      let transferred = !!rep.transferredToWarehouse;
      let warehouseAssetId = String(rep.warehouseAssetId || '').trim();

      if (!transferred && isDisassembly && ((rawNewAsset && isWarehouseAssetCodeClient(rawNewAsset)) || (rawNewReb && isWarehouseAssetCodeClient(rawNewReb)))) {
        transferred = true;
        warehouseAssetId = rawNewAsset || rawNewReb;
      }
      if (transferred && !warehouseAssetId) {
        const candidate = rawNewAsset || rawNewReb;
        if (candidate && !['AU-0000', 'AU-00000'].includes(candidate.toUpperCase())) {
          warehouseAssetId = candidate;
        }
      }

      const targetAsset = warehouseAssetId || rawNewAsset || (!['AU-0000', 'AU-00000', ''].includes(rawNewReb.toUpperCase()) ? rawNewReb : '');
      if (!isDisassembly && !targetAsset) return;
      if (isDisassembly && !partCode && !rep.asset && !rep.assetRecordId) return;

      const assetNorm = norm(rep.asset);
      const targetNorm = norm(targetAsset);

      let srcSup = '';
      let srcUnit = '';
      let matchedSourceAsset = '';
      let matchedSourceShort = '';

      const sourceItems = [];
      window.AppState.assetRecords.forEach((item) => {
        const byId = recId && String(item.id) === recId;
        const itemAssetMatches = assetNorm && (norm(item.asset) === assetNorm || (item.assetShort && norm(item.assetShort) === assetNorm));
        const byAssetAndPart = Boolean(itemAssetMatches && partNorm && norm(item.rebuildable) === partNorm);
        if (byId || (!recId && byAssetAndPart) || (recId && sourceItems.length === 0 && byAssetAndPart)) {
          sourceItems.push(item);
        }
      });

      if (sourceItems.length === 0 && !assetNorm && partNorm) {
        const fallbackItem = window.AppState.assetRecords.find((a) => norm(a.rebuildable) === partNorm);
        if (fallbackItem) sourceItems.push(fallbackItem);
      }

      if (sourceItems[0]) {
        if (!srcDesc && sourceItems[0].description) srcDesc = String(sourceItems[0].description).trim();
        if (sourceItems[0].supervision) srcSup = String(sourceItems[0].supervision).trim();
        if (sourceItems[0].unit) srcUnit = String(sourceItems[0].unit).trim();
        matchedSourceAsset = String(sourceItems[0].asset || '').trim();
        matchedSourceShort = String(sourceItems[0].assetShort || '').trim();
      }

      const isRealPart = Boolean(partCode && !['AU-0000', 'AU-00000'].includes(partCode.toUpperCase()));
      const isTargetDifferent = Boolean(
        targetAsset &&
        !['AU-0000', 'AU-00000'].includes(targetAsset.toUpperCase()) &&
        targetNorm !== assetNorm &&
        targetNorm !== norm(matchedSourceAsset) &&
        targetNorm !== norm(matchedSourceShort)
      );

      // ۱. به‌روزرسانی ردیف مبدا
      if (isDisassembly) {
        sourceItems.forEach((item) => {
          item.rebuildable = 'AU-0000';
          changed += 1;
        });
      } else if (isTargetDifferent) {
        const deleteIds = new Set();
        sourceItems.forEach((item) => {
          if (isWarehouseAssetCodeClient(item.asset)) {
            deleteIds.add(String(item.id));
          } else {
            item.rebuildable = 'AU-0000';
          }
          changed += 1;
        });
        if (deleteIds.size > 0) {
          window.AppState.assetRecords = window.AppState.assetRecords.filter((a) => !deleteIds.has(String(a.id)));
        }
      }

      // ۲. ثبت قطعه (Rebuildable ثابت) در ASSET ID مقصد یا انبارک بخش
      if (targetAsset && isRealPart && (isDisassembly || isTargetDifferent)) {
        const matchedWhUnit = units.find(
          (u) => String(u.warehouseAssetId || '').trim().toUpperCase() === targetAsset.toUpperCase()
        );
        const partDesc = srcDesc || String(rep.newDescription || '').trim() || 'قطعه ثبت‌شده';
        const partSup = String(rep.warehouseSupervision || matchedWhUnit?.supervision || srcSup || '').trim();
        const partUnit = String(rep.warehouseUnit || matchedWhUnit?.name || srcUnit || '').trim();

        const targetRows = window.AppState.assetRecords.filter(
          (a) => norm(a.asset) === targetNorm || (a.assetShort && norm(a.assetShort) === targetNorm)
        );
        const existingSame = targetRows.find((a) => norm(a.rebuildable) === partNorm);
        if (existingSame) {
          if (!existingSame.description && partDesc) {
            existingSame.description = partDesc;
            changed += 1;
          }
        } else {
          const emptySlot = targetRows.find((a) => ['', 'au-0000', 'au-00000'].includes(norm(a.rebuildable)));
          if (emptySlot) {
            emptySlot.rebuildable = partCode;
            if (!emptySlot.description && partDesc) emptySlot.description = partDesc;
            if (!emptySlot.supervision && partSup) emptySlot.supervision = partSup;
            if (!emptySlot.unit && partUnit) emptySlot.unit = partUnit;
            changed += 1;
          } else {
            const tpl = targetRows[0];
            window.AppState.assetRecords.unshift({
              id: `${transferred ? 'wh' : 'mv'}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              asset: tpl?.asset || targetAsset,
              assetShort: tpl?.assetShort || targetAsset,
              rebuildable: partCode,
              description: tpl?.description || partDesc,
              supervision: tpl?.supervision || partSup,
              unit: tpl?.unit || partUnit,
              importedFromExcel: false,
              createdAt: new Date().toISOString()
            });
            changed += 1;
          }
        }
      }

      // ۳. در صورت مونتاژ قطعه روی تجهیز محل (غیرانبارکی)، حذف نسخه انبارکی همان قطعه
      if (!isDisassembly && isRealPart && targetAsset && !isWarehouseAssetCodeClient(targetAsset)) {
        const beforeLen = window.AppState.assetRecords.length;
        window.AppState.assetRecords = window.AppState.assetRecords.filter(
          (a) => !(norm(a.rebuildable) === partNorm && isWarehouseAssetCodeClient(a.asset) && norm(a.asset) !== targetNorm)
        );
        if (window.AppState.assetRecords.length !== beforeLen) {
          changed += beforeLen - window.AppState.assetRecords.length;
        }
      }
    });
  }

  const c = getCloudDB();
  if (c && typeof c.applyLocalAssetReplacements === 'function') {
    c.applyLocalAssetReplacements(replacements);
  }

  if (changed > 0) {
    if (typeof populateAsettDatalist === 'function') populateAsettDatalist();
    if (window.AppState.currentView === 'admin' && typeof renderAssetRebuildableUI === 'function') {
      renderAssetRebuildableUI(true);
    }
  }
  return changed;
}

function refreshRebuildableOptionsForActivity() {
  const select = document.getElementById('rebuildableSelect');
  if (!select) return;
  const realOptions = Array.from(select.options).filter((o) => (o.value || '').trim() !== '');
  if (realOptions.length === 0) return;

  const actType = document.getElementById('activityTypeSelect')?.value || '';
  const isAssemblyActive = actType === 'مونتاژ تجهیزات';
  const isDisassemblyActive = actType === 'دمونتاژ تجهیزات';
  const hasRealNonEmptyOption = realOptions.some((o) => !isEmptyRebuildableSlotValue(o.value));

  let firstEnabledOpt = null;
  let firstEmptyOpt = null;
  realOptions.forEach((opt) => {
    const val = String(opt.value || '').trim();
    const desc = String(opt.getAttribute('data-desc') || '').trim();
    const isEmpty = isEmptyRebuildableSlotValue(val);
    const disableForDisassembly = isDisassemblyActive && isEmpty;
    const shouldDisable = disableForDisassembly;
    opt.disabled = shouldDisable;
    const baseLabel = desc ? `${val} - ${desc}` : val;
    if (isAssemblyActive && !isEmpty) {
      opt.textContent = `${baseLabel} (دارای قطعه قبلی - ثبت با هشدار تداخل)`;
    } else if (disableForDisassembly) {
      opt.textContent = `${baseLabel} (خالی - غیرقابل دمونتاژ)`;
    } else {
      opt.textContent = baseLabel;
    }
    if (!shouldDisable && !firstEnabledOpt) {
      firstEnabledOpt = opt;
    }
    if (!shouldDisable && isEmpty && !firstEmptyOpt) {
      firstEmptyOpt = opt;
    }
  });

  const currentOpt = select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
  if (currentOpt && currentOpt.disabled) {
    select.value = (isAssemblyActive ? (firstEmptyOpt || firstEnabledOpt) : firstEnabledOpt)?.value || '';
  } else if (!select.value && (firstEmptyOpt || firstEnabledOpt)) {
    select.value = (isAssemblyActive ? (firstEmptyOpt || firstEnabledOpt) : firstEnabledOpt).value;
  } else if (isDisassemblyActive && currentOpt && isEmptyRebuildableSlotValue(currentOpt.value) && firstEnabledOpt) {
    select.value = firstEnabledOpt.value;
  }

  const badge = document.getElementById('rebuildableStatusBadge');
  if (isAssemblyActive && !firstEmptyOpt && firstEnabledOpt && badge) {
    badge.className = 'text-[10px] text-rose-200 font-bold bg-rose-950/75 px-2.5 py-1 rounded-lg border border-rose-500/60 leading-normal break-words whitespace-normal text-right self-start sm:self-auto max-w-full shadow-sm';
    badge.textContent = `⚠️ اسلات خالی (AU-0000) نیست — مونتاژ روی قطعه فعلی با هشدار تداخل مجاز است`;
  } else if (isDisassemblyActive && !hasRealNonEmptyOption && badge) {
    badge.className = 'text-[10px] text-amber-300 font-bold bg-amber-500/15 px-2.5 py-1 rounded-lg border border-amber-500/30 leading-normal break-words whitespace-normal text-right self-start sm:self-auto max-w-full shadow-sm';
    badge.textContent = `⚠️ این تجهیز در حال حاضر خالی (AU-0000) است و قطعه فعالی برای دمونتاژ ندارد`;
  }

  renderRebuildableDropdownList();
  handleRebuildableSelectChange(select);
}

function handleActivityChange() {
  const select = document.getElementById('activityTypeSelect');
  const val = select ? select.value : '';

  const equipIdGroup = document.getElementById('equipIdGroup');
  const settingsGroup = document.getElementById('settingsGroup');
  const footageGroup = document.getElementById('footageGroup');
  const customGroup = document.getElementById('customActivityGroup');
  const newRebuildableGroup = document.getElementById('newRebuildableGroup');
  const assemblyRebuildableGroup = document.getElementById('assemblyRebuildableGroup');
  const transferButtons = document.getElementById('disassemblyTransferButtons');
  const newRebInput = document.getElementById('newRebuildableInput');

  if (equipIdGroup) equipIdGroup.classList.add('hidden');
  if (settingsGroup) settingsGroup.classList.add('hidden');
  if (footageGroup) footageGroup.classList.add('hidden');
  if (customGroup) customGroup.classList.add('hidden');
  if (newRebuildableGroup) newRebuildableGroup.classList.add('hidden');
  if (assemblyRebuildableGroup) assemblyRebuildableGroup.classList.add('hidden');
  if (transferButtons) transferButtons.classList.add('hidden');

  const equipInput = document.getElementById('equipmentIdInput');
  const deviceTag = document.getElementById('deviceTagInput');
  const refTool = document.getElementById('referenceToolInput');
  const footage = document.getElementById('footageInput');
  const customInput = document.getElementById('customActivityInput');

  if (equipInput) equipInput.required = false;
  if (deviceTag) deviceTag.required = false;
  if (refTool) refTool.required = false;
  if (footage) footage.required = false;
  if (customInput) customInput.required = false;

  if (val === 'دمونتاژ تجهیزات') {
    clearAssemblySelection();
    if (newRebuildableGroup) {
      newRebuildableGroup.classList.remove('hidden');
      updateNewRebuildableOldHint();
    }
    if (transferButtons) transferButtons.classList.remove('hidden');
    if (newRebInput) setTimeout(() => autoResizeMultilineInput(newRebInput), 0);
  } else if (val === 'مونتاژ تجهیزات') {
    if (assemblyRebuildableGroup) {
      assemblyRebuildableGroup.classList.remove('hidden');
    }
    if (window._warehouseTransferActive || window._activeTransferPreset) {
      clearWarehouseTransfer(true);
    }
    if (newRebInput) {
      newRebInput.value = '';
      autoResizeMultilineInput(newRebInput);
    }
  } else {
    clearAssemblySelection();
    clearWarehouseTransfer(true);
    if (newRebInput) {
      newRebInput.value = '';
      autoResizeMultilineInput(newRebInput);
    }
    if (
      val === 'انجام تنظیمات confing/calib (همراه شماره مرجع)' ||
      val === 'انجام تنظیمات conf/calib' ||
      val.includes('conf') ||
      val.includes('calib') ||
      val === 'انجام تنظیمات حرفه‌ای' ||
      val === 'انجام تنظیمات و فعالیت‌های حرفه‌ای' ||
      val === 'انجام فعالیت‌های حرفه‌ای'
    ) {
      if (settingsGroup) {
        settingsGroup.classList.remove('hidden');
        if (refTool) refTool.required = true;
      }
    } else if (val === 'انجام کابل‌کشی' || val === 'انجام کاندوئیت‌کاری') {
      if (footageGroup) {
        footageGroup.classList.remove('hidden');
        if (footage) footage.required = true;
      }
    } else if (val === 'سایر فعالیت‌ها') {
      if (customGroup) {
        customGroup.classList.remove('hidden');
        if (customInput) {
          customInput.required = true;
          customInput.focus();
        }
      }
    }
  }

  refreshRebuildableOptionsForActivity();
}

function addSelectedActivity() {
  // ۱. اعتبارسنجی قطعی: بدون تعیین قطعه قابل بازسازی (Rebuildable ID) نباید بتوان فعالیت اضافه کرد (حالت دستی حذف شد)
  const rebuildableVal = getSelectedRebuildableValue();
  if (!rebuildableVal) {
    showToast('⚠️ لطفاً ابتدا قطعه قابل بازسازی (Rebuildable ID) را از لیست کشویی دیتابیس انتخاب فرمایید.', 'error');
    const sel = document.getElementById('rebuildableSelect');
    const ddBtn = document.getElementById('rebuildableDropdownBtn');
    if (sel && !sel.disabled && ddBtn && !ddBtn.disabled) {
      ddBtn.focus();
      ddBtn.classList.add('ring-2', 'ring-rose-500', 'border-rose-500');
      setTimeout(() => ddBtn.classList.remove('ring-2', 'ring-rose-500', 'border-rose-500'), 2500);
      toggleRebuildableDropdown(true);
    } else {
      const asettInp = document.getElementById('asettInput');
      if (asettInp) {
        asettInp.focus();
        asettInp.classList.add('ring-2', 'ring-rose-500', 'border-rose-500');
        setTimeout(() => asettInp.classList.remove('ring-2', 'ring-rose-500', 'border-rose-500'), 2500);
      }
    }
    return;
  }

  const select = document.getElementById('activityTypeSelect');
  let val = select ? select.value.trim() : '';

  if (val === 'سایر فعالیت‌ها') {
    const customInput = document.getElementById('customActivityInput');
    const customVal = customInput ? customInput.value.trim() : '';
    if (!customVal) {
      showToast('لطفاً عنوان فعالیت سفارشی را وارد نمایید', 'error');
      if (customInput) customInput.focus();
      return;
    }
    val = customVal;
  }

  if (!val) {
    showToast('لطفاً ابتدا نوع فعالیت را از لیست انتخاب فرمایید', 'warning');
    if (select) select.focus();
    return;
  }

  // استخراج توضیحات قطعه و ASETT کامل از ویژگی‌های گزینه انتخابی پیش از ساخت فیلدهای شرطی
  let rebuildableDesc = '';
  let selectedFullAsset = '';
  const selEl = document.getElementById('rebuildableSelect');
  if (selEl && selEl.selectedIndex >= 0) {
    const selOpt = selEl.options[selEl.selectedIndex];
    rebuildableDesc = (selOpt?.getAttribute('data-desc') || '').trim();
    selectedFullAsset = (selOpt?.getAttribute('data-asset') || '').trim();
  }
  const resolvedActivityAsett = selectedFullAsset || (document.getElementById('asettInput')?.value.trim() || '');

  let effectiveRebuildable = rebuildableVal;
  let effectiveRebuildableDesc = rebuildableDesc;
  const conditionalFields = {};

  if (val === 'مونتاژ تجهیزات') {
    const asmSel = window._activeAssemblySelection;
    if (!asmSel || !asmSel.rebuildable || !asmSel.warehouseAssetId) {
      showToast('⚠️ لطفاً قطعه قابل بازسازی (Rebuildable ID) را از موجودی انبارک بخش انتخاب فرمایید.', 'warning');
      openAssemblyWarehousePicker();
      return;
    }

    const selElMeta = document.getElementById('rebuildableSelect');
    const selOptMeta = selElMeta && selElMeta.selectedIndex >= 0 ? selElMeta.options[selElMeta.selectedIndex] : null;
    const assetRecordId = selOptMeta ? (selOptMeta.getAttribute('data-id') || '').trim() : '';
    const assetFromOpt = selOptMeta ? (selOptMeta.getAttribute('data-asset') || '').trim() : '';
    const asettInputVal = (document.getElementById('asettInput')?.value || '').trim();
    const resolvedFieldAsset = assetFromOpt || asettInputVal;
    const isOccupiedSlot = !isEmptyRebuildableSlotValue(rebuildableVal);

    const whDesc = asmSel.warehouseUnit ? `انبارک ${asmSel.warehouseUnit}` : 'انبارک بخش';
    conditionalFields.actionType = 'مونتاژ تجهیزات';
    conditionalFields.asset = resolvedFieldAsset;
    if (assetRecordId) conditionalFields.assetRecordId = assetRecordId;
    conditionalFields.slotRebuildable = rebuildableVal;
    conditionalFields.previousRebuildable = isOccupiedSlot ? rebuildableVal : '';
    if (isOccupiedSlot && rebuildableDesc) conditionalFields.previousRebuildableDesc = rebuildableDesc;
    conditionalFields.occupiedSlotConflict = isOccupiedSlot;
    conditionalFields.rebuildable = asmSel.rebuildable;
    conditionalFields.oldRebuildable = asmSel.rebuildable;
    if (asmSel.description) conditionalFields.oldRebuildableDesc = asmSel.description;
    conditionalFields.newAssetId = resolvedFieldAsset;
    conditionalFields.newRebuildable = '';
    conditionalFields.transferredToWarehouse = false;
    conditionalFields.warehouseAssetId = asmSel.warehouseAssetId;
    if (asmSel.warehouseUnit) conditionalFields.warehouseUnit = asmSel.warehouseUnit;
    if (asmSel.warehouseSupervision) conditionalFields.warehouseSupervision = asmSel.warehouseSupervision;
    if (asmSel.warehouseRecordId) conditionalFields.warehouseRecordId = asmSel.warehouseRecordId;
    conditionalFields.warehouseDescription = whDesc;

    effectiveRebuildable = asmSel.rebuildable;
    effectiveRebuildableDesc = asmSel.description || rebuildableDesc;
  } else if (val === 'دمونتاژ تجهیزات') {
    if (isEmptyRebuildableSlotValue(rebuildableVal)) {
      showToast('⚠️ در فعالیت دمونتاژ تجهیزات، اسلات خالی (AU-0000) قابل دمونتاژ نیست. لطفاً Rebuildable اصلی تجهیز را انتخاب فرمایید.', 'error');
      return;
    }

    const rawNewAssetInput = (document.getElementById('newRebuildableInput')?.value || '').trim();
    const newAssetVal = extractResolvedAssetIdFromDisassemblyInput(rawNewAssetInput);
    if (rebuildableDesc) {
      conditionalFields.oldRebuildableDesc = rebuildableDesc;
    }
    const selElMeta = document.getElementById('rebuildableSelect');
    const selOptMeta = selElMeta && selElMeta.selectedIndex >= 0 ? selElMeta.options[selElMeta.selectedIndex] : null;
    const assetRecordId = selOptMeta ? (selOptMeta.getAttribute('data-id') || '').trim() : '';
    const assetFromOpt = selOptMeta ? (selOptMeta.getAttribute('data-asset') || '').trim() : '';
    const asettInputVal = (document.getElementById('asettInput')?.value || '').trim();
    const resolvedFieldAsset = assetFromOpt || asettInputVal;

    conditionalFields.actionType = 'دمونتاژ تجهیزات';
    conditionalFields.rebuildable = rebuildableVal;
    conditionalFields.oldRebuildable = rebuildableVal;
    if (assetRecordId) conditionalFields.assetRecordId = assetRecordId;
    if (resolvedFieldAsset) conditionalFields.asset = resolvedFieldAsset;

    if (newAssetVal) {
      const activePreset = window._activeTransferPreset;
      const allUnits = typeof getStoredUnits === 'function' ? getStoredUnits() : [];
      const newAssetUpper = newAssetVal.toUpperCase();
      const matchedUnitByWh = allUnits.find((u) => String(u.warehouseAssetId || '').trim().toUpperCase() === newAssetUpper);
      const isQuickTransfer = (
        (activePreset && newAssetUpper === String(activePreset.code || '').toUpperCase()) ||
        Boolean(matchedUnitByWh) ||
        newAssetUpper.startsWith('WH-')
      );

      if (isQuickTransfer) {
        const whCode = (activePreset && newAssetUpper === String(activePreset.code || '').toUpperCase())
          ? activePreset.code
          : (matchedUnitByWh?.warehouseAssetId || newAssetVal);
        const whUnit = (activePreset && newAssetUpper === String(activePreset.code || '').toUpperCase() && activePreset.warehouseUnit)
          || matchedUnitByWh?.name
          || getOperatorServiceUnitLabel()
          || '';
        const whSup = (activePreset && newAssetUpper === String(activePreset.code || '').toUpperCase() && activePreset.warehouseSupervision)
          || matchedUnitByWh?.supervision
          || '';
        const whDesc = (activePreset && newAssetUpper === String(activePreset.code || '').toUpperCase() && activePreset.description)
          ? activePreset.description
          : (whUnit ? `انبارک ${whUnit}` : getWarehouseDescriptionForOperator());

        conditionalFields.newAssetId = whCode;
        conditionalFields.newRebuildable = 'AU-0000';
        conditionalFields.transferredToWarehouse = true;
        conditionalFields.warehouseAssetId = whCode;
        conditionalFields.transferType = activePreset?.type || 'warehouse';
        conditionalFields.transferLabel = activePreset?.label || DISASSEMBLY_TRANSFER_PRESETS.warehouse.label;
        conditionalFields.warehouseDescription = whDesc;
        if (whUnit) conditionalFields.warehouseUnit = whUnit;
        if (whSup) conditionalFields.warehouseSupervision = whSup;
      } else {
        conditionalFields.newAssetId = newAssetVal;
        conditionalFields.newRebuildable = 'AU-0000';
        const matchedTargetDesc = findAssetDescriptionByAsett(newAssetVal);
        if (matchedTargetDesc) {
          conditionalFields.newAssetDesc = matchedTargetDesc;
        }
      }
    } else {
      // دمونتاژ بدون تعیین ASSET ID مقصد -> خالی شدن محل تجهیز با کد AU-0000
      conditionalFields.newRebuildable = 'AU-0000';
    }
  } else if (
    val === 'انجام تنظیمات confing/calib (همراه شماره مرجع)' ||
    val === 'انجام تنظیمات conf/calib' ||
    val.includes('conf') ||
    val.includes('calib') ||
    val === 'انجام تنظیمات حرفه‌ای' ||
    val === 'انجام تنظیمات و فعالیت‌های حرفه‌ای' ||
    val === 'انجام فعالیت‌های حرفه‌ای'
  ) {
    const refTool = document.getElementById('referenceToolInput')?.value.trim();
    if (!refTool) {
      showToast('لطفاً شماره مرجع (لپ‌تاپ، هارت، کالیبراتور) را وارد فرمایید', 'error');
      document.getElementById('referenceToolInput')?.focus();
      return;
    }
    conditionalFields.referenceTool = refTool;
  } else if (val === 'انجام کابل‌کشی' || val === 'انجام کاندوئیت‌کاری') {
    const footageVal = document.getElementById('footageInput')?.value.trim();
    if (!footageVal) {
      showToast('لطفاً متراژ را وارد فرمایید', 'error');
      document.getElementById('footageInput')?.focus();
      return;
    }
    conditionalFields.footage = footageVal;
  }

  if (!window.AppState.addedActivities) {
    window.AppState.addedActivities = [];
  }

  // بررسی تکراری نبودن دقیق با در نظر گرفتن نوع و قطعه بازسازی
  const isDuplicate = window.AppState.addedActivities.some(
    (a) => a.type === val && a.rebuildable === effectiveRebuildable && JSON.stringify(a.conditionalFields) === JSON.stringify(conditionalFields)
  );
  if (isDuplicate) {
    showToast('این فعالیت با همین مشخصات و قطعه قبلاً اضافه شده است', 'warning');
    return;
  }

  // دریافت زمان اختصاصی مشخص‌شده پیش از افزودن (دستی یا کرنومتر زنده)
  if (window.PendingStopwatchState && window.PendingStopwatchState.isRunning) {
    togglePendingActivityStopwatch();
  }

  let actHours = 0;
  let actMinutes = 0;
  let actSeconds = 0;
  let actTotalSec = 0;
  let actMethod = '';

  const pendingElapsedSec = Math.round((window.PendingStopwatchState?.elapsedTime || 0) / 1000);
  const manualH = parseInt(toEnglishDigits(document.getElementById('actHoursInput')?.value || ''), 10) || 0;
  const manualM = parseInt(toEnglishDigits(document.getElementById('actMinutesInput')?.value || ''), 10) || 0;
  const manualTotalSec = (manualH * 3600) + (manualM * 60);

  const mainH = parseInt(toEnglishDigits(document.getElementById('durationHoursInput')?.value || ''), 10) || 0;
  const mainM = parseInt(toEnglishDigits(document.getElementById('durationMinutesInput')?.value || ''), 10) || 0;
  const mainS = parseInt(toEnglishDigits(document.getElementById('durationSecondsInput')?.value || ''), 10) || 0;
  const mainTotalSec = (mainH * 3600) + (mainM * 60) + mainS;
  const generalSwSec = window.StopwatchState && window.StopwatchState.elapsedTime > 0 ? Math.round(window.StopwatchState.elapsedTime / 1000) : 0;

  // اولویت اول با کرنومتر پیش‌فرض، دوم ورود دستی پیش‌فرض، سوم کرنومتر عمومی، چهارم فیلد مدت زمان کل فرم
  if (pendingElapsedSec > 0) {
    actTotalSec = pendingElapsedSec;
    actHours = Math.floor(actTotalSec / 3600);
    actMinutes = Math.floor((actTotalSec % 3600) / 60);
    actSeconds = actTotalSec % 60;
    actMethod = 'کرنومتر';
  } else if (manualTotalSec > 0) {
    actTotalSec = manualTotalSec;
    actHours = manualH;
    actMinutes = manualM;
    actSeconds = 0;
    actMethod = 'دستی';
  } else if (generalSwSec > 0) {
    actTotalSec = generalSwSec;
    actHours = Math.floor(actTotalSec / 3600);
    actMinutes = Math.floor((actTotalSec % 3600) / 60);
    actSeconds = actTotalSec % 60;
    actMethod = 'کرنومتر';
  } else if (mainTotalSec > 0) {
    actTotalSec = mainTotalSec;
    actHours = mainH;
    actMinutes = mainM;
    actSeconds = mainS;
    actMethod = 'دستی';
  }

  let actFormatted = '';
  let actDigital = '';
  if (actTotalSec > 0) {
    const parts = [];
    if (actHours > 0) parts.push(`${actHours} ساعت`);
    if (actMinutes > 0) parts.push(`${actMinutes} دقیقه`);
    if (actSeconds > 0) parts.push(`${actSeconds} ثانیه`);
    actFormatted = parts.join(' و ') || (actSeconds > 0 ? `${actSeconds} ثانیه` : `${actMinutes} دقیقه`);
    actDigital = actHours > 0 
      ? `${String(actHours).padStart(2, '0')}:${String(actMinutes).padStart(2, '0')}`
      : `00:${String(actMinutes).padStart(2, '0')}`;
  }

  const activityItem = {
    id: Date.now() + Math.random().toString(36).substring(2, 6),
    type: val,
    rebuildable: effectiveRebuildable,
    rebuildableDesc: effectiveRebuildableDesc,
    asett: resolvedActivityAsett,
    conditionalFields,
    durationHours: actHours,
    durationMinutes: actMinutes,
    durationSeconds: actSeconds,
    durationTotalSeconds: actTotalSec,
    durationFormatted: actFormatted,
    durationDigital: actDigital,
    durationMethod: actTotalSec > 0 ? actMethod : ''
  };

  window.AppState.addedActivities.push(activityItem);

  // پاکسازی ورودی‌های فیلدهای شرطی و زمان موقت فعالیت
  if (select) select.value = '';
  const customInput = document.getElementById('customActivityInput');
  if (customInput) customInput.value = '';
  const equipInput = document.getElementById('equipmentIdInput');
  if (equipInput) equipInput.value = '';
  const devTagInput = document.getElementById('deviceTagInput');
  if (devTagInput) devTagInput.value = '';
  const refToolInput = document.getElementById('referenceToolInput');
  if (refToolInput) refToolInput.value = '';
  const footageInput = document.getElementById('footageInput');
  if (footageInput) footageInput.value = '';
  clearWarehouseTransfer(true);
  clearAssemblySelection();

  resetPendingActivityStopwatch();
  switchPendingTimeTab('manual');

  // همچنین پاکسازی فیلدهای مدت زمان اصلی فرم اگر مقداری داشتند
  const mainHr = document.getElementById('durationHoursInput');
  const mainMin = document.getElementById('durationMinutesInput');
  const mainSec = document.getElementById('durationSecondsInput');
  if (mainHr) mainHr.value = '';
  if (mainMin) mainMin.value = '';
  if (mainSec) mainSec.value = '';
  if (typeof updateDurationFormattedDisplay === 'function') updateDurationFormattedDisplay();

  handleActivityChange();
  recalculateTotalActivitiesDuration();
  renderAddedActivitiesList();
  showToast(`فعالیت «${val}» برای قطعه «${effectiveRebuildable}» با موفقیت افزوده شد.`, 'success');
}

function removeAddedActivity(id) {
  if (!window.AppState.addedActivities) return;
  window.AppState.addedActivities = window.AppState.addedActivities.filter((a) => a.id !== id);
  recalculateTotalActivitiesDuration();
  renderAddedActivitiesList();
  showToast('فعالیت مورد نظر حذف شد', 'info');
}

function renderAddedActivitiesList() {
  const container = document.getElementById('addedActivitiesContainer');
  const countBadge = document.getElementById('activitiesCountText');
  if (!container) return;

  const activities = window.AppState.addedActivities || [];

  if (countBadge) {
    countBadge.textContent = `${activities.length} مورد`;
  }

  if (activities.length === 0) {
    container.innerHTML = `
      <div id="emptyActivitiesNotice" class="text-xs text-slate-400 py-3 px-3 text-center bg-slate-950/40 rounded-xl border border-dashed border-slate-700/80">
        فعالیتی به این گراف اضافه نشده است. پس از انتخاب اقدام از نوار بالا، دکمه <strong class="text-amber-400 font-bold">«افزودن فعالیت (ADD)»</strong> را بزنید.
      </div>
    `;
    const banner = document.getElementById('activitiesDurationSummaryNote');
    if (banner) banner.classList.add('hidden');
    return;
  }

  container.innerHTML = '';
  activities.forEach((act, index) => {
    let detailPills = '';
    if (act.conditionalFields) {
      if (act.conditionalFields.footage) {
        detailPills += `<span class="inline-flex max-w-full whitespace-normal break-words text-right items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-950/70 border border-emerald-600/50 text-[11px] font-bold text-emerald-300">متراژ: ${act.conditionalFields.footage} متر</span>`;
      }
      if (act.conditionalFields.equipmentId) {
        detailPills += `<span class="inline-flex max-w-full whitespace-normal break-words text-right items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-950/70 border border-amber-600/50 text-[11px] font-bold text-amber-300 font-mono">تجهیز: ${act.conditionalFields.equipmentId}</span>`;
      }
      if (act.conditionalFields.deviceTag) {
        detailPills += `<span class="inline-flex max-w-full whitespace-normal break-words text-right items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-950/70 border border-blue-600/50 text-[11px] font-bold text-blue-300 font-mono">تگ: ${act.conditionalFields.deviceTag}</span>`;
      }
      if (act.conditionalFields.referenceTool) {
        detailPills += `<span class="inline-flex max-w-full whitespace-normal break-words text-right items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-950/70 border border-blue-600/50 text-[11px] font-bold text-blue-300 font-mono">مرجع: ${escapeHtml(act.conditionalFields.referenceTool)}</span>`;
      }
      if (act.conditionalFields.newAssetId || act.conditionalFields.newRebuildable || act.conditionalFields.warehouseAssetId) {
        const isAsmAct = String(act.type || '').includes('مونتاژ') && !String(act.type || '').includes('دمونتاژ');
        if (isAsmAct && act.conditionalFields.warehouseAssetId && !act.conditionalFields.transferredToWarehouse) {
          const whDesc = act.conditionalFields.warehouseDescription || 'انبارک بخش';
          const whCodeDisplay = act.conditionalFields.warehouseAssetId;
          const targetEquipDisplay = act.conditionalFields.asset || act.asett || '';
          detailPills += `<span class="inline-flex flex-wrap max-w-full whitespace-normal break-words text-right leading-relaxed items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-950/80 border border-cyan-500/60 text-[11px] font-bold text-cyan-200">کسر از انبارک <span class="font-mono text-amber-300">${escapeHtml(whCodeDisplay)}</span> (${escapeHtml(whDesc)}) ← مونتاژ${targetEquipDisplay ? ` در <span class="font-mono text-emerald-300">${escapeHtml(targetEquipDisplay)}</span>` : ''}</span>`;
          if (act.conditionalFields.previousRebuildable) {
            detailPills += `<span class="inline-flex flex-wrap max-w-full whitespace-normal break-words text-right leading-relaxed items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-950/85 border border-rose-500/70 text-[11px] font-bold text-rose-200">⚠️ تداخل احتمالی: جایگزینی روی قطعه قبلی <span class="font-mono text-amber-300">${escapeHtml(act.conditionalFields.previousRebuildable)}</span> بدون دمونتاژ</span>`;
          }
        } else if (act.conditionalFields.transferredToWarehouse) {
          const whDesc = act.conditionalFields.warehouseDescription || 'انبارک قسمت';
          const trLabel = act.conditionalFields.transferLabel || 'انتقال به انبارک بخش';
          const whCodeDisplay = act.conditionalFields.warehouseAssetId || act.conditionalFields.newAssetId || act.conditionalFields.newRebuildable;
          detailPills += `<span class="inline-flex flex-wrap max-w-full whitespace-normal break-words text-right leading-relaxed items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-950/80 border border-amber-500/60 text-[11px] font-bold text-amber-200">${escapeHtml(trLabel)} → <span class="font-mono">${escapeHtml(whCodeDisplay)}</span> (${escapeHtml(whDesc)}) | وضعیت محل: <span class="font-mono text-emerald-300">AU-0000</span></span>`;
        } else if (act.conditionalFields.newAssetId) {
          detailPills += `<span class="inline-flex max-w-full whitespace-normal break-words text-right items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-950/70 border border-emerald-500/60 text-[11px] font-bold text-emerald-300 font-mono">ASSET ID جدید: ${escapeHtml(act.conditionalFields.newAssetId)}</span>`;
        } else if (String(act.conditionalFields.newRebuildable || '').toUpperCase() === 'AU-0000') {
          detailPills += `<span class="inline-flex max-w-full whitespace-normal break-words text-right items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-950/70 border border-amber-500/60 text-[11px] font-bold text-amber-300 font-mono">وضعیت محل: AU-0000</span>`;
        } else if (act.conditionalFields.newRebuildable) {
          detailPills += `<span class="inline-flex max-w-full whitespace-normal break-words text-right items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-950/70 border border-emerald-500/60 text-[11px] font-bold text-emerald-300 font-mono">ASSET ID جدید: ${escapeHtml(act.conditionalFields.newRebuildable)}</span>`;
        }
      }
    }

    const itemEl = document.createElement('div');
    itemEl.className = 'p-3 rounded-2xl bg-slate-950/90 border border-slate-700/80 shadow-md transition hover:border-slate-600';
    const rebuildableText = act.rebuildableDesc
      ? `${act.rebuildable} - ${act.rebuildableDesc}`
      : act.rebuildable;
    const rebuildableBadge = act.rebuildable
      ? `<span class="inline-flex max-w-full break-words whitespace-normal text-right items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-950/80 border border-cyan-500/50 text-[11px] font-bold text-cyan-300 leading-relaxed">
          <svg class="w-3 h-3 text-cyan-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"/></svg>
          <span class="break-words">قطعه Rebuildable: ${escapeHtml(rebuildableText)}</span>
        </span>`
      : '';

    const hasTime = (act.durationTotalSeconds && act.durationTotalSeconds > 0);
    const timeBadgeHtml = hasTime
      ? `<span class="inline-flex flex-wrap max-w-full whitespace-normal break-words text-right items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-mono font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/60 shadow-xs leading-relaxed">⏱️ زمان: ${escapeHtml(act.durationFormatted || act.durationDigital)} <span class="text-[10px] text-emerald-400 font-sans font-normal">(${escapeHtml(act.durationMethod || 'دستی')})</span></span>`
      : `<span class="inline-flex max-w-full whitespace-normal break-words items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-900 text-slate-400 border border-slate-800">زمان ثبت نشده</span>`;

    itemEl.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <div class="flex items-start gap-2.5 min-w-0 flex-1">
          <span class="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-400 font-mono font-bold text-xs flex items-center justify-center shrink-0 border border-amber-500/30 mt-0.5">
            ${index + 1}
          </span>
          <div class="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
            <span class="text-xs sm:text-sm font-bold text-slate-100 break-words whitespace-normal leading-snug">${escapeHtml(act.type)}</span>
            ${rebuildableBadge}
            ${detailPills}
            ${timeBadgeHtml}
          </div>
        </div>
        <button type="button" onclick="removeAddedActivity('${act.id}')" class="p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-950/40 rounded-lg transition shrink-0 cursor-pointer" title="حذف این فعالیت">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
        </button>
      </div>
    `;
    container.appendChild(itemEl);
  });
}

// ==========================================
// توابع مدیریت زمان اختصاصی تفکیک‌شده برای هر فعالیت
// ==========================================
// ==========================================
// ماژول زمان اختصاصی برای ثبت فعالیت (ورود دستی و کرنومتر زنده پیش از افزودن)
// ==========================================
window.PendingStopwatchState = {
  isRunning: false,
  startTime: 0,
  elapsedTime: 0, // بر حسب میلی‌ثانیه
  timerInterval: null,
  activeTab: 'manual' // 'manual' یا 'stopwatch'
};

function switchPendingTimeTab(tab) {
  window.PendingStopwatchState.activeTab = tab;
  const manualBtn = document.getElementById('pendingTabManualBtn');
  const swBtn = document.getElementById('pendingTabStopwatchBtn');
  const manualSec = document.getElementById('pendingManualSection');
  const swSec = document.getElementById('pendingStopwatchSection');

  if (tab === 'stopwatch') {
    if (manualBtn) {
      manualBtn.className = 'px-2.5 py-1 rounded-md font-bold transition text-slate-400 hover:text-slate-200 cursor-pointer';
    }
    if (swBtn) {
      swBtn.className = 'px-2.5 py-1 rounded-md font-bold transition text-slate-950 bg-amber-400 shadow cursor-pointer';
    }
    if (manualSec) manualSec.classList.add('hidden');
    if (swSec) swSec.classList.remove('hidden');

    // اگر زمان کرنومتر صفر است اما دستی وارد شده بود، همگام شود
    if (window.PendingStopwatchState.elapsedTime === 0 && !window.PendingStopwatchState.isRunning) {
      const h = parseInt(toEnglishDigits(document.getElementById('actHoursInput')?.value || ''), 10) || 0;
      const m = parseInt(toEnglishDigits(document.getElementById('actMinutesInput')?.value || ''), 10) || 0;
      const sec = (h * 3600) + (m * 60);
      if (sec > 0) {
        window.PendingStopwatchState.elapsedTime = sec * 1000;
        updatePendingStopwatchDisplay();
      }
    }
  } else {
    if (manualBtn) {
      manualBtn.className = 'px-2.5 py-1 rounded-md font-bold transition text-slate-950 bg-amber-400 shadow cursor-pointer';
    }
    if (swBtn) {
      swBtn.className = 'px-2.5 py-1 rounded-md font-bold transition text-slate-400 hover:text-slate-200 cursor-pointer';
    }
    if (manualSec) manualSec.classList.remove('hidden');
    if (swSec) swSec.classList.add('hidden');

    if (window.PendingStopwatchState.elapsedTime > 0) {
      const totalSec = Math.round(window.PendingStopwatchState.elapsedTime / 1000);
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      const hrEl = document.getElementById('actHoursInput');
      const minEl = document.getElementById('actMinutesInput');
      const secEl = document.getElementById('actSecondsInput');
      if (hrEl) hrEl.value = h > 0 ? h : '';
      if (minEl) minEl.value = m;
      if (secEl) secEl.value = s;
    }
  }
}

function updatePendingStopwatchDisplay() {
  const totalMs = Math.max(0, window.PendingStopwatchState.elapsedTime || 0);
  const totalSeconds = Math.floor(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hrEl = document.getElementById('pendingSwHours');
  const minEl = document.getElementById('pendingSwMinutes');
  const secEl = document.getElementById('pendingSwSeconds');
  if (hrEl) hrEl.textContent = formatTwoDigits(hours);
  if (minEl) minEl.textContent = formatTwoDigits(minutes);
  if (secEl) secEl.textContent = formatTwoDigits(seconds);

  const isRunning = window.PendingStopwatchState.isRunning;
  const startBtn = document.getElementById('pendingSwStartPauseBtn');
  const startText = document.getElementById('pendingSwStartText');
  const startIcon = document.getElementById('pendingSwStartIcon');
  const dotEl = document.getElementById('pendingSwStatusDot');
  const statusEl = document.getElementById('pendingSwStatusText');

  if (isRunning) {
    if (startBtn) {
      startBtn.className = 'py-2 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 active:scale-95 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow transition cursor-pointer';
    }
    if (startText) startText.textContent = 'توقف کرنومتر (مکث)';
    if (startIcon) {
      startIcon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z"/>';
    }
    if (dotEl) dotEl.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
    if (statusEl) statusEl.textContent = 'کرنومتر در حال اندازه‌گیری زمان این فعالیت...';
  } else {
    if (startBtn) {
      startBtn.className = 'py-2 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 active:scale-95 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow transition cursor-pointer';
    }
    if (startText) startText.textContent = totalSeconds > 0 ? 'ادامه کرنومتر' : 'شروع کرنومتر';
    if (startIcon) {
      startIcon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>';
    }
    if (dotEl) dotEl.className = totalSeconds > 0 ? 'w-2 h-2 rounded-full bg-amber-400' : 'w-2 h-2 rounded-full bg-slate-500';
    if (statusEl) statusEl.textContent = totalSeconds > 0 ? 'کرنومتر متوقف است (آماده افزودن فعالیت)' : 'آماده شروع تایمر این فعالیت';
  }
}

function togglePendingActivityStopwatch() {
  if (window.PendingStopwatchState.isRunning) {
    window.PendingStopwatchState.isRunning = false;
    if (window.PendingStopwatchState.timerInterval) {
      clearInterval(window.PendingStopwatchState.timerInterval);
      window.PendingStopwatchState.timerInterval = null;
    }
    if (window.PendingStopwatchState.startTime > 0) {
      window.PendingStopwatchState.elapsedTime = Math.max(0, Date.now() - window.PendingStopwatchState.startTime);
    }
    // همگام‌سازی فیلدهای دستی
    const totalSec = Math.round(window.PendingStopwatchState.elapsedTime / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const hrEl = document.getElementById('actHoursInput');
    const minEl = document.getElementById('actMinutesInput');
    const secEl = document.getElementById('actSecondsInput');
    if (hrEl) hrEl.value = h > 0 ? h : '';
    if (minEl) minEl.value = m;
    if (secEl) secEl.value = s;
  } else {
    window.PendingStopwatchState.isRunning = true;
    window.PendingStopwatchState.startTime = Date.now() - (window.PendingStopwatchState.elapsedTime || 0);
    if (window.PendingStopwatchState.timerInterval) {
      clearInterval(window.PendingStopwatchState.timerInterval);
    }
    window.PendingStopwatchState.timerInterval = setInterval(() => {
      window.PendingStopwatchState.elapsedTime = Math.max(0, Date.now() - window.PendingStopwatchState.startTime);
      updatePendingStopwatchDisplay();
    }, 200);
  }
  updatePendingStopwatchDisplay();
}

function resetPendingActivityStopwatch() {
  if (window.PendingStopwatchState.isRunning) {
    window.PendingStopwatchState.isRunning = false;
    if (window.PendingStopwatchState.timerInterval) {
      clearInterval(window.PendingStopwatchState.timerInterval);
      window.PendingStopwatchState.timerInterval = null;
    }
  }
  window.PendingStopwatchState.elapsedTime = 0;
  window.PendingStopwatchState.startTime = 0;
  updatePendingStopwatchDisplay();

  const hrEl = document.getElementById('actHoursInput');
  const minEl = document.getElementById('actMinutesInput');
  const secEl = document.getElementById('actSecondsInput');
  if (hrEl) hrEl.value = '';
  if (minEl) minEl.value = '';
  if (secEl) secEl.value = 0;
}

function setPendingActQuickTime(h, m) {
  const hrEl = document.getElementById('actHoursInput');
  const minEl = document.getElementById('actMinutesInput');
  const secEl = document.getElementById('actSecondsInput');
  if (hrEl) hrEl.value = h > 0 ? h : '';
  if (minEl) minEl.value = m;
  if (secEl) secEl.value = 0;

  const sec = (h * 3600) + (m * 60);
  if (window.PendingStopwatchState) {
    window.PendingStopwatchState.elapsedTime = sec * 1000;
    updatePendingStopwatchDisplay();
  }
}

function saveManualPendingTime() {
  const hrEl = document.getElementById('actHoursInput');
  const minEl = document.getElementById('actMinutesInput');
  const h = parseInt(toEnglishDigits(hrEl?.value || ''), 10) || 0;
  const m = parseInt(toEnglishDigits(minEl?.value || ''), 10) || 0;
  const totalSec = (h * 3600) + (m * 60);
  if (totalSec <= 0) {
    showToast('لطفاً ساعت یا دقیقه معتبر وارد نمایید.', 'warning');
    return;
  }
  window.PendingStopwatchState.elapsedTime = totalSec * 1000;
  window.PendingStopwatchState.activeTab = 'manual';
  showToast(`✓ زمان دستی (${h > 0 ? h + ' ساعت و ' : ''}${m} دقیقه) ثبت شد. هنگام افزودن فعالیت اعمال می‌گردد.`, 'success');
}

function saveStopwatchPendingTime() {
  const state = window.PendingStopwatchState;
  if (state.isRunning) {
    togglePendingActivityStopwatch();
  }
  const totalSec = Math.round((state.elapsedTime || 0) / 1000);
  if (totalSec <= 0) {
    showToast('کرنومتر هنوز زمانی را ثبت نکرده است.', 'warning');
    return;
  }
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const hrEl = document.getElementById('actHoursInput');
  const minEl = document.getElementById('actMinutesInput');
  if (hrEl) hrEl.value = h > 0 ? h : '';
  if (minEl) minEl.value = m;
  showToast(`✓ زمان کرنومتر (${h > 0 ? h + ' ساعت و ' : ''}${m} دقیقه) ثبت شد. هنگام افزودن فعالیت اعمال می‌گردد.`, 'success');
}

/**
 * ثبت دستی مستقیم زمان برای یک فعالیت مشخص شده در لیست
 */
function updateActivityTimeDirect(actId, showNotification = true) {
  const activities = window.AppState.addedActivities || [];
  const act = activities.find(a => a.id === actId);
  if (!act) return;

  const hrEl = document.getElementById(`actCardHr_${actId}`);
  const minEl = document.getElementById(`actCardMin_${actId}`);
  const h = parseInt(toEnglishDigits(hrEl?.value || ''), 10) || 0;
  const m = parseInt(toEnglishDigits(minEl?.value || ''), 10) || 0;
  const s = 0;
  const totalSec = (h * 3600) + (m * 60) + s;

  let formatted = '';
  let digital = '';
  if (totalSec > 0) {
    const parts = [];
    if (h > 0) parts.push(`${h} ساعت`);
    if (m > 0) parts.push(`${m} دقیقه`);
    formatted = parts.join(' و ') || `${m} دقیقه`;
    digital = h > 0 
      ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
      : `00:${String(m).padStart(2, '0')}`;
  }

  act.durationHours = h;
  act.durationMinutes = m;
  act.durationSeconds = s;
  act.durationTotalSeconds = totalSec;
  act.durationFormatted = formatted;
  act.durationDigital = digital;
  act.durationMethod = totalSec > 0 ? 'دستی' : '';

  recalculateTotalActivitiesDuration();
  renderAddedActivitiesList();
  if (showNotification) {
    showToast(totalSec > 0 
      ? `زمان «${formatted}» برای فعالیت «${act.type}» با موفقیت ثبت شد.`
      : `زمان فعالیت «${act.type}» پاکسازی شد.`, 
      totalSec > 0 ? 'success' : 'info'
    );
  }
}

/**
 * ثبت سریع زمان‌های آماده (Preset) برای یک فعالیت خاص
 */
function setActivityQuickTimeDirect(actId, h, m) {
  const activities = window.AppState.addedActivities || [];
  const act = activities.find(a => a.id === actId);
  if (!act) return;

  const totalSec = (h * 3600) + (m * 60);
  const parts = [];
  if (h > 0) parts.push(`${h} ساعت`);
  if (m > 0) parts.push(`${m} دقیقه`);
  const formatted = parts.join(' و ') || `${m} دقیقه`;
  const digital = h > 0 
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    : `00:${String(m).padStart(2, '0')}`;

  act.durationHours = h;
  act.durationMinutes = m;
  act.durationSeconds = 0;
  act.durationTotalSeconds = totalSec;
  act.durationFormatted = formatted;
  act.durationDigital = digital;
  act.durationMethod = 'دستی';

  recalculateTotalActivitiesDuration();
  renderAddedActivitiesList();
  showToast(`زمان «${formatted}» برای فعالیت «${act.type}» ثبت شد.`, 'success');
}

/**
 * اعمال زمان جاری کرنومتر به یک فعالیت خاص در لیست
 */
function applyStopwatchToActivity(actId) {
  const activities = window.AppState.addedActivities || [];
  const act = activities.find(a => a.id === actId);
  if (!act) {
    showToast('فعالیت مورد نظر یافت نشد', 'error');
    return;
  }
  let sec = 0;
  if (window.StopwatchState && window.StopwatchState.elapsedTime > 0) {
    sec = Math.round(window.StopwatchState.elapsedTime / 1000);
  } else {
    const h = parseInt(toEnglishDigits(document.getElementById('durationHoursInput')?.value || ''), 10) || 0;
    const m = parseInt(toEnglishDigits(document.getElementById('durationMinutesInput')?.value || ''), 10) || 0;
    const s = parseInt(toEnglishDigits(document.getElementById('durationSecondsInput')?.value || ''), 10) || 0;
    sec = (h * 3600) + (m * 60) + s;
  }
  if (sec <= 0) {
    showToast('زمان کرنومتر یا فرم خالی است. ابتدا کرنومتر را به راه اندازید یا زمان را دستی درج نمایید.', 'warning');
    return;
  }
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const totalSec = (h * 3600) + (m * 60) + s;

  const parts = [];
  if (h > 0) parts.push(`${h} ساعت`);
  if (m > 0) parts.push(`${m} دقیقه`);
  if (s > 0) parts.push(`${s} ثانیه`);
  const formatted = parts.join(' و ') || (s > 0 ? `${s} ثانیه` : `${m} دقیقه`);
  const digital = h > 0 
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    : `00:${String(m).padStart(2, '0')}`;

  act.durationHours = h;
  act.durationMinutes = m;
  act.durationSeconds = s;
  act.durationTotalSeconds = totalSec;
  act.durationFormatted = formatted;
  act.durationDigital = digital;
  act.durationMethod = (window.StopwatchState && window.StopwatchState.elapsedTime > 0) ? 'کرنومتر' : 'دستی';

  recalculateTotalActivitiesDuration();
  renderAddedActivitiesList();
  showToast(`زمان «${formatted}» با موفقیت برای فعالیت «${act.type}» ثبت شد.`, 'success');
}

/**
 * شروع یا ادامه کرنومتر زنده اختصاصی برای یک فعالیت معین
 */
function startStopwatchForActivity(actId) {
  openActivityTimeModal(actId, 'stopwatch');
}

/**
 * پاکسازی زمان یک فعالیت معین
 */
function clearActivityTimeDirect(actId) {
  const activities = window.AppState.addedActivities || [];
  const act = activities.find(a => a.id === actId);
  if (!act) return;

  act.durationHours = 0;
  act.durationMinutes = 0;
  act.durationSeconds = 0;
  act.durationTotalSeconds = 0;
  act.durationFormatted = '';
  act.durationDigital = '';
  act.durationMethod = '';

  if (window.ActModalStopwatchState && window.ActModalStopwatchState.targetActivityId === actId) {
    resetActivityModalStopwatch();
  }

  recalculateTotalActivitiesDuration();
  renderAddedActivitiesList();
  showToast(`زمان فعالیت «${act.type}» با موفقیت پاکسازی شد.`, 'info');
}

function recalculateTotalActivitiesDuration() {
  const activities = window.AppState.addedActivities || [];
  let totalSec = 0;
  let hasAnyTime = false;
  let countWithTime = 0;

  activities.forEach(a => {
    if (a.durationTotalSeconds && a.durationTotalSeconds > 0) {
      totalSec += a.durationTotalSeconds;
      hasAnyTime = true;
      countWithTime++;
    }
  });

  const banner = document.getElementById('activitiesDurationSummaryNote');
  const bannerVal = document.getElementById('activitiesDurationSummaryValue');

  if (hasAnyTime && totalSec > 0) {
    const totH = Math.floor(totalSec / 3600);
    const totM = Math.floor((totalSec % 3600) / 60);
    const totS = totalSec % 60;

    const parts = [];
    if (totH > 0) parts.push(`${totH} ساعت`);
    if (totM > 0) parts.push(`${totM} دقیقه`);
    if (totS > 0) parts.push(`${totS} ثانیه`);
    const formatted = parts.join(' و ') || `${totM} دقیقه`;

    if (banner && bannerVal) {
      bannerVal.textContent = `${formatted} (مجموع ${countWithTime} فعالیت)`;
      banner.classList.remove('hidden');
    }

    // بروزرسانی خودکار ورودی‌های کارت اصلی مدت زمان گراف
    const hrEl = document.getElementById('durationHoursInput');
    const minEl = document.getElementById('durationMinutesInput');
    const secEl = document.getElementById('durationSecondsInput');
    if (hrEl) hrEl.value = totH > 0 ? totH : '';
    if (minEl) minEl.value = totM;
    if (secEl) secEl.value = totS;
    updateDurationFormattedDisplay();
  } else {
    if (banner) banner.classList.add('hidden');
  }
}

// ==========================================
// وضعیت و منطق کرنومتر اختصاصی مودال فعالیت
// ==========================================
window.ActModalStopwatchState = {
  isRunning: false,
  startTime: 0,
  elapsedTime: 0, // بر حسب میلی‌ثانیه
  timerInterval: null,
  targetActivityId: null,
  activeTab: 'manual' // 'manual' یا 'stopwatch'
};

function switchModalTimeTab(tab) {
  window.ActModalStopwatchState.activeTab = tab;
  const manualBtn = document.getElementById('modalTabManualBtn');
  const swBtn = document.getElementById('modalTabStopwatchBtn');
  const manualSec = document.getElementById('modalManualSection');
  const swSec = document.getElementById('modalStopwatchSection');

  if (tab === 'stopwatch') {
    if (manualBtn) {
      manualBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg transition text-slate-400 hover:text-slate-200 cursor-pointer';
    }
    if (swBtn) {
      swBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg transition text-slate-950 bg-amber-400 shadow cursor-pointer';
    }
    if (manualSec) manualSec.classList.add('hidden');
    if (swSec) swSec.classList.remove('hidden');

    // اگر کرنومتر صفر است اما کاربر قبلاً زمان دستی وارد کرده بود، زمان اولیه کرنومتر را با آن همگام کنیم
    if ((window.ActModalStopwatchState.elapsedTime === 0) && !window.ActModalStopwatchState.isRunning) {
      const h = parseInt(toEnglishDigits(document.getElementById('modalActHoursInput')?.value || ''), 10) || 0;
      const m = parseInt(toEnglishDigits(document.getElementById('modalActMinutesInput')?.value || ''), 10) || 0;
      const s = parseInt(toEnglishDigits(document.getElementById('modalActSecondsInput')?.value || ''), 10) || 0;
      const sec = (h * 3600) + (m * 60) + s;
      if (sec > 0) {
        window.ActModalStopwatchState.elapsedTime = sec * 1000;
        updateActModalStopwatchDisplay();
      }
    }
  } else {
    if (manualBtn) {
      manualBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg transition text-slate-950 bg-amber-400 shadow cursor-pointer';
    }
    if (swBtn) {
      swBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg transition text-slate-400 hover:text-slate-200 cursor-pointer';
    }
    if (manualSec) manualSec.classList.remove('hidden');
    if (swSec) swSec.classList.add('hidden');

    // اگر از حالت کرنومتر برمی‌گردد و زمان کرنومتر بزرگتر از صفر است، فیلدهای دستی را همگام کنیم
    if (window.ActModalStopwatchState.elapsedTime > 0) {
      const totalSec = Math.round(window.ActModalStopwatchState.elapsedTime / 1000);
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      const hrEl = document.getElementById('modalActHoursInput');
      const minEl = document.getElementById('modalActMinutesInput');
      const secEl = document.getElementById('modalActSecondsInput');
      if (hrEl) hrEl.value = h > 0 ? h : '';
      if (minEl) minEl.value = m;
      if (secEl) secEl.value = s;
    }
  }
}

function updateActModalStopwatchDisplay() {
  const totalMs = Math.max(0, window.ActModalStopwatchState.elapsedTime || 0);
  const totalSeconds = Math.floor(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hrEl = document.getElementById('actModalSwHours');
  const minEl = document.getElementById('actModalSwMinutes');
  const secEl = document.getElementById('actModalSwSeconds');
  if (hrEl) hrEl.textContent = formatTwoDigits(hours);
  if (minEl) minEl.textContent = formatTwoDigits(minutes);
  if (secEl) secEl.textContent = formatTwoDigits(seconds);

  const isRunning = window.ActModalStopwatchState.isRunning;
  const startBtn = document.getElementById('actModalSwStartPauseBtn');
  const startText = document.getElementById('actModalSwStartText');
  const startIcon = document.getElementById('actModalSwStartIcon');
  const dotEl = document.getElementById('actModalSwStatusDot');
  const statusEl = document.getElementById('actModalSwStatusText');

  if (isRunning) {
    if (startBtn) {
      startBtn.className = 'py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 active:scale-95 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow transition cursor-pointer';
    }
    if (startText) startText.textContent = 'توقف کرنومتر (مکث)';
    if (startIcon) {
      startIcon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z"/>';
    }
    if (dotEl) dotEl.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
    if (statusEl) statusEl.textContent = 'کرنومتر در حال اندازه‌گیری زمان فعالیت...';
  } else {
    if (startBtn) {
      startBtn.className = 'py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 active:scale-95 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow transition cursor-pointer';
    }
    if (startText) startText.textContent = totalSeconds > 0 ? 'ادامه کرنومتر' : 'شروع کرنومتر';
    if (startIcon) {
      startIcon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>';
    }
    if (dotEl) dotEl.className = totalSeconds > 0 ? 'w-2 h-2 rounded-full bg-amber-400' : 'w-2 h-2 rounded-full bg-slate-500';
    if (statusEl) statusEl.textContent = totalSeconds > 0 ? 'کرنومتر متوقف است (آماده تأیید یا ادامه)' : 'آماده شروع اندازه‌گیری زمان فعالیت';
  }
}

function toggleActivityModalStopwatch() {
  if (window.ActModalStopwatchState.isRunning) {
    // توقف کرنومتر
    window.ActModalStopwatchState.isRunning = false;
    if (window.ActModalStopwatchState.timerInterval) {
      clearInterval(window.ActModalStopwatchState.timerInterval);
      window.ActModalStopwatchState.timerInterval = null;
    }
    if (window.ActModalStopwatchState.startTime > 0) {
      window.ActModalStopwatchState.elapsedTime = Math.max(0, Date.now() - window.ActModalStopwatchState.startTime);
    }
    // همگام‌سازی فیلدهای دستی
    const totalSec = Math.round(window.ActModalStopwatchState.elapsedTime / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const hrEl = document.getElementById('modalActHoursInput');
    const minEl = document.getElementById('modalActMinutesInput');
    const secEl = document.getElementById('modalActSecondsInput');
    if (hrEl) hrEl.value = h > 0 ? h : '';
    if (minEl) minEl.value = m;
    if (secEl) secEl.value = s;
  } else {
    // شروع کرنومتر
    window.ActModalStopwatchState.isRunning = true;
    window.ActModalStopwatchState.startTime = Date.now() - (window.ActModalStopwatchState.elapsedTime || 0);
    if (window.ActModalStopwatchState.timerInterval) {
      clearInterval(window.ActModalStopwatchState.timerInterval);
    }
    window.ActModalStopwatchState.timerInterval = setInterval(() => {
      window.ActModalStopwatchState.elapsedTime = Math.max(0, Date.now() - window.ActModalStopwatchState.startTime);
      updateActModalStopwatchDisplay();
    }, 200);
  }
  updateActModalStopwatchDisplay();
}

function resetActivityModalStopwatch() {
  if (window.ActModalStopwatchState.isRunning) {
    window.ActModalStopwatchState.isRunning = false;
    if (window.ActModalStopwatchState.timerInterval) {
      clearInterval(window.ActModalStopwatchState.timerInterval);
      window.ActModalStopwatchState.timerInterval = null;
    }
  }
  window.ActModalStopwatchState.elapsedTime = 0;
  window.ActModalStopwatchState.startTime = 0;
  updateActModalStopwatchDisplay();

  const hrEl = document.getElementById('modalActHoursInput');
  const minEl = document.getElementById('modalActMinutesInput');
  const secEl = document.getElementById('modalActSecondsInput');
  if (hrEl) hrEl.value = '';
  if (minEl) minEl.value = '';
  if (secEl) secEl.value = 0;
}

function openActivityTimeModal(actId, defaultTab = 'manual') {
  const activities = window.AppState.addedActivities || [];
  const act = activities.find(a => a.id === actId);
  if (!act) {
    showToast('فعالیت مورد نظر یافت نشد', 'error');
    return;
  }

  // اگر تایمر مودال قبلی در حال کار بوده باشد، متوقف شود
  if (window.ActModalStopwatchState.isRunning) {
    toggleActivityModalStopwatch();
  }

  window.ActModalStopwatchState.targetActivityId = actId;
  window.ActModalStopwatchState.elapsedTime = (act.durationTotalSeconds || 0) * 1000;
  window.ActModalStopwatchState.startTime = 0;
  window.ActModalStopwatchState.isRunning = false;

  const idInput = document.getElementById('modalTargetActivityId');
  const titleEl = document.getElementById('modalTargetActivityTitle');
  const subEl = document.getElementById('modalTargetActivitySub');
  const hrEl = document.getElementById('modalActHoursInput');
  const minEl = document.getElementById('modalActMinutesInput');
  const secEl = document.getElementById('modalActSecondsInput');

  if (idInput) idInput.value = actId;
  if (titleEl) titleEl.textContent = `فعالیت: ${act.type}`;
  if (subEl) subEl.textContent = `قطعه Rebuildable ID: ${act.rebuildable || 'تعیین نشده'} ${act.rebuildableDesc ? `(${act.rebuildableDesc})` : ''}`;

  if (hrEl) hrEl.value = (act.durationHours && act.durationHours > 0) ? act.durationHours : '';
  if (minEl) minEl.value = (act.durationMinutes !== undefined && act.durationMinutes !== null && act.durationTotalSeconds > 0) ? act.durationMinutes : '';
  if (secEl) secEl.value = act.durationSeconds || 0;

  updateActModalStopwatchDisplay();
  switchModalTimeTab(defaultTab);
  openModal('activityTimeModal');

  // اگر کاربر دکمه کرنومتر را زده و زمان فعالیت صفر است، بلافاصله کرنومتر را راه بیندازیم
  if (defaultTab === 'stopwatch' && (!act.durationTotalSeconds || act.durationTotalSeconds === 0)) {
    toggleActivityModalStopwatch();
  }
}

function closeActivityTimeModal() {
  if (window.ActModalStopwatchState.isRunning) {
    toggleActivityModalStopwatch();
  }
  closeModal('activityTimeModal');
}

function setModalQuickTime(h, m) {
  const hrEl = document.getElementById('modalActHoursInput');
  const minEl = document.getElementById('modalActMinutesInput');
  const secEl = document.getElementById('modalActSecondsInput');
  if (hrEl) hrEl.value = h > 0 ? h : '';
  if (minEl) minEl.value = m;
  if (secEl) secEl.value = 0;

  // همگام‌سازی زمان کرنومتر در صورت صفر بودن
  const sec = (h * 3600) + (m * 60);
  window.ActModalStopwatchState.elapsedTime = sec * 1000;
  updateActModalStopwatchDisplay();
}

function applyStopwatchTimeToModal() {
  let sec = 0;
  if (window.StopwatchState && window.StopwatchState.elapsedTime > 0) {
    sec = Math.round(window.StopwatchState.elapsedTime / 1000);
  } else {
    const h = parseInt(toEnglishDigits(document.getElementById('durationHoursInput')?.value || ''), 10) || 0;
    const m = parseInt(toEnglishDigits(document.getElementById('durationMinutesInput')?.value || ''), 10) || 0;
    const s = parseInt(toEnglishDigits(document.getElementById('durationSecondsInput')?.value || ''), 10) || 0;
    sec = (h * 3600) + (m * 60) + s;
  }
  if (sec <= 0) {
    showToast('زمان کرنومتر یا فرم اصلی هنوز خالی است', 'warning');
    return;
  }
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  setModalQuickTime(h, m);
  const secEl = document.getElementById('modalActSecondsInput');
  if (secEl) secEl.value = s;
  window.ActModalStopwatchState.elapsedTime = sec * 1000;
  updateActModalStopwatchDisplay();
  showToast('زمان از کرنومتر اصلی با موفقیت در فیلدها درج گردید', 'success');
}

function clearModalActivityTime() {
  const hrEl = document.getElementById('modalActHoursInput');
  const minEl = document.getElementById('modalActMinutesInput');
  const secEl = document.getElementById('modalActSecondsInput');
  if (hrEl) hrEl.value = '';
  if (minEl) minEl.value = '';
  if (secEl) secEl.value = 0;
  resetActivityModalStopwatch();
}

function saveActivityTimeFromModal() {
  const idInput = document.getElementById('modalTargetActivityId');
  const actId = idInput ? idInput.value : '';
  const activities = window.AppState.addedActivities || [];
  const act = activities.find(a => a.id === actId);
  if (!act) {
    showToast('فعالیت مورد نظر یافت نشد', 'error');
    closeActivityTimeModal();
    return;
  }

  // اگر کرنومتر در حال کار است، متوقف شود
  if (window.ActModalStopwatchState.isRunning) {
    toggleActivityModalStopwatch();
  }

  let totalSec = 0;
  let h = 0;
  let m = 0;
  let s = 0;
  let method = 'دستی';

  const isStopwatchTab = window.ActModalStopwatchState.activeTab === 'stopwatch';
  const swElapsedSec = Math.round((window.ActModalStopwatchState.elapsedTime || 0) / 1000);

  if (isStopwatchTab && swElapsedSec > 0) {
    totalSec = swElapsedSec;
    h = Math.floor(totalSec / 3600);
    m = Math.floor((totalSec % 3600) / 60);
    s = totalSec % 60;
    method = 'کرنومتر';
  } else {
    h = parseInt(toEnglishDigits(document.getElementById('modalActHoursInput')?.value || ''), 10) || 0;
    m = parseInt(toEnglishDigits(document.getElementById('modalActMinutesInput')?.value || ''), 10) || 0;
    s = parseInt(toEnglishDigits(document.getElementById('modalActSecondsInput')?.value || ''), 10) || 0;
    totalSec = (h * 3600) + (m * 60) + s;

    if (totalSec === 0 && swElapsedSec > 0) {
      totalSec = swElapsedSec;
      h = Math.floor(totalSec / 3600);
      m = Math.floor((totalSec % 3600) / 60);
      s = totalSec % 60;
      method = 'کرنومتر';
    } else {
      method = (act.durationMethod === 'کرنومتر' && swElapsedSec === totalSec) ? 'کرنومتر' : 'دستی';
    }
  }

  let formatted = '';
  let digital = '';
  if (totalSec > 0) {
    const parts = [];
    if (h > 0) parts.push(`${h} ساعت`);
    if (m > 0) parts.push(`${m} دقیقه`);
    if (s > 0) parts.push(`${s} ثانیه`);
    formatted = parts.join(' و ') || (s > 0 ? `${s} ثانیه` : `${m} دقیقه`);
    digital = h > 0 
      ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
      : `00:${String(m).padStart(2, '0')}`;
  }

  act.durationHours = h;
  act.durationMinutes = m;
  act.durationSeconds = s;
  act.durationTotalSeconds = totalSec;
  act.durationFormatted = formatted;
  act.durationDigital = digital;
  act.durationMethod = totalSec > 0 ? method : '';

  recalculateTotalActivitiesDuration();
  renderAddedActivitiesList();
  closeActivityTimeModal();

  showToast(totalSec > 0 
    ? `زمان «${formatted}» با روش «${method}» برای فعالیت «${act.type}» با موفقیت ذخیره شد.` 
    : `زمان فعالیت «${act.type}» پاکسازی شد.`, 
    totalSec > 0 ? 'success' : 'info'
  );
}

// انتشار سراسری در آبجکت window جهت اطمینان از دسترس‌پذیری در رویدادهای inline HTML
window.handleActivityChange = handleActivityChange;
window.addSelectedActivity = addSelectedActivity;
window.handleNewRebuildableInput = handleNewRebuildableInput;
window.applyTransferToWarehouse = applyTransferToWarehouse;
window.applyTransferToElectronicsLab = applyTransferToElectronicsLab;
window.applyTransferToRepairShop = applyTransferToRepairShop;
window.applyTransferPreset = applyTransferPreset;
window.clearWarehouseTransfer = clearWarehouseTransfer;
window.removeAddedActivity = removeAddedActivity;
window.renderAddedActivitiesList = renderAddedActivitiesList;
window.updateActivityTimeDirect = updateActivityTimeDirect;
window.setActivityQuickTimeDirect = setActivityQuickTimeDirect;
window.applyStopwatchToActivity = applyStopwatchToActivity;
window.startStopwatchForActivity = startStopwatchForActivity;
window.clearActivityTimeDirect = clearActivityTimeDirect;
window.setPendingActQuickTime = setPendingActQuickTime;
window.openActivityTimeModal = openActivityTimeModal;
window.closeActivityTimeModal = closeActivityTimeModal;
window.switchModalTimeTab = switchModalTimeTab;
window.updateActModalStopwatchDisplay = updateActModalStopwatchDisplay;
window.toggleActivityModalStopwatch = toggleActivityModalStopwatch;
window.resetActivityModalStopwatch = resetActivityModalStopwatch;
window.setModalQuickTime = setModalQuickTime;
window.applyStopwatchTimeToModal = applyStopwatchTimeToModal;
window.clearModalActivityTime = clearModalActivityTime;
window.saveActivityTimeFromModal = saveActivityTimeFromModal;
window.copyStopwatchToPendingActivity = copyStopwatchToPendingActivity;
window.recalculateTotalActivitiesDuration = recalculateTotalActivitiesDuration;
window.PendingStopwatchState = PendingStopwatchState;
window.switchPendingTimeTab = switchPendingTimeTab;
window.updatePendingStopwatchDisplay = updatePendingStopwatchDisplay;
window.togglePendingActivityStopwatch = togglePendingActivityStopwatch;
window.resetPendingActivityStopwatch = resetPendingActivityStopwatch;
window.saveManualPendingTime = saveManualPendingTime;
window.saveStopwatchPendingTime = saveStopwatchPendingTime;
window._realSwitchPendingTimeTab = switchPendingTimeTab;
window._realTogglePendingActivityStopwatch = togglePendingActivityStopwatch;
window._realResetPendingActivityStopwatch = resetPendingActivityStopwatch;
window._realUpdatePendingStopwatchDisplay = updatePendingStopwatchDisplay;
window._realSetPendingActQuickTime = setPendingActQuickTime;

// ==========================================
// ۵. مدیریت همکاران همراه (Dynamic Colleagues) با جستجو در بانک پرسنل اکسل
// ==========================================
function parsePersonnelFullName(rawName) {
  if (!rawName) return { firstName: '', lastName: '', fatherName: '', fullName: '' };

  let cleanName = String(rawName).replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();

  // تفکیک بر اساس کاما فارسی (،) یا کاما انگلیسی (,)
  const parts = cleanName.split(/[,،]+/).map(p => p.trim()).filter(Boolean);

  if (parts.length >= 3) {
    // قالب استاندارد دیتابیس پرسنل:
    // بخش اول: نام خانوادگی
    // بخش دوم: نام
    // بخش سوم: نام پدر
    // مثال دقیق دیتابیس: «ابوالقاسمی، احسان، حسین» => نام خانوادگی: ابوالقاسمی | نام: احسان | نام پدر: حسین
    const lastName = parts[0];
    const firstName = parts[1];
    const fatherName = parts.slice(2).join(' ');
    return {
      lastName,
      firstName,
      fatherName,
      fullName: `${firstName} ${lastName}`
    };
  } else if (parts.length === 2) {
    // در صورت وجود ۲ بخش: اول نام خانوادگی، دوم نام
    const lastName = parts[0];
    const firstName = parts[1];
    return {
      lastName,
      firstName,
      fatherName: '',
      fullName: `${firstName} ${lastName}`
    };
  } else {
    // در صورتی که کاما وجود نداشته باشد
    const words = cleanName.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return {
        firstName: words[0],
        lastName: words.slice(1).join(' '),
        fatherName: '',
        fullName: cleanName
      };
    }
    return {
      firstName: cleanName,
      lastName: '',
      fatherName: '',
      fullName: cleanName
    };
  }
}

function toEnglishDigits(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim();
}

window.toEnglishDigits = toEnglishDigits;

// مپ جامع پرسنل با تضمین دسترسی فوق‌سریع و بدون وقفه به کل ۷۵۲۷ رکورد
var masterPersonnelMap = window.masterPersonnelMap || new Map();
window.masterPersonnelMap = masterPersonnelMap;

function indexPersonnelRecords(records) {
  if (!records || !Array.isArray(records)) return;
  for (let i = 0; i < records.length; i++) {
    const p = records[i];
    if (!p || !p.code) continue;
    const clean = toEnglishDigits(p.code);
    if (!clean) continue;
    masterPersonnelMap.set(clean, p);
    const unpadded = clean.replace(/^0+/, '');
    if (unpadded) masterPersonnelMap.set(unpadded, p);
    const padded = clean.padStart(7, '0');
    masterPersonnelMap.set(padded, p);
    if (window.AppState && window.AppState.personnelMap) {
      window.AppState.personnelMap.set(clean, p);
      if (unpadded) window.AppState.personnelMap.set(unpadded, p);
      window.AppState.personnelMap.set(padded, p);
    }
  }
}

// ایندکس‌گذاری آنی در لحظه فراخوانی اسکریپت
if (typeof window !== 'undefined' && window.INITIAL_PERSONNEL_DATA && Array.isArray(window.INITIAL_PERSONNEL_DATA)) {
  indexPersonnelRecords(window.INITIAL_PERSONNEL_DATA);
}

function findPersonnelByCode(rawCode) {
  if (!rawCode) return null;
  const rawStr = String(rawCode).trim();
  const digitsOnly = toEnglishDigits(rawStr).replace(/\D/g, '');
  if (!digitsOnly) return null;

  const clean = digitsOnly;
  const padded = clean.padStart(7, '0');
  const unpadded = clean.replace(/^0+/, '');

  if (masterPersonnelMap.has(clean)) return masterPersonnelMap.get(clean);
  if (masterPersonnelMap.has(padded)) return masterPersonnelMap.get(padded);
  if (unpadded && masterPersonnelMap.has(unpadded)) return masterPersonnelMap.get(unpadded);

  return null;
}

function findPersonnelByCredentials(code, nationalId) {
  if (!code || !nationalId) return null;
  const cleanCode = toEnglishDigits(String(code)).replace(/\D/g, '');
  const cleanNId = toEnglishDigits(String(nationalId)).replace(/\D/g, '');
  
  if (!cleanCode || !cleanNId) return null;

  const codePadded = cleanCode.padStart(7, '0');
  const codeUnpadded = cleanCode.replace(/^0+/, '');
  const nidPadded = cleanNId.padStart(10, '0');
  const nidUnpadded = cleanNId.replace(/^0+/, '');

  const list = (window.AppState && Array.isArray(window.AppState.personnel) && window.AppState.personnel.length > 0)
    ? window.AppState.personnel
    : (window.INITIAL_PERSONNEL_DATA && Array.isArray(window.INITIAL_PERSONNEL_DATA) ? window.INITIAL_PERSONNEL_DATA : []);

  const match = list.find(p => {
    if (!p) return false;
    const pCodeRaw = toEnglishDigits(String(p.code || '')).replace(/\D/g, '');
    const pCodePadded = pCodeRaw.padStart(7, '0');
    const pCodeUnpadded = pCodeRaw.replace(/^0+/, '');

    const pNIdRaw = toEnglishDigits(String(p.nationalId || '')).replace(/\D/g, '');
    const pNIdPadded = pNIdRaw.padStart(10, '0');
    const pNIdUnpadded = pNIdRaw.replace(/^0+/, '');

    const isCodeMatch = (pCodeRaw === cleanCode || pCodePadded === codePadded || pCodeUnpadded === codeUnpadded);
    const isNIdMatch = (pNIdRaw === cleanNId || pNIdPadded === nidPadded || pNIdUnpadded === nidUnpadded);

    return isCodeMatch && isNIdMatch;
  });

  return match || null;
}
window.findPersonnelByCredentials = findPersonnelByCredentials;

function populatePersonnelDatalist() {
  const datalist = document.getElementById('personnelDatalist');
  if (datalist) datalist.innerHTML = '';
}

async function checkPersonnelCredentials() {
  const pidInput = document.getElementById('modalPersonnelId');
  const nidInput = document.getElementById('modalNationalId');
  const badge = document.getElementById('modalPersonnelMatchBadge');
  const pid = toEnglishDigits(pidInput?.value || '').replace(/\D/g, '');
  const nid = toEnglishDigits(nidInput?.value || '').replace(/\D/g, '');

  if (!pid || !nid) {
    if (badge) {
      badge.innerHTML = '<div class="p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold text-center">لطفاً هر دو فیلد شماره پرسنلی و کد ملی را وارد فرمایید.</div>';
    }
    return;
  }

  let match = null;
  let overrideDeniedMessage = '';
  const c = getCloudDB();
  const st = getCloudState();

  if (c && st.d1Connected && typeof c.verifyPersonnelOverride === 'function') {
    try {
      const ver = await c.verifyPersonnelOverride(pid, nid);
      if (ver && ver.found) {
        if (ver.deleted) {
          overrideDeniedMessage = '⚠️ این شماره پرسنلی در سامانه غیرفعال یا حذف شده است.';
        } else if (ver.matched === false) {
          overrideDeniedMessage = '⚠️ عدم تطبیق مشخصات! کد ملی با شماره پرسنلی در دیتابیس کلادفلر هم‌خوانی ندارد.';
        } else if (ver.matched && ver.record) {
          const parsedName = parsePersonnelFullName(ver.record.name || ver.record.code);
          match = {
            ...ver.record,
            firstName: parsedName.firstName || '',
            lastName: parsedName.lastName || '',
            name: parsedName.fullName || ver.record.name || ver.record.code,
          };
        }
      }
    } catch (err) {
      console.warn('Personnel D1 verify note:', err);
    }
  }

  if (!match && !overrideDeniedMessage) {
    match = findPersonnelByCredentials(pid, nid);
  }

  if (!match) {
    if (badge) {
      badge.innerHTML = `<div class="p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold text-center shadow-md animate-pulse">${overrideDeniedMessage || '⚠️ عدم تطبیق مشخصات! شماره پرسنلی یا کد ملی در دیتابیس یافت نشد.'}</div>`;
    }
    if (pidInput) pidInput.classList.add('border-rose-500');
    if (nidInput) nidInput.classList.add('border-rose-500');
    setTimeout(() => {
      if (pidInput) pidInput.classList.remove('border-rose-500');
      if (nidInput) nidInput.classList.remove('border-rose-500');
    }, 2500);
    return;
  }

  // در صورت تطبیق: بستن مودال و باز شدن صفحه اصلی با نمایش تمام مشخصات
  closeModal('personnelModal');
  if (typeof applyMatchedPersonnelToHome === 'function') {
    applyMatchedPersonnelToHome(match);
  }
}
window.checkPersonnelCredentials = checkPersonnelCredentials;


window.masterPersonnelMap = masterPersonnelMap;
window.indexPersonnelRecords = indexPersonnelRecords;
window.parsePersonnelFullName = parsePersonnelFullName;
window.populatePersonnelDatalist = populatePersonnelDatalist;


function handleColleagueInput(val) {
  const preview = document.getElementById('colleagueMatchPreview');
  if (!preview) return;
  const clean = (val || '').trim();
  if (!clean) {
    preview.innerHTML = '';
    return;
  }

  const match = findPersonnelByCode(clean);
  if (match) {
    preview.innerHTML = `<span class="inline-flex items-center gap-1.5 text-emerald-400 font-bold bg-emerald-950/60 border border-emerald-800/80 px-2 py-0.5 rounded-lg"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span><span>پرسنل شناسایی شد: <strong>${escapeHtml(match.name)}</strong> (کد: ${escapeHtml(match.code)})</span></span>`;
  } else {
    preview.innerHTML = `<span class="text-slate-400 text-[11px]">شماره در بانک پرسنل یافت نشد (در صورت فشردن «افزودن»، با همین شماره ثبت می‌شود).</span>`;
  }
}

function addColleague() {
  const input = document.getElementById('colleaguePersonnelInput');
  if (!input) return;
  const val = input.value.trim();
  if (!val) {
    showToast('لطفاً شماره پرسنلی همکار را وارد کنید', 'error');
    return;
  }

  const match = findPersonnelByCode(val);
  const code = match ? match.code : val;
  const name = match ? match.name : 'نامشخص';

  // بررسی تکراری بودن بر اساس شماره پرسنلی
  const isDuplicate = window.AppState.colleagues.some((c) => {
    const cCode = typeof c === 'object' && c !== null ? c.code : c;
    return String(cCode).trim() === String(code).trim();
  });

  if (isDuplicate) {
    showToast('این شماره پرسنلی قبلاً به لیست همکاران افزوده شده است', 'warning');
    return;
  }

  window.AppState.colleagues.push({ code, name });
  input.value = '';
  const preview = document.getElementById('colleagueMatchPreview');
  if (preview) preview.innerHTML = '';
  renderColleaguesList();
  showToast(`همکار «${name}» (شماره پرسنلی: ${code}) افزوده شد`, 'success');
}

function removeColleague(code) {
  window.AppState.colleagues = window.AppState.colleagues.filter((c) => {
    const cCode = typeof c === 'object' && c !== null ? c.code : c;
    return String(cCode) !== String(code);
  });
  renderColleaguesList();
}

function renderColleaguesList() {
  const container = document.getElementById('colleaguesListContainer');
  if (!container) return;
  container.innerHTML = '';
  if (!window.AppState.colleagues || window.AppState.colleagues.length === 0) {
    container.innerHTML = '<span class="text-xs text-slate-400">همکاری ثبت نشده است.</span>';
    return;
  }

  window.AppState.colleagues.forEach((item) => {
    const code = typeof item === 'object' && item !== null ? item.code : item;
    const name = typeof item === 'object' && item !== null ? item.name : '';

    const badge = document.createElement('div');
    badge.className = 'inline-flex flex-wrap max-w-full items-center gap-2 bg-slate-800/90 border border-slate-700 hover:border-amber-500/50 text-slate-100 px-3 py-1.5 rounded-xl text-xs shadow transition';
    badge.innerHTML = `
      <div class="flex flex-wrap items-center gap-1.5 min-w-0">
        <span class="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399] shrink-0"></span>
        ${name && name !== 'نامشخص' ? `<span class="font-bold text-amber-300 font-sans whitespace-normal break-words">${escapeHtml(name)}</span>` : ''}
        <span class="font-mono text-slate-300 text-[11px] bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800 break-all">${escapeHtml(code)}</span>
      </div>
      <button type="button" onclick="removeColleague('${escapeHtml(code)}')" class="text-slate-400 hover:text-red-400 transition p-0.5 mr-0.5 shrink-0" title="حذف همکار">
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
      </button>
    `;
    container.appendChild(badge);
  });
}

// تنظیم و ایندکس‌گذاری ساختار پرسنل در حافظه
function initPersonnelState(records) {
  if (!records || !Array.isArray(records)) return;
  window.AppState.personnel = records;
  if (!window.AppState.personnelMap) {
    window.AppState.personnelMap = new Map();
  }
  indexPersonnelRecords(records);

  const totalBadge = document.getElementById('personnelTotalBadge');
  if (totalBadge) {
    totalBadge.textContent = `${records.length.toLocaleString('fa-IR')} پرسنل`;
  }
}

// مقداردهی اولیه همگام و آنی در بدو اجرای فایل بدون هیچ‌گونه تاخیر یا پیش‌شرط
if (typeof window !== 'undefined' && window.INITIAL_PERSONNEL_DATA && Array.isArray(window.INITIAL_PERSONNEL_DATA) && window.INITIAL_PERSONNEL_DATA.length > 0) {
  initPersonnelState(window.INITIAL_PERSONNEL_DATA);
}

// بارگذاری بانک اطلاعات پرسنل (از فایل استاندارد + تغییرات متمرکز روی سرور مرکزی)
async function loadPersonnelData() {
  try {
    let masterList = (typeof window !== 'undefined' && window.INITIAL_PERSONNEL_DATA && Array.isArray(window.INITIAL_PERSONNEL_DATA))
      ? window.INITIAL_PERSONNEL_DATA
      : [];

    if (masterList.length === 0) {
      try {
        const res = await fetch('/personnel-data.json');
        if (res.ok) {
          masterList = await res.json();
          if (masterList && masterList.length > 0) {
            window.INITIAL_PERSONNEL_DATA = masterList;
          }
        }
      } catch (fetchErr) {
        console.warn('Fetch personnel-data.json failed:', fetchErr);
      }
    }

    if (masterList.length > 0) {
      applyPersonnelOverrides();
    }

    // در صورتی که جدول پرسنل در DOM فعال باشد، به‌روزرسانی شود
    const tbody = document.getElementById('personnelTableBody');
    if (tbody) {
      renderPersonnelTable();
    }
  } catch (err) {
    console.error('Error loading personnel data:', err);
  }
}

// ==========================================
// ۶. دریافت و ثبت خودکار موقعیت مکانی (GPS) با بروزرسانی هر ۱۰ ثانیه
// ==========================================
var gpsAutoUpdateInterval = null;
var gpsWatchId = null;

function applyGpsPosition(position) {
  if (!position || !position.coords) return;
  const lat = position.coords.latitude.toFixed(6);
  const lng = position.coords.longitude.toFixed(6);
  const accuracy = Math.round(position.coords.accuracy);
  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

  window.AppState.currentLocation = { 
    lat, 
    lng, 
    accuracy, 
    timestamp: now.toISOString(),
    updatedAt: timeStr 
  };

  const statusEl = document.getElementById('gpsStatusText');
  const coordsEl = document.getElementById('gpsCoordsText');
  const indicator = document.getElementById('gpsIndicator');
  const mapBtn = document.getElementById('viewOnMapBtn');

  if (statusEl) {
    statusEl.innerHTML = `<span class="inline-block w-2 h-2 rounded-full bg-emerald-400"></span><span class="text-emerald-300 font-bold">موقعیت خودکار قفل شد</span> • ساعت <span class="font-mono">${timeStr}</span> (دقت: ±${accuracy} متر)`;
  }
  if (coordsEl) {
    coordsEl.textContent = `عرض: ${lat} | طول: ${lng}`;
  }
  if (indicator) {
    indicator.className = 'w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]';
  }
  if (mapBtn) {
    mapBtn.classList.remove('hidden');
    mapBtn.onclick = () => window.open(`https://www.google.com/maps?q=${lat},${lng}`, '_blank');
  }
}

function updateGPSLocation(isManual = false) {
  const statusEl = document.getElementById('gpsStatusText');
  const indicator = document.getElementById('gpsIndicator');

  if (!navigator.geolocation) {
    if (statusEl) statusEl.textContent = 'دستگاه شما از GPS پشتیبانی نمی‌کند';
    if (indicator) indicator.className = 'w-2 h-2 rounded-full bg-red-500';
    return;
  }

  if (isManual && !window.AppState.currentLocation?.lat) {
    if (statusEl) statusEl.textContent = 'در حال دریافت خودکار مختصات دقیق...';
    if (indicator) indicator.className = 'w-2 h-2 rounded-full bg-amber-400 animate-ping';
  }

  navigator.geolocation.getCurrentPosition(
    (position) => {
      applyGpsPosition(position);
    },
    (err) => {
      console.warn('Geolocation update note:', err);
      if (!window.AppState.currentLocation?.lat) {
        if (statusEl) statusEl.textContent = 'در حال مکان‌یابی خودکار ماهواره‌ای (دستور دسترسی مکان را در مرورگر تأیید نمایید)...';
        if (indicator) indicator.className = 'w-2 h-2 rounded-full bg-amber-500 animate-pulse';
      }
    },
    { enableHighAccuracy: true, timeout: 9000, maximumAge: 4000 }
  );
}

function startAutoGPS() {
  // ۱. دریافت بلافاصله در ابتدای باز شدن برنامه
  updateGPSLocation(true);

  // ۲. گوش‌به‌زنگ بودن سنسور GPS دستگاه برای دریافت فوری کوچک‌ترین جابجایی
  if (navigator.geolocation && navigator.geolocation.watchPosition) {
    try {
      if (gpsWatchId !== null) {
        navigator.geolocation.clearWatch(gpsWatchId);
      }
      gpsWatchId = navigator.geolocation.watchPosition(
        (pos) => applyGpsPosition(pos),
        (err) => console.warn('GPS watchPosition note:', err),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
      );
    } catch (e) {
      console.warn('GPS watch error:', e);
    }
  }

  // ۳. حلقه منظم بروزرسانی خودکار هر ۱۰ ثانیه (دقیقاً بر اساس درخواست کاربر)
  if (gpsAutoUpdateInterval) {
    clearInterval(gpsAutoUpdateInterval);
  }
  gpsAutoUpdateInterval = setInterval(() => {
    updateGPSLocation(false);
  }, 10000);
}

// ==========================================
// ۷. مدیریت دوربین و عکس‌برداری صنعتی (پشتیبانی از چندین عکس همزمان)
// ==========================================
function setupCameraInput() {
  const fileInput = document.getElementById('cameraFileInput');
  if (!fileInput) return;

  fileInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    if (!window.AppState.capturedImages) {
      window.AppState.capturedImages = [];
    }

    showToast(`در حال پردازش و برچسب‌گذاری ${files.length} تصویر...`, 'info');

    for (const file of files) {
      try {
        const dataUrl = await processAndWatermarkImage(file);
        window.AppState.capturedImages.push(dataUrl);
      } catch (err) {
        console.error('Error processing photo:', err);
      }
    }

    if (window.AppState.capturedImages.length > 0) {
      window.AppState.capturedImageBase64 = window.AppState.capturedImages[0];
    }

    fileInput.value = ''; // ریست برای امکان انتخاب/ثبت عکس‌های بیشتر
    renderImagePreview();
    showToast(`تعداد کل عکس‌های الحاق‌شده: ${window.AppState.capturedImages.length} تصویر`, 'success');
  });
}

function processAndWatermarkImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (event) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 960;
        const MAX_HEIGHT = 960;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height = Math.round(height * (MAX_WIDTH / width));
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width = Math.round(width * (MAX_HEIGHT / height));
            height = MAX_HEIGHT;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // درج نوار رسمی و مُهر تاریخ و زمان شمسی
        ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
        ctx.fillRect(0, height - 38, width, 38);
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
        ctx.direction = 'rtl';
        const jalali = getFormattedJalali();
        const stampText = `مدیریت اتوماسیون و ارتباطات | ${jalali.fullPersian}`;
        ctx.fillText(stampText, width - 16, height - 13);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        resolve(dataUrl);
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function renderImagePreview() {
  const galleryContainer = document.getElementById('photosGalleryContainer');
  const photosGrid = document.getElementById('photosGrid');
  const uploadPlaceholder = document.getElementById('cameraUploadPlaceholder');
  const countBadge = document.getElementById('photosCountBadge');

  const previewContainer = document.getElementById('cameraPreviewContainer');
  const previewImg = document.getElementById('cameraPreviewImg');

  const images = window.AppState.capturedImages || [];
  if (images.length === 0 && window.AppState.capturedImageBase64) {
    images.push(window.AppState.capturedImageBase64);
    window.AppState.capturedImages = images;
  }

  if (countBadge) {
    if (images.length > 0) {
      countBadge.textContent = `${images.length} تصویر الحاق‌شده`;
      countBadge.classList.remove('hidden');
    } else {
      countBadge.classList.add('hidden');
    }
  }

  if (images.length > 0) {
    if (galleryContainer) galleryContainer.classList.remove('hidden');
    if (uploadPlaceholder) uploadPlaceholder.classList.add('hidden');

    if (photosGrid) {
      photosGrid.innerHTML = '';
      images.forEach((dataUrl, idx) => {
        const photoCard = document.createElement('div');
        photoCard.className = 'group relative rounded-xl overflow-hidden border border-slate-700 bg-slate-950 shadow-md hover:border-amber-500/80 transition aspect-square';
        photoCard.innerHTML = `
          <img src="${dataUrl}" alt="عکس ${idx + 1}" class="w-full h-full object-cover cursor-pointer group-hover:scale-105 transition duration-300" onclick="openPhotoViewerModal('${idx}')">
          <div class="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition pointer-events-none flex items-center justify-center">
            <span class="p-2 bg-slate-900/80 rounded-full text-amber-400 shadow">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
            </span>
          </div>
          <div class="absolute top-2 right-2">
            <span class="px-2 py-0.5 rounded-md bg-slate-900/85 backdrop-blur-sm text-[10px] font-mono font-bold text-amber-300 border border-slate-700/80 shadow">
              #${idx + 1}
            </span>
          </div>
          <div class="absolute bottom-1.5 left-1.5 right-1.5 flex justify-between items-center">
            <button type="button" onclick="openPhotoViewerModal('${idx}')" class="px-2 py-0.5 bg-slate-900/85 hover:bg-slate-800 text-[11px] font-bold text-slate-200 rounded-md border border-slate-700 transition" title="بزرگ‌نمایی">
              مشاهده
            </button>
            <button type="button" onclick="removeSinglePhoto(${idx})" class="p-1 bg-red-950/90 hover:bg-red-900 text-red-300 rounded-md border border-red-800 transition" title="حذف این عکس">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </div>
        `;
        photosGrid.appendChild(photoCard);
      });
    }

    // سازگاری با عناصر قدیمی
    if (previewContainer) previewContainer.classList.remove('hidden');
    if (previewImg) previewImg.src = images[0];
  } else {
    if (galleryContainer) galleryContainer.classList.add('hidden');
    if (uploadPlaceholder) uploadPlaceholder.classList.remove('hidden');
    if (photosGrid) photosGrid.innerHTML = '';
    if (previewContainer) previewContainer.classList.add('hidden');
    if (previewImg) previewImg.src = '';
  }
}

function removeSinglePhoto(index) {
  if (!window.AppState.capturedImages) return;
  window.AppState.capturedImages.splice(index, 1);
  window.AppState.capturedImageBase64 = window.AppState.capturedImages.length > 0 ? window.AppState.capturedImages[0] : null;
  renderImagePreview();
  showToast('عکس مورد نظر حذف شد', 'info');
}

function removeAllCapturedPhotos() {
  window.AppState.capturedImages = [];
  window.AppState.capturedImageBase64 = null;
  const fileInput = document.getElementById('cameraFileInput');
  if (fileInput) fileInput.value = '';
  renderImagePreview();
  showToast('تمام عکس‌های الحاق‌شده حذف شدند', 'info');
}

function removeCapturedImage() {
  removeAllCapturedPhotos();
}

const _pv = {
  scale: 1,
  minScale: 0.5,
  maxScale: 8,
  tx: 0,
  ty: 0,
  mode: 'zoom-in', // 'zoom-in' | 'zoom-out' | 'hand'
  gallery: [],
  galleryIndex: 0,
  pointer: {
    dragging: false,
    hasMoved: false,
    button: 0,
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
  },
  touch: {
    mode: null,
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    hasMoved: false,
    lastTapTime: 0,
    lastTapX: 0,
    lastTapY: 0,
    pinchDist: 0,
    pinchScale: 1,
    pinchMidX: 0,
    pinchMidY: 0,
    pinchTx: 0,
    pinchTy: 0,
  },
};

let _pvFocalRingTimer = null;

function clampPhotoViewerTranslation(tx, ty, scale) {
  const container = document.getElementById('photoViewerScrollContainer');
  const img = document.getElementById('photoViewerImg');
  if (!container || !img) return { tx: 0, ty: 0 };

  const vw = container.clientWidth || 0;
  const vh = container.clientHeight || 0;
  const baseW = img.offsetWidth || 0;
  const baseH = img.offsetHeight || 0;
  if (vw <= 0 || vh <= 0 || baseW <= 0 || baseH <= 0 || scale <= 1.001) {
    return { tx: 0, ty: 0 };
  }

  const scaledW = baseW * scale;
  const scaledH = baseH * scale;
  const maxTx = scaledW > vw ? (scaledW - vw) / 2 + 24 : 0;
  const maxTy = scaledH > vh ? (scaledH - vh) / 2 + 24 : 0;

  return {
    tx: Math.max(-maxTx, Math.min(maxTx, tx)),
    ty: Math.max(-maxTy, Math.min(maxTy, ty)),
  };
}

function showPhotoViewerFocalRing(relX, relY) {
  const ring = document.getElementById('photoViewerFocalRing');
  if (!ring) return;
  ring.style.left = `${relX}px`;
  ring.style.top = `${relY}px`;
  ring.classList.remove('hidden', 'pv-focal-animate');
  void ring.offsetWidth;
  ring.classList.add('pv-focal-animate');
  if (_pvFocalRingTimer) clearTimeout(_pvFocalRingTimer);
  _pvFocalRingTimer = setTimeout(() => {
    ring.classList.add('hidden');
    ring.classList.remove('pv-focal-animate');
  }, 440);
}

function applyPhotoViewerTransform(immediate = false) {
  const img = document.getElementById('photoViewerImg');
  const indicator = document.getElementById('photoViewerZoomIndicator');
  if (img) {
    img.classList.toggle('pv-dragging', Boolean(immediate));
    img.classList.toggle('pv-smooth-zoom', !immediate);
    img.style.transform = `translate3d(${_pv.tx}px, ${_pv.ty}px, 0) scale(${_pv.scale})`;
  }
  if (indicator) {
    indicator.textContent = `${Math.round(_pv.scale * 100)}%`;
  }
}

function updatePhotoViewerZoomDisplay() {
  const clamped = clampPhotoViewerTranslation(_pv.tx, _pv.ty, _pv.scale);
  _pv.tx = clamped.tx;
  _pv.ty = clamped.ty;
  applyPhotoViewerTransform(false);
}

function zoomPhotoViewerAtPoint(nextScale, clientX = null, clientY = null, showRing = false, immediate = false) {
  const container = document.getElementById('photoViewerScrollContainer');
  const clampedScale = Math.max(_pv.minScale, Math.min(_pv.maxScale, nextScale));
  if (!container) {
    _pv.scale = clampedScale;
    applyPhotoViewerTransform(immediate);
    return;
  }

  const cRect = container.getBoundingClientRect();
  const cCx = cRect.left + cRect.width / 2;
  const cCy = cRect.top + cRect.height / 2;
  const targetX = clientX !== null ? clientX : cCx;
  const targetY = clientY !== null ? clientY : cCy;

  const dx = targetX - cCx;
  const dy = targetY - cCy;
  const oldScale = _pv.scale || 1;

  const rawTx = dx - ((dx - _pv.tx) / oldScale) * clampedScale;
  const rawTy = dy - ((dy - _pv.ty) / oldScale) * clampedScale;
  const clamped = clampPhotoViewerTranslation(rawTx, rawTy, clampedScale);

  _pv.scale = clampedScale;
  _pv.tx = clamped.tx;
  _pv.ty = clamped.ty;
  applyPhotoViewerTransform(immediate);

  if (showRing && cRect.width > 0 && cRect.height > 0) {
    showPhotoViewerFocalRing(targetX - cRect.left, targetY - cRect.top);
  }
}

function setPhotoViewerMode(mode) {
  const validMode = (mode === 'zoom-out' || mode === 'hand') ? mode : 'zoom-in';
  _pv.mode = validMode;

  const btnMap = {
    'zoom-in': document.getElementById('pvBtnZoomIn'),
    'zoom-out': document.getElementById('pvBtnZoomOut'),
    'hand': document.getElementById('pvBtnHand'),
  };
  Object.keys(btnMap).forEach((key) => {
    const btn = btnMap[key];
    if (!btn) return;
    const active = key === validMode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const container = document.getElementById('photoViewerScrollContainer');
  if (container) {
    container.classList.remove('pv-cursor-zoom-in', 'pv-cursor-zoom-out', 'pv-cursor-hand', 'pv-cursor-grabbing');
    if (validMode === 'zoom-in') container.classList.add('pv-cursor-zoom-in');
    else if (validMode === 'zoom-out') container.classList.add('pv-cursor-zoom-out');
    else container.classList.add('pv-cursor-hand');
  }
}

function zoomInPhotoViewer() {
  const nextScale = Math.min(_pv.maxScale, _pv.scale < 1 ? 1 : _pv.scale * 1.35);
  zoomPhotoViewerAtPoint(nextScale, null, null, false, false);
}

function zoomOutPhotoViewer() {
  const nextScale = Math.max(_pv.minScale, _pv.scale / 1.35);
  zoomPhotoViewerAtPoint(nextScale, null, null, false, false);
}

function resetPhotoZoom() {
  _pv.scale = 1;
  _pv.tx = 0;
  _pv.ty = 0;
  applyPhotoViewerTransform(false);
}

function ensurePhotoViewerEventsBound() {
  const container = document.getElementById('photoViewerScrollContainer');
  if (!container || container.dataset.pvBound === '1') return;
  container.dataset.pvBound = '1';

  container.addEventListener('mousedown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    _pv.pointer.dragging = true;
    _pv.pointer.hasMoved = false;
    _pv.pointer.button = e.button;
    _pv.pointer.startX = e.clientX;
    _pv.pointer.startY = e.clientY;
    _pv.pointer.startTx = _pv.tx;
    _pv.pointer.startTy = _pv.ty;
    if (_pv.mode === 'hand' || e.button === 1) {
      container.classList.add('pv-cursor-grabbing');
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (!_pv.pointer.dragging) return;
    const dx = e.clientX - _pv.pointer.startX;
    const dy = e.clientY - _pv.pointer.startY;
    if (!_pv.pointer.hasMoved && Math.hypot(dx, dy) >= 6) {
      _pv.pointer.hasMoved = true;
      container.classList.add('pv-cursor-grabbing');
    }
    if (_pv.pointer.hasMoved || _pv.mode === 'hand' || _pv.pointer.button === 1) {
      const clamped = clampPhotoViewerTranslation(_pv.pointer.startTx + dx, _pv.pointer.startTy + dy, _pv.scale);
      _pv.tx = clamped.tx;
      _pv.ty = clamped.ty;
      applyPhotoViewerTransform(true);
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (!_pv.pointer.dragging) return;
    const wasMoved = _pv.pointer.hasMoved;
    const btn = _pv.pointer.button;
    _pv.pointer.dragging = false;
    _pv.pointer.hasMoved = false;
    container.classList.remove('pv-cursor-grabbing');
    applyPhotoViewerTransform(false);

    if (!wasMoved && btn === 0 && container.contains(e.target)) {
      if (_pv.mode === 'zoom-in') {
        zoomPhotoViewerAtPoint(Math.min(_pv.maxScale, _pv.scale * 1.45), e.clientX, e.clientY, true, false);
      } else if (_pv.mode === 'zoom-out') {
        zoomPhotoViewerAtPoint(Math.max(_pv.minScale, _pv.scale / 1.45), e.clientX, e.clientY, true, false);
      }
    }
  });

  container.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : (1 / 1.18);
    zoomPhotoViewerAtPoint(_pv.scale * factor, e.clientX, e.clientY, false, true);
  }, { passive: false });

  container.addEventListener('touchstart', (e) => {
    if (e.cancelable) e.preventDefault();
    if (e.touches.length === 2) {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      _pv.touch.mode = 'pinch';
      _pv.touch.hasMoved = true;
      _pv.touch.pinchDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
      _pv.touch.pinchMidX = (t0.clientX + t1.clientX) / 2;
      _pv.touch.pinchMidY = (t0.clientY + t1.clientY) / 2;
      _pv.touch.pinchScale = _pv.scale;
      _pv.touch.pinchTx = _pv.tx;
      _pv.touch.pinchTy = _pv.ty;
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      _pv.touch.mode = 'pan';
      _pv.touch.startX = t.clientX;
      _pv.touch.startY = t.clientY;
      _pv.touch.startTx = _pv.tx;
      _pv.touch.startTy = _pv.ty;
      _pv.touch.hasMoved = false;
    }
  }, { passive: false });

  container.addEventListener('touchmove', (e) => {
    if (e.cancelable) e.preventDefault();
    if (e.touches.length === 2) {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const curDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
      const curMidX = (t0.clientX + t1.clientX) / 2;
      const curMidY = (t0.clientY + t1.clientY) / 2;
      const nextScale = Math.max(
        _pv.minScale,
        Math.min(_pv.maxScale, _pv.touch.pinchScale * (curDist / (_pv.touch.pinchDist || 1)))
      );

      const cRect = container.getBoundingClientRect();
      const cCx = cRect.left + cRect.width / 2;
      const cCy = cRect.top + cRect.height / 2;
      const prevDx = _pv.touch.pinchMidX - cCx;
      const prevDy = _pv.touch.pinchMidY - cCy;
      const curDx = curMidX - cCx;
      const curDy = curMidY - cCy;

      const rawTx = curDx - ((prevDx - _pv.touch.pinchTx) / (_pv.touch.pinchScale || 1)) * nextScale;
      const rawTy = curDy - ((prevDy - _pv.touch.pinchTy) / (_pv.touch.pinchScale || 1)) * nextScale;
      const clamped = clampPhotoViewerTranslation(rawTx, rawTy, nextScale);

      _pv.scale = nextScale;
      _pv.tx = clamped.tx;
      _pv.ty = clamped.ty;
      applyPhotoViewerTransform(true);
    } else if (e.touches.length === 1 && _pv.touch.mode === 'pan') {
      const t = e.touches[0];
      const dx = t.clientX - _pv.touch.startX;
      const dy = t.clientY - _pv.touch.startY;
      if (!_pv.touch.hasMoved && Math.hypot(dx, dy) >= 6) {
        _pv.touch.hasMoved = true;
      }
      if (_pv.touch.hasMoved) {
        const clamped = clampPhotoViewerTranslation(_pv.touch.startTx + dx, _pv.touch.startTy + dy, _pv.scale);
        _pv.tx = clamped.tx;
        _pv.ty = clamped.ty;
        applyPhotoViewerTransform(true);
      }
    }
  }, { passive: false });

  const handleTouchEndOrCancel = (e) => {
    if (e.touches.length === 1 && _pv.touch.mode === 'pinch') {
      _pv.touch.mode = 'pan';
      _pv.touch.startX = e.touches[0].clientX;
      _pv.touch.startY = e.touches[0].clientY;
      _pv.touch.startTx = _pv.tx;
      _pv.touch.startTy = _pv.ty;
      _pv.touch.hasMoved = true;
      return;
    }

    if (e.touches.length === 0) {
      const wasTap = _pv.touch.mode === 'pan' && !_pv.touch.hasMoved;
      const tapX = _pv.touch.startX;
      const tapY = _pv.touch.startY;
      _pv.touch.mode = null;
      _pv.touch.hasMoved = false;
      applyPhotoViewerTransform(false);

      if (wasTap) {
        if (_pv.mode === 'zoom-in') {
          zoomPhotoViewerAtPoint(Math.min(_pv.maxScale, _pv.scale * 1.45), tapX, tapY, true, false);
        } else if (_pv.mode === 'zoom-out') {
          zoomPhotoViewerAtPoint(Math.max(_pv.minScale, _pv.scale / 1.45), tapX, tapY, true, false);
        } else {
          const now = Date.now();
          if (now - _pv.touch.lastTapTime < 320 && Math.hypot(tapX - _pv.touch.lastTapX, tapY - _pv.touch.lastTapY) < 42) {
            if (_pv.scale > 1.05) {
              resetPhotoZoom();
            } else {
              zoomPhotoViewerAtPoint(2.4, tapX, tapY, true, false);
            }
            _pv.touch.lastTapTime = 0;
          } else {
            _pv.touch.lastTapTime = now;
            _pv.touch.lastTapX = tapX;
            _pv.touch.lastTapY = tapY;
          }
        }
      }
    }
  };

  container.addEventListener('touchend', handleTouchEndOrCancel, { passive: false });
  container.addEventListener('touchcancel', handleTouchEndOrCancel, { passive: false });
}

function updatePhotoViewerGalleryUi() {
  const prevNext = document.getElementById('photoViewerPrevNext');
  if (prevNext) {
    if (_pv.gallery.length > 1) {
      prevNext.classList.remove('hidden');
      prevNext.classList.add('flex');
    } else {
      prevNext.classList.add('hidden');
      prevNext.classList.remove('flex');
    }
  }
}

function showPhotoViewerGalleryIndex(newIdx) {
  if (!_pv.gallery || _pv.gallery.length === 0) return;
  const total = _pv.gallery.length;
  const idx = ((newIdx % total) + total) % total;
  _pv.galleryIndex = idx;
  const img = document.getElementById('photoViewerImg');
  const info = document.getElementById('photoViewerInfo');
  if (img) {
    img.src = _pv.gallery[idx] || '';
  }
  if (info) {
    info.textContent = total > 1
      ? `تصویر شماره ${idx + 1} از ${total}`
      : 'تصویر تجهیز و محیط کار';
  }
  resetPhotoZoom();
  updatePhotoViewerGalleryUi();
}

function prevPhotoViewerImage() {
  showPhotoViewerGalleryIndex(_pv.galleryIndex - 1);
}

function nextPhotoViewerImage() {
  showPhotoViewerGalleryIndex(_pv.galleryIndex + 1);
}

function downloadCurrentViewerPhoto() {
  const img = document.getElementById('photoViewerImg');
  if (!img || !img.src) {
    showToast('تصویری جهت دانلود وجود ندارد', 'warning');
    return;
  }
  const link = document.createElement('a');
  link.href = img.src;
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  link.download = `equipment_photo_${timestamp}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  showToast('تصویر با موفقیت دانلود شد', 'success');
}

function openPhotoViewerModal(target, photoIdx = null) {
  let src = '';
  let indexStr = '';
  let gallery = [];
  let galleryIdx = 0;

  if (typeof target === 'number' || (!isNaN(target) && typeof target === 'string' && !target.startsWith('data:') && !target.startsWith('http') && !target.startsWith('/'))) {
    const idx = parseInt(target, 10);
    const images = window.AppState.capturedImages || [];
    gallery = images.slice();
    galleryIdx = Math.max(0, Math.min(images.length - 1, idx));
    src = images[galleryIdx] || '';
    indexStr = images.length > 1 ? `تصویر شماره ${galleryIdx + 1} از ${images.length}` : 'تصویر تجهیز و محیط کار';
  } else {
    src = target;
    const detailPhotos = Array.isArray(window._currentDetailPhotos) ? window._currentDetailPhotos : [];
    if (detailPhotos.length > 0 && typeof photoIdx === 'number' && detailPhotos[photoIdx]) {
      gallery = detailPhotos.slice();
      galleryIdx = photoIdx;
      indexStr = detailPhotos.length > 1
        ? `تصویر شماره ${photoIdx + 1} از ${detailPhotos.length}`
        : 'تصویر تجهیز و محیط کار';
    } else {
      gallery = src ? [src] : [];
      galleryIdx = 0;
      indexStr = typeof photoIdx === 'number'
        ? `تصویر شماره ${photoIdx + 1}`
        : 'تصویر تجهیز و محیط کار';
    }
  }

  const modal = document.getElementById('photoViewerModal');
  const img = document.getElementById('photoViewerImg');
  const info = document.getElementById('photoViewerInfo');

  if (modal && img && src) {
    ensurePhotoViewerEventsBound();
    _pv.gallery = gallery;
    _pv.galleryIndex = galleryIdx;
    img.src = src;
    resetPhotoZoom();
    setPhotoViewerMode('zoom-in');
    updatePhotoViewerGalleryUi();
    if (info) info.textContent = indexStr;
    modal.classList.remove('hidden');
  }
}

function closePhotoViewerModal() {
  const modal = document.getElementById('photoViewerModal');
  const img = document.getElementById('photoViewerImg');
  if (modal) modal.classList.add('hidden');
  if (img) img.src = '';
  _pv.pointer.dragging = false;
  _pv.touch.mode = null;
  _pv.gallery = [];
  _pv.galleryIndex = 0;
  resetPhotoZoom();
}

// انتشار سراسری توابع مدیریت عکس‌ها در window
window.renderImagePreview = renderImagePreview;
window.removeSinglePhoto = removeSinglePhoto;
window.removeAllCapturedPhotos = removeAllCapturedPhotos;
window.removeCapturedImage = removeCapturedImage;
window.openPhotoViewerModal = openPhotoViewerModal;
window.closePhotoViewerModal = closePhotoViewerModal;
window.zoomInPhotoViewer = zoomInPhotoViewer;
window.zoomOutPhotoViewer = zoomOutPhotoViewer;
window.resetPhotoZoom = resetPhotoZoom;
window.setPhotoViewerMode = setPhotoViewerMode;
window.prevPhotoViewerImage = prevPhotoViewerImage;
window.nextPhotoViewerImage = nextPhotoViewerImage;
window.downloadCurrentViewerPhoto = downloadCurrentViewerPhoto;

// ==========================================
// ۸. اسکن بارکد و QR Code
// ==========================================
function openQrScannerModal(targetFieldId) {
  window.AppState.selectedQrTargetField = targetFieldId || 'asettInput';
  const modal = document.getElementById('qrScannerModal');
  const title = document.getElementById('qrModalTitle');
  if (title) {
    if (targetFieldId === 'rebuildable' || targetFieldId === 'rebuildableSelect') {
      title.textContent = 'اسکن بارکد / QR کد قطعه (Rebuildable ID)';
    } else if (targetFieldId === 'newRebuildableInput') {
      title.textContent = 'اسکن بارکد / QR کد ASSET ID جدید';
    } else {
      title.textContent = 'اسکن بارکد / QR کد تجهیز (ASETT ID)';
    }
  }
  if (modal) modal.classList.remove('hidden');
  startQrVideoScan();
}

function closeQrScannerModal() {
  stopQrVideoScan();
  const modal = document.getElementById('qrScannerModal');
  if (modal) modal.classList.add('hidden');
  window.AppState.selectedQrTargetField = null;
}

async function startQrVideoScan() {
  const video = document.getElementById('qrVideo');
  const status = document.getElementById('qrScannerStatus');
  if (!video) return;

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } }
    });
    window.AppState.activeCameraStream = stream;
    video.srcObject = stream;
    video.setAttribute('playsinline', 'true');
    await video.play();

    if (status) status.textContent = 'دوربین فعال است؛ لطفاً بارکد را مقابل کادر نگاه دارید...';

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let isBarcodeDetectorSupported = 'BarcodeDetector' in window;
    let detector = null;
    if (isBarcodeDetectorSupported) {
      try {
        detector = new BarcodeDetector({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'data_matrix'] });
      } catch (e) {
        detector = null;
      }
    }

    let isScanning = true;
    const scanLoop = async () => {
      if (!window.AppState.activeCameraStream || !isScanning) return;

      if (video.readyState === video.HAVE_ENOUGH_DATA) {
        // ۱. تلاش با BarcodeDetector محلی
        if (detector) {
          try {
            const barcodes = await detector.detect(video);
            if (barcodes.length > 0 && barcodes[0].rawValue) {
              isScanning = false;
              handleQrCodeDetected(barcodes[0].rawValue);
              return;
            }
          } catch (e) {}
        }

        // ۲. اسکن با موتور فوق‌سریع jsQR
        if (window.jsQR && isScanning) {
          try {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const qrResult = window.jsQR(imgData.data, imgData.width, imgData.height, {
              inversionAttempts: 'attemptBoth'
            });
            if (qrResult && qrResult.data) {
              isScanning = false;
              handleQrCodeDetected(qrResult.data);
              return;
            }
          } catch (err) {}
        }
      }

      requestAnimationFrame(scanLoop);
    };

    requestAnimationFrame(scanLoop);
  } catch (err) {
    console.warn('Camera stream error:', err);
    if (status) status.textContent = 'امکان دسترسی به دوربین وجود ندارد. لطفاً مجوز دسترسی به دوربین را در مرورگر تایید کنید.';
  }
}

function stopQrVideoScan() {
  if (window.AppState.activeCameraStream) {
    window.AppState.activeCameraStream.getTracks().forEach((t) => t.stop());
    window.AppState.activeCameraStream = null;
  }
}

async function handleRebuildableQrCodeDetected(cleanCode) {
  if (!cleanCode) return;
  const select = document.getElementById('rebuildableSelect');
  const dropBtn = document.getElementById('rebuildableDropdownBtn');
  const clearBtn = document.getElementById('clearRebuildableSelectBtn');
  const cleanNorm = normalizeSearchText(cleanCode);

  // ۱. بررسی تطبیق مستقیم با گزینه‌های بارگذاری‌شده در سلکتور فعلی
  let matchedOption = null;
  if (select && select.options.length > 0) {
    for (let i = 0; i < select.options.length; i++) {
      const opt = select.options[i];
      const optVal = (opt.value || '').trim();
      const optId = (opt.getAttribute('data-id') || '').trim();
      if (!optVal) continue;
      if (
        normalizeSearchText(optVal) === cleanNorm ||
        normalizeSearchText(optId) === cleanNorm ||
        normalizeSearchText(optVal).replace(/[#\-_]/g, '') === cleanNorm.replace(/[#\-_]/g, '')
      ) {
        matchedOption = opt;
        break;
      }
    }
  }

  // ۲. در صورت تطبیق در گزینه‌های فعلی، سریعاً انتخاب و جزئیات به‌روزرسانی شود
  if (matchedOption && select) {
    const actTypeQr = document.getElementById('activityTypeSelect')?.value || '';
    const isDisassemblyActive = actTypeQr === 'دمونتاژ تجهیزات';
    if (isDisassemblyActive && (matchedOption.disabled || isEmptyRebuildableSlotValue(matchedOption.value))) {
      showToast('⚠️ در فعالیت دمونتاژ، اسلات خالی (AU-0000) قابل انتخاب نیست. لطفاً Rebuildable اصلی تجهیز را انتخاب فرمایید.', 'warning');
      return;
    }
    select.value = matchedOption.value;
    handleRebuildableSelectChange(select);
    renderRebuildableDropdownList();
    closeRebuildableDropdown();

    if (dropBtn) {
      dropBtn.classList.add('ring-2', 'ring-cyan-400');
      setTimeout(() => dropBtn.classList.remove('ring-2', 'ring-cyan-400'), 1500);
    }
    if (clearBtn) clearBtn.classList.remove('hidden');
    showToast(`قطعه Rebuildable با موفقیت اسکن و انتخاب شد: ${matchedOption.value}`, 'success');
    return;
  }

  // ۳. در صورتی که در گزینه‌های فعلی نبود، جستجو در کلیه رکوردهای دیتابیس (پشتیبانی از اسکن مستقیم قطعه بدون انتخاب قبلی تجهیز)
  try {
    const allRecords = await getOrFetchAllAssetRebuildables(false);
    let dbMatch = allRecords.find((r) => {
      if (!r.rebuildable) return false;
      const rNorm = normalizeSearchText(r.rebuildable);
      const rIdNorm = normalizeSearchText(String(r.id || ''));
      return rNorm === cleanNorm || rIdNorm === cleanNorm || rNorm.replace(/[#\-_]/g, '') === cleanNorm.replace(/[#\-_]/g, '');
    });

    if (!dbMatch) {
      dbMatch = allRecords.find((r) => {
        if (!r.rebuildable) return false;
        const rNorm = normalizeSearchText(r.rebuildable);
        return rNorm.includes(cleanNorm) || cleanNorm.includes(rNorm);
      });
    }

    if (dbMatch) {
      const asettInput = document.getElementById('asettInput');
      const assetToSet = getAssetDisplayShort(dbMatch) || dbMatch.asset || '';
      if (asettInput && assetToSet) {
        asettInput.value = assetToSet;
        const asettClearBtn = document.getElementById('clearAsettBtn');
        if (asettClearBtn) asettClearBtn.classList.remove('hidden');
      }

      await syncRebuildablesForAsett(assetToSet);

      const rebVal = (dbMatch.rebuildable || '').trim();
      if (select && rebVal) {
        select.value = rebVal;
        handleRebuildableSelectChange(select);
        renderRebuildableDropdownList();
        closeRebuildableDropdown();
      }

      if (dropBtn) {
        dropBtn.classList.add('ring-2', 'ring-cyan-400');
        setTimeout(() => dropBtn.classList.remove('ring-2', 'ring-cyan-400'), 1500);
      }
      if (clearBtn) clearBtn.classList.remove('hidden');
      showToast(`قطعه ${rebVal} و تجهیز مربوطه با موفقیت از طریق بارکد شناسایی و انتخاب شدند`, 'success');
      return;
    }
  } catch (lookupErr) {
    console.warn('Error looking up scanned rebuildable in database:', lookupErr);
  }

  // ۴. در صورتی که قطعه در دیتابیس فعلی یافت نشد، مقدار به عنوان گزینه مستقیم افزوده و انتخاب شود تا کاربر مسدود نگردد
  if (select) {
    select.disabled = false;
    if (dropBtn) dropBtn.disabled = false;

    let existingOpt = Array.from(select.options).find(o => o.value === cleanCode);
    if (!existingOpt) {
      const newOpt = document.createElement('option');
      newOpt.value = cleanCode;
      newOpt.textContent = cleanCode;
      newOpt.setAttribute('data-desc', 'اسکن‌شده با دوربین');
      select.appendChild(newOpt);
    }
    select.value = cleanCode;
    handleRebuildableSelectChange(select);
    renderRebuildableDropdownList();
    closeRebuildableDropdown();

    if (dropBtn) {
      dropBtn.classList.add('ring-2', 'ring-cyan-400');
      setTimeout(() => dropBtn.classList.remove('ring-2', 'ring-cyan-400'), 1500);
    }
    if (clearBtn) clearBtn.classList.remove('hidden');
    showToast(`کد قطعه Rebuildable با موفقیت اسکن شد: ${cleanCode}`, 'success');
  }
}

async function handleQrCodeDetected(code) {
  if (navigator.vibrate) {
    try { navigator.vibrate(120); } catch (e) {}
  }
  const cleanCode = String(code || '').trim();
  const targetId = window.AppState.selectedQrTargetField || 'asettInput';

  if (targetId === 'rebuildable' || targetId === 'rebuildableSelect') {
    await handleRebuildableQrCodeDetected(cleanCode);
    closeQrScannerModal();
    return;
  }

  if (targetId === 'newRebuildableInput') {
    const units = typeof getStoredUnits === 'function' ? getStoredUnits() : [];
    const matchedWhUnit = units.find(
      (u) => String(u?.warehouseAssetId || '').trim().toUpperCase() === cleanCode.toUpperCase()
    );
    const newRebInput = document.getElementById('newRebuildableInput');
    if (matchedWhUnit) {
      activateWarehousePresetForUnit(matchedWhUnit, matchedWhUnit.name);
      if (newRebInput) {
        newRebInput.classList.add('ring-2', 'ring-cyan-400');
        setTimeout(() => newRebInput.classList.remove('ring-2', 'ring-cyan-400'), 1500);
      }
      closeQrScannerModal();
      return;
    }
    if (newRebInput) {
      newRebInput.value = cleanCode;
      newRebInput.classList.add('ring-2', 'ring-cyan-400');
      setTimeout(() => newRebInput.classList.remove('ring-2', 'ring-cyan-400'), 1500);
      if (typeof handleNewRebuildableInput === 'function') handleNewRebuildableInput();
    }
    showToast(`بارکد ASSET ID جدید اسکن شد: ${cleanCode}`, 'success');
    closeQrScannerModal();
    return;
  }

  const targetInput = document.getElementById(targetId);
  if (targetInput) {
    targetInput.value = cleanCode;
    targetInput.classList.add('ring-2', 'ring-amber-400');
    setTimeout(() => targetInput.classList.remove('ring-2', 'ring-amber-400'), 1500);

    const clearBtn = document.getElementById('clearAsettBtn');
    if (clearBtn) clearBtn.classList.remove('hidden');

    if (targetId === 'asettInput') {
      syncRebuildablesForAsett(cleanCode);
    }
  }
  showToast(`بارکد تجهیز با موفقیت اسکن شد: ${cleanCode}`, 'success');
  closeQrScannerModal();
}

function clearQrField(targetFieldId) {
  const targetInput = document.getElementById(targetFieldId);
  if (targetInput) {
    targetInput.value = '';
  }
  const clearBtn = document.getElementById('clearAsettBtn');
  if (clearBtn) clearBtn.classList.add('hidden');
  if (targetFieldId === 'asettInput') {
    syncRebuildablesForAsett('');
  }
  showToast('کد اسکن‌شده پاکسازی شد', 'info');
}

function normalizeSearchText(str) {
  if (!str) return '';
  return String(str)
    .trim()
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/۰/g, '0').replace(/۱/g, '1').replace(/۲/g, '2').replace(/۳/g, '3').replace(/۴/g, '4')
    .replace(/۵/g, '5').replace(/۶/g, '6').replace(/۷/g, '7').replace(/۸/g, '8').replace(/۹/g, '9')
    .replace(/[\s\-_/\\,،.]+/g, ' ');
}

function handleAsettInput(inputEl) {
  const clearBtn = document.getElementById('clearAsettBtn');
  const val = inputEl ? inputEl.value.trim() : '';
  if (clearBtn) {
    if (val.length > 0) {
      clearBtn.classList.remove('hidden');
    } else {
      clearBtn.classList.add('hidden');
    }
  }
  if (window._asettDebounceTimer) clearTimeout(window._asettDebounceTimer);
  window._asettDebounceTimer = setTimeout(() => {
    syncRebuildablesForAsett(val);
  }, 40);
}

// ==========================================
// ۸.۱. منطق فرم کشویی قطعه قابل بازسازی (Rebuildable ID) و اتصال به دیتابیس ASETT
// ==========================================
var DEFAULT_ASSET_REBUILDABLES = [
  {
    id: 'def_41030DEMO_SD14',
    asset: '41030DEMO',
    assetShort: '',
    rebuildable: 'SD#14',
    description: 'دتکتور دوداتاق برق  سرپرستی مخابرات   واحد:واحد اعلام حریق',
    supervision: 'سرپرستی مخابرات',
    unit: 'واحد اعلام حریق',
    createdAt: '2026-09-30T00:00:00.000Z'
  },
  {
    id: 'def_14031DEM0_HD15',
    asset: '14031DEM0',
    assetShort: '',
    rebuildable: 'HD#15',
    description: 'دتکتور حرارت اتاق برق  سرپریتی مخابرات   واحد اعلام حریق',
    supervision: 'سرپرستی مخابرات',
    unit: 'واحد اعلام حریق',
    createdAt: '2026-09-30T00:00:00.000Z'
  },
  { id: 'ab_row_04_AU_320001', asset: 'EP-OP-02-CAM-01', assetShort: 'EP-OP-02', rebuildable: 'AU-320001', description: 'دوربین سالن تعمیر گاه مکانیک کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_05_AU_320002', asset: 'EP-OP-02-CAM-02', assetShort: 'EP-OP-02', rebuildable: 'AU-320002', description: 'دوربین ضلع شمال غربی ساختمان تعمیر گاه مکانیک کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_06_AU_320003', asset: 'EP-OP-02-CAM-03', assetShort: 'EP-OP-02', rebuildable: 'AU-320003', description: 'دوربین سمت شمال شرقی ساختمان تعمیر گاه مکانیک کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_07_AU_320004', asset: 'EP-OP-05-CAM-01', assetShort: 'EP-OP-05', rebuildable: 'AU-320004', description: 'دوربین پمپ های هیدروژن پلنت کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_08_AU_320005', asset: 'EP-OP-05-CAM-02', assetShort: 'EP-OP-05', rebuildable: 'AU-320005', description: 'دوربین ضلع شمال غربی ساختمان هیدروژن پلنت کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_09_AU_320006', asset: 'EP-OP-05-CAM-03', assetShort: 'EP-OP-05', rebuildable: 'AU-320006', description: 'دوربین سالن الکترو لیزر کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_10_AU_320007', asset: 'EP-OP-05-CAM-04', assetShort: 'EP-OP-05', rebuildable: 'AU-320007', description: 'دوربین درب ورودی ضلع شمال شرقی ساختمان هیدروژن پلنت  کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_11_AU_320008', asset: 'EP-OP-05-CAM-05', assetShort: 'EP-OP-05', rebuildable: 'AU-320008', description: 'دوربین ضلع جنوب شرقی ساختمان هیدروژن پلنت تانک H2-N2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_12_AU_320016', asset: 'EP-OP-20-CAM-01', assetShort: 'EP-OP-20', rebuildable: 'AU-320016', description: 'دوربین کنار جاده سمت سرباره کنورتور کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_13_AU_320017', asset: 'EP-OP-09-CAM-01', assetShort: 'EP-OP-09', rebuildable: 'AU-320017', description: 'دوربین پایپ رک شمال محوطه اکومولاتور کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_14_AU_320018', asset: 'EP-OP-09-CAM-02', assetShort: 'EP-OP-09', rebuildable: 'AU-320018', description: 'دوربین پایپ رک جنوب شرقی محوطه اکومولاتور کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_15_AU_320019', asset: 'EP-OP-09-CAM-03', assetShort: 'EP-OP-09', rebuildable: 'AU-320019', description: 'دوربین پایپ رک شمال محوطه اکومولاتور برج خنک کننده کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_16_AU_320020', asset: 'EP-OP-09-CAM-04', assetShort: 'EP-OP-09', rebuildable: 'AU-320020', description: 'دوربین اسکروبر1-2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_17_AU_320021', asset: 'EP-OP-09-CAM-05', assetShort: 'EP-OP-09', rebuildable: 'AU-320021', description: 'دوربین طرح نسیم کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_18_AU_320022', asset: 'EP-OP-09-CAM-06', assetShort: 'EP-OP-09', rebuildable: 'AU-320022', description: 'دوربین اطفاء حریق کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_19_AU_320023', asset: 'EP-OP-09-CAM-07', assetShort: 'EP-OP-09', rebuildable: 'AU-320023', description: 'دوربین اسکروبر3-6 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_20_AU_320024', asset: 'EP-OP-28-CAM-01', assetShort: 'EP-OP-28', rebuildable: 'AU-320024', description: 'دوربین SEAH8 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_21_AU_320025', asset: 'EP-OP-28-CAM-02', assetShort: 'EP-OP-28', rebuildable: 'AU-320025', description: 'دوربینSEAH7 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_22_AU_320026', asset: 'EP-OP-28-CAM-03', assetShort: 'EP-OP-28', rebuildable: 'AU-320026', description: 'دوربین 9RP همکف ورودی   K250  کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_23_AU_320027', asset: 'EP-OP-28-CAM-04', assetShort: 'EP-OP-28', rebuildable: 'AU-320027', description: 'دوربین طبقه اول  سالن کمپرسور خانه  K250-6 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_24_AU_320028', asset: 'EP-OP-28-CAM-05', assetShort: 'EP-OP-28', rebuildable: 'AU-320028', description: 'دوربین طبقه اول  سالن کمپرسور خانه  K250-1  کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_25_AU_320029', asset: 'EP-OP-28-CAM-06', assetShort: 'EP-OP-28', rebuildable: 'AU-320029', description: 'دوربین اتاق فرمان  کمپرسور خانه کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_26_AU_320030', asset: 'EP-OP-04-CAM-01', assetShort: 'EP-OP-04', rebuildable: 'AU-320030', description: 'دوربین اتاق فرمان توسعه کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_27_AU_320031', asset: 'EP-OP-04-CAM-02', assetShort: 'EP-OP-04', rebuildable: 'AU-320031', description: 'دوربین KTK7 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_28_AU_320032', asset: 'EP-OP-04-CAM-03', assetShort: 'EP-OP-04', rebuildable: 'AU-320032', description: 'دوربین سالن پاور سنتر کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_29_AU_320033', asset: 'EP-OP-04-CAM-04', assetShort: 'EP-OP-04', rebuildable: 'AU-320033', description: 'دوربین اتاق  PLC توسعه کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_30_AU_320034', asset: 'EP-OP-04-CAM-05', assetShort: 'EP-OP-04', rebuildable: 'AU-320034', description: 'دوربین اتاق والو B1 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_31_AU_320035', asset: 'EP-OP-04-CAM-06', assetShort: 'EP-OP-04', rebuildable: 'AU-320035', description: 'دوربین پمپ های H3-H4 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_32_AU_320036', asset: 'EP-OP-04-CAM-07', assetShort: 'EP-OP-04', rebuildable: 'AU-320036', description: 'دوربین k1700_1&2&3&4 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_33_AU_320037', asset: 'EP-OP-04-CAM-08', assetShort: 'EP-OP-04', rebuildable: 'AU-320037', description: 'دوربین TD1&2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_34_AU_320038', asset: 'EP-OP-04-CAM-09', assetShort: 'EP-OP-04', rebuildable: 'AU-320038', description: 'دوربین درب ورودی ضلع شمال شرقی ساختمان توسعه کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_35_AU_320039', asset: 'EP-OP-04-CAM-10', assetShort: 'EP-OP-04', rebuildable: 'AU-320039', description: 'دوربین KTK_5&6&7 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_36_AU_320040', asset: 'EP-OP-01-CAM-01', assetShort: 'EP-OP-01', rebuildable: 'AU-320040', description: 'راهرو ضلع شرقی اتاق فرمان 1 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_37_AU_320041', asset: 'EP-OP-01-CAM-02', assetShort: 'EP-OP-01', rebuildable: 'AU-320041', description: 'ضلع شرقی اتاق فرمان 1 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_38_AU_320042', asset: 'EP-OP-01-CAM-03', assetShort: 'EP-OP-01', rebuildable: 'AU-320042', description: 'دوربین درب ورودی سمت جنوب غربی ساختمان کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_39_AU_320043', asset: 'EP-OP-01-CAM-04', assetShort: 'EP-OP-01', rebuildable: 'AU-320043', description: 'دوربین بلوک 1&2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_40_AU_320044', asset: 'EP-OP-01-CAM-05', assetShort: 'EP-OP-01', rebuildable: 'AU-320044', description: 'دوربین ضلع شمال 5RP کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_41_AU_320045', asset: 'EP-OP-01-CAM-06', assetShort: 'EP-OP-01', rebuildable: 'AU-320045', description: 'دوربین ضلع شرق 5RP کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_42_AU_320046', asset: 'EP-OP-01-CAM-07', assetShort: 'EP-OP-01', rebuildable: 'AU-320046', description: 'اتاق پشت ویدئو وال کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_43_AU_320047', asset: 'EP-OP-01-CAM-08', assetShort: 'EP-OP-01', rebuildable: 'AU-320047', description: 'دوربین راهرو ضلع غربی اتاق فرمان 2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_44_AU_320048_1', asset: 'EP-OP-01-CAM-09', assetShort: 'EP-OP-01', rebuildable: 'AU-320048', description: '15کارگاه اکسیژن RPدوربین', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_45_AU_320048_2', asset: 'EP-OP-01-CAM-10', assetShort: 'EP-OP-01', rebuildable: 'AU-320048', description: 'دوربین ضلع غربی اتاق فرمان 2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_46_AU_320050', asset: 'EP-OP-01-CAM-11', assetShort: 'EP-OP-01', rebuildable: 'AU-320050', description: 'دوربین ضلع شرقی اتاق فرمان 2 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_47_AU_320051', asset: 'EP-OP-01-CAM-12', assetShort: 'EP-OP-01', rebuildable: 'AU-320051', description: 'دوربین ضلع جنوب دماگ کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_48_AU_300052', asset: 'EP-OP-01-CAM-13', assetShort: 'EP-OP-01', rebuildable: 'AU-300052', description: 'دوربین درب ورودی سمت جنوب شرقی ساختمان کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_49_AU_300053', asset: 'EP-OP-01-CAM-14', assetShort: 'EP-OP-01', rebuildable: 'AU-300053', description: 'دوربین SEAHسامسونگ کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_50_AU_300054', asset: 'EP-OP-01-CAM-15', assetShort: 'EP-OP-01', rebuildable: 'AU-300054', description: 'دوربین3PKK کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_51_AU_300055', asset: 'EP-OP-01-CAM-16', assetShort: 'EP-OP-01', rebuildable: 'AU-300055', description: 'دوربین ضلع غرب بلوک 6 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_52_AU_300056', asset: 'EP-OP-01-CAM-17', assetShort: 'EP-OP-01', rebuildable: 'AU-300056', description: 'دوربین ضلع غرب بلوک 5 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_53_AU_300057', asset: 'EP-OP-01-CAM-18', assetShort: 'EP-OP-01', rebuildable: 'AU-300057', description: 'دوربین ضلع غرب بلوک 3 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_54_AU_300058', asset: 'EP-OP-01-CAM-19', assetShort: 'EP-OP-01', rebuildable: 'AU-300058', description: 'دوربین ضلع شرق بلوک 6 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_55_AU_300059', asset: 'EP-OP-01-CAM-20', assetShort: 'EP-OP-01', rebuildable: 'AU-300059', description: 'دوربین ضلع غرب بلوک 4 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_56_AU_300060', asset: 'EP-OP-01-CAM-21', assetShort: 'EP-OP-01', rebuildable: 'AU-300060', description: 'دوربین ضلع شمال دماگ کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_57_AU_300061', asset: 'EP-OP-01-CAM-22', assetShort: 'EP-OP-01', rebuildable: 'AU-300061', description: 'دوربین ضلع شرق بلوک 4 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true },
  { id: 'ab_row_58_AU_300062', asset: 'EP-OP-01-CAM-23', assetShort: 'EP-OP-01', rebuildable: 'AU-300062', description: 'دوربین ضلع شرق بلوک 5 کارگاه اکسیژن', supervision: 'سرپرستی مخابرات', unit: 'واحد صوتی و تصویری', importedFromExcel: true }
];

// نمایش بخش مشکی‌رنگ ASETT در صفحه اصلی (در صورت نبود assetShort همان asset کامل برمی‌گردد)
function getAssetDisplayShort(record) {
  if (!record || typeof record !== 'object') return '';
  const s = String(record.assetShort || '').trim();
  if (s) return s;
  return String(record.asset || '').trim();
}

function isExcelRedColorElement(colorEl) {
  if (!colorEl) return false;
  const rgb = String(colorEl.getAttribute('rgb') || '').trim();
  if (rgb && rgb.length >= 6) {
    const hex = rgb.slice(-6);
    const rv = parseInt(hex.slice(0, 2), 16);
    const gv = parseInt(hex.slice(2, 4), 16);
    const bv = parseInt(hex.slice(4, 6), 16);
    if (!Number.isNaN(rv) && !Number.isNaN(gv) && !Number.isNaN(bv)) {
      if (rv >= 140 && gv <= 95 && bv <= 95 && (rv - Math.max(gv, bv)) >= 60) {
        return true;
      }
    }
  }
  const indexed = String(colorEl.getAttribute('indexed') || '').trim();
  if (indexed === '2' || indexed === '10' || indexed === '29' || indexed === '53') {
    return true;
  }
  const theme = String(colorEl.getAttribute('theme') || '').trim();
  if (theme === '5') {
    return true;
  }
  return false;
}

// استخراج هم‌زمان عبارت کامل ASETT و بخش مشکی‌رنگ آن از سلول اکسل (پشتیبانی از Rich Text در فایل‌های xlsx)
function extractAssetFullAndBlackText(cell, fallbackVal) {
  const fullText = String((cell && (cell.w !== undefined ? cell.w : cell.v)) ?? fallbackVal ?? '').trim();
  if (!cell || !fullText) {
    return { fullText, blackText: fullText, assetShort: '' };
  }

  let blackText = '';
  const richXml = typeof cell.r === 'string' ? cell.r.trim() : '';
  if (richXml && typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(`<si>${richXml}</si>`, 'text/xml');
      const runs = doc.getElementsByTagName('r');
      if (runs && runs.length > 0) {
        let extractedBlack = '';
        for (let i = 0; i < runs.length; i++) {
          const runEl = runs[i];
          const tNodes = runEl.getElementsByTagName('t');
          let runText = '';
          for (let j = 0; j < tNodes.length; j++) {
            runText += tNodes[j].textContent || '';
          }
          let isRed = false;
          const rPrNodes = runEl.getElementsByTagName('rPr');
          if (rPrNodes && rPrNodes.length > 0) {
            const colorNodes = rPrNodes[0].getElementsByTagName('color');
            if (colorNodes && colorNodes.length > 0) {
              isRed = isExcelRedColorElement(colorNodes[0]);
            }
          }
          if (!isRed) {
            extractedBlack += runText;
          }
        }
        blackText = extractedBlack.trim();
      }
    } catch (e) {
      console.warn('extractAssetFullAndBlackText XML parse note:', e);
    }
  }

  // پشتیبانی پشتیبان در صورت نبود XML و وجود HTML رنگ‌بندی‌شده از SheetJS
  if (!blackText && typeof cell.h === 'string' && cell.h.includes('<') && typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(`<div>${cell.h}</div>`, 'text/html');
      const walk = (node) => {
        if (!node) return '';
        if (node.nodeType === 3) return node.textContent || '';
        if (node.nodeType === 1) {
          const styleAttr = String(node.getAttribute('style') || '').toLowerCase();
          const colorAttr = String(node.getAttribute('color') || '').toLowerCase();
          const isRedStyle =
            /color\s*:\s*(red|#[cf]0?000|#ff0000|rgb\(\s*2\d{2}\s*,\s*\d{1,2}\s*,\s*\d{1,2}\s*\))/i.test(styleAttr) ||
            colorAttr === 'red' ||
            colorAttr === '#ff0000' ||
            colorAttr === 'ff0000';
          if (isRedStyle) return '';
          let out = '';
          for (let i = 0; i < node.childNodes.length; i++) {
            out += walk(node.childNodes[i]);
          }
          return out;
        }
        return '';
      };
      blackText = walk(doc.body.firstChild).trim();
    } catch {}
  }

  if (!blackText) {
    blackText = fullText;
  }

  const assetShort = (blackText && blackText !== fullText) ? blackText : '';
  return { fullText, blackText, assetShort };
}

function renderFullAssetWithSuffixHtml(fullAsset, shortAsset, baseColorClass = 'text-slate-100') {
  const fullStr = String(fullAsset || '').trim();
  if (!fullStr) return `<span class="${baseColorClass}">---</span>`;
  const shortStr = String(shortAsset || '').trim();
  if (shortStr && fullStr.length > shortStr.length && fullStr.toLowerCase().startsWith(shortStr.toLowerCase())) {
    const prefixPart = fullStr.slice(0, shortStr.length);
    const suffixPart = fullStr.slice(shortStr.length);
    return `<span class="${baseColorClass}">${escapeHtml(prefixPart)}</span><span class="text-rose-400 font-extrabold">${escapeHtml(suffixPart)}</span>`;
  }
  return `<span class="${baseColorClass}">${escapeHtml(fullStr)}</span>`;
}

async function ensureDefaultAssetRebuildables(existingRecords) {
  let records = Array.isArray(existingRecords) ? existingRecords.map(r => ({ ...r })) : [];
  if (records.length === 0) {
    records = DEFAULT_ASSET_REBUILDABLES.map((def, idx) => ({
      id: def.id || `def_${idx}_${Date.now()}`,
      ...def,
      createdAt: def.createdAt || new Date().toISOString()
    }));
    return records;
  }

  // تکمیل خودکار assetShort برای رکوردهای کش‌شده قبلی در صورت تطبیق با جدول پیش‌فرض ab
  const norm = (v) => String(v || '').trim().toLowerCase();
  records.forEach((rec) => {
    if (!rec.assetShort) {
      const defMatch = DEFAULT_ASSET_REBUILDABLES.find((d) =>
        d.assetShort &&
        norm(d.asset) === norm(rec.asset) &&
        norm(d.rebuildable) === norm(rec.rebuildable)
      );
      if (defMatch) {
        rec.assetShort = defMatch.assetShort;
      }
    }
  });
  return records;
}

async function getOrFetchAllAssetRebuildables(forceRefresh = false) {
  if (!forceRefresh && window.AppState.assetRecords && window.AppState.assetRecords.length > 0) {
    return window.AppState.assetRecords;
  }
  try {
    const st = getCloudState();
    let records = [];
    if (st.d1Connected) {
      records = forceRefresh ? await getAllAssetRebuildableRecordsFromDB() : (st.assets.length ? [...st.assets] : await getAllAssetRebuildableRecordsFromDB());
    } else {
      records = (st.assets && st.assets.length > 0) ? [...st.assets] : [...DEFAULT_ASSET_REBUILDABLES];
    }
    records = await ensureDefaultAssetRebuildables(records);
    window.AppState.assetRecords = records || [];
    return window.AppState.assetRecords;
  } catch (err) {
    console.warn('getOrFetchAllAssetRebuildables fallback:', err);
    return window.AppState.assetRecords && window.AppState.assetRecords.length > 0
      ? window.AppState.assetRecords
      : [...DEFAULT_ASSET_REBUILDABLES];
  }
}

async function populateAsettDatalist() {
  try {
    const datalist = document.getElementById('asettDatalist');
    if (!datalist) return;
    const records = await getOrFetchAllAssetRebuildables();
    const op = window.AppState.operator;
    const opSupervision = (op?.supervision || '').trim();
    const opUnit = (op?.unit || '').trim();

    let prioritizedAssets = [];
    if (opSupervision || opUnit) {
      const unitScoped = records.filter(r => {
        let match = true;
        if (opSupervision && r.supervision && normalizeSearchText(r.supervision) !== normalizeSearchText(opSupervision)) {
          match = false;
        }
        if (opUnit && r.unit && normalizeSearchText(r.unit) !== normalizeSearchText(opUnit)) {
          match = false;
        }
        return match;
      });
      prioritizedAssets = Array.from(new Set(unitScoped.map(r => getAssetDisplayShort(r)).filter(Boolean)));
    }
    const allAssets = Array.from(new Set(records.map(r => getAssetDisplayShort(r)).filter(Boolean)));
    const uniqueAssets = Array.from(new Set([...prioritizedAssets, ...allAssets]));
    datalist.innerHTML = uniqueAssets.map(a => `<option value="${escapeHtml(a)}"></option>`).join('');
  } catch (err) {
    console.warn('populateAsettDatalist error:', err);
  }
}

async function syncRebuildablesForAsett(asettVal) {
  try {
    const inputEl = document.getElementById('asettInput');
    const rawVal = asettVal !== undefined ? asettVal : (inputEl ? inputEl.value : '');
    const asett = (rawVal || '').trim();

    const select = document.getElementById('rebuildableSelect');
    const badge = document.getElementById('rebuildableStatusBadge');
    const feedback = document.getElementById('asettFeedback');
    const detailBox = document.getElementById('rebuildableDetailBox');
    const clearBtn = document.getElementById('clearRebuildableSelectBtn');

    if (detailBox) detailBox.classList.add('hidden');
    if (clearBtn) clearBtn.classList.add('hidden');

    if (!select) return;

    if (!asett) {
      select.innerHTML = '<option value="">-- لطفاً ابتدا ASETT ID را وارد یا اسکن فرمایید --</option>';
      select.disabled = true;
      renderRebuildableDropdownList();
      closeRebuildableDropdown();
      if (badge) {
        badge.className = 'text-[10px] text-slate-400 font-bold bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-700 leading-normal break-words whitespace-normal text-right self-start sm:self-auto max-w-full shadow-sm';
        badge.textContent = 'منتظر ورود ASETT ID  شناسه محل فعالیت';
      }
      if (feedback) {
        feedback.innerHTML = '';
        feedback.classList.add('hidden');
      }
      return;
    }

    // خواندن رکوردهای معتبر از دیتابیس ابری همگام‌شده
    const records = await getOrFetchAllAssetRebuildables(false);
    const cleanQuery = normalizeSearchText(asett);
    const matchesSameAssetGroup = (rec, refRec) => {
      if (!rec || !refRec) return false;
      const refShort = String(refRec.assetShort || '').trim();
      if (refShort) {
        return normalizeSearchText(getAssetDisplayShort(rec)) === normalizeSearchText(refShort);
      }
      return normalizeSearchText(rec.asset) === normalizeSearchText(refRec.asset);
    };

    // ۱. تطبیق دقیق عنوان مشکی (assetShort) یا کد کامل تجهیز با دیتابیس
    let matchedRecords = records.filter(r =>
      r.asset && (
        normalizeSearchText(getAssetDisplayShort(r)) === cleanQuery ||
        normalizeSearchText(r.asset) === cleanQuery
      )
    );

    // ۲. در صورت عدم تطبیق دقیق (مانند اسکن بارکد با پیشوند/پسوند یا بخشی از نام تجهیز)، یافتن نزدیک‌ترین تجهیز منطبق
    if (matchedRecords.length === 0) {
      const candidates = records.filter(r => {
        if (!r.asset) return false;
        const normFull = normalizeSearchText(r.asset);
        const normShort = normalizeSearchText(getAssetDisplayShort(r));
        return normShort.includes(cleanQuery) || cleanQuery.includes(normShort) || normFull.includes(cleanQuery) || cleanQuery.includes(normFull);
      });
      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          const da = Math.abs(normalizeSearchText(getAssetDisplayShort(a)).length - cleanQuery.length);
          const db = Math.abs(normalizeSearchText(getAssetDisplayShort(b)).length - cleanQuery.length);
          return da - db;
        });
        const bestCand = candidates[0];
        matchedRecords = records.filter(r => matchesSameAssetGroup(r, bestCand));
      }
    }

    // ۳. تطبیق بر اساس توکن‌های کلمات تجهیز
    if (matchedRecords.length === 0) {
      const queryTokens = cleanQuery.split(' ').filter(t => t.length >= 2);
      if (queryTokens.length > 0) {
        const tokenCandidates = records.filter(r => {
          if (!r.asset) return false;
          const normCombined = `${normalizeSearchText(getAssetDisplayShort(r))} ${normalizeSearchText(r.asset)}`;
          return queryTokens.every(tok => normCombined.includes(tok));
        });
        if (tokenCandidates.length > 0) {
          const bestCand = tokenCandidates[0];
          matchedRecords = records.filter(r => matchesSameAssetGroup(r, bestCand));
        }
      }
    }

    // ۴. تطبیق بر اساس شناسه عددی بارکد رکورد
    if (matchedRecords.length === 0) {
      const idMatch = records.filter(r => String(r.id) === asett);
      if (idMatch.length > 0) {
        matchedRecords = records.filter(r => matchesSameAssetGroup(r, idMatch[0]));
      }
    }

    select.disabled = false;

    // فقط قطعات منحصربه‌فرد متعلق به همین ASETT از دیتابیس خوانده و نمایش داده می‌شوند
    if (matchedRecords.length > 0) {
      const uniqueRebuildables = [];
      const seenKeys = new Set();
      matchedRecords.forEach(m => {
        const name = (m.rebuildable || '').trim();
        const fullA = (m.asset || '').trim();
        const dedupKey = `${fullA.toLowerCase()}||${name.toLowerCase()}`;
        if (name && !seenKeys.has(dedupKey)) {
          seenKeys.add(dedupKey);
          uniqueRebuildables.push(m);
        }
      });

      const actTypeSync = document.getElementById('activityTypeSelect')?.value || '';
      const isAssemblyActive = actTypeSync === 'مونتاژ تجهیزات';
      const isDisassemblyActive = actTypeSync === 'دمونتاژ تجهیزات';
      const hasRealNonEmptyOption = uniqueRebuildables.some((m) => !isEmptyRebuildableSlotValue((m.rebuildable || '').trim()));
      let optionsHtml = '';
      let firstEnabledVal = '';
      let firstEmptyVal = '';
      let firstRealVal = '';
      uniqueRebuildables.forEach((m, idx) => {
        const desc = (m.description || '').trim();
        const unitLabel = [m.supervision, m.unit].filter(Boolean).join(' - ');
        const idVal = (m.rebuildable || '').trim();
        const recId = String(m.id || '').trim();
        const assetVal = String(m.asset || matchedRecords[0]?.asset || asett).trim();
        const assetShortVal = getAssetDisplayShort(m) || assetVal;
        const isAu0000 = isEmptyRebuildableSlotValue(idVal);
        const disableForDis = isDisassemblyActive && isAu0000;
        const isDisabled = disableForDis;
        if (!isDisabled && !firstEnabledVal) firstEnabledVal = idVal;
        if (!isDisabled && isAu0000 && !firstEmptyVal) firstEmptyVal = idVal;
        if (!isAu0000 && !firstRealVal) firstRealVal = idVal;
        const label = desc ? `${idVal} - ${desc}` : idVal;
        const suffixNote = (isAssemblyActive && !isAu0000)
          ? ' (دارای قطعه قبلی - ثبت با هشدار تداخل)'
          : (disableForDis ? ' (خالی - غیرقابل دمونتاژ)' : '');
        optionsHtml += `<option value="${escapeHtml(idVal)}" ${isDisabled ? 'disabled' : ''} data-id="${escapeHtml(recId)}" data-asset="${escapeHtml(assetVal)}" data-asset-short="${escapeHtml(assetShortVal)}" data-desc="${escapeHtml(desc)}" data-unit="${escapeHtml(unitLabel)}" data-idx="${idx}">${escapeHtml(label)}${suffixNote}</option>`;
      });
      select.innerHTML = optionsHtml;

      if (isAssemblyActive) {
        select.value = firstEmptyVal || firstEnabledVal || '';
      } else if (isDisassemblyActive) {
        select.value = firstEnabledVal || '';
      } else if (firstRealVal) {
        select.value = firstRealVal;
      } else {
        select.selectedIndex = 0;
      }
      renderRebuildableDropdownList();
      closeRebuildableDropdown();
      handleRebuildableSelectChange(select);

      // در صفحه اصلی فقط بخش مشکی‌رنگ ASETT نمایش داده می‌شود
      const matchedShortNames = Array.from(new Set(matchedRecords.map(m => getAssetDisplayShort(m)).filter(Boolean)));
      const matchedAssetDisplay = matchedShortNames.join(' / ') || asett;
      if (badge) {
        if (isAssemblyActive && !firstEmptyVal && firstEnabledVal) {
          badge.className = 'text-[10px] text-rose-200 font-bold bg-rose-950/75 px-2.5 py-1 rounded-lg border border-rose-500/60 leading-normal break-words whitespace-normal text-right self-start sm:self-auto max-w-full shadow-sm';
          badge.textContent = `⚠️ اسلات خالی (AU-0000) نیست — مونتاژ روی قطعه فعلی با هشدار تداخل مجاز است`;
        } else if (isDisassemblyActive && !hasRealNonEmptyOption) {
          badge.className = 'text-[10px] text-amber-300 font-bold bg-amber-500/15 px-2.5 py-1 rounded-lg border border-amber-500/30 leading-normal break-words whitespace-normal text-right self-start sm:self-auto max-w-full shadow-sm';
          badge.textContent = `⚠️ این تجهیز خالی (AU-0000) است و قطعه فعالی برای دمونتاژ ندارد`;
        } else {
          badge.className = 'text-[10px] text-emerald-300 font-bold bg-emerald-500/15 px-2.5 py-1 rounded-lg border border-emerald-500/30 leading-normal break-words whitespace-normal text-right self-start sm:self-auto max-w-full shadow-sm';
          badge.textContent = `✓ ${uniqueRebuildables.length} قطعه اختصاصی (${matchedAssetDisplay})`;
        }
      }
      if (feedback) {
        feedback.innerHTML = '';
        feedback.classList.add('hidden');
      }
    } else {
      let optionsHtml = '<option value="">-- هیچ قطعه‌ای در دیتابیس برای این تجهیز یافت نشد (ثبت دستی غیرفعال است) --</option>';
      select.innerHTML = optionsHtml;
      select.selectedIndex = 0;
      renderRebuildableDropdownList();
      closeRebuildableDropdown();
      handleRebuildableSelectChange(select);

      if (badge) {
        badge.className = 'text-[10px] text-amber-300 font-bold bg-amber-500/15 px-2.5 py-1 rounded-lg border border-amber-500/30 leading-normal break-words whitespace-normal text-right self-start sm:self-auto max-w-full shadow-sm';
        badge.textContent = 'عدم وجود قطعه برای این ASETT';
      }
      if (feedback) {
        feedback.innerHTML = '';
        feedback.classList.add('hidden');
      }
    }
  } catch (err) {
    console.warn('syncRebuildablesForAsett error:', err);
  }
}

function updateRebuildableDropdownTrigger() {
  const select = document.getElementById('rebuildableSelect');
  const btn = document.getElementById('rebuildableDropdownBtn');
  const labelEl = document.getElementById('rebuildableDropdownBtnLabel');
  const descEl = document.getElementById('rebuildableDropdownBtnDesc');
  const listEl = document.getElementById('rebuildableDropdownList');
  if (!select || !btn || !labelEl) return;

  const realOptions = Array.from(select.options).filter(o => (o.value || '').trim() !== '');
  const isDisabled = !!select.disabled || realOptions.length === 0;
  btn.disabled = isDisabled;

  const selectedVal = (select.value || '').trim();
  const selectedOpt = select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;

  if (selectedVal && selectedOpt) {
    const desc = (selectedOpt.getAttribute('data-desc') || '').trim();
    labelEl.textContent = selectedVal;
    if (descEl) {
      if (desc) {
        descEl.textContent = desc;
        descEl.classList.remove('hidden');
      } else {
        descEl.textContent = '';
        descEl.classList.add('hidden');
      }
    }
  } else {
    const placeholderText = (select.options[0] && select.options[0].textContent)
      ? select.options[0].textContent
      : '-- انتخاب Rebuildable ID --';
    labelEl.textContent = placeholderText;
    if (descEl) {
      descEl.textContent = '';
      descEl.classList.add('hidden');
    }
  }

  if (listEl) {
    listEl.querySelectorAll('.rebuildable-option-item').forEach(item => {
      const isSelected = (item.getAttribute('data-val') || '') === selectedVal && selectedVal !== '';
      item.setAttribute('data-selected', isSelected ? 'true' : 'false');
      if (isSelected) {
        item.classList.add('bg-cyan-950/60', 'border-r-2', 'border-r-cyan-400');
      } else {
        item.classList.remove('bg-cyan-950/60', 'border-r-2', 'border-r-cyan-400');
      }
      const checkBadge = item.querySelector('.rebuildable-opt-check');
      if (checkBadge) {
        if (isSelected) checkBadge.classList.remove('hidden');
        else checkBadge.classList.add('hidden');
      }
    });
  }
}

function renderRebuildableDropdownList() {
  const select = document.getElementById('rebuildableSelect');
  const listEl = document.getElementById('rebuildableDropdownList');
  if (!select || !listEl) return;

  const realOptions = Array.from(select.options).filter(o => (o.value || '').trim() !== '');
  if (realOptions.length === 0) {
    listEl.innerHTML = '';
    listEl.classList.add('hidden');
    updateRebuildableDropdownTrigger();
    return;
  }

  const currentVal = (select.value || '').trim();
  const actTypeDd = document.getElementById('activityTypeSelect')?.value || '';
  const isAssemblyActive = actTypeDd === 'مونتاژ تجهیزات';
  const isDisassemblyActive = actTypeDd === 'دمونتاژ تجهیزات';
  let html = '';
  realOptions.forEach(opt => {
    const val = (opt.value || '').trim();
    const desc = (opt.getAttribute('data-desc') || '').trim();
    const isAuEmpty = isEmptyRebuildableSlotValue(val);
    const disableForDis = isDisassemblyActive && isAuEmpty;
    const isOptDisabled = Boolean(opt.disabled) || disableForDis;
    const isSelected = !isOptDisabled && val === currentVal;
    const disabledBadgeText = 'خالی - غیرقابل دمونتاژ';
    const statusPillHtml = isOptDisabled
      ? `<span class="text-[10px] font-bold text-rose-300 bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 rounded-md whitespace-normal break-words max-w-full">${disabledBadgeText}</span>`
      : (isAssemblyActive
          ? (isAuEmpty
              ? `<span class="text-[10px] font-bold text-emerald-300 whitespace-normal break-words">${isSelected ? '✓ انتخاب‌شده (خالی)' : 'قابل انتخاب (خالی)'}</span>`
              : `<span class="text-[10px] font-bold text-rose-200 bg-rose-500/15 border border-rose-500/40 px-1.5 py-0.5 rounded-md whitespace-normal break-words max-w-full">${isSelected ? '⚠️ انتخاب‌شده (دارای قطعه قبلی)' : 'دارای قطعه قبلی (امکان مونتاژ با هشدار)'}</span>`)
          : `<span class="rebuildable-opt-check text-[10px] font-bold text-emerald-400 whitespace-normal ${isSelected ? '' : 'hidden'}">✓ انتخاب‌شده</span>`);
    html += `
      <button type="button"
        data-val="${escapeHtml(val)}"
        data-disabled="${isOptDisabled ? 'true' : 'false'}"
        data-selected="${isSelected ? 'true' : 'false'}"
        ${isOptDisabled ? 'disabled' : ''}
        class="rebuildable-option-item w-full text-right px-3.5 py-2.5 transition flex flex-col gap-1 ${isOptDisabled ? 'opacity-50 cursor-not-allowed bg-slate-900/50' : 'hover:bg-slate-800/80 cursor-pointer'} ${isSelected ? 'bg-cyan-950/60 border-r-2 border-r-cyan-400' : ''}">
        <div class="flex flex-wrap items-center justify-between gap-1.5 w-full">
          <span class="rebuildable-opt-id font-mono font-extrabold text-xs sm:text-sm ${isOptDisabled ? 'text-slate-400 line-through' : (isAssemblyActive && isAuEmpty ? 'text-emerald-300' : (isAssemblyActive && !isAuEmpty ? 'text-amber-300' : 'text-cyan-300'))} break-all">${escapeHtml(val)}</span>
          ${statusPillHtml}
        </div>
        <div class="rebuildable-opt-desc text-[11px] sm:text-xs text-slate-300 leading-relaxed break-words whitespace-normal w-full">${desc ? escapeHtml(desc) : '<span class="opacity-60">بدون توضیحات</span>'}</div>
      </button>
    `;
  });

  listEl.innerHTML = html;
  if (!listEl.dataset.boundClick) {
    listEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.rebuildable-option-item');
      if (!btn) return;
      if (btn.disabled || btn.getAttribute('data-disabled') === 'true') {
        const curAct = document.getElementById('activityTypeSelect')?.value || '';
        if (curAct === 'دمونتاژ تجهیزات') {
          showToast('⚠️ در فعالیت دمونتاژ، اسلات خالی (AU-0000) قابل انتخاب نیست. لطفاً Rebuildable اصلی تجهیز را انتخاب فرمایید.', 'warning');
        }
        return;
      }
      const val = btn.getAttribute('data-val') || '';
      selectRebuildableOption(val);
    });
    listEl.dataset.boundClick = '1';
  }
  updateRebuildableDropdownTrigger();
}

function closeRebuildableDropdown() {
  const listEl = document.getElementById('rebuildableDropdownList');
  const chevron = document.getElementById('rebuildableDropdownChevron');
  if (listEl) listEl.classList.add('hidden');
  if (chevron) chevron.classList.remove('rotate-180');
}

function toggleRebuildableDropdown(forceOpen) {
  const select = document.getElementById('rebuildableSelect');
  const btn = document.getElementById('rebuildableDropdownBtn');
  const listEl = document.getElementById('rebuildableDropdownList');
  const chevron = document.getElementById('rebuildableDropdownChevron');
  if (!select || !btn || !listEl) return;

  const realOptions = Array.from(select.options).filter(o => (o.value || '').trim() !== '');
  if (select.disabled || btn.disabled || realOptions.length === 0) {
    closeRebuildableDropdown();
    return;
  }

  const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : listEl.classList.contains('hidden');
  if (shouldOpen) {
    if (!listEl.innerHTML.trim()) renderRebuildableDropdownList();
    listEl.classList.remove('hidden');
    if (chevron) chevron.classList.add('rotate-180');
    const selectedItem = listEl.querySelector('.rebuildable-option-item[data-selected="true"]');
    if (selectedItem) {
      selectedItem.scrollIntoView({ block: 'nearest' });
    }
  } else {
    closeRebuildableDropdown();
  }
}

function selectRebuildableOption(val) {
  const select = document.getElementById('rebuildableSelect');
  if (!select) return;
  const actTypeSel = document.getElementById('activityTypeSelect')?.value || '';
  const isDisassemblyActive = actTypeSel === 'دمونتاژ تجهیزات';
  const isAu0000 = isEmptyRebuildableSlotValue(val);
  if (isDisassemblyActive && isAu0000) {
    showToast('⚠️ در فعالیت دمونتاژ، اسلات خالی (AU-0000) قابل انتخاب نیست. لطفاً Rebuildable اصلی تجهیز را انتخاب فرمایید.', 'warning');
    return;
  }
  select.value = val;
  handleRebuildableSelectChange(select);
  closeRebuildableDropdown();
}

if (!window._rebuildableDropdownDocBound) {
  document.addEventListener('click', (e) => {
    const container = document.getElementById('rebuildableModuleContainer');
    if (container && !container.contains(e.target)) {
      closeRebuildableDropdown();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeRebuildableDropdown();
    }
  });
  window._rebuildableDropdownDocBound = true;
}

function updateAssemblyOccupiedSlotWarning() {
  const warnEl = document.getElementById('assemblyOccupiedSlotWarning');
  if (!warnEl) return;
  const actType = document.getElementById('activityTypeSelect')?.value || '';
  const rebVal = getSelectedRebuildableValue();
  if (actType === 'مونتاژ تجهیزات' && rebVal && !isEmptyRebuildableSlotValue(rebVal)) {
    warnEl.innerHTML = `⚠️ توجه: محل انتخاب‌شده هم‌اکنون دارای <span class="font-mono text-amber-300">${escapeHtml(rebVal)}</span> است (بدون جای خالی AU-0000). امکان ثبت مونتاژ برقرار است، اما در کارتابل و گزارش‌های مدیران هر دو گزارش «مونتاژ» و «گزارش قبلی ثبت‌کننده قطعه قبلی» با رنگ قرمز و پیام خطای احتمالی نمایش داده می‌شوند.`;
    warnEl.classList.remove('hidden');
  } else {
    warnEl.textContent = '';
    warnEl.classList.add('hidden');
  }
}

function handleRebuildableSelectChange(selectEl) {
  const val = selectEl ? selectEl.value : '';
  const detailBox = document.getElementById('rebuildableDetailBox');
  const clearBtn = document.getElementById('clearRebuildableSelectBtn');

  updateRebuildableDropdownTrigger();
  updateNewRebuildableOldHint();
  updateAssemblyOccupiedSlotWarning();

  if (clearBtn) {
    if (val) clearBtn.classList.remove('hidden');
    else clearBtn.classList.add('hidden');
  }

  if (!val) {
    if (detailBox) detailBox.classList.add('hidden');
    return;
  }

  const selectedOpt = selectEl.options[selectEl.selectedIndex];
  const desc = selectedOpt ? selectedOpt.getAttribute('data-desc') : '';
  const unit = selectedOpt ? selectedOpt.getAttribute('data-unit') : '';

  if (detailBox) {
    const codeEl = document.getElementById('rebuildableDetailCode');
    const titleEl = document.getElementById('rebuildableDetailTitle');
    const unitEl = document.getElementById('rebuildableDetailUnit');
    const descEl = document.getElementById('rebuildableDetailDesc');

    if (codeEl) codeEl.textContent = val;
    if (titleEl) titleEl.textContent = (desc && desc.trim()) ? `قطعه انتخابی: ${val} (${desc})` : `قطعه انتخابی: ${val}`;
    if (unitEl) {
      if (unit && unit.trim()) {
        unitEl.textContent = `سازمان: ${unit}`;
        unitEl.classList.remove('hidden');
      } else {
        unitEl.textContent = '';
        unitEl.classList.add('hidden');
      }
    }
    if (descEl) {
      if (desc && desc.trim()) {
        descEl.textContent = desc;
        descEl.classList.remove('hidden');
      } else {
        descEl.textContent = val;
        descEl.classList.remove('hidden');
      }
    }
    detailBox.classList.remove('hidden');
  }
}

function clearRebuildableSelection() {
  const select = document.getElementById('rebuildableSelect');
  if (select) {
    select.value = '';
    handleRebuildableSelectChange(select);
    closeRebuildableDropdown();
  }
}

function getSelectedRebuildableValue() {
  const select = document.getElementById('rebuildableSelect');
  return select ? select.value.trim() : '';
}

function resetRebuildableSelect() {
  const select = document.getElementById('rebuildableSelect');
  if (select) {
    select.value = '';
    select.innerHTML = '<option value="">-- فقط انتخاب از لیست قطعات دیتابیس (ثبت دستی حذف گردید) --</option>';
    select.disabled = true;
  }
  renderRebuildableDropdownList();
  closeRebuildableDropdown();
  const badge = document.getElementById('rebuildableStatusBadge');
  if (badge) {
    badge.className = 'text-[10px] text-slate-400 font-bold bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-700 leading-normal break-words whitespace-normal text-right self-start sm:self-auto max-w-full shadow-sm';
    badge.textContent = 'منتظر ورود ASETT ID  شناسه محل فعالیت';
  }
  const feedback = document.getElementById('asettFeedback');
  if (feedback) {
    feedback.innerHTML = '';
    feedback.classList.add('hidden');
  }
  const detailBox = document.getElementById('rebuildableDetailBox');
  if (detailBox) detailBox.classList.add('hidden');
  const clearBtn = document.getElementById('clearRebuildableSelectBtn');
  if (clearBtn) clearBtn.classList.add('hidden');
}

// ==========================================
// ۹. ثبت و ذخیره‌سازی گراف در IndexedDB
// ==========================================
async function handleGraphFormSubmit(e) {
  e.preventDefault();
  unlockStampAudioContext();

  if (!window.AppState.operator || !window.AppState.operator.personnelId) {
    showToast('لطفاً ابتدا مشخصات شخص (مجری) را ثبت نمایید', 'error');
    openModal('personnelModal');
    return;
  }

  const asettInputEl = document.getElementById('asettInput');
  const rawAsettInput = asettInputEl ? asettInputEl.value.trim() : '';
  const rebuildable = getSelectedRebuildableValue();
  const rebSelectEl = document.getElementById('rebuildableSelect');
  const rebOptMeta = rebSelectEl && rebSelectEl.selectedIndex >= 0 ? rebSelectEl.options[rebSelectEl.selectedIndex] : null;
  const assetFromSelectedOpt = rebOptMeta ? (rebOptMeta.getAttribute('data-asset') || '').trim() : '';
  const reportNotesEl = document.getElementById('reportNotesInput');
  const reportNotes = reportNotesEl ? reportNotesEl.value.trim() : '';

  if (!rebuildable) {
    showToast('⚠️ ثبت گزارش بدون قطعه قابل بازسازی (Rebuildable ID) امکان‌پذیر نیست. لطفاً قطعه را از لیست کشویی انتخاب فرمایید.', 'error');
    const select = document.getElementById('rebuildableSelect');
    const ddBtn = document.getElementById('rebuildableDropdownBtn');
    if (select && !select.disabled && ddBtn && !ddBtn.disabled) {
      ddBtn.focus();
      toggleRebuildableDropdown(true);
    } else {
      document.getElementById('asettInput')?.focus();
    }
    return;
  }
  
  // بررسی فعالیت‌های ثبت شده
  let activities = (window.AppState.addedActivities && window.AppState.addedActivities.length > 0)
    ? [...window.AppState.addedActivities]
    : [];

  const activitySelectVal = document.getElementById('activityTypeSelect')?.value.trim();

  // اگر هنوز در لیست خالی است اما در نوار کشویی مقداری انتخاب شده، خودکار ارزیابی و اضافه شود
  if (activities.length === 0) {
    if (activitySelectVal) {
      addSelectedActivity();
      activities = (window.AppState.addedActivities && window.AppState.addedActivities.length > 0)
        ? [...window.AppState.addedActivities]
        : [];
    }
  }

  if (activities.length === 0) {
    showToast('لطفاً نوع فعالیت انجام شده را انتخاب و با دکمه ADD اضافه فرمایید', 'error');
    document.getElementById('activityTypeSelect')?.focus();
    return;
  }

  const primaryActivity = activities[0];
  const asett = assetFromSelectedOpt || (primaryActivity.asett || '').trim() || rawAsettInput;
  const activityTypeSummary = activities.map((a) => a.type).join(' | ');

  // تصاویر ثبت شده (پشتیبانی از چند عکس)
  const photos = (window.AppState.capturedImages && window.AppState.capturedImages.length > 0)
    ? [...window.AppState.capturedImages]
    : (window.AppState.capturedImageBase64 ? [window.AppState.capturedImageBase64] : []);
  const primaryPhoto = photos.length > 0 ? photos[0] : null;

  const isOnline = navigator.onLine;
  const now = new Date();
  const jalali = getFormattedJalali(now);

  // دریافت و محاسبه مدت زمان فعالیت (دستی یا ثبت‌شده از طریق کرنومتر)
  let durationHours = parseInt(toEnglishDigits(document.getElementById('durationHoursInput')?.value || ''), 10) || 0;
  let durationMinutes = parseInt(toEnglishDigits(document.getElementById('durationMinutesInput')?.value || ''), 10) || 0;
  let durationSeconds = parseInt(toEnglishDigits(document.getElementById('durationSecondsInput')?.value || ''), 10) || 0;

  // اگر ورودی‌های دستی خالی بودند اما کرنومتر دارای زمان اندازه‌گیری شده بود، خودکار خوانده شود
  if (durationHours === 0 && durationMinutes === 0 && durationSeconds === 0 && window.StopwatchState && window.StopwatchState.elapsedTime > 0) {
    const totalSec = Math.round(window.StopwatchState.elapsedTime / 1000);
    durationHours = Math.floor(totalSec / 3600);
    durationMinutes = Math.floor((totalSec % 3600) / 60);
    durationSeconds = totalSec % 60;
    const hrEl = document.getElementById('durationHoursInput');
    const minEl = document.getElementById('durationMinutesInput');
    const secEl = document.getElementById('durationSecondsInput');
    if (hrEl) hrEl.value = durationHours > 0 ? durationHours : '';
    if (minEl) minEl.value = durationMinutes;
    if (secEl) secEl.value = durationSeconds;
    updateDurationFormattedDisplay();
  }

  // اگر فعالیت‌های مستقل در لیست دارای زمان اختصاصی هستند و فیلدهای کلی خالی است، مجموع زمان‌ها محاسبه شود
  const actsWithTime = activities.filter(a => (a.durationTotalSeconds || 0) > 0);
  if (actsWithTime.length > 0 && durationHours === 0 && durationMinutes === 0 && durationSeconds === 0) {
    let sumSec = 0;
    actsWithTime.forEach(a => { sumSec += (a.durationTotalSeconds || 0); });
    durationHours = Math.floor(sumSec / 3600);
    durationMinutes = Math.floor((sumSec % 3600) / 60);
    durationSeconds = sumSec % 60;
  }

  // در صورت روشن بودن کرنومتر، متوقف گردد
  if (window.StopwatchState && window.StopwatchState.isRunning) {
    pauseStopwatch();
  }

  const durationTotalSeconds = (durationHours * 3600) + (durationMinutes * 60) + durationSeconds;
  let durationFormatted = '';
  let durationDigital = '';
  if (durationTotalSeconds > 0) {
    const parts = [];
    if (durationHours > 0) parts.push(`${durationHours} ساعت`);
    if (durationMinutes > 0) parts.push(`${durationMinutes} دقیقه`);
    if (durationSeconds > 0) parts.push(`${durationSeconds} ثانیه`);
    durationFormatted = parts.join(' و ') || (durationSeconds > 0 ? `${durationSeconds} ثانیه` : `${durationMinutes} دقیقه`);

    if (durationSeconds > 0) {
      if (durationHours > 0) {
        durationDigital = `${String(durationHours).padStart(2, '0')}:${String(durationMinutes).padStart(2, '0')}:${String(durationSeconds).padStart(2, '0')}`;
      } else {
        durationDigital = `${String(durationMinutes).padStart(2, '0')}:${String(durationSeconds).padStart(2, '0')}`;
      }
    } else {
      if (durationHours > 0) {
        durationDigital = `${String(durationHours).padStart(2, '0')}:${String(durationMinutes).padStart(2, '0')}`;
      } else {
        durationDigital = `00:${String(durationMinutes).padStart(2, '0')}`;
      }
    }
  }

  const offlineClientId = `graph_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`;
  const rebuildableReplacements = collectRebuildableReplacements(activities, asett, rebuildable);

  const graphRecord = {
    id: offlineClientId,
    offlineId: offlineClientId,
    timestamp: now.getTime(),
    jalaliDate: jalali.dateNumStr,
    jalaliTime: jalali.timeStr,
    jalaliFull: jalali.fullPersian,
    operator: { ...window.AppState.operator },
    asett,
    rebuildable,
    photos: photos,
    reportNotes: reportNotes || '', // توضیحات تکمیلی اختیاری است
    activityType: activityTypeSummary,
    activities: activities,
    conditionalFields: primaryActivity.conditionalFields || {},
    rebuildableReplacements: rebuildableReplacements,
    colleagues: [...window.AppState.colleagues],
    location: { ...window.AppState.currentLocation },
    durationHours: durationHours,
    durationMinutes: durationMinutes,
    durationSeconds: durationSeconds,
    durationTotalSeconds: durationTotalSeconds,
    durationFormatted: durationFormatted,
    durationDigital: durationDigital,
    durationMethod: ((window.StopwatchState && window.StopwatchState.elapsedTime > 0) || actsWithTime.some((a) => String(a.durationMethod || '').includes('کرنومتر')))
      ? 'اتوماتیک (کرنومتر)'
      : (durationTotalSeconds > 0 ? 'دستی' : 'نامشخص'),
    syncStatus: isOnline ? 'synced' : 'pending',
    syncedAt: isOnline ? now.toISOString() : ''
  };

  const saveOfflineAndReset = async (reasonMsg) => {
    try {
      const queuedId = await enqueuePendingGraphRecord(graphRecord);
      if (rebuildableReplacements.length > 0) {
        applyLocalAssetReplacements(rebuildableReplacements);
      }
      showReportSavedBanner();
      try {
        resetGraphForm();
      } catch (resetErr) {
        console.warn('Error resetting graph form after offline save:', resetErr);
      }
      if (typeof updatePendingQueueCount === 'function') await updatePendingQueueCount();
    } catch (idbErr) {
      console.error('Offline queue save failed:', idbErr);
    }
  };

  if (!isOnline) {
    await saveOfflineAndReset();
    return;
  }

  try {
    const savedId = await saveGraphRecord(graphRecord);
    if (rebuildableReplacements.length > 0) {
      applyLocalAssetReplacements(rebuildableReplacements);
    }
    showReportSavedBanner();

    try {
      resetGraphForm();
    } catch (resetErr) {
      console.warn('Error resetting graph form after record save:', resetErr);
    }
    if (typeof updatePendingQueueCount === 'function') await updatePendingQueueCount();
    // اگر گزارش‌های قدیمی‌تری در صف آفلاین مانده‌اند، همگام‌سازی شوند
    if (typeof syncPendingRecords === 'function') syncPendingRecords(true);
  } catch (err) {
    console.warn('Cloud save attempt failed, checking offline fallback:', err);
    if (isOfflineOrNetworkFailure(err)) {
      await saveOfflineAndReset();
      return;
    }
    console.error('Error in saveGraphRecord:', err);
  }
}

function resetGraphForm() {
  console.log('resetGraphForm v3.3.29 called');
  
  const safeSet = (id, val) => {
    try {
      const el = document.getElementById(id);
      if (el) {
        if (el.tagName === 'SELECT') {
          el.value = val || '';
        } else {
          el.value = val;
        }
      }
    } catch (e) {
      console.warn(`Error setting value for ${id}:`, e);
    }
  };
  
  const safeHide = (id) => {
    try {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    } catch (e) {
      console.warn(`Error hiding ${id}:`, e);
    }
  };

  const safeTry = (fn, name) => {
    try {
      if (typeof fn === 'function') fn();
    } catch (e) {
      console.warn(`Error in ${name}:`, e);
    }
  };

  // ۱. پاکسازی ورودی‌های متنی و کشویی
  safeSet('asettInput', '');
  safeHide('clearAsettBtn');
  safeTry(resetRebuildableSelect, 'resetRebuildableSelect');
  
  safeSet('reportNotesInput', '');
  safeSet('activityTypeSelect', '');
  safeSet('customActivityInput', '');
  safeSet('equipmentIdInput', '');
  safeSet('deviceTagInput', '');
  safeSet('referenceToolInput', '');
  safeSet('footageInput', '');
  safeSet('newRebuildableInput', '');
  safeTry(() => clearWarehouseTransfer(true), 'clearWarehouseTransfer');
  safeTry(clearAssemblySelection, 'clearAssemblySelection');
  safeSet('cameraFileInput', '');

  // ۲. پاکسازی منطق فعالیت‌ها و تصاویر
  safeTry(handleActivityChange, 'handleActivityChange');

  if (window.AppState) {
    try {
      window.AppState.addedActivities = [];
      window.AppState.capturedImages = [];
      window.AppState.capturedImageBase64 = null;
      window.AppState.colleagues = [];
    } catch (e) { console.warn('Error resetting AppState:', e); }
  }
  
  safeTry(renderAddedActivitiesList, 'renderAddedActivitiesList');
  safeTry(renderImagePreview, 'renderImagePreview');
  safeTry(renderColleaguesList, 'renderColleaguesList');

  // ۳. پاکسازی تمام ماژول‌های زمان و کرنومتر
  try {
    if (typeof clearDurationInputs === 'function') clearDurationInputs(true);
  } catch (e) { console.warn('Error in clearDurationInputs:', e); }
  
  try {
    if (typeof resetStopwatch === 'function') resetStopwatch(true);
  } catch (e) { console.warn('Error in resetStopwatch:', e); }
  
  try {
    if (typeof resetPendingActivityStopwatch === 'function') resetPendingActivityStopwatch();
  } catch (e) { console.warn('Error in resetPendingActivityStopwatch:', e); }
  
  try {
    if (typeof switchPendingTimeTab === 'function') switchPendingTimeTab('manual');
  } catch (e) { console.warn('Error in switchPendingTimeTab:', e); }

  // ۴. بروزرسانی ساعت و رابط کاربری
  safeTry(updateLiveClock, 'updateLiveClock');
  
  console.log('Form reset completed successfully v3.1.0');
}

// ==========================================
// ۱۰. مدیریت وضعیت آنلاین / آفلاین و همگام‌سازی
// ==========================================
function updateNetworkStatusIndicator() {
  const isOnline = navigator.onLine;
  const badge = document.getElementById('networkStatusBadge');
  const dot = document.getElementById('networkStatusDot');
  const text = document.getElementById('networkStatusText');

  if (isOnline) {
    // طبق درخواست کاربر عبارت «آنلاین» از سربرگ حذف گردید و در حالت آنلاین نشانگر مخفی است
    if (badge) badge.className = 'hidden';
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
    if (text) text.textContent = '';
  } else {
    if (badge) badge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-amber-950/70 border border-amber-500/50 text-amber-300';
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-amber-400 animate-ping';
    if (text) text.textContent = 'آفلاین (محلی)';
  }
}

async function updatePendingQueueCount() {
  try {
    const pendingList = await getPendingGraphQueue();
    const count = pendingList.length;

    const countEl = document.getElementById('pendingQueueCount');
    const badgeEl = document.getElementById('pendingQueueBadge');

    if (countEl) countEl.textContent = count;
    if (badgeEl) {
      if (count > 0) {
        badgeEl.classList.remove('hidden');
      } else {
        badgeEl.classList.add('hidden');
      }
    }
    return count;
  } catch (e) {
    console.error('Queue count check error', e);
    return 0;
  }
}

async function syncPendingRecords(silent = true) {
  if (window._isSyncingPendingGraphs) return;

  const pendingList = await getPendingGraphQueue();
  await updatePendingQueueCount();

  if (pendingList.length === 0) {
    return;
  }

  if (!navigator.onLine) {
    return;
  }

  const c = getCloudDB();
  if (!c || typeof c.saveGraphRecord !== 'function') {
    return;
  }

  window._isSyncingPendingGraphs = true;
  let syncedCount = 0;

  try {
    if (!getCloudState().d1Connected) {
      await refreshCloudConnection(false);
    }
    if (!getCloudState().d1Connected) {
      return;
    }

    for (const rec of pendingList) {
      const payload = {
        ...rec,
        id: rec.offlineId || rec.id,
        syncStatus: 'synced',
        syncedAt: new Date().toISOString(),
      };
      try {
        await c.saveGraphRecord(payload);
        await removePendingGraphFromQueue(rec.offlineId || rec.id);
        syncedCount += 1;
      } catch (itemErr) {
        console.warn('Pending offline sync interrupted for record:', rec.offlineId, itemErr);
        if (isOfflineOrNetworkFailure(itemErr)) {
          break;
        }
        break;
      }
    }

    await updatePendingQueueCount();

    if (syncedCount > 0) {
      // طبق درخواست کاربر، در زمان همگام‌سازی هیچ پیامی نمایش داده نمی‌شود
      if (window.AppState.currentView === 'admin' && typeof loadAdminReports === 'function') {
        loadAdminReports(true);
      }
    }
  } catch (e) {
    console.error('Sync failed', e);
  } finally {
    window._isSyncingPendingGraphs = false;
  }
}

window.addEventListener('online', async () => {
  updateNetworkStatusIndicator();
  await updatePendingQueueCount();
  setTimeout(async () => {
    await refreshCloudConnection(false);
    await syncPendingRecords(true);
  }, 600);
});

window.addEventListener('offline', () => {
  updateNetworkStatusIndicator();
});

window.addEventListener('cloudDataUpdated', (ev) => {
  if (ev && ev.detail && ev.detail.reason === 'status' && getCloudState().d1Connected && navigator.onLine) {
    syncPendingRecords(true);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && navigator.onLine) {
    updatePendingQueueCount().then((cnt) => {
      if (cnt > 0) syncPendingRecords(true);
    });
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'TRIGGER_OFFLINE_SYNC') {
      syncPendingRecords(true);
    }
  });
}

setInterval(() => {
  if (navigator.onLine && !window._isSyncingPendingGraphs) {
    getPendingGraphQueue().then((list) => {
      if (list.length > 0) {
        syncPendingRecords(true);
      }
    });
  }
}, 25000);

// ==========================================
// ۱۱. ساعت و تاریخ زنده
// ==========================================
function updateLiveClock() {
  const clockEl = document.getElementById('liveJalaliDateText');
  if (clockEl) {
    const jalali = getFormattedJalali();
    clockEl.textContent = jalali.fullPersian;
  }
}

// ==========================================
// ۱۱.۱. ماژول زمان فعالیت و کرنومتر صنعتی (Stopwatch)
// ==========================================
window.StopwatchState = {
  isRunning: false,
  startTime: 0,
  elapsedTime: 0, // بر حسب میلی‌ثانیه
  timerInterval: null,
  targetActivityId: null
};

function formatTwoDigits(n) {
  const num = Math.floor(Math.max(0, Number(n) || 0));
  return String(num).padStart(2, '0');
}

function updateStopwatchDisplay() {
  const totalMs = Math.max(0, window.StopwatchState.elapsedTime || 0);
  const totalSeconds = Math.floor(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const millis = Math.floor((totalMs % 1000) / 10);

  const hrStr = formatTwoDigits(hours);
  const minStr = formatTwoDigits(minutes);
  const secStr = formatTwoDigits(seconds);
  const msStr = formatTwoDigits(millis);

  // نمایش در مودال پاپ‌آپ
  const hrEl = document.getElementById('swHours');
  const minEl = document.getElementById('swMinutes');
  const secEl = document.getElementById('swSeconds');
  const msEl = document.getElementById('swMillis');
  if (hrEl) hrEl.textContent = hrStr;
  if (minEl) minEl.textContent = minStr;
  if (secEl) secEl.textContent = secStr;
  if (msEl) msEl.textContent = msStr;

  // نمایش در پنل بازشونده درون کارت
  const cardHrEl = document.getElementById('cardSwHours');
  const cardMinEl = document.getElementById('cardSwMinutes');
  const cardSecEl = document.getElementById('cardSwSeconds');
  const cardMsEl = document.getElementById('cardSwMillis');
  if (cardHrEl) cardHrEl.textContent = hrStr;
  if (cardMinEl) cardMinEl.textContent = minStr;
  if (cardSecEl) cardSecEl.textContent = secStr;
  if (cardMsEl) cardMsEl.textContent = msStr;

  // نمایش در نوار کوچک وضعیت
  const miniDisp = document.getElementById('stopwatchMiniDisplay');
  if (miniDisp) {
    miniDisp.textContent = hours > 0 ? `${hrStr}:${minStr}:${secStr}` : `${minStr}:${secStr}`;
  }
}

function toggleStopwatchStartPause() {
  if (window.StopwatchState.isRunning) {
    pauseStopwatch();
  } else {
    startStopwatch();
  }
}

/**
 * همگام‌سازی و ثبت کاملاً خودکار زمان اندازه‌گیری شده کرنومتر در فیلدهای فرم فعالیت یا فعالیت اختصاصی
 */
function syncStopwatchTimeToFormInputs(showToastNotification = false) {
  const totalMs = Math.max(0, window.StopwatchState.elapsedTime || 0);
  const totalSeconds = Math.round(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  // اگر کرنومتر برای یک فعالیت اختصاصی مشخص راه‌اندازی شده باشد
  if (window.StopwatchState.targetActivityId && window.AppState.addedActivities) {
    const targetAct = window.AppState.addedActivities.find(a => a.id === window.StopwatchState.targetActivityId);
    if (targetAct) {
      targetAct.durationHours = hours;
      targetAct.durationMinutes = minutes;
      targetAct.durationSeconds = seconds;
      targetAct.durationTotalSeconds = totalSeconds;

      const parts = [];
      if (hours > 0) parts.push(`${hours} ساعت`);
      if (minutes > 0) parts.push(`${minutes} دقیقه`);
      if (seconds > 0 && hours === 0) parts.push(`${seconds} ثانیه`);
      targetAct.durationFormatted = parts.join(' و ') || (seconds > 0 ? `${seconds} ثانیه` : `${minutes} دقیقه`);
      targetAct.durationDigital = hours > 0
        ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
        : `00:${String(minutes).padStart(2, '0')}`;
      targetAct.durationMethod = 'کرنومتر';

      // بروزرسانی فیلدهای کارت درون صفحه بدون از بین بردن فوکوس کاربر
      const cardHr = document.getElementById(`actCardHr_${targetAct.id}`);
      const cardMin = document.getElementById(`actCardMin_${targetAct.id}`);
      if (cardHr && document.activeElement !== cardHr) cardHr.value = hours > 0 ? hours : '';
      if (cardMin && document.activeElement !== cardMin) cardMin.value = minutes;

      const cardBadge = document.getElementById(`actCardBadge_${targetAct.id}`);
      if (cardBadge) {
        cardBadge.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 shadow-sm"><svg class="w-3.5 h-3.5 text-emerald-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg><span>${escapeHtml(targetAct.durationFormatted || targetAct.durationDigital)}</span><span class="text-[10px] text-emerald-400/80 font-sans font-normal border-r border-emerald-500/40 pr-1.5 mr-0.5">(${escapeHtml(targetAct.durationMethod)})</span></span>`;
      }

      recalculateTotalActivitiesDuration();

      if (showToastNotification && totalSeconds > 0) {
        showToast(`✓ مدت زمان (${targetAct.durationFormatted}) برای فعالیت «${targetAct.type}» ثبت شد.`, 'success');
      }
      return;
    }
  }

  const hrInput = document.getElementById('durationHoursInput');
  const minInput = document.getElementById('durationMinutesInput');
  const secInput = document.getElementById('durationSecondsInput');

  if (hrInput) hrInput.value = hours > 0 ? hours : '';
  if (minInput) minInput.value = minutes;
  if (secInput) secInput.value = seconds;

  updateDurationFormattedDisplay();

  if (showToastNotification && totalSeconds > 0) {
    const parts = [];
    if (hours > 0) parts.push(`${hours} ساعت`);
    if (minutes > 0) parts.push(`${minutes} دقیقه`);
    if (seconds > 0 && hours === 0) parts.push(`${seconds} ثانیه`);
    const formatted = parts.join(' و ') || `${seconds} ثانیه`;
    showToast(`✓ مدت زمان (${formatted}) به‌صورت خودکار در فرم ثبت گردید.`, 'success');
  }
}

function startStopwatch() {
  if (window.StopwatchState.isRunning) return;
  window.StopwatchState.isRunning = true;
  window.StopwatchState.startTime = Date.now() - (window.StopwatchState.elapsedTime || 0);

  if (window.StopwatchState.timerInterval) {
    clearInterval(window.StopwatchState.timerInterval);
  }

  let lastSyncSec = -1;
  window.StopwatchState.timerInterval = setInterval(() => {
    window.StopwatchState.elapsedTime = Math.max(0, Date.now() - window.StopwatchState.startTime);
    updateStopwatchDisplay();

    // همگام‌سازی و ثبت خودکار لحظه‌ای در فرم با هر ثانیه پیشروی کرنومتر
    const currentSec = Math.floor(window.StopwatchState.elapsedTime / 1000);
    if (currentSec !== lastSyncSec) {
      lastSyncSec = currentSec;
      syncStopwatchTimeToFormInputs(false);
    }
  }, 40);

  updateStopwatchUIState(true);
}

function pauseStopwatch() {
  if (!window.StopwatchState.isRunning) return;
  window.StopwatchState.isRunning = false;
  if (window.StopwatchState.timerInterval) {
    clearInterval(window.StopwatchState.timerInterval);
    window.StopwatchState.timerInterval = null;
  }
  if (window.StopwatchState.startTime > 0) {
    window.StopwatchState.elapsedTime = Math.max(0, Date.now() - window.StopwatchState.startTime);
  }
  updateStopwatchDisplay();
  updateStopwatchUIState(false);

  // ثبت خودکار و قطعی زمان به محض توقف
  syncStopwatchTimeToFormInputs(true);
}

function resetStopwatch(silent = false) {
  pauseStopwatch();
  window.StopwatchState.elapsedTime = 0;
  window.StopwatchState.startTime = 0;
  updateStopwatchDisplay();
  const setHour = document.getElementById('swSetHoursInput');
  const setMin = document.getElementById('swSetMinutesInput');
  const setSec = document.getElementById('swSetSecondsInput');
  if (setHour) setHour.value = '';
  if (setMin) setMin.value = '';
  if (setSec) setSec.value = '';
  updateStopwatchUIState(false);
  clearDurationInputs();
  if (!silent) {
    showToast('زمان کرنومتر صفر شد (RESET).', 'info');
  }
}

/**
 * کلید هوشمند SET:
 * ۱. اگر کاربر در فیلدهای تنظیم دستی مودال مقداری وارد کرده باشد -> کرنومتر بر اساس آن تنظیم می‌شود.
 * ۲. اگر کرنومتر در حال کار بوده یا زمانی اندازه‌گیری کرده باشد -> زمان فعلی روی فیلدهای ساعت، دقیقه و ثانیه فرم ثبت می‌شود.
 * ۳. اگر کرنومتر صفر باشد و فیلدهای فرم مقداری داشته باشند -> کرنومتر بر اساس مقادیر فرم تنظیم می‌شود.
 */
function handleStopwatchSet(customHour, customMin, customSec) {
  let hourVal = (customHour !== undefined && customHour !== null) ? parseInt(toEnglishDigits(String(customHour)), 10) : null;
  let minVal = (customMin !== undefined && customMin !== null) ? parseInt(toEnglishDigits(String(customMin)), 10) : null;
  let secVal = (customSec !== undefined && customSec !== null) ? parseInt(toEnglishDigits(String(customSec)), 10) : null;

  // ۱. بررسی ورودی‌های تنظیم در مودال (swSetHoursInput, swSetMinutesInput, swSetSecondsInput)
  if (hourVal === null || isNaN(hourVal)) {
    const swHrEl = document.getElementById('swSetHoursInput');
    if (swHrEl && swHrEl.value.trim() !== '') {
      hourVal = parseInt(toEnglishDigits(swHrEl.value.trim()), 10);
    }
  }
  if (minVal === null || isNaN(minVal)) {
    const swMinEl = document.getElementById('swSetMinutesInput');
    if (swMinEl && swMinEl.value.trim() !== '') {
      minVal = parseInt(toEnglishDigits(swMinEl.value.trim()), 10);
    }
  }
  if (secVal === null || isNaN(secVal)) {
    const swSecEl = document.getElementById('swSetSecondsInput');
    if (swSecEl && swSecEl.value.trim() !== '') {
      secVal = parseInt(toEnglishDigits(swSecEl.value.trim()), 10);
    }
  }

  // ۲. اگر مقادیر دلخواه دستی وارد شده باشد -> کرنومتر بر اساس آن مقداردهی اولیه می‌شود
  const totalInputSec = ((hourVal || 0) * 3600) + ((minVal || 0) * 60) + (secVal || 0);
  if (totalInputSec > 0) {
    pauseStopwatch();
    const h = Math.max(0, hourVal || 0);
    const m = Math.max(0, minVal || 0);
    const s = Math.max(0, Math.min(59, secVal || 0));
    window.StopwatchState.elapsedTime = ((h * 3600) + (m * 60) + s) * 1000;
    window.StopwatchState.startTime = Date.now() - window.StopwatchState.elapsedTime;
    updateStopwatchDisplay();

    // همزمان ورودی‌های فرم اصلی را هم تنظیم می‌کنیم
    const formHr = document.getElementById('durationHoursInput');
    const formMin = document.getElementById('durationMinutesInput');
    const formSec = document.getElementById('durationSecondsInput');
    if (formHr) formHr.value = h > 0 ? h : '';
    if (formMin) formMin.value = m;
    if (formSec) formSec.value = s;
    updateDurationFormattedDisplay();

    const parts = [];
    if (h > 0) parts.push(`${h} ساعت`);
    if (m > 0) parts.push(`${m} دقیقه`);
    if (s > 0 && h === 0) parts.push(`${s} ثانیه`);
    const formatted = parts.join(' و ') || `${s} ثانیه`;

    showToast(`زمان کرنومتر روی ${formatted} تنظیم (SET) شد.`, 'info');
    return;
  }

  // ۳. اگر کرنومتر زمانی اندازه‌گیری کرده باشد (یا در حال کار باشد)
  if (window.StopwatchState.elapsedTime > 0) {
    applyStopwatchTimeToForm();
    return;
  }

  showToast('لطفاً دکمه شروع کرنومتر را بزنید یا ساعت و دقیقه مورد نظر را وارد نمایید.', 'info');
}

function syncStopwatchFromFormInputs() {
  // بر اساس درخواست: مقادیر وارد شده به صورت دستی در ماژول زمان به زمان شروع کرنومتر اضافه نمی‌شوند و کرنومتر همواره از صفر آغاز می‌گردد
}

function applyStopwatchTimeToForm() {
  if (window.StopwatchState.isRunning) {
    pauseStopwatch();
  } else {
    syncStopwatchTimeToFormInputs(true);
  }

  closeStopwatchModal();

  const panel = document.getElementById('stopwatchEmbeddedPanel');
  const btnText = document.getElementById('openStopwatchBtnText');
  if (panel && !panel.classList.contains('hidden')) {
    panel.classList.add('hidden');
    panel.classList.remove('stopwatch-3d-rotate');
    if (btnText) btnText.textContent = 'کرنومتر دیجیتال (ثبت خودکار)';
  }
}

/**
 * ذخیره مدت زمان فعالیت (دکمه اختصاصی ذخیره در ماژول مدت زمان فعالیت)
 */
function saveDurationTime() {
  let durationHours = parseInt(toEnglishDigits(document.getElementById('durationHoursInput')?.value || ''), 10) || 0;
  let durationMinutes = parseInt(toEnglishDigits(document.getElementById('durationMinutesInput')?.value || ''), 10) || 0;
  let durationSeconds = parseInt(toEnglishDigits(document.getElementById('durationSecondsInput')?.value || ''), 10) || 0;

  let totalSec = (durationHours * 3600) + (durationMinutes * 60) + durationSeconds;

  // اگر ورودی‌های دستی خالی بودند اما کرنومتر دارای زمان اندازه‌گیری شده بود، از کرنومتر استخراج گردد
  if (totalSec === 0 && window.StopwatchState && window.StopwatchState.elapsedTime > 0) {
    if (window.StopwatchState.isRunning) {
      pauseStopwatch();
    }
    const elapsedSec = Math.round(window.StopwatchState.elapsedTime / 1000);
    durationHours = Math.floor(elapsedSec / 3600);
    durationMinutes = Math.floor((elapsedSec % 3600) / 60);
    durationSeconds = elapsedSec % 60;

    const hrEl = document.getElementById('durationHoursInput');
    const minEl = document.getElementById('durationMinutesInput');
    const secEl = document.getElementById('durationSecondsInput');
    if (hrEl) hrEl.value = durationHours > 0 ? durationHours : '';
    if (minEl) minEl.value = durationMinutes;
    if (secEl) secEl.value = durationSeconds;

    totalSec = elapsedSec;
  }

  if (totalSec === 0) {
    showToast('لطفاً ساعت و دقیقه را به صورت دستی وارد نمایید یا با دکمه کرنومتر زمان را ثبت فرمایید.', 'warning');
    return;
  }

  updateDurationFormattedDisplay();

  const parts = [];
  if (durationHours > 0) parts.push(`${durationHours} ساعت`);
  if (durationMinutes > 0) parts.push(`${durationMinutes} دقیقه`);
  if (durationSeconds > 0) parts.push(`${durationSeconds} ثانیه`);
  const formatted = parts.join(' و ') || (durationSeconds > 0 ? `${durationSeconds} ثانیه` : `${durationMinutes} دقیقه`);

  showToast(`مدت زمان فعالیت با موفقیت ذخیره شد: ${formatted}`, 'success');
}

/**
 * باز یا بسته کردن پنل بازشونده مستقیم کرنومتر درون کارت با جلوه سه‌بعدی چرخشی
 */
function toggleStopwatchPanel() {
  const panel = document.getElementById('stopwatchEmbeddedPanel');
  const btn = document.getElementById('openStopwatchBtn');
  const btnText = document.getElementById('openStopwatchBtnText');
  if (!panel) {
    openStopwatchModal();
    return;
  }

  const isHidden = panel.classList.contains('hidden');
  if (isHidden) {
    panel.classList.remove('hidden');
    // اعمال انیمیشن سه‌بعدی چرخشی جذاب با هر بار باز شدن
    panel.classList.remove('stopwatch-3d-rotate');
    void panel.offsetWidth;
    panel.classList.add('stopwatch-3d-rotate');

    // چرخش سه‌بعدی آیکون دکمه
    const btnIcon = btn ? btn.querySelector('svg') : null;
    if (btnIcon) {
      btnIcon.classList.remove('spin-3d-btn');
      void btnIcon.offsetWidth;
      btnIcon.classList.add('spin-3d-btn');
    }

    if (btnText) btnText.textContent = 'بستن کرنومتر ✕';

    // مقدار دستی وارد شده به هیچ عنوان به کرنومتر اضافه نمی‌شود و کرنومتر از صفر (یا زمان قبلی خودش) شروع می‌شود
    updateStopwatchDisplay();
    updateStopwatchUIState(window.StopwatchState.isRunning);
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } else {
    panel.classList.add('hidden');
    panel.classList.remove('stopwatch-3d-rotate');
    if (btnText) btnText.textContent = 'کرنومتر دیجیتال (ثبت خودکار)';
    if (window.StopwatchState && window.StopwatchState.elapsedTime > 0) {
      syncStopwatchTimeToFormInputs(false);
    }
  }
}
window.toggleStopwatchPanel = toggleStopwatchPanel;

function openStopwatchModal() {
  const modal = document.getElementById('stopwatchModal');
  if (modal) {
    modal.classList.remove('hidden');
    const modalBox = modal.querySelector('.bg-slate-900') || modal.firstElementChild;
    if (modalBox) {
      modalBox.classList.remove('stopwatch-3d-rotate');
      void modalBox.offsetWidth;
      modalBox.classList.add('stopwatch-3d-rotate');
    }
    // زمان دستی به کرنومتر اضافه نمی‌شود و کرنومتر از صفر آغاز می‌گردد
    updateStopwatchDisplay();
    updateStopwatchUIState(window.StopwatchState.isRunning);
  }
}
window.openStopwatchModal = openStopwatchModal;

function closeStopwatchModal() {
  const modal = document.getElementById('stopwatchModal');
  if (modal) modal.classList.add('hidden');
  // ثبت خودکار زمان اندازه‌گیری شده به محض بستن مودال
  if (window.StopwatchState && window.StopwatchState.elapsedTime > 0) {
    syncStopwatchTimeToFormInputs(false);
  }
}
window.closeStopwatchModal = closeStopwatchModal;

function updateStopwatchUIState(isRunning) {
  // بروزرسانی همزمان دکمه‌ها در پنل کارت و در مودال
  ['sw', 'cardSw'].forEach(prefix => {
    const btn = document.getElementById(`${prefix}StartPauseBtn`);
    const text = document.getElementById(`${prefix}StartPauseText`);
    const iconStart = document.getElementById(`${prefix}StartIcon`);
    const iconPause = document.getElementById(`${prefix}PauseIcon`);
    const statusDot = document.getElementById(`${prefix}StatusDot`);
    const statusText = document.getElementById(`${prefix}StatusText`);

    if (isRunning) {
      if (text) text.textContent = 'توقف و ثبت خودکار زمان ⏸';
      if (iconStart) iconStart.classList.add('hidden');
      if (iconPause) iconPause.classList.remove('hidden');
      if (btn) {
        btn.classList.remove('from-emerald-500', 'to-teal-600', 'hover:from-emerald-400');
        btn.classList.add('from-amber-500', 'to-amber-600', 'hover:from-amber-400');
      }
      if (statusDot) {
        statusDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse';
      }
      if (statusText) {
        statusText.textContent = 'در حال زمان‌سنجی... (ثبت خودکار لحظه‌ای)';
        statusText.className = 'text-emerald-400 font-bold';
      }
    } else {
      const hasTime = window.StopwatchState && window.StopwatchState.elapsedTime > 0;
      if (text) text.textContent = hasTime ? 'ادامه زمان‌سنجی (ثبت خودکار)' : 'شروع اندازه‌گیری زمان (ثبت خودکار)';
      if (iconStart) iconStart.classList.remove('hidden');
      if (iconPause) iconPause.classList.add('hidden');
      if (btn) {
        btn.classList.remove('from-amber-500', 'to-amber-600', 'hover:from-amber-400');
        btn.classList.add('from-emerald-500', 'to-teal-600', 'hover:from-emerald-400');
      }
      if (statusDot) {
        statusDot.className = hasTime ? 'w-2.5 h-2.5 rounded-full bg-emerald-400' : 'w-2.5 h-2.5 rounded-full bg-slate-500';
      }
      if (statusText) {
        statusText.textContent = hasTime ? 'زمان متوقف و در فرم ثبت شد ✓' : 'آماده زمان‌سنجی (ثبت خودکار)';
        statusText.className = hasTime ? 'text-emerald-300 font-bold' : 'text-slate-400 font-medium';
      }
    }
  });

  const indicator = document.getElementById('stopwatchRunningIndicator');
  if (indicator) {
    if (isRunning) {
      indicator.classList.remove('hidden');
      indicator.classList.add('inline-flex');
    } else {
      const hasTime = window.StopwatchState && window.StopwatchState.elapsedTime > 0;
      if (hasTime) {
        indicator.classList.remove('hidden');
        indicator.classList.add('inline-flex');
      } else {
        indicator.classList.add('hidden');
        indicator.classList.remove('inline-flex');
      }
    }
  }
}

// گوش دادن به تغییر دید تب برای همگام‌سازی فوری زمان پس از قفل گوشی یا بازگشت به تب
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && window.StopwatchState && window.StopwatchState.isRunning) {
    window.StopwatchState.elapsedTime = Math.max(0, Date.now() - window.StopwatchState.startTime);
    updateStopwatchDisplay();
  }
});

function updateDurationFormattedDisplay() {
  const hrInput = document.getElementById('durationHoursInput');
  const minInput = document.getElementById('durationMinutesInput');
  const secInput = document.getElementById('durationSecondsInput');

  const hrVal = parseInt(toEnglishDigits(hrInput?.value || ''), 10) || 0;
  const minVal = parseInt(toEnglishDigits(minInput?.value || ''), 10) || 0;
  const secVal = parseInt(toEnglishDigits(secInput?.value || ''), 10) || 0;
  const badge = document.getElementById('durationSummaryBadge');
  const text = document.getElementById('durationFormattedText');
  const digital = document.getElementById('durationDigitalText');

  const totalSeconds = (hrVal * 3600) + (minVal * 60) + secVal;

  if (totalSeconds > 0) {
    if (badge) {
      badge.classList.remove('hidden');
      badge.classList.add('flex');
    }
    const parts = [];
    if (hrVal > 0) parts.push(`${hrVal} ساعت`);
    if (minVal > 0) parts.push(`${minVal} دقیقه`);
    if (secVal > 0) parts.push(`${secVal} ثانیه`);
    const formatted = parts.join(' و ') || (secVal > 0 ? `${secVal} ثانیه` : `${minVal} دقیقه`);

    if (text) text.textContent = formatted;
    if (digital) {
      if (secVal > 0) {
        // برای کرنومتر (شامل ثانیه)
        if (hrVal > 0) {
          digital.textContent = `${formatTwoDigits(hrVal)}:${formatTwoDigits(minVal)}:${formatTwoDigits(secVal)}`;
        } else {
          digital.textContent = `${formatTwoDigits(minVal)}:${formatTwoDigits(secVal)}`;
        }
      } else {
        // برای ثبت دستی زمان (فقط ساعت و دقیقه)
        if (hrVal > 0) {
          digital.textContent = `${formatTwoDigits(hrVal)}:${formatTwoDigits(minVal)}`;
        } else {
          digital.textContent = `00:${formatTwoDigits(minVal)}`;
        }
      }
    }
  } else {
    if (badge) {
      badge.classList.add('hidden');
      badge.classList.remove('flex');
    }
  }
}

function clearDurationInputs(silent = false) {
  const hrInput = document.getElementById('durationHoursInput');
  const minInput = document.getElementById('durationMinutesInput');
  const secInput = document.getElementById('durationSecondsInput');
  if (hrInput) hrInput.value = '';
  if (minInput) minInput.value = '';
  if (secInput) secInput.value = '';
  updateDurationFormattedDisplay();
  if (!silent) {
    showToast('مقادیر زمان فعالیت پاکسازی شد.', 'info');
  }
}

// ==========================================
// ۱۲. احراز هویت و ورود به پنل ادمین
// ==========================================
var SUPER_ADMIN = {
  username: 'admin',
  password: 'Ehsan2559',
  fullName: 'احسان ابوالقاسمی (مدیر نرم افزار )',
  isSuperAdmin: true,
  unit: 'کل واحدها',
  supervision: 'کل سرپرستی‌ها',
  permissions: {
    orgManage: true,
    adminManage: true,
    backup: true,
    personnelManage: true,
    assetRebuildable: true
  }
};

var MANAGER_ADMIN = {
  username: '417734',
  password: '3344',
  fullName: 'مهندس محسن جعفری (مدیراتوماسیون و ارتباطات )',
  isSuperAdmin: true,
  unit: 'کل واحدها',
  supervision: 'کل سرپرستی‌ها',
  permissions: {
    orgManage: true,
    adminManage: true,
    backup: true,
    personnelManage: true,
    assetRebuildable: true
  }
};

function isMasterAdmin(user) {
  if (!user) user = window.AppState ? window.AppState.currentUser : null;
  if (!user) {
    const st = getCloudState();
    if (st.adminSignedIn && st.adminProfile) user = st.adminProfile;
  }
  if (!user) return false;
  return user.username === 'admin' || user.username === '417734' || user.username === '417737' || user.isSuperAdmin === true;
}

function canAccessOrgManage(user) {
  if (isMasterAdmin(user)) return true;
  if (!user) user = window.AppState ? window.AppState.currentUser : null;
  return !!(user && user.permissions && user.permissions.orgManage);
}

function canAccessAdminManage(user) {
  if (isMasterAdmin(user)) return true;
  if (!user) user = window.AppState ? window.AppState.currentUser : null;
  return !!(user && user.permissions && user.permissions.adminManage);
}

function canAccessBackup(user) {
  if (isMasterAdmin(user)) return true;
  if (!user) user = window.AppState ? window.AppState.currentUser : null;
  return !!(user && user.permissions && user.permissions.backup);
}

function canAccessPersonnelManage(user) {
  if (isMasterAdmin(user)) return true;
  if (!user) user = window.AppState ? window.AppState.currentUser : null;
  return !!(user && user.permissions && user.permissions.personnelManage);
}

function canAccessAssetRebuildable(user) {
  if (isMasterAdmin(user)) return true;
  if (!user) user = window.AppState ? window.AppState.currentUser : null;
  return user && user.permissions ? user.permissions.assetRebuildable !== false : false;
}

window.isMasterAdmin = isMasterAdmin;
window.canAccessOrgManage = canAccessOrgManage;
window.canAccessAdminManage = canAccessAdminManage;
window.canAccessBackup = canAccessBackup;
window.canAccessPersonnelManage = canAccessPersonnelManage;
window.canAccessAssetRebuildable = canAccessAssetRebuildable;

function checkAdminAuthSession() {
  const st = getCloudState();
  if (st.adminSignedIn && st.adminProfile) {
    window.AppState.currentUser = { ...st.adminProfile };
    try {
      sessionStorage.setItem('automation_admin_session', JSON.stringify(window.AppState.currentUser));
    } catch (e) {}
    return true;
  }
  return false;
}

// ==========================================
// بنر ۳ ثانیه‌ای ورود به صفحه مدیران با تیتر اختصاصی
// ==========================================
var adminWelcomeBannerTimer = null;
var adminWelcomeBannerInterval = null;

function showAdminWelcomeBanner(displayName) {
  const banner = document.getElementById('adminWelcomeBanner');
  const titleEl = document.getElementById('adminWelcomeBannerTitle');
  const progressBar = document.getElementById('adminWelcomeBannerProgressBar');
  const countdownEl = document.getElementById('adminWelcomeBannerCountdown');

  if (!banner || !titleEl) return;

  if (adminWelcomeBannerTimer) {
    clearTimeout(adminWelcomeBannerTimer);
    adminWelcomeBannerTimer = null;
  }
  if (adminWelcomeBannerInterval) {
    clearInterval(adminWelcomeBannerInterval);
    adminWelcomeBannerInterval = null;
  }

  // تیتر دقیقاً مطابق با متن درخواستی کاربر:
  // "{نام کاربر} عزیز به سیستم ثبت گراف مدیریت اتوماسیون و ارتباطات خوش آمدید"
  titleEl.textContent = `${displayName} عزیز به سیستم ثبت گراف مدیریت اتوماسیون و ارتباطات خوش آمدید`;

  // بازنشانی وضعیت اولیه نوار و شمارنده
  if (countdownEl) countdownEl.textContent = '۳ ثانیه';
  if (progressBar) {
    progressBar.style.transition = 'none';
    progressBar.style.width = '100%';
  }

  banner.classList.remove('hidden');
  banner.classList.remove('translate-y-0', 'opacity-100');
  banner.classList.add('-translate-y-2', 'opacity-0');

  // اجرای انیمیشن ورود و نوار پیشرفت
  setTimeout(() => {
    banner.classList.remove('-translate-y-2', 'opacity-0');
    banner.classList.add('translate-y-0', 'opacity-100');

    setTimeout(() => {
      if (progressBar) {
        progressBar.style.transition = 'width 3000ms linear';
        progressBar.style.width = '0%';
      }
    }, 40);
  }, 20);

  let remaining = 3;
  adminWelcomeBannerInterval = setInterval(() => {
    remaining--;
    if (countdownEl) {
      if (remaining > 0) {
        countdownEl.textContent = `${remaining} ثانیه`;
      } else {
        countdownEl.textContent = '۰ ثانیه';
      }
    }
  }, 1000);

  // بسته شدن خودکار بنر دقیقاً پس از ۳ ثانیه (۳۰۰۰ میلی‌ثانیه)
  adminWelcomeBannerTimer = setTimeout(() => {
    closeAdminWelcomeBanner();
  }, 3000);
}

function closeAdminWelcomeBanner() {
  const banner = document.getElementById('adminWelcomeBanner');
  if (adminWelcomeBannerTimer) {
    clearTimeout(adminWelcomeBannerTimer);
    adminWelcomeBannerTimer = null;
  }
  if (adminWelcomeBannerInterval) {
    clearInterval(adminWelcomeBannerInterval);
    adminWelcomeBannerInterval = null;
  }
  if (!banner) return;

  banner.classList.remove('translate-y-0', 'opacity-100');
  banner.classList.add('-translate-y-2', 'opacity-0');
  setTimeout(() => {
    banner.classList.add('hidden');
  }, 500);
}
window.closeAdminWelcomeBanner = closeAdminWelcomeBanner;
window.showAdminWelcomeBanner = showAdminWelcomeBanner;

// اسلاید ۳ ثانیه‌ای ورود مدیران (نگهداری برای سازگاری کامل)
function showAdminWelcomeSlide(displayName, callback) {
  const modal = document.getElementById('adminWelcomeSlideModal');
  const messageEl = document.getElementById('adminWelcomeMessageText');
  const progressBar = document.getElementById('adminWelcomeProgressBar');
  const countdownEl = document.getElementById('adminWelcomeCountdown');

  if (!modal || !messageEl) {
    if (typeof callback === 'function') callback();
    return;
  }

  // پیام اختصاصی دقیق طبق درخواست کاربر
  messageEl.textContent = `${displayName} عزیز به سیستم ثبت گراف مدیریت اتوماسیون و ارتباطات خوش آمدید`;

  if (progressBar) {
    progressBar.style.transition = 'none';
    progressBar.style.width = '0%';
  }
  if (countdownEl) {
    countdownEl.textContent = '۳ ثانیه';
  }

  modal.classList.remove('hidden');
  modal.classList.remove('opacity-0');

  setTimeout(() => {
    if (progressBar) {
      progressBar.style.transition = 'width 3000ms linear';
      progressBar.style.width = '100%';
    }
  }, 40);

  let secondsLeft = 3;
  const interval = setInterval(() => {
    secondsLeft--;
    if (countdownEl && secondsLeft > 0) {
      countdownEl.textContent = `${secondsLeft} ثانیه`;
    }
  }, 1000);

  setTimeout(() => {
    clearInterval(interval);
    modal.classList.add('opacity-0');
    setTimeout(() => {
      modal.classList.add('hidden');
      modal.classList.remove('opacity-0');
      if (typeof callback === 'function') callback();
    }, 300);
  }, 3000);
}

async function loginAdminWithVerifiedGoogle() {
  if (checkAdminAuthSession()) {
    switchToAdminView();
  } else {
    openModal('loginModal');
  }
}

async function handleAdminLogin(e) {
  e.preventDefault();
  const user = (document.getElementById('loginUsername')?.value || '').trim();
  const pass = (document.getElementById('loginPassword')?.value || '').trim();

  if (!user || !pass) {
    showToast('لطفاً نام کاربری و رمز عبور را وارد نمایید.', 'error');
    return;
  }

  const c = getCloudDB();
  if (!c || typeof c.adminLogin !== 'function') {
    showToast('هسته اتصال کلادفلر هنوز بارگذاری نشده است.', 'warning');
    return;
  }

  try {
    const adminProfile = await c.adminLogin(user, pass);
    window.AppState.currentUser = { ...adminProfile };
    try {
      sessionStorage.setItem('automation_admin_session', JSON.stringify(window.AppState.currentUser));
    } catch (err) {}
    closeModal('loginModal');
    const form = document.getElementById('adminLoginForm');
    if (form) form.reset();
    switchToAdminView();
    showAdminWelcomeBanner(adminProfile.fullName || adminProfile.username);
  } catch (err) {
    console.warn('Admin D1 login failed:', err);
    showToast(err?.message || 'نام کاربری یا رمز عبور نادرست است', 'error');
  }
}

async function handleAdminLogout() {
  const c = getCloudDB();
  if (c && typeof c.adminLogout === 'function') {
    try {
      await c.adminLogout();
    } catch (e) {}
  }
  window.AppState.currentUser = null;
  try {
    sessionStorage.removeItem('automation_admin_session');
  } catch (e) {}
  showToast('با موفقیت از پنل مدیریت خارج شدید', 'info');
  switchToHomeView();
}

function openAdminAccess() {
  updateCloudAuthUI();
  if (checkAdminAuthSession()) {
    switchToAdminView();
  } else {
    openModal('loginModal');
  }
}

// ==========================================
// ۱۳. پنل ادمین: سوئیچ نماها
// ==========================================
function switchToHomeView() {
  window.AppState.currentView = 'home';
  document.getElementById('homeViewSection').classList.remove('hidden');
  document.getElementById('adminViewSection').classList.add('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchToAdminView() {
  window.AppState.currentView = 'admin';
  document.getElementById('homeViewSection').classList.add('hidden');
  document.getElementById('adminViewSection').classList.remove('hidden');

  const user = window.AppState.currentUser;
  renderAdminUserHeaderInfo(user);

  // تنها کاربر admin و مدیرانی که در زمان تعریف مجوز ماژول‌ها را دریافت کرده‌اند به این تب‌ها دسترسی دارند
  const canOrg = canAccessOrgManage(user);
  const canAdmin = canAccessAdminManage(user);
  const canBackup = canAccessBackup(user);
  const canPersonnel = canAccessPersonnelManage(user);
  const canAsset = canAccessAssetRebuildable(user);

  const adminManageTab = document.getElementById('tabBtnAdminManage');
  const orgManageTab = document.getElementById('tabBtnOrgManage');
  const backupTab = document.getElementById('tabBtnBackup');
  const personnelTab = document.getElementById('tabBtnPersonnelManage');
  const assetRebuildableTab = document.getElementById('tabBtnAssetRebuildable');

  if (adminManageTab) {
    if (canAdmin) adminManageTab.classList.remove('hidden');
    else adminManageTab.classList.add('hidden');
  }
  if (orgManageTab) {
    if (canOrg) orgManageTab.classList.remove('hidden');
    else orgManageTab.classList.add('hidden');
  }
  if (backupTab) {
    if (canBackup) backupTab.classList.remove('hidden');
    else backupTab.classList.add('hidden');
  }
  if (personnelTab) {
    if (canPersonnel) personnelTab.classList.remove('hidden');
    else personnelTab.classList.add('hidden');
  }
  if (assetRebuildableTab) {
    if (canAsset) assetRebuildableTab.classList.remove('hidden');
    else assetRebuildableTab.classList.add('hidden');
  }

  showAdminTab('reports');
  updateAdminFilterDropdowns();
  loadAdminReports();
  if (canAdmin) {
    loadAdminUsersList();
    populateOrgDropdowns();
  }
  if (canOrg) {
    renderOrgManagementUI();
    populateOrgDropdowns();
  }
  if (canPersonnel) {
    renderPersonnelTable();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAdminUserHeaderInfo(user) {
  const titleEl = document.getElementById('adminUserTitle');
  const scopeBadgeEl = document.getElementById('adminUserScopeBadge');
  const scopeDetailEl = document.getElementById('adminUserScopeDetail');

  if (!user) return;

  const isSuperAdmin = isMasterAdmin(user);
  if (titleEl) {
    if (user.username === '417734' || user.username === '417737') {
      titleEl.textContent = MANAGER_ADMIN.fullName;
    } else if (user.username === 'admin') {
      titleEl.textContent = SUPER_ADMIN.fullName;
    } else {
      titleEl.textContent = user.fullName || user.username;
    }
  }

  const userSup = (user.supervision || '').trim();
  const userUnit = (user.unit || '').trim();
  const isGlobalSup = isSuperAdmin || !userSup || userSup === 'همه سرپرستی‌ها' || userSup === 'کل سرپرستی‌ها';
  const isGlobalUnit = isSuperAdmin || !userUnit || userUnit === 'همه واحدها' || userUnit === 'کل واحدها' || userUnit === 'همه واحدهای سرپرستی';

  if (scopeBadgeEl) {
    if (isGlobalSup && isGlobalUnit) {
      scopeBadgeEl.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-300';
      scopeBadgeEl.textContent = 'دسترسی کامل (کل سازمان)';
    } else if (!isGlobalSup && isGlobalUnit) {
      scopeBadgeEl.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-bold bg-blue-500/10 border border-blue-500/30 text-blue-300';
      scopeBadgeEl.textContent = `حوزه سرپرستی: ${userSup} (همه واحدها)`;
    } else if (!isGlobalSup && !isGlobalUnit) {
      scopeBadgeEl.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-bold bg-amber-500/10 border border-amber-500/30 text-amber-300';
      scopeBadgeEl.textContent = `حوزه اختصاصی: ${userSup} / ${userUnit}`;
    } else {
      scopeBadgeEl.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-bold bg-amber-500/10 border border-amber-500/30 text-amber-300';
      scopeBadgeEl.textContent = `واحد اختصاصی: ${userUnit}`;
    }
  }

  if (scopeDetailEl) {
    if (isGlobalSup && isGlobalUnit) {
      scopeDetailEl.textContent = 'دسترسی نامحدود به گزارش‌های تمامی سرپرستی‌ها و واحدها';
    } else if (!isGlobalSup && isGlobalUnit) {
      scopeDetailEl.textContent = `فقط مجاز به مشاهده گزارش‌های زیرمجموعه سرپرستی ${userSup}`;
    } else if (!isGlobalSup && !isGlobalUnit) {
      scopeDetailEl.textContent = `فقط مجاز به مشاهده گزارش‌های واحد ${userUnit}`;
    } else {
      scopeDetailEl.textContent = `محدود به واحد ${userUnit}`;
    }
  }
}

// ==========================================
// ۱۴. پنل ادمین: ارزیابی سطوح دسترسی (RBAC) و گزارش‌گیری
// ==========================================

/**
 * بررسی دسترسی مجاز مدیر به یک رکورد گزارش
 * طبق دستور صریح کاربر:
 * ۱. اگر مدیری برای همه سرپرستی‌ها و همه واحدها تعریف شود -> دسترسی به تمام اطلاعات
 * ۲. اگر مدیری برای یک سرپرستی خاص و همه واحدهای آن سرپرستی تعریف شود -> دسترسی به اطلاعات کل زیرمجموعه همان سرپرستی
 * ۳. اگر مدیری برای یک سرپرستی و یک واحد خاص تعریف شود -> فقط و فقط به اطلاعات همان واحد دسترسی دارد
 */
function isRecordAccessibleByAdmin(record, user) {
  if (!user) return false;
  if (user.isSuperAdmin || user.username === 'admin') {
    return true; // مدیر ارشد سیستم بدون محدودیت
  }

  const userSup = (user.supervision || '').trim();
  const userUnit = (user.unit || '').trim();

  const isGlobalSup = !userSup || userSup === 'همه سرپرستی‌ها' || userSup === 'کل سرپرستی‌ها' || userSup === 'همه';
  const isGlobalUnit = !userUnit || userUnit === 'همه واحدها' || userUnit === 'کل واحدها' || userUnit === 'همه واحدهای سرپرستی' || userUnit === 'همه';

  // حالت ۱: اگر مدیر برای همه سرپرستی‌ها و همه واحدها تعریف شود -> دسترسی کامل به کل اطلاعات
  if (isGlobalSup && isGlobalUnit) {
    return true;
  }

  const op = record.operator || {};
  const recordSup = (op.supervision || '').trim();
  const recordUnit = (op.unit || '').trim();

  // در صورتی که سرپرستی در فیلد مجری ثبت نشده باشد، از پایگاه داده سازمانی استخراج می‌شود
  const allUnits = getStoredUnits();
  const matchedUnitObj = allUnits.find((u) => u.name === recordUnit);
  const inferredSup = matchedUnitObj ? (matchedUnitObj.supervision || '').trim() : '';

  const recordBelongsToSup = isGlobalSup ||
    (recordSup && recordSup === userSup) ||
    (inferredSup && inferredSup === userSup);

  // حالت ۲: اگر مدیر برای یک سرپرستی خاص و همه واحدهای آن سرپرستی تعریف شود -> دسترسی به تمام اطلاعات زیرمجموعه همان سرپرستی
  if (!isGlobalSup && isGlobalUnit) {
    return recordBelongsToSup;
  }

  // حالت ۳: اگر مدیر برای یک سرپرستی و یک واحد خاص تعریف شود -> فقط اطلاعات همان واحد در آن سرپرستی
  if (!isGlobalSup && !isGlobalUnit) {
    const unitMatches = recordUnit === userUnit;
    return recordBelongsToSup && unitMatches;
  }

  // حالت فرعی (سرپرستی عمومی اما واحد اختصاصی)
  if (isGlobalSup && !isGlobalUnit) {
    return recordUnit === userUnit;
  }

  return false;
}

async function loadAdminReports(fromCache = false) {
  try {
    // اطمینان از بارگذاری جدول Asset/Rebuildable جهت نمایش توضیحات فارسی زیر هر Rebuildable ID
    if (!Array.isArray(window.AppState.assetRecords) || window.AppState.assetRecords.length === 0) {
      try {
        await initAssetRebuildables(true);
      } catch (assetErr) {
        console.warn('Could not preload asset records for report descriptions:', assetErr);
      }
    }

    const st = getCloudState();
    const allRecords = (fromCache && st.graphs && st.graphs.length > 0)
      ? [...st.graphs]
      : await getAllGraphRecords();
    const user = window.AppState.currentUser;

    // فیلتر کردن دقیق براساس حوزه سرپرستی و واحد مدیر
    let records = allRecords.filter((r) => isRecordAccessibleByAdmin(r, user));

    records.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    window.AppState.allReports = records;

    renderAdminKPIs(records);
    applyAdminFilters();
  } catch (err) {
    console.error('Error loading reports', err);
  }
}

function renderAdminKPIs(records) {
  const total = records.length;
  const pending = records.filter((r) => r.syncStatus === 'pending').length;
  const synced = records.filter((r) => r.syncStatus === 'synced').length;

  const todayStr = getFormattedJalali().dateNumStr;
  const todayCount = records.filter((r) => r.jalaliDate === todayStr).length;

  document.getElementById('kpiTotalCount').textContent = total;
  document.getElementById('kpiTodayCount').textContent = todayCount;
  document.getElementById('kpiPendingCount').textContent = pending;
  document.getElementById('kpiSyncedCount').textContent = synced;
}

function updateAdminFilterDropdowns() {
  const user = window.AppState.currentUser;
  const supervisions = getStoredSupervisions();
  const units = getStoredUnits();

  const filterSupSelect = document.getElementById('filterSupervisionSelect');
  const filterUnitSelect = document.getElementById('filterUnitSelect');
  const supLockedBadge = document.getElementById('filterSupervisionLockedBadge');
  const unitLockedBadge = document.getElementById('filterUnitLockedBadge');

  if (!filterSupSelect || !filterUnitSelect) return;

  const isSuperAdmin = !user || user.isSuperAdmin || user.username === 'admin';
  const userSup = user ? (user.supervision || '').trim() : '';
  const userUnit = user ? (user.unit || '').trim() : '';

  const isGlobalSup = isSuperAdmin || !userSup || userSup === 'همه سرپرستی‌ها' || userSup === 'کل سرپرستی‌ها' || userSup === 'همه';
  const isGlobalUnit = isSuperAdmin || !userUnit || userUnit === 'همه واحدها' || userUnit === 'کل واحدها' || userUnit === 'همه واحدهای سرپرستی' || userUnit === 'همه';

  // ۱. کنترل نوار فیلتر سرپرستی
  filterSupSelect.innerHTML = '';
  if (isGlobalSup) {
    filterSupSelect.disabled = false;
    filterSupSelect.className = 'w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none';
    if (supLockedBadge) supLockedBadge.classList.add('hidden');

    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = '-- همه سرپرستی‌ها --';
    filterSupSelect.appendChild(allOpt);

    supervisions.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = s;
      opt.textContent = s;
      filterSupSelect.appendChild(opt);
    });
  } else {
    // قفل‌شده بر روی سرپرستی این مدیر
    filterSupSelect.disabled = true;
    filterSupSelect.className = 'w-full bg-slate-900/90 border border-amber-500/40 rounded-xl px-3 py-2 text-xs text-amber-300 font-bold outline-none cursor-not-allowed';
    if (supLockedBadge) supLockedBadge.classList.remove('hidden');

    const opt = document.createElement('option');
    opt.value = userSup;
    opt.textContent = userSup;
    filterSupSelect.appendChild(opt);
    filterSupSelect.value = userSup;
  }

  // ۲. کنترل نوار فیلتر واحد خدمتی
  filterUnitSelect.innerHTML = '';
  if (!isGlobalSup && !isGlobalUnit) {
    // قفل‌شده بر روی تک‌واحد مجاز این مدیر
    filterUnitSelect.disabled = true;
    filterUnitSelect.className = 'w-full bg-slate-900/90 border border-amber-500/40 rounded-xl px-3 py-2 text-xs text-amber-300 font-bold outline-none cursor-not-allowed';
    if (unitLockedBadge) unitLockedBadge.classList.remove('hidden');

    const opt = document.createElement('option');
    opt.value = userUnit;
    opt.textContent = userUnit;
    filterUnitSelect.appendChild(opt);
    filterUnitSelect.value = userUnit;
  } else {
    // آزاد برای فیلتر در محدوده مجاز
    filterUnitSelect.disabled = false;
    filterUnitSelect.className = 'w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none';
    if (unitLockedBadge) unitLockedBadge.classList.add('hidden');

    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = !isGlobalSup ? `همه واحدهای ${userSup}` : '-- همه واحدها --';
    filterUnitSelect.appendChild(allOpt);

    const allowedUnits = !isGlobalSup
      ? units.filter((u) => !u.supervision || u.supervision === userSup)
      : units;

    allowedUnits.forEach((u) => {
      const opt = document.createElement('option');
      opt.value = u.name;
      opt.textContent = u.name;
      filterUnitSelect.appendChild(opt);
    });
  }
}

function onAdminFilterSupervisionChange() {
  const supSelect = document.getElementById('filterSupervisionSelect');
  const unitSelect = document.getElementById('filterUnitSelect');
  if (!supSelect || !unitSelect) return;

  const selectedSup = supSelect.value.trim();
  const allUnits = getStoredUnits();

  unitSelect.innerHTML = '<option value="">-- همه واحدها --</option>';
  const filteredUnits = selectedSup
    ? allUnits.filter((u) => !u.supervision || u.supervision === selectedSup)
    : allUnits;

  filteredUnits.forEach((u) => {
    const opt = document.createElement('option');
    opt.value = u.name;
    opt.textContent = u.name;
    unitSelect.appendChild(opt);
  });

  applyAdminFilters();
}

function normalizeTimeToMinutes(tStr) {
  if (!tStr) return null;
  const english = toEnglishDigits(String(tStr).trim());
  const match = english.match(/(\d{1,2})[:_.](\d{1,2})/);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (isNaN(h) || isNaN(m)) return null;
  return (h * 60) + m;
}

function clearTimeFilters() {
  if (document.getElementById('filterTimeFrom')) document.getElementById('filterTimeFrom').value = '';
  if (document.getElementById('filterTimeTo')) document.getElementById('filterTimeTo').value = '';
  applyAdminFilters();
}
window.clearTimeFilters = clearTimeFilters;

function clearDateFilters() {
  if (document.getElementById('filterDateFrom')) document.getElementById('filterDateFrom').value = '';
  if (document.getElementById('filterDateTo')) document.getElementById('filterDateTo').value = '';
  applyAdminFilters();
}
window.clearDateFilters = clearDateFilters;

// ==========================================
// توابع تقویم هجری شمسی تعاملی و ساعت آنالوگ ماژول گزارش‌ها
// ==========================================

function isJalaliLeapYear(jy) {
  return (((((jy - ((jy > 0) ? 474 : 473)) % 2820) + 474) + 38) * 682) % 2816 < 682;
}

function getJalaliMonthDays(jy, jm) {
  if (jm >= 1 && jm <= 6) return 31;
  if (jm >= 7 && jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

function jalaliToGregorian(jy, jm, jd) {
  let gy = (jy <= 979) ? 621 : 1600;
  jy -= (jy <= 979) ? 0 : 979;
  let days = (365 * jy) + (Math.floor(jy / 33) * 8) + Math.floor(((jy % 33) + 3) / 4) +
    78 + jd + ((jm < 7) ? ((jm - 1) * 31) : (((jm - 7) * 30) + 186));
  gy += 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const sal_a = [0, 31, ((gy % 4 === 0 && gy % 100 !== 0) || (gy % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (gm = 0; gm < 13; gm++) {
    const v = sal_a[gm];
    if (gd <= v) break;
    gd -= v;
  }
  return { gy, gm, gd };
}

function getFirstDayOfWeekInJalaliMonth(jy, jm) {
  const g = jalaliToGregorian(jy, jm, 1);
  const gDate = new Date(g.gy, g.gm - 1, g.gd);
  return (gDate.getDay() + 1) % 7; // 0=شنبه، ..., 6=جمعه
}

// وضعیت تقویم شمسی
var CalendarState = {
  currentTarget: 'from',
  selectedFrom: '',
  selectedTo: '',
  viewYear: 1405,
  viewMonth: 1
};

function openPersianCalendarModal(target = 'from') {
  const modal = document.getElementById('persianCalendarModal');
  if (!modal) return;

  const currentFrom = (document.getElementById('filterDateFrom')?.value || '').trim();
  const currentTo = (document.getElementById('filterDateTo')?.value || '').trim();

  CalendarState.selectedFrom = currentFrom;
  CalendarState.selectedTo = currentTo;

  if (target === 'to') {
    CalendarState.currentTarget = 'to';
  } else {
    CalendarState.currentTarget = 'from';
  }

  const baseDateStr = CalendarState.currentTarget === 'to' && CalendarState.selectedTo
    ? CalendarState.selectedTo
    : (CalendarState.selectedFrom || getFormattedJalali().dateNumStr);

  const parts = toEnglishDigits(baseDateStr).split(/[\/.-]/);
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);

  CalendarState.viewYear = (!isNaN(y) && y >= 1350 && y <= 1450) ? y : getFormattedJalali().jy;
  CalendarState.viewMonth = (!isNaN(m) && m >= 1 && m <= 12) ? m : getFormattedJalali().jm;

  initCalendarYearDropdown();
  updateCalendarTabHeaders();
  renderCalendarDaysGrid();

  modal.classList.remove('hidden');
}

function closePersianCalendarModal() {
  const modal = document.getElementById('persianCalendarModal');
  if (modal) modal.classList.add('hidden');
}

function switchCalendarTarget(target) {
  CalendarState.currentTarget = target === 'to' ? 'to' : 'from';
  updateCalendarTabHeaders();
  renderCalendarDaysGrid();
}

function updateCalendarTabHeaders() {
  const tabFromBtn = document.getElementById('calTabFromBtn');
  const tabToBtn = document.getElementById('calTabToBtn');
  const prevFrom = document.getElementById('calPreviewFrom');
  const prevTo = document.getElementById('calPreviewTo');

  if (prevFrom) prevFrom.textContent = CalendarState.selectedFrom || '---';
  if (prevTo) prevTo.textContent = CalendarState.selectedTo || '---';

  const activeClass = 'py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 bg-amber-500 text-slate-950 shadow';
  const inactiveClass = 'py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-200 bg-slate-900 border border-slate-800';

  if (tabFromBtn) tabFromBtn.className = CalendarState.currentTarget === 'from' ? activeClass : inactiveClass;
  if (tabToBtn) tabToBtn.className = CalendarState.currentTarget === 'to' ? activeClass : inactiveClass;
}

function initCalendarYearDropdown() {
  const ySel = document.getElementById('calYearSelect');
  const mSel = document.getElementById('calMonthSelect');
  if (ySel) {
    ySel.innerHTML = '';
    const currentY = getFormattedJalali().jy;
    for (let y = currentY - 5; y <= currentY + 5; y++) {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      if (y === CalendarState.viewYear) opt.selected = true;
      ySel.appendChild(opt);
    }
  }
  if (mSel) {
    mSel.value = CalendarState.viewMonth;
  }
}

function onCalendarSelectChange() {
  const ySel = document.getElementById('calYearSelect');
  const mSel = document.getElementById('calMonthSelect');
  if (ySel) CalendarState.viewYear = parseInt(ySel.value, 10);
  if (mSel) CalendarState.viewMonth = parseInt(mSel.value, 10);
  renderCalendarDaysGrid();
}

function navigateCalendarMonth(delta) {
  let m = CalendarState.viewMonth + delta;
  let y = CalendarState.viewYear;
  if (m > 12) {
    m = 1;
    y++;
  } else if (m < 1) {
    m = 12;
    y--;
  }
  CalendarState.viewYear = y;
  CalendarState.viewMonth = m;

  const ySel = document.getElementById('calYearSelect');
  const mSel = document.getElementById('calMonthSelect');
  if (ySel) {
    if (![...ySel.options].some(o => parseInt(o.value, 10) === y)) {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      ySel.appendChild(opt);
    }
    ySel.value = y;
  }
  if (mSel) mSel.value = m;

  renderCalendarDaysGrid();
}

function renderCalendarDaysGrid() {
  const grid = document.getElementById('calDaysGrid');
  if (!grid) return;

  grid.innerHTML = '';
  const jy = CalendarState.viewYear;
  const jm = CalendarState.viewMonth;
  const daysInMonth = getJalaliMonthDays(jy, jm);
  const firstDayOffset = getFirstDayOfWeekInJalaliMonth(jy, jm); // 0=Sat..6=Fri

  const todayStr = getFormattedJalali().dateNumStr;

  for (let i = 0; i < firstDayOffset; i++) {
    const emptyCell = document.createElement('div');
    emptyCell.className = 'p-1.5 opacity-0 pointer-events-none';
    grid.appendChild(emptyCell);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${jy}/${pad(jm)}/${pad(d)}`;
    const dayOfWeekIndex = (firstDayOffset + d - 1) % 7;
    const isFriday = dayOfWeekIndex === 6;

    const isFrom = CalendarState.selectedFrom === dateStr;
    const isTo = CalendarState.selectedTo === dateStr;
    const isBetween = CalendarState.selectedFrom && CalendarState.selectedTo &&
      dateStr > CalendarState.selectedFrom && dateStr < CalendarState.selectedTo;
    const isToday = todayStr === dateStr;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-date', dateStr);
    btn.onclick = () => selectCalendarDay(dateStr);

    let btnClasses = 'w-full aspect-square rounded-xl text-xs font-mono font-bold flex items-center justify-center transition active:scale-95 ';

    if (isFrom || isTo) {
      btnClasses += 'bg-gradient-to-br from-amber-400 to-amber-500 text-slate-950 font-black shadow-md shadow-amber-500/30 scale-105 z-10';
    } else if (isBetween) {
      btnClasses += 'bg-amber-500/20 text-amber-200 border border-amber-500/30';
    } else if (isToday) {
      btnClasses += 'bg-slate-800 text-amber-300 ring-2 ring-amber-400/80 hover:bg-slate-700';
    } else if (isFriday) {
      btnClasses += 'text-rose-400 bg-slate-950/60 hover:bg-slate-800 border border-rose-950/40';
    } else {
      btnClasses += 'text-slate-200 bg-slate-950/60 hover:bg-slate-800 hover:text-amber-300 border border-slate-800/80';
    }

    btn.className = btnClasses;
    btn.textContent = d;
    btn.title = `${dateStr}${isToday ? ' (امروز)' : ''}${isFriday ? ' (جمعه)' : ''}`;

    grid.appendChild(btn);
  }
}

function selectCalendarDay(dateStr) {
  if (CalendarState.currentTarget === 'from') {
    CalendarState.selectedFrom = dateStr;
    if (!CalendarState.selectedTo || CalendarState.selectedTo < dateStr) {
      CalendarState.selectedTo = dateStr;
    }
    CalendarState.currentTarget = 'to';
  } else {
    CalendarState.selectedTo = dateStr;
    if (CalendarState.selectedFrom && CalendarState.selectedTo < CalendarState.selectedFrom) {
      const tmp = CalendarState.selectedFrom;
      CalendarState.selectedFrom = CalendarState.selectedTo;
      CalendarState.selectedTo = tmp;
    }
  }

  updateCalendarTabHeaders();
  renderCalendarDaysGrid();
}

function applyQuickDatePreset(preset) {
  const pad = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const todayJ = getFormattedJalali(now);
  const todayStr = todayJ.dateNumStr;

  if (preset === 'today') {
    CalendarState.selectedFrom = todayStr;
    CalendarState.selectedTo = todayStr;
  } else if (preset === 'yesterday') {
    const yDate = new Date(now.getTime() - 86400000);
    const yJ = getFormattedJalali(yDate).dateNumStr;
    CalendarState.selectedFrom = yJ;
    CalendarState.selectedTo = yJ;
  } else if (preset === 'thisWeek') {
    const dayOfWeek = (now.getDay() + 1) % 7;
    const startSat = new Date(now.getTime() - (dayOfWeek * 86400000));
    const endFri = new Date(startSat.getTime() + (6 * 86400000));
    CalendarState.selectedFrom = getFormattedJalali(startSat).dateNumStr;
    CalendarState.selectedTo = getFormattedJalali(endFri).dateNumStr;
  } else if (preset === 'thisMonth') {
    const daysInM = getJalaliMonthDays(todayJ.jy, todayJ.jm);
    CalendarState.selectedFrom = `${todayJ.jy}/${pad(todayJ.jm)}/01`;
    CalendarState.selectedTo = `${todayJ.jy}/${pad(todayJ.jm)}/${pad(daysInM)}`;
  } else if (preset === 'last30Days') {
    const past30 = new Date(now.getTime() - (30 * 86400000));
    CalendarState.selectedFrom = getFormattedJalali(past30).dateNumStr;
    CalendarState.selectedTo = todayStr;
  } else if (preset === 'clear') {
    CalendarState.selectedFrom = '';
    CalendarState.selectedTo = '';
  }

  updateCalendarTabHeaders();
  renderCalendarDaysGrid();
}

function confirmPersianCalendarSelection() {
  const fromEl = document.getElementById('filterDateFrom');
  const toEl = document.getElementById('filterDateTo');

  if (fromEl) fromEl.value = CalendarState.selectedFrom;
  if (toEl) toEl.value = CalendarState.selectedTo;

  closePersianCalendarModal();
  applyAdminFilters();
  showToast('بازه تاریخی با موفقیت در جدول اعمال شد', 'info');
}

// ==========================================
// وضعیت و منطق ساعت آنالوگ تعاملی
// ==========================================
var ClockState = {
  currentTarget: 'from',
  mode: 'hour',
  fromHour: 0,
  fromMinute: 0,
  toHour: 23,
  toMinute: 59,
  isDragging: false
};

function parseTimeString(str, defaultH, defaultM) {
  if (!str) return { h: defaultH, m: defaultM };
  const eng = toEnglishDigits(String(str).trim());
  const match = eng.match(/(\d{1,2})[:_.](\d{1,2})/);
  if (!match) return { h: defaultH, m: defaultM };
  let h = parseInt(match[1], 10);
  let m = parseInt(match[2], 10);
  if (isNaN(h) || h < 0 || h > 23) h = defaultH;
  if (isNaN(m) || m < 0 || m > 59) m = defaultM;
  return { h, m };
}

function formatClockTime(h, m) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}`;
}

function openAnalogClockModal(target = 'from') {
  const modal = document.getElementById('analogClockModal');
  if (!modal) return;

  const curFrom = document.getElementById('filterTimeFrom')?.value || '';
  const curTo = document.getElementById('filterTimeTo')?.value || '';

  const parsedFrom = parseTimeString(curFrom, 0, 0);
  const parsedTo = parseTimeString(curTo, 23, 59);

  ClockState.fromHour = parsedFrom.h;
  ClockState.fromMinute = parsedFrom.m;
  ClockState.toHour = parsedTo.h;
  ClockState.toMinute = parsedTo.m;

  ClockState.currentTarget = target === 'to' ? 'to' : 'from';
  ClockState.mode = 'hour';

  updateClockModalUI();
  initAnalogClockEvents();

  modal.classList.remove('hidden');
}

function closeAnalogClockModal() {
  const modal = document.getElementById('analogClockModal');
  if (modal) modal.classList.add('hidden');
}

function switchClockTarget(target) {
  ClockState.currentTarget = target === 'to' ? 'to' : 'from';
  updateClockModalUI();
}

function setClockSelectionMode(mode) {
  ClockState.mode = mode === 'minute' ? 'minute' : 'hour';
  updateClockModalUI();
}

function adjustClockValue(amount, unit) {
  const isFrom = ClockState.currentTarget === 'from';
  let h = isFrom ? ClockState.fromHour : ClockState.toHour;
  let m = isFrom ? ClockState.fromMinute : ClockState.toMinute;

  if (unit === 'hour') {
    h = (h + amount + 24) % 24;
  } else if (unit === 'minute') {
    m = (m + amount + 60) % 60;
  }

  if (isFrom) {
    ClockState.fromHour = h;
    ClockState.fromMinute = m;
  } else {
    ClockState.toHour = h;
    ClockState.toMinute = m;
  }

  updateClockModalUI();
}

function applyClockShiftPreset(fromStr, toStr) {
  const f = parseTimeString(fromStr, 7, 0);
  const t = parseTimeString(toStr, 15, 0);

  ClockState.fromHour = f.h;
  ClockState.fromMinute = f.m;
  ClockState.toHour = t.h;
  ClockState.toMinute = t.m;

  updateClockModalUI();
  showToast(`شیفت کاری ${fromStr} تا ${toStr} تنظیم شد`, 'info');
}

function clearClockFilter() {
  ClockState.fromHour = 0;
  ClockState.fromMinute = 0;
  ClockState.toHour = 23;
  ClockState.toMinute = 59;

  const fInput = document.getElementById('filterTimeFrom');
  const tInput = document.getElementById('filterTimeTo');
  if (fInput) fInput.value = '';
  if (tInput) tInput.value = '';

  closeAnalogClockModal();
  applyAdminFilters();
  showToast('فیلتر ساعت پاکسازی شد', 'info');
}

function confirmAnalogClockSelection() {
  const fInput = document.getElementById('filterTimeFrom');
  const tInput = document.getElementById('filterTimeTo');

  const fTime = formatClockTime(ClockState.fromHour, ClockState.fromMinute);
  const tTime = formatClockTime(ClockState.toHour, ClockState.toMinute);

  if (fInput) fInput.value = fTime;
  if (tInput) tInput.value = tTime;

  closeAnalogClockModal();
  applyAdminFilters();
  showToast(`فیلتر زمانی از ${fTime} تا ${tTime} اعمال شد`, 'success');
}

function updateClockModalUI() {
  const isFrom = ClockState.currentTarget === 'from';
  const h = isFrom ? ClockState.fromHour : ClockState.toHour;
  const m = isFrom ? ClockState.fromMinute : ClockState.toMinute;

  const prevFrom = document.getElementById('clockPreviewFrom');
  const prevTo = document.getElementById('clockPreviewTo');
  if (prevFrom) prevFrom.textContent = formatClockTime(ClockState.fromHour, ClockState.fromMinute);
  if (prevTo) prevTo.textContent = formatClockTime(ClockState.toHour, ClockState.toMinute);

  const tabFromBtn = document.getElementById('clockTabFromBtn');
  const tabToBtn = document.getElementById('clockTabToBtn');
  const activeTabClass = 'py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 bg-cyan-500 text-slate-950 shadow';
  const inactiveTabClass = 'py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-200 bg-slate-900 border border-slate-800';

  if (tabFromBtn) tabFromBtn.className = isFrom ? activeTabClass : inactiveTabClass;
  if (tabToBtn) tabToBtn.className = !isFrom ? activeTabClass : inactiveTabClass;

  const modeHourBtn = document.getElementById('clockModeHourBtn');
  const modeMinuteBtn = document.getElementById('clockModeMinuteBtn');
  if (modeHourBtn) {
    modeHourBtn.className = ClockState.mode === 'hour'
      ? 'px-3.5 py-1.5 rounded-lg font-bold transition bg-cyan-500 text-slate-950 shadow'
      : 'px-3.5 py-1.5 rounded-lg font-bold transition text-slate-400 hover:text-slate-200';
  }
  if (modeMinuteBtn) {
    modeMinuteBtn.className = ClockState.mode === 'minute'
      ? 'px-3.5 py-1.5 rounded-lg font-bold transition bg-cyan-500 text-slate-950 shadow'
      : 'px-3.5 py-1.5 rounded-lg font-bold transition text-slate-400 hover:text-slate-200';
  }

  const activeDisp = document.getElementById('clockActiveDisplay');
  if (activeDisp) {
    activeDisp.textContent = formatClockTime(h, m);
  }

  renderAnalogClockDial(h, m);
}

function renderAnalogClockDial(h, m) {
  const svg = document.getElementById('analogClockSvg');
  const numGroup = document.getElementById('clockNumbersGroup');
  const hourHand = document.getElementById('clockHourHand');
  const minuteHand = document.getElementById('clockMinuteHand');

  if (!svg || !numGroup || !hourHand || !minuteHand) return;

  numGroup.innerHTML = '';
  const cx = 120;
  const cy = 120;

  const hourAngle = ((h % 12) * 30) + (m * 0.5);
  const hourRad = (hourAngle - 90) * Math.PI / 180;
  const hourLen = (h >= 13 || h === 0) ? 46 : 64;
  hourHand.setAttribute('x1', cx);
  hourHand.setAttribute('y1', cy);
  hourHand.setAttribute('x2', (cx + hourLen * Math.cos(hourRad)).toFixed(1));
  hourHand.setAttribute('y2', (cy + hourLen * Math.sin(hourRad)).toFixed(1));
  hourHand.setAttribute('stroke', ClockState.mode === 'hour' ? '#38bdf8' : '#f59e0b');

  const minuteAngle = m * 6;
  const minuteRad = (minuteAngle - 90) * Math.PI / 180;
  const minuteLen = 82;
  minuteHand.setAttribute('x1', cx);
  minuteHand.setAttribute('y1', cy);
  minuteHand.setAttribute('x2', (cx + minuteLen * Math.cos(minuteRad)).toFixed(1));
  minuteHand.setAttribute('y2', (cy + minuteLen * Math.sin(minuteRad)).toFixed(1));
  minuteHand.setAttribute('stroke', ClockState.mode === 'minute' ? '#38bdf8' : '#06b6d4');

  if (ClockState.mode === 'hour') {
    for (let i = 1; i <= 12; i++) {
      const angle = (i * 30 - 90) * Math.PI / 180;
      const r = 84;
      const x = cx + r * Math.cos(angle);
      const y = cy + r * Math.sin(angle);

      const isCurrentH = (h === i || (h === 0 && i === 12 && false));
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', x.toFixed(1));
      text.setAttribute('y', (y + 4.5).toFixed(1));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', '12');
      text.setAttribute('font-family', 'monospace');
      text.setAttribute('font-weight', isCurrentH ? '900' : 'bold');
      text.setAttribute('fill', isCurrentH ? '#38bdf8' : '#cbd5e1');
      text.textContent = i;
      numGroup.appendChild(text);
    }

    for (let i = 13; i <= 24; i++) {
      const displayVal = i === 24 ? '00' : String(i);
      const hourVal = i === 24 ? 0 : i;
      const angle = ((i - 12) * 30 - 90) * Math.PI / 180;
      const r = 54;
      const x = cx + r * Math.cos(angle);
      const y = cy + r * Math.sin(angle);

      const isCurrentH = h === hourVal;
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', x.toFixed(1));
      text.setAttribute('y', (y + 3.5).toFixed(1));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', '10');
      text.setAttribute('font-family', 'monospace');
      text.setAttribute('font-weight', isCurrentH ? '900' : 'normal');
      text.setAttribute('fill', isCurrentH ? '#38bdf8' : '#94a3b8');
      text.textContent = displayVal;
      numGroup.appendChild(text);
    }
  } else {
    for (let i = 0; i < 60; i += 5) {
      const angle = (i * 6 - 90) * Math.PI / 180;
      const r = 82;
      const x = cx + r * Math.cos(angle);
      const y = cy + r * Math.sin(angle);

      const isCurrentM = Math.abs(m - i) <= 2;
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', x.toFixed(1));
      text.setAttribute('y', (y + 4.5).toFixed(1));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', '11');
      text.setAttribute('font-family', 'monospace');
      text.setAttribute('font-weight', isCurrentM ? '900' : 'bold');
      text.setAttribute('fill', isCurrentM ? '#38bdf8' : '#94a3b8');
      text.textContent = String(i).padStart(2, '0');
      numGroup.appendChild(text);
    }
  }
}

var _clockEventsInitialized = false;
function initAnalogClockEvents() {
  if (_clockEventsInitialized) return;
  const container = document.getElementById('analogClockContainer');
  if (!container) return;

  function handleInteraction(clientX, clientY) {
    const rect = container.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.sqrt(dx * dx + dy * dy);

    let angleDeg = (Math.atan2(dy, dx) * 180 / Math.PI) + 90;
    if (angleDeg < 0) angleDeg += 360;

    const isFrom = ClockState.currentTarget === 'from';

    if (ClockState.mode === 'hour') {
      let h = Math.round(angleDeg / 30) % 12;
      if (h === 0) h = 12;

      const isInner = dist < (rect.width / 2) * 0.62;
      if (isInner) {
        h = (h === 12) ? 0 : (h + 12);
      }

      if (isFrom) {
        ClockState.fromHour = h;
      } else {
        ClockState.toHour = h;
      }
    } else {
      let m = Math.round(angleDeg / 6) % 60;
      if (isFrom) {
        ClockState.fromMinute = m;
      } else {
        ClockState.toMinute = m;
      }
    }

    updateClockModalUI();
  }

  container.addEventListener('pointerdown', (e) => {
    ClockState.isDragging = true;
    handleInteraction(e.clientX, e.clientY);
  });

  window.addEventListener('pointermove', (e) => {
    if (ClockState.isDragging) {
      handleInteraction(e.clientX, e.clientY);
    }
  });

  window.addEventListener('pointerup', () => {
    if (ClockState.isDragging) {
      ClockState.isDragging = false;
      if (ClockState.mode === 'hour') {
        setTimeout(() => {
          setClockSelectionMode('minute');
        }, 250);
      }
    }
  });

  _clockEventsInitialized = true;
}

// ==========================================
// استخراج توضیحات فارسی قطعه بر اساس Rebuildable ID و ASETT ID
// ==========================================
function findAssetDescriptionByRebuildable(code, asettVal) {
  const cleanCode = code !== undefined && code !== null ? String(code).trim() : '';
  if (!cleanCode || cleanCode === '---' || cleanCode === 'نامشخص') return '';

  const norm = (v) => String(v || '').trim().toLowerCase();
  const codeNorm = norm(cleanCode);
  const asettNorm = norm(asettVal && asettVal !== '---' ? asettVal : '');

  const cloudSt = typeof getCloudState === 'function' ? getCloudState() : null;
  const assets = (Array.isArray(window.AppState.assetRecords) && window.AppState.assetRecords.length > 0)
    ? window.AppState.assetRecords
    : (Array.isArray(cloudSt?.assets) ? cloudSt.assets : []);

  if (assets.length > 0) {
    if (asettNorm) {
      const exactFullMatch = assets.find((a) =>
        norm(a.asset) === asettNorm &&
        norm(a.rebuildable) === codeNorm &&
        String(a.description || '').trim() !== ''
      );
      if (exactFullMatch) return String(exactFullMatch.description).trim();

      const exactShortMatch = assets.find((a) =>
        a.assetShort &&
        norm(a.assetShort) === asettNorm &&
        norm(a.rebuildable) === codeNorm &&
        String(a.description || '').trim() !== ''
      );
      if (exactShortMatch) return String(exactShortMatch.description).trim();
    }

    // کدهای انتقال و خالی بودن (AU-0000 و غیره) بین واحدهای مختلف توضیحات متفاوت دارند؛ بنابراین از تطبیق عمومی صرف‌نظر می‌کنیم
    const isSpecialTransferCode = codeNorm === 'au-0000' || codeNorm === 'au-00000' || codeNorm === 'au-0000100' || codeNorm === 'au-0000200';
    if (!isSpecialTransferCode) {
      const codeMatch = assets.find((a) =>
        norm(a.rebuildable) === codeNorm &&
        String(a.description || '').trim() !== ''
      );
      if (codeMatch) return String(codeMatch.description).trim();
    }
  }

  return '';
}

function findAssetDescriptionByAsett(asettVal) {
  const cleanAsett = asettVal !== undefined && asettVal !== null ? String(asettVal).trim() : '';
  if (!cleanAsett || cleanAsett === '---' || cleanAsett === 'نامشخص') return '';

  const norm = (v) => String(v || '').trim().toLowerCase();
  const asettNorm = norm(cleanAsett);

  const cloudSt = typeof getCloudState === 'function' ? getCloudState() : null;
  const assets = (Array.isArray(window.AppState.assetRecords) && window.AppState.assetRecords.length > 0)
    ? window.AppState.assetRecords
    : (Array.isArray(cloudSt?.assets) ? cloudSt.assets : []);

  if (assets.length > 0) {
    const match = assets.find((a) =>
      (norm(a.asset) === asettNorm || (a.assetShort && norm(a.assetShort) === asettNorm)) &&
      String(a.description || '').trim() !== ''
    );
    if (match) return String(match.description).trim();
  }

  return '';
}

// بازیابی عنوان کامل ASETT (مثلاً EP-OP-02-CAM-01) برای نمایش در کارتابل و گزارش‌گیری مدیران
function resolveFullAssetInfo(rawAsett, rebCodes) {
  const cleanAsett = rawAsett !== undefined && rawAsett !== null ? String(rawAsett).trim() : '';
  const codesList = (Array.isArray(rebCodes) ? rebCodes : [rebCodes])
    .map((c) => String(c || '').trim())
    .filter((c) => c && c !== '---' && c !== 'نامشخص');

  const cloudSt = typeof getCloudState === 'function' ? getCloudState() : null;
  const assets = (Array.isArray(window.AppState.assetRecords) && window.AppState.assetRecords.length > 0)
    ? window.AppState.assetRecords
    : (Array.isArray(cloudSt?.assets) ? cloudSt.assets : []);

  const norm = (v) => String(v || '').trim().toLowerCase();
  const rawNorm = norm(cleanAsett && cleanAsett !== '---' ? cleanAsett : '');
  const codeNorms = codesList.map(norm);

  if (assets.length > 0) {
    if (rawNorm) {
      // ۱. تطبیق دقیق با ASETT کامل و قطعه
      if (codeNorms.length > 0) {
        const byFullAndCode = assets.find((a) => norm(a.asset) === rawNorm && codeNorms.includes(norm(a.rebuildable)));
        if (byFullAndCode) {
          return { full: String(byFullAndCode.asset).trim(), short: String(byFullAndCode.assetShort || '').trim() };
        }
      }
      // ۲. تطبیق دقیق با ASETT کامل
      const byFull = assets.find((a) => norm(a.asset) === rawNorm);
      if (byFull) {
        return { full: String(byFull.asset).trim(), short: String(byFull.assetShort || '').trim() };
      }
      // ۳. تطبیق از طریق بخش مشکی (assetShort) + Rebuildable ID
      if (codeNorms.length > 0) {
        const byShortAndCode = assets.find((a) => a.assetShort && norm(a.assetShort) === rawNorm && codeNorms.includes(norm(a.rebuildable)));
        if (byShortAndCode) {
          return { full: String(byShortAndCode.asset).trim(), short: String(byShortAndCode.assetShort || '').trim() };
        }
      }
      // ۳-۲. تطبیق با بخش مشکی (assetShort) حتی در صورت تغییر یا خالی شدن Rebuildable ID
      const byShort = assets.find((a) => a.assetShort && norm(a.assetShort) === rawNorm);
      if (byShort) {
        return { full: String(byShort.asset).trim(), short: String(byShort.assetShort || '').trim() };
      }
    } else if (codeNorms.length > 0) {
      // ۴. بازیابی از روی Rebuildable ID یکتا صرفاً در صورت خالی بودن ASETT ورودی
      const codeMatches = assets.filter((a) => codeNorms.includes(norm(a.rebuildable)));
      if (codeMatches.length === 1) {
        return { full: String(codeMatches[0].asset).trim(), short: String(codeMatches[0].assetShort || '').trim() };
      }
    }
  }

  return { full: cleanAsett || '---', short: '' };
}

function renderAsettEntriesHtml(entries, fallbackText, baseColorClass = 'text-amber-400') {
  if (Array.isArray(entries) && entries.length > 0) {
    return entries
      .map((e) => renderFullAssetWithSuffixHtml(e.full, e.short, baseColorClass))
      .join('<span class="text-slate-500 mx-1">|</span>');
  }
  return renderFullAssetWithSuffixHtml(fallbackText || '---', '', baseColorClass);
}

function resolveTransferPresetDescription(code, transferType, unitName) {
  const upper = String(code || '').trim().toUpperCase();
  if (transferType === 'electronics_lab' || upper === 'AU-0000100') return 'آزمایشگاه الکترونیک';
  if (transferType === 'repair_shop' || upper === 'AU-0000200') return 'تعمیرگاه';
  const units = typeof getStoredUnits === 'function' ? getStoredUnits() : [];
  const matchedUnit = units.find((u) => String(u.warehouseAssetId || '').trim().toUpperCase() === upper);
  if (matchedUnit) {
    return `انبارک ${matchedUnit.name}`;
  }
  if (transferType === 'warehouse' || upper === 'AU-00000' || upper.startsWith('WH-')) {
    const cleanUnit = unitName && unitName !== '---' ? String(unitName).trim() : '';
    return cleanUnit ? `انبارک ${cleanUnit}` : 'انبارک قسمت';
  }
  return '';
}

// ==========================================
// استخراج جامع داده‌های گزارش برای جدول، اکسل و PDF
// ==========================================
function getReportRowData(r, idx) {
  const op = r.operator || {};
  const cond = r.conditionalFields || {};
  const loc = r.location || {};

  const personnelId = op.personnelId || '---';
  const fullName = `${op.firstName || ''} ${op.lastName || ''}`.trim() || '---';
  const supervision = op.supervision || '---';
  const unit = op.unit || '---';
  const role = op.role || '---';
  const rawAsett = r.asett || cond.asett || '---';

  // استخراج تفکیک‌شده تمامی فیلدهای اختصاصی فعالیت‌ها (شامل چند فعالیت در یک رکورد) همراه با توضیحات فارسی تجهیز/قطعه
  const asettEntryMap = new Map();
  const pushAsettEntry = (candidateAsett, rebList) => {
    const resolved = resolveFullAssetInfo(candidateAsett, rebList);
    const fullStr = String(resolved.full || '').trim();
    if (!fullStr || fullStr === '---') return;
    if (!asettEntryMap.has(fullStr)) {
      asettEntryMap.set(fullStr, resolved.short || '');
    } else if (resolved.short && !asettEntryMap.get(fullStr)) {
      asettEntryMap.set(fullStr, resolved.short);
    }
  };

  const rebMap = new Map();
  const newAssetValues = [];
  const transferValues = [];
  const refToolValues = [];
  const footageValues = [];
  const equipmentIdValues = [];
  const deviceTagValues = [];

  const pushUnique = (arr, val) => {
    const clean = val !== undefined && val !== null ? String(val).trim() : '';
    if (clean && !arr.includes(clean)) arr.push(clean);
  };

  const setRebEntry = (map, code, desc) => {
    const cleanCode = code !== undefined && code !== null ? String(code).trim() : '';
    if (!cleanCode) return;
    const cleanDesc = desc !== undefined && desc !== null ? String(desc).trim() : '';
    if (!map.has(cleanCode)) {
      map.set(cleanCode, cleanDesc);
    } else if (cleanDesc && !map.get(cleanCode)) {
      map.set(cleanCode, cleanDesc);
    }
  };

  const collectFromCond = (c, actFallbackReb, actFallbackDesc, actAsett, actType) => {
    if (!c) return;
    const typeStr = String(actType || r.activityType || '').trim();
    const isDisassembly = typeStr.includes('دمونتاژ');
    const isAssemblyOnly = typeStr.includes('مونتاژ') && !isDisassembly;

    const lookupAsett = actAsett || c.asset || rawAsett;
    const rebCode = pickRealRebuildableCode([c.oldRebuildable, c.rebuildable, actFallbackReb, r.rebuildable])
      || c.rebuildable
      || c.oldRebuildable
      || actFallbackReb
      || '';
    const rawNewAsset = String(c.newAssetId || '').trim();
    const rawWhAsset = String(c.warehouseAssetId || '').trim();
    const legacyNewReb = String(c.newRebuildable || '').trim();
    const legacyNonEmptyAsset = (!['AU-0000', 'AU-00000', ''].includes(legacyNewReb.toUpperCase())) ? legacyNewReb : '';
    const targetAsset = rawWhAsset || rawNewAsset || legacyNonEmptyAsset;

    // در مونتاژ از انبارک بخش، فیلد پایه تجهیز محل است (جزئیات دو سطر در buildExpandedReportRowsForRecord ساخته می‌شود)
    const primaryAsett = (isAssemblyOnly && targetAsset && !rawWhAsset) ? targetAsset : lookupAsett;
    if (primaryAsett && primaryAsett !== '---') {
      pushAsettEntry(primaryAsett, [rebCode]);
    }

    if (targetAsset) {
      const resolvedTarget = resolveFullAssetInfo(targetAsset, [rebCode]);
      pushUnique(newAssetValues, resolvedTarget.full || targetAsset);
    }

    const isBareDisassembly = isDisassembly && !c.transferredToWarehouse && !rawWhAsset && (!targetAsset || targetAsset.toUpperCase() === 'AU-0000');
    const displayReb = isBareDisassembly
      ? 'AU-0000'
      : (pickRealRebuildableCode([rebCode]) || recoverEquipmentMainRebuildable(lookupAsett, actFallbackDesc || c.oldRebuildableDesc || c.rebuildableDesc) || rebCode);
    if (displayReb) {
      const rebDesc = displayReb.toUpperCase() === 'AU-0000'
        ? (actFallbackDesc || c.oldRebuildableDesc || c.rebuildableDesc || r.rebuildableDesc || findAssetDescriptionByAsett(primaryAsett))
        : (
            actFallbackDesc ||
            c.oldRebuildableDesc ||
            c.rebuildableDesc ||
            r.rebuildableDesc ||
            findAssetDescriptionByRebuildable(displayReb, lookupAsett) ||
            findAssetDescriptionByAsett(primaryAsett)
          );
      setRebEntry(rebMap, displayReb, rebDesc);
    }

    if (c.transferredToWarehouse || rawWhAsset || c.transferLabel || c.warehouseDescription) {
      const trLabel = c.transferLabel || 'انتقال به انبارک بخش';
      const whDesc = c.warehouseDescription || '';
      const whCode = rawWhAsset || '';
      let combined = trLabel;
      if (whCode && whDesc) combined = `${trLabel} - ${whCode} (${whDesc})`;
      else if (whDesc && whDesc !== trLabel) combined = `${trLabel} (${whDesc})`;
      else if (whCode) combined = `${trLabel} (${whCode})`;
      pushUnique(transferValues, combined);
    } else if (isAssemblyOnly && targetAsset) {
      const dstResolved = resolveFullAssetInfo(targetAsset, [rebCode]);
      const dstStr = dstResolved.full || targetAsset;
      if (lookupAsett && lookupAsett !== '---') {
        const srcResolved = resolveFullAssetInfo(lookupAsett, [rebCode]);
        const srcStr = srcResolved.full || lookupAsett;
        if (srcStr.toLowerCase() !== dstStr.toLowerCase()) {
          pushUnique(transferValues, `انتقال و مونتاژ از ${srcStr} به ${dstStr}`);
        } else {
          pushUnique(transferValues, `مونتاژ در ${dstStr}`);
        }
      } else {
        pushUnique(transferValues, `مونتاژ در ${dstStr}`);
      }
    }

    if (c.referenceTool) pushUnique(refToolValues, c.referenceTool);
    if (c.footage !== undefined && c.footage !== null && String(c.footage).trim() !== '') {
      pushUnique(footageValues, `${String(c.footage).trim()} متر`);
    }
    if (c.equipmentId) pushUnique(equipmentIdValues, c.equipmentId);
    if (c.deviceTag) pushUnique(deviceTagValues, c.deviceTag);
  };

  let activityFull = '';
  if (Array.isArray(r.activities) && r.activities.length > 0) {
    activityFull = r.activities.map((act, i) => {
      const c = act.conditionalFields || {};
      collectFromCond(c, act.rebuildable || '', act.rebuildableDesc || '', act.asett || '', act.type || '');
      const parts = [act.type];
      const actDur = act.durationFormatted || act.durationDigital || (act.durationTotalSeconds ? `${Math.floor(act.durationTotalSeconds/3600)}:${String(Math.floor((act.durationTotalSeconds%3600)/60)).padStart(2,'0')}` : '');
      const mainText = parts.join(' - ');
      const itemText = actDur
        ? `${mainText} به زمان: ${actDur} (${act.durationMethod || 'دستی'})`
        : mainText;
      return (r.activities.length > 1 ? `(${i + 1}) ` : '') + itemText;
    }).join(' | ');
  } else {
    collectFromCond(cond, r.rebuildable || '', r.rebuildableDesc || cond.rebuildableDesc || '', r.asett || '', r.activityType || '');
    const parts = [r.activityType || '---'];
    const rDur = r.durationFormatted || r.durationDigital || (r.durationTotalSeconds ? `${Math.floor(r.durationTotalSeconds/3600)}:${String(Math.floor((r.durationTotalSeconds%3600)/60)).padStart(2,'0')}` : '');
    const mainText = parts.join(' - ');
    activityFull = rDur
      ? `${mainText} به زمان: ${rDur} (${r.durationMethod || 'دستی'})`
      : mainText;
  }

  // همچنین بررسی فیلدهای جابجایی سطح بالای رکورد در صورت وجود
  if (Array.isArray(r.rebuildableReplacements)) {
    r.rebuildableReplacements.forEach((rep) => {
      if (!rep) return;
      const repType = String(rep.actionType || r.activityType || '').trim();
      const isDis = repType.includes('دمونتاژ');
      const isAsm = repType.includes('مونتاژ') && !isDis;
      const repAsett = rep.asset || rawAsett;
      const repReb = rep.rebuildable || rep.oldRebuildable || '';
      const rawNewAsset = String(rep.newAssetId || '').trim();
      const rawWhAsset = String(rep.warehouseAssetId || '').trim();
      const legacyNewReb = String(rep.newRebuildable || '').trim();
      const repTarget = rawWhAsset || rawNewAsset || (!['AU-0000', 'AU-00000', ''].includes(legacyNewReb.toUpperCase()) ? legacyNewReb : '');

      const displayTargetAsett = (isAsm && repTarget && !rawWhAsset) ? repTarget : repAsett;
      pushAsettEntry(displayTargetAsett, [repReb]);
      if (repTarget) {
        const resT = resolveFullAssetInfo(repTarget, [repReb]);
        pushUnique(newAssetValues, resT.full || repTarget);
      }

      const isBareDis = isDis && !rep.transferredToWarehouse && !rawWhAsset && (!repTarget || repTarget.toUpperCase() === 'AU-0000');
      const dispCode = isBareDis ? 'AU-0000' : repReb;
      if (dispCode) {
        const desc = rep.oldDescription || findAssetDescriptionByRebuildable(dispCode, repAsett) || findAssetDescriptionByAsett(displayTargetAsett);
        setRebEntry(rebMap, dispCode, desc);
      }

      if (rep.transferredToWarehouse || rawWhAsset || rep.transferLabel || rep.warehouseDescription) {
        const trLabel = rep.transferLabel || 'انتقال به انبارک بخش';
        const whDesc = rep.warehouseDescription || '';
        const whCode = rawWhAsset || '';
        let combined = trLabel;
        if (whCode && whDesc) combined = `${trLabel} - ${whCode} (${whDesc})`;
        else if (whDesc && whDesc !== trLabel) combined = `${trLabel} (${whDesc})`;
        else if (whCode) combined = `${trLabel} (${whCode})`;
        pushUnique(transferValues, combined);
      }
    });
  }

  if (rebMap.size === 0 && (r.rebuildable || cond.rebuildable)) {
    const fallbackCode = r.rebuildable || cond.rebuildable;
    const fallbackDesc = (
      cond.oldRebuildableDesc ||
      cond.rebuildableDesc ||
      r.rebuildableDesc ||
      findAssetDescriptionByRebuildable(fallbackCode, rawAsett)
    );
    setRebEntry(rebMap, fallbackCode, fallbackDesc);
  }

  if (asettEntryMap.size === 0 && rawAsett && rawAsett !== '---') {
    pushAsettEntry(rawAsett, [...rebMap.keys()]);
  }

  const asettEntries = Array.from(asettEntryMap.entries()).map(([full, short]) => ({ full, short }));
  const asett = asettEntries.length > 0 ? asettEntries.map((e) => e.full).join(' | ') : rawAsett;

  const rebuildableEntries = Array.from(rebMap.entries()).map(([code, desc]) => ({ code, desc }));
  const rebuildable = rebuildableEntries.length > 0 ? rebuildableEntries.map((e) => e.code).join(' | ') : '---';

  // جمع‌آوری توضیحات فارسی یکتا برای نمایش در زیر ASSET ID (ASETT ID)
  const asettDescList = [];
  const pushAsettDesc = (desc) => {
    const clean = desc !== undefined && desc !== null ? String(desc).trim() : '';
    if (clean && !asettDescList.includes(clean)) asettDescList.push(clean);
  };
  asettEntries.forEach((e) => {
    const d = findAssetDescriptionByAsett(e.full);
    if (d) pushAsettDesc(d);
  });
  if (asettDescList.length === 0) {
    rebuildableEntries.forEach((e) => {
      if (e.desc) pushAsettDesc(e.desc);
    });
  }
  if (asettDescList.length === 0 && rawAsett && rawAsett !== '---') {
    const fallbackAsettDesc = findAssetDescriptionByAsett(rawAsett);
    if (fallbackAsettDesc) pushAsettDesc(fallbackAsettDesc);
  }
  const asettDesc = asettDescList.join(' | ');
  const asettWithDesc = asettDescList.length > 0
    ? `${asett} - ${asettDescList.join(' | ')}`
    : asett;

  const rebuildableWithDesc = rebuildableEntries.length > 0
    ? rebuildableEntries.map((e) => (e.desc ? `${e.code} - ${e.desc}` : e.code)).join('\n')
    : '---';
  const newAssetIdDisplay = newAssetValues.length > 0 ? newAssetValues.join(' | ') : '---';
  const transferInfo = transferValues.length > 0 ? transferValues.join(' | ') : '---';
  const referenceTool = refToolValues.length > 0 ? refToolValues.join(' | ') : '---';
  const footage = footageValues.length > 0 ? footageValues.join(' | ') : '---';
  const equipmentId = equipmentIdValues.length > 0 ? equipmentIdValues.join(' | ') : '---';
  const deviceTag = deviceTagValues.length > 0 ? deviceTagValues.join(' | ') : '---';

  const actTimedList = Array.isArray(r.activities)
    ? r.activities.filter((a) => a && (a.durationFormatted || a.durationDigital || (Number(a.durationTotalSeconds) || 0) > 0))
    : [];
  let sumActSec = 0;
  actTimedList.forEach((a) => {
    sumActSec += (Number(a.durationTotalSeconds) || 0);
  });

  let durationMethod = r.durationMethod;
  if (!durationMethod || durationMethod === 'نامشخص') {
    if ((r.durationSeconds && r.durationSeconds > 0) || r.durationSource === 'stopwatch' || actTimedList.some((a) => String(a.durationMethod || '').includes('کرنومتر'))) {
      durationMethod = 'اتوماتیک (کرنومتر)';
    } else if (r.durationTotalSeconds > 0 || r.durationHours > 0 || r.durationMinutes > 0 || actTimedList.length > 0 || sumActSec > 0) {
      durationMethod = 'دستی';
    } else {
      durationMethod = 'نامشخص';
    }
  }
  let durationValue = r.durationFormatted || (r.durationDigital ? r.durationDigital : (r.durationTotalSeconds ? `${r.durationTotalSeconds} ثانیه` : ''));
  if (!durationValue && actTimedList.length > 0) {
    if (actTimedList.length === 1) {
      const a0 = actTimedList[0];
      durationValue = a0.durationFormatted || a0.durationDigital || (a0.durationTotalSeconds ? `${a0.durationTotalSeconds} ثانیه` : '');
    } else if (sumActSec > 0) {
      const h = Math.floor(sumActSec / 3600);
      const m = Math.floor((sumActSec % 3600) / 60);
      const s = sumActSec % 60;
      const p = [];
      if (h > 0) p.push(`${h} ساعت`);
      if (m > 0) p.push(`${m} دقیقه`);
      if (s > 0 && h === 0) p.push(`${s} ثانیه`);
      durationValue = p.join(' و ') || `${sumActSec} ثانیه`;
    }
  }
  if (!durationValue) durationValue = '---';
  const durationWithMethod = durationValue !== '---' ? `${durationValue} (${durationMethod})` : '---';

  const notes = r.reportNotes || '---';

  const colleaguesList = (r.colleagues || []).map((c) => {
    if (typeof c === 'object' && c !== null) {
      return `${c.name || ''} (${c.code || ''})`.trim();
    }
    return String(c);
  }).filter(Boolean);
  const colleaguesStr = colleaguesList.length > 0 ? colleaguesList.join('، ') : 'بدون همکار';

  const photosList = Array.isArray(r.photos) && r.photos.length > 0 ? r.photos : (r.photo ? [r.photo] : []);

  const dateTimeStr = `${r.jalaliDate || '---'} ساعت ${r.jalaliTime || '---'}`;

  let locationStr = '---';
  if (loc.lat && loc.lng) {
    locationStr = `${parseFloat(loc.lat).toFixed(5)}, ${parseFloat(loc.lng).toFixed(5)}`;
    if (loc.accuracy) locationStr += ` (دقت: ${Math.round(loc.accuracy)}م)`;
  }

  // محاسبه تاریخ و ساعت همگام‌سازی با سرور کلادفلر (تبدیل به شمسی)
  let isPendingSync = r.syncStatus === 'pending';
  let syncedDate = '---';
  let syncedTime = '---';
  let syncedDateTimeStr = '---';
  if (isPendingSync) {
    syncedDate = 'در انتظار ارسال';
    syncedTime = 'آفلاین';
    syncedDateTimeStr = 'در انتظار همگام‌سازی (آفلاین)';
  } else {
    const rawSyncedAt = r.syncedAt || r.synced_at || r.createdAt || '';
    if (rawSyncedAt) {
      const parsedSyncDate = new Date(rawSyncedAt);
      if (!isNaN(parsedSyncDate.getTime())) {
        const jSync = getFormattedJalali(parsedSyncDate);
        syncedDate = jSync.dateNumStr;
        syncedTime = jSync.timeStr;
        syncedDateTimeStr = `${jSync.dateNumStr} ساعت ${jSync.timeStr}`;
      }
    }
  }

  return {
    index: idx + 1,
    personnelId,
    fullName,
    supervision,
    unit,
    role,
    asett,
    asettEntries,
    asettDesc,
    asettDescList,
    asettWithDesc,
    rebuildable,
    rebuildableEntries,
    rebuildableWithDesc,
    newAssetIdDisplay,
    transferInfo,
    activityFull,
    referenceTool,
    footage,
    equipmentId,
    deviceTag,
    durationWithMethod,
    durationValue,
    durationMethod,
    notes,
    colleaguesStr,
    photosList,
    dateTimeStr,
    jalaliDate: r.jalaliDate || '---',
    jalaliTime: r.jalaliTime || '---',
    syncedDate,
    syncedTime,
    syncedDateTimeStr,
    isPendingSync,
    locationStr,
    id: r.id
  };
}

// تبدیل هر رکورد دمونتاژ دارای مقصد (انبارک بخش یا ASSET ID جدید) به دو سطر مجزا در گزارش‌گیری و کارتابل مدیران:
// سطر اول: ASSET ID انبارک بخش / مقصد جدید (با Rebuildable اصلی تجهیز و زمان ثبت‌شده کامل)
// سطر دوم: ASSET ID محل (با Rebuildable خالی‌شده AU-0000 و بدون زمان)
function buildExpandedReportRowsForRecord(r) {
  const baseRow = getReportRowData(r, 0);
  const transfers = [];
  const seenTransfers = new Set();

  const replRebPool = Array.isArray(r.rebuildableReplacements)
    ? r.rebuildableReplacements.flatMap((rep) => rep ? [rep.oldRebuildable, rep.rebuildable] : [])
    : [];

  const tryPushTransfer = (actType, c, fallbackAsett, fallbackReb, fallbackDesc, actObj) => {
    if (!c || typeof c !== 'object') return;
    const rawNewAsset = String(c.newAssetId || '').trim();
    const rawNewReb = String(c.newRebuildable || '').trim();
    const rawWh = String(c.warehouseAssetId || '').trim();
    const isDisassembly = String(actType || '').includes('دمونتاژ') || String(r.activityType || '').includes('دمونتاژ');
    const isAssembly = (String(actType || '').includes('مونتاژ') || String(r.activityType || '').includes('مونتاژ')) && !isDisassembly;

    if (isAssembly && rawWh) {
      const targetAsett = String(fallbackAsett || c.asset || r.asett || '').trim();
      const assembledReb = pickRealRebuildableCode([c.rebuildable, c.oldRebuildable, fallbackReb, r.rebuildable])
        || String(c.rebuildable || c.oldRebuildable || fallbackReb || r.rebuildable || '').trim();
      if (targetAsett && rawWh && assembledReb) {
        const dedupKey = `asm|${targetAsett.toLowerCase()}|${assembledReb.toLowerCase()}|${rawWh.toLowerCase()}`;
        if (!seenTransfers.has(dedupKey)) {
          seenTransfers.add(dedupKey);
          transfers.push({
            isAssembly: true,
            fieldAsettRaw: targetAsett,
            fieldDescHint: String(fallbackDesc || c.rebuildableDesc || r.rebuildableDesc || '').trim(),
            assembledReb,
            whAssetId: rawWh,
            whUnitHint: String(c.warehouseUnit || baseRow.unit || '').trim(),
            whDescHint: String(c.warehouseDescription || '').trim(),
            slotRebuildableRaw: String(c.slotRebuildable || '').trim(),
            previousRebuildable: pickRealRebuildableCode([c.previousRebuildable, c.slotRebuildable]),
            occupiedSlotConflict: Boolean(c.occupiedSlotConflict) || Boolean(pickRealRebuildableCode([c.previousRebuildable, c.slotRebuildable])),
            actType: String(actType || r.activityType || 'مونتاژ تجهیزات').trim(),
            actObj: actObj || null,
          });
        }
      }
      return;
    }

    const candidateDest = rawWh || rawNewAsset || (!['AU-0000', ''].includes(rawNewReb.toUpperCase()) ? rawNewReb : '');
    const destUp = candidateDest.toUpperCase();
    const isWhDest = Boolean(candidateDest) && (isWarehouseAssetCodeClient(candidateDest) || destUp === 'AU-00000' || destUp === 'AU-0000100' || destUp === 'AU-0000200');
    const isTransfer = isDisassembly && (
      Boolean(c.transferredToWarehouse) ||
      Boolean(rawWh) ||
      (Boolean(rawNewAsset) && destUp !== 'AU-0000') ||
      isWhDest
    );
    if (!isTransfer) return;

    const destCode = candidateDest;
    const fieldAsettRaw = String(fallbackAsett || c.asset || r.asett || '').trim();
    const descHint = String(fallbackDesc || c.oldRebuildableDesc || c.rebuildableDesc || r.rebuildableDesc || '').trim();
    const disassembledReb =
      pickRealRebuildableCode([c.oldRebuildable, c.rebuildable, fallbackReb, r.rebuildable, ...replRebPool]) ||
      recoverEquipmentMainRebuildable(fieldAsettRaw, descHint) ||
      String(c.rebuildable || c.oldRebuildable || fallbackReb || r.rebuildable || '').trim();

    if (!destCode || destUp === 'AU-0000' || !disassembledReb) return;
    if (fieldAsettRaw && destCode.toLowerCase() === fieldAsettRaw.toLowerCase()) return;

    const dedupKey = `${fieldAsettRaw.toLowerCase()}|${disassembledReb.toLowerCase()}|${destCode.toLowerCase()}`;
    if (seenTransfers.has(dedupKey)) return;
    seenTransfers.add(dedupKey);

    transfers.push({
      isAssembly: false,
      fieldAsettRaw,
      fieldDescHint: descHint,
      disassembledReb,
      destCode,
      isWarehouseDest: isWhDest || Boolean(c.transferredToWarehouse) || Boolean(rawWh),
      transferLabel: String(c.transferLabel || 'انتقال به انبارک بخش').trim(),
      whUnitHint: String(c.warehouseUnit || baseRow.unit || '').trim(),
      whDescHint: String(c.warehouseDescription || '').trim(),
      actType: String(actType || r.activityType || 'دمونتاژ تجهیزات').trim(),
      actObj: actObj || null,
    });
  };

  if (Array.isArray(r.activities) && r.activities.length > 0) {
    r.activities.forEach((act) => {
      if (!act) return;
      tryPushTransfer(act.type, act.conditionalFields, act.asett, act.rebuildable, act.rebuildableDesc, act);
    });
  } else {
    tryPushTransfer(r.activityType, r.conditionalFields, r.asett, r.rebuildable, r.rebuildableDesc, null);
  }

  if (transfers.length === 0 && Array.isArray(r.rebuildableReplacements)) {
    r.rebuildableReplacements.forEach((rep) => {
      tryPushTransfer(rep?.actionType || r.activityType, rep, rep?.asset, rep?.rebuildable || rep?.oldRebuildable, rep?.oldDescription, null);
    });
  }

  if (transfers.length === 0) {
    return [{
      ...baseRow,
      rowUid: `${r.id}::std`,
      rowRole: 'standard',
    }];
  }

  const expanded = [];
  transfers.forEach((t, tIdx) => {
    if (t.isAssembly) {
      const resolvedWh = resolveFullAssetInfo(t.whAssetId, []);
      const whDisplay = resolvedWh.full && resolvedWh.full !== '---' ? resolvedWh.full : t.whAssetId;
      const whShort = resolvedWh.short || t.whAssetId;
      const whDesc = t.whDescHint || (t.whUnitHint ? `انبارک ${t.whUnitHint}` : 'انبارک بخش');

      const aObjAsm = t.actObj;
      const aDurValAsm = aObjAsm
        ? (aObjAsm.durationFormatted || aObjAsm.durationDigital || (aObjAsm.durationTotalSeconds ? `${aObjAsm.durationTotalSeconds} ثانیه` : ''))
        : '';
      const asmDurationValue = (baseRow.durationValue && baseRow.durationValue !== '---')
        ? baseRow.durationValue
        : (aDurValAsm || '---');
      const asmDurationMethod = (asmDurationValue !== '---')
        ? ((baseRow.durationMethod && baseRow.durationMethod !== '---' && baseRow.durationMethod !== 'نامشخص')
            ? baseRow.durationMethod
            : (aObjAsm && aObjAsm.durationMethod ? (String(aObjAsm.durationMethod).includes('کرنومتر') ? 'اتوماتیک (کرنومتر)' : aObjAsm.durationMethod) : 'دستی'))
        : '---';
      const asmDurationWithMethod = asmDurationValue !== '---'
        ? `${asmDurationValue} (${asmDurationMethod})`
        : '---';

      const asmActivityWithoutTime = String(baseRow.activityFull || '')
        .replace(/\s*به زمان:\s*[^|]+?(?=\s*\||$)/g, '')
        .trim() || (t.actType || 'مونتاژ تجهیزات');

      let asmActivityFull = String(baseRow.activityFull || '').trim() || (t.actType || 'مونتاژ تجهیزات');
      if (asmDurationValue !== '---' && !asmActivityFull.includes('به زمان:')) {
        asmActivityFull = `${asmActivityFull} به زمان: ${asmDurationValue} (${asmDurationMethod})`;
      }

      const resolvedField = resolveFullAssetInfo(t.fieldAsettRaw, [t.assembledReb]);
      const fieldDisplay = resolvedField.full || t.fieldAsettRaw || '---';
      const fieldDesc = findAssetDescriptionByAsett(fieldDisplay) || t.fieldDescHint || '';
      const fieldDescList = fieldDesc ? [fieldDesc] : [];

      // سطر اول: مونتاژ تجهیز (دارای مدت زمان ثبت‌شده کامل)
      expanded.push({
        ...baseRow,
        rowUid: `${r.id}::${tIdx}::asm_main`,
        rowRole: 'assembly_main',
        slotRebuildableRaw: t.slotRebuildableRaw || '',
        previousRebuildable: t.previousRebuildable || '',
        occupiedSlotConflict: Boolean(t.occupiedSlotConflict),
        asett: fieldDisplay,
        asettEntries: fieldDisplay && fieldDisplay !== '---' ? [{ full: fieldDisplay, short: resolvedField.short || '' }] : [],
        asettDesc: fieldDesc,
        asettDescList: fieldDescList,
        asettWithDesc: fieldDesc ? `${fieldDisplay} - ${fieldDesc}` : fieldDisplay,
        rebuildable: t.assembledReb,
        rebuildableEntries: [{ code: t.assembledReb, desc: fieldDesc }],
        rebuildableWithDesc: fieldDesc ? `${t.assembledReb} - ${fieldDesc}` : t.assembledReb,
        transferInfo: 'مونتاژ تجهیز',
        activityFull: asmActivityFull,
        durationValue: asmDurationValue,
        durationMethod: asmDurationMethod,
        durationWithMethod: asmDurationWithMethod,
      });

      // سطر دوم: انتقال از انبارک بخش (بدون زمان - مشمول هایلایت قرمز خطا نیست)
      expanded.push({
        ...baseRow,
        rowUid: `${r.id}::${tIdx}::asm_wh`,
        rowRole: 'assembly_warehouse',
        asett: whDisplay,
        asettEntries: [{ full: whDisplay, short: whShort }],
        asettDesc: whDesc,
        asettDescList: [whDesc],
        asettWithDesc: `${whDisplay} - ${whDesc}`,
        rebuildable: 'کسر از انبارک',
        rebuildableEntries: [{ code: 'کسر از انبارک', desc: whDesc }],
        rebuildableWithDesc: 'کسر از انبارک',
        transferInfo: 'انتقال از انبارک بخش',
        activityFull: asmActivityWithoutTime,
        durationValue: '---',
        durationMethod: '---',
        durationWithMethod: '---',
      });
      return;
    }

    const resolvedField = resolveFullAssetInfo(t.fieldAsettRaw, [t.disassembledReb, 'AU-0000']);
    const fieldAsettDisplay = resolvedField.full || t.fieldAsettRaw || '---';
    const fieldDesc =
      findAssetDescriptionByAsett(fieldAsettDisplay) ||
      t.fieldDescHint ||
      findAssetDescriptionByRebuildable(t.disassembledReb, fieldAsettDisplay) ||
      '';
    const fieldDescList = fieldDesc ? [fieldDesc] : [];

    const resolvedDest = resolveFullAssetInfo(t.destCode, []);
    const destDisplay = resolvedDest.full && resolvedDest.full !== '---' ? resolvedDest.full : t.destCode;
    const destShort = resolvedDest.short || t.destCode;
    const destPrimaryDesc = t.isWarehouseDest
      ? (
          t.whDescHint ||
          resolveTransferPresetDescription(t.destCode, 'warehouse', t.whUnitHint) ||
          findAssetDescriptionByAsett(destDisplay) ||
          (t.whUnitHint && t.whUnitHint !== '---' ? `انبارک ${t.whUnitHint}` : 'انبارک بخش')
        )
      : (findAssetDescriptionByAsett(destDisplay) || '');
    const destDescList = [];
    if (destPrimaryDesc) destDescList.push(destPrimaryDesc);
    if (fieldDesc && fieldDesc !== destPrimaryDesc) destDescList.push(fieldDesc);

    let row1TransferInfo = baseRow.transferInfo;
    if (t.isWarehouseDest) {
      const trLabel = t.transferLabel || 'انتقال به انبارک بخش';
      if (t.destCode && destPrimaryDesc) row1TransferInfo = `${trLabel} - ${t.destCode} (${destPrimaryDesc})`;
      else if (destPrimaryDesc && destPrimaryDesc !== trLabel) row1TransferInfo = `${trLabel} (${destPrimaryDesc})`;
      else if (t.destCode) row1TransferInfo = `${trLabel} (${t.destCode})`;
      else row1TransferInfo = trLabel;
    } else if (!row1TransferInfo || row1TransferInfo === '---') {
      row1TransferInfo = `انتقال به ${destDisplay}`;
    }

    // استخراج قطعی زمان برای سطر دمونتاژ تجهیز (از فعالیت یا کل رکورد)
    const aObj = t.actObj;
    const aDurVal = aObj
      ? (aObj.durationFormatted || aObj.durationDigital || (aObj.durationTotalSeconds ? `${aObj.durationTotalSeconds} ثانیه` : ''))
      : '';
    const disassemblyDurationValue = (baseRow.durationValue && baseRow.durationValue !== '---')
      ? baseRow.durationValue
      : (aDurVal || '---');
    const disassemblyDurationMethod = (disassemblyDurationValue !== '---')
      ? ((baseRow.durationMethod && baseRow.durationMethod !== '---' && baseRow.durationMethod !== 'نامشخص')
          ? baseRow.durationMethod
          : (aObj && aObj.durationMethod ? (String(aObj.durationMethod).includes('کرنومتر') ? 'اتوماتیک (کرنومتر)' : aObj.durationMethod) : 'دستی'))
      : '---';
    const disassemblyDurationWithMethod = disassemblyDurationValue !== '---'
      ? `${disassemblyDurationValue} (${disassemblyDurationMethod})`
      : '---';

    const activityWithoutTime = String(baseRow.activityFull || '')
      .replace(/\s*به زمان:\s*[^|]+?(?=\s*\||$)/g, '')
      .trim() || (t.actType || 'دمونتاژ تجهیزات');

    let disassemblyActivityFull = String(baseRow.activityFull || '').trim() || (t.actType || 'دمونتاژ تجهیزات');
    if (disassemblyDurationValue !== '---' && !disassemblyActivityFull.includes('به زمان:')) {
      disassemblyActivityFull = `${disassemblyActivityFull} به زمان: ${disassemblyDurationValue} (${disassemblyDurationMethod})`;
    }

    // سطر اول: انتقال به انبارک بخش / مقصد با Rebuildable اصلی تجهیز و بدون زمان
    expanded.push({
      ...baseRow,
      rowUid: `${r.id}::${tIdx}::dis_wh`,
      rowRole: 'disassembly_warehouse',
      asett: destDisplay,
      asettEntries: [{ full: destDisplay, short: destShort }],
      asettDesc: destDescList.join(' | '),
      asettDescList: destDescList,
      asettWithDesc: destDescList.length > 0 ? `${destDisplay} - ${destDescList.join(' | ')}` : destDisplay,
      rebuildable: t.disassembledReb,
      rebuildableEntries: [{ code: t.disassembledReb, desc: fieldDesc || destPrimaryDesc }],
      rebuildableWithDesc: fieldDesc ? `${t.disassembledReb} - ${fieldDesc}` : t.disassembledReb,
      transferInfo: row1TransferInfo,
      activityFull: activityWithoutTime,
      durationValue: '---',
      durationMethod: '---',
      durationWithMethod: '---',
    });

    // سطر دوم: دمونتاژ تجهیز (ASSET ID محل با AU-0000 و مدت زمان ثبت‌شده کامل)
    expanded.push({
      ...baseRow,
      rowUid: `${r.id}::${tIdx}::dis_main`,
      rowRole: 'disassembly_main',
      disassembledReb: t.disassembledReb || '',
      asett: fieldAsettDisplay,
      asettEntries: fieldAsettDisplay && fieldAsettDisplay !== '---'
        ? [{ full: fieldAsettDisplay, short: resolvedField.short || '' }]
        : [],
      asettDesc: fieldDesc,
      asettDescList: fieldDescList,
      asettWithDesc: fieldDesc ? `${fieldAsettDisplay} - ${fieldDesc}` : fieldAsettDisplay,
      rebuildable: 'AU-0000',
      rebuildableEntries: [{ code: 'AU-0000', desc: '' }],
      rebuildableWithDesc: 'AU-0000',
      transferInfo: 'دمونتاژ تجهیز',
      activityFull: disassemblyActivityFull,
      durationValue: disassemblyDurationValue,
      durationMethod: disassemblyDurationMethod,
      durationWithMethod: disassemblyDurationWithMethod,
    });
  });

  return expanded;
}

function detectAssemblyConflictMap(reportsSource) {
  const conflictMap = new Map();
  const list = Array.isArray(reportsSource) ? reportsSource.slice() : [];
  if (list.length === 0) return conflictMap;

  // مرتب‌سازی صعودی بر اساس زمان ثبت جهت تشخیص دقیق گزارش قبلی ثبت‌کننده Rebuildable ID
  list.sort((a, b) => (Number(a?.timestamp) || 0) - (Number(b?.timestamp) || 0));

  const normKey = (v) => String(v || '').trim().toLowerCase();
  const activeByAssetAndReb = new Map();
  const latestNonEmptyByAsset = new Map();

  const appendConflict = (rowUid, entry) => {
    if (!rowUid) return;
    const prev = conflictMap.get(rowUid);
    if (!prev) {
      conflictMap.set(rowUid, entry);
    } else if (!prev.message.includes(entry.message)) {
      conflictMap.set(rowUid, {
        ...prev,
        message: `${prev.message} | ${entry.message}`,
      });
    }
  };

  list.forEach((rec) => {
    if (!rec) return;
    const expanded = buildExpandedReportRowsForRecord(rec);
    expanded.forEach((row) => {
      if (!row || row.rowRole === 'assembly_warehouse' || row.rowRole === 'disassembly_warehouse') {
        return;
      }
      const aNorm = normKey(row.asett);
      if (!aNorm || aNorm === '---' || isWarehouseAssetCodeClient(row.asett)) return;

      if (row.rowRole === 'disassembly_main') {
        const disRebNorm = normKey(row.disassembledReb);
        if (disRebNorm) {
          activeByAssetAndReb.delete(`${aNorm}||${disRebNorm}`);
        }
        const curLatest = latestNonEmptyByAsset.get(aNorm);
        if (curLatest && (!disRebNorm || curLatest.rebuildableNorm === disRebNorm)) {
          latestNonEmptyByAsset.delete(aNorm);
        }
        return;
      }

      if (row.rowRole === 'assembly_main') {
        const slotRaw = String(row.slotRebuildableRaw || '').trim();
        const isExplicitEmptySlot = slotRaw ? isEmptyRebuildableSlotValue(slotRaw) : false;
        const explicitPrev = pickRealRebuildableCode([row.previousRebuildable, slotRaw]);

        let matchedPrev = null;
        if (explicitPrev) {
          matchedPrev = activeByAssetAndReb.get(`${aNorm}||${normKey(explicitPrev)}`) || null;
          if (!matchedPrev) {
            const lat = latestNonEmptyByAsset.get(aNorm);
            if (lat && lat.rebuildableNorm === normKey(explicitPrev)) {
              matchedPrev = lat;
            }
          }
        } else if (!isExplicitEmptySlot) {
          matchedPrev = latestNonEmptyByAsset.get(aNorm) || null;
        }

        const hasConflict = Boolean(explicitPrev) || Boolean(row.occupiedSlotConflict) || Boolean(!isExplicitEmptySlot && matchedPrev);
        if (hasConflict) {
          const prevCode = explicitPrev || (matchedPrev ? matchedPrev.rebuildable : '');
          const newRebCode = String(row.rebuildable || '').trim();
          const asmMsg = prevCode
            ? `خطای احتمالی: مونتاژ قطعه جدید (${newRebCode}) روی محل دارای قطعه قبلی (${prevCode}) بدون ثبت دمونتاژ قبلی انجام شده است.`
            : `خطای احتمالی: مونتاژ قطعه جدید (${newRebCode}) روی اسلات غیرخالی بدون وجود جای خالی AU-0000 انجام شده است.`;

          appendConflict(row.rowUid, {
            role: 'assembly',
            message: asmMsg,
            previousRebuildable: prevCode,
            newRebuildable: newRebCode,
          });

          if (matchedPrev && matchedPrev.rowUid && matchedPrev.rowUid !== row.rowUid) {
            const prevMsg = `خطای احتمالی: قطعه ثبت‌شده در این گزارش (${prevCode || matchedPrev.rebuildable}) پیش از ثبت دمونتاژ، با مونتاژ جدید (${newRebCode}) جایگزین شده است.`;
            appendConflict(matchedPrev.rowUid, {
              role: 'previous',
              message: prevMsg,
              previousRebuildable: prevCode || matchedPrev.rebuildable,
              newRebuildable: newRebCode,
            });
            activeByAssetAndReb.delete(`${aNorm}||${matchedPrev.rebuildableNorm}`);
          }
        }

        const newRebClean = String(row.rebuildable || '').trim();
        if (newRebClean && !isNonEquipmentRebuildablePlaceholder(newRebClean)) {
          const meta = {
            rowUid: row.rowUid,
            recordId: row.id,
            asett: row.asett,
            rebuildable: newRebClean,
            rebuildableNorm: normKey(newRebClean),
          };
          activeByAssetAndReb.set(`${aNorm}||${meta.rebuildableNorm}`, meta);
          latestNonEmptyByAsset.set(aNorm, meta);
        }
        return;
      }

      // گزارش عادی (تعمیر، بازدید، سرویس، یا رکوردهای قدیمی قبل از تفکیک)
      const rebClean = String(row.rebuildable || '').trim();
      if (rebClean && !isEmptyRebuildableSlotValue(rebClean) && !isNonEquipmentRebuildablePlaceholder(rebClean)) {
        const meta = {
          rowUid: row.rowUid,
          recordId: row.id,
          asett: row.asett,
          rebuildable: rebClean,
          rebuildableNorm: normKey(rebClean),
        };
        activeByAssetAndReb.set(`${aNorm}||${meta.rebuildableNorm}`, meta);
        latestNonEmptyByAsset.set(aNorm, meta);
      }
    });
  });

  return conflictMap;
}

function getExpandedReportRows(list) {
  const rows = [];
  (list || []).forEach((r) => {
    const parts = buildExpandedReportRowsForRecord(r);
    parts.forEach((row) => {
      rows.push({
        ...row,
        index: rows.length + 1,
      });
    });
  });
  return rows;
}

function applyAdminFilters() {
  let list = window.AppState.allReports || [];

  const search = (document.getElementById('filterSearchInput')?.value || '').toLowerCase().trim();
  const activity = document.getElementById('filterActivitySelect')?.value || '';
  const supervision = document.getElementById('filterSupervisionSelect')?.value || '';
  const unit = document.getElementById('filterUnitSelect')?.value || '';
  const dateFrom = document.getElementById('filterDateFrom')?.value.trim() || '';
  const dateTo = document.getElementById('filterDateTo')?.value.trim() || '';
  const timeFrom = document.getElementById('filterTimeFrom')?.value.trim() || '';
  const timeTo = document.getElementById('filterTimeTo')?.value.trim() || '';

  if (search) {
    list = list.filter((r) => {
      const notes = (r.reportNotes || '').toLowerCase();
      const asett = (r.asett || '').toLowerCase();
      const rebuild = (r.rebuildable || '').toLowerCase();
      const opName = r.operator ? `${r.operator.firstName} ${r.operator.lastName} ${r.operator.personnelId}`.toLowerCase() : '';
      const colleagues = (r.colleagues || []).map(c => typeof c === 'object' && c !== null ? `${c.name} ${c.code}` : c).join(' ').toLowerCase();
      const cond = r.conditionalFields || {};
      const resolvedAsett = resolveFullAssetInfo(r.asett || '', [r.rebuildable, cond.rebuildable, cond.oldRebuildable, cond.newRebuildable]);
      const fullAsettSearch = `${resolvedAsett.full || ''} ${resolvedAsett.short || ''}`.toLowerCase();
      const asettLookup = findAssetDescriptionByAsett(r.asett || '');
      const actDetails = Array.isArray(r.activities)
        ? r.activities.map(a => {
            const c = a.conditionalFields || {};
            const actResolved = resolveFullAssetInfo(a.asett || c.asset || r.asett || '', [a.rebuildable, c.rebuildable, c.oldRebuildable, c.newRebuildable]);
            const oldLookup = findAssetDescriptionByRebuildable(c.rebuildable || c.oldRebuildable || a.rebuildable || '', a.asett || r.asett || '');
            const newAssetLookup = c.newAssetId ? findAssetDescriptionByAsett(c.newAssetId) : '';
            return `${a.type || ''} ${a.asett || ''} ${actResolved.full || ''} ${actResolved.short || ''} ${a.rebuildable || ''} ${a.rebuildableDesc || ''} ${oldLookup} ${c.rebuildable || ''} ${c.oldRebuildable || ''} ${c.oldRebuildableDesc || ''} ${c.newAssetId || ''} ${c.newAssetDesc || ''} ${newAssetLookup} ${c.newRebuildable || ''} ${c.newRebuildableDesc || ''} ${c.warehouseAssetId || ''} ${c.warehouseUnit || ''} ${c.referenceTool || ''} ${c.footage || ''} ${c.equipmentId || ''} ${c.deviceTag || ''} ${c.transferLabel || ''} ${c.warehouseDescription || ''} au-0000`;
          }).join(' ').toLowerCase()
        : `${r.activityType || ''} ${r.rebuildableDesc || ''} ${findAssetDescriptionByRebuildable(cond.rebuildable || cond.oldRebuildable || r.rebuildable || '', r.asett || '')} ${cond.rebuildable || ''} ${cond.oldRebuildable || ''} ${cond.oldRebuildableDesc || ''} ${cond.newAssetId || ''} ${cond.newAssetDesc || ''} ${cond.newRebuildable || ''} ${cond.newRebuildableDesc || ''} ${cond.warehouseAssetId || ''} ${cond.warehouseUnit || ''} ${cond.referenceTool || ''} ${cond.footage || ''} ${cond.equipmentId || ''} ${cond.deviceTag || ''} ${cond.transferLabel || ''} ${cond.warehouseDescription || ''} au-0000`.toLowerCase();
      return notes.includes(search) || asett.includes(search) || fullAsettSearch.includes(search) || asettLookup.toLowerCase().includes(search) || rebuild.includes(search) || opName.includes(search) || colleagues.includes(search) || actDetails.includes(search);
    });
  }

  if (activity) {
    if (activity.includes('conf') || activity.includes('calib')) {
      list = list.filter((r) => (r.activityType || '').includes('conf') || (r.activityType || '').includes('calib') || (r.activityType || '').includes('تنظیمات حرفه‌ای'));
    } else if (activity.includes('مکانیکال') || activity.includes('آچارکشی اتصالات')) {
      list = list.filter((r) => (r.activityType || '').includes('مکانیکال') || (r.activityType || '').includes('آچارکشی اتصالات'));
    } else if (activity.includes('نظارت')) {
      list = list.filter((r) => (r.activityType || '').includes('نظارت'));
    } else {
      list = list.filter((r) => r.activityType === activity);
    }
  }

  if (supervision) {
    list = list.filter((r) => {
      const rSup = r.operator ? (r.operator.supervision || '').trim() : '';
      if (rSup === supervision) return true;
      const allUnits = getStoredUnits();
      const uObj = allUnits.find((u) => u.name === (r.operator ? r.operator.unit : ''));
      return uObj && uObj.supervision === supervision;
    });
  }

  if (unit) {
    list = list.filter((r) => r.operator && r.operator.unit === unit);
  }

  if (dateFrom) {
    list = list.filter((r) => (r.jalaliDate || '') >= dateFrom);
  }

  if (dateTo) {
    list = list.filter((r) => (r.jalaliDate || '') <= dateTo);
  }

  // فیلتر ساعت (از ساعت مشخص تا ساعت مشخص)
  if (timeFrom || timeTo) {
    const fromMin = normalizeTimeToMinutes(timeFrom);
    const toMin = normalizeTimeToMinutes(timeTo);

    list = list.filter((r) => {
      let recMin = null;
      if (r.jalaliTime) {
        recMin = normalizeTimeToMinutes(r.jalaliTime);
      }
      if (recMin === null && r.timestamp) {
        const d = new Date(r.timestamp);
        recMin = (d.getHours() * 60) + d.getMinutes();
      }
      if (recMin === null) return true;

      if (fromMin !== null && toMin !== null) {
        if (fromMin <= toMin) {
          return recMin >= fromMin && recMin <= toMin;
        } else {
          // عبور از نیمه شب (مانند شیفت شب از ۲۲:۰۰ تا ۰۶:۰۰)
          return recMin >= fromMin || recMin <= toMin;
        }
      } else if (fromMin !== null) {
        return recMin >= fromMin;
      } else if (toMin !== null) {
        return recMin <= toMin;
      }
      return true;
    });
  }

  window.AppState.filteredReports = list;
  renderReportsTable(list);
}

function resetAdminFilters() {
  if (document.getElementById('filterSearchInput')) document.getElementById('filterSearchInput').value = '';
  if (document.getElementById('filterActivitySelect')) document.getElementById('filterActivitySelect').value = '';
  if (document.getElementById('filterDateFrom')) document.getElementById('filterDateFrom').value = '';
  if (document.getElementById('filterDateTo')) document.getElementById('filterDateTo').value = '';
  if (document.getElementById('filterTimeFrom')) document.getElementById('filterTimeFrom').value = '';
  if (document.getElementById('filterTimeTo')) document.getElementById('filterTimeTo').value = '';

  const user = window.AppState.currentUser;
  const isSuperAdmin = isMasterAdmin(user);
  const userSup = user ? (user.supervision || '').trim() : '';
  const userUnit = user ? (user.unit || '').trim() : '';
  const isGlobalSup = isSuperAdmin || !userSup || userSup === 'همه سرپرستی‌ها' || userSup === 'کل سرپرستی‌ها';
  const isGlobalUnit = isSuperAdmin || !userUnit || userUnit === 'همه واحدها' || userUnit === 'کل واحدها';

  const filterSupSelect = document.getElementById('filterSupervisionSelect');
  const filterUnitSelect = document.getElementById('filterUnitSelect');

  if (isGlobalSup) {
    if (filterSupSelect) filterSupSelect.value = '';
  } else {
    if (filterSupSelect) filterSupSelect.value = userSup;
  }

  if (isGlobalSup && isGlobalUnit) {
    if (filterUnitSelect) filterUnitSelect.value = '';
  } else if (!isGlobalSup && isGlobalUnit) {
    if (filterUnitSelect) filterUnitSelect.value = '';
  } else {
    if (filterUnitSelect) filterUnitSelect.value = userUnit;
  }

  applyAdminFilters();
}

function renderReportsTable(list) {
  const tbody = document.getElementById('reportsTableBody');
  const emptyBox = document.getElementById('reportsEmptyState');
  const topScrollRow = document.getElementById('reportsTopScrollHeaderRow');
  const conflictBanner = document.getElementById('reportsConflictSummaryBanner');
  const conflictBannerText = document.getElementById('reportsConflictSummaryText');
  if (!tbody) return;

  tbody.innerHTML = '';
  if (!list || list.length === 0) {
    if (emptyBox) emptyBox.classList.remove('hidden');
    if (topScrollRow) topScrollRow.classList.add('hidden');
    if (conflictBanner) conflictBanner.classList.add('hidden');
    return;
  }
  if (emptyBox) emptyBox.classList.add('hidden');
  if (topScrollRow) topScrollRow.classList.remove('hidden');

  const conflictSource = (Array.isArray(window.AppState?.allReports) && window.AppState.allReports.length > 0)
    ? window.AppState.allReports
    : list;
  const conflictMap = detectAssemblyConflictMap(conflictSource);
  let conflictedRowCount = 0;

  const expandedRows = getExpandedReportRows(list);
  expandedRows.forEach((d) => {
    const tr = document.createElement('tr');
    const isWarehouseTransferRow = d.rowRole === 'assembly_warehouse' || d.rowRole === 'disassembly_warehouse';
    const conflictInfo = !isWarehouseTransferRow ? (conflictMap.get(d.rowUid) || null) : null;
    if (conflictInfo) conflictedRowCount += 1;

    tr.className = conflictInfo
      ? 'report-conflict-row transition'
      : 'hover:bg-slate-800/40 transition';

    const safeId = escapeHtml(String(d.id));
    let photoThumb = '<span class="text-xs text-slate-500">بدون تصویر</span>';
    if (d.photosList.length === 1) {
      photoThumb = `<img src="${d.photosList[0]}" onclick="showDetailModal('${safeId}')" class="w-10 h-10 object-cover rounded cursor-pointer border border-slate-700 hover:scale-105 transition" title="مشاهده تصویر">`;
    } else if (d.photosList.length > 1) {
      photoThumb = `
        <div class="relative inline-block cursor-pointer" onclick="showDetailModal('${safeId}')" title="مشاهده ${d.photosList.length} تصویر">
          <img src="${d.photosList[0]}" class="w-10 h-10 object-cover rounded border border-amber-500/60 shadow hover:scale-105 transition">
          <span class="absolute -top-1.5 -left-1.5 bg-amber-500 text-slate-950 font-bold text-[9px] px-1 rounded-full border border-slate-900 shadow">
            +${d.photosList.length}
          </span>
        </div>
      `;
    }

    const durationBadgeClass = d.durationMethod.includes('اتوماتیک')
      ? 'bg-cyan-950/80 text-cyan-300 border border-cyan-800/60'
      : 'bg-amber-950/80 text-amber-300 border border-amber-800/60';

    const asettCellClass = d.asettDescList.length > 0
      ? 'min-w-[175px] max-w-[260px] align-top'
      : 'whitespace-nowrap';
    const asettCellHtml = `
      <div class="font-mono text-xs whitespace-nowrap font-bold">${renderAsettEntriesHtml(d.asettEntries, d.asett, 'text-amber-400')}</div>
      ${d.asettDescList.length > 0
        ? `<div class="text-[11px] text-slate-300 font-sans font-normal leading-relaxed whitespace-normal break-words mt-0.5">${d.asettDescList.map((desc, descIdx) => `<div class="${descIdx > 0 ? 'mt-1 pt-1 border-t border-slate-800/70' : ''}">${escapeHtml(desc)}</div>`).join('')}</div>`
        : ''}
    `;

    const rebCellClass = d.rebuildable !== '---'
      ? (String(d.rebuildable).toUpperCase() === 'AU-0000'
          ? 'font-mono text-xs text-amber-300 whitespace-nowrap font-bold'
          : (conflictInfo ? 'font-mono text-xs text-rose-300 whitespace-nowrap font-black' : 'font-mono text-xs text-cyan-400 whitespace-nowrap font-bold'))
      : 'font-mono text-xs text-slate-500 whitespace-nowrap';
    const transferCellClass = d.transferInfo !== '---'
      ? 'text-xs text-amber-300 font-bold min-w-[160px]'
      : 'text-xs text-slate-500 whitespace-nowrap';
    const refToolCellClass = d.referenceTool !== '---'
      ? 'font-mono text-xs text-blue-300 font-bold whitespace-nowrap'
      : 'font-mono text-xs text-slate-500 whitespace-nowrap';
    const footageCellClass = d.footage !== '---'
      ? 'text-xs text-emerald-300 font-bold whitespace-nowrap'
      : 'text-xs text-slate-500 whitespace-nowrap';
    const equipIdCellClass = d.equipmentId !== '---'
      ? 'font-mono text-xs text-amber-300 font-bold whitespace-nowrap'
      : 'font-mono text-xs text-slate-500 whitespace-nowrap';
    const deviceTagCellClass = d.deviceTag !== '---'
      ? 'font-mono text-xs text-blue-300 font-bold whitespace-nowrap'
      : 'font-mono text-xs text-slate-500 whitespace-nowrap';

    const conflictInlineHtml = conflictInfo
      ? `<div class="report-conflict-badge mt-1.5 px-2.5 py-1.5 rounded-lg bg-rose-950/90 border border-rose-500/75 text-[11px] font-bold text-rose-200 leading-relaxed flex items-start gap-1.5 whitespace-normal break-words"><span class="shrink-0">⚠️</span><span>${escapeHtml(conflictInfo.message)}</span></div>`
      : '';

    tr.innerHTML = `
      <td class="p-3 text-center text-slate-400 font-mono text-xs border-b border-slate-800">${d.index}</td>
      <td class="p-3 font-mono font-bold text-amber-300 text-xs whitespace-nowrap border-b border-slate-800">${escapeHtml(d.personnelId)}</td>
      <td class="p-3 whitespace-nowrap font-medium text-slate-100 border-b border-slate-800">${escapeHtml(d.fullName)}</td>
      <td class="p-3 whitespace-nowrap text-slate-300 text-xs border-b border-slate-800">${escapeHtml(d.supervision)}</td>
      <td class="p-3 whitespace-nowrap text-slate-300 text-xs border-b border-slate-800">${escapeHtml(d.unit)}</td>
      <td class="p-3 whitespace-nowrap text-slate-400 text-xs border-b border-slate-800">${escapeHtml(d.role)}</td>
      <td class="p-3 border-b border-slate-800 ${asettCellClass}">${asettCellHtml}</td>
      <td class="p-3 border-b border-slate-800 ${rebCellClass}">${escapeHtml(d.rebuildable)}</td>
      <td class="p-3 border-b border-slate-800 ${transferCellClass}">${escapeHtml(d.transferInfo)}</td>
      <td class="p-3 text-xs min-w-[220px] border-b border-slate-800"><div class="font-bold text-slate-200">${escapeHtml(d.activityFull)}</div>${conflictInlineHtml}</td>
      <td class="p-3 border-b border-slate-800 ${refToolCellClass}">${escapeHtml(d.referenceTool)}</td>
      <td class="p-3 border-b border-slate-800 ${footageCellClass}">${escapeHtml(d.footage)}</td>
      <td class="p-3 border-b border-slate-800 ${equipIdCellClass}">${escapeHtml(d.equipmentId)}</td>
      <td class="p-3 border-b border-slate-800 ${deviceTagCellClass}">${escapeHtml(d.deviceTag)}</td>
      <td class="p-3 text-xs whitespace-nowrap border-b border-slate-800">
        ${d.durationValue === '---' && d.durationMethod === '---'
          ? '<span class="font-mono text-slate-500">---</span>'
          : `<span class="font-mono font-bold text-cyan-300">${escapeHtml(d.durationValue)}</span><span class="text-[10px] px-1.5 py-0.5 rounded font-bold mr-1 ${durationBadgeClass}">${escapeHtml(d.durationMethod)}</span>`}
      </td>
      <td class="p-3 text-xs text-slate-300 min-w-[200px] max-w-[300px] align-top border-b border-slate-800" title="${escapeHtml(d.notes)}"><div class="whitespace-pre-wrap break-words leading-relaxed">${escapeHtml(d.notes)}</div></td>
      <td class="p-3 text-xs text-slate-300 min-w-[140px] whitespace-normal border-b border-slate-800">${escapeHtml(d.colleaguesStr)}</td>
      <td class="p-3 text-center whitespace-nowrap border-b border-slate-800">${photoThumb}</td>
      <td class="p-3 whitespace-nowrap border-b border-slate-800">
        <div class="font-bold text-slate-200 text-xs">${escapeHtml(d.jalaliDate)}</div>
        <div class="text-[11px] text-slate-400 font-mono">${escapeHtml(d.jalaliTime)}</div>
      </td>
      <td class="p-3 whitespace-nowrap border-b border-slate-800">
        ${d.isPendingSync
          ? `<span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-950/80 text-amber-300 border border-amber-700/60">در انتظار همگام‌سازی</span>`
          : `<div class="font-bold text-emerald-400 text-xs">${escapeHtml(d.syncedDate)}</div><div class="text-[11px] text-slate-400 font-mono">${escapeHtml(d.syncedTime)}</div>`
        }
      </td>
      <td class="p-3 font-mono text-[11px] text-slate-400 whitespace-nowrap text-right border-b border-slate-800" dir="ltr">${escapeHtml(d.locationStr)}</td>
      <td class="p-3 text-center whitespace-nowrap sticky left-0 z-10 bg-slate-950/95 border-b border-slate-800 shadow-md">
        <div class="flex items-center justify-center gap-1.5">
          <button onclick="showDetailModal('${safeId}')" class="p-1.5 rounded-lg bg-blue-900/40 hover:bg-blue-800 text-blue-300 transition" title="مشاهده کامل">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
          </button>
          <button onclick="confirmDeleteReport('${safeId}')" class="p-1.5 rounded-lg bg-red-950/50 hover:bg-red-900 text-red-400 transition" title="حذف رکورد">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  if (conflictBanner && conflictBannerText) {
    if (conflictedRowCount > 0) {
      conflictBannerText.textContent = `${conflictedRowCount} ردیف گزارش دارای تداخل احتمالی مونتاژ (عدم ثبت دمونتاژ قطعه قبلی) با هایلایت قرمز و پیام خطای احتمالی مشخص شده‌اند (گزارش‌های انتقال از انبار مستثنی هستند).`;
      conflictBanner.classList.remove('hidden');
    } else {
      conflictBannerText.textContent = '';
      conflictBanner.classList.add('hidden');
    }
  }

  initReportsTableStickyScroll();
  syncReportsTopScrollbarLayout();
}

// ==========================================
// همگام‌سازی نوار اسکرول افقی زیر سربرگ ثابت جدول گزارش‌ها
// ==========================================
let _reportsScrollSyncInitialized = false;
let _reportsScrollSyncLock = false;
let _reportsTableResizeObserver = null;

function updateReportsScrollButtonsState() {
  const wrapper = document.getElementById('reportsTableScrollWrapper');
  const rightBtn = document.getElementById('reportsScrollRightBtn');
  const leftBtn = document.getElementById('reportsScrollLeftBtn');
  if (!wrapper) return;

  const maxScroll = Math.max(0, wrapper.scrollWidth - wrapper.clientWidth);
  if (maxScroll <= 1) {
    if (rightBtn) rightBtn.disabled = true;
    if (leftBtn) leftBtn.disabled = true;
    return;
  }

  // در مرورگرهای مدرن برای dir="rtl" مقدار scrollLeft بین 0 (منتهی‌الیه راست) تا -maxScroll (منتهی‌الیه چپ) تغییر می‌کند
  const sl = wrapper.scrollLeft;
  const atRightEdge = sl >= -2 && sl <= 2;
  const atLeftEdge = Math.abs(sl) >= maxScroll - 2;

  if (rightBtn) rightBtn.disabled = atRightEdge;
  if (leftBtn) leftBtn.disabled = atLeftEdge;
}

function syncReportsTopScrollbarLayout() {
  const wrapper = document.getElementById('reportsTableScrollWrapper');
  const table = document.getElementById('reportsMainTable');
  const headerRow = document.getElementById('reportsTableHeaderRow');
  const topBarSticky = document.getElementById('reportsTopScrollBarSticky');
  const topTrack = document.getElementById('reportsTopScrollTrack');
  const topSpacer = document.getElementById('reportsTopScrollSpacer');
  const topRow = document.getElementById('reportsTopScrollHeaderRow');
  if (!wrapper || !table || !headerRow || !topBarSticky || !topTrack || !topSpacer) return;

  if (topRow && topRow.classList.contains('hidden')) return;

  // محاسبه ارتفاع دقیق ردیف سربرگ برای قرار گرفتن نوار دقیقاً زیر آن
  const headerHeight = Math.ceil(headerRow.getBoundingClientRect().height) || 44;
  wrapper.style.setProperty('--reports-thead-height', `${headerHeight}px`);

  // تنظیم عرض نوار ثابت دقیقاً برابر عرض قابل مشاهده جدول تا با اسکرول افقی جابه‌جا نشود
  const visibleWidth = wrapper.clientWidth;
  if (visibleWidth > 0) {
    topBarSticky.style.width = `${visibleWidth}px`;
  }

  // تنظیم عرض spacer داخلی به‌طوری‌که حداکثر جابه‌جایی اسکرول نوار بالایی دقیقاً برابر جدول اصلی باشد (۱ به ۱)
  const maxWrapScroll = Math.max(0, table.scrollWidth - wrapper.clientWidth);
  const trackWidth = topTrack.clientWidth;
  if (trackWidth > 0) {
    topSpacer.style.width = `${Math.max(trackWidth, trackWidth + maxWrapScroll)}px`;
  } else {
    topSpacer.style.width = `${table.scrollWidth}px`;
  }

  _reportsScrollSyncLock = true;
  topTrack.scrollLeft = wrapper.scrollLeft;
  _reportsScrollSyncLock = false;
  updateReportsScrollButtonsState();
}

function initReportsTableStickyScroll() {
  const wrapper = document.getElementById('reportsTableScrollWrapper');
  const table = document.getElementById('reportsMainTable');
  const topTrack = document.getElementById('reportsTopScrollTrack');
  if (!wrapper || !topTrack) return;

  if (!_reportsScrollSyncInitialized) {
    _reportsScrollSyncInitialized = true;

    wrapper.addEventListener('scroll', () => {
      if (_reportsScrollSyncLock) return;
      _reportsScrollSyncLock = true;
      topTrack.scrollLeft = wrapper.scrollLeft;
      _reportsScrollSyncLock = false;
      updateReportsScrollButtonsState();
    }, { passive: true });

    topTrack.addEventListener('scroll', () => {
      if (_reportsScrollSyncLock) return;
      _reportsScrollSyncLock = true;
      wrapper.scrollLeft = topTrack.scrollLeft;
      _reportsScrollSyncLock = false;
      updateReportsScrollButtonsState();
    }, { passive: true });

    window.addEventListener('resize', () => {
      requestAnimationFrame(syncReportsTopScrollbarLayout);
    });

    if (typeof ResizeObserver !== 'undefined') {
      _reportsTableResizeObserver = new ResizeObserver(() => {
        requestAnimationFrame(syncReportsTopScrollbarLayout);
      });
      _reportsTableResizeObserver.observe(wrapper);
      if (table) _reportsTableResizeObserver.observe(table);
    }
  }

  requestAnimationFrame(() => {
    syncReportsTopScrollbarLayout();
    setTimeout(syncReportsTopScrollbarLayout, 80);
  });
}

function scrollReportsTableBy(delta) {
  const wrapper = document.getElementById('reportsTableScrollWrapper');
  if (!wrapper) return;
  wrapper.scrollBy({ left: delta, behavior: 'smooth' });
}

window.scrollReportsTableBy = scrollReportsTableBy;
window.syncReportsTopScrollbarLayout = syncReportsTopScrollbarLayout;

function showDetailModal(id) {
  const record = (window.AppState.allReports || []).find((r) => String(r.id) === String(id));
  if (!record) return;

  const content = document.getElementById('reportDetailContent');
  if (!content) return;

  const op = record.operator || {};

  // پردازش و نمایش فعالیت‌های چندگانه همراه با زمان اختصاصی هر فعالیت
  let activitiesHtml = '';
  if (Array.isArray(record.activities) && record.activities.length > 0) {
    activitiesHtml = record.activities.map((act, i) => {
      let conds = '';
      if (act.conditionalFields) {
        if (act.conditionalFields.footage) conds += ` - متراژ: ${act.conditionalFields.footage} متر`;
        if (act.conditionalFields.equipmentId) conds += ` - شناسایی تجهیز: ${act.conditionalFields.equipmentId}`;
        if (act.conditionalFields.deviceTag) conds += ` - شماره تجهیز: ${act.conditionalFields.deviceTag}`;
        if (act.conditionalFields.referenceTool) conds += ` - مرجع: ${act.conditionalFields.referenceTool}`;
        if (act.conditionalFields.newAssetId || act.conditionalFields.newRebuildable || act.conditionalFields.warehouseAssetId) {
          if (act.conditionalFields.transferredToWarehouse) {
            const whCode = act.conditionalFields.warehouseAssetId || act.conditionalFields.newAssetId || act.conditionalFields.newRebuildable;
            conds += ` - ${act.conditionalFields.transferLabel || 'انتقال به انبارک بخش'}: انبارک ${whCode} (${act.conditionalFields.warehouseDescription || 'انبارک قسمت'}) | وضعیت محل: AU-0000`;
          } else if (act.conditionalFields.newAssetId) {
            conds += ` - ASSET ID جدید: ${act.conditionalFields.newAssetId}`;
          } else if (String(act.conditionalFields.newRebuildable || '').toUpperCase() === 'AU-0000') {
            conds += ` - وضعیت محل: AU-0000`;
          } else if (act.conditionalFields.newRebuildable) {
            conds += ` - ASSET ID جدید: ${act.conditionalFields.newRebuildable}`;
          }
        }
      }

      const actTime = (act.durationFormatted || act.durationDigital) 
        ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">⏱️ ${escapeHtml(act.durationFormatted || act.durationDigital)} <span class="text-[10px] text-slate-400 font-sans font-normal">(${escapeHtml(act.durationMethod || 'دستی')})</span></span>`
        : `<span class="text-slate-500 text-[11px] bg-slate-900 px-2 py-0.5 rounded border border-slate-800">بدون زمان تفکیکی</span>`;

      const rebText = act.rebuildable
        ? `<span class="text-cyan-300 text-[11px] font-mono font-bold bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-800/60">Rebuildable ID: ${escapeHtml(act.rebuildable)}</span>`
        : '';

      return `
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950/90 border border-slate-800 text-xs">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="w-5 h-5 rounded-md bg-amber-500/20 text-amber-400 font-mono font-bold flex items-center justify-center text-[11px] border border-amber-500/30 shrink-0">${i + 1}</span>
            <span class="font-bold text-slate-100">${escapeHtml(act.type)}</span>
            ${rebText}
            <span class="text-slate-400 text-[11px]">${escapeHtml(conds)}</span>
          </div>
          <div class="shrink-0 flex items-center gap-1.5 mr-auto sm:mr-0 pt-1 sm:pt-0">
            <span class="text-[11px] text-slate-400">مدت اختصاصی:</span>
            ${actTime}
          </div>
        </div>
      `;
    }).join('');
  } else {
    let conditionRows = '';
    if (record.conditionalFields) {
      if (record.conditionalFields.footage) conditionRows += ` (متراژ: ${record.conditionalFields.footage} متر)`;
      if (record.conditionalFields.equipmentId) conditionRows += ` (تجهیز: ${record.conditionalFields.equipmentId})`;
      if (record.conditionalFields.deviceTag) conditionRows += ` (تگ: ${record.conditionalFields.deviceTag} - مرجع: ${record.conditionalFields.referenceTool})`;
      if (record.conditionalFields.newAssetId || record.conditionalFields.newRebuildable || record.conditionalFields.warehouseAssetId) {
        if (record.conditionalFields.transferredToWarehouse) {
          const whCode = record.conditionalFields.warehouseAssetId || record.conditionalFields.newAssetId || record.conditionalFields.newRebuildable;
          conditionRows += ` (${record.conditionalFields.transferLabel || 'انتقال به انبارک بخش'}: انبارک ${whCode} - ${record.conditionalFields.warehouseDescription || 'انبارک قسمت'} | وضعیت محل: AU-0000)`;
        } else if (record.conditionalFields.newAssetId) {
          conditionRows += ` (ASSET ID جدید: ${record.conditionalFields.newAssetId})`;
        } else if (String(record.conditionalFields.newRebuildable || '').toUpperCase() === 'AU-0000') {
          conditionRows += ` (وضعیت محل: AU-0000)`;
        } else if (record.conditionalFields.newRebuildable) {
          conditionRows += ` (ASSET ID جدید: ${record.conditionalFields.newRebuildable})`;
        }
      }
    }
    activitiesHtml = `<div class="font-bold text-amber-300 text-xs">${escapeHtml(record.activityType)} ${escapeHtml(conditionRows)}</div>`;
  }

  // پردازش و نمایش تصاویر چندگانه
  const photosList = Array.isArray(record.photos) && record.photos.length > 0
    ? record.photos
    : (record.photo ? [record.photo] : []);
  window._currentDetailPhotos = photosList;

  let photosHtml = '';
  if (photosList.length > 0) {
    photosHtml = `
      <div class="bg-slate-900/60 p-3 rounded-xl border border-slate-800 space-y-2">
        <h4 class="font-bold text-amber-400 text-xs border-b border-slate-800 pb-1">تصاویر ثبت شده از تجهیز و محیط کار (${photosList.length} عکس)</h4>
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 pt-1">
          ${photosList.map((p, idx) => `
            <div class="group relative aspect-square rounded-lg overflow-hidden border border-slate-700 bg-slate-950 cursor-pointer shadow hover:border-amber-500 transition" onclick="openPhotoViewerModal('${p}', ${idx})">
              <img src="${p}" class="w-full h-full object-cover group-hover:scale-105 transition duration-200" alt="عکس شماره ${idx + 1}">
              <span class="absolute top-1 right-1 bg-slate-900/80 text-[10px] font-mono text-amber-300 px-1.5 py-0.5 rounded border border-slate-700">#${idx + 1}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  const mapLink = record.location && record.location.lat
    ? `<a href="https://www.google.com/maps?q=${record.location.lat},${record.location.lng}" target="_blank" class="text-blue-400 underline font-mono">نمایش روی نقشه (${record.location.lat}, ${record.location.lng})</a>`
    : '<span class="text-slate-500">ثبت نشده</span>';

  const detailMeta = getReportRowData(record, 0);
  const allConflictMap = detectAssemblyConflictMap(window.AppState?.allReports || [record]);
  const recordConflictMsgs = [];
  allConflictMap.forEach((val, key) => {
    if (String(key).startsWith(`${record.id}::`) && val && val.message && !recordConflictMsgs.includes(val.message)) {
      recordConflictMsgs.push(val.message);
    }
  });
  const detailConflictHtml = recordConflictMsgs.length > 0
    ? `<div class="report-conflict-badge p-3 rounded-xl bg-rose-950/85 border border-rose-500 text-rose-200 text-xs font-bold leading-relaxed space-y-1">${recordConflictMsgs.map(m => `<div>⚠️ ${escapeHtml(m)}</div>`).join('')}</div>`
    : '';

  content.innerHTML = `
    <div class="space-y-4 text-sm">
      ${detailConflictHtml}
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-900/60 p-3 rounded-xl border border-slate-800">
        <div><span class="text-slate-400 text-xs">تاریخ و ساعت ثبت:</span> <div class="font-bold text-slate-200 mt-1">${escapeHtml(record.jalaliFull || record.jalaliDate || '---')}</div></div>
        <div><span class="text-slate-400 text-xs">وضعیت همگام‌سازی:</span> <div class="mt-1">${record.syncStatus === 'synced' ? '<span class="text-emerald-400 font-bold">همگام‌شده با سرور</span>' : '<span class="text-amber-400 font-bold">در صف انتظار محلی</span>'}</div></div>
        <div><span class="text-slate-400 text-xs">زمان همگام‌سازی (کلادفلر):</span> <div class="mt-1 font-mono text-xs font-bold ${detailMeta.isPendingSync ? 'text-amber-400' : 'text-emerald-300'}">${escapeHtml(detailMeta.syncedDateTimeStr)}</div></div>
      </div>

      <div class="bg-slate-900/60 p-3 rounded-xl border border-slate-800 space-y-2">
        <h4 class="font-bold text-amber-400 text-xs border-b border-slate-800 pb-1">اطلاعات مجری و سرپرستی</h4>
        <div class="grid grid-cols-2 gap-2 text-xs">
          <div>نام و پرسنلی: <strong class="text-slate-200">${op.firstName || ''} ${op.lastName || ''} (${op.personnelId || '-'})</strong></div>
          <div>نام پدر: <strong class="text-slate-200">${op.fatherName || '---'}</strong></div>
          <div>واحد خدمتی: <strong class="text-slate-200">${op.unit || '-'}</strong></div>
          <div>سرپرستی: <strong class="text-slate-200">${op.supervision || '-'}</strong></div>
          <div>سمت: <strong class="text-slate-200">${op.role || '-'}</strong></div>
        </div>
      </div>

      <div class="bg-slate-900/60 p-3 rounded-xl border border-slate-800 space-y-2">
        <h4 class="font-bold text-amber-400 text-xs border-b border-slate-800 pb-1">فعالیت‌های انجام‌شده</h4>
        <div class="space-y-1.5 pt-1">
          ${activitiesHtml}
        </div>
        <div class="pt-2 border-t border-slate-800 space-y-1 text-xs">
          ${(() => {
            const detailRow = getReportRowData(record, 0);
            const extraRows = [];
            if (detailRow.newAssetIdDisplay && detailRow.newAssetIdDisplay !== '---') {
              extraRows.push(`<div class="flex justify-between py-1 border-b border-slate-800/60"><span class="text-slate-400">ASSET ID جدید:</span><span class="font-mono text-emerald-300 font-bold">${escapeHtml(detailRow.newAssetIdDisplay)}</span></div>`);
            }
            if (detailRow.transferInfo !== '---') {
              extraRows.push(`<div class="flex justify-between py-1 border-b border-slate-800/60"><span class="text-slate-400">مقصد / توضیحات انتقال:</span><span class="text-amber-300 font-bold">${escapeHtml(detailRow.transferInfo)}</span></div>`);
            }
            if (detailRow.referenceTool !== '---') {
              extraRows.push(`<div class="flex justify-between py-1 border-b border-slate-800/60"><span class="text-slate-400">شماره مرجع (Config/Calib):</span><span class="font-mono text-blue-300 font-bold">${escapeHtml(detailRow.referenceTool)}</span></div>`);
            }
            if (detailRow.footage !== '---') {
              extraRows.push(`<div class="flex justify-between py-1 border-b border-slate-800/60"><span class="text-slate-400">متراژ (متر):</span><span class="text-emerald-300 font-bold">${escapeHtml(detailRow.footage)}</span></div>`);
            }
            if (detailRow.equipmentId !== '---') {
              extraRows.push(`<div class="flex justify-between py-1 border-b border-slate-800/60"><span class="text-slate-400">شناسه تجهیز:</span><span class="font-mono text-amber-300 font-bold">${escapeHtml(detailRow.equipmentId)}</span></div>`);
            }
            if (detailRow.deviceTag !== '---') {
              extraRows.push(`<div class="flex justify-between py-1 border-b border-slate-800/60"><span class="text-slate-400">تگ تجهیز:</span><span class="font-mono text-blue-300 font-bold">${escapeHtml(detailRow.deviceTag)}</span></div>`);
            }
            const asettDetailHtml = `
              <div>
                <div class="font-mono font-bold">${renderAsettEntriesHtml(detailRow.asettEntries, detailRow.asett, 'text-amber-300')}</div>
                ${detailRow.asettDescList.length > 0 ? `<div class="text-[11px] text-slate-300 mt-0.5 leading-relaxed">${detailRow.asettDescList.map((desc) => escapeHtml(desc)).join('<br>')}</div>` : ''}
              </div>
            `;
            return `
              <div class="flex justify-between items-start gap-3 py-1.5 border-b border-slate-800/60"><span class="text-slate-400 shrink-0">کد تجهیز (ASETT ID):</span><div class="text-left">${asettDetailHtml}</div></div>
              <div class="flex justify-between py-1 border-b border-slate-800/60"><span class="text-slate-400">Rebuildable ID:</span><span class="font-mono text-cyan-300 font-bold">${escapeHtml(detailRow.rebuildable)}</span></div>
              ${extraRows.join('')}
            `;
          })()}
          <div class="flex justify-between py-1 border-b border-slate-800/60"><span class="text-slate-400">مدت زمان فعالیت:</span><span class="font-mono text-cyan-300 font-bold">${record.durationFormatted ? `${record.durationFormatted} (${record.durationDigital || ''})` : 'ثبت نشده'}</span></div>
          <div class="flex justify-between py-1 border-b border-slate-800/60"><span class="text-slate-400">موقعیت مکانی (GPS):</span>${mapLink}</div>
          <div class="flex justify-between py-1"><span class="text-slate-400">همکاران همراه:</span><span class="font-mono text-slate-200">${(record.colleagues || []).map(c => typeof c === 'object' && c !== null ? `${c.name} (${c.code})` : c).join('، ') || 'ندارد'}</span></div>
        </div>
      </div>

      <div class="bg-slate-900/60 p-3 rounded-xl border border-slate-800">
        <h4 class="font-bold text-amber-400 text-xs mb-2">توضیحات تکمیلی:</h4>
        <p class="text-slate-200 whitespace-pre-wrap leading-relaxed bg-slate-950/60 p-3 rounded-lg border border-slate-800/80">${record.reportNotes || '<span class="text-slate-500 italic">توضیحی ثبت نشده است.</span>'}</p>
      </div>

      ${photosHtml}
    </div>
  `;

  openModal('reportDetailModal');
}

async function confirmDeleteReport(id) {
  if (confirm(`آیا از حذف دائمی گراف شماره #${id} اطمینان دارید؟`)) {
    try {
      await deleteGraphRecord(id);
      showToast('گراف با موفقیت حذف گردید.', 'success');
      loadAdminReports();
    } catch (e) {
      showToast('خطا در حذف رکورد', 'error');
    }
  }
}

// ==========================================
// ۱۵. خروجی اکسل (Excel / CSV با ساختار جامع ۱۴ فیلد اطلاعاتی)
// ==========================================
function exportToExcel() {
  const list = window.AppState.filteredReports || window.AppState.allReports || [];
  if (list.length === 0) {
    showToast('رکوردی جهت خروجی اکسل وجود ندارد', 'warning');
    return;
  }

  const headers = [
    'ردیف',
    'شماره پرسنلی مجری',
    'نام و نام خانوادگی',
    'سرپرستی',
    'واحد',
    'سمت سازمانی',
    'ASETT ID',
    'Rebuildable ID',
    'مقصد / توضیحات انتقال',
    'نوع اقدام / فعالیت و زمان',
    'شماره مرجع (Config/Calib)',
    'متراژ (متر)',
    'شناسه تجهیز',
    'تگ تجهیز',
    'مدت زمان فعالیت با ذکر دستی یا اتوماتیک',
    'توضیحات تکمیلی',
    'همکاران همراه',
    'تصویر تجهیز و محیط کار',
    'زمان و تاریخ ثبت',
    'زمان و تاریخ همگام‌سازی (کلادفلر)',
    'موقعیت مکانی خودکار'
  ];

  const expandedRows = getExpandedReportRows(list);
  const dataRows = expandedRows.map((d) => {
    const photoStatus = d.photosList.length > 0 ? `${d.photosList.length} تصویر ثبت شده` : 'بدون تصویر';
    return [
      d.index,
      d.personnelId,
      d.fullName,
      d.supervision,
      d.unit,
      d.role,
      d.asettWithDesc,
      d.rebuildable,
      d.transferInfo,
      d.activityFull,
      d.referenceTool,
      d.footage,
      d.equipmentId,
      d.deviceTag,
      d.durationWithMethod,
      d.notes,
      d.colleaguesStr,
      photoStatus,
      d.dateTimeStr,
      d.syncedDateTimeStr,
      d.locationStr
    ];
  });

  const filename = `گزارش_فعالیت_ها_${getFormattedJalali().dateNumStr.replace(/\//g, '-')}.xlsx`;

  if (typeof XLSX !== 'undefined') {
    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    if (!ws['!views']) ws['!views'] = [];
    ws['!views'].push({ rightToLeft: true });
    ws['!cols'] = [
      { wch: 6 },
      { wch: 16 },
      { wch: 22 },
      { wch: 20 },
      { wch: 18 },
      { wch: 16 },
      { wch: 30 },
      { wch: 18 },
      { wch: 24 },
      { wch: 35 },
      { wch: 20 },
      { wch: 12 },
      { wch: 16 },
      { wch: 16 },
      { wch: 24 },
      { wch: 30 },
      { wch: 24 },
      { wch: 18 },
      { wch: 22 },
      { wch: 24 },
      { wch: 24 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'گزارش فعالیت‌ها');
    XLSX.writeFile(wb, filename);
    showToast('فایل اکسل با موفقیت ایجاد و دانلود شد', 'success');
  } else {
    const csvContent = '\uFEFF' + [headers, ...dataRows].map(row => row.map(c => `"${String(c || '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename.replace('.xlsx', '.csv'));
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('فایل اکسل با موفقیت ایجاد و دانلود شد', 'success');
  }
}

// ==========================================
// ۱۶. خروجی PDF و چاپ رسمی فرم صنعتی با تمام فیلدهای درخواستی
// ==========================================
function printReportsAsPDF() {
  const list = window.AppState.filteredReports || window.AppState.allReports || [];
  if (list.length === 0) {
    showToast('رکوردی جهت چاپ وجود ندارد', 'warning');
    return;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    window.print();
    return;
  }

  const jalaliNow = getFormattedJalali().fullPersian;
  const conflictSource = (Array.isArray(window.AppState?.allReports) && window.AppState.allReports.length > 0)
    ? window.AppState.allReports
    : list;
  const pdfConflictMap = detectAssemblyConflictMap(conflictSource);
  const expandedRows = getExpandedReportRows(list);
  let tableRows = '';
  expandedRows.forEach((d) => {
    const isWhRow = d.rowRole === 'assembly_warehouse' || d.rowRole === 'disassembly_warehouse';
    const pdfConflict = !isWhRow ? (pdfConflictMap.get(d.rowUid) || null) : null;
    const rowStyle = pdfConflict ? ' style="background:#fee2e2; color:#7f1d1d;"' : '';
    const conflictNote = pdfConflict ? `<div style="margin-top:3px; color:#b91c1c; font-weight:bold;">⚠️ ${escapeHtml(pdfConflict.message)}</div>` : '';
    const photoText = d.photosList.length > 0 ? `${d.photosList.length} عکس` : '-';
    const printAsettHtml = `
      <div style="font-family:monospace; font-weight:bold;">${escapeHtml(d.asett)}</div>
      ${d.asettDescList.length > 0 ? `<div style="font-size:7.5px; color:#475569; margin-top:1px; line-height:1.35;">${d.asettDescList.map((desc) => escapeHtml(desc)).join('<br>')}</div>` : ''}
    `;
    tableRows += `
      <tr${rowStyle}>
        <td style="text-align:center;">${d.index}</td>
        <td style="text-align:center; font-family:monospace; font-weight:bold;">${escapeHtml(d.personnelId)}</td>
        <td>${escapeHtml(d.fullName)}</td>
        <td>${escapeHtml(d.supervision)}</td>
        <td>${escapeHtml(d.unit)}</td>
        <td>${escapeHtml(d.role)}</td>
        <td>${printAsettHtml}</td>
        <td style="font-family:monospace;">${escapeHtml(d.rebuildable)}</td>
        <td>${escapeHtml(d.transferInfo)}</td>
        <td>${escapeHtml(d.activityFull)}${conflictNote}</td>
        <td style="font-family:monospace;">${escapeHtml(d.referenceTool)}</td>
        <td style="text-align:center;">${escapeHtml(d.footage)}</td>
        <td style="font-family:monospace;">${escapeHtml(d.equipmentId)}</td>
        <td style="font-family:monospace;">${escapeHtml(d.deviceTag)}</td>
        <td>${escapeHtml(d.durationWithMethod)}</td>
        <td style="font-size:9px; white-space:pre-wrap; word-break:break-word; max-width:200px;">${escapeHtml(d.notes)}</td>
        <td style="font-size:9px;">${escapeHtml(d.colleaguesStr)}</td>
        <td style="text-align:center;">${photoText}</td>
        <td style="font-size:9px;">${escapeHtml(d.dateTimeStr)}</td>
        <td style="font-size:9px;">${escapeHtml(d.syncedDateTimeStr)}</td>
        <td style="font-size:9px; font-family:monospace;" dir="ltr">${escapeHtml(d.locationStr)}</td>
      </tr>
    `;
  });

  printWindow.document.write(`
    <!DOCTYPE html>
    <html dir="rtl" lang="fa">
    <head>
      <meta charset="utf-8">
      <title>گزارش رسمی فعالیت‌های اتوماسیون و ارتباطات</title>
      <style>
        body { font-family: Tahoma, 'Segoe UI', sans-serif; direction: rtl; padding: 12px; color: #111; font-size: 10px; }
        .header { border-bottom: 2px solid #333; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; }
        .header h2 { margin: 0; font-size: 15px; color: #0f172a; }
        .header p { margin: 4px 0 0 0; font-size: 10px; color: #475569; }
        table { width: 100%; border-collapse: collapse; font-size: 8.5px; margin-top: 8px; }
        th, td { border: 1px solid #64748b; padding: 3.5px 4px; text-align: right; vertical-align: top; }
        th { background: #f1f5f9; color: #0f172a; font-weight: bold; }
        tr:nth-child(even) { background: #f8fafc; }
        .signatures { margin-top: 32px; display: flex; justify-content: space-between; font-size: 10px; padding: 0 30px; page-break-inside: avoid; }
        @media print {
          @page { size: landscape; margin: 7mm; }
          button { display: none; }
        }
      </style>
    </head>
    <body>
      <div class="header">
        <div>
          <h2>مدیریت اتوماسیون و ارتباطات</h2>
          <p>صورت‌جلسه و گزارش رسمی فعالیت‌های ثبت‌شده، نگهداری و تعمیرات میدانی</p>
        </div>
        <div style="text-align:left; font-size:10px;">
          <div><strong>تاریخ تهیه گزارش:</strong> ${jalaliNow}</div>
          <div><strong>تعداد ردیف‌های گزارش:</strong> ${expandedRows.length}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="text-align:center;">#</th>
            <th style="text-align:center;">شماره پرسنلی مجری</th>
            <th>نام و نام خانوادگی</th>
            <th>سرپرستی</th>
            <th>واحد</th>
            <th>سمت</th>
            <th>ASETT ID</th>
            <th>Rebuildable ID</th>
            <th>مقصد انتقال</th>
            <th>نوع اقدام و زمان</th>
            <th>شماره مرجع</th>
            <th>متراژ</th>
            <th>شناسه تجهیز</th>
            <th>تگ تجهیز</th>
            <th>مدت زمان کل</th>
            <th>توضیحات تکمیلی</th>
            <th>همکاران همراه</th>
            <th style="text-align:center;">تصویر</th>
            <th>زمان و تاریخ ثبت</th>
            <th>زمان همگام‌سازی (کلادفلر)</th>
            <th>موقعیت مکانی</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows}
        </tbody>
      </table>

      <div class="signatures">
        <div><strong>امضاء تکنسین / مجری عملیات</strong><br><br>.....................................</div>
        <div><strong>امضاء سرپرست مربوطه</strong><br><br>.....................................</div>
        <div><strong>تایید مدیریت اتوماسیون و ارتباطات</strong><br><br>.....................................</div>
      </div>
      <script>
        window.onload = function() { window.print(); };
      </script>
    </body>
    </html>
  `);
  printWindow.document.close();
}

// ==========================================
// ۱۷. پشتیبان‌گیری (Backup) و بازنشانی (Restore)
// ==========================================
async function exportFullBackup() {
  if (!canAccessBackup()) {
    showToast('دسترسی غیرمجاز: شما مجوز دسترسی به ماژول پشتیبان‌گیری را ندارید', 'error');
    return;
  }
  try {
    const c = getCloudDB();
    let backupData = null;
    if (c && typeof c.exportFullBackup === 'function') {
      const serverBackup = await c.exportFullBackup();
      if (serverBackup && serverBackup.data) {
        const org = serverBackup.data.orgStructure || {};
        backupData = {
          version: serverBackup.version || APP_VERSION,
          exportedAt: serverBackup.exportedAt || new Date().toISOString(),
          jalaliExportedAt: getFormattedJalali().fullPersian,
          data: {
            ...serverBackup.data,
            supervisions: Array.isArray(org.supervisions) ? org.supervisions : getStoredSupervisions(),
            units: Array.isArray(org.units) ? org.units : getStoredUnits(),
            operator: window.AppState.operator || null,
          }
        };
      }
    }

    if (!backupData) {
      const graphs = await getAllGraphRecords();
      const admins = await getAdminsList();
      const operator = window.AppState.operator;
      const supervisions = getStoredSupervisions();
      const units = getStoredUnits();
      const assetRebuildables = await getAllAssetRebuildableRecordsFromDB();

      backupData = {
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
        jalaliExportedAt: getFormattedJalali().fullPersian,
        data: { graphs, admins, operator, supervisions, units, assetRebuildables }
      };
    }

    const str = JSON.stringify(backupData, null, 2);
    const blob = new Blob([str], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Automation_Backup_${getFormattedJalali().dateNumStr.replace(/\//g, '-')}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('فایل پشتیبان JSON (شامل داده‌ها و عکس‌ها) با موفقیت دریافت گردید', 'success');
  } catch (err) {
    console.error('Backup error', err);
    showToast('خطا در تهیه فایل پشتیبان', 'error');
  }
}

async function handleRestoreFile(e) {
  if (!canAccessBackup()) {
    showToast('دسترسی غیرمجاز: شما مجوز دسترسی به ماژول بازنشانی اطلاعات را ندارید', 'error');
    if (e && e.target) e.target.value = '';
    return;
  }
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  if (!confirm('آیا مطمئن هستید؟ بازنشانی پشتیبان رکوردهای فایل را در پایگاه داده کلادفلر بازیابی می‌کند.')) {
    e.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = async (ev) => {
    try {
      const parsed = JSON.parse(ev.target.result);
      if (!parsed || !parsed.data || !Array.isArray(parsed.data.graphs)) {
        showToast('فرمت فایل پشتیبان نامعتبر است', 'error');
        return;
      }

      for (const item of parsed.data.graphs) {
        await saveGraphRecord(item);
      }

      if (Array.isArray(parsed.data.admins)) {
        for (const admin of parsed.data.admins) {
          if (admin && admin.username && admin.username !== 'admin' && admin.username !== '417734' && admin.username !== '417737') {
            await saveAdminUser(admin);
          }
        }
      }

      if (parsed.data.operator) {
        const c = getCloudDB();
        if (c && typeof c.saveUserOperatorProfile === 'function') {
          await c.saveUserOperatorProfile(parsed.data.operator);
        }
        window.AppState.operator = parsed.data.operator;
        loadOperatorProfile();
      }

      const orgSups = parsed.data.orgStructure?.supervisions || parsed.data.supervisions;
      const orgUnits = parsed.data.orgStructure?.units || parsed.data.units;
      if (Array.isArray(orgSups) || Array.isArray(orgUnits)) {
        const c = getCloudDB();
        if (c && typeof c.saveOrgStructure === 'function') {
          await c.saveOrgStructure({
            version: ORG_STRUCTURE_VERSION,
            supervisions: Array.isArray(orgSups) ? orgSups : getStoredSupervisions(),
            units: Array.isArray(orgUnits) ? orgUnits : getStoredUnits()
          });
        }
      }

      if (Array.isArray(parsed.data.assetRebuildables) && parsed.data.assetRebuildables.length > 0) {
        await saveMultipleAssetRebuildablesToDB(parsed.data.assetRebuildables);
        window.AppState.assetRecords = parsed.data.assetRebuildables;
      }

      if (Array.isArray(parsed.data.personnelOverrides)) {
        const c = getCloudDB();
        if (c && typeof c.savePersonnelOverride === 'function') {
          for (const ov of parsed.data.personnelOverrides) {
            if (ov && ov.code) {
              await c.savePersonnelOverride(ov, ov.action === 'delete' ? 'delete' : 'upsert');
            }
          }
        }
      }

      showToast(`بازنشانی با موفقیت روی پایگاه داده کلادفلر انجام شد: ${parsed.data.graphs.length} رکورد بازیابی گردید.`, 'success');
      loadAdminReports();
      loadAdminUsersList();
      renderOrgManagementUI();
      populateOrgDropdowns();
      updatePendingQueueCount();
      if (typeof renderAssetRebuildableUI === 'function') {
        renderAssetRebuildableUI();
      }
    } catch (err) {
      console.error('Restore error', err);
      showToast('خطا در پردازش فایل پشتیبان', 'error');
    }
    e.target.value = '';
  };
  reader.readAsText(file);
}

// ==========================================
// ۱۸. مدیریت مدیران توسط Super Admin با تفکیک دقیق حوزه دسترسی (RBAC)
// ==========================================
async function loadAdminUsersList() {
  const container = document.getElementById('adminUsersListContainer');
  if (!container) return;

  try {
    const list = await getAdminsList();
    container.innerHTML = '';

    // ۱. ردیف مدیر ارشد سیستم (admin)
    const superRow = document.createElement('div');
    superRow.className = 'p-3.5 rounded-xl bg-slate-900/80 border border-amber-500/30 shadow-sm space-y-2';
    superRow.innerHTML = `
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="font-extrabold text-amber-300 text-sm">احسان ابوالقاسمی (مدیر نرم افزار )</span>
          <span class="text-[11px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-md font-bold">مدیر ارشد (admin)</span>
        </div>
        <span class="text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded font-bold">دسترسی جامع و نامحدود</span>
      </div>
      <div class="text-xs text-slate-400 font-mono">نام کاربری: admin</div>
      <div class="text-[11px] text-emerald-400 font-sans font-medium flex items-center gap-1.5">
        <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block"></span>
        <span>حوزه دسترسی سازمانی: تمام سرپرستی‌ها و تمام واحدهای سازمان</span>
      </div>
      <div class="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800/80">
        <span class="text-[10px] bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded font-bold">✓ تعریف سرپرستی‌ها و واحدها</span>
        <span class="text-[10px] bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded font-bold">✓ تعریف و سطوح مدیران</span>
        <span class="text-[10px] bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded font-bold">✓ پشتیبان‌گیری و بازنشانی</span>
        <span class="text-[10px] bg-teal-500/10 text-teal-300 border border-teal-500/30 px-2 py-0.5 rounded font-bold">✓ ماژول پرسنل (کامل)</span>
        <span class="text-[10px] bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded font-bold">✓ ماژول asset &Rebuildable (کامل)</span>
      </div>
    `;
    container.appendChild(superRow);

    // ۲. ردیف مدیر اتوماسیون و ارتباطات (مهندس محسن جعفری - نام کاربری 417734)
    const managerRow = document.createElement('div');
    managerRow.className = 'p-3.5 rounded-xl bg-slate-900/80 border border-cyan-500/30 shadow-sm space-y-2';
    managerRow.innerHTML = `
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="font-extrabold text-cyan-300 text-sm">مهندس محسن جعفری (مدیراتوماسیون و ارتباطات )</span>
          <span class="text-[11px] bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 px-2 py-0.5 rounded-md font-bold">مدیر ارشد (417734)</span>
        </div>
        <span class="text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded font-bold">دسترسی جامع و نامحدود</span>
      </div>
      <div class="text-xs text-slate-400 font-mono">نام کاربری: 417734</div>
      <div class="text-[11px] text-emerald-400 font-sans font-medium flex items-center gap-1.5">
        <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block"></span>
        <span>حوزه دسترسی سازمانی: تمام سرپرستی‌ها و تمام واحدهای سازمان</span>
      </div>
      <div class="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800/80">
        <span class="text-[10px] bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded font-bold">✓ دسترسی کامل به همه ماژول‌ها</span>
        <span class="text-[10px] bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded font-bold">✓ تعریف سرپرستی‌ها و واحدها</span>
        <span class="text-[10px] bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded font-bold">✓ تعریف و سطوح مدیران</span>
        <span class="text-[10px] bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded font-bold">✓ پشتیبان‌گیری و بازنشانی</span>
        <span class="text-[10px] bg-teal-500/10 text-teal-300 border border-teal-500/30 px-2 py-0.5 rounded font-bold">✓ ماژول پرسنل (کامل)</span>
        <span class="text-[10px] bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded font-bold">✓ ماژول asset &Rebuildable (کامل)</span>
      </div>
    `;
    container.appendChild(managerRow);

    const subAdmins = list.filter((a) => a.username !== 'admin' && a.username !== '417734' && a.username !== '417737');

    if (subAdmins.length === 0) {
      const p = document.createElement('div');
      p.className = 'text-xs text-slate-400 p-3.5 text-center bg-slate-900/30 rounded-xl border border-dashed border-slate-800';
      p.textContent = 'مدیر فرعی دیگری هنوز تعریف نشده است. از فرم بالا برای تعریف مدیر با حوزه و دسترسی‌های مشخص استفاده نمایید.';
      container.appendChild(p);
      return;
    }

    subAdmins.forEach((admin) => {
      const isGlobalSup = !admin.supervision || admin.supervision === 'همه سرپرستی‌ها' || admin.supervision === 'کل سرپرستی‌ها';
      const isGlobalUnit = !admin.unit || admin.unit === 'همه واحدها' || admin.unit === 'کل واحدها' || admin.unit === 'همه واحدهای سرپرستی';

      let scopeBadgeHtml = '';
      let scopeDescHtml = '';

      if (isGlobalSup && isGlobalUnit) {
        scopeBadgeHtml = '<span class="text-[11px] bg-purple-950/80 text-purple-300 border border-purple-800 px-2 py-0.5 rounded font-bold">کل سازمان</span>';
        scopeDescHtml = 'دسترسی نامحدود به تمامی سرپرستی‌ها و واحدها';
      } else if (!isGlobalSup && isGlobalUnit) {
        scopeBadgeHtml = '<span class="text-[11px] bg-blue-950/80 text-blue-300 border border-blue-800 px-2 py-0.5 rounded font-bold">سرپرستی (همه واحدها)</span>';
        scopeDescHtml = `سرپرستی: <strong class="text-slate-100">${admin.supervision}</strong> (تمام واحدهای زیرمجموعه)`;
      } else if (!isGlobalSup && !isGlobalUnit) {
        scopeBadgeHtml = '<span class="text-[11px] bg-amber-950/80 text-amber-300 border border-amber-800 px-2 py-0.5 rounded font-bold">تک‌واحدی</span>';
        scopeDescHtml = `سرپرستی: <strong class="text-slate-100">${admin.supervision}</strong> ➔ واحد: <strong class="text-amber-300">${admin.unit}</strong>`;
      } else {
        scopeBadgeHtml = `<span class="text-[11px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded font-bold">واحد: ${admin.unit}</span>`;
        scopeDescHtml = `محدود به واحد ${admin.unit}`;
      }

      const hasOrgPerm = !!(admin.permissions && admin.permissions.orgManage);
      const hasAdminPerm = !!(admin.permissions && admin.permissions.adminManage);
      const hasBackupPerm = !!(admin.permissions && admin.permissions.backup);
      const hasPersonnelPerm = !!(admin.permissions && admin.permissions.personnelManage);
      const hasAssetPerm = !(admin.permissions && admin.permissions.assetRebuildable === false);

      const row = document.createElement('div');
      row.className = 'p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition space-y-2.5';
      row.innerHTML = `
        <div class="flex items-start justify-between gap-3">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <span class="font-bold text-slate-200 text-sm">${escapeHtml(admin.fullName || admin.username)}</span>
              ${scopeBadgeHtml}
            </div>
            <div class="text-xs text-slate-400 font-mono">نام کاربری: ${escapeHtml(admin.username)}</div>
            <div class="text-[11px] text-slate-300 font-sans mt-0.5">${scopeDescHtml}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" onclick="openEditAdminModal('${escapeHtml(admin.username)}')" class="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition flex items-center gap-1 text-xs font-bold shadow-sm" title="ویرایش مشخصات، کلمه عبور، واحد و دسترسی‌های مدیر با حفظ تنظیمات قبلی">
              <svg class="w-3.5 h-3.5 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/></svg>
              <span>ویرایش</span>
            </button>
            <button type="button" onclick="confirmDeleteAdmin('${escapeHtml(admin.username)}')" class="p-1.5 rounded-lg bg-red-950/60 hover:bg-red-900 text-red-400 hover:text-red-200 transition" title="حذف مدیر">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </div>
        </div>

        <!-- نوار وضعیت و کلیدهای اعطا / سلب دسترسی ماژول‌ها توسط admin -->
        <div class="flex flex-col gap-1.5 pt-2 border-t border-slate-800/80">
          <div class="flex items-center justify-between text-[11px] text-slate-400">
            <span class="font-bold text-slate-300">سطوح دسترسی به ماژول‌ها (کلیک جهت اعطا یا سلب):</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <!-- ۱. دسترسی به تب پرسنل (درخواستی کاربر) -->
            <button type="button" onclick="toggleAdminModulePermission('${escapeHtml(admin.username)}', 'personnelManage')" class="px-2.5 py-1 text-[11px] rounded-lg border font-medium transition inline-flex items-center gap-1.5 ${hasPersonnelPerm ? 'bg-teal-950/80 hover:bg-teal-900 border-teal-600/80 text-teal-300 shadow-sm' : 'bg-slate-950/60 hover:bg-slate-800 border-slate-800 text-slate-500 hover:text-slate-300'}" title="کلیک جهت ${hasPersonnelPerm ? 'سلب' : 'اعطای'} دسترسی به ماژول پرسنل">
              <span class="w-2 h-2 rounded-full ${hasPersonnelPerm ? 'bg-teal-400 shadow-[0_0_6px_#2dd4bf]' : 'bg-slate-600'}"></span>
              <span>تب پرسنل: <strong class="${hasPersonnelPerm ? 'text-teal-200 font-bold' : 'text-slate-400'}">${hasPersonnelPerm ? 'مجاز ✓' : 'مسدود ✕'}</strong></span>
            </button>

            <!-- ۲. دسترسی به ماژول ساختار سازمانی (سرپرستی و واحدها) -->
            <button type="button" onclick="toggleAdminModulePermission('${escapeHtml(admin.username)}', 'orgManage')" class="px-2.5 py-1 text-[11px] rounded-lg border font-medium transition inline-flex items-center gap-1.5 ${hasOrgPerm ? 'bg-emerald-950/80 hover:bg-emerald-900 border-emerald-600/80 text-emerald-300 shadow-sm' : 'bg-slate-950/60 hover:bg-slate-800 border-slate-800 text-slate-500 hover:text-slate-300'}" title="کلیک جهت ${hasOrgPerm ? 'سلب' : 'اعطای'} دسترسی به ماژول سرپرستی و واحدها">
              <span class="w-2 h-2 rounded-full ${hasOrgPerm ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-slate-600'}"></span>
              <span>سرپرستی و واحدها: <strong class="${hasOrgPerm ? 'text-emerald-200 font-bold' : 'text-slate-400'}">${hasOrgPerm ? 'مجاز ✓' : 'مسدود ✕'}</strong></span>
            </button>

            <!-- ۳. دسترسی به ماژول تعریف مدیران -->
            <button type="button" onclick="toggleAdminModulePermission('${escapeHtml(admin.username)}', 'adminManage')" class="px-2.5 py-1 text-[11px] rounded-lg border font-medium transition inline-flex items-center gap-1.5 ${hasAdminPerm ? 'bg-blue-950/80 hover:bg-blue-900 border-blue-600/80 text-blue-300 shadow-sm' : 'bg-slate-950/60 hover:bg-slate-800 border-slate-800 text-slate-500 hover:text-slate-300'}" title="کلیک جهت ${hasAdminPerm ? 'سلب' : 'اعطای'} دسترسی به ماژول تعریف مدیران">
              <span class="w-2 h-2 rounded-full ${hasAdminPerm ? 'bg-blue-400 shadow-[0_0_6px_#60a5fa]' : 'bg-slate-600'}"></span>
              <span>تعریف مدیران: <strong class="${hasAdminPerm ? 'text-blue-200 font-bold' : 'text-slate-400'}">${hasAdminPerm ? 'مجاز ✓' : 'مسدود ✕'}</strong></span>
            </button>

            <!-- ۴. دسترسی به ماژول پشتیبان‌گیری -->
            <button type="button" onclick="toggleAdminModulePermission('${escapeHtml(admin.username)}', 'backup')" class="px-2.5 py-1 text-[11px] rounded-lg border font-medium transition inline-flex items-center gap-1.5 ${hasBackupPerm ? 'bg-amber-950/80 hover:bg-amber-900 border-amber-600/80 text-amber-300 shadow-sm' : 'bg-slate-950/60 hover:bg-slate-800 border-slate-800 text-slate-500 hover:text-slate-300'}" title="کلیک جهت ${hasBackupPerm ? 'سلب' : 'اعطای'} دسترسی به ماژول پشتیبان‌گیری">
              <span class="w-2 h-2 rounded-full ${hasBackupPerm ? 'bg-amber-400 shadow-[0_0_6px_#fbbf24]' : 'bg-slate-600'}"></span>
              <span>پشتیبان‌گیری: <strong class="${hasBackupPerm ? 'text-amber-200 font-bold' : 'text-slate-400'}">${hasBackupPerm ? 'مجاز ✓' : 'مسدود ✕'}</strong></span>
            </button>

            <!-- ۵. دسترسی به ماژول asset &Rebuildable -->
            <button type="button" onclick="toggleAdminModulePermission('${escapeHtml(admin.username)}', 'assetRebuildable')" class="px-2.5 py-1 text-[11px] rounded-lg border font-medium transition inline-flex items-center gap-1.5 ${hasAssetPerm ? 'bg-cyan-950/80 hover:bg-cyan-900 border-cyan-600/80 text-cyan-300 shadow-sm' : 'bg-slate-950/60 hover:bg-slate-800 border-slate-800 text-slate-500 hover:text-slate-300'}" title="کلیک جهت ${hasAssetPerm ? 'سلب' : 'اعطای'} دسترسی به ماژول asset &Rebuildable">
              <span class="w-2 h-2 rounded-full ${hasAssetPerm ? 'bg-cyan-400 shadow-[0_0_6px_#22d3ee]' : 'bg-slate-600'}"></span>
              <span>asset &Rebuildable: <strong class="${hasAssetPerm ? 'text-cyan-200 font-bold' : 'text-slate-400'}">${hasAssetPerm ? 'مجاز ✓' : 'مسدود ✕'}</strong></span>
            </button>
          </div>
        </div>
      `;
      container.appendChild(row);
    });
  } catch (err) {
    console.error('Error loading admins', err);
  }
}

function onNewAdminSupervisionChange() {
  const supSelect = document.getElementById('newAdminSupervision');
  const unitSelect = document.getElementById('newAdminUnit');
  if (!supSelect || !unitSelect) return;

  const selectedSup = supSelect.value.trim();
  const allUnits = getStoredUnits();

  unitSelect.innerHTML = '';

  if (!selectedSup || selectedSup === 'همه سرپرستی‌ها' || selectedSup === 'کل سرپرستی‌ها') {
    const opt = document.createElement('option');
    opt.value = 'همه واحدها';
    opt.textContent = 'همه واحدها (دسترسی نامحدود به کل سازمان)';
    unitSelect.appendChild(opt);
  } else {
    // سرپرستی خاص انتخاب شده است
    const allInSupOpt = document.createElement('option');
    allInSupOpt.value = 'همه واحدها';
    allInSupOpt.textContent = `همه واحدهای این سرپرستی (دسترسی به کل زیرمجموعه)`;
    unitSelect.appendChild(allInSupOpt);

    const filteredUnits = allUnits.filter((u) => !u.supervision || u.supervision === selectedSup);
    filteredUnits.forEach((u) => {
      const opt = document.createElement('option');
      opt.value = u.name;
      opt.textContent = `فقط واحد اختصاصی: ${u.name}`;
      unitSelect.appendChild(opt);
    });

    if (filteredUnits.length === 0) {
      allUnits.forEach((u) => {
        const opt = document.createElement('option');
        opt.value = u.name;
        opt.textContent = `واحد: ${u.name}`;
        unitSelect.appendChild(opt);
      });
    }
  }

  updateNewAdminScopeHint();
}

function updateNewAdminScopeHint() {
  const supSelect = document.getElementById('newAdminSupervision');
  const unitSelect = document.getElementById('newAdminUnit');
  const hintText = document.getElementById('newAdminScopePreviewText');
  if (!supSelect || !unitSelect || !hintText) return;

  const sup = supSelect.value.trim();
  const unit = unitSelect.value.trim();

  const isGlobalSup = !sup || sup === 'همه سرپرستی‌ها' || sup === 'کل سرپرستی‌ها';
  const isGlobalUnit = !unit || unit === 'همه واحدها' || unit === 'کل واحدها' || unit === 'همه واحدهای سرپرستی';

  let scopePart = '';
  if (isGlobalSup && isGlobalUnit) {
    scopePart = '<span class="text-emerald-400 font-bold">✓ دسترسی سازمانی:</span> دسترسی کامل به اطلاعات و گراف‌های ثبت‌شده در <strong class="text-slate-100">تمامی سرپرستی‌ها و تمامی واحدهای سازمان</strong>.';
  } else if (!isGlobalSup && isGlobalUnit) {
    scopePart = `<span class="text-blue-400 font-bold">✓ دسترسی سرپرستی:</span> دسترسی به تمامی اطلاعات و گراف‌های ثبت‌شده برای <strong class="text-slate-100">کل واحدهای زیرمجموعه «${sup}»</strong>.`;
  } else if (!isGlobalSup && !isGlobalUnit) {
    scopePart = `<span class="text-amber-400 font-bold">✓ دسترسی تک‌واحدی:</span> منحصراً به اطلاعات ثبت‌شده برای واحد <strong class="text-amber-300 font-extrabold">«${unit}»</strong> در سرپرستی «${sup}».`;
  } else {
    scopePart = `<span class="text-amber-400 font-bold">✓ دسترسی واحد:</span> محدود به واحد «${unit}».`;
  }

  // ماژول‌های انتخابی
  const permOrg = document.getElementById('permOrgManage')?.checked;
  const permAdmin = document.getElementById('permAdminManage')?.checked;
  const permBackup = document.getElementById('permBackup')?.checked;
  const permPersonnel = document.getElementById('permPersonnelManage')?.checked;
  const permAsset = document.getElementById('permAssetRebuildable')?.checked;

  const selectedModules = [];
  if (permPersonnel) selectedModules.push('بانک اطلاعات پرسنل (تب پرسنل)');
  if (permOrg) selectedModules.push('تعریف سرپرستی‌ها و واحدها');
  if (permAdmin) selectedModules.push('تعریف و سطوح مدیران');
  if (permBackup) selectedModules.push('پشتیبان‌گیری و بازنشانی');
  if (permAsset) selectedModules.push('ماژول asset &Rebuildable');

  let modulesPart = '';
  if (selectedModules.length > 0) {
    modulesPart = `<div class="mt-2 pt-2 border-t border-slate-800 text-[11px] text-teal-300 flex items-center gap-1.5 flex-wrap"><span class="font-bold text-slate-300">ماژول‌های مجاز اعطاشده:</span> ${selectedModules.map(m => `<span class="px-2 py-0.5 rounded bg-teal-950/70 border border-teal-800 font-medium">${m}</span>`).join(' ')}</div>`;
  } else {
    modulesPart = `<div class="mt-2 pt-2 border-t border-slate-800 text-[11px] text-slate-400">این مدیر فاقد دسترسی به ماژول‌های ویژه (تب پرسنل، سرپرستی‌ها، پشتیبان‌گیری) بوده و صرفاً به تب گزارش‌ها دسترسی خواهد داشت.</div>`;
  }

  hintText.innerHTML = `<div>${scopePart}</div>${modulesPart}`;
}

async function handleCreateNewAdmin(e) {
  e.preventDefault();
  if (!canAccessAdminManage()) {
    showToast('دسترسی غیرمجاز: تنها کاربر admin یا مدیران مجاز به ماژول مدیریت مدیران، امکان تعریف مدیر جدید دارند', 'error');
    return;
  }
  const fullName = document.getElementById('newAdminFullName').value.trim();
  const username = document.getElementById('newAdminUsername').value.trim().toLowerCase();
  const password = (document.getElementById('newAdminPassword')?.value || '').trim();
  const unit = document.getElementById('newAdminUnit').value.trim();
  const supervision = document.getElementById('newAdminSupervision').value.trim();

  // دریافت مجوزهای ماژول‌های ویژه انتخابی توسط admin
  const permOrgManage = document.getElementById('permOrgManage')?.checked || false;
  const permAdminManage = document.getElementById('permAdminManage')?.checked || false;
  const permBackup = document.getElementById('permBackup')?.checked || false;
  const permPersonnelManage = document.getElementById('permPersonnelManage')?.checked || false;
  const permAssetRebuildable = document.getElementById('permAssetRebuildable')?.checked || false;

  if (!username) {
    showToast('نام کاربری الزامی است', 'error');
    return;
  }
  if (!password) {
    showToast('تعیین کلمه عبور برای مدیر جدید الزامی است', 'error');
    return;
  }
  if (username === 'admin' || username === '417734' || username === '417737') {
    showToast('نام کاربری admin و 417734 مخصوص مدیران ارشد سیستم است', 'error');
    return;
  }

  const newAdmin = {
    fullName: fullName || username,
    username,
    password,
    unit: unit || 'همه واحدها',
    supervision: supervision || 'همه سرپرستی‌ها',
    isSuperAdmin: false,
    permissions: {
      orgManage: permOrgManage,
      adminManage: permAdminManage,
      backup: permBackup,
      personnelManage: permPersonnelManage,
      assetRebuildable: permAssetRebuildable
    }
  };

  try {
    await saveAdminUser(newAdmin);
    showToast(`مدیر جدید «${newAdmin.fullName}» در پایگاه داده کلادفلر ثبت شد.`, 'success');
    document.getElementById('newAdminForm').reset();
    populateOrgDropdowns();
    updateNewAdminScopeHint();
    loadAdminUsersList();
  } catch (err) {
    console.error('Admin create error', err);
    showToast(err?.message || 'خطا در ذخیره‌سازی مدیر جدید روی پایگاه داده کلادفلر', 'error');
  }
}

async function confirmDeleteAdmin(username) {
  if (!canAccessAdminManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز حذف مدیران را ندارید', 'error');
    return;
  }
  if (confirm(`آیا از حذف مدیر با نام کاربری "${username}" اطمینان دارید؟`)) {
    try {
      await deleteAdminUser(username);
      showToast('مدیر حذف گردید', 'success');
      loadAdminUsersList();
    } catch (e) {
      showToast('خطا در حذف مدیر', 'error');
    }
  }
}

// تغییر وضعیت دسترسی ماژول‌های ویژه برای مدیران توسط admin
async function toggleAdminModulePermission(username, moduleKey) {
  if (!canAccessAdminManage()) {
    showToast('تنها کاربر admin مجوز تغییر دسترسی‌های مدیران را دارد', 'error');
    return;
  }
  try {
    const admins = await getAdminsList();
    const admin = admins.find(a => a.username === username);
    if (!admin) {
      showToast('مدیر مورد نظر یافت نشد', 'error');
      return;
    }
    if (!admin.permissions) admin.permissions = {};
    const newStatus = (admin.permissions[moduleKey] !== undefined) ? !admin.permissions[moduleKey] : false;
    admin.permissions[moduleKey] = newStatus;
    await saveAdminUser(admin);

    const labels = {
      personnelManage: 'ماژول بانک پرسنل',
      orgManage: 'ماژول سرپرستی و واحدها',
      adminManage: 'ماژول تعریف مدیران',
      backup: 'ماژول پشتیبان‌گیری',
      assetRebuildable: 'ماژول asset &Rebuildable'
    };
    const modLabel = labels[moduleKey] || moduleKey;
    showToast(`دسترسی به «${modLabel}» برای مدیر «${admin.fullName || username}» ${newStatus ? 'اعطا شد (فعال)' : 'سلب گردید (مسدود)'}`, 'success');

    // اگر خود کاربر در حال حاضر با این نام کاربری لاگین است، وضعیت سشن و تب‌ها بلافاصله به‌روزرسانی شود
    if (window.AppState.currentUser && window.AppState.currentUser.username === username) {
      window.AppState.currentUser.permissions[moduleKey] = newStatus;
      sessionStorage.setItem('automation_admin_session', JSON.stringify(window.AppState.currentUser));
      const tabBtnMap = {
        personnelManage: 'tabBtnPersonnelManage',
        orgManage: 'tabBtnOrgManage',
        adminManage: 'tabBtnAdminManage',
        backup: 'tabBtnBackup',
        assetRebuildable: 'tabBtnAssetRebuildable'
      };
      const btn = document.getElementById(tabBtnMap[moduleKey]);
      if (btn) {
        if (newStatus) btn.classList.remove('hidden');
        else btn.classList.add('hidden');
      }
    }

    loadAdminUsersList();
  } catch (e) {
    console.error('Error toggling admin module permission:', e);
    showToast('خطا در تغییر دسترسی مدیر', 'error');
  }
}

async function toggleAdminPersonnelAccess(username) {
  return toggleAdminModulePermission(username, 'personnelManage');
}

// ==========================================
// ۱۸.۱. ویرایش اطلاعات، رمز عبور و دسترسی‌های مدیر با حفظ تنظیمات قبلی
// ==========================================
async function openEditAdminModal(username) {
  if (!canAccessAdminManage()) {
    showToast('دسترسی غیرمجاز: تنها کاربر admin یا مدیران مجاز امکان ویرایش مدیران را دارند', 'error');
    return;
  }
  try {
    const admins = await getAdminsList();
    const admin = admins.find(a => a.username === username);
    if (!admin) {
      showToast('مدیر مورد نظر یافت نشد', 'error');
      return;
    }

    // ۱. پر کردن مشخصات اولیه مدیر با حفظ تنظیمات قبلی
    const fullNameInp = document.getElementById('editAdminFullName');
    const userInp = document.getElementById('editAdminUsername');
    const passInp = document.getElementById('editAdminPassword');
    const supSelect = document.getElementById('editAdminSupervision');

    if (fullNameInp) fullNameInp.value = admin.fullName || admin.username;
    if (userInp) userInp.value = admin.username;
    if (passInp) passInp.value = '';

    // ۲. پر کردن لیست سرپرستی‌ها و انتخاب مقدار قبلی
    const supervisions = getStoredSupervisions();
    if (supSelect) {
      supSelect.innerHTML = '<option value="همه سرپرستی‌ها">همه سرپرستی‌ها (کل سازمان)</option>';
      supervisions.forEach((sup) => {
        const opt = document.createElement('option');
        opt.value = sup;
        opt.textContent = sup;
        supSelect.appendChild(opt);
      });
      supSelect.value = admin.supervision || 'همه سرپرستی‌ها';
    }

    // ۳. پر کردن لیست واحدهای وابسته و انتخاب واحد قبلی مدیر
    populateEditAdminUnitsDropdown(admin.unit || 'همه واحدها');

    // ۴. بارگذاری دسترسی‌های قبلی مدیر در چک‌باکس‌ها (حفظ وضعیت پیشین)
    const perms = admin.permissions || {};
    const chkPersonnel = document.getElementById('editPermPersonnelManage');
    const chkOrg = document.getElementById('editPermOrgManage');
    const chkAdmin = document.getElementById('editPermAdminManage');
    const chkBackup = document.getElementById('editPermBackup');
    const chkAsset = document.getElementById('editPermAssetRebuildable');

    if (chkPersonnel) chkPersonnel.checked = !!perms.personnelManage;
    if (chkOrg) chkOrg.checked = !!perms.orgManage;
    if (chkAdmin) chkAdmin.checked = !!perms.adminManage;
    if (chkBackup) chkBackup.checked = !!perms.backup;
    if (chkAsset) chkAsset.checked = (perms.assetRebuildable !== undefined) ? !!perms.assetRebuildable : true;

    // ۵. به‌روزرسانی پیش‌نمایش زنده سطح دسترسی و گشودن مودال
    updateEditAdminScopeHint();
    openModal('editAdminModal');
  } catch (err) {
    console.error('Error opening edit admin modal:', err);
    showToast('خطا در بارگذاری اطلاعات مدیر جهت ویرایش', 'error');
  }
}

function populateEditAdminUnitsDropdown(targetUnit) {
  const supSelect = document.getElementById('editAdminSupervision');
  const unitSelect = document.getElementById('editAdminUnit');
  if (!supSelect || !unitSelect) return;

  const selectedSup = supSelect.value.trim();
  const allUnits = getStoredUnits();

  unitSelect.innerHTML = '';

  if (!selectedSup || selectedSup === 'همه سرپرستی‌ها' || selectedSup === 'کل سرپرستی‌ها') {
    const opt = document.createElement('option');
    opt.value = 'همه واحدها';
    opt.textContent = 'همه واحدها (دسترسی نامحدود به کل سازمان)';
    unitSelect.appendChild(opt);
  } else {
    const allInSupOpt = document.createElement('option');
    allInSupOpt.value = 'همه واحدها';
    allInSupOpt.textContent = 'همه واحدهای این سرپرستی (دسترسی به کل زیرمجموعه)';
    unitSelect.appendChild(allInSupOpt);

    const filteredUnits = allUnits.filter(u => !u.supervision || u.supervision === selectedSup);
    filteredUnits.forEach((u) => {
      const opt = document.createElement('option');
      opt.value = u.name;
      opt.textContent = `فقط واحد اختصاصی: ${u.name}`;
      unitSelect.appendChild(opt);
    });

    if (filteredUnits.length === 0) {
      allUnits.forEach((u) => {
        const opt = document.createElement('option');
        opt.value = u.name;
        opt.textContent = `واحد: ${u.name}`;
        unitSelect.appendChild(opt);
      });
    }
  }

  if (targetUnit) {
    unitSelect.value = targetUnit;
  }
}

function onEditAdminSupervisionChange() {
  populateEditAdminUnitsDropdown();
  updateEditAdminScopeHint();
}

function updateEditAdminScopeHint() {
  const supSelect = document.getElementById('editAdminSupervision');
  const unitSelect = document.getElementById('editAdminUnit');
  const hintText = document.getElementById('editAdminScopePreviewText');
  if (!supSelect || !unitSelect || !hintText) return;

  const sup = supSelect.value.trim();
  const unit = unitSelect.value.trim();

  const isGlobalSup = !sup || sup === 'همه سرپرستی‌ها' || sup === 'کل سرپرستی‌ها';
  const isGlobalUnit = !unit || unit === 'همه واحدها' || unit === 'کل واحدها' || unit === 'همه واحدهای سرپرستی';

  let scopePart = '';
  if (isGlobalSup && isGlobalUnit) {
    scopePart = '<span class="text-emerald-400 font-bold">✓ دسترسی سازمانی:</span> دسترسی به تمامی اطلاعات و گراف‌های ثبت‌شده در <strong class="text-slate-100">تمامی سرپرستی‌ها و تمامی واحدهای سازمان</strong>.';
  } else if (!isGlobalSup && isGlobalUnit) {
    scopePart = `<span class="text-blue-400 font-bold">✓ دسترسی سرپرستی:</span> دسترسی به تمامی اطلاعات و گراف‌های ثبت‌شده برای <strong class="text-slate-100">کل واحدهای زیرمجموعه «${sup}»</strong>.`;
  } else if (!isGlobalSup && !isGlobalUnit) {
    scopePart = `<span class="text-amber-400 font-bold">✓ دسترسی تک‌واحدی:</span> منحصراً به اطلاعات ثبت‌شده برای واحد <strong class="text-amber-300 font-extrabold">«${unit}»</strong> در سرپرستی «${sup}».`;
  } else {
    scopePart = `<span class="text-amber-400 font-bold">✓ دسترسی واحد:</span> محدود به واحد «${unit}».`;
  }

  const permPersonnel = document.getElementById('editPermPersonnelManage')?.checked;
  const permOrg = document.getElementById('editPermOrgManage')?.checked;
  const permAdmin = document.getElementById('editPermAdminManage')?.checked;
  const permBackup = document.getElementById('editPermBackup')?.checked;
  const permAsset = document.getElementById('editPermAssetRebuildable')?.checked;

  const selectedModules = [];
  if (permPersonnel) selectedModules.push('بانک اطلاعات پرسنل (تب پرسنل)');
  if (permOrg) selectedModules.push('تعریف سرپرستی‌ها و واحدها');
  if (permAdmin) selectedModules.push('تعریف و سطوح مدیران');
  if (permBackup) selectedModules.push('پشتیبان‌گیری و بازنشانی');
  if (permAsset) selectedModules.push('ماژول asset &Rebuildable');

  let modulesPart = '';
  if (selectedModules.length > 0) {
    modulesPart = `<div class="mt-2 pt-2 border-t border-slate-800 text-[11px] text-teal-300 flex items-center gap-1.5 flex-wrap"><span class="font-bold text-slate-300">ماژول‌های مجاز اعطاشده:</span> ${selectedModules.map(m => `<span class="px-2 py-0.5 rounded bg-teal-950/70 border border-teal-800 font-medium">${m}</span>`).join(' ')}</div>`;
  } else {
    modulesPart = `<div class="mt-2 pt-2 border-t border-slate-800 text-[11px] text-slate-400">این مدیر فاقد دسترسی به ماژول‌های ویژه بوده و صرفاً به تب گزارش‌ها دسترسی خواهد داشت.</div>`;
  }

  hintText.innerHTML = `<div>${scopePart}</div>${modulesPart}`;
}

async function handleEditAdminSubmit(e) {
  e.preventDefault();
  if (!canAccessAdminManage()) {
    showToast('دسترسی غیرمجاز: تنها کاربر admin یا مدیران مجاز امکان ویرایش مدیران را دارند', 'error');
    return;
  }
  const username = document.getElementById('editAdminUsername')?.value.trim().toLowerCase();
  const fullName = document.getElementById('editAdminFullName')?.value.trim();
  const newPassword = (document.getElementById('editAdminPassword')?.value || '').trim();
  const supervision = document.getElementById('editAdminSupervision')?.value.trim();
  const unit = document.getElementById('editAdminUnit')?.value.trim();

  const permPersonnel = document.getElementById('editPermPersonnelManage')?.checked || false;
  const permOrg = document.getElementById('editPermOrgManage')?.checked || false;
  const permAdmin = document.getElementById('editPermAdminManage')?.checked || false;
  const permBackup = document.getElementById('editPermBackup')?.checked || false;
  const permAsset = document.getElementById('editPermAssetRebuildable')?.checked || false;

  if (!username) {
    showToast('شناسه کاربری نامعتبر است', 'error');
    return;
  }

  try {
    const admins = await getAdminsList();
    const existing = admins.find(a => a.username === username);
    if (!existing) {
      showToast('مدیر مورد نظر جهت ویرایش یافت نشد', 'error');
      return;
    }

    existing.fullName = fullName || existing.fullName || username;
    existing.supervision = supervision || existing.supervision || 'همه سرپرستی‌ها';
    existing.unit = unit || existing.unit || 'همه واحدها';
    existing.permissions = {
      personnelManage: permPersonnel,
      orgManage: permOrg,
      adminManage: permAdmin,
      backup: permBackup,
      assetRebuildable: permAsset
    };

    const payload = newPassword ? { ...existing, password: newPassword } : { ...existing };
    await saveAdminUser(payload);

    // اگر مدیر جاری همان کاربر ویرایش‌شده باشد، سشن فعال نیز بلافاصله به‌روزرسانی شود
    if (window.AppState.currentUser && window.AppState.currentUser.username === username) {
      window.AppState.currentUser = { ...existing };
      sessionStorage.setItem('automation_admin_session', JSON.stringify(window.AppState.currentUser));
      const tabBtnMap = {
        personnelManage: 'tabBtnPersonnelManage',
        orgManage: 'tabBtnOrgManage',
        adminManage: 'tabBtnAdminManage',
        backup: 'tabBtnBackup',
        assetRebuildable: 'tabBtnAssetRebuildable'
      };
      Object.keys(tabBtnMap).forEach((key) => {
        const btn = document.getElementById(tabBtnMap[key]);
        if (btn) {
          if (existing.permissions[key]) btn.classList.remove('hidden');
          else btn.classList.add('hidden');
        }
      });
    }

    closeModal('editAdminModal');
    showToast(`اطلاعات و سطوح دسترسی مدیر «${existing.fullName || username}» با موفقیت به‌روزرسانی شد`, 'success');
    loadAdminUsersList();
  } catch (err) {
    console.error('Error saving edited admin:', err);
    showToast('خطا در ذخیره‌سازی تغییرات مدیر', 'error');
  }
}

// ==========================================
// ۱۹. مدیریت سرپرستی‌ها و واحدهای سازمانی (Org Structure)
// ==========================================
var ORG_STRUCTURE_VERSION = 'v3_telecom_tech_workshops';

var DEFAULT_SUPERVISIONS = [
  'سرپرستی مخابرات',
  'سرپرستی خدمات فنی',
  'سرپرستی اتوماسیون کارگاه ها'
];

var DEFAULT_UNITS = [
  // سرپرستی مخابرات
  { name: 'واحد اعلام حریق', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-FIRE-01' },
  { name: 'واحد صوتی و تصویری', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-AV-01' },
  { name: 'واحد شبکه مخابرات', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-NET-01' },
  { name: 'واحد اسکادا', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-SCADA-01' },
  { name: 'واحد تعمیرگاه مخابرات', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-TELREP-01' },
  { name: 'واحد مراکز تلفن', supervision: 'سرپرستی مخابرات', warehouseAssetId: 'WH-TEL-01' },

  // سرپرستی خدمات فنی
  { name: 'واحد توزین', supervision: 'سرپرستی خدمات فنی', warehouseAssetId: 'WH-SCALE-01' },
  { name: 'واحد کارگاه مکانیک', supervision: 'سرپرستی خدمات فنی', warehouseAssetId: 'WH-MECH-01' },
  { name: 'واحد ابزار دقیق', supervision: 'سرپرستی خدمات فنی', warehouseAssetId: 'WH-INST-01' },
  { name: 'واحد ازمایشگاه الکترونیک و کامپیوتر', supervision: 'سرپرستی خدمات فنی', warehouseAssetId: 'WH-LAB-01' },

  // سرپرستی اتوماسیون کارگاه ها
  { name: 'اتوماسیون نورد', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-ROLL-01' },
  { name: 'اتوماسیون کک سازی', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-COKE-01' },
  { name: 'اتوماسیون فولادسازی', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-STEEL-01' },
  { name: 'اتوماسیون آگلومراسیون', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-AGGLO-01' },
  { name: 'اتوماسیون نیروگاهها', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-POWER-01' },
  { name: 'اتوماسیون انرژی', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-ENRG-01' },
  { name: 'اتوماسیون آبرسانی', supervision: 'سرپرستی اتوماسیون کارگاه ها', warehouseAssetId: 'WH-WATER-01' }
];

function getStoredSupervisions() {
  try {
    const c = getCloudDB();
    const org = c && typeof c.getOrgStructure === 'function' ? c.getOrgStructure() : null;
    if (org && Array.isArray(org.supervisions) && org.supervisions.length > 0) {
      return [...org.supervisions];
    }
  } catch (e) {
    console.error('Error reading cloud supervisions', e);
  }
  return [...DEFAULT_SUPERVISIONS];
}

async function saveStoredSupervisions(list) {
  if (!requireCloudAuth(true)) throw new Error('AUTH_REQUIRED');
  const c = getCloudDB();
  if (!c || typeof c.saveOrgStructure !== 'function') {
    throw new Error('اتصال به پایگاه داده مرکزی برقرار نیست');
  }
  await c.saveOrgStructure({
    version: ORG_STRUCTURE_VERSION,
    supervisions: list,
    units: getStoredUnits(),
  });
  populateOrgDropdowns();
  renderOrgManagementUI();
}

function getStoredUnits() {
  try {
    const c = getCloudDB();
    const org = c && typeof c.getOrgStructure === 'function' ? c.getOrgStructure() : null;
    if (org && Array.isArray(org.units) && org.units.length > 0) {
      return org.units.map((u) => {
        const uName = typeof u === 'string' ? u : String(u?.name || '').trim();
        const uSuper = typeof u === 'string' ? '' : String(u?.supervision || '').trim();
        let uWarehouse = typeof u === 'string' ? '' : String(u?.warehouseAssetId || '').trim();
        if (!uWarehouse) {
          const defMatch = DEFAULT_UNITS.find((d) => d.name === uName);
          if (defMatch && defMatch.warehouseAssetId) {
            uWarehouse = defMatch.warehouseAssetId;
          }
        }
        return {
          name: uName,
          supervision: uSuper,
          warehouseAssetId: uWarehouse,
        };
      });
    }
  } catch (e) {
    console.error('Error reading cloud units', e);
  }
  return DEFAULT_UNITS.map((u) => ({ ...u }));
}

async function saveStoredUnits(list) {
  if (!requireCloudAuth(true)) throw new Error('AUTH_REQUIRED');
  const c = getCloudDB();
  if (!c || typeof c.saveOrgStructure !== 'function') {
    throw new Error('اتصال به پایگاه داده مرکزی برقرار نیست');
  }
  await c.saveOrgStructure({
    version: ORG_STRUCTURE_VERSION,
    supervisions: getStoredSupervisions(),
    units: list,
  });
  populateOrgDropdowns();
  renderOrgManagementUI();
}

async function handleCreateSupervision(e) {
  if (e) e.preventDefault();
  if (!canAccessOrgManage()) {
    showToast('دسترسی غیرمجاز: تنها کاربر admin یا مدیران مجاز امکان تعریف سرپرستی‌ها و واحدها را دارند', 'error');
    return;
  }
  const input = document.getElementById('newSupervisionInput');
  const name = input ? input.value.trim() : '';
  if (!name) {
    showToast('لطفاً عنوان سرپرستی را وارد کنید', 'error');
    return;
  }
  const current = getStoredSupervisions();
  if (current.includes(name)) {
    showToast('این سرپرستی قبلاً در سامانه ثبت شده است', 'warning');
    return;
  }
  current.push(name);
  try {
    await saveStoredSupervisions(current);
    if (input) input.value = '';
    showToast(`سرپرستی «${name}» با موفقیت روی سرور مرکزی اضافه شد`, 'success');
  } catch (err) {
    console.error('Error saving supervision:', err);
    showToast('خطا در ذخیره سرپرستی در پایگاه داده مرکزی', 'error');
  }
}

async function handleDeleteSupervision(index) {
  if (!canAccessOrgManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز حذف سرپرستی‌ها را ندارید', 'error');
    return;
  }
  const current = getStoredSupervisions();
  const item = current[index];
  if (!item) return;
  if (confirm(`آیا از حذف سرپرستی «${item}» اطمینان دارید؟`)) {
    current.splice(index, 1);
    try {
      await saveStoredSupervisions(current);
      showToast(`سرپرستی «${item}» حذف گردید`, 'info');
    } catch (err) {
      console.error('Error deleting supervision:', err);
      showToast('خطا در حذف سرپرستی از سرور مرکزی', 'error');
    }
  }
}

async function handleEditSupervision(index) {
  if (!canAccessOrgManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز ویرایش سرپرستی‌ها را ندارید', 'error');
    return;
  }
  const current = getStoredSupervisions();
  const item = current[index];
  if (!item) return;
  const newName = prompt('عنوان جدید سرپرستی را وارد نمایید:', item);
  if (newName && newName.trim() && newName.trim() !== item) {
    const cleanName = newName.trim();
    current[index] = cleanName;
    const units = getStoredUnits();
    units.forEach((u) => {
      if (u.supervision === item) u.supervision = cleanName;
    });
    try {
      const c = getCloudDB();
      if (c && typeof c.saveOrgStructure === 'function') {
        await c.saveOrgStructure({
          version: ORG_STRUCTURE_VERSION,
          supervisions: current,
          units,
        });
      }
      populateOrgDropdowns();
      renderOrgManagementUI();
      showToast('عنوان سرپرستی با موفقیت روی سرور مرکزی ویرایش شد', 'success');
    } catch (err) {
      console.error('Error editing supervision:', err);
      showToast('خطا در ویرایش سرپرستی', 'error');
    }
  }
}

async function handleCreateUnit(e) {
  if (e) e.preventDefault();
  if (!canAccessOrgManage()) {
    showToast('دسترسی غیرمجاز: تنها کاربر admin یا مدیران مجاز امکان تعریف واحدها را دارند', 'error');
    return;
  }
  const input = document.getElementById('newUnitInput');
  const supSelect = document.getElementById('newUnitSupervisionSelect');
  const warehouseInput = document.getElementById('newUnitWarehouseAssetId');
  const name = input ? input.value.trim() : '';
  const supervision = supSelect ? supSelect.value : '';
  const warehouseAssetId = warehouseInput ? warehouseInput.value.trim() : '';

  if (!name) {
    showToast('لطفاً عنوان واحد سازمانی را وارد نمایید', 'error');
    return;
  }
  const current = getStoredUnits();
  if (current.some((u) => u.name === name)) {
    showToast('این واحد قبلاً در سامانه تعریف شده است', 'warning');
    return;
  }
  current.push({ name, supervision, warehouseAssetId });
  try {
    await saveStoredUnits(current);
    if (input) input.value = '';
    if (warehouseInput) warehouseInput.value = '';
    showToast(`واحد سازمانی «${name}» با موفقیت روی سرور مرکزی افزوده شد`, 'success');
  } catch (err) {
    console.error('Error creating unit:', err);
    showToast('خطا در ثبت واحد در پایگاه داده مرکزی', 'error');
  }
}

async function handleDeleteUnit(index) {
  if (!canAccessOrgManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز حذف واحدها را ندارید', 'error');
    return;
  }
  const current = getStoredUnits();
  const item = current[index];
  if (!item) return;
  if (confirm(`آیا از حذف واحد «${item.name}» اطمینان دارید؟`)) {
    current.splice(index, 1);
    try {
      await saveStoredUnits(current);
      showToast(`واحد «${item.name}» حذف گردید`, 'info');
    } catch (err) {
      console.error('Error deleting unit:', err);
      showToast('خطا در حذف واحد از سرور مرکزی', 'error');
    }
  }
}

function openEditUnitModal(index) {
  if (!canAccessOrgManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز ویرایش واحدها را ندارید', 'error');
    return;
  }
  const current = getStoredUnits();
  const item = current[index];
  if (!item) return;

  const idxEl = document.getElementById('editUnitIndex');
  const nameEl = document.getElementById('editUnitName');
  const supSelect = document.getElementById('editUnitSupervisionSelect');
  const warehouseEl = document.getElementById('editUnitWarehouseAssetId');

  if (idxEl) idxEl.value = String(index);
  if (nameEl) nameEl.value = item.name || '';
  if (warehouseEl) warehouseEl.value = item.warehouseAssetId || '';

  if (supSelect) {
    const supervisions = getStoredSupervisions();
    supSelect.innerHTML = '<option value="">-- بدون سرپرستی والد (مستقل) --</option>';
    supervisions.forEach((sup) => {
      const opt = document.createElement('option');
      opt.value = sup;
      opt.textContent = sup;
      supSelect.appendChild(opt);
    });
    if (item.supervision && !supervisions.includes(item.supervision)) {
      const extraOpt = document.createElement('option');
      extraOpt.value = item.supervision;
      extraOpt.textContent = item.supervision;
      supSelect.appendChild(extraOpt);
    }
    supSelect.value = item.supervision || '';
  }

  openModal('editUnitModal');
}

async function handleEditUnit(index) {
  openEditUnitModal(index);
}

async function handleEditUnitSubmit(e) {
  if (e) e.preventDefault();
  if (!canAccessOrgManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز ویرایش واحدها را ندارید', 'error');
    return;
  }
  const idxEl = document.getElementById('editUnitIndex');
  const nameEl = document.getElementById('editUnitName');
  const supSelect = document.getElementById('editUnitSupervisionSelect');
  const warehouseEl = document.getElementById('editUnitWarehouseAssetId');

  const index = idxEl ? parseInt(idxEl.value, 10) : -1;
  const current = getStoredUnits();
  if (Number.isNaN(index) || index < 0 || index >= current.length) {
    showToast('واحد انتخاب‌شده معتبر نیست', 'error');
    return;
  }

  const newName = nameEl ? nameEl.value.trim() : '';
  const newSupervision = supSelect ? supSelect.value.trim() : '';
  const newWarehouseAssetId = warehouseEl ? warehouseEl.value.trim() : '';

  if (!newName) {
    showToast('لطفاً عنوان واحد سازمانی را وارد نمایید', 'error');
    return;
  }
  if (current.some((u, i) => i !== index && String(u.name || '').trim() === newName)) {
    showToast('واحد دیگری با این عنوان قبلاً تعریف شده است', 'warning');
    return;
  }

  current[index] = {
    ...current[index],
    name: newName,
    supervision: newSupervision,
    warehouseAssetId: newWarehouseAssetId,
  };

  try {
    await saveStoredUnits(current);
    closeModal('editUnitModal');
    showToast('اطلاعات واحد سازمانی و Asset ID انبارک با موفقیت روی سرور مرکزی ذخیره شد', 'success');
  } catch (err) {
    console.error('Error editing unit:', err);
    showToast('خطا در ویرایش واحد سازمانی', 'error');
  }
}

async function resetOrgStructureToDefault() {
  if (!canAccessOrgManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز بازنشانی ساختار سازمانی را ندارید', 'error');
    return;
  }
  if (confirm('آیا از بازنشانی سرپرستی‌ها و واحدها به مقادیر پیش‌فرض روی سرور مرکزی اطمینان دارید؟')) {
    try {
      const c = getCloudDB();
      if (c && typeof c.saveOrgStructure === 'function') {
        await c.saveOrgStructure({
          version: ORG_STRUCTURE_VERSION,
          supervisions: [...DEFAULT_SUPERVISIONS],
          units: [...DEFAULT_UNITS],
        });
      }
      populateOrgDropdowns();
      renderOrgManagementUI();
      showToast('ساختار سازمانی روی سرور مرکزی به حالت پیش‌فرض بازنشانی شد', 'success');
    } catch (err) {
      console.error('Error resetting org structure:', err);
      showToast('خطا در بازنشانی ساختار سازمانی', 'error');
    }
  }
}

function renderOrgManagementUI() {
  const supContainer = document.getElementById('supervisionsListContainer');
  const unitContainer = document.getElementById('unitsListContainer');
  const supCountBadge = document.getElementById('supervisionsCountBadge');
  const unitCountBadge = document.getElementById('unitsCountBadge');
  const supSelectInUnitForm = document.getElementById('newUnitSupervisionSelect');

  const supervisions = getStoredSupervisions();
  const units = getStoredUnits();

  if (supCountBadge) supCountBadge.textContent = `${supervisions.length} سرپرستی`;
  if (unitCountBadge) unitCountBadge.textContent = `${units.length} واحد`;

  // رندر لیست سرپرستی‌ها
  if (supContainer) {
    supContainer.innerHTML = '';
    if (supervisions.length === 0) {
      supContainer.innerHTML = '<div class="text-xs text-slate-500 py-3 text-center">هیچ سرپرستی‌ای ثبت نشده است.</div>';
    } else {
      supervisions.forEach((sup, idx) => {
        const itemEl = document.createElement('div');
        itemEl.className = 'flex items-center justify-between p-3 rounded-xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition';
        itemEl.innerHTML = `
          <div class="flex items-center gap-2.5">
            <span class="w-6 h-6 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs flex items-center justify-center font-mono font-bold">${idx + 1}</span>
            <span class="text-sm font-semibold text-slate-200">${sup}</span>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" onclick="handleEditSupervision(${idx})" class="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-amber-300 hover:bg-slate-700 transition" title="ویرایش">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/></svg>
            </button>
            <button type="button" onclick="handleDeleteSupervision(${idx})" class="p-1.5 rounded-lg bg-red-950/60 text-red-400 hover:bg-red-900 hover:text-red-200 transition" title="حذف">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </div>
        `;
        supContainer.appendChild(itemEl);
      });
    }
  }

  // رندر انتخاب سرپرستی والد در فرم واحد جدید
  if (supSelectInUnitForm) {
    const prevVal = supSelectInUnitForm.value;
    supSelectInUnitForm.innerHTML = '<option value="">-- بدون سرپرستی والد (مستقل) --</option>';
    supervisions.forEach((sup) => {
      const opt = document.createElement('option');
      opt.value = sup;
      opt.textContent = sup;
      supSelectInUnitForm.appendChild(opt);
    });
    if (prevVal) supSelectInUnitForm.value = prevVal;
  }

  // رندر لیست واحدها
  if (unitContainer) {
    unitContainer.innerHTML = '';
    if (units.length === 0) {
      unitContainer.innerHTML = '<div class="text-xs text-slate-500 py-3 text-center">هیچ واحدی ثبت نشده است.</div>';
    } else {
      units.forEach((unit, idx) => {
        const itemEl = document.createElement('div');
        itemEl.className = 'flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition';
        const warehouseBadgeHtml = unit.warehouseAssetId
          ? `<div class="mt-1.5 pr-8"><span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-950/70 text-cyan-300 border border-cyan-500/30 text-[11px]"><span>Asset ID انبارک:</span><span dir="ltr" class="font-mono font-bold text-cyan-200">${escapeHtml(unit.warehouseAssetId)}</span></span></div>`
          : `<div class="mt-1.5 pr-8"><button type="button" onclick="openEditUnitModal(${idx})" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[11px] transition cursor-pointer"><span>+ افزودن Asset ID انبارک</span></button></div>`;
        itemEl.innerHTML = `
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="w-6 h-6 shrink-0 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20 text-xs flex items-center justify-center font-mono font-bold">${idx + 1}</span>
              <span class="text-sm font-semibold text-slate-200 break-words">${escapeHtml(unit.name)}</span>
            </div>
            ${unit.supervision ? `<div class="text-xs text-slate-400 font-sans mt-0.5 pr-8">سرپرستی: ${escapeHtml(unit.supervision)}</div>` : ''}
            ${warehouseBadgeHtml}
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" onclick="openEditUnitModal(${idx})" class="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-amber-300 hover:bg-slate-700 transition" title="ویرایش واحد و Asset ID انبارک">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/></svg>
            </button>
            <button type="button" onclick="handleDeleteUnit(${idx})" class="p-1.5 rounded-lg bg-red-950/60 text-red-400 hover:bg-red-900 hover:text-red-200 transition" title="حذف">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </div>
        `;
        unitContainer.appendChild(itemEl);
      });
    }
  }
}

function updateModalUnitsDropdown(preserveValue) {
  const modalSupSelect = document.getElementById('modalSupervision');
  const modalUnitSelect = document.getElementById('modalUnit');
  if (!modalUnitSelect) return;

  const selectedSup = modalSupSelect ? modalSupSelect.value.trim() : '';
  const allUnits = getStoredUnits();
  const curVal = preserveValue !== undefined ? preserveValue : modalUnitSelect.value;

  modalUnitSelect.innerHTML = '<option value="">-- انتخاب واحد خدمتی --</option>';

  const filteredUnits = selectedSup
    ? allUnits.filter((u) => !u.supervision || u.supervision === selectedSup)
    : allUnits;

  if (filteredUnits.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.disabled = true;
    opt.textContent = selectedSup
      ? 'واحدی برای این سرپرستی توسط مدیر تعریف نشده است'
      : 'هیچ واحدی توسط مدیر ثبت نشده است';
    modalUnitSelect.appendChild(opt);
  } else {
    filteredUnits.forEach((u) => {
      const opt = document.createElement('option');
      opt.value = u.name;
      opt.textContent = u.supervision && !selectedSup ? `${u.name} (${u.supervision})` : u.name;
      modalUnitSelect.appendChild(opt);
    });
  }

  if (curVal && filteredUnits.some((u) => u.name === curVal)) {
    modalUnitSelect.value = curVal;
  } else if (curVal) {
    const opt = document.createElement('option');
    opt.value = curVal;
    opt.textContent = curVal;
    modalUnitSelect.appendChild(opt);
    modalUnitSelect.value = curVal;
  }
}

function populateOrgDropdowns() {
  const supervisions = getStoredSupervisions();
  const units = getStoredUnits();

  // ۱. نوار انتخاب سرپرستی در مشخصات پرسنلی
  const modalSupSelect = document.getElementById('modalSupervision');
  if (modalSupSelect) {
    const curVal = modalSupSelect.value;
    modalSupSelect.innerHTML = '<option value="">-- انتخاب سرپرستی مربوطه --</option>';
    if (supervisions.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.disabled = true;
      opt.textContent = 'هیچ سرپرستی‌ای توسط مدیر تعریف نشده است';
      modalSupSelect.appendChild(opt);
    } else {
      supervisions.forEach((sup) => {
        const opt = document.createElement('option');
        opt.value = sup;
        opt.textContent = sup;
        modalSupSelect.appendChild(opt);
      });
    }
    if (curVal && supervisions.includes(curVal)) {
      modalSupSelect.value = curVal;
    }
  }

  // ۲. نوار انتخاب واحد در مشخصات پرسنلی
  updateModalUnitsDropdown();

  // ۳. هماهنگ‌سازی منوهای فیلتر گزارش‌های پنل ادمین
  updateAdminFilterDropdowns();

  // ۴. تعریف مدیر جدید - گزینه‌های سرپرستی و هماهنگ‌سازی پویای واحدها
  const newAdminSupSelect = document.getElementById('newAdminSupervision');
  if (newAdminSupSelect) {
    const curVal = newAdminSupSelect.value;
    newAdminSupSelect.innerHTML = '<option value="همه سرپرستی‌ها">همه سرپرستی‌ها (کل سازمان)</option>';
    supervisions.forEach((sup) => {
      const opt = document.createElement('option');
      opt.value = sup;
      opt.textContent = sup;
      newAdminSupSelect.appendChild(opt);
    });
    if (curVal && (curVal === 'همه سرپرستی‌ها' || supervisions.includes(curVal))) {
      newAdminSupSelect.value = curVal;
    }
    // به‌روزرسانی پویای منوی واحدهای وابسته و راهنمای محدوده دسترسی
    onNewAdminSupervisionChange();
  }
}

function preparePersonnelModal() {
  const pidInput = document.getElementById('modalPersonnelId');
  const nidInput = document.getElementById('modalNationalId');
  const badge = document.getElementById('modalPersonnelMatchBadge');

  if (pidInput) {
    pidInput.value = '';
    pidInput.classList.remove('border-rose-500');
  }
  if (nidInput) {
    nidInput.value = '';
    nidInput.classList.remove('border-rose-500');
  }
  if (badge) {
    badge.innerHTML = '';
  }

  setTimeout(() => {
    if (pidInput) pidInput.focus();
  }, 100);
}

// ==========================================
// ۲۰. سیستم اعلان‌ها (Toasts) و مودال‌ها
// ==========================================
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  let bg = 'bg-slate-800 text-slate-100 border-slate-700';
  let icon = '<svg class="w-5 h-5 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';

  if (type === 'success') {
    bg = 'bg-emerald-950/95 text-emerald-100 border-emerald-600';
    icon = '<svg class="w-5 h-5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>';
  } else if (type === 'error') {
    bg = 'bg-red-950/95 text-red-100 border-red-600';
    icon = '<svg class="w-5 h-5 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>';
  } else if (type === 'warning') {
    bg = 'bg-amber-950/95 text-amber-100 border-amber-600';
    icon = '<svg class="w-5 h-5 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>';
  }

  toast.className = `flex items-center gap-3 p-3.5 rounded-xl border shadow-xl text-sm font-medium transition-all transform duration-300 translate-y-2 opacity-0 ${bg}`;
  toast.innerHTML = `
    <div class="shrink-0">${icon}</div>
    <div class="flex-1 text-right leading-snug">${message}</div>
    <button type="button" class="text-slate-400 hover:text-slate-200" onclick="this.parentElement.remove()">
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
    </button>
  `;

  container.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.remove('translate-y-2', 'opacity-0');
  });

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 350);
  }, 4500);
}

let _stampAudioCtx = null;
function getStampAudioContext() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!_stampAudioCtx) {
      _stampAudioCtx = new AudioCtx();
    }
    return _stampAudioCtx;
  } catch (e) {
    return null;
  }
}

function unlockStampAudioContext() {
  const ctx = getStampAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const silentBuf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = silentBuf;
    src.connect(ctx.destination);
    src.start(0);
  } catch (e) {}
}

function playStampImpactSound() {
  const ctx = getStampAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    // کمپرسور و تقویت‌کننده خروجی برای صدای کوبش بلند، پرحجم و شفاف بدون دیستورشن
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, now);
    compressor.knee.setValueAtTime(16, now);
    compressor.ratio.setValueAtTime(8, now);
    compressor.attack.setValueAtTime(0.002, now);
    compressor.release.setValueAtTime(0.18, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1.85, now);
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // ۱. بیس کوبنده و عمیق ضربه مهر روی میز (Heavy Sub-Bass Slam)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(145, now);
    subOsc.frequency.exponentialRampToValueAtTime(30, now + 0.25);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(1.0, now + 0.004);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    subOsc.connect(subGain);
    subGain.connect(masterGain);
    subOsc.start(now);
    subOsc.stop(now + 0.29);

    // ۲. ضربه کوبنده میانی (Punchy Thump)
    const thumpOsc = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thumpOsc.type = 'triangle';
    thumpOsc.frequency.setValueAtTime(260, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    thumpGain.gain.setValueAtTime(0.001, now);
    thumpGain.gain.linearRampToValueAtTime(0.95, now + 0.004);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    thumpOsc.connect(thumpGain);
    thumpGain.connect(masterGain);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.19);

    // ۳. صدای تقه محکم چوب و بدنه مهر (Sharp Mechanical Clack)
    const knockOsc = ctx.createOscillator();
    const knockFilter = ctx.createBiquadFilter();
    const knockGain = ctx.createGain();
    knockOsc.type = 'sawtooth';
    knockOsc.frequency.setValueAtTime(680, now);
    knockOsc.frequency.exponentialRampToValueAtTime(125, now + 0.06);
    knockFilter.type = 'lowpass';
    knockFilter.frequency.setValueAtTime(1950, now);
    knockGain.gain.setValueAtTime(0.7, now);
    knockGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    knockOsc.connect(knockFilter);
    knockFilter.connect(knockGain);
    knockGain.connect(masterGain);
    knockOsc.start(now);
    knockOsc.stop(now + 0.075);

    // ۴. ضربه پهن لاستیک جوهرآغشته روی کاغذ (Crisp Loud Paper Slap)
    const bufferSize = Math.floor(ctx.sampleRate * 0.13);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.024));
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    const slapFilter = ctx.createBiquadFilter();
    slapFilter.type = 'bandpass';
    slapFilter.frequency.setValueAtTime(1150, now);
    slapFilter.Q.setValueAtTime(1.1, now);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.95, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noiseSrc.connect(slapFilter);
    slapFilter.connect(noiseGain);
    noiseGain.connect(masterGain);
    noiseSrc.start(now);

    // ۵. رزونانس و لرزش میز پس از ضربه (Desk Resonance Rumble)
    const rumbleSize = Math.floor(ctx.sampleRate * 0.24);
    const rumbleBuffer = ctx.createBuffer(1, rumbleSize, ctx.sampleRate);
    const rumbleData = rumbleBuffer.getChannelData(0);
    for (let i = 0; i < rumbleSize; i++) {
      rumbleData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.065));
    }
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = rumbleBuffer;
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.setValueAtTime(210, now + 0.02);
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.45, now + 0.02);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(masterGain);
    rumbleSrc.start(now + 0.02);
  } catch (e) {}
}

let _reportSavedBannerTimer = null;
let _reportSavedBannerHideTimer = null;
let _stampAnimRafId = null;

function clearReportSavedTimers() {
  if (_reportSavedBannerTimer) { clearTimeout(_reportSavedBannerTimer); _reportSavedBannerTimer = null; }
  if (_reportSavedBannerHideTimer) { clearTimeout(_reportSavedBannerHideTimer); _reportSavedBannerHideTimer = null; }
  if (_stampAnimRafId) { cancelAnimationFrame(_stampAnimRafId); _stampAnimRafId = null; }
}

function hideReportSavedBanner() {
  clearReportSavedTimers();
  const overlay = document.getElementById('reportSavedBannerOverlay');
  const box = document.getElementById('reportSavedBannerBox');
  const hand = document.getElementById('reportStampHandWrap');
  const shadow = document.getElementById('stampContactShadow');
  const ripple = document.getElementById('stampImpactRipple');
  const ripple2 = document.getElementById('stampSecondaryRipple');
  const content = document.getElementById('reportSavedStampContent');
  if (!overlay) return;

  overlay.style.opacity = '0';
  if (hand) {
    hand.style.opacity = '0';
    hand.style.transform = 'translate3d(28px, 60vh, 0) scale(1.4)';
  }
  if (shadow) shadow.style.opacity = '0';
  if (ripple) ripple.style.opacity = '0';
  if (ripple2) ripple2.style.opacity = '0';
  if (box) {
    box.style.transform = 'translate3d(0, 0, 0) scale(0.95)';
  }

  _reportSavedBannerHideTimer = setTimeout(() => {
    overlay.classList.add('hidden');
    if (content) {
      content.style.opacity = '0';
      content.style.transform = 'scale(1.25)';
    }
    _reportSavedBannerHideTimer = null;
  }, 240);
}

function showReportSavedBanner() {
  const overlay = document.getElementById('reportSavedBannerOverlay');
  const box = document.getElementById('reportSavedBannerBox');
  const hand = document.getElementById('reportStampHandWrap');
  const shadow = document.getElementById('stampContactShadow');
  const ripple = document.getElementById('stampImpactRipple');
  const ripple2 = document.getElementById('stampSecondaryRipple');
  const content = document.getElementById('reportSavedStampContent');
  if (!overlay) return;

  clearReportSavedTimers();

  // آماده‌سازی وضعیت اولیه عناصر پیش از شروع انیمیشن فریم‌به‌فریم (مقاوم در برابر تنظیمات کاهش حرکت موبایل)
  if (box) box.style.transform = 'translate3d(0, 0, 0) scale(0.95)';
  if (shadow) {
    shadow.style.opacity = '0';
    shadow.style.transform = 'translate3d(-50%, -50%, 0) scale(1.35)';
  }
  if (ripple) {
    ripple.style.opacity = '0';
    ripple.style.transform = 'translate3d(-50%, -50%, 0) scale(0.25)';
  }
  if (ripple2) {
    ripple2.style.opacity = '0';
    ripple2.style.transform = 'translate3d(-50%, -50%, 0) scale(0.25)';
  }
  if (content) {
    content.style.opacity = '0';
    content.style.transform = 'scale(1.25)';
  }

  const vh = Math.max(window.innerHeight || 640, 480);
  const startY = Math.round(vh * 0.56);
  const exitY = Math.round(vh * 0.62);

  if (hand) {
    hand.style.opacity = '0';
    hand.style.transform = `translate3d(24px, ${startY}px, 0) scale(1.52) rotate(12deg)`;
  }

  overlay.classList.remove('hidden');
  void overlay.offsetWidth;
  overlay.style.opacity = '1';

  const startTime = performance.now();
  const IMPACT_MS = 300;       // زمان برخورد مهر از پایین صفحه
  const HOLD_DURATION_MS = 3000; // ۳ ثانیه تمام لرزش و ماندن مهر در محل
  const LIFT_START_MS = IMPACT_MS + HOLD_DURATION_MS; // 3300ms
  const END_MS = 3820;

  let impactFired = false;
  let revealFired = false;

  const step = (now) => {
    const t = now - startTime;

    // ۱. بالا آمدن سریع و بزرگ مهر از پایین صفحه (0 -> 160ms)
    if (t < 160) {
      const p = Math.min(1, t / 160);
      const easeOut = 1 - Math.pow(1 - p, 3);
      const x = 24 + (-30 * easeOut);
      const y = startY + ((-28 - startY) * easeOut);
      const sc = 1.52 + ((1.22 - 1.52) * easeOut);
      const rot = 12 + ((-5 - 12) * easeOut);
      const op = Math.min(1, t / 55);
      if (hand) {
        hand.style.opacity = String(op);
        hand.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${sc.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
      }
      if (box) {
        const bSc = 0.95 + 0.05 * easeOut;
        box.style.transform = `translate3d(0, 0, 0) scale(${bSc.toFixed(3)})`;
      }
      if (shadow) {
        shadow.style.opacity = String((0.18 * easeOut).toFixed(3));
        shadow.style.transform = `translate3d(-50%, -50%, 0) scale(${(1.35 - 0.2 * easeOut).toFixed(3)})`;
      }
    }
    // ۲. کوبیده شدن شتاب‌دار مهر روی کادر (160 -> 300ms)
    else if (t < IMPACT_MS) {
      const p = Math.min(1, (t - 160) / (IMPACT_MS - 160));
      const easeIn = p * p;
      const x = -6 * (1 - easeIn);
      const y = -28 + (44 * easeIn);
      const sc = 1.22 + ((0.96 - 1.22) * easeIn);
      const rot = -5 * (1 - easeIn);
      if (hand) {
        hand.style.opacity = '1';
        hand.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${sc.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
      }
      if (shadow) {
        shadow.style.opacity = String((0.18 + 0.54 * easeIn).toFixed(3));
        shadow.style.transform = `translate3d(-50%, -50%, 0) scale(${(1.15 - 0.15 * easeIn).toFixed(3)})`;
      }
    }
    // ۳. لحظه برخورد + ۳ ثانیه لرزش و ماندن مهر در محل (300 -> 3300ms)
    else if (t < LIFT_START_MS) {
      if (!impactFired) {
        impactFired = true;
        playStampImpactSound();
        if (navigator.vibrate) {
          try {
            navigator.vibrate([220, 60, 200, 60, 180, 60, 170, 60, 160, 60, 150, 60, 140, 60, 130, 60, 120]);
          } catch (e) {}
        }
      }

      const holdT = t - IMPACT_MS; // 0 .. 3000ms
      const holdP = Math.min(1, holdT / HOLD_DURATION_MS);

      // ضربه اولیه کوبنده در ۳۸۰ میلی‌ثانیه اول + لرزش ممتد و طبیعی در ادامه ۳ ثانیه
      const slamBurst = holdT < 380 ? (1 - holdT / 380) * 9.5 : 0;
      const steadyVib = (1 - holdP * 0.45) * 3.8;
      const amp = slamBurst + steadyVib;

      const jx = Math.sin(holdT * 0.088) * amp + Math.cos(holdT * 0.145) * (amp * 0.42);
      const jy = Math.cos(holdT * 0.097) * (amp * 0.88) + Math.sin(holdT * 0.165) * (amp * 0.35);
      const jrot = Math.sin(holdT * 0.072) * (1.8 * (1 - holdP * 0.6));
      const slamSquash = holdT < 180 ? (-0.045 * Math.sin((holdT / 180) * Math.PI)) : 0;

      if (hand) {
        hand.style.opacity = '1';
        hand.style.transform = `translate3d(${(jx * 0.65).toFixed(1)}px, ${(16 + jy * 0.65).toFixed(1)}px, 0) scale(${(0.965 + slamSquash * 0.4).toFixed(3)}) rotate(${(jrot * 0.5).toFixed(2)}deg)`;
      }
      if (box) {
        box.style.transform = `translate3d(${jx.toFixed(1)}px, ${jy.toFixed(1)}px, 0) scale(${(1 + slamSquash).toFixed(3)}) rotate(${jrot.toFixed(2)}deg)`;
      }
      if (shadow) {
        shadow.style.opacity = String((0.72 - 0.1 * holdP).toFixed(3));
        shadow.style.transform = 'translate3d(-50%, -50%, 0) scale(1)';
      }

      // موج ضربه اولیه
      if (ripple) {
        if (holdT < 680) {
          const rp = holdT / 680;
          const rEase = 1 - Math.pow(1 - rp, 3);
          ripple.style.opacity = String((0.95 * (1 - rp)).toFixed(3));
          ripple.style.transform = `translate3d(-50%, -50%, 0) scale(${(0.25 + 3.1 * rEase).toFixed(3)})`;
        } else {
          ripple.style.opacity = '0';
        }
      }
      if (ripple2) {
        if (holdT >= 70 && holdT < 1050) {
          const rp2 = (holdT - 70) / 980;
          const rEase2 = 1 - Math.pow(1 - rp2, 3);
          ripple2.style.opacity = String((0.8 * (1 - rp2)).toFixed(3));
          ripple2.style.transform = `translate3d(-50%, -50%, 0) scale(${(0.25 + 3.5 * rEase2).toFixed(3)})`;
        } else {
          ripple2.style.opacity = '0';
        }
      }
    }
    // ۴. پس از ۳ ثانیه: برداشتن مهر و نمایش عبارت «گزارش ثبت شد» به ترتیب قبل (3300 -> 3820ms)
    else if (t < END_MS) {
      if (!revealFired) {
        revealFired = true;
        if (content) {
          content.style.opacity = '1';
          content.style.transform = 'scale(1)';
        }
        if (box) box.style.transform = 'translate3d(0, 0, 0) scale(1)';
        if (ripple) ripple.style.opacity = '0';
        if (ripple2) ripple2.style.opacity = '0';
      }

      const liftT = t - LIFT_START_MS; // 0 .. 520ms
      if (liftT < 170) {
        const p = liftT / 170;
        const easeOut = 1 - Math.pow(1 - p, 2);
        const x = 8 * easeOut;
        const y = 16 + (-38 * easeOut);
        const sc = 0.965 + 0.16 * easeOut;
        const rot = -4 * easeOut;
        if (hand) {
          hand.style.opacity = '1';
          hand.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${sc.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
        }
        if (shadow) {
          shadow.style.opacity = String((0.62 * (1 - easeOut)).toFixed(3));
          shadow.style.transform = `translate3d(-50%, -50%, 0) scale(${(1 + 0.3 * easeOut).toFixed(3)})`;
        }
      } else {
        const p = Math.min(1, (liftT - 170) / (END_MS - LIFT_START_MS - 170));
        const easeIn = p * p;
        const x = 8 + (42 * easeIn);
        const y = -22 + ((exitY + 22) * easeIn);
        const sc = 1.125 + (0.35 * easeIn);
        const rot = -4 + (18 * easeIn);
        const op = Math.max(0, 1 - easeIn * 1.15);
        if (hand) {
          hand.style.opacity = op.toFixed(3);
          hand.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${sc.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
        }
        if (shadow) shadow.style.opacity = '0';
      }
    }
    // ۵. پایان چرخه انیمیشن و نمایش کامل «گزارش ثبت شد»
    else {
      if (hand) hand.style.opacity = '0';
      if (shadow) shadow.style.opacity = '0';
      if (box) box.style.transform = 'translate3d(0, 0, 0) scale(1)';
      if (content) {
        content.style.opacity = '1';
        content.style.transform = 'scale(1)';
      }
      _stampAnimRafId = null;
      return;
    }

    _stampAnimRafId = requestAnimationFrame(step);
  };

  _stampAnimRafId = requestAnimationFrame(step);

  _reportSavedBannerTimer = setTimeout(() => {
    hideReportSavedBanner();
  }, 6400);
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.remove('hidden');
    if (id === 'personnelModal') {
      preparePersonnelModal();
    } else if (id === 'loginModal') {
      const loginForm = document.getElementById('adminLoginForm');
      if (loginForm) loginForm.reset();
      const userInp = document.getElementById('loginUsername');
      const passInp = document.getElementById('loginPassword');
      if (userInp) userInp.value = '';
      if (passInp) passInp.value = '';
    }
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('hidden');
}

// ==========================================
// محافظ دکمه برگشت (Back) در حالت PWA و مرورگر
// ==========================================
window._pwaAllowExit = false;
window._pwaGuardGestured = false;
window._pwaExitResetTimer = null;

function ensurePwaHistoryGuard(withGesture = false) {
  try {
    if (window._pwaAllowExit) return;
    const st = window.history.state;
    if (!st || !st.pwaGuard) {
      window.history.replaceState({ pwaGuard: 'base' }, '', window.location.href);
      window.history.pushState({ pwaGuard: 'active', gestured: !!withGesture }, '', window.location.href);
      if (withGesture) window._pwaGuardGestured = true;
    } else if (withGesture && !window._pwaGuardGestured) {
      window._pwaGuardGestured = true;
      window.history.pushState({ pwaGuard: 'active', gestured: true }, '', window.location.href);
    } else if (st.pwaGuard === 'base') {
      window.history.pushState({ pwaGuard: 'active', gestured: !!withGesture }, '', window.location.href);
      if (withGesture) window._pwaGuardGestured = true;
    }
  } catch (e) {}
}

function openPwaExitConfirmModal() {
  const modal = document.getElementById('pwaExitConfirmModal');
  if (!modal) return;
  const unsavedNotice = document.getElementById('pwaExitUnsavedNotice');
  if (unsavedNotice) {
    const hasActivities = !!(window.AppState && Array.isArray(window.AppState.addedActivities) && window.AppState.addedActivities.length > 0);
    const hasAsett = !!(document.getElementById('asettInput')?.value.trim());
    const hasPhotos = !!(window.AppState && Array.isArray(window.AppState.capturedPhotos) && window.AppState.capturedPhotos.length > 0);
    if (hasActivities || hasAsett || hasPhotos) {
      unsavedNotice.classList.remove('hidden');
    } else {
      unsavedNotice.classList.add('hidden');
    }
  }
  modal.classList.remove('hidden');
}

function cancelPwaExit() {
  window._pwaAllowExit = false;
  if (window._pwaExitResetTimer) {
    clearTimeout(window._pwaExitResetTimer);
    window._pwaExitResetTimer = null;
  }
  closeModal('pwaExitConfirmModal');
  ensurePwaHistoryGuard(true);
}

function confirmPwaExit() {
  window._pwaAllowExit = true;
  closeModal('pwaExitConfirmModal');

  try { window.close(); } catch (e) {}
  try { window.history.back(); } catch (e) {}

  if (window._pwaExitResetTimer) clearTimeout(window._pwaExitResetTimer);
  setTimeout(() => {
    if (!document.hidden) {
      showToast('تأیید شد؛ برای بستن کامل برنامه، یک‌بار دیگر دکمه برگشت گوشی را فشار دهید.', 'info');
    }
  }, 260);

  // اگر کاربر بعد از تأیید منصرف شد و در برنامه ماند، بعد از ۵ ثانیه محافظ دوباره فعال شود
  window._pwaExitResetTimer = setTimeout(() => {
    window._pwaAllowExit = false;
    window._pwaGuardGestured = false;
    ensurePwaHistoryGuard(false);
  }, 5000);
}

function initPwaBackGuard() {
  if (window._pwaBackGuardInitialized) return;
  window._pwaBackGuardInitialized = true;

  ensurePwaHistoryGuard(false);

  const armOnGesture = () => {
    const exitModal = document.getElementById('pwaExitConfirmModal');
    if (exitModal && !exitModal.classList.contains('hidden')) return;
    if (!window._pwaAllowExit) {
      ensurePwaHistoryGuard(true);
    }
  };
  document.addEventListener('pointerdown', armOnGesture, { capture: true, passive: true });
  document.addEventListener('keydown', armOnGesture, { capture: true, passive: true });

  window.addEventListener('popstate', (event) => {
    if (window._pwaAllowExit) return;

    // عبور خودکار از وضعیت پیش از تعامل کاربر به وضعیت پایه
    if (event.state && event.state.pwaGuard === 'active' && !event.state.gestured) {
      try { window.history.back(); } catch (e) {}
      return;
    }

    // اگر پنجره تأیید خروج باز است و کاربر دوباره بک زد، اجازه خروج بده
    const exitModal = document.getElementById('pwaExitConfirmModal');
    if (exitModal && !exitModal.classList.contains('hidden')) {
      window._pwaAllowExit = true;
      exitModal.classList.add('hidden');
      try { window.close(); } catch (e) {}
      try { window.history.back(); } catch (e) {}
      return;
    }

    // اگر مودال دیگری باز است، ابتدا همان مودال بسته شود
    const openModalClosers = [
      ['aboutSystemModal', () => (typeof window.closeAboutSystemPage === 'function' ? window.closeAboutSystemPage() : closeModal('aboutSystemModal'))],
      ['qrScannerModal', () => (typeof closeQrScannerModal === 'function' ? closeQrScannerModal() : closeModal('qrScannerModal'))],
      ['photoViewerModal', () => (typeof closePhotoViewerModal === 'function' ? closePhotoViewerModal() : closeModal('photoViewerModal'))],
      ['stopwatchModal', () => (typeof closeStopwatchModal === 'function' ? closeStopwatchModal() : closeModal('stopwatchModal'))],
      ['activityTimeModal', () => (typeof closeActivityTimeModal === 'function' ? closeActivityTimeModal() : closeModal('activityTimeModal'))],
      ['persianCalendarModal', () => (typeof closePersianCalendarModal === 'function' ? closePersianCalendarModal() : closeModal('persianCalendarModal'))],
      ['analogClockModal', () => (typeof closeAnalogClockModal === 'function' ? closeAnalogClockModal() : closeModal('analogClockModal'))],
      ['reportDetailModal', () => closeModal('reportDetailModal')],
      ['assetEditModal', () => closeModal('assetEditModal')],
      ['assetAddModal', () => closeModal('assetAddModal')],
      ['editAdminModal', () => closeModal('editAdminModal')],
      ['loginModal', () => closeModal('loginModal')],
      ['personnelModal', () => closeModal('personnelModal')],
      ['pwaInstallModal', () => closeModal('pwaInstallModal')]
    ];

    for (const [id, closeFn] of openModalClosers) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) {
        closeFn();
        ensurePwaHistoryGuard(true);
        return;
      }
    }

    // اگر در پنل مدیریت هستیم، با بک به صفحه اصلی برگردیم
    const adminSec = document.getElementById('adminViewSection');
    if (adminSec && !adminSec.classList.contains('hidden') && typeof switchToHomeView === 'function') {
      switchToHomeView();
      ensurePwaHistoryGuard(true);
      return;
    }

    // در صفحه اصلی: نمایش مودال تأیید خروج پیش از خروج از برنامه PWA
    openPwaExitConfirmModal();
  });
}

// ==========================================
// ۲۱. آماده‌سازی PWA و نصب روی موبایل و رایانه
// ==========================================
function handlePWAInstallClick() {
  if (window.pwaDeferredPrompt) {
    triggerDirectInstall();
  } else {
    if (typeof openModal === 'function') {
      openModal('pwaInstallModal');
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
      const isAndroid = /Android/.test(navigator.userAgent);
      if (isIOS) switchInstallTab('ios');
      else if (isAndroid) switchInstallTab('android');
      else switchInstallTab('desktop');
    }
  }
}

async function triggerDirectInstall() {
  if (window.pwaDeferredPrompt) {
    try {
      window.pwaDeferredPrompt.prompt();
      const { outcome } = await window.pwaDeferredPrompt.userChoice;
      if (outcome === 'accepted') {
        showToast('برنامه با موفقیت در حال نصب روی دستگاه شما است', 'success');
        const btn = document.getElementById('pwaInstallBtn');
        if (btn) btn.classList.add('hidden');
        const banner = document.getElementById('pwaInstallBanner');
        if (banner) banner.classList.add('hidden');
        closeModal('pwaInstallModal');
      }
      window.pwaDeferredPrompt = null;
    } catch (e) {
      console.warn('[PWA] Prompt error:', e);
      openModal('pwaInstallModal');
    }
  } else {
    openModal('pwaInstallModal');
  }
}

function switchInstallTab(tab) {
  const tabs = ['android', 'desktop', 'ios'];
  tabs.forEach((t) => {
    const el = document.getElementById(`installTab${t.charAt(0).toUpperCase() + t.slice(1)}`);
    const btn = document.getElementById(`installTab${t.charAt(0).toUpperCase() + t.slice(1)}Btn`);
    if (el) el.classList.add('hidden');
    if (btn) {
      btn.className = 'pb-2 px-2 border-b-2 border-transparent text-slate-400 hover:text-slate-200';
    }
  });

  const activeEl = document.getElementById(`installTab${tab.charAt(0).toUpperCase() + tab.slice(1)}`);
  const activeBtn = document.getElementById(`installTab${tab.charAt(0).toUpperCase() + tab.slice(1)}Btn`);
  if (activeEl) activeEl.classList.remove('hidden');
  if (activeBtn) {
    activeBtn.className = 'pb-2 px-2 border-b-2 border-amber-500 text-amber-400';
  }
}

function dismissPWABanner() {
  const banner = document.getElementById('pwaInstallBanner');
  if (banner) banner.classList.add('hidden');
  localStorage.setItem('pwa_banner_dismissed', 'true');
}

var newWorkerWaiting = null;
var updateBannerDismissed = false;
var pendingUpdateServerVersion = null;

function parseVersionNumbers(v) {
  if (!v) return [0, 0, 0];
  const cleaned = String(v).replace(/^v/i, '').trim();
  const parts = cleaned.split('.').map(x => parseInt(x, 10) || 0);
  while (parts.length < 3) parts.push(0);
  return parts;
}

function isVersionNewer(newVer, baseVer) {
  if (!newVer || !baseVer) return false;
  const n = parseVersionNumbers(newVer);
  const b = parseVersionNumbers(baseVer);
  for (let i = 0; i < Math.max(n.length, b.length); i++) {
    const numN = n[i] || 0;
    const numB = b[i] || 0;
    if (numN > numB) return true;
    if (numN < numB) return false;
  }
  return false;
}

function getCurrentPwaVersion() {
  const stored = localStorage.getItem('app_installed_version');
  if (stored && isVersionNewer(stored, APP_VERSION)) {
    return stored;
  }
  return APP_VERSION;
}

function showPwaUpdateBanner(latestVersion) {
  const currentVer = getCurrentPwaVersion();
  // ۱. بررسی قطعی: آیا نسخه سرور حقیقتاً بالاتر از نسخه نصب‌شده است؟
  if (!latestVersion || !isVersionNewer(latestVersion, currentVer)) {
    return;
  }
  // ۲. بررسی قطعی: اگر این بروزرسانی قبلاً دریافت شده باشد، دیگر نباید نمایش داده شود
  if (localStorage.getItem(`pwa_update_received_${latestVersion}`) === 'true') {
    return;
  }
  if (updateBannerDismissed) return;

  pendingUpdateServerVersion = latestVersion;
  const banner = document.getElementById('pwaUpdateBanner');
  const msgEl = document.getElementById('pwaUpdateMessage');
  if (banner) {
    if (msgEl) {
      msgEl.textContent = `نگارش جدید (${latestVersion}) منتشر شده است (نسخه فعلی شما: v${currentVer}). جهت اعمال و بارگذاری سریع کلیک کنید:`;
    }
    banner.classList.remove('hidden');
  }
}

function dismissAppUpdate() {
  updateBannerDismissed = true;
  const banner = document.getElementById('pwaUpdateBanner');
  if (banner) banner.classList.add('hidden');
}

async function applyAppUpdate() {
  const targetVer = pendingUpdateServerVersion || APP_VERSION;

  // ۱. فوراً ماژول پنهان شود تا به هیچ عنوان مجدداً نمایش داده نشود
  dismissAppUpdate();

  // ۲. ثبت قطعی دریافت این نسخه در حافظه دائم مرورگر تا پس از رفرش دیگر هرگز نمایش داده نشود
  localStorage.setItem('app_installed_version', targetVer);
  localStorage.setItem(`pwa_update_received_${targetVer}`, 'true');

  showToast('در حال بارگذاری نگارش جدید و به‌روزرسانی اپلیکیشن...', 'info');

  try {
    if (newWorkerWaiting) {
      newWorkerWaiting.postMessage({ type: 'SKIP_WAITING' });
    } else if (window.swRegistration && window.swRegistration.waiting) {
      window.swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }

    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }

    if (window.swRegistration) {
      try {
        await window.swRegistration.update();
      } catch (e) {}
    }

    setTimeout(() => {
      window.location.reload(true);
    }, 450);
  } catch (err) {
    console.error('Update apply error:', err);
    window.location.reload(true);
  }
}

async function checkAppUpdate(isManual = false) {
  const currentVer = getCurrentPwaVersion();
  if (isManual) {
    showToast('در حال بررسی نسخه جدید بر روی سرور...', 'info');
  }

  try {
    const res = await fetch(`/version.json?_t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      const serverVersion = (data.version || '').trim();

      // شرط اصلی: ماژول آپدیت فقط در صورت پایین‌تر بودن نسخه PWA نصب‌شده نمایش داده شود
      if (serverVersion && isVersionNewer(serverVersion, currentVer)) {
        // و اگر کاربر قبلاً دکمه دریافت را نزده باشد
        if (localStorage.getItem(`pwa_update_received_${serverVersion}`) !== 'true') {
          showPwaUpdateBanner(serverVersion);
          if (isManual) {
            showToast(`نگارش جدید (${serverVersion}) در دسترس است! لطفاً دکمه بروزرسانی را لمس فرمایید.`, 'success');
          }
          return;
        }
      }
    }

    if (window.swRegistration) {
      try {
        await window.swRegistration.update();
      } catch (e) {
        console.warn('SW update check note:', e);
      }
      if (window.swRegistration.waiting) {
        newWorkerWaiting = window.swRegistration.waiting;
      }
    }

    if (isManual) {
      showToast(`شما در حال حاضر از آخرین نگارش سامانه (v${currentVer}) استفاده می‌فرمایید.`, 'success');
    }
  } catch (err) {
    console.warn('checkAppUpdate failed:', err);
    if (isManual) {
      showToast(`اتصال به سرور بررسی نشد (نسخه فعلی: v${currentVer}).`, 'warning');
    }
  }
}

function setupPWAInstall() {
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
                       window.navigator.standalone === true;

  const btn = document.getElementById('pwaInstallBtn');
  const badge = document.getElementById('pwaInstalledBadge');
  const banner = document.getElementById('pwaInstallBanner');

  if (isStandalone) {
    if (btn) btn.classList.add('hidden');
    // طبق درخواست کاربر نشانگر و عبارت «نصب شده» از سربرگ حذف گردید
    if (badge) badge.classList.add('hidden');
    if (banner) banner.classList.add('hidden');
  } else {
    if (btn) btn.classList.remove('hidden');
    const isDismissed = localStorage.getItem('pwa_banner_dismissed') === 'true';
    if (!isDismissed && banner) {
      banner.classList.remove('hidden');
    }
  }

  window.addEventListener('pwaPromptReady', () => {
    console.log('[PWA] Prompt is ready for install');
    const directBox = document.getElementById('pwaDirectInstallBox');
    if (directBox) directBox.classList.remove('hidden');
  });

  window.addEventListener('pwaInstalled', () => {
    if (btn) btn.classList.add('hidden');
    if (badge) badge.classList.remove('hidden');
    if (banner) banner.classList.add('hidden');
    showToast('نصب اپلیکیشن ثبت گراف با موفقیت تکمیل شد', 'success');
  });

  // ثبت مطمئن و پایدار Service Worker با بررسی خودکار بروزرسانی‌ها برای حالت نصب‌شده (PWA)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/service-worker.js', { scope: '/' })
      .then((reg) => {
        window.swRegistration = reg;
        console.log('[PWA] Service Worker registered with scope:', reg.scope);

        if (reg.waiting) {
          newWorkerWaiting = reg.waiting;
          checkAppUpdate(false);
        }

        reg.addEventListener('updatefound', () => {
          const installingWorker = reg.installing;
          if (!installingWorker) return;
          installingWorker.addEventListener('statechange', () => {
            if (installingWorker.state === 'installed') {
              if (navigator.serviceWorker.controller) {
                newWorkerWaiting = installingWorker;
                checkAppUpdate(false);
              }
            }
          });
        });
      })
      .catch((err) => console.warn('[PWA] Service Worker registration failed:', err));

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      let inIframe = false;
      try { inIframe = window.self !== window.top; } catch (e) { inIframe = true; }
      if (!refreshing && !inIframe) {
        refreshing = true;
        window.location.reload();
      }
    });

    // بروزرسانی نشانگرهای نگارش در هدر و صفحه درباره سامانه بر اساس نسخه جاری
    const curV = getCurrentPwaVersion();
    const headerVerEl = document.getElementById('appHeaderVersionBadge');
    if (headerVerEl) headerVerEl.textContent = 'v' + curV;
    const aboutVerEl = document.getElementById('aboutModalVersionBadge');
    if (aboutVerEl) aboutVerEl.textContent = 'v' + curV;

    // بررسی خودکار نسخه سرور در فواصل زمانی مشخص
    setTimeout(() => {
      checkAppUpdate(false);
    }, 3500);

    setInterval(() => {
      if (navigator.onLine) {
        checkAppUpdate(false);
      }
    }, 15 * 60 * 1000);
  }
}

// ==========================================
// ۲۲. آغاز به کار سیستم (Init)
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  initThemeUI();
  updateCloudAuthUI();
  loadPersonnelData();
  applyPersonnelOverrides();
  loadOperatorProfile();
  populateOrgDropdowns();
  renderOrgManagementUI();
  updateLiveClock();
  setInterval(updateLiveClock, 1000);
  updateStopwatchDisplay();
  updateDurationFormattedDisplay();
  startAutoGPS();
  setupCameraInput();
  updateNetworkStatusIndicator();
  updatePendingQueueCount().then((cnt) => {
    if (cnt > 0 && navigator.onLine) {
      syncPendingRecords(true);
    }
  });
  setupPWAInstall();
  initPwaBackGuard();
  initAssetRebuildables().then(() => populateAsettDatalist());

  const graphForm = document.getElementById('graphRegistrationForm');
  if (graphForm) graphForm.addEventListener('submit', handleGraphFormSubmit);

  const submitGraphBtn = document.getElementById('submitGraphBtn');
  if (submitGraphBtn) {
    submitGraphBtn.addEventListener('pointerdown', unlockStampAudioContext, { passive: true });
    submitGraphBtn.addEventListener('touchstart', unlockStampAudioContext, { passive: true });
  }

  const authForm = document.getElementById('personnelAuthForm');
  if (authForm) {
    authForm.addEventListener('submit', (e) => {
      e.preventDefault();
      checkPersonnelCredentials();
    });
  }

  const modalPidInput = document.getElementById('modalPersonnelId');
  const modalNidInput = document.getElementById('modalNationalId');


  const modalSupSelect = document.getElementById('modalSupervision');
  if (modalSupSelect) {
    modalSupSelect.addEventListener('change', () => updateModalUnitsDropdown());
  }

  const modalUnitSelect = document.getElementById('modalUnit');
  if (modalUnitSelect) {
    modalUnitSelect.addEventListener('change', () => {
      const selectedUnitName = modalUnitSelect.value;
      const modalSup = document.getElementById('modalSupervision');
      if (modalSup && !modalSup.value && selectedUnitName) {
        const allUnits = getStoredUnits();
        const found = allUnits.find((u) => u.name === selectedUnitName);
        if (found && found.supervision) {
          modalSup.value = found.supervision;
          updateModalUnitsDropdown(selectedUnitName);
        }
      }
    });
  }

  const loginForm = document.getElementById('adminLoginForm');
  if (loginForm) loginForm.addEventListener('submit', handleAdminLogin);

  const newAdminForm = document.getElementById('newAdminForm');
  if (newAdminForm) newAdminForm.addEventListener('submit', handleCreateNewAdmin);

  // newSupervisionForm و newUnitForm دارای onsubmit مستقیم در index.html هستند؛ از ثبت لیسنر تکراری جلوگیری می‌شود

  const newPersonnelForm = document.getElementById('newPersonnelForm');
  if (newPersonnelForm) newPersonnelForm.addEventListener('submit', handleNewPersonnelSubmit);

  const restoreInput = document.getElementById('restoreFileInput');
  if (restoreInput) restoreInput.addEventListener('change', handleRestoreFile);

  const addActivityBtn = document.getElementById('addActivityBtn');
  if (addActivityBtn) {
    addActivityBtn.addEventListener('click', (e) => {
      e.preventDefault();
      addSelectedActivity();
    });
  }
});

// ==========================================
// ۲۱. ماژول مدیریت پرسنل (Personnel Management) در پنل مدیریت
// ==========================================
function renderPersonnelTable() {
  const tbody = document.getElementById('personnelTableBody');
  const countText = document.getElementById('personnelFilterCountText');
  const totalBadge = document.getElementById('personnelTotalBadge');
  const pageInfo = document.getElementById('personnelPaginationInfo');
  const paginationControls = document.getElementById('personnelPaginationControls');
  if (!tbody) return;

  if (!window.AppState.personnel || window.AppState.personnel.length === 0) {
    if (window.INITIAL_PERSONNEL_DATA && Array.isArray(window.INITIAL_PERSONNEL_DATA) && window.INITIAL_PERSONNEL_DATA.length > 0) {
      initPersonnelState(window.INITIAL_PERSONNEL_DATA);
    }
  }

  const allPersonnel = window.AppState.personnel || [];
  if (totalBadge) {
    totalBadge.textContent = `${allPersonnel.length.toLocaleString('fa-IR')} پرسنل`;
  }

  if (allPersonnel.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4" class="py-10 text-center text-slate-400 font-sans">
          <div class="flex flex-col items-center justify-center gap-2">
            <svg class="w-6 h-6 text-amber-400 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg>
            <span>در حال بارگذاری اطلاعات بانک پرسنل...</span>
          </div>
        </td>
      </tr>
    `;
    setTimeout(() => {
      if (window.INITIAL_PERSONNEL_DATA && window.INITIAL_PERSONNEL_DATA.length > 0) {
        initPersonnelState(window.INITIAL_PERSONNEL_DATA);
        renderPersonnelTable();
      } else {
        fetch('/personnel-data.json')
          .then((res) => res.json())
          .then((data) => {
            if (data && data.length) {
              window.INITIAL_PERSONNEL_DATA = data;
              initPersonnelState(data);
              renderPersonnelTable();
            }
          })
          .catch(() => {});
      }
    }, 150);
    return;
  }

  const query = (window.AppState.personnelSearchQuery || '').trim().toLowerCase();
  let filtered = allPersonnel;
  if (query) {
    filtered = allPersonnel.filter((p) => {
      const code = String(p.code || '').toLowerCase();
      const name = String(p.name || '').toLowerCase();
      const nid = String(p.nationalId || '').toLowerCase();
      const sup = String(p.supervision || '').toLowerCase();
      const unit = String(p.serviceUnit || p.unit || '').toLowerCase();
      const role = String(p.jobTitle || p.role || '').toLowerCase();
      return code.includes(query) || name.includes(query) || nid.includes(query) || sup.includes(query) || unit.includes(query) || role.includes(query);
    });
  }

  const total = filtered.length;
  const pageSize = window.AppState.personnelPageSize || 50;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  if (window.AppState.personnelCurrentPage > totalPages) {
    window.AppState.personnelCurrentPage = totalPages;
  }
  if (window.AppState.personnelCurrentPage < 1) {
    window.AppState.personnelCurrentPage = 1;
  }
  const currentPage = window.AppState.personnelCurrentPage;

  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, total);
  const pageItems = filtered.slice(startIndex, endIndex);

  if (countText) {
    if (query) {
      countText.textContent = `یافت‌شده: ${total.toLocaleString('fa-IR')} از کل ${allPersonnel.length.toLocaleString('fa-IR')} نفر`;
    } else {
      countText.textContent = `نمایش ${startIndex + 1} تا ${endIndex} از کل ${total.toLocaleString('fa-IR')} پرسنل`;
    }
  }

  if (pageInfo) {
    pageInfo.textContent = `صفحه ${currentPage.toLocaleString('fa-IR')} از ${totalPages.toLocaleString('fa-IR')} (تعداد کل: ${total.toLocaleString('fa-IR')})`;
  }

  if (pageItems.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="py-10 text-center text-slate-500 font-sans">
          پرسنلی با مشخصات جستجو شده یافت نشد.
        </td>
      </tr>
    `;
  } else {
    tbody.innerHTML = pageItems.map((p, idx) => {
      const rowNum = startIndex + idx + 1;
      const safeCode = escapeHtml(p.code);
      const safeName = escapeHtml(p.name || `${p.firstName || ''} ${p.lastName || ''}`);
      const safeNId = escapeHtml(p.nationalId || '---');
      const safeMobile = escapeHtml(p.mobile ? ('0' + String(p.mobile).replace(/^0+/, '')) : '---');
      const safeMgmt = escapeHtml(p.management || 'مدیریت اتوماسیون و ارتباطات');
      const safeSup = escapeHtml(p.supervision || '---');
      const safeUnit = escapeHtml(p.serviceUnit || p.unit || '---');
      const safeRole = escapeHtml(p.jobTitle || p.role || '---');

      return `
        <tr class="hover:bg-slate-800/50 transition border-b border-slate-800/40">
          <td class="py-2.5 px-2 text-center text-slate-500 text-[11px] font-mono">${rowNum}</td>
          <td class="py-2.5 px-3 font-mono font-bold text-amber-300">${safeCode}</td>
          <td class="py-2.5 px-3 text-slate-200 font-medium">${safeName}</td>
          <td class="py-2.5 px-3 font-mono text-slate-300">${safeNId}</td>
          <td class="py-2.5 px-3 font-mono text-slate-300">${safeMobile}</td>
          <td class="py-2.5 px-3 text-slate-300">${safeMgmt}</td>
          <td class="py-2.5 px-3 text-amber-200">${safeSup}</td>
          <td class="py-2.5 px-3 text-emerald-300">${safeUnit}</td>
          <td class="py-2.5 px-3 text-slate-100">${safeRole}</td>
          <td class="py-2.5 px-3 text-center">
            <div class="flex items-center justify-center gap-1.5">
              <button type="button" onclick="editPersonnelRecord('${safeCode}')" class="px-2 py-1 text-[11px] bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 hover:text-amber-200 border border-amber-500/30 rounded-lg transition" title="ویرایش پرسنل">
                ویرایش
              </button>
              <button type="button" onclick="confirmDeletePersonnel('${safeCode}')" class="px-2 py-1 text-[11px] bg-red-950/40 hover:bg-red-900/60 text-red-300 hover:text-red-100 border border-red-800/60 rounded-lg transition active:scale-95" title="حذف از بانک پرسنل">
                حذف
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  // ایجاد دکمه‌های کنترل صفحه‌بندی
  if (paginationControls) {
    let html = '';
    html += `<button type="button" onclick="goToPersonnelPage(1)" ${currentPage === 1 ? 'disabled' : ''} class="px-2 py-1 rounded bg-slate-800 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-700 text-xs">« اول</button>`;
    html += `<button type="button" onclick="goToPersonnelPage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''} class="px-2.5 py-1 rounded bg-slate-800 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-700 text-xs">قبلی</button>`;

    const startP = Math.max(1, currentPage - 2);
    const endP = Math.min(totalPages, currentPage + 2);
    for (let i = startP; i <= endP; i++) {
      if (i === currentPage) {
        html += `<span class="px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-bold text-xs">${i.toLocaleString('fa-IR')}</span>`;
      } else {
        html += `<button type="button" onclick="goToPersonnelPage(${i})" class="px-2.5 py-1 rounded bg-slate-800 text-slate-300 hover:bg-slate-700 text-xs">${i.toLocaleString('fa-IR')}</button>`;
      }
    }

    html += `<button type="button" onclick="goToPersonnelPage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''} class="px-2.5 py-1 rounded bg-slate-800 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-700 text-xs">بعدی</button>`;
    html += `<button type="button" onclick="goToPersonnelPage(${totalPages})" ${currentPage === totalPages ? 'disabled' : ''} class="px-2 py-1 rounded bg-slate-800 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-700 text-xs">آخر »</button>`;
    paginationControls.innerHTML = html;
  }
}

function toggleAddPersonnelForm(show) {
  const container = document.getElementById('addPersonnelFormContainer');
  if (!container) return;
  if (show === undefined) {
    container.classList.toggle('hidden');
  } else if (show) {
    container.classList.remove('hidden');
  } else {
    container.classList.add('hidden');
  }
  if (!container.classList.contains('hidden')) {
    const codeInput = document.getElementById('newPersonnelCode');
    if (codeInput) {
      setTimeout(() => codeInput.focus(), 50);
    }
  }
}

async function handleNewPersonnelSubmit(e) {
  if (e) {
    e.preventDefault();
    e.stopPropagation();
  }
  if (!canAccessPersonnelManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز مدیریت بانک پرسنل را ندارید', 'error');
    return;
  }
  if (!requireCloudAuth(true)) return;
  const c = getCloudDB();
  if (!c || typeof c.savePersonnelOverride !== 'function') {
    showToast('اتصال به پایگاه داده مرکزی برقرار نیست', 'error');
    return;
  }

  const codeInput = document.getElementById('newPersonnelCode');
  const nameInput = document.getElementById('newPersonnelName');
  if (!codeInput || !nameInput) return;

  const code = toEnglishDigits(codeInput.value.trim()).replace(/\D/g, '');
  const name = nameInput.value.trim();
  if (!code || !name) {
    showToast('شماره پرسنلی معتبر (عددی) و نام پرسنل الزامی است', 'error');
    return;
  }

  const existing = window.AppState.personnelMap ? window.AppState.personnelMap.get(code) : null;
  if (existing) {
    if (!confirm(`پرسنل با شماره پرسنلی ${code} قبلاً با نام «${existing.name}» ثبت شده است. آیا می‌خواهید اطلاعات به‌روزرسانی شود؟`)) {
      return;
    }
  }

  const newRecord = { code, name };

  try {
    await c.savePersonnelOverride(newRecord, 'upsert');
  } catch (dbErr) {
    console.warn('Cloud save new personnel error:', dbErr);
    showToast('خطا در ذخیره پرسنل جدید روی سرور مرکزی (تغییری ذخیره نشد)', 'error');
    return;
  }

  if (!window.AppState.personnel) window.AppState.personnel = [];
  const existingIdx = window.AppState.personnel.findIndex((p) => String(p.code).trim() === code);
  if (existingIdx >= 0) {
    window.AppState.personnel[existingIdx] = newRecord;
  } else {
    window.AppState.personnel.unshift(newRecord);
  }

  if (window.AppState.personnelMap) {
    window.AppState.personnelMap.set(code, newRecord);
    const unpadded = code.replace(/^0+/, '');
    if (unpadded) window.AppState.personnelMap.set(unpadded, newRecord);
    const padded7 = code.padStart(7, '0');
    if (padded7) window.AppState.personnelMap.set(padded7, newRecord);
  }

  codeInput.value = '';
  nameInput.value = '';
  toggleAddPersonnelForm(false);

  window.AppState.personnelSearchQuery = '';
  const searchInput = document.getElementById('personnelSearchInput');
  if (searchInput) searchInput.value = '';
  const clearBtn = document.getElementById('clearPersonnelSearchBtn');
  if (clearBtn) clearBtn.classList.add('hidden');
  window.AppState.personnelCurrentPage = 1;

  renderPersonnelTable();
  showToast(`پرسنل «${name}» با شماره ${code} با موفقیت روی سرور مرکزی ثبت شد`, 'success');
}

async function editPersonnelRecord(code) {
  if (!code) return;
  if (!canAccessPersonnelManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز ویرایش پرسنل را ندارید', 'error');
    return;
  }
  if (!requireCloudAuth(true)) return;
  const c = getCloudDB();
  if (!c || typeof c.savePersonnelOverride !== 'function') {
    showToast('اتصال به پایگاه داده مرکزی برقرار نیست', 'error');
    return;
  }

  const cleanCode = toEnglishDigits(String(code).trim());
  const p = (window.AppState.personnelMap && window.AppState.personnelMap.get(cleanCode)) ||
            (window.AppState.personnel || []).find((x) => String(x.code).trim() === cleanCode);
  if (!p) return;

  const newName = prompt(`ویرایش نام پرسنل با شماره پرسنلی ${cleanCode}:`, p.name);
  if (newName === null) return;
  const trimmed = newName.trim();
  if (!trimmed) {
    showToast('نام پرسنل نمی‌تواند خالی باشد', 'error');
    return;
  }

  try {
    await c.savePersonnelOverride({ ...p, name: trimmed }, 'upsert');
    p.name = trimmed;
    if (window.AppState.personnelMap) {
      window.AppState.personnelMap.set(cleanCode, p);
    }
    renderPersonnelTable();
    showToast(`نام پرسنل با موفقیت در سرور مرکزی به «${trimmed}» به‌روزرسانی شد`, 'success');
  } catch (e) {
    console.warn(e);
    showToast('خطا در ذخیره‌سازی تغییر پرسنل روی سرور مرکزی', 'error');
  }
}

async function confirmDeletePersonnel(code) {
  if (!code) return;
  if (!canAccessPersonnelManage()) {
    showToast('دسترسی غیرمجاز: شما مجوز حذف پرسنل را ندارید', 'error');
    return;
  }
  if (!requireCloudAuth(true)) return;
  const c = getCloudDB();
  if (!c || typeof c.savePersonnelOverride !== 'function') {
    showToast('اتصال به پایگاه داده مرکزی برقرار نیست', 'error');
    return;
  }

  const cleanCode = toEnglishDigits(String(code).trim());
  const p = (window.AppState.personnelMap && window.AppState.personnelMap.get(cleanCode)) ||
            (window.AppState.personnel || []).find((x) => String(x.code).trim() === cleanCode);
  const name = p ? p.name : cleanCode;

  if (!confirm(`آیا از حذف پرسنل «${name}» با شماره پرسنلی ${cleanCode} اطمینان دارید؟`)) {
    return;
  }

  try {
    await c.savePersonnelOverride({ code: cleanCode, name }, 'delete');
  } catch (dbErr) {
    console.warn('Cloud delete personnel error:', dbErr);
    showToast('خطا در ثبت حذف پرسنل روی سرور مرکزی', 'error');
    return;
  }

  window.AppState.personnel = (window.AppState.personnel || []).filter((item) => String(item.code).trim() !== cleanCode);
  if (window.AppState.personnelMap) {
    window.AppState.personnelMap.delete(cleanCode);
    const unpadded = cleanCode.replace(/^0+/, '');
    if (unpadded) window.AppState.personnelMap.delete(unpadded);
    const padded7 = cleanCode.padStart(7, '0');
    if (padded7) window.AppState.personnelMap.delete(padded7);
  }

  renderPersonnelTable();
  showToast(`پرسنل «${name}» (${cleanCode}) با موفقیت از سرور مرکزی حذف گردید`, 'info');
}

async function confirmResetPersonnelData() {
  if (!confirm('آیا از بازنشانی کامل اطلاعات پرسنل به فایل اولیه اکسل (۷,۵۲۷ رکورد) روی سرور مرکزی اطمینان دارید؟ هرگونه تغییر دستی بازنشانی خواهد شد.')) {
    return;
  }
  try {
    let sourceData = window.INITIAL_PERSONNEL_DATA;
    if (!sourceData || !sourceData.length) {
      const res = await fetch('/personnel-data.json');
      sourceData = await res.json();
    }
    const c = getCloudDB();
    if (c && typeof c.resetPersonnelOverrides === 'function') {
      await c.resetPersonnelOverrides();
    }
    window.AppState.personnel = [...sourceData];
    initPersonnelState(window.AppState.personnel);
    window.AppState.personnelCurrentPage = 1;
    renderPersonnelTable();
    showToast('بانک اطلاعات پرسنل با موفقیت به فایل اولیه اکسل بازنشانی شد', 'success');
  } catch (e) {
    console.error('Error resetting personnel data:', e);
    showToast('خطا در بازنشانی اطلاعات پرسنل', 'error');
  }
}

function onPersonnelSearchInput(val) {
  window.AppState.personnelSearchQuery = val || '';
  window.AppState.personnelCurrentPage = 1;
  const clearBtn = document.getElementById('clearPersonnelSearchBtn');
  if (clearBtn) {
    if (val) clearBtn.classList.remove('hidden');
    else clearBtn.classList.add('hidden');
  }
  renderPersonnelTable();
}

function clearPersonnelSearch() {
  const input = document.getElementById('personnelSearchInput');
  if (input) input.value = '';
  onPersonnelSearchInput('');
}

function onPersonnelPageSizeChange(size) {
  window.AppState.personnelPageSize = Number(size) || 50;
  window.AppState.personnelCurrentPage = 1;
  renderPersonnelTable();
}

function goToPersonnelPage(page) {
  window.AppState.personnelCurrentPage = Number(page);
  renderPersonnelTable();
}

// تعاریف نام‌های مستعار برای حذف و سوئیچ تب‌ها
async function deleteRecord(id) {
  return confirmDeleteReport(id);
}

async function deleteAdmin(username) {
  return confirmDeleteAdmin(username);
}

function showAdminTab(tabName) {
  let user = window.AppState && window.AppState.currentUser;
  if (!user) {
    try {
      const session = sessionStorage.getItem('automation_admin_session');
      if (session) user = JSON.parse(session);
    } catch (e) {}
  }
  const isSuper = isMasterAdmin(user);

  const canOrg = isSuper || !!(user && user.permissions && user.permissions.orgManage);
  const canAdmin = isSuper || !!(user && user.permissions && user.permissions.adminManage);
  const canBackup = isSuper || !!(user && user.permissions && user.permissions.backup);
  const canPersonnel = isSuper || !!(user && user.permissions && user.permissions.personnelManage);
  const canAssetRebuildable = isSuper || (user && user.permissions ? user.permissions.assetRebuildable !== false : false);

  if (tabName === 'orgManage' && !canOrg) tabName = 'reports';
  if (tabName === 'adminManage' && !canAdmin) tabName = 'reports';
  if (tabName === 'backup' && !canBackup) tabName = 'reports';
  if (tabName === 'personnelManage' && !canPersonnel) tabName = 'reports';
  if (tabName === 'assetRebuildable' && !canAssetRebuildable) tabName = 'reports';

  const tabs = ['adminTabReports', 'adminTabOrg', 'adminTabManage', 'adminTabBackup', 'adminTabPersonnel', 'adminTabAssetRebuildable'];
  tabs.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });

  const inactiveClass = 'px-4 py-2.5 text-xs sm:text-sm font-bold border-b-2 border-transparent text-slate-400 hover:text-slate-200 flex items-center gap-1.5 transition';
  const activeClass = 'px-4 py-2.5 text-xs sm:text-sm font-bold border-b-2 border-amber-500 text-amber-400 flex items-center gap-1.5 transition';

  const btnReports = document.getElementById('tabBtnReports');
  const btnOrg = document.getElementById('tabBtnOrgManage');
  const btnManage = document.getElementById('tabBtnAdminManage');
  const btnBackup = document.getElementById('tabBtnBackup');
  const btnPersonnel = document.getElementById('tabBtnPersonnelManage');
  const btnAsset = document.getElementById('tabBtnAssetRebuildable');

  if (btnReports) btnReports.className = inactiveClass;
  if (btnOrg) btnOrg.className = inactiveClass;
  if (btnManage) btnManage.className = inactiveClass;
  if (btnBackup) btnBackup.className = inactiveClass;
  if (btnPersonnel) btnPersonnel.className = inactiveClass;
  if (btnAsset) btnAsset.className = inactiveClass;

  if (tabName === 'reports') {
    const el = document.getElementById('adminTabReports');
    if (el) el.classList.remove('hidden');
    if (btnReports) btnReports.className = activeClass;
    if (typeof syncReportsTopScrollbarLayout === 'function') {
      requestAnimationFrame(() => {
        syncReportsTopScrollbarLayout();
        setTimeout(syncReportsTopScrollbarLayout, 80);
      });
    }
  } else if (tabName === 'orgManage' && canOrg) {
    const el = document.getElementById('adminTabOrg');
    if (el) el.classList.remove('hidden');
    if (btnOrg) btnOrg.className = activeClass;
    if (typeof renderOrgManagementUI === 'function') renderOrgManagementUI();
  } else if (tabName === 'adminManage' && canAdmin) {
    const el = document.getElementById('adminTabManage');
    if (el) el.classList.remove('hidden');
    if (btnManage) btnManage.className = activeClass;
  } else if (tabName === 'backup' && canBackup) {
    const el = document.getElementById('adminTabBackup');
    if (el) el.classList.remove('hidden');
    if (btnBackup) btnBackup.className = activeClass;
  } else if (tabName === 'personnelManage' && canPersonnel) {
    const el = document.getElementById('adminTabPersonnel');
    if (el) el.classList.remove('hidden');
    if (btnPersonnel) btnPersonnel.className = activeClass;
    renderPersonnelTable();
  } else if (tabName === 'assetRebuildable') {
    const el = document.getElementById('adminTabAssetRebuildable');
    if (el) el.classList.remove('hidden');
    if (btnAsset) btnAsset.className = 'px-4 py-2.5 text-xs sm:text-sm font-bold border-b-2 border-cyan-500 text-cyan-400 flex items-center gap-1.5 transition';
    renderAssetRebuildableUI();
  }
}

// ==========================================
// ۲۲. ماژول بانک اطلاعات تجهیزات و قطعات بازسازی (asset &Rebuildable)
// ==========================================
var DEFAULT_INITIAL_ASSETS = [];

function getUserAssetScope() {
  let user = window.AppState && window.AppState.currentUser;
  if (!user) {
    try {
      const session = sessionStorage.getItem('automation_admin_session');
      if (session) user = JSON.parse(session);
    } catch (e) {}
  }
  const isSuper = isMasterAdmin(user);
  const userSup = user && user.supervision ? user.supervision.trim() : '';
  const userUnit = user && user.unit ? user.unit.trim() : '';

  const isGlobalSup = isSuper || !userSup || userSup === 'همه سرپرستی‌ها' || userSup === 'کل سرپرستی‌ها';
  const isGlobalUnit = isSuper || !userUnit || userUnit === 'همه واحدها' || userUnit === 'کل واحدها' || userUnit === 'همه واحدهای سرپرستی';

  return {
    user,
    isSuper,
    isGlobalSup,
    isGlobalUnit,
    supervision: userSup,
    unit: userUnit
  };
}

function canUserAccessAssetRecord(record, scope) {
  if (!scope) scope = getUserAssetScope();
  if (scope.isSuper) return true;
  if (scope.isGlobalSup && scope.isGlobalUnit) return true;

  if (!scope.isGlobalSup) {
    if (record.supervision && record.supervision !== scope.supervision) return false;
  }
  if (!scope.isGlobalUnit) {
    if (record.unit && record.unit !== scope.unit) return false;
  }
  return true;
}

async function initAssetRebuildables(skipFetch = false) {
  const st = getCloudState();
  let records = (skipFetch && st.assets && st.assets.length > 0)
    ? [...st.assets]
    : await getAllAssetRebuildableRecordsFromDB();
  records = await ensureDefaultAssetRebuildables(records);
  window.AppState.assetRecords = records || [];
  await populateAsettDatalist();
  return window.AppState.assetRecords;
}

function updateAssetScopeUI(scope) {
  const badgeText = document.getElementById('assetUserScopeText');
  const supWrapper = document.getElementById('assetSupFilterWrapper');
  const unitWrapper = document.getElementById('assetUnitFilterWrapper');

  if (badgeText) {
    if (scope.isSuper || (scope.isGlobalSup && scope.isGlobalUnit)) {
      badgeText.innerHTML = '<span class="text-emerald-400 font-black">دسترسی نامحدود سازمانی</span> (رویت و مدیریت کل تجهیزات)';
    } else if (!scope.isGlobalSup && scope.isGlobalUnit) {
      badgeText.innerHTML = `سرپرستی: <strong class="text-amber-300">«${escapeHtml(scope.supervision)}»</strong> (تمامی واحدهای زیرمجموعه)`;
    } else {
      badgeText.innerHTML = `سرپرستی: <strong class="text-amber-300">«${escapeHtml(scope.supervision)}»</strong> | واحد: <strong class="text-cyan-300">«${escapeHtml(scope.unit)}»</strong>`;
    }
  }

  if (supWrapper) {
    if (scope.isGlobalSup) {
      supWrapper.classList.remove('hidden');
      supWrapper.classList.add('flex');
    } else {
      supWrapper.classList.add('hidden');
      supWrapper.classList.remove('flex');
    }
  }

  if (unitWrapper) {
    if (scope.isGlobalUnit) {
      unitWrapper.classList.remove('hidden');
      unitWrapper.classList.add('flex');
    } else {
      unitWrapper.classList.add('hidden');
      unitWrapper.classList.remove('flex');
    }
  }
}

function populateAssetFilterDropdowns(scope) {
  const supSelect = document.getElementById('assetFilterSupervision');
  const unitSelect = document.getElementById('assetFilterUnit');

  if (supSelect && scope.isGlobalSup) {
    const supervisions = getStoredSupervisions();
    let optionsHtml = '<option value="همه">همه سرپرستی‌ها</option>';
    supervisions.forEach(s => {
      const sName = (typeof s === 'object' && s !== null) ? (s.name || s.title || '') : String(s);
      if (sName) {
        optionsHtml += `<option value="${escapeHtml(sName)}">${escapeHtml(sName)}</option>`;
      }
    });
    supSelect.innerHTML = optionsHtml;
  }

  if (unitSelect) {
    let units = [];
    if (scope.isGlobalSup) {
      units = getStoredUnits();
    } else {
      units = getStoredUnits().filter(u => u.supervision === scope.supervision);
    }
    let optionsHtml = '<option value="همه">همه واحدها</option>';
    units.forEach(u => {
      optionsHtml += `<option value="${escapeHtml(u.name)}">${escapeHtml(u.name)}</option>`;
    });
    unitSelect.innerHTML = optionsHtml;
  }
}

function onAssetFilterSupervisionChange() {
  const supSelect = document.getElementById('assetFilterSupervision');
  const unitSelect = document.getElementById('assetFilterUnit');
  if (supSelect && unitSelect) {
    const selectedSup = supSelect.value;
    let units = getStoredUnits();
    if (selectedSup && selectedSup !== 'همه') {
      units = units.filter(u => u.supervision === selectedSup);
    }
    let optionsHtml = '<option value="همه">همه واحدها</option>';
    units.forEach(u => {
      optionsHtml += `<option value="${escapeHtml(u.name)}">${escapeHtml(u.name)}</option>`;
    });
    unitSelect.innerHTML = optionsHtml;
  }
  applyAssetFiltersAndRender();
}

function onAssetFilterUnitChange() {
  applyAssetFiltersAndRender();
}

function onAssetSearchInput(val) {
  window.AppState.assetSearchQuery = val || '';
  const clearBtn = document.getElementById('clearAssetSearchBtn');
  if (clearBtn) {
    if (val && val.trim().length > 0) clearBtn.classList.remove('hidden');
    else clearBtn.classList.add('hidden');
  }
  applyAssetFiltersAndRender();
}

function clearAssetSearch() {
  const input = document.getElementById('assetSearchInput');
  if (input) input.value = '';
  onAssetSearchInput('');
}

async function renderAssetRebuildableUI(skipFetch = false) {
  await initAssetRebuildables(skipFetch);
  const scope = getUserAssetScope();
  updateAssetScopeUI(scope);
  populateAssetFilterDropdowns(scope);
  applyAssetFiltersAndRender();
}

function applyAssetFiltersAndRender() {
  const scope = getUserAssetScope();
  const allRecords = window.AppState.assetRecords || [];

  // ۱. فیلتر امنیتی سطرها بر اساس حوزه کاربر
  let list = allRecords.filter(r => canUserAccessAssetRecord(r, scope));

  // ۲. فیلتر انتخابی سرپرستی
  const supSelect = document.getElementById('assetFilterSupervision');
  if (supSelect && supSelect.value && supSelect.value !== 'همه') {
    list = list.filter(r => r.supervision === supSelect.value);
  }

  // ۳. فیلتر انتخابی واحد
  const unitSelect = document.getElementById('assetFilterUnit');
  if (unitSelect && unitSelect.value && unitSelect.value !== 'همه') {
    list = list.filter(r => r.unit === unitSelect.value);
  }

  // ۴. فیلتر متن جستجو
  const q = (window.AppState.assetSearchQuery || '').trim().toLowerCase();
  if (q) {
    list = list.filter(r => {
      const assetStr = (r.asset || '').toLowerCase();
      const assetShortStr = (r.assetShort || '').toLowerCase();
      const rebStr = (r.rebuildable || '').toLowerCase();
      const descStr = (r.description || '').toLowerCase();
      const supStr = (r.supervision || '').toLowerCase();
      const unitStr = (r.unit || '').toLowerCase();
      return assetStr.includes(q) || assetShortStr.includes(q) || rebStr.includes(q) || descStr.includes(q) || supStr.includes(q) || unitStr.includes(q);
    });
  }

  window.AppState.filteredAssetRecords = list;

  const countEl = document.getElementById('assetRecordsCountText');
  if (countEl) countEl.textContent = list.length.toLocaleString('fa-IR');

  renderAssetRebuildableTable(list, scope);
}

function renderAssetRebuildableTable(list, scope) {
  const tbody = document.getElementById('assetTableBody');
  const paginationInfo = document.getElementById('assetPaginationInfo');
  if (!tbody) return;

  if (list.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="py-12 px-4 text-center">
          <div class="flex flex-col items-center justify-center space-y-3">
            <div class="w-14 h-14 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-500">
              <svg class="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            </div>
            <div class="text-sm font-bold text-slate-300">هیچ رکوردی در بانک اطلاعات تجهیزات یافت نشد</div>
            <p class="text-xs text-slate-500 max-w-sm">برای ثبت تجهیز و قطعات بازسازی جدید از دکمه «افزودن ASETT / Rebuildable» یا بارگذاری فایل اکسل استفاده فرمایید.</p>
            <button type="button" onclick="openAddAssetModal()" class="mt-2 px-3.5 py-1.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/30 rounded-xl text-xs font-bold transition">
              + ثبت اولین رکورد برای این واحد
            </button>
          </div>
        </td>
      </tr>
    `;
    if (paginationInfo) paginationInfo.textContent = '۰ رکورد نمایش داده شده است';
    return;
  }

  // شمارش تعداد قطعات هر ASETT جهت نمایش برچسب رابطه‌ای
  const assetCounts = {};
  list.forEach(r => {
    const k = (r.asset || '').trim();
    assetCounts[k] = (assetCounts[k] || 0) + 1;
  });

  let rowsHtml = '';
  list.forEach((r, idx) => {
    const isUserAllowedToMutate = canUserAccessAssetRecord(r, scope);
    const countForAsset = assetCounts[(r.asset || '').trim()] || 1;

    rowsHtml += `
      <tr class="hover:bg-slate-800/40 transition border-b border-slate-800/50">
        <!-- ۱. شماره ردیف -->
        <td class="py-3 px-3 text-center font-mono font-bold text-slate-400 text-xs">
          ${idx + 1}
        </td>

        <!-- ۲. ASETT -->
        <td class="py-3 px-4 font-extrabold text-slate-100">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-bold font-mono" dir="ltr">${renderFullAssetWithSuffixHtml(r.asset || '---', r.assetShort || '', 'text-slate-100')}</span>
            ${countForAsset > 1 ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-cyan-950/70 text-cyan-300 border border-cyan-800 font-mono" title="این تجهیز دارای ${countForAsset} قطعه بازسازی در لیست می‌باشد">${countForAsset} قطعه</span>` : ''}
          </div>
        </td>

        <!-- ۳. Rebuildable -->
        <td class="py-3 px-4">
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-semibold text-xs">
            <svg class="w-3 h-3 shrink-0 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/></svg>
            <span>${escapeHtml(r.rebuildable || '---')}</span>
          </span>
        </td>

        <!-- ۴. توضیحات -->
        <td class="py-3 px-4 text-slate-300 leading-relaxed text-xs max-w-xs">
          ${r.description ? escapeHtml(r.description) : '<span class="text-slate-600 font-mono">---</span>'}
        </td>

        <!-- ۵. سرپرستی -->
        <td class="py-3 px-4 text-slate-300 text-xs">
          <span class="inline-block px-2 py-0.5 rounded bg-slate-800 text-amber-300 border border-slate-700 text-[11px] font-medium">
            ${escapeHtml(r.supervision || '---')}
          </span>
        </td>

        <!-- ۶. واحد -->
        <td class="py-3 px-4 text-slate-300 text-xs">
          <span class="inline-block px-2 py-0.5 rounded bg-slate-800 text-cyan-300 border border-slate-700 text-[11px] font-medium">
            ${escapeHtml(r.unit || '---')}
          </span>
        </td>

        <!-- عملیات -->
        <td class="py-3 px-3 text-center">
          ${isUserAllowedToMutate ? `
            <div class="inline-flex items-center gap-1">
              <button type="button" onclick="openEditAssetModal('${escapeHtml(String(r.id))}')" class="p-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition" title="ویرایش رکورد">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
              </button>
              <button type="button" onclick="confirmDeleteAssetRecord('${escapeHtml(String(r.id))}')" class="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 transition" title="حذف رکورد">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
              </button>
            </div>
          ` : `
            <span class="text-[10px] text-slate-600 font-mono">فقط خواندنی</span>
          `}
        </td>
      </tr>
    `;
  });

  tbody.innerHTML = rowsHtml;
  if (paginationInfo) {
    paginationInfo.textContent = `نمایش ${list.length.toLocaleString('fa-IR')} رکورد`;
  }
}

// ==========================================
// عملیات افزودن و ویرایش رکورد با پشتیبانی از چند Rebuildable برای هر ASETT
// ==========================================
function openAddAssetModal() {
  const form = document.getElementById('newAssetRebuildableForm');
  if (form) form.reset();

  const scope = getUserAssetScope();
  const supSelect = document.getElementById('newAssetSupervision');
  const unitSelect = document.getElementById('newAssetUnit');
  const lockNote = document.getElementById('newAssetScopeLockNote');
  const lockText = document.getElementById('newAssetScopeLockNoteText');

  // مقداردهی دراپ‌داون سرپرستی
  if (supSelect) {
    const supervisions = getStoredSupervisions();
    let optionsHtml = '';

    if (!scope.isGlobalSup) {
      // قفل شده به سرپرستی کاربر
      optionsHtml = `<option value="${escapeHtml(scope.supervision)}">${escapeHtml(scope.supervision)}</option>`;
      supSelect.innerHTML = optionsHtml;
      supSelect.value = scope.supervision;
      supSelect.disabled = true;
    } else {
      optionsHtml = '<option value="">-- انتخاب سرپرستی --</option>';
      supervisions.forEach(s => {
        const sName = (typeof s === 'object' && s !== null) ? (s.name || s.title || '') : String(s);
        if (sName) {
          optionsHtml += `<option value="${escapeHtml(sName)}">${escapeHtml(sName)}</option>`;
        }
      });
      supSelect.innerHTML = optionsHtml;
      supSelect.disabled = false;
    }
  }

  // مقداردهی دراپ‌داون واحد
  populateNewAssetUnitsDropdown();

  if (lockNote && lockText) {
    if (!scope.isGlobalSup || !scope.isGlobalUnit) {
      lockNote.classList.remove('hidden');
      lockText.textContent = `توجه: با توجه به سطح دسترسی شما، این رکورد در سرپرستی «${scope.supervision}» و واحد «${scope.unit}» ثبت خواهد شد.`;
    } else {
      lockNote.classList.add('hidden');
    }
  }

  // آماده‌سازی بخش اقلام Rebuildable با یک سطر اولیه
  const container = document.getElementById('rebuildablesContainer');
  if (container) {
    container.innerHTML = '';
    addNewRebuildableItemRow('', '');
  }

  openModal('assetAddModal');
}

function onNewAssetSupervisionChange() {
  populateNewAssetUnitsDropdown();
}

function populateNewAssetUnitsDropdown() {
  const scope = getUserAssetScope();
  const supSelect = document.getElementById('newAssetSupervision');
  const unitSelect = document.getElementById('newAssetUnit');
  if (!unitSelect) return;

  const currentSup = (!scope.isGlobalSup && scope.supervision)
    ? scope.supervision
    : (supSelect ? supSelect.value : '');

  let units = getStoredUnits();
  if (currentSup) {
    units = units.filter(u => u.supervision === currentSup);
  }

  if (!scope.isGlobalUnit && scope.unit) {
    unitSelect.innerHTML = `<option value="${escapeHtml(scope.unit)}">${escapeHtml(scope.unit)}</option>`;
    unitSelect.value = scope.unit;
    unitSelect.disabled = true;
  } else {
    let optionsHtml = '<option value="">-- انتخاب واحد سازمانی --</option>';
    units.forEach(u => {
      optionsHtml += `<option value="${escapeHtml(u.name)}">${escapeHtml(u.name)}</option>`;
    });
    unitSelect.innerHTML = optionsHtml;
    unitSelect.disabled = false;
  }
}

function addNewRebuildableItemRow(initialName = '', initialDesc = '') {
  const container = document.getElementById('rebuildablesContainer');
  if (!container) return;

  const rowCount = container.children.length + 1;
  const rowDiv = document.createElement('div');
  rowDiv.className = 'rebuildable-row p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2 relative transition hover:border-slate-700';

  rowDiv.innerHTML = `
    <div class="flex items-center justify-between">
      <span class="text-[11px] font-bold text-cyan-400 flex items-center gap-1.5">
        <span class="w-2 h-2 rounded-full bg-cyan-400"></span>
        <span>Rebuildable شماره <strong class="row-num font-mono">${rowCount}</strong></span>
      </span>
      <button type="button" onclick="removeRebuildableItemRow(this)" class="text-rose-400 hover:text-rose-300 text-xs px-2 py-0.5 rounded hover:bg-rose-950/40 transition">
        حذف سطر ✕
      </button>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      <div>
        <label class="block text-[11px] text-slate-300 mb-1 font-semibold">عنوان یا کد Rebuildable: <span class="text-red-400">*</span></label>
        <input type="text" required value="${escapeHtml(initialName)}" placeholder="عنوان یا کد قطعه بازسازی..." class="rebuildable-name-input w-full bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-3 py-1.5 text-xs text-slate-100 outline-none">
      </div>
      <div>
        <label class="block text-[11px] text-slate-300 mb-1 font-semibold">توضیحات و مشخصات بازسازی:</label>
        <input type="text" value="${escapeHtml(initialDesc)}" placeholder="توضیحات بازسازی (اختیاری)..." class="rebuildable-desc-input w-full bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-3 py-1.5 text-xs text-slate-100 outline-none">
      </div>
    </div>
  `;

  container.appendChild(rowDiv);
  refreshRebuildableRowNumbers();
}

function removeRebuildableItemRow(btn) {
  const container = document.getElementById('rebuildablesContainer');
  if (!container) return;
  const row = btn.closest('.rebuildable-row');
  if (row) {
    if (container.children.length <= 1) {
      showToast('حداقل یک قطعه Rebuildable باید تعریف گردد', 'warning');
      return;
    }
    row.remove();
    refreshRebuildableRowNumbers();
  }
}

function refreshRebuildableRowNumbers() {
  const container = document.getElementById('rebuildablesContainer');
  if (!container) return;
  const rows = container.querySelectorAll('.rebuildable-row');
  rows.forEach((r, idx) => {
    const numEl = r.querySelector('.row-num');
    if (numEl) numEl.textContent = idx + 1;
  });
}

async function handleNewAssetRebuildableSubmit(e) {
  e.preventDefault();
  const scope = getUserAssetScope();

  const supSelect = document.getElementById('newAssetSupervision');
  const unitSelect = document.getElementById('newAssetUnit');
  const assetInput = document.getElementById('newAssetName');

  const supervision = (!scope.isGlobalSup && scope.supervision) ? scope.supervision : (supSelect ? supSelect.value.trim() : '');
  const unit = (!scope.isGlobalUnit && scope.unit) ? scope.unit : (unitSelect ? unitSelect.value.trim() : '');
  const assetName = assetInput ? assetInput.value.trim() : '';

  if (!supervision) {
    showToast('لطفاً سرپرستی را انتخاب فرمایید', 'warning');
    return;
  }
  if (!unit) {
    showToast('لطفاً واحد سازمانی را انتخاب فرمایید', 'warning');
    return;
  }
  if (!assetName) {
    showToast('لطفاً عنوان تجهیز (ASETT) را وارد فرمایید', 'warning');
    return;
  }

  // جمع‌آوری تمامی سطرهای Rebuildable
  const container = document.getElementById('rebuildablesContainer');
  const rows = container ? container.querySelectorAll('.rebuildable-row') : [];
  const recordsToSave = [];

  for (let i = 0; i < rows.length; i++) {
    const nameInput = rows[i].querySelector('.rebuildable-name-input');
    const descInput = rows[i].querySelector('.rebuildable-desc-input');
    const rName = nameInput ? nameInput.value.trim() : '';
    const rDesc = descInput ? descInput.value.trim() : '';

    if (!rName) {
      showToast(`عنوان Rebuildable در سطر ${i + 1} الزامی است`, 'warning');
      if (nameInput) nameInput.focus();
      return;
    }

    recordsToSave.push({
      asset: assetName,
      rebuildable: rName,
      description: rDesc,
      supervision: supervision,
      unit: unit,
      createdAt: new Date().toISOString()
    });
  }

  if (recordsToSave.length === 0) {
    showToast('حداقل یک قطعه Rebuildable باید مشخص شود', 'warning');
    return;
  }

  try {
    await saveMultipleAssetRebuildablesToDB(recordsToSave);
    showToast(`تعداد ${recordsToSave.length} قطعه قابل بازسازی برای تجهیز «${assetName}» روی سرور مرکزی ذخیره شد`, 'success');
    closeModal('assetAddModal');
    await populateAsettDatalist();
    syncRebuildablesForAsett();
    renderAssetRebuildableUI(true);
  } catch (err) {
    console.error('Error saving asset rebuildables:', err);
    showToast('خطا در ذخیره‌سازی قطعات روی سرور مرکزی. دسترسی خود را بررسی نمایید.', 'error');
  }
}

function openEditAssetModal(id) {
  const scope = getUserAssetScope();
  const record = (window.AppState.assetRecords || []).find(r => String(r.id) === String(id));
  if (!record) {
    showToast('رکورد مورد نظر یافت نشد', 'error');
    return;
  }

  if (!canUserAccessAssetRecord(record, scope)) {
    showToast('شما مجاز به ویرایش این رکورد نیستید', 'error');
    return;
  }

  document.getElementById('editAssetId').value = record.id;
  document.getElementById('editAssetName').value = record.asset || '';
  document.getElementById('editAssetRebuildableName').value = record.rebuildable || '';
  document.getElementById('editAssetDescription').value = record.description || '';

  const supSelect = document.getElementById('editAssetSupervision');
  const unitSelect = document.getElementById('editAssetUnit');

  if (supSelect) {
    const supervisions = getStoredSupervisions();
    if (!scope.isGlobalSup) {
      supSelect.innerHTML = `<option value="${escapeHtml(scope.supervision)}">${escapeHtml(scope.supervision)}</option>`;
      supSelect.value = scope.supervision;
      supSelect.disabled = true;
    } else {
      let optionsHtml = '<option value="">-- انتخاب سرپرستی --</option>';
      supervisions.forEach(s => {
        const sName = (typeof s === 'object' && s !== null) ? (s.name || s.title || '') : String(s);
        if (sName) {
          optionsHtml += `<option value="${escapeHtml(sName)}">${escapeHtml(sName)}</option>`;
        }
      });
      supSelect.innerHTML = optionsHtml;
      supSelect.value = record.supervision || '';
      supSelect.disabled = false;
    }
  }

  if (unitSelect) {
    if (!scope.isGlobalUnit) {
      unitSelect.innerHTML = `<option value="${escapeHtml(scope.unit)}">${escapeHtml(scope.unit)}</option>`;
      unitSelect.value = scope.unit;
      unitSelect.disabled = true;
    } else {
      const units = getStoredUnits();
      let optionsHtml = '';
      units.forEach(u => {
        optionsHtml += `<option value="${escapeHtml(u.name)}">${escapeHtml(u.name)}</option>`;
      });
      unitSelect.innerHTML = optionsHtml;
      unitSelect.value = record.unit || '';
      unitSelect.disabled = false;
    }
  }

  openModal('assetEditModal');
}

function onEditAssetSupervisionChange() {
  const supSelect = document.getElementById('editAssetSupervision');
  const unitSelect = document.getElementById('editAssetUnit');
  if (supSelect && unitSelect) {
    const units = getStoredUnits().filter(u => u.supervision === supSelect.value);
    let optionsHtml = '';
    units.forEach(u => {
      optionsHtml += `<option value="${escapeHtml(u.name)}">${escapeHtml(u.name)}</option>`;
    });
    unitSelect.innerHTML = optionsHtml;
  }
}

async function handleEditAssetSubmit(e) {
  e.preventDefault();
  const id = String(document.getElementById('editAssetId').value || '').trim();
  const scope = getUserAssetScope();

  const record = (window.AppState.assetRecords || []).find(r => String(r.id) === id);
  if (!record || !canUserAccessAssetRecord(record, scope)) {
    showToast('شما مجاز به ویرایش این رکورد نیستید', 'error');
    return;
  }

  const supSelect = document.getElementById('editAssetSupervision');
  const unitSelect = document.getElementById('editAssetUnit');

  const newAssetName = document.getElementById('editAssetName').value.trim();
  record.asset = newAssetName;
  if (record.assetShort) {
    const cleanShort = String(record.assetShort).trim();
    if (!cleanShort || !newAssetName.toLowerCase().startsWith(cleanShort.toLowerCase()) || newAssetName.length <= cleanShort.length) {
      record.assetShort = '';
    }
  }
  record.rebuildable = document.getElementById('editAssetRebuildableName').value.trim();
  record.description = document.getElementById('editAssetDescription').value.trim();

  if (scope.isGlobalSup && supSelect) record.supervision = supSelect.value.trim();
  if (scope.isGlobalUnit && unitSelect) record.unit = unitSelect.value.trim();

  try {
    await saveAssetRebuildableRecordToDB(record);
    showToast('رکورد با موفقیت روی سرور مرکزی به‌روزرسانی شد', 'success');
    closeModal('assetEditModal');
    await populateAsettDatalist();
    syncRebuildablesForAsett();
    renderAssetRebuildableUI(true);
  } catch (err) {
    console.error('Error updating asset:', err);
    showToast('خطا در به‌روزرسانی رکورد روی سرور مرکزی', 'error');
  }
}

async function confirmDeleteAssetRecord(id) {
  const scope = getUserAssetScope();
  const targetId = String(id || '').trim();
  const record = (window.AppState.assetRecords || []).find(r => String(r.id) === targetId);
  if (!record) return;

  if (!canUserAccessAssetRecord(record, scope)) {
    showToast('شما فقط مجاز به حذف رکوردهای مربوط به سرپرستی و واحد خود هستید', 'error');
    return;
  }

  const msg = `آیا از حذف قطعه بازسازی «${record.rebuildable}» متعلق به تجهیز «${record.asset}» اطمینان دارید؟`;
  if (!confirm(msg)) return;

  try {
    await deleteAssetRebuildableRecordFromDB(targetId);
    window.AppState.assetRecords = (window.AppState.assetRecords || []).filter(r => String(r.id) !== targetId);
    showToast('رکورد با موفقیت از سرور مرکزی حذف گردید', 'success');
    await populateAsettDatalist();
    syncRebuildablesForAsett();
    applyAssetFiltersAndRender();
  } catch (err) {
    console.error('Error deleting asset:', err);
    showToast('خطا در حذف رکورد از سرور مرکزی', 'error');
  }
}

// ==========================================
// صادر کردن و وارد کردن فایل اکسل (Excel Import / Export)
// ==========================================
function exportAssetRebuildablesToExcel() {
  const list = window.AppState.filteredAssetRecords || [];
  if (list.length === 0) {
    showToast('رکوردی جهت استخراج به اکسل یافت نشد', 'warning');
    return;
  }

  const aoa = [
    ['شماره ردیف', 'ASETT', 'Rebuildable', 'توضیحات', 'سرپرستی', 'واحد']
  ];

  list.forEach((r, idx) => {
    aoa.push([
      idx + 1,
      r.asset || '',
      r.rebuildable || '',
      r.description || '',
      r.supervision || '',
      r.unit || ''
    ]);
  });

  if (typeof XLSX !== 'undefined') {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);

    ws['!cols'] = [
      { wch: 12 }, // شماره ردیف
      { wch: 32 }, // ASETT
      { wch: 32 }, // Rebuildable
      { wch: 50 }, // توضیحات
      { wch: 28 }, // سرپرستی
      { wch: 28 }  // واحد
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Asset_Rebuildables');
    const todayStr = getFormattedJalali().dateNumStr.replace(/\//g, '-');
    XLSX.writeFile(wb, `Asset_Rebuildables_${todayStr}.xlsx`);
    showToast(`فایل اکسل با ${list.length} رکورد با موفقیت ایجاد شد`, 'success');
  } else {
    // خروجی CSV سازگار
    let csv = '\uFEFF' + aoa.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Asset_Rebuildables.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('فایل با موفقیت بارگیری شد', 'success');
  }
}

function downloadAssetExcelTemplate() {
  const scope = getUserAssetScope();
  const sampleSup = (!scope.isGlobalSup && scope.supervision) ? scope.supervision : 'سرپرستی ابزار دقیق و اتوماسیون';
  const sampleUnit = (!scope.isGlobalUnit && scope.unit) ? scope.unit : 'واحد نگهداری و تعمیرات';

  const aoa = [
    ['شماره ردیف', 'ASETT', 'Rebuildable', 'توضیحات', 'سرپرستی', 'واحد'],
    [1, 'کمپرسور اطلس کوپکو GA-75', 'المنت فیلتر هوا', 'سرویس هر ۵۰۰۰ ساعت و تعویض با کیت اورجینال', sampleSup, sampleUnit],
    [2, 'کمپرسور اطلس کوپکو GA-75', 'شیر آنلودر', 'بررسی اورینگ‌ها و فنر داخلی', sampleSup, sampleUnit],
    [3, 'ترانسمیتر فشار Rosemount 3051', 'کپسول دیافراگمی هسلوی', 'کالیبراسیون ۵ نقطه‌ای و تست نشتی', sampleSup, sampleUnit]
  ];

  if (typeof XLSX !== 'undefined') {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 12 }, { wch: 32 }, { wch: 32 }, { wch: 50 }, { wch: 28 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Sample_Template');
    XLSX.writeFile(wb, 'Asset_Rebuildables_Template.xlsx');
    showToast('فایل قالب نمونه اکسل دانلود شد', 'info');
  } else {
    let csv = '\uFEFF' + aoa.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Asset_Rebuildables_Template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
}

async function handleAssetExcelUpload(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const scope = getUserAssetScope();

  try {
    const data = await file.arrayBuffer();
    if (typeof XLSX === 'undefined') {
      showToast('کتابخانه پردازش اکسل بارگذاری نشده است', 'error');
      event.target.value = '';
      return;
    }

    const workbook = XLSX.read(data, { type: 'array', cellHTML: true, cellStyles: true });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

    if (!rows || rows.length < 2) {
      showToast('فایل اکسل خالی است یا فاقد سطر داده می‌باشد', 'warning');
      event.target.value = '';
      return;
    }

    // شناسایی ستون‌ها از سطر نخست
    const headerRow = rows[0].map(h => String(h || '').trim().toLowerCase());
    let idxAsset = -1, idxReb = -1, idxDesc = -1, idxSup = -1, idxUnit = -1;

    headerRow.forEach((col, idx) => {
      if (col.includes('asett') || col.includes('asset') || col.includes('تجهیز')) idxAsset = idx;
      else if (col.includes('rebuid') || col.includes('rebuild') || col.includes('قطعه') || col.includes('بازسازی')) idxReb = idx;
      else if (col.includes('توضیح') || col.includes('شرح') || col.includes('desc') || col.includes('note')) idxDesc = idx;
      else if (col.includes('سرپرست') || col.includes('supervision')) idxSup = idx;
      else if (col.includes('واحد') || col.includes('unit')) idxUnit = idx;
    });

    if (idxAsset === -1 && rows[0].length >= 3) {
      idxAsset = 1;
      idxReb = 2;
      idxDesc = 3;
      idxSup = 4;
      idxUnit = 5;
    }

    const sheetRange = worksheet['!ref'] ? XLSX.utils.decode_range(worksheet['!ref']) : { s: { r: 0, c: 0 } };
    const existingRecords = Array.isArray(window.AppState.assetRecords) ? window.AppState.assetRecords : [];
    const usedExistingIds = new Set();
    const seenBatchKeys = new Set();
    const normKey = (v) => String(v || '').trim().toLowerCase();

    const recordsToImport = [];
    let skippedCount = 0;

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length === 0) continue;

      const cellAddr = (idxAsset >= 0)
        ? XLSX.utils.encode_cell({ r: sheetRange.s.r + i, c: sheetRange.s.c + idxAsset })
        : '';
      const assetCell = cellAddr ? worksheet[cellAddr] : null;
      const extracted = extractAssetFullAndBlackText(assetCell, idxAsset >= 0 ? row[idxAsset] : '');
      const assetName = extracted.fullText;
      const assetShort = extracted.assetShort;

      const rebName = String((idxReb >= 0 ? row[idxReb] : '') || '').trim();
      const desc = idxDesc !== -1 ? String(row[idxDesc] || '').trim() : '';
      let rowSup = idxSup !== -1 ? String(row[idxSup] || '').trim() : '';
      let rowUnit = idxUnit !== -1 ? String(row[idxUnit] || '').trim() : '';

      if (!assetName && !rebName) continue;

      // بررسی سطح دسترسی کاربر
      if (!scope.isGlobalSup) {
        if (rowSup && rowSup !== scope.supervision) {
          skippedCount++;
          continue;
        }
        rowSup = scope.supervision;
      } else if (!rowSup) {
        rowSup = 'سرپرستی ابزار دقیق و اتوماسیون';
      }

      if (!scope.isGlobalUnit) {
        if (rowUnit && rowUnit !== scope.unit) {
          skippedCount++;
          continue;
        }
        rowUnit = scope.unit;
      } else if (!rowUnit) {
        rowUnit = 'واحد عمومی';
      }

      const finalAsset = assetName || 'تجهیز نامشخص';
      const finalReb = rebName || 'قطعه نامشخص';
      const batchKey = `${normKey(finalAsset)}||${normKey(finalReb)}`;
      if (seenBatchKeys.has(batchKey)) continue;
      seenBatchKeys.add(batchKey);

      // جلوگیری از تکرار و ارتقای خودکار رکورد قدیمی هم‌نام در صورت وجود
      let matchedExisting = existingRecords.find((e) =>
        !usedExistingIds.has(String(e.id)) &&
        normKey(e.rebuildable) === normKey(finalReb) &&
        normKey(e.asset) === normKey(finalAsset)
      );
      if (!matchedExisting && assetShort) {
        matchedExisting = existingRecords.find((e) =>
          !usedExistingIds.has(String(e.id)) &&
          normKey(e.rebuildable) === normKey(finalReb) &&
          normKey(e.asset) === normKey(assetShort)
        );
      }

      const itemPayload = {
        asset: finalAsset,
        assetShort: assetShort,
        rebuildable: finalReb,
        description: desc,
        supervision: rowSup,
        unit: rowUnit,
        createdAt: matchedExisting?.createdAt || new Date().toISOString(),
        importedFromExcel: true
      };
      if (matchedExisting && matchedExisting.id) {
        itemPayload.id = String(matchedExisting.id);
        usedExistingIds.add(itemPayload.id);
      }

      recordsToImport.push(itemPayload);
    }

    if (recordsToImport.length === 0) {
      if (skippedCount > 0) {
        showToast(`هیچ رکوردی منطبق با حوزه سرپرستی و واحد شما یافت نشد (${skippedCount} سطر مغایر با دسترسی نادیده گرفته شد)`, 'warning');
      } else {
        showToast('رکوردی جهت واردسازی از اکسل یافت نشد', 'warning');
      }
      event.target.value = '';
      return;
    }

    await saveMultipleAssetRebuildablesToDB(recordsToImport);
    showToast(`تعداد ${recordsToImport.length} رکورد با موفقیت از اکسل وارد گردید` + (skippedCount > 0 ? ` (${skippedCount} سطر خارج از دسترسی فیلتر شد)` : ''), 'success');
    event.target.value = '';
    await populateAsettDatalist();
    syncRebuildablesForAsett();
    renderAssetRebuildableUI();
  } catch (err) {
    console.error('Error importing excel:', err);
    showToast('خطا در پردازش فایل اکسل', 'error');
    event.target.value = '';
  }
}

// صادر کردن تمام توابع عمومی و رویدادها در شیء پنجره مرورگر (window)
window.addSelectedActivity = addSelectedActivity;
window.removeAddedActivity = removeAddedActivity;
window.renderAddedActivitiesList = renderAddedActivitiesList;
window.handleActivityChange = handleActivityChange;
window.handleNewRebuildableInput = handleNewRebuildableInput;
window.applyTransferToWarehouse = applyTransferToWarehouse;
window.applyTransferToElectronicsLab = applyTransferToElectronicsLab;
window.applyTransferToRepairShop = applyTransferToRepairShop;
window.applyTransferPreset = applyTransferPreset;
window.clearWarehouseTransfer = clearWarehouseTransfer;
window.openAssemblyWarehousePicker = openAssemblyWarehousePicker;
window.filterAssemblyWarehouseList = filterAssemblyWarehouseList;
window.onAssemblyWarehouseFilterChange = onAssemblyWarehouseFilterChange;
window.selectAssemblyWarehouseItem = selectAssemblyWarehouseItem;
window.clearAssemblySelection = clearAssemblySelection;
window.openPhotoViewerModal = openPhotoViewerModal;
window.closePhotoViewerModal = closePhotoViewerModal;
window.setPhotoViewerMode = setPhotoViewerMode;
window.zoomInPhotoViewer = zoomInPhotoViewer;
window.zoomOutPhotoViewer = zoomOutPhotoViewer;
window.resetPhotoZoom = resetPhotoZoom;
window.prevPhotoViewerImage = prevPhotoViewerImage;
window.nextPhotoViewerImage = nextPhotoViewerImage;
window.downloadCurrentViewerPhoto = downloadCurrentViewerPhoto;
window.removeSinglePhoto = removeSinglePhoto;
window.removeAllCapturedPhotos = removeAllCapturedPhotos;
window.removeCapturedImage = removeCapturedImage;
window.renderImagePreview = renderImagePreview;
window.addColleague = addColleague;
window.removeColleague = removeColleague;
window.handleColleagueInput = handleColleagueInput;
window.findPersonnelByCode = findPersonnelByCode;
window.renderColleaguesList = renderColleaguesList;
window.clearQrField = clearQrField;
window.handleAsettInput = handleAsettInput;
window.openQrScannerModal = openQrScannerModal;
window.closeQrScannerModal = closeQrScannerModal;
window.handleRebuildableQrCodeDetected = handleRebuildableQrCodeDetected;
window.openModal = openModal;
window.closeModal = closeModal;
window.cancelPwaExit = cancelPwaExit;
window.confirmPwaExit = confirmPwaExit;
window.toggleTheme = toggleTheme;
window.updateGPSLocation = updateGPSLocation;
window.startAutoGPS = startAutoGPS;
window.switchToHomeView = switchToHomeView;
window.syncPendingRecords = syncPendingRecords;
window.exportToExcel = exportToExcel;
window.printReportsAsPDF = printReportsAsPDF;
window.exportFullBackup = exportFullBackup;
window.resetAdminFilters = resetAdminFilters;
window.resetOrgStructureToDefault = resetOrgStructureToDefault;
window.handleAdminLogout = handleAdminLogout;
window.openAdminAccess = openAdminAccess;
window.closeAdminWelcomeBanner = closeAdminWelcomeBanner;
window.showDetailModal = showDetailModal;
window.deleteRecord = deleteRecord;
window.confirmDeleteReport = confirmDeleteReport;
window.deleteAdmin = deleteAdmin;
window.confirmDeleteAdmin = confirmDeleteAdmin;
window.toggleAdminPersonnelAccess = toggleAdminPersonnelAccess;
window.toggleAdminModulePermission = toggleAdminModulePermission;
window.openEditAdminModal = openEditAdminModal;
window.populateEditAdminUnitsDropdown = populateEditAdminUnitsDropdown;
window.onEditAdminSupervisionChange = onEditAdminSupervisionChange;
window.updateEditAdminScopeHint = updateEditAdminScopeHint;
window.handleEditAdminSubmit = handleEditAdminSubmit;
window.updateNewAdminScopeHint = updateNewAdminScopeHint;
window.handleDeleteSupervision = handleDeleteSupervision;
window.handleEditSupervision = handleEditSupervision;
window.handleDeleteUnit = handleDeleteUnit;
window.handleEditUnit = handleEditUnit;
window.openEditUnitModal = openEditUnitModal;
window.handleEditUnitSubmit = handleEditUnitSubmit;
window.getWarehouseAssetIdForUnit = getWarehouseAssetIdForUnit;
window.getWarehouseTransferAccessScope = getWarehouseTransferAccessScope;
window.filterWarehousePickerList = filterWarehousePickerList;
window.selectWarehouseFromPicker = selectWarehouseFromPicker;
window.openWarehousePickerModal = openWarehousePickerModal;
window.showAdminTab = showAdminTab;
window.renderPersonnelTable = renderPersonnelTable;
window.toggleAddPersonnelForm = toggleAddPersonnelForm;
window.handleNewPersonnelSubmit = handleNewPersonnelSubmit;
window.editPersonnelRecord = editPersonnelRecord;
window.confirmDeletePersonnel = confirmDeletePersonnel;
window.confirmResetPersonnelData = confirmResetPersonnelData;
window.onPersonnelSearchInput = onPersonnelSearchInput;
window.clearPersonnelSearch = clearPersonnelSearch;
window.onPersonnelPageSizeChange = onPersonnelPageSizeChange;
window.goToPersonnelPage = goToPersonnelPage;
window.switchInstallTab = switchInstallTab;
window.handlePWAInstallClick = handlePWAInstallClick;
window.triggerDirectInstall = triggerDirectInstall;
window.dismissPWABanner = dismissPWABanner;
// توابع ماژول مدت زمان و کرنومتر
window.toggleStopwatchPanel = toggleStopwatchPanel;
window.openStopwatchModal = openStopwatchModal;
window.closeStopwatchModal = closeStopwatchModal;
window.toggleStopwatchStartPause = toggleStopwatchStartPause;
window.startStopwatch = startStopwatch;
window.pauseStopwatch = pauseStopwatch;
window.resetStopwatch = resetStopwatch;
window.handleStopwatchSet = handleStopwatchSet;
window.syncStopwatchFromFormInputs = syncStopwatchFromFormInputs;
window.syncStopwatchTimeToFormInputs = syncStopwatchTimeToFormInputs;
window.applyStopwatchTimeToForm = applyStopwatchTimeToForm;
window.saveDurationTime = saveDurationTime;
window.updateDurationFormattedDisplay = updateDurationFormattedDisplay;
window.clearDurationInputs = clearDurationInputs;

// توابع ماژول asset &Rebuildable
window.renderAssetRebuildableUI = renderAssetRebuildableUI;
window.openAddAssetModal = openAddAssetModal;
window.onNewAssetSupervisionChange = onNewAssetSupervisionChange;
window.addNewRebuildableItemRow = addNewRebuildableItemRow;
window.removeRebuildableItemRow = removeRebuildableItemRow;
window.handleNewAssetRebuildableSubmit = handleNewAssetRebuildableSubmit;
window.openEditAssetModal = openEditAssetModal;
window.onEditAssetSupervisionChange = onEditAssetSupervisionChange;
window.handleEditAssetSubmit = handleEditAssetSubmit;
window.confirmDeleteAssetRecord = confirmDeleteAssetRecord;
window.exportAssetRebuildablesToExcel = exportAssetRebuildablesToExcel;
window.downloadAssetExcelTemplate = downloadAssetExcelTemplate;
window.handleAssetExcelUpload = handleAssetExcelUpload;
window.onAssetSearchInput = onAssetSearchInput;
window.clearAssetSearch = clearAssetSearch;
window.onAssetFilterSupervisionChange = onAssetFilterSupervisionChange;
window.onAssetFilterUnitChange = onAssetFilterUnitChange;
window.handleRebuildableSelectChange = handleRebuildableSelectChange;
window.clearRebuildableSelection = clearRebuildableSelection;
window.toggleRebuildableDropdown = toggleRebuildableDropdown;
window.selectRebuildableOption = selectRebuildableOption;
window.syncRebuildablesForAsett = syncRebuildablesForAsett;
window.populateAsettDatalist = populateAsettDatalist;
window.DEFAULT_ASSET_REBUILDABLES = DEFAULT_ASSET_REBUILDABLES;
window.ensureDefaultAssetRebuildables = ensureDefaultAssetRebuildables;

// توابع تقویم هجری شمسی و ساعت آنالوگ ماژول گزارش‌ها و کارتابل
window.openPersianCalendarModal = openPersianCalendarModal;
window.closePersianCalendarModal = closePersianCalendarModal;
window.switchCalendarTarget = switchCalendarTarget;
window.navigateCalendarMonth = navigateCalendarMonth;
window.onCalendarSelectChange = onCalendarSelectChange;
window.selectCalendarDay = selectCalendarDay;
window.applyQuickDatePreset = applyQuickDatePreset;
window.confirmPersianCalendarSelection = confirmPersianCalendarSelection;
window.clearDateFilters = clearDateFilters;

window.openAnalogClockModal = openAnalogClockModal;
window.closeAnalogClockModal = closeAnalogClockModal;
window.switchClockTarget = switchClockTarget;
window.setClockSelectionMode = setClockSelectionMode;
window.adjustClockValue = adjustClockValue;
window.applyClockShiftPreset = applyClockShiftPreset;
window.clearClockFilter = clearClockFilter;
window.confirmAnalogClockSelection = confirmAnalogClockSelection;
window.clearTimeFilters = clearTimeFilters;
window.getReportRowData = getReportRowData;
window.getExpandedReportRows = getExpandedReportRows;
window.buildExpandedReportRowsForRecord = buildExpandedReportRowsForRecord;

// مدیریت صفحه درباره سامانه و شناسنامه نرم‌افزار
if (typeof openAboutSystemPage !== 'undefined') {
  window.openAboutSystemPage = openAboutSystemPage;
  window.transitionToAboutContent = transitionToAboutContent;
  window.closeAboutSystemPage = closeAboutSystemPage;
}

// مدیریت نسخه و بروزرسانی اپلیکیشن در حالت نصب‌شده PWA
window.checkAppUpdate = checkAppUpdate;
window.applyAppUpdate = applyAppUpdate;
window.dismissAppUpdate = dismissAppUpdate;
window.APP_VERSION = APP_VERSION;

// توابع ارتباط با پایگاه داده مرکزی کلادفلر (D1)
window.refreshCloudConnection = refreshCloudConnection;
window.handleCloudGoogleSignIn = handleCloudGoogleSignIn;
window.handleCloudGoogleSignOut = handleCloudGoogleSignOut;
window.handleCloudAuthAction = handleCloudAuthAction;
window.copyMyCloudUid = copyMyCloudUid;
window.loginAdminWithVerifiedGoogle = loginAdminWithVerifiedGoogle;
window.showReportSavedBanner = showReportSavedBanner;
window.hideReportSavedBanner = hideReportSavedBanner;
window.updateCloudAuthUI = updateCloudAuthUI;



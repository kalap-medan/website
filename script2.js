import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-functions.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  createUserWithEmailAndPassword, deleteUser, sendPasswordResetEmail,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword, updateProfile,
  setPersistence, browserLocalPersistence, browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js";
import {
  getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection as firestoreCollection, collectionGroup, doc as firestoreDoc, getDoc, getDocFromCache, getDocFromServer, getDocs, getDocsFromServer, onSnapshot, query as firestoreQuery, where,
  orderBy, limit, Timestamp, addDoc as firestoreAddDoc, setDoc as firestoreSetDoc, updateDoc, deleteDoc, runTransaction, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js";


// KONFIGURASI FIREBASE KALAP
// Diambil dari Firebase Console > Project settings > General > Your apps.
// Nilai Web API config memang boleh berada di frontend; jangan pernah memasukkan private key/service account.
const firebaseConfig = {
  apiKey: "AIzaSyAMbYN_Lq-nwX1_Sc75YyzAUZWV2ojRY1Q",
  authDomain: "kalap-63628.firebaseapp.com",
  projectId: "kalap-63628",
  storageBucket: "kalap-63628.firebasestorage.app",
  messagingSenderId: "912640400162",
  appId: "1:912640400162:web:92ce27d35e0ece5531237b",
  measurementId: "G-Y4DQ04YTCH"
};

// Endpoint HTTP menerima stok. Endpoint ini memakai wilayah Cloud Functions
// yang sama dengan fungsi server dan memverifikasi ID token Firebase.
const RECEIVE_STOCK_HTTP_REGION = "asia-southeast2";
const RECEIVE_STOCK_HTTP_URL =
  `https://${RECEIVE_STOCK_HTTP_REGION}-${firebaseConfig.projectId}.cloudfunctions.net/receiveStockHttp`;
const RECEIVE_MANUAL_STOCK_HTTP_URL =
  `https://${RECEIVE_STOCK_HTTP_REGION}-${firebaseConfig.projectId}.cloudfunctions.net/receiveManualStockHttp`;
const EDIT_DAILY_STOCK_MOVEMENT_HTTP_URL =
  `https://${RECEIVE_STOCK_HTTP_REGION}-${firebaseConfig.projectId}.cloudfunctions.net/editDailyStockMovementHttp`;
const CREATE_SALE_HTTP_URL =
  `https://${RECEIVE_STOCK_HTTP_REGION}-${firebaseConfig.projectId}.cloudfunctions.net/createSaleHttp`;

// Perbaikan: jangan membandingkan config dengan nilai project tertentu.
// Konfigurasi yang valid adalah config yang terisi dan bukan placeholder.
const configParts = [firebaseConfig.apiKey, firebaseConfig.authDomain, firebaseConfig.projectId, firebaseConfig.appId];
const isFirebaseConfigured = configParts.every(value =>
  typeof value === "string" && value.trim() && !/^(YOUR_|PASTE_|REPLACE_|CHANGE_ME)/i.test(value.trim())
);

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const IDR = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const DATE_LONG = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const DATE_SHORT = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short" });
const TIME_SHORT = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false });
const ROLE_LABELS = { superadmin: "Admin", spv: "SPV", cashier: "Kasir", partner: "Mitra" };
const ICONS = { dashboard: "◫", transactions: "↗", pos: "▣", stock: "▤", partners: "♧", accounts: "♙", finance: "◉", partnerHome: "⌂", partnerMenu: "▦", partnerSales: "◷", requests: "＋", labels: "▥", closing: "◷", newMenu: "＋" };
const PAYMENT_ICONS = {
  cash: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.8" y="5.4" width="18.4" height="13.2" rx="2.2"/><circle cx="12" cy="12" r="3.1"/><path d="M6.2 9h.01M17.8 15h.01"/></svg>',
  qris: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM19 14h2M19 18v3M14 20h3"/><path d="M5.5 5.5h2v2h-2zM16.5 5.5h2v2h-2zM5.5 16.5h2v2h-2z"/></svg>',
  transfer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 9 9-5 9 5H3zM5 10v8M9.7 10v8M14.3 10v8M19 10v8M3 20h18M2 22h20"/></svg>',
  kalap_operational: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2"/></svg>'
};

const REMEMBER_ME_STORAGE_KEY = "kalap.auth.remember.v1";
function rememberMeEnabled() {
  try { return localStorage.getItem(REMEMBER_ME_STORAGE_KEY) === "true"; }
  catch (_) { return false; }
}
function saveRememberMePreference(enabled) {
  try {
    if (enabled) localStorage.setItem(REMEMBER_ME_STORAGE_KEY, "true");
    else localStorage.removeItem(REMEMBER_ME_STORAGE_KEY);
  } catch (error) {
    console.warn("Preferensi Ingat Saya tidak dapat disimpan di browser:", error);
  }
}

let app, auth, db, functions, deletePartnerAuthUsersCallable, initializeBranchDataCallable, receiveStockCallable;
let authPersistenceReady = Promise.resolve();
let authPersistenceMode = null;
let currentUser = null;
let profile = null;
// Cache only recently server-verified staff profiles. Firestore Rules remain
// the authority on every read/write; this avoids repeating the same profile
// server read for each item in a bulk stock approval.
const liveStaffProfileVerificationCache = new Map();
const LIVE_STAFF_PROFILE_CACHE_MS = 30000;
const DEFAULT_BRANCH_ID = "cabang-1";
const BRANCH_COLORS = ["#DC4545", "#2788D8", "#22A06B", "#9A62D4", "#E59B32", "#199C9C", "#C65F99", "#708090"];
const BRANCH_SCOPED_COLLECTIONS = new Set([
  "menus", "menuArchives", "transactions", "stockMovements", "stockRequests",
  "stockRequestLocks", "cashflows", "partnerSales", "partnerPayouts",
  "dailyClosings", "manualRevenueEntries", "manualCashBookEntries", "labelPrintRequests"
]);
let selectedBranchId = null;
let branches = [];
let branchesLoaded = false;
let branchMenuExpanded = false;
// Login Superadmin tidak boleh bergantung pada keberhasilan migrasi data cabang.
let branchMigrationStatus = "idle";
let branchMigrationError = null;
let branchMigrationPromise = null;
let branchMigrationMarkerCheckPromise = null;
let branchMigrationVerifiedUid = "";
let activePage = "dashboard";

function effectiveBranchId() {
  if (profile?.role === "superadmin") return selectedBranchId || null;
  if (["spv", "cashier"].includes(profile?.role)) return String(profile.branchId || "") || null;
  return null;
}
function branchQueryForBranch(collectionName, branchId, ...constraints) {
  const ref = firestoreCollection(db, collectionName);
  const scopedBranchId = String(branchId || "").trim();
  if (BRANCH_SCOPED_COLLECTIONS.has(String(collectionName)) && scopedBranchId) {
    return firestoreQuery(ref, where("branchId", "==", scopedBranchId), ...constraints);
  }
  return firestoreQuery(ref, ...constraints);
}
function branchQuery(collectionName, ...constraints) {
  return branchQueryForBranch(collectionName, effectiveBranchId(), ...constraints);
}
function branchClosingId(dateKey, branchId = effectiveBranchId()) {
  const key = String(dateKey || "");
  if (!branchId || branchId === DEFAULT_BRANCH_ID) return key;
  return `${branchId}__${key}`;
}
function remapBranchPathSegments(segments) {
  const next = [...segments];
  if (next[0] === "dailyClosings" && next.length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(String(next[1] || ""))) {
    next[1] = branchClosingId(next[1]);
  }
  return next;
}
function collection(dbRef, ...segments) {
  return firestoreCollection(dbRef, ...remapBranchPathSegments(segments));
}
function doc(dbOrRef, ...segments) {
  if (!segments.length) return firestoreDoc(dbOrRef);
  return firestoreDoc(dbOrRef, ...remapBranchPathSegments(segments));
}
function branchScopedRefPath(ref) {
  const path = String(ref?.path || "");
  const parts = path.split("/");
  return parts.length === 2 && BRANCH_SCOPED_COLLECTIONS.has(parts[0]);
}
function branchPayloadForRef(ref, payload) {
  if (!payload || typeof payload !== "object" || !branchScopedRefPath(ref)) return payload;
  const activeBranchId = effectiveBranchId();
  // Superadmin pusat boleh menjalankan tugas lintas cabang dengan branchId eksplisit
  // (misalnya closing semua cabang). Role lain tidak boleh memilih branchId sendiri.
  const branchId = profile?.role === "superadmin"
    ? String(payload.branchId || activeBranchId || "").trim()
    : String(activeBranchId || "").trim();
  if (profile?.role === "superadmin" && !branchId) {
    // Transfer Mitra masih menjadi proses pusat sampai pemisahan Mitra dibahas pada tahap berikutnya.
    if (String(ref.path || "").split("/")[0] === "partnerPayouts") return payload;
    throw new Error("Pilih cabang terlebih dahulu sebelum menyimpan data operasional cabang.");
  }
  if (!branchId) return payload;
  if (profile?.role !== "superadmin" && payload.branchId && String(payload.branchId) !== branchId) {
    throw new Error("Akun ini tidak dapat menulis data ke cabang lain.");
  }
  return { ...payload, branchId };
}
function addDoc(ref, payload, ...options) {
  return firestoreAddDoc(ref, branchPayloadForRef(ref, payload), ...options);
}
function setDoc(ref, payload, ...options) {
  return firestoreSetDoc(ref, branchPayloadForRef(ref, payload), ...options);
}
function setBranchTransaction(tx, ref, payload, ...options) {
  return tx.set(ref, branchPayloadForRef(ref, payload), ...options);
}
function setBranchBatch(batch, ref, payload, ...options) {
  return batch.set(ref, branchPayloadForRef(ref, payload), ...options);
}
function selectedBranch() {
  return branches.find(item => item.id === selectedBranchId) || null;
}
function requireBranchWorkspace() {
  const branchId = effectiveBranchId();
  if (!branchId) throw new Error("Pilih salah satu cabang terlebih dahulu.");
  return branchId;
}

let monthKey = jakartaMonthKey(new Date());
let historyDate = jakartaDateKey(new Date());
let historySearchQuery = "";
let historyCurrentPage = 1;
const historyPageSize = 10;
let lastPartnerStickerStatusSignature = "";
let partnerStickerStatusExpiryTimeout = null;
let dashboardRenderFrameQueued = false;
let dashboardFrom = (() => { const d = new Date(); d.setDate(d.getDate() - 29); return jakartaDateKey(d); })();
let dashboardTo = jakartaDateKey(new Date());
let dashboardDateKey = jakartaDateKey(new Date());
let financeFromDate = jakartaDateKey(new Date());
let financeToDate = jakartaDateKey(new Date());
let financeChartFromDate = dashboardFrom;
let financeChartToDate = dashboardTo;
let financeChartRangeCustomized = false;
let financeBookMonth = jakartaMonthKey(new Date());
let manualCashBookEntries = [];
let financeManualRevenueLoading = false;
let financeBranchChartMetric = "omzet";
let manualCashBookLoading = false;
let manualCashBookError = "";
let manualCashBookUnsubscribers = [];
let manualCashBookFormDate = jakartaDateKey(new Date());
let manualCashBookEditingId = "";
let partnerTransferDate = jakartaDateKey(new Date());
let chartDays = 31;
let selectedClosingDateKey = jakartaDateKey(new Date());
let closingHistoryPage = 1;
let closingSummaryPage = 1;
let closingSearchQuery = "";
let closingHistorySearchQuery = "";
let requestSearchQuery = "";
let requestCurrentPage = 1;
let requestSelectAll = false;
let requestBulkApprovalRunning = false;
let activeStockApprovalIds = new Set();
let requestBulkCandidateIds = [];
let menuListSearchQuery = "";
let menuStatusFilter = "all";
let menuListCurrentPage = 1;
let partnerListSearchQuery = "";
let partnerListCurrentPage = 1;
let partnerStockRequestCurrentPage = 1;
const partnerStockRequestPageSize = 10;
let partnerStickerCurrentPage = 1;
const partnerStickerPageSize = 10;
let accountsSearchQuery = "";
let accountsCurrentPage = 1;
const accountsPageSize = 7;
let labelSearchQuery = "";
let labelSearchCurrentPage = 1;
const labelSearchPageSize = 12;
let labelSelections = [];
let lastDataErrorKey = "";
let lastDataErrorAt = 0;
let destructiveMutationStartedAt = 0;
function beginDestructiveMutation() { destructiveMutationStartedAt = Date.now(); }
const directoryPageSize = 12;
const closingPageSize = 10;
let closingSummariesUnsubscriber = null;
let closingSummariesPendingKey = "";
let partnerClosingUnsubscriber = null;
let todayClosingUnsubscriber = null;
let posSearchQuery = "";
let posCurrentPage = 1;
let posTransactionSearchQuery = "";
const posPageSize = 12;
let cart = new Map();
let chartInstances = [];
let unsubscribers = [];
let pageScopedUnsubscribers = [];
let pageSubscriptionKey = "";
let stockRequestsPageUnsubscriber = null;
let requestPageMenuDetailsCache = new Map();
let requestPageMenuDetailsLoadToken = 0;
let requestPageMenusPartial = false;
let requestMenuCatalogFullPromise = null;
let closingSummariesDateKey = "";
let dailyClosingHistoryUnsubscriber = null;
let menusLoaded = false;
let partnersLoaded = false;
let usersLoaded = false;
let menusDataFromDailyCache = false;
let partnersDataFromDailyCache = false;
let usersDataFromDailyCache = false;
let dailyCacheDatabasePromise = null;
let dailyCacheWarningShown = false;
let pendingStockRequestsLoaded = false;
let pendingLabelPrintRequestsLoaded = false;
let monthUnsubscribers = [];
let dashboardUnsubscribers = [];
let dashboardTodayUnsubscribers = [];
let transferUnsubscribers = [];
let financeUnsubscribers = [];
let store = {
  menus: [], partners: [], users: [], transactions: [], cashflows: [], movements: [],
  dashboardTransactions: [], dashboardCashflows: [], dashboardMovements: [], dashboardManualRevenue: [],
  dashboardTodayTransactions: [], dashboardTodayMovements: [], dashboardTodayCashflows: [], dashboardTodayManualRevenue: [], financeTransactions: [], financeCashflows: [], financeManualRevenue: [], financePartnerSales: [],
  transferSales: [], partnerPayouts: [], partnerSales: [], stockRequests: [], pendingStockRequests: [], labelPrintRequests: [], pendingLabelPrintRequests: [], dailyStockMovements: [], partnerManagementTodayMovements: [],
  dailyClosings: [], closingSummaries: [], partnerDailySummary: null, todayClosing: null
};
let stockDailyUnsubscriber = null;
let partnerManagementTodayUnsubscriber = null;
let partnerManagementTodayDateKey = "";
let stockDailyDateKey = jakartaDateKey(new Date());
let stockDailySearchQuery = "";
let stockDailyCurrentPage = 1;
const stockDailyPageSize = 15;
const stockRolloverCompletedKeys = new Set();
const stockRolloverPromises = new Map();
let stockRequestExpiryDayKey = "";
let stockRequestExpiryPromise = null;
let busy = false;

function jakartaDateKey(date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = type => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function jakartaMonthKey(date) { return jakartaDateKey(date).slice(0, 7); }
// Cache harian mengikuti periode operasional WIB: pukul 03.00 sampai 02.59.59.
// Ini hanya untuk masa berlaku cache; tanggal bisnis transaksi tetap memakai aturan lama.
function jakartaCachePeriodKey(date = new Date()) {
  return jakartaDateKey(new Date(date.getTime() - 3 * 60 * 60 * 1000));
}
function jakartaCachePeriodStart(date = new Date()) {
  return new Date(`${jakartaCachePeriodKey(date)}T03:00:00.000+07:00`);
}
function previousJakartaMonthKey(date = new Date()) {
  const [year, month] = jakartaMonthKey(date).split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
}
function dateFromKey(key, end = false) { return new Date(`${key}T${end ? "23:59:59.999" : "00:00:00.000"}+07:00`); }
function monthBounds(key) {
  const [year, month] = key.split("-").map(Number);
  return { start: new Date(`${key}-01T00:00:00+07:00`), end: new Date(`${year}-${String(month + 1 > 12 ? 1 : month + 1).padStart(2, "0")}-01T00:00:00+07:00`).setFullYear(month === 12 ? year + 1 : year) };
}
function monthRange(key) {
  const [year, month] = key.split("-").map(Number);
  const start = new Date(`${key}-01T00:00:00+07:00`);
  const end = new Date(`${month === 12 ? year + 1 : year}-${String(month === 12 ? 1 : month + 1).padStart(2, "0")}-01T00:00:00+07:00`);
  return { start, end };
}
function asDate(value) {
  if (!value) return null;
  if (value.toDate) return value.toDate();
  if (value instanceof Date) return value;
  return new Date(value);
}
function dayKeyFromTimestamp(value) { const date = asDate(value); return date ? jakartaDateKey(date) : ""; }
function transactionBusinessDate(row) {
  const key = String(row?.businessDate || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : dayKeyFromTimestamp(row?.createdAt);
}
function movementBusinessDate(row) {
  const key = String(row?.businessDate || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : dayKeyFromTimestamp(row?.createdAt);
}
// Jangan bawa catatan hari lama ke ringkasan hanya karena businessDate pernah salah tersimpan.
// Pengecualian: jadwal stok memang boleh dibuat sebelum tanggal bisnisnya dimulai.
function movementBelongsToBusinessDate(row, dateKey) {
  if (movementBusinessDate(row) !== dateKey) return false;
  if (row?.scheduledForFuture === true) return true;
  const createdAt = asDate(row?.createdAt);
  if (!createdAt || Number.isNaN(createdAt.getTime())) return true;
  const start = dateFromKey(dateKey);
  const end = new Date(start.getTime() + 86400000);
  return createdAt.getTime() >= start.getTime() && createdAt.getTime() < end.getTime();
}
// Data menu lama kadang belum memiliki partnerId, tetapi masih menyimpan partnerName.
// Menu seperti ini tetap harus memakai saldo harian agar stok kemarin tidak terbawa.
function isPartnerStockMenu(menu) {
  if (!menu) return false;
  if (String(menu.partnerId || "").trim()) return true;
  const partnerName = String(menu.partnerName || "").trim();
  return Boolean(partnerName && !["—", "-", "–", "N/A"].includes(partnerName));
}
function effectiveMovementQty(row) {
  const value = row?.editedQty !== undefined && row?.editedQty !== null ? row.editedQty : row?.qty;
  return Math.max(0, Number(value || 0));
}
function movementStockDelta(row) {
  if (!row || row.voided === true) return 0;
  // Rekonstruksi saldo memakai qty asli + movement koreksi audit.
  // editedQty hanya untuk tampilan/ringkasan; perubahan edit sudah dicatat sebagai adjustment.
  if (row.type === "in") return Math.max(0, Number(row.qty || 0));
  if (row.type === "sale") return -Math.max(0, Number(row.qty || 0));
  if (row.type === "sale_cancel") return Math.max(0, Number(row.qty || 0));
  if (["adjustment", "reset"].includes(String(row.type || ""))) return Number(row.adjustmentDelta || 0);
  return 0;
}
function isBusinessDayLocked(dateKey = jakartaDateKey(new Date())) {
  const today = store.todayClosing;
  const closingId = branchClosingId(dateKey);
  if ((today?.id === dateKey || today?.id === closingId) && ["closing", "closed", "reopening"].includes(String(today.status || ""))) return true;
  if (store.dailyClosings.some(row => (row.id === dateKey || row.id === closingId || row.dateKey === dateKey) && ["closing", "closed", "reopening"].includes(String(row.status || "")))) return true;
  return store.partnerDailySummary?.dateKey === dateKey && store.partnerDailySummary?.status === "closed";
}
function menuStockForDate(menu, dateKey = jakartaDateKey(new Date()), respectClosing = true) {
  if (!menu) return 0;
  const stock = Math.max(0, Number(menu.stock || 0));
  if (!isPartnerStockMenu(menu)) return stock;
  if (respectClosing && isBusinessDayLocked(dateKey)) return 0;
  return String(menu.stockBusinessDate || "") === String(dateKey) ? stock : 0;
}

// Persediaan produk Mitra adalah saldo harian, bukan saldo yang dibawa antarhari.
// Pada pemasangan pertama, stok yang benar-benar masuk hari ini tetap dipertahankan.
async function rolloverPartnerStocksForDate(dateKey = jakartaDateKey(new Date()), branchIdOverride = effectiveBranchId(), options = {}) {
  const { allowOwnClosingLock = false } = options;
  if (!db || !profile || !["superadmin", "spv"].includes(profile.role)) return { reset: 0, currentDayStock: 0 };
  const branchId = String(branchIdOverride || "").trim();
  if (!branchId) throw new Error("Cabang harus ditentukan sebelum saldo stok dipersiapkan.");
  const rolloverKey = `${branchId}:${dateKey}`;
  if (stockRolloverCompletedKeys.has(rolloverKey)) return { reset: 0, currentDayStock: 0 };
  if (stockRolloverPromises.has(rolloverKey)) return stockRolloverPromises.get(rolloverKey);
  const rolloverPromise = (async () => {
    let rolloverPhase = "membaca status closing harian";
    try {
    // Jangan membangun ulang saldo jika tanggal cabang ini sudah masuk proses closing.
    const closingId = branchClosingId(dateKey, branchId);
    const closingSnap = await getDocFromServer(firestoreDoc(db, "dailyClosings", closingId));
    const closingStatus = closingSnap.exists() ? String(closingSnap.data().status || "") : "open";
    if (closingStatus === "closed" || closingStatus === "reopening" || (closingStatus === "closing" && !allowOwnClosingLock)) {
      stockRolloverCompletedKeys.add(rolloverKey);
      return { reset: 0, currentDayStock: 0, locked: true };
    }
    rolloverPhase = "membaca daftar menu";
    const start = dateFromKey(dateKey);
    const end = new Date(start.getTime() + 86400000);
    const menusQuery = branchQueryForBranch("menus", branchId, orderBy("name", "asc"), limit(3000));
    const todayMovementsQuery = branchQueryForBranch("stockMovements", branchId,
      where("createdAt", ">=", Timestamp.fromDate(start)),
      where("createdAt", "<", Timestamp.fromDate(end)), limit(10000));
    const businessDateMovementsQuery = branchQueryForBranch("stockMovements", branchId,
      where("businessDate", "==", dateKey), limit(10000));
    rolloverPhase = "membaca catatan pergerakan stok";
    const canUseCurrentMenuCache = String(effectiveBranchId() || "") === branchId && menusLoaded;
    const [menuDocs, movementSnaps] = await Promise.all([
      canUseCurrentMenuCache
        ? Promise.resolve(store.menus.map(menu => ({ id: menu.id, data: () => menu, ref: firestoreDoc(db, "menus", menu.id) })))
        : getDocsFromServer(menusQuery).then(snap => snap.docs),
      Promise.all([getDocsFromServer(todayMovementsQuery), getDocsFromServer(businessDateMovementsQuery)])
    ]);
    // Gabungkan catatan yang dibuat hari ini dan stok yang dijadwalkan sebelumnya untuk tanggal bisnis yang sama.
    const movementDocs = new Map();
    movementSnaps.forEach(snap => snap.docs.forEach(item => movementDocs.set(item.id, item)));
    const todayNetByMenu = new Map();
    for (const movementSnapItem of movementDocs.values()) {
      const movement = movementSnapItem.data();
      // Hanya pergerakan yang benar-benar tercatat pada hari target atau jadwal
      // yang memang ditujukan ke hari target yang masuk saldo pembukaan.
      if (!movementBelongsToBusinessDate(movement, dateKey)) continue;
      const menuId = String(movement.menuId || "");
      if (!menuId) continue;
      const delta = movementStockDelta(movement);
      if (Number.isSafeInteger(delta)) todayNetByMenu.set(menuId, (todayNetByMenu.get(menuId) || 0) + delta);
    }
    const updates = [];
    let reset = 0, currentDayStock = 0;
    for (const snap of menuDocs) {
      const menu = snap.data();
      if (!isPartnerStockMenu(menu)) continue;
      const oldStock = Math.max(0, Number(menu.stock || 0));
      const todayStock = Math.max(0, Number(todayNetByMenu.get(snap.id) || 0));
      const alreadyAligned = String(menu.stockBusinessDate || "") === dateKey && oldStock === todayStock;
      currentDayStock += todayStock;
      // Jangan hanya memeriksa tanggal: data lama bisa bertanggal hari ini tetapi
      // jumlahnya masih membawa saldo kemarin. Cocokkan juga dengan buku pergerakan.
      if (alreadyAligned) continue;
      updates.push({ ref: snap.ref, data: { stock: todayStock, stockBusinessDate: dateKey, updatedAt: serverTimestamp() } });
      if (oldStock !== todayStock) reset += 1;
    }
    // Security Rules membaca profil aktif saat setiap dokumen diperbarui. Batch besar
    // dapat melampaui batas document-access-call Firestore (20 untuk atomic batch),
    // sehingga gunakan kelompok kecil yang tetap atomik.
    const rolloverBatchSize = 8;
    for (let i = 0; i < updates.length; i += rolloverBatchSize) {
      rolloverPhase = `memperbarui saldo menu (kelompok ${Math.floor(i / rolloverBatchSize) + 1})`;
      const batch = writeBatch(db);
      updates.slice(i, i + rolloverBatchSize).forEach(item => batch.update(item.ref, item.data));
      await batch.commit();
    }
    stockRolloverCompletedKeys.add(rolloverKey);
    return { reset, currentDayStock };
    } catch (error) {
      try { error.kalapRolloverPhase = rolloverPhase; } catch (_) {}
      throw error;
    }
  })().finally(() => { stockRolloverPromises.delete(rolloverKey); });
  stockRolloverPromises.set(rolloverKey, rolloverPromise);
  return rolloverPromise;
}

// Pengajuan dari tanggal sebelumnya tidak lagi menjadi notifikasi atau mengunci menu baru.
// Catatannya tetap tersimpan dan dapat dilihat saat tanggal historis dipilih.
async function expireStaleStockRequestsForDate(dateKey = jakartaDateKey(new Date()), candidates = null) {
  if (!db || !profile || !["superadmin", "spv"].includes(profile.role)) return 0;
  if (stockRequestExpiryDayKey === dateKey) return 0;
  if (stockRequestExpiryPromise) return stockRequestExpiryPromise;
  stockRequestExpiryPromise = (async () => {
    let activeRows = Array.isArray(candidates) ? candidates : null;
    if (!activeRows && pendingStockRequestsLoaded) activeRows = store.pendingStockRequests;
    if (!activeRows) {
      // Fallback is restricted to open requests; do not scan the full history.
      const activeSnap = await getDocsFromServer(branchQuery(
        "stockRequests", where("status", "in", ["pending", "revised"]), limit(2000)
      ));
      activeRows = activeSnap.docs.map(item => ({ id: item.id, ...item.data() }));
    }
    const stale = activeRows.filter(row => {
      return ["pending", "revised"].includes(String(row.status || "pending").toLowerCase())
        && String(row.businessDate || dayKeyFromTimestamp(row.createdAt)) < dateKey;
    });
    let expired = 0;
    for (const item of stale) {
      await runTransaction(db, async tx => {
        const requestRef = doc(db, "stockRequests", item.id);
        const current = await tx.get(requestRef);
        if (!current.exists()) return;
        const row = current.data();
        if (!["pending", "revised"].includes(String(row.status || "pending").toLowerCase())
          || String(row.businessDate || dayKeyFromTimestamp(row.createdAt)) >= dateKey) return;
        const menuId = String(row.menuId || "");
        const lockRef = menuId ? doc(db, "stockRequestLocks", menuId) : null;
        const lockSnap = lockRef ? await tx.get(lockRef) : null;
        const now = serverTimestamp();
        tx.update(requestRef, {
          status: "expired", expiredAt: now, expiredBy: profile.uid,
          expiredByName: profile.displayName || profile.email || "Admin", expiredForBusinessDate: dateKey
        });
        if (lockSnap?.exists() && lockSnap.data().requestId === item.id) tx.delete(lockRef);
        expired += 1;
      });
    }
    stockRequestExpiryDayKey = dateKey;
    updateRequestNavBadge();
    renderIfPage("requests", "dashboard");
    return expired;
  })().finally(() => { stockRequestExpiryPromise = null; });
  return stockRequestExpiryPromise;
}
function money(value) { return IDR.format(Number(value || 0)); }
function moneyDigits(value) { return String(value ?? "").replace(/\D/g, ""); }
function parseMoneyInput(value) { const digits = moneyDigits(value); return digits ? Number(digits) : 0; }
function formatMoneyInput(value) { const digits = moneyDigits(value); return digits ? new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Number(digits)) : ""; }
function initMoneyInputs(root = document) {
  $$('[data-money-input]', root).forEach(input => {
    input.value = formatMoneyInput(input.value);
    if (input.dataset.moneyReady === "true") return;
    input.dataset.moneyReady = "true";
    input.addEventListener("input", () => {
      const caret = input.selectionStart ?? input.value.length;
      const digitsBeforeCaret = moneyDigits(input.value.slice(0, caret)).length;
      const formatted = formatMoneyInput(input.value);
      input.value = formatted;
      let nextCaret = 0, seenDigits = 0;
      while (nextCaret < formatted.length && seenDigits < digitsBeforeCaret) {
        if (/\d/.test(formatted[nextCaret])) seenDigits += 1;
        nextCaret += 1;
      }
      try { input.setSelectionRange(nextCaret, nextCaret); } catch (_) {}
    });
  });
}
function integer(value) { return new Intl.NumberFormat("id-ID").format(Number(value || 0)); }
function paymentMethodLabel(value) {
  return ({ cash: "TUNAI", qris: "QRIS", transfer: "TRANSFER", kalap_operational: "OPERASIONAL" })[String(value || "").toLowerCase()] || String(value || "—").toUpperCase();
}
function operationalCategoryLabel(value) {
  const text = String(value || "Pengeluaran");
  return /^(?:beban\s+)?operasional\s*-\s*penjualan$/i.test(text) ? "Operasional" : text;
}
function operationalNoteLabel(value) {
  return String(value || "").replace(/\s+ditanggung\s+KALAP$/i, "");
}
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}
function formatDate(value, options = { day: "numeric", month: "short", year: "numeric" }) {
  const date = asDate(value);
  return date ? new Intl.DateTimeFormat("id-ID", { ...options, timeZone: "Asia/Jakarta" }).format(date) : "—";
}
function formatTime(value) { const date = asDate(value); return date ? TIME_SHORT.format(date) : "—"; }
function toast(message, type = "") {
  const region = $("#toast-region");
  if (!region) return;
  const item = document.createElement("div");
  item.className = `toast ${type}`;
  item.textContent = message;
  region.append(item);
  setTimeout(() => item.remove(), 4200);
}


function kalapAlert(message, title = "Informasi") {
  const root = $("#modal-root");
  if (!root) return;
  const previousFocus = document.activeElement;
  root.innerHTML = `<div class="modal-backdrop kalap-confirm-backdrop" data-kalap-alert-backdrop>
    <section class="modal kalap-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="kalap-alert-title" aria-describedby="kalap-alert-message">
      <div class="kalap-dialog-brand"><span class="kalap-dialog-mark">K.</span><span class="kalap-dialog-brand-copy"><strong>KALAP</strong><small>MANAGEMENT SYSTEM</small></span></div>
      <h2 class="kalap-confirm-title" id="kalap-alert-title"></h2>
      <p class="kalap-confirm-message" id="kalap-alert-message"></p>
      <div class="kalap-confirm-actions"><button type="button" class="btn btn-primary" data-kalap-alert-ok>Mengerti</button></div>
    </section>
  </div>`;
  $("#kalap-alert-title", root).textContent = String(title || "Informasi");
  $("#kalap-alert-message", root).textContent = String(message || "");
  const finish = () => {
    root.innerHTML = "";
    if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
  };
  $("[data-kalap-alert-ok]", root).addEventListener("click", finish);
  $("[data-kalap-alert-backdrop]", root).addEventListener("click", event => {
    if (event.target === event.currentTarget) finish();
  });
  $("[data-kalap-alert-ok]", root).focus();
}

// Dialog konfirmasi bermerek KALAP, menggantikan dialog konfirmasi bawaan browser.
function kalapConfirm(message, options = {}) {
  const {
    title = "Konfirmasi tindakan",
    confirmText = "Lanjutkan",
    cancelText = "Batal",
    danger = false
  } = options;
  const root = $("#modal-root");
  if (!root) return Promise.resolve(false);
  return new Promise(resolve => {
    const previousFocus = document.activeElement;
    root.innerHTML = `<div class="modal-backdrop kalap-confirm-backdrop" data-kalap-confirm-backdrop>
      <section class="modal kalap-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="kalap-confirm-title" aria-describedby="kalap-confirm-message">
        <div class="kalap-dialog-brand"><span class="kalap-dialog-mark">K.</span><span class="kalap-dialog-brand-copy"><strong>KALAP</strong><small>MANAGEMENT SYSTEM</small></span></div>
        <h2 class="kalap-confirm-title" id="kalap-confirm-title"></h2>
        <p class="kalap-confirm-message" id="kalap-confirm-message"></p>
        <div class="kalap-confirm-actions">
          <button type="button" class="btn btn-light" data-kalap-confirm-cancel></button>
          <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" data-kalap-confirm-ok></button>
        </div>
      </section>
    </div>`;
    const titleNode = $("#kalap-confirm-title", root);
    const messageNode = $("#kalap-confirm-message", root);
    const cancelButton = $("[data-kalap-confirm-cancel]", root);
    const okButton = $("[data-kalap-confirm-ok]", root);
    titleNode.textContent = title;
    messageNode.textContent = String(message ?? "");
    cancelButton.textContent = cancelText;
    okButton.textContent = confirmText;
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      root.innerHTML = "";
      if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
      resolve(value);
    };
    const onKeyDown = event => {
      if (event.key === "Escape") { event.preventDefault(); finish(false); }
      if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); finish(true); }
    };
    cancelButton.addEventListener("click", () => finish(false));
    okButton.addEventListener("click", () => finish(true));
    root.querySelector("[data-kalap-confirm-backdrop]").addEventListener("click", event => {
      if (event.target === event.currentTarget) finish(false);
    });
    document.addEventListener("keydown", onKeyDown);
    okButton.focus();
  });
}
function confirmFullSystemReset() {
  const root = $("#modal-root");
  if (!root) return Promise.resolve(false);
  return new Promise(resolve => {
    const previousFocus = document.activeElement;
    root.innerHTML = `<div class="modal-backdrop" data-full-reset-backdrop>
      <section class="modal" role="alertdialog" aria-modal="true" aria-labelledby="full-reset-title" style="width:min(620px,calc(100vw - 28px));max-height:90vh;overflow:auto">
        <div class="modal-head"><div><h2 id="full-reset-title">Reset seluruh sistem</h2><p class="muted">Tindakan permanen dan tidak dapat dibatalkan</p></div><button type="button" class="modal-close" data-full-reset-cancel aria-label="Tutup">×</button></div>
        <div style="padding:0 2px 14px;line-height:1.7">
          <p><strong>Data operasional yang akan dihapus:</strong> transaksi, catatan keuangan, penjualan mitra, seluruh pergerakan stok, pengajuan stok dan kuncinya, pembayaran mitra, data closing, serta ringkasan closing.</p>
          <p><strong>Saldo stok semua menu akan diatur menjadi 0.</strong> Nama menu, harga, kode QR/barcode, status menu, data mitra, rekening mitra, dan akun login pengguna tidak dihapus. Arsip menu dan mitra juga tetap dipertahankan.</p>
          <p class="status inactive" style="display:block;white-space:normal;margin:12px 0">Pastikan semua kasir dan mitra berhenti melakukan input selama proses reset. Jangan tutup halaman sampai proses selesai.</p>
          <label class="field-label" for="full-reset-confirm-word">Ketik <strong>RESET SEMUA</strong> untuk mengaktifkan tombol</label>
          <input id="full-reset-confirm-word" type="text" autocomplete="off" spellcheck="false" placeholder="Ketik RESET SEMUA">
        </div>
        <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;padding-top:14px;border-top:1px solid var(--line)">
          <button type="button" class="btn btn-light" data-full-reset-cancel>Batal</button>
          <button type="button" class="btn btn-danger" data-full-reset-confirm disabled>Reset sekarang</button>
        </div>
      </section>
    </div>`;
    const input = $("#full-reset-confirm-word", root);
    const confirmButton = $("[data-full-reset-confirm]", root);
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      root.innerHTML = "";
      if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
      resolve(value);
    };
    const isConfirmed = () => input.value.trim().toUpperCase() === "RESET SEMUA";
    const onKeyDown = event => {
      if (event.key === "Escape") { event.preventDefault(); finish(false); }
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        if (isConfirmed()) finish(true);
      }
    };
    input.addEventListener("input", () => { confirmButton.disabled = !isConfirmed(); });
    confirmButton.addEventListener("click", () => { if (isConfirmed()) finish(true); });
    root.querySelectorAll("[data-full-reset-cancel]").forEach(button => button.addEventListener("click", () => finish(false)));
    root.querySelector("[data-full-reset-backdrop]").addEventListener("click", event => {
      if (event.target === event.currentTarget) finish(false);
    });
    document.addEventListener("keydown", onKeyDown);
    input.focus();
  });
}

function friendlyError(error) {
  const code = error?.code || "";
  if (code.includes("auth/invalid-credential") || code.includes("auth/wrong-password") || code.includes("auth/user-not-found")) return "Email atau kata sandi tidak sesuai.";
  if (code.includes("auth/email-already-in-use")) return "Email tersebut sudah terdaftar.";
  if (code.includes("auth/weak-password")) return "Kata sandi terlalu lemah. Gunakan minimal 8 karakter.";
  if (code.includes("auth/requires-recent-login")) return "Sesi perlu diverifikasi ulang. Keluar lalu login kembali, kemudian coba ganti kata sandi.";
  if (code.includes("auth/too-many-requests")) return "Terlalu banyak percobaan. Coba lagi beberapa saat.";
  if (code.includes("permission-denied")) return error?.message || "Akses ditolak oleh Firebase. Periksa status akun, role, penempatan cabang, dan izin operasi yang sedang dijalankan.";
  if (code.includes("failed-precondition")) return error.message || "Tindakan tidak dapat diproses karena kondisi belum terpenuhi.";
  if (code.includes("already-exists")) return "Email akun tersebut sudah digunakan.";
  if (code.includes("resource-exhausted") || /quota\s*exceeded/i.test(String(error?.message || ""))) {
    return "Kuota baca/tulis Firestore sedang mencapai batas. Jangan klik persetujuan berulang kali; tunggu kuota pulih sebelum mencoba lagi.";
  }
  if (code.includes("unavailable")) return "Firestore tidak merespons permintaan. Ini tidak otomatis berarti internet perangkat bermasalah; layanan Firestore atau koneksi ke server dapat sedang terganggu. Jangan klik berulang kali.";
  if (code.includes("deadline-exceeded") || code.includes("kalap/stock-movements-timeout")) return error?.message || "Permintaan Firestore melewati batas waktu. Periksa status layanan dan jangan ulangi klik berkali-kali.";
  if (code.includes("aborted")) return "Transaksi stok berbenturan dengan perubahan lain. Muat ulang data pengajuan sebelum mencoba kembali.";
  return error?.message || "Terjadi kesalahan. Silakan coba kembali.";
}
function stockFirestoreError(action, error) {
  const base = friendlyError(error);
  const phase = String(error?.kalapStockPhase || "").trim();
  const code = String(error?.code || "").trim();
  if (!phase) return base;
  const codeLabel = code ? ` (kode: ${code})` : "";
  const rawDetail = String(error?.message || "").trim();
  const detail = rawDetail && rawDetail !== base ? ` Detail teknis: ${rawDetail.slice(0, 220)}` : "";
  return `${action} berhenti pada tahap: ${phase}${codeLabel}. ${base}${detail}`;
}
function setBusy(button, state, label = "Memproses...") {
  if (!button) return;
  if (state) {
    button.dataset.originalText = button.innerHTML;
    button.disabled = true;
    button.textContent = label;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) button.innerHTML = button.dataset.originalText;
  }
}
function setOperationLoading(visible, title = "Sedang memproses", description = "Mohon jangan tutup halaman ini.") {
  const overlay = $("#operation-loading");
  if (!overlay) return;
  const titleNode = $("#operation-loading-title");
  const descriptionNode = $("#operation-loading-description");
  if (titleNode && title) titleNode.textContent = title;
  if (descriptionNode && description) descriptionNode.textContent = description;
  overlay.classList.toggle("hidden", !visible);
  overlay.setAttribute("aria-hidden", String(!visible));
}
function requireRole(...roles) {
  if (!profile || !roles.includes(profile.role)) {
    throw new Error("Akun ini tidak memiliki izin untuk melakukan tindakan tersebut.");
  }
}

// Read the correction chain by document ID. This deliberately uses DocumentReference
// reads so it is supported by Firestore Web transactions (tx.get(query) is not).
async function readStockCorrectionChainForSuperadmin(tx, rootRequestId, rootRequestData, menuId) {
  const rows = [];
  const seen = new Set();
  let correctionDelta = 0;
  let parentId = String(rootRequestId || "");
  let parentData = rootRequestData || null;
  let nextId = String(parentData?.latestAdjustmentRequestId || "").trim();
  while (parentId && nextId && !seen.has(nextId) && seen.size < 50) {
    seen.add(nextId);
    const ref = doc(db, "stockRequests", nextId);
    const snap = await tx.get(ref);
    if (!snap.exists()) break;
    const data = snap.data();
    if (data.requestType !== "adjustment" || data.baseRequestId !== parentId || data.menuId !== menuId) break;
    const delta = Number(data.deltaQty ?? (Number(data.qty) - Number(data.previousQty)));
    const accepted = data.status === "received";
    if (accepted && Number.isSafeInteger(delta)) correctionDelta += delta;
    rows.push({ id: nextId, ref, data, delta, accepted });
    parentId = nextId;
    parentData = data;
    nextId = String(parentData.latestAdjustmentRequestId || "").trim();
  }
  return { rows, correctionDelta };
}

async function editDailyStockMovementAsSuperadmin(payload, actorUid, actorName) {
  let phase = "memeriksa batch dan profil Superadmin";
  try {
    await verifyLiveStaffProfile(actorUid, ["superadmin"]);
    const movementId = String(payload.movementId || "").trim();
    const nextQty = Number(payload.qty);
    const note = String(payload.note || "").trim().slice(0, 160);
    if (!movementId || !Number.isInteger(nextQty) || nextQty < 1 || nextQty > 100000) {
      throw new Error("Jumlah stok harus berupa bilangan bulat 1–100.000.");
    }
    const movementRef = doc(db, "stockMovements", movementId);
    const firstSnap = await getDoc(movementRef);
    if (!firstSnap.exists()) throw new Error("Batch stok tidak ditemukan.");
    const firstData = firstSnap.data();
    if (firstData.type !== "in" || firstData.hiddenFromDaily === true || firstData.voided === true) {
      throw new Error("Hanya batch stok masuk yang masih aktif yang dapat diedit.");
    }
    const today = jakartaDateKey(new Date());
    const futureSchedule = firstData.scheduledForFuture === true && movementBusinessDate(firstData) > today;
    if (!futureSchedule && isPartnerStockMenu(firstData)) {
      phase = "menyelaraskan saldo menu mitra hari berjalan";
      await rolloverPartnerStocksForDate(today);
    }
    const editMovementRef = doc(collection(db, "stockMovements"));
    phase = "membaca batch, menu, pengajuan, dan koreksi terkait";
    return await runTransaction(db, async tx => {
      const currentSnap = await tx.get(movementRef);
      if (!currentSnap.exists()) throw new Error("Batch stok tidak ditemukan.");
      const movement = currentSnap.data();
      if (movement.type !== "in" || movement.hiddenFromDaily === true || movement.voided === true) {
        throw new Error("Batch stok ini sudah dibatalkan atau disembunyikan.");
      }
      const menuRef = doc(db, "menus", String(movement.menuId || ""));
      const menuSnap = await tx.get(menuRef);
      const rootRequestId = String(movement.requestId || "").trim();
      const rootRequestRef = rootRequestId ? doc(db, "stockRequests", rootRequestId) : null;
      const rootRequestSnap = rootRequestRef ? await tx.get(rootRequestRef) : null;
      const rootRequestData = rootRequestSnap?.exists() ? rootRequestSnap.data() : null;
      const correctionChain = rootRequestData
        ? await readStockCorrectionChainForSuperadmin(tx, rootRequestId, rootRequestData, movement.menuId)
        : { rows: [], correctionDelta: 0 };
      const lockRef = doc(db, "stockRequestLocks", String(movement.menuId || ""));
      const lockSnap = await tx.get(lockRef);
      const lockRequestId = lockSnap.exists() ? String(lockSnap.data().requestId || "").trim() : "";
      const lockRequestRef = lockRequestId ? doc(db, "stockRequests", lockRequestId) : null;
      const lockRequestSnap = lockRequestRef ? await tx.get(lockRequestRef) : null;
      const correctionMovementRefs = correctionChain.rows
        .filter(item => item.accepted && item.data.movementId)
        .map(item => doc(db, "stockMovements", String(item.data.movementId)));
      const correctionMovementSnaps = await Promise.all(correctionMovementRefs.map(ref => tx.get(ref)));

      const oldStoredQty = Number(movement.editedQty ?? movement.qty ?? 0);
      if (!Number.isSafeInteger(oldStoredQty) || oldStoredQty < 1) throw new Error("Jumlah batch tidak valid.");
      const oldEffectiveQty = movement.editedAsNetTotal === true
        ? oldStoredQty : oldStoredQty + correctionChain.correctionDelta;
      const newStoredQty = nextQty;
      const delta = futureSchedule ? 0 : nextQty - oldEffectiveQty;
      let stockBefore = 0;
      let stockAfter = 0;
      let appliedDelta = futureSchedule ? 0 : delta;
      let unappliedDecreaseQty = 0;
      if (!futureSchedule && menuSnap.exists()) {
        const menu = menuSnap.data();
        stockBefore = menuStockForDate(menu, today, false);
        // Superadmin may lower the batch below what remains on hand. The
        // available balance is reduced to zero; the already-consumed portion
        // is recorded separately rather than creating a negative stock balance.
        if (appliedDelta < 0 && Math.abs(appliedDelta) > stockBefore) {
          unappliedDecreaseQty = Math.abs(appliedDelta) - stockBefore;
          appliedDelta = 0 - stockBefore;
        }
        stockAfter = stockBefore + appliedDelta;
      } else if (!futureSchedule && delta !== 0) {
        throw new Error("Menu sumber sudah tidak ditemukan. Batch tidak dapat mengubah saldo menu yang tidak ada.");
      }

      phase = "menyimpan revisi batch dan saldo stok";
      const now = serverTimestamp();
      // Catatan stock_daily_edit sudah dibuat dengan supersededBySuperadminEdit=true.
      // Tidak perlu menulis ulang catatan edit lama pada edit kedua/berikutnya;
      // penulisan tambahan ini menjadi sumber penolakan izin Firestore pada data lama.
      for (let index = 0; index < correctionMovementSnaps.length; index++) {
        const snap = correctionMovementSnaps[index];
        if (!snap.exists()) continue;
        const correctionMovement = snap.data();
        const alreadyFoldedIntoBatch = correctionMovement.supersededBySuperadminEdit === true
          && String(correctionMovement.supersededByBatchMovementId || "") === movementId;
        if (!alreadyFoldedIntoBatch) tx.update(correctionMovementRefs[index], {
          supersededBySuperadminEdit: true, supersededByBatchMovementId: movementId,
          supersededAt: now, supersededBy: actorUid
        });
      }
      if (!futureSchedule && menuSnap.exists() && appliedDelta !== 0) {
        const menu = menuSnap.data();
        tx.update(menuRef, {
          stock: stockAfter,
          ...(isPartnerStockMenu(menu) ? { stockBusinessDate: today } : {}),
          updatedAt: now,
          lastMovementId: editMovementRef.id
        });
        setBranchTransaction(tx, editMovementRef, {
          type: "adjustment", qty: Math.abs(appliedDelta), adjustmentDelta: appliedDelta,
          requestedAdjustmentDelta: delta, alreadyConsumedQty: unappliedDecreaseQty,
          businessDate: today, changeType: appliedDelta > 0 ? "ditambah" : "dikurang",
          menuId: movement.menuId, menuName: movement.menuName || menu.name || "Menu",
          partnerId: movement.partnerId || menu.partnerId || null,
          partnerName: movement.partnerName || menu.partnerName || "—",
          stockBefore, stockAfter, note: note || `Revisi Superadmin: jumlah akhir batch ${integer(oldEffectiveQty)} menjadi ${integer(nextQty)} unit`,
          // Catatan edit terbaru tetap terlihat di daftar stok agar sisa setelah catatan
          // menunjukkan saldo yang sebenarnya. Dashboard mengabaikan source ini karena
          // jumlah bersih sudah tercermin pada editedQty batch induk.
          source: "stock_daily_edit", sourceMovementId: movementId,
          requestId: movement.requestId || null, actorUid, actorName, createdAt: now
        });
      }
      tx.update(movementRef, {
        editedQty: newStoredQty,
        editedAsNetTotal: true,
        editedFromQty: oldStoredQty,
        unappliedEditDecreaseQty: unappliedDecreaseQty,
        editedAt: now, editedBy: actorUid, editedByName: actorName,
        editNote: note || "Jumlah batch direvisi oleh Superadmin."
      });
      if (rootRequestSnap?.exists() && rootRequestData?.status === "received"
        && rootRequestData.menuId === movement.menuId && rootRequestData.movementId === movementId) {
        tx.update(rootRequestRef, {
          qty: newStoredQty, receivedQty: newStoredQty,
          editedAt: now, editedBy: actorUid, editedByName: actorName,
          editNote: note || "Jumlah batch direvisi oleh Superadmin."
        });
      }
      // Jika masih ada pengajuan yang mengunci menu, Superadmin dapat melanjutkan.
      // Pengajuan tertunda ditolak dan lock dilepas agar tidak menyetujui jumlah lama.
      if (lockRequestSnap?.exists()) {
        const lockRequest = lockRequestSnap.data();
        if (["pending", "revised"].includes(String(lockRequest.status || ""))) {
          tx.update(lockRequestRef, {
            status: "rejected", rejectReason: "Pengajuan ditutup oleh Superadmin saat merevisi batch stok.",
            rejectedAt: now, rejectedBy: actorUid, rejectedByName: actorName
          });
        }
      }
      if (lockSnap.exists()) tx.delete(lockRef);
      return { movementId, oldQty: oldEffectiveQty, nextQty, delta, appliedDelta, unappliedDecreaseQty, stockBefore, stockAfter, futureSchedule };
    });
  } catch (error) {
    try { error.kalapStockPhase = phase; } catch (_) {}
    throw error;
  }
}

async function deleteDailyStockMovementAsSuperadmin(movementId, actorUid, actorName) {
  let phase = "memeriksa batch dan profil Superadmin";
  try {
    await verifyLiveStaffProfile(actorUid, ["superadmin"]);
    const normalizedId = String(movementId || "").trim();
    if (!normalizedId) throw new Error("Batch stok tidak valid.");
    const movementRef = doc(db, "stockMovements", normalizedId);
    const firstSnap = await getDoc(movementRef);
    if (!firstSnap.exists()) throw new Error("Batch stok tidak ditemukan.");
    const firstData = firstSnap.data();
    if (firstData.type !== "in" || firstData.hiddenFromDaily === true || firstData.voided === true) {
      throw new Error("Batch stok ini sudah dibatalkan atau disembunyikan.");
    }
    const today = jakartaDateKey(new Date());
    const futureSchedule = firstData.scheduledForFuture === true && movementBusinessDate(firstData) > today;
    if (!futureSchedule && isPartnerStockMenu(firstData)) {
      phase = "menyelaraskan saldo menu mitra hari berjalan";
      await rolloverPartnerStocksForDate(today);
    }
    const reversalRef = doc(collection(db, "stockMovements"));
    phase = "membaca batch, saldo, koreksi, dan pengajuan aktif";
    return await runTransaction(db, async tx => {
      const currentSnap = await tx.get(movementRef);
      if (!currentSnap.exists()) throw new Error("Batch stok tidak ditemukan.");
      const movement = currentSnap.data();
      if (movement.type !== "in" || movement.hiddenFromDaily === true || movement.voided === true) {
        throw new Error("Batch stok ini sudah dibatalkan atau disembunyikan.");
      }
      const menuRef = doc(db, "menus", String(movement.menuId || ""));
      const menuSnap = await tx.get(menuRef);
      const rootRequestId = String(movement.requestId || "").trim();
      const rootRequestRef = rootRequestId ? doc(db, "stockRequests", rootRequestId) : null;
      const rootRequestSnap = rootRequestRef ? await tx.get(rootRequestRef) : null;
      const rootRequestData = rootRequestSnap?.exists() ? rootRequestSnap.data() : null;
      const correctionChain = rootRequestData
        ? await readStockCorrectionChainForSuperadmin(tx, rootRequestId, rootRequestData, movement.menuId)
        : { rows: [], correctionDelta: 0 };
      const lockRef = doc(db, "stockRequestLocks", String(movement.menuId || ""));
      const lockSnap = await tx.get(lockRef);
      const lockRequestId = lockSnap.exists() ? String(lockSnap.data().requestId || "").trim() : "";
      const lockRequestRef = lockRequestId ? doc(db, "stockRequests", lockRequestId) : null;
      const lockRequestSnap = lockRequestRef ? await tx.get(lockRequestRef) : null;

      const now = serverTimestamp();
      if (futureSchedule) {
        // Jadwal masa depan belum masuk ke saldo POS; cukup batalkan jadwal dan jejaknya.
        phase = "membatalkan jadwal stok masa depan";
        const hidden = {
          hiddenFromDaily: true, hiddenAt: now, hiddenBy: actorUid, hiddenByName: actorName,
          voided: true, voidedAt: now, voidedBy: actorUid, voidedByName: actorName,
          voidReason: "Jadwal stok dibatalkan oleh Superadmin."
        };
        tx.update(movementRef, hidden);
        if (lockRequestSnap?.exists() && ["pending", "revised"].includes(String(lockRequestSnap.data().status || ""))) {
          tx.update(lockRequestRef, {
            status: "rejected", rejectReason: "Pengajuan ditutup oleh Superadmin saat membatalkan jadwal stok.",
            rejectedAt: now, rejectedBy: actorUid, rejectedByName: actorName
          });
        }
        if (lockSnap.exists()) {
          phase = "melepas pengunci pengajuan stok";
          tx.delete(lockRef);
        }
        return { movementId: normalizedId, reversalMovementId: null, qty: 0, stockBefore: 0, stockAfter: 0, correctionCount: 0, scheduledCancelled: true };
      }

      const baseQty = Number(movement.editedQty ?? movement.qty ?? 0);
      const rawNetQty = movement.editedAsNetTotal === true ? baseQty : baseQty + correctionChain.correctionDelta;
      if (!Number.isSafeInteger(baseQty) || baseQty < 1 || !Number.isSafeInteger(rawNetQty)) {
        throw new Error("Jumlah bersih batch dan koreksinya tidak valid. Periksa riwayat stok sebelum melanjutkan.");
      }
      const qtyToRemove = Math.max(0, rawNetQty);
      let stockBefore = 0;
      let stockAfter = 0;
      let appliedReversalQty = 0;
      let alreadyConsumedQty = 0;
      if (menuSnap.exists()) {
        const menu = menuSnap.data();
        stockBefore = menuStockForDate(menu, today, false);
        appliedReversalQty = Math.min(stockBefore, qtyToRemove);
        alreadyConsumedQty = qtyToRemove - appliedReversalQty;
        stockAfter = stockBefore - appliedReversalQty;
      }

      phase = "membalik saldo dan menandai batch serta koreksinya dibatalkan";
      if (menuSnap.exists() && appliedReversalQty > 0) {
        const menu = menuSnap.data();
        tx.update(menuRef, {
          stock: stockAfter,
          ...(isPartnerStockMenu(menu) ? { stockBusinessDate: today } : {}),
          updatedAt: now, lastMovementId: reversalRef.id
        });
        setBranchTransaction(tx, reversalRef, {
          type: "adjustment", qty: appliedReversalQty, adjustmentDelta: 0 - appliedReversalQty,
          requestedReversalQty: qtyToRemove, alreadyConsumedQty,
          changeType: "dikurang", businessDate: today,
          menuId: movement.menuId, menuName: movement.menuName || menu.name || "Menu",
          partnerId: movement.partnerId || menu.partnerId || null,
          partnerName: movement.partnerName || menu.partnerName || "—",
          stockBefore, stockAfter, source: "stock_daily_delete",
          reversesMovementId: normalizedId, relatedRequestId: rootRequestId || null,
          correctionRequestIds: correctionChain.rows.filter(item => item.accepted).map(item => item.id),
          note: `Pembatalan Superadmin: saldo dikurangi ${integer(appliedReversalQty)} unit; ${integer(alreadyConsumedQty)} unit dari batch sudah terpakai sebelum pembatalan.`,
          actorUid, actorName, createdAt: now
        });
      }
      tx.update(movementRef, {
        hiddenFromDaily: true, hiddenAt: now, hiddenBy: actorUid, hiddenByName: actorName
      });
      const updatedRequestIds = new Set();
      if (rootRequestSnap?.exists() && rootRequestData?.menuId === movement.menuId
        && rootRequestData.movementId === normalizedId) {
        const rootStatus = ["pending", "revised"].includes(String(rootRequestData.status || "")) ? "rejected" : "voided";
        tx.update(rootRequestRef, {
          status: rootStatus,
          ...(rootStatus === "rejected"
            ? { rejectReason: "Penerimaan dibatalkan oleh Superadmin.", rejectedAt: now, rejectedBy: actorUid, rejectedByName: actorName }
            : { voidedAt: now, voidedBy: actorUid, voidedByName: actorName, voidReason: "Batch stok dibatalkan oleh Superadmin." })
        });
        updatedRequestIds.add(rootRequestId);
      }
      for (const item of correctionChain.rows) {
        const status = String(item.data.status || "");
        if (!["received", "pending", "revised"].includes(status) || updatedRequestIds.has(item.id)) continue;
        const nextStatus = status === "received" ? "voided" : "rejected";
        tx.update(item.ref, {
          status: nextStatus,
          ...(nextStatus === "rejected"
            ? { rejectReason: "Koreksi dibatalkan oleh Superadmin bersama batch sumber.", rejectedAt: now, rejectedBy: actorUid, rejectedByName: actorName }
            : { voidedAt: now, voidedBy: actorUid, voidedByName: actorName, voidReason: "Batch sumber dibatalkan oleh Superadmin." })
        });
        updatedRequestIds.add(item.id);
      }
      if (lockRequestSnap?.exists() && !updatedRequestIds.has(lockRequestId)
        && ["pending", "revised"].includes(String(lockRequestSnap.data().status || ""))) {
        tx.update(lockRequestRef, {
          status: "rejected", rejectReason: "Pengajuan ditutup oleh Superadmin saat membatalkan batch stok.",
          rejectedAt: now, rejectedBy: actorUid, rejectedByName: actorName
        });
      }
      if (lockSnap.exists()) tx.delete(lockRef);
      return {
        movementId: normalizedId, reversalMovementId: reversalRef.id,
        qty: qtyToRemove, appliedReversalQty, alreadyConsumedQty, stockBefore, stockAfter,
        correctionCount: correctionChain.rows.filter(item => item.accepted).length,
        scheduledCancelled: false
      };
    });
  } catch (error) {
    try { error.kalapStockPhase = phase; } catch (_) {}
    throw error;
  }
}

async function verifyLiveStaffProfile(actorUid, allowedRoles = ["superadmin", "spv"]) {
  if (!actorUid) throw new Error("Sesi akun tidak ditemukan. Silakan login kembali.");
  const cached = liveStaffProfileVerificationCache.get(actorUid);
  let liveProfile;
  if (cached && Date.now() - cached.checkedAt < LIVE_STAFF_PROFILE_CACHE_MS) {
    liveProfile = cached.profile;
  } else {
    const snapshot = await getDocFromServer(doc(db, "users", actorUid));
    if (!snapshot.exists()) throw new Error("Profil akun tidak ditemukan di Firestore. Periksa dokumen users/{UID}.");
    liveProfile = snapshot.data();
    liveStaffProfileVerificationCache.set(actorUid, {
      profile: { uid: actorUid, ...liveProfile },
      checkedAt: Date.now()
    });
  }
  if (liveProfile.active !== true) {
    liveStaffProfileVerificationCache.delete(actorUid);
    throw new Error("Profil Firestore tidak aktif: users/{UID}.active harus bernilai boolean true.");
  }
  if (!allowedRoles.includes(String(liveProfile.role || ""))) {
    throw new Error(`Role profil Firestore tidak sesuai. Ditemukan: ${String(liveProfile.role || "kosong")}. Diizinkan: ${allowedRoles.join(" / ")}.`);
  }
  if (profile?.uid !== actorUid || profile?.role !== liveProfile.role || profile?.active !== true
    || String(profile?.branchId || "") !== String(liveProfile.branchId || "")) {
    profile = { uid: actorUid, ...liveProfile };
  }
  return profile;
}
function transactionCode() {
  const date = jakartaDateKey(new Date()).replaceAll("-", "").slice(2);
  const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `KLP-${date}-${suffix}`;
}
function compactLegacyMenuBarcode(menu) {
  // Legacy KLP-* values were long alphanumeric strings. A deterministic
  // 12-digit numeric alias keeps printed QR payloads short while old
  // printed KLP/barcode values remain accepted by searches through menu.barcode.
  const seed = String(menu?.id || menu?.barcode || "KALAP-MENU");
  const hash32 = (value, initial) => {
    let hash = initial >>> 0;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  };
  const first = String(hash32(seed, 2166136261) % 1000000).padStart(6, "0");
  const second = String(hash32(`${seed}|KALAP-CODE128`, 2246822519) % 1000000).padStart(6, "0");
  return `${first}${second}`;
}
function menuBarcode(menu) {
  const stored = String(menu?.barcode || "").trim();
  if (/^\d{12}$/.test(stored)) return stored;
  if (stored && !stored.toUpperCase().startsWith("KLP-")) return stored;
  return compactLegacyMenuBarcode(menu);
}
function menuQrPayload(menu) {
  // Keep QR data compact and numeric so it fits QR Version 1 (21 x 21 modules).
  // Menus that already have a 12-digit KALAP code reuse it; legacy alphanumeric
  // codes receive the same deterministic 12-digit alias used by old label flows.
  const stored = String(menu?.barcode || "").trim();
  return /^\d{12}$/.test(stored) ? stored : compactLegacyMenuBarcode(menu);
}

// Operasi penting SPV dijalankan melalui Cloud Functions dengan ID token Firebase.
// Server memverifikasi ulang role/cabang dan melakukan seluruh penulisan secara atomik.
async function callAuthenticatedHttpFunction(url, payload, phaseLabel, actionLabel) {
  if (!currentUser?.getIdToken) throw new Error("Sesi login tidak tersedia. Silakan login kembali.");
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);
  let response;
  try {
    const idToken = await currentUser.getIdToken();
    response = await fetch(url, {
      method: "POST", mode: "cors", credentials: "omit",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${idToken}` },
      body: JSON.stringify({ data: payload }), signal: controller.signal
    });
  } catch (fetchError) {
    const detail = fetchError?.name === "AbortError"
      ? `Permintaan ${actionLabel} melewati batas 60 detik.`
      : `Browser tidak menerima respons server ${actionLabel} (${fetchError?.message || "Failed to fetch"}). Periksa koneksi dan deployment Cloud Functions.`;
    const error = new Error(detail);
    error.code = "functions/unavailable";
    error.kalapStockPhase = phaseLabel;
    error.cause = fetchError;
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }

  const responseText = await response.text();
  let responseBody = null;
  try { responseBody = responseText ? JSON.parse(responseText) : null; } catch (_) {}
  if (!response.ok) {
    const serverError = responseBody?.error || {};
    const baseMessage = serverError.message || (response.status === 404
      ? `Endpoint ${actionLabel} belum ditemukan. Deploy Cloud Functions terbaru terlebih dahulu.`
      : `Server ${actionLabel} mengembalikan HTTP ${response.status}.`);
    const sourceMessage = String(serverError.details?.sourceMessage || "").trim();
    const error = new Error(sourceMessage
      ? `${baseMessage} Detail teknis server: ${sourceMessage.slice(0, 220)}`
      : baseMessage);
    error.code = `functions/${serverError.status || (response.status >= 500 ? "internal" : "unknown")}`;
    error.details = serverError.details || {};
    error.kalapStockPhase = error.details?.phase || phaseLabel;
    throw error;
  }
  if (!responseBody || !responseBody.data || typeof responseBody.data !== "object") {
    const error = new Error(`Server merespons, tetapi format hasil ${actionLabel} tidak sesuai.`);
    error.code = "functions/internal";
    error.kalapStockPhase = `membaca respons server ${actionLabel}`;
    throw error;
  }
  return responseBody.data;
}

// Firestore Security Rules tetap menjadi pemeriksaan untuk operasi klien lainnya.
async function callApi(name, payload = {}) {
  const actorUid = currentUser?.uid;
  const actorName = profile?.displayName || profile?.email || "Pengguna";

  if (name === "createManagedUser") {
    requireRole("superadmin");
    const displayName = String(payload.displayName || "").trim();
    const email = String(payload.email || "").trim().toLowerCase();
    const password = String(payload.password || "");
    const role = String(payload.role || "");
    if (!displayName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Nama dan email harus diisi dengan benar.");
    if (password.length < 8) throw new Error("Kata sandi minimal 8 karakter.");
    if (!["spv", "cashier", "partner"].includes(role)) throw new Error("Role akun tidak valid.");
    let branchId = null;
    let branchName = null;
    if (["spv", "cashier"].includes(role)) {
      branchId = String(payload.branchId || "").trim();
      if (!branchId) throw new Error("Pilih cabang untuk akun SPV/Kasir.");
      const branchSnap = await getDocFromServer(doc(db, "branches", branchId));
      if (!branchSnap.exists() || branchSnap.data().active === false) throw new Error("Cabang tidak ditemukan atau sudah tidak aktif.");
      branchName = String(branchSnap.data().name || "").trim();
      if (!branchName) throw new Error("Nama cabang tidak valid.");
    }

    // Akun Mitra otomatis mendapatkan record mitra dengan nama yang sama.
    // Admin tidak perlu memilih "mitra terkait" secara manual lagi.
    const existingPartner = role === "partner"
      ? store.partners.find(item => item.active !== false && String(item.name || "").trim().toLowerCase() === displayName.toLowerCase() && !item.linkedUserUid)
      : null;
    const partnerRef = role === "partner" ? (existingPartner ? doc(db, "partners", existingPartner.id) : doc(collection(db, "partners"))) : null;
    const partnerId = partnerRef?.id || null;
    const partnerName = partnerRef ? (existingPartner?.name || displayName) : null;
    const secondaryApp = initializeApp(firebaseConfig, `kalap-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const secondaryAuth = getAuth(secondaryApp);
    let createdUser = null;
    let partnerCreated = false;
    let userProfileCreated = false;
    let partnerLinked = false;
    const bankFields = { bankName:String(payload.bankName||"").trim(), accountNumber:String(payload.accountNumber||"").trim(), accountHolder:String(payload.accountHolder||"").trim() };
    try {
      const credential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
      createdUser = credential.user;

      // Pastikan dokumen mitra sudah ada sebelum membuat profil akun. Namun jangan
      // menautkan UID sampai dokumen users selesai dibuat agar rekonsiliasi realtime
      // tidak mengira akun baru sebagai relasi yatim di antara dua penulisan.
      if (partnerRef && !existingPartner) {
        await setDoc(partnerRef, { name: partnerName, ...bankFields, active: true,
          createdAt: serverTimestamp(), createdBy: actorUid });
        partnerCreated = true;
      }

      await setDoc(doc(db, "users", createdUser.uid), {
        uid: createdUser.uid, displayName, email, role, partnerId, partnerName,
        ...(branchId ? { branchId, branchName } : {}),
        active: true, createdAt: serverTimestamp(), createdBy: actorUid
      });
      userProfileCreated = true;

      if (partnerRef) {
        await updateDoc(partnerRef, { ...bankFields, linkedUserUid: createdUser.uid, updatedAt: serverTimestamp() });
        partnerLinked = true;
      }
      return { uid: createdUser.uid, email, displayName, role, partnerName, branchId, branchName };
    } catch (error) {
      if (userProfileCreated && createdUser) {
        try { await deleteDoc(doc(db, "users", createdUser.uid)); } catch (_) { /* Profil yatim dapat direkonsiliasi pada snapshot berikutnya. */ }
      }
      if (partnerCreated && partnerRef) {
        try { await deleteDoc(partnerRef); } catch (_) { /* Catatan mitra dapat dibersihkan manual. */ }
      } else if (partnerLinked && existingPartner) {
        try { await updateDoc(partnerRef, { linkedUserUid: null, updatedAt: serverTimestamp() }); } catch (_) {}
      }
      if (createdUser) {
        try { await deleteUser(createdUser); } catch (_) { /* Identitas Authentication mungkin perlu dibersihkan oleh Admin SDK. */ }
      }
      throw error;
    } finally {
      try { await signOut(secondaryAuth); } catch (_) {}
      try { await deleteApp(secondaryApp); } catch (_) {}
    }
  }

  if (name === "createPartner") {
    requireRole("superadmin");
    const data = { name: String(payload.name || "").trim(), bankName: String(payload.bankName||"").trim(), accountNumber: String(payload.accountNumber||"").trim(), accountHolder: String(payload.accountHolder||"").trim(), active: true,
      createdAt: serverTimestamp(), createdBy: actorUid };
    if (!data.name) throw new Error("Nama mitra wajib diisi.");
    const ref = await addDoc(collection(db, "partners"), data);
    return { partnerId: ref.id, name: data.name };
  }

  if (name === "createMenu") {
    requireRole("superadmin");
    if (selectedBranchId) throw new Error("Kembali ke halaman pusat untuk menambahkan menu baru.");
    const branchId = String(payload.branchId || "").trim();
    const targetBranch = branches.find(item => item.id === branchId && item.active !== false);
    if (!branchId || !targetBranch) throw new Error("Pilih cabang aktif sebelum mendaftarkan menu.");
    const partnerId = String(payload.partnerId || "");
    const partnerSnap = await getDoc(doc(db, "partners", partnerId));
    if (!partnerSnap.exists() || partnerSnap.data().active === false) throw new Error("Mitra tidak ditemukan atau tidak aktif.");
    const partner = partnerSnap.data();
    const nameValue = String(payload.name || "").trim();
    const price = Number(payload.price);
    if (!nameValue || !Number.isSafeInteger(price) || price < 1) throw new Error("Nama menu dan harga jual harus valid.");
    const menuRef = doc(collection(db, "menus"));
    let barcodeValue = "";
    // Numeric 12-digit IDs are saved as compact identifiers and reused by QR labels,
    // giving a shorter symbol with wider white gaps on 203-DPI label media.
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candidate = String(Math.floor(100000000000 + Math.random() * 900000000000));
      const usedInLoadedMenus = store.menus.some(menu =>
        menuBarcode(menu) === candidate || String(menu.barcode || "").trim() === candidate
      );
      if (usedInLoadedMenus) continue;
      const existingBarcode = await getDocs(branchQuery("menus", where("barcode", "==", candidate)));
      if (existingBarcode.empty) { barcodeValue = candidate; break; }
    }
    if (!barcodeValue) throw new Error("Kode barcode unik gagal dibuat. Silakan simpan menu sekali lagi.");
    const createdAt = serverTimestamp();
    await setDoc(menuRef, {
      branchId, name: nameValue, partnerId, partnerName: partner.name, category: "Lainnya",
      price, stock: 0, stockBusinessDate: jakartaDateKey(new Date()), active: true, barcode: barcodeValue,
      createdAt, createdBy: actorUid, updatedAt: createdAt
    });
    return { menuId: menuRef.id, name: nameValue, barcode: barcodeValue, stock: 0 };
  }

  if (name === "deleteMenu") {
    requireRole("superadmin");
    if (!actorUid) throw new Error("Sesi Superadmin tidak ditemukan. Silakan masuk kembali.");
    const menuId = String(payload.menuId || "").trim();
    if (!menuId) throw new Error("Menu tidak valid.");

    const menuRef = doc(db, "menus", menuId);
    const lockRef = doc(db, "stockRequestLocks", menuId);

    // Pengajuan pending/revised yang benar-benar aktif tetap melindungi menu.
    // Riwayat request yang sudah diterima/ditolak tidak boleh menghalangi penghapusan.
    const requestsSnap = await getDocs(branchQuery("stockRequests", where("menuId", "==", menuId)));
    const activeRequest = requestsSnap.docs.find(row => ["pending", "revised"].includes(String(row.data().status || "").toLowerCase()));
    if (activeRequest) {
      const statusText = String(activeRequest.data().status).toLowerCase() === "revised" ? "sudah direvisi dan masih menunggu keputusan" : "masih menunggu keputusan";
      throw new Error(`Menu belum bisa dihapus karena pengajuan stok ${statusText}. Selesaikan atau tolak pengajuan tersebut terlebih dahulu.`);
    }

    // Arsipkan snapshot lengkap, lalu hapus dokumen menu operasional dari koleksi menus.
    // Riwayat transaksi tetap utuh karena salinan katalog disimpan di menuArchives/{menuId}.
    let deletedMenuName = "Menu";
    await runTransaction(db, async transaction => {
      const menuSnap = await transaction.get(menuRef);
      if (!menuSnap.exists()) throw new Error("Menu sudah tidak tersedia.");
      const archiveRef = doc(db, "menuArchives", menuId);
      const archiveSnap = await transaction.get(archiveRef);
      const menuData = menuSnap.data();
      deletedMenuName = String(menuData.name || "Menu");

      const lockSnap = await transaction.get(lockRef);
      if (lockSnap.exists()) {
        const requestId = String(lockSnap.data().requestId || "").trim();
        if (requestId) {
          const requestRef = doc(db, "stockRequests", requestId);
          const requestSnap = await transaction.get(requestRef);
          if (requestSnap.exists()) {
            const requestStatus = String(requestSnap.data().status || "").toLowerCase();
            if (["pending", "revised"].includes(requestStatus)) {
              throw new Error("Menu masih memiliki pengajuan stok aktif. Selesaikan atau tolak pengajuan tersebut terlebih dahulu.");
            }
            if (!["received", "rejected", "voided"].includes(requestStatus)) {
              throw new Error("Pengunci stok memiliki status yang belum dikenali. Periksa pengajuan stok menu ini terlebih dahulu.");
            }
          }
        }
        transaction.delete(lockRef);
      }
      if (!archiveSnap.exists()) setBranchTransaction(transaction, archiveRef, {
        ...menuData, originalMenuId: menuId, deleted: true, active: false,
        archivedAt: serverTimestamp(), archivedBy: actorUid,
        archiveReason: "Menu dihapus dari katalog KALAP."
      });
      transaction.delete(menuRef);
    });
    return { menuId, name: deletedMenuName };
  }

  if (name === "updateMenu") {
    requireRole("superadmin");
    const menuId = String(payload.menuId || "");
    const data = {
      name: String(payload.name || "").trim(), category: String(payload.category || "Lainnya").trim() || "Lainnya",
      price: Number(payload.price), active: Boolean(payload.active), updatedAt: serverTimestamp(), updatedBy: actorUid
    };
    if (!menuId || !data.name || !Number.isSafeInteger(data.price) || data.price < 1) throw new Error("Data menu tidak valid.");
    await updateDoc(doc(db, "menus", menuId), data);
    return { menuId, name: data.name };
  }

  if (name === "createSale") {
    requireRole("superadmin", "spv", "cashier");
    if (profile?.role === "spv") {
      return callAuthenticatedHttpFunction(
        CREATE_SALE_HTTP_URL,
        { ...payload, branchId: effectiveBranchId() || payload.branchId || null },
        "memvalidasi dan menyimpan transaksi POS",
        "transaksi POS SPV"
      );
    }
    const paymentMethod = String(payload.paymentMethod || "cash").toLowerCase();
    if (!["cash", "qris", "transfer", "kalap_operational"].includes(paymentMethod)) throw new Error("Metode pembayaran tidak valid.");
    const operationalNote = String(payload.operationalNote || "").trim().slice(0, 120);
    if (paymentMethod === "kalap_operational" && !operationalNote) throw new Error("Catatan penggunaan operasional wajib diisi.");
    if (!Array.isArray(payload.items) || payload.items.length < 1) throw new Error("Keranjang transaksi tidak valid.");
    const quantities = new Map();
    for (const item of payload.items) {
      const menuId = String(item.menuId || "");
      const qty = Number(item.qty);
      if (!menuId || !Number.isInteger(qty) || qty < 1 || qty > 1000) throw new Error("Jumlah menu tidak valid.");
      quantities.set(menuId, (quantities.get(menuId) || 0) + qty);
    }
    const menuIds = [...quantities.keys()];
    const menuRefs = menuIds.map(id => doc(db, "menus", id));
    const saleRef = doc(collection(db, "transactions"));
    const cashflowRef = doc(collection(db, "cashflows"));
    const movementRefs = menuIds.map(() => doc(collection(db, "stockMovements")));
    const code = transactionCode();
    const businessDate = jakartaDateKey(new Date());
    const closingRef = doc(db, "dailyClosings", businessDate);
    const result = await runTransaction(db, async tx => {
      const closingSnap = await tx.get(closingRef);
      if (closingSnap.exists() && ["closing", "closed", "reopening"].includes(closingSnap.data().status)) {
        throw new Error("Closing harian sedang diproses atau sudah selesai. Transaksi baru tidak dapat dibuat untuk tanggal ini.");
      }
      const snaps = await Promise.all(menuRefs.map(ref => tx.get(ref)));
      const prepared = [];
      let total = 0;
      for (let i = 0; i < snaps.length; i += 1) {
        const snap = snaps[i];
        if (!snap.exists()) throw new Error("Salah satu menu tidak ditemukan.");
        const menuId = menuIds[i];
        const menu = snap.data();
        const qty = quantities.get(menuId);
        if (menu.active === false) throw new Error(`Menu ${menu.name} sedang nonaktif.`);
        const stockBefore = menuStockForDate(menu, businessDate, false);
        if (stockBefore < qty) throw new Error(`Stok ${menu.name} tidak cukup. Tersedia ${stockBefore}.`);
        const price = Number(menu.price || 0);
        const subtotal = price * qty;
        if (!Number.isSafeInteger(price) || price < 1 || !Number.isSafeInteger(subtotal)) throw new Error(`Harga menu ${menu.name} tidak valid.`);
        total += subtotal;
        prepared.push({ menuId, ref: menuRefs[i], movementRef: movementRefs[i], name: menu.name,
          partnerId: menu.partnerId || null, partnerName: menu.partnerName || "—",
          isPartnerStockMenu: isPartnerStockMenu(menu), price, qty,
          subtotal, stockBefore, stockAfter: stockBefore - qty });
      }
      if (!Number.isSafeInteger(total) || total < 1) throw new Error("Total transaksi tidak valid.");
      const amountReceived = paymentMethod === "cash" ? Number(payload.amountReceived) : null;
      if (paymentMethod === "cash" && (!Number.isSafeInteger(amountReceived) || amountReceived < total)) throw new Error("Nominal uang tunai yang diterima harus sama dengan atau lebih besar dari total belanja.");
      const changeAmount = paymentMethod === "cash" ? amountReceived - total : 0;
      const createdAt = serverTimestamp();
      const storedItems = prepared.map(item => ({
        menuId: item.menuId, name: item.name, partnerId: item.partnerId, partnerName: item.partnerName,
        price: item.price, qty: item.qty, subtotal: item.subtotal,
        stockBefore: item.stockBefore, stockAfter: item.stockAfter, movementId: item.movementRef.id
      }));
      const isKalapOperational = paymentMethod === "kalap_operational";
      const groups = new Map();
      for (const item of prepared) {
        if (!item.partnerId) continue;
        if (!groups.has(item.partnerId)) groups.set(item.partnerId, { total: 0, qty: 0, items: [], partnerName: item.partnerName, ref: doc(collection(db, "partnerSales")) });
        const group = groups.get(item.partnerId);
        group.total += item.subtotal; group.qty += item.qty;
        group.items.push({ menuId: item.menuId, name: item.name, price: item.price, qty: item.qty, subtotal: item.subtotal });
      }
      const estimatedWrites = 2 + (prepared.length * 2) + groups.size;
      if (estimatedWrites > 500) throw new Error("Jumlah jenis menu melebihi kapasitas satu transaksi aman di Firestore. Kurangi jumlah jenis menu agar transaksi dapat diproses tanpa terpotong.");
      const partnerSaleIds = [...groups.values()].map(group => group.ref.id);
      setBranchTransaction(tx, saleRef, { transactionCode: code, items: storedItems,
        movementIds: movementRefs.map(ref => ref.id), cashflowId: cashflowRef.id, partnerSaleIds,
        total, paymentMethod, payerType: isKalapOperational ? "kalap" : "customer",
        isOperationalSale: isKalapOperational, operationalNote: isKalapOperational ? operationalNote : null, businessDate,
        amountReceived, changeAmount,
        cashierUid: actorUid, cashierName: actorName, createdAt, status: "completed" });
      for (const item of prepared) {
        tx.update(item.ref, { stock: item.stockAfter, ...(item.isPartnerStockMenu ? { stockBusinessDate: businessDate } : {}), updatedAt: createdAt, lastMovementId: item.movementRef.id });
        setBranchTransaction(tx, item.movementRef, { type: "sale", qty: item.qty, businessDate, menuId: item.menuId, menuName: item.name,
          partnerId: item.partnerId, partnerName: item.partnerName, stockBefore: item.stockBefore,
          stockAfter: item.stockAfter, transactionId: saleRef.id, transactionCode: code,
          actorUid, actorName, createdAt });
      }
      for (const [partnerId, group] of groups.entries()) {
        const grossTotal = group.total;
        const kalapShare = Math.round(grossTotal * PARTNER_KALAP_SHARE_RATE);
        const netTotal = grossTotal - kalapShare;
        setBranchTransaction(tx, group.ref, { partnerId, partnerName: group.partnerName, transactionId: saleRef.id,
          transactionCode: code, total: grossTotal, grossTotal, kalapShare, netTotal,
          commissionRate: PARTNER_KALAP_SHARE_RATE, qty: group.qty, items: group.items,
          paymentMethod, businessDate, createdAt, status: "recorded" });
      }
      setBranchTransaction(tx, cashflowRef, {
        type: isKalapOperational ? "expense" : "income",
        amount: total,
        category: isKalapOperational ? "Operasional" : "Penjualan",
        note: isKalapOperational ? `Operasional: ${operationalNote} · Penjualan ${code}` : `Penjualan ${code}`,
        source: isKalapOperational ? "operational_sale" : "sale",
        transactionId: saleRef.id, transactionCode: code, status: "posted",
        createdAt, createdBy: actorUid, createdByName: actorName
      });
      return { transactionId: saleRef.id, transactionCode: code, total, paymentMethod,
        payerType: isKalapOperational ? "kalap" : "customer", operationalNote: isKalapOperational ? operationalNote : null, amountReceived, changeAmount,
        cashierName: actorName, createdAt: new Date(),
        items: prepared.map(item => ({ name: item.name, price: item.price, qty: item.qty, subtotal: item.subtotal })) };
    });
    return result;
  }

  if (name === "cancelSale") {
    requireRole("superadmin", "spv", "cashier");
    const transactionId = String(payload.transactionId || "");
    if (!transactionId) throw new Error("Transaksi tidak valid.");
    const saleRef = doc(db, "transactions", transactionId);
    const firstSaleSnap = await getDoc(saleRef);
    if (!firstSaleSnap.exists()) throw new Error("Transaksi tidak ditemukan.");
    const firstSale = firstSaleSnap.data();
    if (firstSale.status !== "completed") throw new Error("Transaksi ini sudah dibatalkan atau tidak dapat dibatalkan.");
    if (profile.role === "cashier" && firstSale.cashierUid !== actorUid) throw new Error("Kasir hanya dapat membatalkan transaksi miliknya sendiri.");

    const hasCashflowLink = typeof firstSale.cashflowId === "string" && firstSale.cashflowId.length > 0;
    const hasPartnerSaleLinks = Array.isArray(firstSale.partnerSaleIds);
    if ((!hasCashflowLink || !hasPartnerSaleLinks) && !["superadmin", "spv"].includes(profile.role)) {
      throw new Error("Transaksi versi lama perlu dibatalkan oleh Admin/SPV agar stok, arus kas, dan penjualan mitra tetap konsisten.");
    }

    const menuItems = Array.isArray(firstSale.items) ? firstSale.items : [];
    if (!menuItems.length) throw new Error("Rincian item transaksi tidak valid.");
    const businessDate = String(firstSale.businessDate || dayKeyFromTimestamp(firstSale.createdAt) || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) throw new Error("Tanggal transaksi tidak valid. Hubungi Admin untuk pemeriksaan manual.");

    const menuRefs = menuItems.map(item => doc(db, "menus", String(item.menuId || "")));
    const archiveRefs = menuItems.map(item => doc(db, "menuArchives", String(item.menuId || "")));
    const movementRefs = menuItems.map(() => doc(collection(db, "stockMovements")));
    const cashflowRefs = hasCashflowLink ? [doc(db, "cashflows", firstSale.cashflowId)] : [];
    const partnerSaleRefs = hasPartnerSaleLinks
      ? firstSale.partnerSaleIds.map(id => doc(db, "partnerSales", String(id)))
      : [];

    // Transaksi lama sebelum v1.8 belum menyimpan referensi langsung. Cari tautannya
    // dengan ID transaksi; fallback ini hanya dijalankan oleh Admin/SPV.
    if (!cashflowRefs.length && ["superadmin", "spv"].includes(profile.role)) {
      const legacyCashflows = await getDocs(branchQuery("cashflows", where("transactionId", "==", transactionId)));
      cashflowRefs.push(...legacyCashflows.docs.map(row => doc(db, "cashflows", row.id)));
    }
    if (!hasPartnerSaleLinks && ["superadmin", "spv"].includes(profile.role)) {
      const legacyPartnerSales = await getDocs(branchQuery("partnerSales", where("transactionId", "==", transactionId)));
      partnerSaleRefs.push(...legacyPartnerSales.docs.map(row => doc(db, "partnerSales", row.id)));
    }
    const estimatedCancelWrites = 1 + (menuItems.length * 2) + cashflowRefs.length + partnerSaleRefs.length;
    if (estimatedCancelWrites > 500) throw new Error("Rincian transaksi melebihi kapasitas aman pembatalan Firestore. Hubungi Admin untuk penanganan transaksi ini.");

    const closingRef = doc(db, "dailyClosings", businessDate);
    const stockBusinessDate = jakartaDateKey(new Date());
    const stockClosingRef = doc(db, "dailyClosings", stockBusinessDate);
    return await runTransaction(db, async tx => {
      const saleSnap = await tx.get(saleRef);
      const closingSnap = await tx.get(closingRef);
      const stockClosingSnap = stockBusinessDate === businessDate ? closingSnap : await tx.get(stockClosingRef);
      if (!saleSnap.exists() || saleSnap.data().status !== "completed") throw new Error("Transaksi sudah diproses oleh pengguna lain. Stok tidak ditambahkan dua kali.");
      const sale = saleSnap.data();
      if (profile.role === "cashier" && sale.cashierUid !== actorUid) throw new Error("Kasir hanya dapat membatalkan transaksi miliknya sendiri.");
      if ((closingSnap.exists() && ["closing", "closed", "reopening"].includes(closingSnap.data().status))
        || (stockClosingSnap.exists() && ["closing", "closed", "reopening"].includes(stockClosingSnap.data().status))) {
        throw new Error("Tanggal transaksi atau hari berjalan sudah masuk proses/selesai closing. Transaksi tidak dapat dibatalkan.");
      }

      const refsToRead = [...menuRefs, ...archiveRefs, ...cashflowRefs, ...partnerSaleRefs];
      const reads = await Promise.all(refsToRead.map(ref => tx.get(ref)));
      let cursor = 0;
      const liveMenuSnaps = reads.slice(cursor, cursor += menuRefs.length);
      const archiveMenuSnaps = reads.slice(cursor, cursor += archiveRefs.length);
      const menuSnaps = liveMenuSnaps.map((snap, index) => snap.exists() ? snap : archiveMenuSnaps[index]);
      const menuWriteRefs = liveMenuSnaps.map((snap, index) => snap.exists() ? menuRefs[index] : archiveRefs[index]);
      const cashflowSnaps = reads.slice(cursor, cursor += cashflowRefs.length);
      const partnerSnaps = reads.slice(cursor, cursor + partnerSaleRefs.length);
      const createdAt = serverTimestamp();
      const cancelMovementIds = [];

      for (let i = 0; i < menuItems.length; i += 1) {
        const menuItem = menuItems[i], menuSnap = menuSnaps[i];
        if (!menuSnap.exists()) throw new Error(`Menu ${menuItem.name || "transaksi"} tidak ditemukan. Hubungi Admin untuk pemeriksaan manual.`);
        const menu = menuSnap.data();
        const isLiveMenu = liveMenuSnaps[i].exists();
        const qty = Number(menuItem.qty);
        if (!Number.isInteger(qty) || qty < 1) throw new Error("Jumlah item pada transaksi tidak valid.");
        const stockBefore = isLiveMenu && isPartnerStockMenu(menu)
          ? menuStockForDate(menu, stockBusinessDate, false) : Number(menu.stock || 0);
        const stockAfter = stockBefore + qty;
        if (!Number.isSafeInteger(stockAfter)) throw new Error(`Stok ${menu.name} melebihi batas angka yang aman.`);
        const movementRef = movementRefs[i];
        cancelMovementIds.push(movementRef.id);
        tx.update(menuWriteRefs[i], { stock: stockAfter, ...(isLiveMenu && isPartnerStockMenu(menu) ? { stockBusinessDate } : {}), updatedAt: createdAt, lastMovementId: movementRef.id });
        setBranchTransaction(tx, movementRef, {
          type: "sale_cancel", qty, businessDate: stockBusinessDate, menuId: menuItem.menuId, menuName: menu.name || menuItem.name || "Menu",
          partnerId: menu.partnerId || menuItem.partnerId || null, partnerName: menu.partnerName || menuItem.partnerName || "—",
          stockBefore, stockAfter, transactionId, transactionCode: sale.transactionCode || transactionId,
          actorUid, actorName, note: "Pengembalian stok akibat pembatalan transaksi", createdAt
        });
      }

      tx.update(saleRef, {
        status: "cancelled", cancelledAt: createdAt, cancelledBy: actorUid,
        cancelledByName: actorName, cancelBusinessDate: businessDate,
        cancelReason: String(payload.reason || "Dibatalkan melalui riwayat transaksi."),
        cancelMovementIds
      });
      cashflowRefs.forEach((ref, index) => {
        if (cashflowSnaps[index]?.exists()) tx.update(ref, {
          status: "cancelled", cancelledAt: createdAt, cancelledBy: actorUid, cancelledByName: actorName
        });
      });
      partnerSaleRefs.forEach((ref, index) => {
        if (partnerSnaps[index]?.exists()) tx.update(ref, {
          status: "cancelled", cancelledAt: createdAt, cancelledBy: actorUid, cancelledByName: actorName
        });
      });
      return { transactionId, transactionCode: sale.transactionCode || transactionId, restoredItems: menuItems.length };
    });
  }

  if (name === "receiveStock") {
    if (!payload.requestId) {
      return callAuthenticatedHttpFunction(
        RECEIVE_MANUAL_STOCK_HTTP_URL,
        { ...payload, branchId: effectiveBranchId() || payload.branchId || null },
        "memvalidasi dan menyimpan input stok manual",
        "input stok manual"
      );
    }
    if (payload.requestId) {
      if (!currentUser?.getIdToken) throw new Error("Sesi login tidak tersedia. Silakan login kembali.");
      const requestPayload = {
        ...payload,
        branchId: effectiveBranchId() || payload.branchId || null
      };
      const phaseLabel = "menghubungi server penerimaan stok";
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60000);
      let response;

      try {
        const idToken = await currentUser.getIdToken();
        response = await fetch(RECEIVE_STOCK_HTTP_URL, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${idToken}`
          },
          body: JSON.stringify({ data: requestPayload }),
          signal: controller.signal
        });
      } catch (fetchError) {
        const detail = fetchError?.name === "AbortError"
          ? "Permintaan ke server penerimaan stok melewati batas 60 detik."
          : `Browser tidak menerima respons dari server penerimaan stok (${fetchError?.message || "Failed to fetch"}). Periksa endpoint Cloud Functions, CORS, dan koneksi perangkat.`;
        const error = new Error(detail);
        error.code = "functions/unavailable";
        error.kalapStockPhase = phaseLabel;
        error.cause = fetchError;
        throw error;
      } finally {
        clearTimeout(timeoutId);
      }

      const responseText = await response.text();
      let responseBody = null;
      try { responseBody = responseText ? JSON.parse(responseText) : null; } catch (_) {}

      if (!response.ok) {
        const serverError = responseBody?.error || {};
        const baseMessage = serverError.message
          || (response.status === 404
            ? "Endpoint receiveStockHttp belum ditemukan. Deploy Cloud Function receiveStockHttp terlebih dahulu."
            : `Server penerimaan stok mengembalikan HTTP ${response.status}.`);
        const diagnosticMessage = String(serverError.details?.sourceMessage || "").trim();
        const error = new Error(diagnosticMessage
          ? `${baseMessage} Detail teknis server: ${diagnosticMessage.slice(0, 220)}`
          : baseMessage);
        error.code = `functions/${serverError.status || (response.status >= 500 ? "internal" : "unknown")}`;
        error.details = serverError.details || {};
        error.kalapStockPhase = error.details?.phase || "memvalidasi dan menyimpan penerimaan di server";
        throw error;
      }

      if (!responseBody || !responseBody.data || typeof responseBody.data !== "object") {
        const error = new Error("Server merespons, tetapi format hasil penerimaan stok tidak sesuai.");
        error.code = "functions/internal";
        error.kalapStockPhase = "membaca respons server penerimaan stok";
        throw error;
      }
      return responseBody.data;
    }
    let stockPhase = "memvalidasi tanggal dan akun";
    try {
    stockPhase = "memverifikasi profil Superadmin/SPV di server";
    const liveStaffProfile = await verifyLiveStaffProfile(actorUid, ["superadmin", "spv"]);
    requireRole("superadmin", "spv");
    const isSuperadminActor = liveStaffProfile.role === "superadmin";
    const requestId = payload.requestId ? String(payload.requestId) : null;
    const assignedBranchId = String(liveStaffProfile.branchId || "").trim();
    // SPV selalu menggunakan cabang yang tersimpan pada profil server, bukan
    // branchId dari UI/payload. Superadmin tetap dapat memilih workspace cabang.
    const requestedBranchId = isSuperadminActor
      ? String(payload.branchId || effectiveBranchId() || "").trim()
      : assignedBranchId;
    if (!requestedBranchId) throw new Error("Pilih cabang sebelum menerima atau memasukkan stok.");
    if (!isSuperadminActor && payload.branchId
      && String(payload.branchId).trim() !== assignedBranchId) {
      throw new Error("Akun SPV hanya dapat menerima stok pada cabang yang ditugaskan.");
    }
    const todayKey = jakartaDateKey(new Date());
    // Penerimaan pengajuan oleh Admin maupun SPV dicatat pada hari berjalan.
    // Pengajuan yang sudah kedaluwarsa tetap dapat diproses oleh SPV cabang
    // terkait tanpa mengubah kembali tanggal operasional yang telah ditutup.
    const businessDate = requestId
      ? todayKey : String(payload.businessDate || todayKey).trim();
    const selectedDate = dateFromKey(businessDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)
      || Number.isNaN(selectedDate.getTime()) || jakartaDateKey(selectedDate) !== businessDate) {
      throw new Error("Tanggal input stok tidak valid.");
    }
    if (businessDate < todayKey) throw new Error("Input stok tidak dapat dilakukan untuk tanggal yang sudah lewat.");
    const isFutureSchedule = businessDate > todayKey;
    const closingRef = firestoreDoc(db, "dailyClosings", branchClosingId(businessDate, requestedBranchId));
    const menuId = String(payload.menuId || "");
    const requestedQty = Number(payload.qty);
    if (!menuId || !Number.isInteger(requestedQty) || requestedQty < 1 || requestedQty > 100000) throw new Error("Jumlah stok tidak valid.");
    // Input manual tetap menjalankan sinkronisasi harian seperti sebelumnya.
    // Persetujuan Mitra tidak menjalankan rollover seluruh katalog. Jika saldo
    // menu belum sesuai tanggal berjalan, ledger satu menu/cabang diambil dari
    // server sebelum transaksi; dokumen menu tetap divalidasi di dalam transaksi.
    if (!isFutureSchedule && !requestId) {
      stockPhase = "menyelaraskan saldo stok mitra hari berjalan dari catatan pergerakan";
      await rolloverPartnerStocksForDate(businessDate);
      stockPhase = "memeriksa pengajuan stok yang kedaluwarsa";
      await expireStaleStockRequestsForDate(businessDate);
    }
    if (isFutureSchedule && requestId) throw new Error("Pengajuan Mitra hanya dapat disetujui pada tanggal pengajuan. Untuk tanggal mendatang, gunakan input manual.");
    // Persetujuan tidak bergantung pada listener realtime. Query ledger dilakukan
    // dengan getDocsFromServer sebelum transaksi; transaksi kemudian membaca ulang
    // dokumen menu sebagai pemeriksaan konflik sebelum saldo dan status ditulis.
    const menuRef = doc(db, "menus", menuId);
    const lockRef = doc(db, "stockRequestLocks", menuId);
    const movementRef = doc(collection(db, "stockMovements"));

    // Firestore Web SDK Transaction.get() hanya menerima DocumentReference,
    // bukan Query. Ambil query ledger/jadwal dari server sebelum transaksi.
    // Dokumen menu tetap dibaca di dalam transaksi sebagai titik konflik:
    // seluruh operasi stok juga memperbarui dokumen menu, sehingga perubahan
    // bersamaan membuat transaksi diulang dan saldo terbaru dipakai.
    let preparedLedgerRows = null;
    let preparedScheduledRows = null;

    if (isFutureSchedule) {
      stockPhase = "membaca jadwal stok cabang terpilih dari server";
      const scheduledMovementsQuery = branchQueryForBranch(
        "stockMovements", requestedBranchId,
        where("businessDate", "==", businessDate),
        limit(10000)
      );
      const scheduledMovementsSnap = await getDocsFromServer(scheduledMovementsQuery);
      if (scheduledMovementsSnap.size >= 10000) {
        throw new Error("Catatan jadwal stok untuk cabang ini melebihi batas pemeriksaan aman. Input dibatalkan agar saldo tidak salah hitung.");
      }
      preparedScheduledRows = scheduledMovementsSnap.docs.map(item => ({ id: item.id, ...item.data() }));
    } else if (requestId) {
      stockPhase = "memeriksa tanggal saldo menu dari server";
      const preflightMenuSnap = await getDocFromServer(menuRef);
      if (!preflightMenuSnap.exists()) throw new Error("Menu tidak ditemukan.");
      const preflightMenu = preflightMenuSnap.data();

      if (isPartnerStockMenu(preflightMenu)
        && String(preflightMenu.stockBusinessDate || "") !== businessDate) {
        stockPhase = "membaca ledger menu dan cabang terpilih dari server sebelum transaksi";
        // Ambil ledger untuk cabang, menu, dan tanggal terkait saja. Query pertama
        // mencakup dokumen baru serta jadwal stok; query kedua mempertahankan
        // kompatibilitas catatan lama yang belum memiliki field businessDate.
        // Kedua jalur memakai composite index yang sudah ada di firestore.indexes.json.
        const ledgerStart = dateFromKey(businessDate);
        const ledgerEnd = new Date(ledgerStart.getTime() + 86400000);
        const movementLedgerQueries = [
          branchQueryForBranch(
            "stockMovements", requestedBranchId,
            where("menuId", "==", menuId),
            where("businessDate", "==", businessDate),
            limit(10000)
          ),
          branchQueryForBranch(
            "stockMovements", requestedBranchId,
            where("menuId", "==", menuId),
            where("createdAt", ">=", ledgerStart),
            where("createdAt", "<", ledgerEnd),
            orderBy("createdAt", "desc"),
            limit(10000)
          )
        ];
        const movementLedgerSnaps = await Promise.all(movementLedgerQueries.map(query => getDocsFromServer(query)));
        const movementLedgerDocs = new Map();
        movementLedgerSnaps.forEach(snapshot => snapshot.docs.forEach(item => movementLedgerDocs.set(item.id, item)));
        if (movementLedgerDocs.size >= 10000) {
          throw new Error("Catatan ledger untuk menu ini melebihi 9.999 pergerakan. Penerimaan dibatalkan agar saldo tidak salah hitung.");
        }
        preparedLedgerRows = [...movementLedgerDocs.values()]
          .map(item => ({ id: item.id, ...item.data() }))
          .filter(row => movementBelongsToBusinessDate(row, businessDate));
      }
    }

    if (!requestId) {
      stockPhase = "memeriksa pengajuan lain untuk menu yang dipilih";
      // Pengajuan yang menunggu pada tanggal target tetap mencegah stok ganda.
      const legacyRequests = await getDocs(branchQuery("stockRequests", where("menuId", "==", menuId)));
      const legacyPending = legacyRequests.docs.find(snapshot => ["pending", "revised"].includes(snapshot.data().status)
        && String(snapshot.data().businessDate || dayKeyFromTimestamp(snapshot.data().createdAt)) === businessDate);
      if (legacyPending) throw new Error(`Menu ini masih memiliki pengajuan ${Number(legacyPending.data().qty || 0)} unit yang menunggu persetujuan. Setujui atau tolak pengajuan tersebut, bukan input manual.`);
    }
    stockPhase = isFutureSchedule
      ? "menyimpan jadwal stok mendatang"
      : "menyimpan saldo menu dan catatan stok masuk";
    let shouldReleaseAcceptedRequestLock = false;
    const transactionResult = await runTransaction(db, async tx => {
      // Semua tx.get di blok ini harus berupa DocumentReference.
      const [closingSnap, menuSnap, lockSnap] = await Promise.all([
        tx.get(closingRef), tx.get(menuRef), tx.get(lockRef)
      ]);
      if (closingSnap.exists() && ["closing", "closed", "reopening"].includes(String(closingSnap.data().status || ""))
        && !isSuperadminActor) {
        throw new Error("Closing harian sudah dilakukan. Input stok baru tersedia setelah tanggal closing dibuka.");
      }
      if (!menuSnap.exists()) throw new Error("Menu tidak ditemukan.");
      const menu = menuSnap.data();
      if (menu.active === false && !isSuperadminActor) throw new Error("Menu ini sudah nonaktif dan tidak dapat menerima stok.");
      if (isFutureSchedule && !isPartnerStockMenu(menu)) {
        throw new Error("Penjadwalan stok mendatang hanya tersedia untuk menu mitra agar saldo otomatis aktif pada tanggal yang dipilih.");
      }
      let qty = requestedQty;
      let stockDelta = requestedQty;
      let movementQty = requestedQty;
      let movementType = "in";
      let adjustmentType = null;
      let requestData = null;
      let adjustmentBaseRef = null;
      if (requestId) {
        const requestSnap = await tx.get(doc(db, "stockRequests", requestId));
        if (!requestSnap.exists()) throw new Error("Pengajuan stok tidak ditemukan.");
        requestData = requestSnap.data();
        const requestBusinessDate = String(requestData.businessDate || dayKeyFromTimestamp(requestData.createdAt));
        const requestBranchId = String(requestData.branchId || menu.branchId || DEFAULT_BRANCH_ID);
        if (requestBranchId !== requestedBranchId || String(menu.branchId || DEFAULT_BRANCH_ID) !== requestedBranchId) {
          throw new Error("Cabang pengajuan tidak cocok dengan cabang menu. Muat ulang data cabang sebelum menerima stok.");
        }
        const requestStillOpen = ["pending", "revised", "expired"].includes(requestData.status);
        if (requestBusinessDate !== businessDate && !isSuperadminActor && requestData.status !== "expired") {
          throw new Error("Pengajuan dari hari sebelumnya sudah kedaluwarsa. Mitra perlu membuat pengajuan baru.");
        }
        if (!requestStillOpen || requestData.menuId !== menuId
          || (!isSuperadminActor && requestData.partnerId !== menu.partnerId)
          || (!isSuperadminActor && lockSnap.exists() && lockSnap.data().requestId !== requestId)) {
          throw new Error("Pengajuan stok sudah diproses atau datanya tidak cocok.");
        }
        qty = Number(requestData.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > 100000) throw new Error("Jumlah pada pengajuan tidak valid.");
        if (requestData.requestType === "adjustment") {
          const baseRequestId = String(requestData.baseRequestId || "").trim();
          if (!baseRequestId) throw new Error("Catatan stok sumber untuk koreksi ini tidak ditemukan.");
          adjustmentBaseRef = doc(db, "stockRequests", baseRequestId);
          const baseRequestSnap = await tx.get(adjustmentBaseRef);
          if (!baseRequestSnap.exists() || baseRequestSnap.data().status !== "received"
            || (!isSuperadminActor && baseRequestSnap.data().latestAdjustmentRequestId)) {
            throw new Error("Riwayat stok sumber sudah tidak tersedia atau sudah dikoreksi melalui pengajuan lain.");
          }
          if (baseRequestSnap.data().menuId !== menuId
            || (!isSuperadminActor && baseRequestSnap.data().partnerId !== requestData.partnerId)) {
            throw new Error("Riwayat koreksi tidak cocok dengan menu dan mitra.");
          }
          const baseBusinessDate = String(baseRequestSnap.data().businessDate || dayKeyFromTimestamp(baseRequestSnap.data().receivedAt || baseRequestSnap.data().createdAt));
          if (baseBusinessDate !== businessDate && !isSuperadminActor) {
            throw new Error("Koreksi stok dari hari sebelumnya tidak dapat diterapkan ke stok hari ini. Buat pengajuan stok baru.");
          }
          stockDelta = Number(requestData.deltaQty);
          if (!Number.isSafeInteger(stockDelta) || stockDelta === 0) throw new Error("Selisih penyesuaian stok tidak valid.");
          movementType = "adjustment";
          movementQty = Math.abs(stockDelta);
          adjustmentType = stockDelta > 0 ? "ditambah" : "dikurang";
        } else {
          stockDelta = qty;
          movementQty = qty;
        }
      } else if (!isFutureSchedule && lockSnap.exists()) {
        throw new Error("Mitra sudah memiliki pengajuan stok untuk menu ini. Buka Pengajuan Stok lalu setujui atau tolak pengajuan tersebut agar tidak terjadi stok ganda.");
      }
      let stockBefore;
      if (isFutureSchedule) {
        const scheduledRows = (preparedScheduledRows || [])
          .filter(row => String(row.menuId || "") === menuId && movementBusinessDate(row) === businessDate);
        stockBefore = Math.max(0, scheduledRows.reduce((sum, row) => sum + movementStockDelta(row), 0));
      } else {
        if (requestId && isPartnerStockMenu(menu)
          && String(menu.stockBusinessDate || "") !== businessDate) {
          stockPhase = "memvalidasi ledger menu dan cabang terpilih dengan transaksi";
          if (!Array.isArray(preparedLedgerRows)) {
            throw new Error("Tanggal saldo menu berubah ketika pengajuan sedang diproses. Muat ulang pengajuan lalu coba terima kembali.");
          }
          const ledgerBalance = preparedLedgerRows.reduce((sum, row) => {
            const delta = movementStockDelta(row);
            if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(sum + delta)) {
              throw new Error("Catatan ledger memiliki jumlah yang tidak valid. Penerimaan dibatalkan agar saldo tidak berubah keliru.");
            }
            return sum + delta;
          }, 0);
          stockBefore = Math.max(0, ledgerBalance);
        } else {
          stockBefore = menuStockForDate(menu, businessDate, false);
        }
      }
      const stockAfter = stockBefore + stockDelta;
      if (!Number.isSafeInteger(stockAfter) || stockAfter < 0) {
        throw new Error(stockDelta < 0
          ? `Stok tersedia hanya ${integer(stockBefore)} unit. Pengurangan ${integer(Math.abs(stockDelta))} unit tidak dapat dilakukan karena stok tidak mencukupi.`
          : "Jumlah stok melebihi batas angka yang aman.");
      }
      const createdAt = serverTimestamp();
      const manualStockInputDates = !requestId
        ? [...new Set([
            ...(Array.isArray(menu.manualStockInputDates)
              ? menu.manualStockInputDates.filter(value => /^\d{4}-\d{2}-\d{2}$/.test(String(value)) && String(value) >= todayKey)
              : []),
            businessDate
          ])].sort()
        : null;
      if (!isFutureSchedule) {
        stockPhase = "memperbarui saldo menu untuk penerimaan pengajuan";
        tx.update(menuRef, {
          stock: stockAfter,
          ...(isPartnerStockMenu(menu) ? { stockBusinessDate: businessDate } : {}),
          ...(manualStockInputDates ? { manualStockInputDates } : {}),
          updatedAt: createdAt, lastMovementId: movementRef.id
        });
      } else if (manualStockInputDates) {
        // Simpan penanda jadwal manual tanpa mengubah saldo sebelum tanggal target.
        tx.update(menuRef, { manualStockInputDates });
      }
      stockPhase = "membuat catatan pergerakan penerimaan stok";
      setBranchTransaction(tx, movementRef, {
        type: movementType, qty: movementQty, businessDate,
        ...(isFutureSchedule ? { scheduledForFuture: true } : {}),
        ...(movementType === "adjustment" ? { adjustmentDelta: stockDelta, changeType: adjustmentType } : {}),
        menuId, menuName: menu.name, partnerId: menu.partnerId || null,
        partnerName: menu.partnerName || "—", stockBefore, stockAfter,
        note: String(payload.note || (movementType === "adjustment" ? `Koreksi stok mitra: ${adjustmentType}` : "")),
        source: requestId ? (movementType === "adjustment" ? "partner_stock_adjustment" : "partner_request") : "manual",
        branchId: requestedBranchId, requestId, actorUid, actorName, createdAt
      });
      if (requestId) {
        stockPhase = "mengubah status pengajuan menjadi diterima";
        tx.update(doc(db, "stockRequests", requestId), {
          status: "received", receivedAt: createdAt, receivedBy: actorUid,
          receivedByName: actorName, receivedQty: qty, receivedDelta: stockDelta, movementId: movementRef.id
        });
        if (adjustmentBaseRef) {
          stockPhase = "memperbarui hubungan batch dengan koreksi yang diterima";
          tx.update(adjustmentBaseRef, {
            latestAdjustmentRequestId: requestId, adjustmentAcceptedAt: createdAt, adjustmentAcceptedBy: actorUid
          });
        }
        if (lockSnap.exists() && String(lockSnap.data().requestId || "") === requestId) {
          // Lock dilepas setelah transaksi penerimaan commit. Ini menghindari
          // aturan Firestore saling bergantung antara update request dan delete lock.
          shouldReleaseAcceptedRequestLock = true;
        }
      }
      stockPhase = "menyimpan transaksi penerimaan stok ke Firebase";
      return { menuName: menu.name, stockBefore, stockAfter, qty, stockDelta, requestId, adjustmentType, businessDate, scheduledForFuture: isFutureSchedule };
    });

    // Commit stok/status terlebih dahulu. Setelah request benar-benar berstatus
    // received di server, baru hapus lock dengan Rules yang memvalidasi request itu.
    if (requestId && shouldReleaseAcceptedRequestLock) {
      stockPhase = "melepas pengunci setelah penerimaan stok tersimpan";
      try {
        const currentLock = await getDocFromServer(lockRef);
        if (currentLock.exists() && String(currentLock.data().requestId || "") === requestId) {
          await deleteDoc(lockRef);
        }
      } catch (lockError) {
        console.error("Stok sudah tersimpan, tetapi pengunci pengajuan belum berhasil dilepas:", lockError);
        transactionResult.lockReleasePending = true;
        transactionResult.lockReleaseErrorCode = String(lockError?.code || "");
      }
    }
    return transactionResult;
    } catch (error) {
      try { error.kalapStockPhase = stockPhase; } catch (_) {}
      throw error;
    }
  }
  if (name === "reviseStockRequest") {
    let revisionPhase = "memeriksa akun dan pengajuan koreksi";
    try {
    const liveStaffProfile = await verifyLiveStaffProfile(actorUid, ["superadmin", "spv"]);
    requireRole("superadmin", "spv");
    const isSuperadminActor = liveStaffProfile.role === "superadmin";
    const requestId = String(payload.requestId || "").trim();
    const qty = Number(payload.qty);
    const revisionNote = String(payload.note || "").trim().slice(0, 160);
    if (!requestId || !Number.isInteger(qty) || qty < 1 || qty > 100000) throw new Error("Jumlah revisi harus berupa bilangan bulat lebih dari 0.");
    revisionPhase = "memvalidasi hubungan koreksi dengan batch sumber";
    await runTransaction(db, async tx => {
      const requestRef = doc(db, "stockRequests", requestId);
      const requestSnap = await tx.get(requestRef);
      if (!requestSnap.exists()) throw new Error("Pengajuan stok tidak ditemukan.");
      const requestData = requestSnap.data();
      if (!["pending", "revised"].includes(requestData.status)
        && !(isSuperadminActor && requestData.status === "expired")) {
        throw new Error("Hanya pengajuan yang masih menunggu keputusan yang dapat direvisi.");
      }
      const oldRequestedQty = Number(requestData.qty || 0);
      const isAdjustment = requestData.requestType === "adjustment";
      const baselineQty = isAdjustment ? Number(requestData.previousQty) : oldRequestedQty;
      if (!Number.isSafeInteger(baselineQty) || baselineQty < 1) throw new Error("Jumlah dasar pengajuan tidak valid. Periksa riwayat stok sumber.");
      // Pertahankan nilai dasar persis seperti tersimpan agar cocok dengan
      // pemeriksaan equality Firestore untuk dokumen lama (termasuk tipe angka lama).
      const preservedPreviousQty = isAdjustment ? requestData.previousQty : requestData.qty;
      if (isAdjustment) {
        revisionPhase = "memeriksa batch sumber dan pengunci koreksi";
        const baseRequestId = String(requestData.baseRequestId || "").trim();
        if (!baseRequestId) throw new Error("Riwayat stok sumber untuk koreksi ini tidak ditemukan.");
        const baseSnap = await tx.get(doc(db, "stockRequests", baseRequestId));
        if (!baseSnap.exists()) throw new Error("Riwayat stok sumber sudah tidak tersedia.");
        const base = baseSnap.data();
        if (base.status !== "received" || base.menuId !== requestData.menuId
          || (!isSuperadminActor && base.partnerId !== requestData.partnerId)) {
          throw new Error("Koreksi tidak lagi terhubung dengan batch stok yang diterima.");
        }
        // Superadmin aktif boleh merevisi pengajuan yang sudah kedaluwarsa,
        // sedang terkunci, atau memiliki koreksi terdahulu; SPV tetap mengikuti pengunci operasional.
        if (!isSuperadminActor && base.latestAdjustmentRequestId && base.latestAdjustmentRequestId !== requestId) {
          throw new Error("Batch sumber sudah memiliki koreksi lain yang diterima.");
        }
        const lockSnap = await tx.get(doc(db, "stockRequestLocks", String(requestData.menuId || "")));
        if (!isSuperadminActor && lockSnap.exists() && lockSnap.data().requestId !== requestId) {
          throw new Error("Menu sedang dikunci oleh pengajuan stok lain. Selesaikan pengajuan tersebut terlebih dahulu.");
        }
      }
      if (isAdjustment && qty === baselineQty) throw new Error("Jumlah koreksi tidak boleh sama dengan jumlah stok sebelumnya.");
      const changeType = qty > baselineQty ? "ditambah" : qty < baselineQty ? "dikurang" : "diedit";
      revisionPhase = "menyimpan jumlah revisi dan delta koreksi di Firestore";
      const changedAt = serverTimestamp();
      tx.update(requestRef, {
        previousQty: preservedPreviousQty, qty, status: "revised", revisionNote, changeType,
        changeQty: Math.abs(qty - baselineQty), ...(isAdjustment ? { deltaQty: qty - baselineQty } : {}),
        changedAt, changedBy: actorUid,
        revisedAt: changedAt, revisedBy: actorUid, revisedByName: actorName
      });
    });
    return { requestId, qty };
    } catch (error) {
      try { error.kalapStockPhase = revisionPhase; } catch (_) {}
      throw error;
    }
  }

  if (name === "rejectStockRequest") {
    await verifyLiveStaffProfile(actorUid, ["superadmin", "spv"]);
    requireRole("superadmin", "spv");
    const requestId = String(payload.requestId || "");
    const reason = String(payload.reason || "").trim().slice(0, 160);
    if (!requestId) throw new Error("Pengajuan stok tidak valid.");
    await runTransaction(db, async tx => {
      const requestRef = doc(db, "stockRequests", requestId);
      const requestSnap = await tx.get(requestRef);
      if (!requestSnap.exists()) throw new Error("Pengajuan stok tidak ditemukan.");
      const requestData = requestSnap.data();
      if (!["pending", "revised"].includes(requestData.status)) throw new Error("Pengajuan ini sudah diproses.");
      const lockRef = doc(db, "stockRequestLocks", String(requestData.menuId || ""));
      const lockSnap = await tx.get(lockRef);
      tx.update(requestRef, {
        status: "rejected", rejectReason: reason || "Ditolak oleh tim operasional.",
        rejectedAt: serverTimestamp(), rejectedBy: actorUid, rejectedByName: actorName
      });
      if (lockSnap.exists() && lockSnap.data().requestId === requestId) tx.delete(lockRef);
    });
    return { requestId };
  }

  if (name === "createStockRequest") {
    requireRole("partner");
    const partnerId = profile.partnerId;
    const menuId = String(payload.menuId || "");
    const requestedBranchId = String(payload.branchId || "").trim();
    const qty = Number(payload.qty);
    if (!partnerId || !menuId || !requestedBranchId || !Number.isInteger(qty) || qty < 1 || qty > 100000) throw new Error("Data pengajuan stok tidak valid. Pilih menu, cabang, dan jumlah terlebih dahulu.");
    const menuRef = doc(db, "menus", menuId);
    const branchRef = doc(db, "branches", requestedBranchId);
    const requestRef = doc(collection(db, "stockRequests"));
    const lockRef = doc(db, "stockRequestLocks", menuId);
    const businessDate = jakartaDateKey(new Date());
    // Lepaskan pengajuan pending/revisi dari hari sebelumnya agar mitra dapat membuat pengajuan baru.
    const existingLock = await getDoc(lockRef);
    if (existingLock.exists()) {
      const existingRequestId = String(existingLock.data().requestId || "");
      if (existingRequestId) {
        const existingRequestRef = doc(db, "stockRequests", existingRequestId);
        const existingRequestSnap = await getDoc(existingRequestRef);
        if (existingRequestSnap.exists()) {
          const existing = existingRequestSnap.data();
          const existingDate = String(existing.businessDate || dayKeyFromTimestamp(existing.createdAt));
          if (["pending", "revised"].includes(String(existing.status || "").toLowerCase()) && existingDate < businessDate) {
            await runTransaction(db, async tx => {
              const [currentLock, currentRequest] = await Promise.all([tx.get(lockRef), tx.get(existingRequestRef)]);
              if (!currentLock.exists() || currentLock.data().requestId !== existingRequestId || !currentRequest.exists()) return;
              const row = currentRequest.data();
              if (!["pending", "revised"].includes(String(row.status || "").toLowerCase())
                || String(row.businessDate || dayKeyFromTimestamp(row.createdAt)) >= businessDate) return;
              tx.update(existingRequestRef, {
                status: "expired", expiredAt: serverTimestamp(), expiredBy: actorUid,
                expiredByName: actorName, expiredForBusinessDate: businessDate
              });
              tx.delete(lockRef);
            });
          }
        }
      }
    }
    const result = await runTransaction(db, async tx => {
      const [menuSnap, branchSnap, lockSnap] = await Promise.all([
        tx.get(menuRef), tx.get(branchRef), tx.get(lockRef)
      ]);
      if (!menuSnap.exists()) throw new Error("Menu tidak ditemukan.");
      if (!branchSnap.exists() || branchSnap.data().active === false) throw new Error("Cabang tujuan tidak ditemukan atau sudah tidak aktif.");
      const menu = menuSnap.data();
      const branchId = String(menu.branchId || DEFAULT_BRANCH_ID);
      if (requestedBranchId !== branchId) throw new Error("Menu yang dipilih bukan menu untuk cabang tujuan. Pilih menu yang terdaftar pada cabang tersebut.");
      const branchName = String(branchSnap.data().name || requestedBranchId);
      const summaryRef = firestoreDoc(db, "dailyClosings", branchClosingId(businessDate, branchId), "partnerSummaries", partnerId);
      const summarySnap = await tx.get(summaryRef);
      if (summarySnap.exists() && summarySnap.data().status === "closed") {
        throw new Error("Closing hari ini sudah selesai. Pengajuan stok baru tersedia pada hari berikutnya.");
      }
      if (menu.partnerId !== partnerId || menu.active === false) throw new Error("Anda hanya dapat mengajukan stok untuk menu aktif milik sendiri.");
      const manualStockInputDates = Array.isArray(menu.manualStockInputDates) ? menu.manualStockInputDates.map(String) : [];
      let teamManualStockAlreadyEntered = manualStockInputDates.includes(businessDate);
      const lastMovementId = String(menu.lastMovementId || "").trim();
      if (!teamManualStockAlreadyEntered && lastMovementId) {
        const lastMovementSnap = await tx.get(doc(db, "stockMovements", lastMovementId));
        if (lastMovementSnap.exists()) {
          const lastMovement = lastMovementSnap.data();
          teamManualStockAlreadyEntered = lastMovement.source === "manual"
            && lastMovement.type === "in"
            && !lastMovement.voided
            && !lastMovement.hiddenFromDaily
            && movementBusinessDate(lastMovement) === businessDate;
        }
      }
      if (teamManualStockAlreadyEntered) {
        throw new Error("STOK_SUDAH_DIINPUT_TIM: Stok untuk menu ini sudah diinput oleh tim hari ini. Pengajuan Mitra tidak dibuat agar tidak terjadi stok ganda.");
      }
      const partnerName = profile.partnerName || menu.partnerName || "Mitra";
      if (lockSnap.exists()) {
        const existingRequestId = String(lockSnap.data().requestId || "");
        if (!existingRequestId) throw new Error("Pengajuan lama masih terkunci. Hubungi Admin untuk memeriksanya.");
        const existingRef = doc(db, "stockRequests", existingRequestId);
        const existingSnap = await tx.get(existingRef);
        if (!existingSnap.exists()) throw new Error("Pengajuan sebelumnya belum ditemukan. Hubungi Admin untuk memeriksa pengunci stok.");
        const existing = existingSnap.data();
        if (existing.partnerId !== partnerId || existing.menuId !== menuId) throw new Error("Pengajuan aktif tidak cocok dengan menu ini.");
        if (String(existing.businessDate || dayKeyFromTimestamp(existing.createdAt)) !== businessDate) {
          throw new Error("Pengajuan sebelumnya berasal dari hari yang berbeda. Muat ulang halaman lalu kirim pengajuan baru.");
        }
        if (existing.requestType === "adjustment") throw new Error("Pengajuan edit stok untuk menu ini masih menunggu persetujuan. Tunggu keputusan Admin/SPV terlebih dahulu.");
        if (existing.status !== "pending") throw new Error("Pengajuan menu ini sudah direvisi atau diproses Admin/SPV. Tunggu keputusan sebelum menambahkan stok lagi.");
        const previousQty = Number(existing.qty || 0);
        const totalQty = previousQty + qty;
        if (!Number.isSafeInteger(totalQty) || totalQty > 100000) throw new Error("Total pengajuan melebihi batas 100.000 unit.");
        const createdAt = serverTimestamp();
        tx.update(existingRef, {
          previousQty, qty: totalQty, changeType: "ditambah", changeQty: qty,
          changedAt: createdAt, changedBy: actorUid, changedByName: actorName,
          note: String(payload.note || existing.note || "")
        });
        return { requestId: existingRequestId, merged: true, previousQty, qty: totalQty };
      }
      const createdAt = serverTimestamp();
      setBranchTransaction(tx, requestRef, { partnerId, partnerName, menuId, menuName: menu.name, qty, requestType: "stock", businessDate, branchId, branchName,
        note: String(payload.note || ""), status: "pending", createdAt, createdBy: actorUid });
      setBranchTransaction(tx, lockRef, { requestId: requestRef.id, menuId, partnerId, partnerName, businessDate, branchId, branchName, createdAt, createdBy: actorUid });
      return { requestId: requestRef.id, merged: false, qty };
    });
    return result;
  }

  if (name === "createStockAdjustmentRequest") {
    requireRole("partner");
    const partnerId = profile.partnerId;
    const baseRequestId = String(payload.requestId || "").trim();
    const targetQty = Number(payload.qty);
    if (!partnerId || !baseRequestId || !Number.isInteger(targetQty) || targetQty < 1 || targetQty > 100000) {
      throw new Error("Data koreksi stok tidak valid. Jumlah harus berupa bilangan bulat 1–100.000.");
    }
    const businessDate = jakartaDateKey(new Date());
    const baseRef = doc(db, "stockRequests", baseRequestId);
    const requestRef = doc(collection(db, "stockRequests"));
    const result = await runTransaction(db, async tx => {
      const baseSnap = await tx.get(baseRef);
      if (!baseSnap.exists()) throw new Error("Riwayat stok yang akan diedit tidak ditemukan.");
      const base = baseSnap.data();
      if (base.partnerId !== partnerId || base.status !== "received") throw new Error("Anda hanya dapat mengedit stok milik sendiri yang sudah diterima.");
      if (String(base.businessDate || dayKeyFromTimestamp(base.receivedAt || base.createdAt)) !== businessDate) {
        throw new Error("Batch stok dari hari sebelumnya sudah menjadi riwayat dan tidak dapat dikoreksi untuk stok hari ini.");
      }
      if (base.latestAdjustmentRequestId) throw new Error("Pengajuan stok ini sudah pernah dikoreksi. Gunakan riwayat koreksi terakhir untuk mengajukan perubahan berikutnya.");
      const menuId = String(base.menuId || "");
      const menuRef = doc(db, "menus", menuId);
      const lockRef = doc(db, "stockRequestLocks", menuId);
      const menuSnap = await tx.get(menuRef);
      if (!menuSnap.exists() || menuSnap.data().partnerId !== partnerId || menuSnap.data().active === false) {
        throw new Error("Menu sudah tidak aktif atau tidak tersedia untuk koreksi.");
      }
      const branchId = String(base.branchId || menuSnap.data().branchId || DEFAULT_BRANCH_ID);
      const summaryRef = firestoreDoc(db, "dailyClosings", branchClosingId(businessDate, branchId), "partnerSummaries", partnerId);
      const summarySnap = await tx.get(summaryRef);
      if (summarySnap.exists() && summarySnap.data().status === "closed") {
        throw new Error("Closing harian sudah dilakukan. Koreksi stok baru tersedia pada hari berikutnya.");
      }
      const lockSnap = await tx.get(lockRef);
      if (lockSnap.exists()) throw new Error("Menu ini masih memiliki pengajuan stok yang menunggu keputusan. Selesaikan pengajuan tersebut terlebih dahulu.");
      const previousQty = Number(base.receivedQty ?? base.qty);
      const deltaQty = targetQty - previousQty;
      if (!Number.isSafeInteger(previousQty) || previousQty < 1 || deltaQty === 0) {
        throw new Error(deltaQty === 0 ? "Jumlah baru sama dengan jumlah yang sudah diterima. Tidak ada perubahan untuk diajukan." : "Jumlah stok sebelumnya tidak valid.");
      }
      const createdAt = serverTimestamp();
      const partnerName = profile.partnerName || base.partnerName || menuSnap.data().partnerName || "Mitra";
      const changeType = deltaQty > 0 ? "ditambah" : "dikurang";
      setBranchTransaction(tx, requestRef, {
        partnerId, partnerName, menuId, menuName: base.menuName || menuSnap.data().name || "Menu",
        requestType: "adjustment", baseRequestId, previousQty, qty: targetQty, deltaQty,
        changeType, changeQty: Math.abs(deltaQty), note: String(payload.note || "").trim().slice(0, 160),
        status: "pending", businessDate, branchId, createdAt, createdBy: actorUid
      });
      setBranchTransaction(tx, lockRef, { requestId: requestRef.id, menuId, partnerId, partnerName, businessDate, branchId, createdAt, createdBy: actorUid });
      return { requestId: requestRef.id, previousQty, qty: targetQty, deltaQty, changeType };
    });
    return result;
  }

  if (name === "deleteReceivedStockRequest") {
    requireRole("superadmin");
    const requestId = String(payload.requestId || "").trim();
    if (!requestId) throw new Error("Riwayat pengajuan tidak valid.");
    const adjustmentHistory = await getDocs(branchQuery("stockRequests", where("baseRequestId", "==", requestId), limit(1)));
    if (!adjustmentHistory.empty) throw new Error("Catatan ini memiliki riwayat koreksi. Riwayat batch dipertahankan agar jejak koreksi tidak terputus.");
    await runTransaction(db, async tx => {
      const requestRef = doc(db, "stockRequests", requestId);
      const requestSnap = await tx.get(requestRef);
      if (!requestSnap.exists()) throw new Error("Riwayat pengajuan sudah tidak tersedia.");
      const requestData = requestSnap.data();
      if (requestData.status !== "received" || requestData.requestType === "adjustment") throw new Error("Hanya riwayat stok masuk yang sudah diterima yang dapat dihapus dari daftar.");
      if (requestData.latestAdjustmentRequestId) throw new Error("Catatan ini memiliki riwayat koreksi. Riwayat batch dipertahankan agar jejak koreksi tidak terputus.");
      const lockRef = doc(db, "stockRequestLocks", String(requestData.menuId || ""));
      const lockSnap = await tx.get(lockRef);
      if (lockSnap.exists()) throw new Error("Riwayat tidak dapat dihapus saat ada pengajuan stok lain yang masih menunggu untuk menu ini.");
      const movementId = String(requestData.movementId || "").trim();
      const movementRef = movementId ? doc(db, "stockMovements", movementId) : null;
      const movementSnap = movementRef ? await tx.get(movementRef) : null;
      if (movementSnap?.exists()) {
        const movement = movementSnap.data();
        if (!["in", "adjustment"].includes(movement.type) || movement.requestId !== requestId) {
          throw new Error("Catatan pergerakan stok tidak cocok dengan pengajuan ini.");
        }
        tx.update(movementRef, {
          hiddenFromDaily: true, hiddenAt: serverTimestamp(), hiddenBy: actorUid, hiddenByName: actorName
        });
      }
      tx.delete(requestRef);
    });
    return { requestId };
  }

  if (name === "editDailyStockMovement") {
    if (profile?.role === "spv") {
      return callAuthenticatedHttpFunction(
        EDIT_DAILY_STOCK_MOVEMENT_HTTP_URL,
        { ...payload, branchId: effectiveBranchId() || payload.branchId || null },
        "memvalidasi dan menyimpan revisi stok",
        "edit stok SPV"
      );
    }
    if (profile?.role === "superadmin") {
      return editDailyStockMovementAsSuperadmin(payload, actorUid, actorName);
    }
    requireRole("superadmin", "spv");
    const movementId = String(payload.movementId || "").trim();
    const nextQty = Number(payload.qty);
    const note = String(payload.note || "").trim().slice(0, 160);
    if (!movementId || !Number.isInteger(nextQty) || nextQty < 1 || nextQty > 100000) throw new Error("Jumlah stok tidak valid.");
    const movementRef = doc(db, "stockMovements", movementId);
    const adjustmentRef = doc(collection(db, "stockMovements"));
    const firstSnap = await getDoc(movementRef);
    if (!firstSnap.exists()) throw new Error("Batch stok tidak ditemukan.");
    const firstData = firstSnap.data();
    const businessDate = jakartaDateKey(new Date());
    if (firstData.scheduledForFuture === true && movementBusinessDate(firstData) !== businessDate) {
      throw new Error("Stok terjadwal baru dapat diedit saat tanggal jadwalnya dimulai.");
    }
    if (isPartnerStockMenu(firstData) && movementBusinessDate(firstData) !== businessDate) {
      throw new Error("Batch stok dari hari sebelumnya hanya dapat dilihat sebagai riwayat dan tidak dapat mengubah stok hari ini.");
    }
    if (isPartnerStockMenu(firstData)) await rolloverPartnerStocksForDate(businessDate);
    if (firstData.requestId) {
      const adjustmentHistory = await getDocs(branchQuery("stockRequests", where("baseRequestId", "==", firstData.requestId), limit(1)));
      if (!adjustmentHistory.empty) throw new Error("Batch ini sudah memiliki riwayat koreksi mitra. Gunakan alur koreksi pada pengajuan mitra agar jejak batch tetap utuh.");
    }
    return await runTransaction(db, async tx => {
      const movementSnap = await tx.get(movementRef);
      const closingSnap = await tx.get(doc(db, "dailyClosings", businessDate));
      const closingStatus = closingSnap.exists() ? String(closingSnap.data().status || "") : "open";
    if (closingStatus === "closed" || closingStatus === "reopening" || (closingStatus === "closing" && !allowOwnClosingLock)) {
        throw new Error("Closing harian sudah dilakukan. Stok hari ini tidak dapat diedit lagi.");
      }
      if (!movementSnap.exists()) throw new Error("Batch stok tidak ditemukan.");
      const movement = movementSnap.data();
      if (movement.type !== "in" || movement.voided || movement.hiddenFromDaily === true) throw new Error("Hanya batch stok masuk yang masih aktif yang dapat diedit.");
      const menuRef = doc(db, "menus", String(movement.menuId || ""));
      const menuSnap = await tx.get(menuRef);
      if (!menuSnap.exists()) throw new Error("Menu sudah tidak aktif di katalog. Batch ini tidak dapat diedit.");
      const menu = menuSnap.data();
      const lockRef = doc(db, "stockRequestLocks", String(movement.menuId || ""));
      const lockSnap = await tx.get(lockRef);
      if (lockSnap.exists()) throw new Error("Menu sedang memiliki pengajuan stok yang menunggu keputusan. Selesaikan pengajuan tersebut sebelum mengedit batch.");
      let requestRef = null, requestSnap = null;
      if (movement.requestId) {
        requestRef = doc(db, "stockRequests", movement.requestId);
        requestSnap = await tx.get(requestRef);
        if (!requestSnap.exists() || requestSnap.data().status !== "received" || requestSnap.data().movementId !== movementId) {
          throw new Error("Data pengajuan yang terhubung dengan batch ini tidak cocok.");
        }
        if (requestSnap.data().latestAdjustmentRequestId) throw new Error("Batch ini sudah memiliki riwayat koreksi dan tidak dapat diedit langsung.");
      }
      if (movement.scheduledForFuture === true && movementBusinessDate(movement) !== businessDate) {
        throw new Error("Stok terjadwal baru dapat diedit saat tanggal jadwalnya dimulai.");
      }
      if (isPartnerStockMenu(menu) && movementBusinessDate(movement) !== businessDate) {
        throw new Error("Batch stok dari hari sebelumnya tidak dapat diedit untuk saldo hari ini.");
      }
      const oldQty = Number(movement.editedQty || movement.qty || 0);
      const delta = nextQty - oldQty;
      const stockBefore = menuStockForDate(menu, businessDate, false);
      const stockAfter = stockBefore + delta;
      if (!Number.isSafeInteger(stockAfter) || stockAfter < 0) {
        throw new Error(`Stok yang tersedia hanya ${integer(stockBefore)} unit. Jumlah baru tidak dapat diterapkan karena akan membuat saldo stok negatif.`);
      }
      const now = serverTimestamp();
      if (delta !== 0) {
        tx.update(menuRef, { stock: stockAfter, ...(isPartnerStockMenu(menu) ? { stockBusinessDate: businessDate } : {}), updatedAt: now, lastMovementId: adjustmentRef.id });
        setBranchTransaction(tx, adjustmentRef, {
          type: "adjustment", qty: Math.abs(delta), adjustmentDelta: delta, businessDate,
          changeType: delta > 0 ? "ditambah" : "dikurang",
          menuId: movement.menuId, menuName: movement.menuName || menu.name,
          partnerId: movement.partnerId || menu.partnerId || null,
          partnerName: movement.partnerName || menu.partnerName || "—",
          stockBefore, stockAfter, note: note || `Edit jumlah batch stok ${oldQty} menjadi ${nextQty} unit`,
          source: "stock_daily_edit", sourceMovementId: movementId,
          requestId: movement.requestId || null, actorUid, actorName, createdAt: now
        });
      }
      tx.update(movementRef, {
        editedQty: nextQty, editedFromQty: Number(movement.editedQty || movement.qty || 0),
        editedAt: now, editedBy: actorUid, editedByName: actorName,
        editNote: note || "Jumlah batch stok diperbarui."
      });
      if (requestSnap?.exists()) {
        tx.update(requestRef, {
          qty: nextQty, previousQty: Number(requestSnap.data().qty || oldQty), receivedQty: nextQty,
          editedAt: now, editedBy: actorUid, editedByName: actorName,
          editNote: note || "Jumlah batch stok diperbarui."
        });
      }
      return { movementId, oldQty, nextQty, delta, stockAfter };
    });
  }

  if (name === "deleteDailyStockMovement") {
    if (profile?.role === "superadmin") {
      return deleteDailyStockMovementAsSuperadmin(payload.movementId, actorUid, actorName);
    }
    let stockPhase = "memvalidasi akun dan batch stok";
    try {
      stockPhase = "memverifikasi profil SPV di server";
      await verifyLiveStaffProfile(actorUid, ["spv"]);
      requireRole("spv");
      const movementId = String(payload.movementId || "").trim();
      if (!movementId) throw new Error("Batch stok harian tidak valid.");
      const movementRef = doc(db, "stockMovements", movementId);
      const firstSnap = await getDoc(movementRef);
      if (!firstSnap.exists()) throw new Error("Batch stok harian sudah tidak tersedia.");
      const firstData = firstSnap.data();
      const businessDate = jakartaDateKey(new Date());
      if (firstData.scheduledForFuture === true && movementBusinessDate(firstData) !== businessDate) {
        throw new Error("Stok terjadwal baru dapat dihapus saat tanggal jadwalnya dimulai.");
      }
      if (isPartnerStockMenu(firstData) && movementBusinessDate(firstData) !== businessDate) {
        throw new Error("Batch stok mitra berasal dari hari sebelumnya. Riwayat lama tidak boleh mengurangi saldo operasional hari ini.");
      }
      if (isPartnerStockMenu(firstData)) {
        stockPhase = "menyelaraskan saldo stok mitra hari berjalan";
        await rolloverPartnerStocksForDate(businessDate);
      }

      // Riwayat edit tetap disimpan sebagai audit dan dihitung melalui editedQty.
      // Tidak perlu menulis ulang movement edit satu per satu saat batch dibatalkan.

      const reversalMovementRef = doc(collection(db, "stockMovements"));
      stockPhase = "membaca batch, saldo, dan rantai koreksi terkait";
      return await runTransaction(db, async tx => {
        const movementSnap = await tx.get(movementRef);
        const closingSnap = await tx.get(doc(db, "dailyClosings", businessDate));
        const closingStatus = closingSnap.exists() ? String(closingSnap.data().status || "") : "open";
    if (closingStatus === "closed" || closingStatus === "reopening" || (closingStatus === "closing" && !allowOwnClosingLock)) {
          throw new Error("Closing harian sudah dilakukan. Stok hari ini tidak dapat diubah lagi.");
        }
        if (!movementSnap.exists()) throw new Error("Batch stok harian sudah tidak tersedia.");
        const movement = movementSnap.data();
        if (movement.type !== "in" || movement.voided === true || movement.hiddenFromDaily === true) {
          throw new Error("Hanya batch stok masuk yang masih aktif yang dapat dibatalkan.");
        }
        if (movement.scheduledForFuture === true && movementBusinessDate(movement) !== businessDate) {
          throw new Error("Stok terjadwal baru dapat dihapus saat tanggal jadwalnya dimulai.");
        }
        if (movement.partnerId && movementBusinessDate(movement) !== businessDate) {
          throw new Error("Batch stok mitra dari hari sebelumnya tidak dapat mengurangi saldo hari ini.");
        }

        const menuRef = doc(db, "menus", String(movement.menuId || ""));
        const menuSnap = await tx.get(menuRef);
        if (!menuSnap.exists()) throw new Error("Menu sudah tidak ditemukan dalam katalog aktif.");
        const menu = menuSnap.data();
        const lockRef = doc(db, "stockRequestLocks", String(movement.menuId || ""));
        const lockSnap = await tx.get(lockRef);
        if (lockSnap.exists()) throw new Error("Batch tidak dapat dibatalkan saat menu memiliki pengajuan stok lain yang masih menunggu keputusan.");

        let rootRequestRef = null;
        let rootRequestSnap = null;
        let rootRequestData = null;
        if (movement.requestId) {
          rootRequestRef = doc(db, "stockRequests", String(movement.requestId));
          rootRequestSnap = await tx.get(rootRequestRef);
          if (!rootRequestSnap.exists()) throw new Error("Pengajuan yang terkait dengan batch stok ini tidak ditemukan.");
          rootRequestData = rootRequestSnap.data();
          if (rootRequestData.status !== "received" || rootRequestData.requestType === "adjustment"
            || rootRequestData.movementId !== movementId || rootRequestData.menuId !== movement.menuId) {
            throw new Error("Pengajuan sumber tidak cocok dengan batch stok yang diterima.");
          }
        }

        // Ikuti pointer latestAdjustmentRequestId yang ditulis saat koreksi diterima.
        // Dengan cara ini transaksi hanya membaca DocumentReference, bukan Query.
        // Pengajuan koreksi yang masih pending/revised ditahan oleh stockRequestLocks.
        const acceptedCorrections = [];
        const correctionMovementSnaps = [];
        const visitedRequestIds = new Set();
        let parentRequestId = movement.requestId ? String(movement.requestId) : "";
        let parentRequestData = rootRequestData;
        let nextCorrectionId = String(parentRequestData?.latestAdjustmentRequestId || "").trim();
        while (parentRequestId && nextCorrectionId) {
          if (visitedRequestIds.has(nextCorrectionId)) {
            throw new Error("Rantai riwayat koreksi mengandung hubungan berulang. Penghapusan dihentikan untuk melindungi saldo stok.");
          }
          if (acceptedCorrections.length >= 20) {
            throw new Error("Rantai koreksi melebihi 20 tingkat. Periksa riwayat stok sebelum melanjutkan penghapusan.");
          }
          visitedRequestIds.add(nextCorrectionId);

          const childRef = doc(db, "stockRequests", nextCorrectionId);
          const childSnap = await tx.get(childRef);
          if (!childSnap.exists()) throw new Error("Dokumen koreksi terakhir tidak ditemukan. Penghapusan dihentikan agar saldo tidak salah.");
          const childData = childSnap.data();
          if (childData.status !== "received" || childData.requestType !== "adjustment"
            || childData.baseRequestId !== parentRequestId
            || childData.menuId !== movement.menuId
            || childData.partnerId !== rootRequestData?.partnerId) {
            throw new Error("Hubungan koreksi dengan batch sumber tidak cocok. Periksa riwayat koreksi sebelum menghapus stok.");
          }

          const childMovementId = String(childData.movementId || "").trim();
          if (!childMovementId) throw new Error("Catatan pergerakan untuk koreksi yang diterima tidak ditemukan.");
          const childMovementRef = doc(db, "stockMovements", childMovementId);
          const childMovementSnap = await tx.get(childMovementRef);
          if (!childMovementSnap.exists()) throw new Error("Catatan pergerakan koreksi tidak ditemukan. Penghapusan dihentikan agar saldo tidak salah.");
          const childMovement = childMovementSnap.data();
          const movementDelta = Number(childMovement.adjustmentDelta);
          const requestDelta = Number(childData.deltaQty);
          if (childMovement.type !== "adjustment" || childMovement.source !== "partner_stock_adjustment"
            || childMovement.requestId !== nextCorrectionId || childMovement.menuId !== movement.menuId
            || !Number.isSafeInteger(movementDelta) || !Number.isSafeInteger(requestDelta)
            || movementDelta !== requestDelta || childMovement.voided === true
            || childMovement.hiddenFromDaily === true) {
            throw new Error("Catatan pergerakan koreksi tidak cocok dengan pengajuan yang diterima. Penghapusan dihentikan agar saldo tidak salah.");
          }

          acceptedCorrections.push({ id: nextCorrectionId, ref: childRef, data: childData });
          correctionMovementSnaps.push({ id: childMovementId, ref: childMovementRef, data: childMovement });
          parentRequestId = nextCorrectionId;
          parentRequestData = childData;
          nextCorrectionId = String(parentRequestData.latestAdjustmentRequestId || "").trim();
        }

        // Movement edit dipertahankan sebagai jejak audit. Jumlah akhirnya sudah
        // tercermin pada movement.editedQty sehingga tidak perlu dibalik terpisah.

        const baseEffectiveQty = Number(movement.editedQty ?? movement.qty ?? 0);
        const correctionDelta = correctionMovementSnaps.reduce((sum, item) => sum + Number(item.data.adjustmentDelta || 0), 0);
        const qtyToRemove = baseEffectiveQty + correctionDelta;
        if (!Number.isSafeInteger(baseEffectiveQty) || baseEffectiveQty < 1 || !Number.isSafeInteger(qtyToRemove) || qtyToRemove < 1) {
          throw new Error("Jumlah bersih batch dan koreksinya tidak valid. Periksa catatan stok sebelum mencoba lagi.");
        }
        const stockBefore = menuStockForDate(menu, businessDate, false);
        if (stockBefore < qtyToRemove) {
          const usedQty = qtyToRemove - stockBefore;
          throw new Error(`Saldo bersih batch dan koreksinya ${integer(qtyToRemove)} unit, sedangkan stok tersedia ${integer(stockBefore)} unit. Sekitar ${integer(usedQty)} unit sudah terpakai. Batalkan transaksi penjualan terkait atau lakukan rekonsiliasi stok terlebih dahulu agar saldo tidak negatif.`);
        }

        const stockAfter = stockBefore - qtyToRemove;
        // Semua validasi/read sudah selesai; tahap berikut adalah penulisan transaksi.
        stockPhase = "membalik saldo dan membatalkan batch beserta rantai koreksi";
        const now = serverTimestamp();
        const hiddenFields = { hiddenFromDaily: true, hiddenAt: now, hiddenBy: actorUid, hiddenByName: actorName };
        tx.update(menuRef, {
          stock: stockAfter,
          ...(isPartnerStockMenu(menu) ? { stockBusinessDate: businessDate } : {}),
          updatedAt: now,
          lastMovementId: reversalMovementRef.id
        });
        setBranchTransaction(tx, reversalMovementRef, {
          type: "adjustment", qty: qtyToRemove, adjustmentDelta: -qtyToRemove,
          changeType: "dikurang", businessDate,
          menuId: movement.menuId, menuName: movement.menuName || menu.name || "Menu",
          partnerId: movement.partnerId || menu.partnerId || null,
          partnerName: movement.partnerName || menu.partnerName || "—",
          stockBefore, stockAfter, source: "stock_daily_delete",
          reversesMovementId: movementId,
          relatedRequestId: movement.requestId || null,
          correctionRequestIds: acceptedCorrections.map(item => item.id),
          note: `Pembatalan batch stok ${integer(qtyToRemove)} unit setelah memperhitungkan ${acceptedCorrections.length} koreksi yang telah diterima.`,
          actorUid, actorName, createdAt: now
        });
        tx.update(movementRef, hiddenFields);
        // Movement koreksi/edit tetap utuh sebagai audit. Daftar operasional
        // menyembunyikannya berdasarkan status voided dan batch sumber yang hidden.
        if (rootRequestRef && rootRequestSnap?.exists()) {
          tx.update(rootRequestRef, {
            status: "voided", voidedAt: now, voidedBy: actorUid, voidedByName: actorName,
            voidReason: "Penerimaan stok dan seluruh koreksi yang diterima dibatalkan oleh Superadmin/SPV."
          });
        }
        for (const item of acceptedCorrections) {
          tx.update(item.ref, {
            status: "voided", voidedAt: now, voidedBy: actorUid, voidedByName: actorName,
            voidReason: "Batch sumber dihapus oleh Superadmin/SPV."
          });
        }
        return {
          movementId, reversalMovementId: reversalMovementRef.id,
          qty: qtyToRemove, stockBefore, stockAfter, correctionCount: acceptedCorrections.length
        };
      });
    } catch (error) {
      try { error.kalapStockPhase = stockPhase; } catch (_) {}
      throw error;
    }
  }
  if (name === "resetDailyOperations") {
    let resetPhase = "memeriksa profil akun di Firestore";
    try {
    // Gunakan profil terbaru dari server, bukan hanya profil lokal/cache UI.
    // Rules Firestore mengotorisasi berdasarkan users/{uid}.active dan .role.
    if (!actorUid) throw new Error("Sesi akun tidak ditemukan. Silakan login kembali.");
    const liveProfileSnap = await getDocFromServer(doc(db, "users", actorUid));
    if (!liveProfileSnap.exists()) throw new Error("Profil akun tidak ditemukan di Firestore. Hubungi Admin.");
    const liveProfile = liveProfileSnap.data();
    if (liveProfile.active !== true) throw new Error("Akun Superadmin tidak aktif pada profil Firestore. Periksa users/{UID}.active.");
    if (!["superadmin", "spv"].includes(String(liveProfile.role || ""))) {
      throw new Error(`Role pada profil Firestore adalah "${String(liveProfile.role || "kosong")}", bukan Superadmin/SPV. Periksa users/{UID}.role.`);
    }
    if (profile?.role !== liveProfile.role || profile?.active !== liveProfile.active) {
      profile = { uid: actorUid, ...liveProfile };
    }
    const dateKey = String(payload.dateKey || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error("Tanggal reset tidak valid.");
    const selectedDate = dateFromKey(dateKey);
    if (Number.isNaN(selectedDate.getTime()) || jakartaDateKey(selectedDate) !== dateKey) throw new Error("Tanggal reset tidak valid.");
    if (dateKey > jakartaDateKey(new Date())) throw new Error("Reset tidak dapat dilakukan untuk tanggal yang akan datang.");

    // Pulihkan penanda otorisasi dari percobaan lama yang terputus setelah
    // batch selesai/gagal. Hanya pemilik percobaan yang sama dan catatan yang
    // lebih tua dari 10 menit yang boleh direkonsiliasi otomatis.
    const resetAuthRef = doc(db, "dailyResetAuthorizations", "active");
    resetPhase = "memeriksa otorisasi reset sebelumnya";
    const previousAuthorization = await getDoc(resetAuthRef);
    if (previousAuthorization.exists() && previousAuthorization.data().status === "running") {
      const previousData = previousAuthorization.data();
      const previousStartedAt = asDate(previousData.createdAt);
      const previousAge = previousStartedAt ? Date.now() - previousStartedAt.getTime() : 0;
      if (previousData.requestedBy === actorUid && previousAge > 10 * 60 * 1000) {
        await updateDoc(resetAuthRef, {
          status: "failed", failedAt: serverTimestamp(),
          failureMessage: "Otorisasi lama dipulihkan otomatis karena proses sebelumnya terputus lebih dari 10 menit."
        });
      } else {
        throw new Error("Masih ada proses Reset Harian yang tercatat berjalan. Tunggu proses aktif selesai; catatan yang sudah terputus akan dipulihkan otomatis setelah 10 menit.");
      }
    }

    if (dateKey === jakartaDateKey(new Date())) {
      resetPhase = "menyelaraskan saldo stok mitra hari berjalan";
      await rolloverPartnerStocksForDate(dateKey);
    }

    const closingRef = doc(db, "dailyClosings", dateKey);
    let closingLockMode = "none";
    resetPhase = "memeriksa kunci closing yang tertinggal";
    const priorClosingSnap = await getDoc(closingRef);
    if (priorClosingSnap.exists() && priorClosingSnap.data().status === "closing") {
      const priorClosing = priorClosingSnap.data();
      const priorStartedAt = asDate(priorClosing.startedAt);
      const priorAge = priorStartedAt ? Date.now() - priorStartedAt.getTime() : 0;
      if (priorClosing.startedByUid === actorUid && priorAge > 10 * 60 * 1000) {
        await updateDoc(closingRef, {
          status: "open", failedAt: serverTimestamp(),
          failureMessage: "Kunci closing dipulihkan otomatis karena proses sebelumnya terputus lebih dari 10 menit."
        });
      }
    }
    resetPhase = "mengunci tanggal closing";
    await runTransaction(db, async tx => {
      const closingSnap = await tx.get(closingRef);
      if (closingSnap.exists() && ["closing", "reopening"].includes(String(closingSnap.data().status || ""))) throw new Error("Tanggal ini sedang diproses oleh closing atau pembatalan closing lain. Tunggu hingga proses tersebut selesai.");
      if (closingSnap.exists() && closingSnap.data().status === "closed") { closingLockMode = "closed"; return; }
      const now = serverTimestamp();
      if (closingSnap.exists()) {
        tx.update(closingRef, {
          status: "closing", startedAt: now, startedByUid: actorUid,
          startedByName: actorName, closedAt: null
        });
        closingLockMode = "locked-existing";
      } else {
        setBranchTransaction(tx, closingRef, {
          dateKey, status: "closing", startedAt: now, closedAt: null,
          startedByUid: actorUid, startedByName: actorName, createdAt: now
        });
        closingLockMode = "locked-new";
      }
    });

    let resetAuthorizationRef = null;
    let resetBatchCommitted = false;
    try {
      resetPhase = "membaca data transaksi, stok, pengajuan, dan closing";
      const startDate = dateFromKey(dateKey);
      const endDate = new Date(startDate.getTime() + 86400000);
      const startTs = Timestamp.fromDate(startDate), endTs = Timestamp.fromDate(endDate);
      const [movementByDateSnap, txByBusinessDateSnap, txByTimestampSnap, requestByDateSnap, requestVoidedAtSnap, payoutSnap, closingSummarySnap] = await Promise.all([
        getDocs(branchQuery("stockMovements", where("createdAt", ">=", startTs), where("createdAt", "<", endTs))),
        getDocs(branchQuery("transactions", where("businessDate", "==", dateKey), limit(1000))),
        getDocs(branchQuery("transactions", where("createdAt", ">=", startTs), where("createdAt", "<", endTs), limit(1000))),
        getDocs(branchQuery("stockRequests", where("createdAt", ">=", startTs), where("createdAt", "<", endTs), limit(1000))),
        getDocs(branchQuery("stockRequests", where("voidedAt", ">=", startTs), where("voidedAt", "<", endTs), limit(1000))),
        getDocs(branchQuery("partnerPayouts", where("dateKey", "==", dateKey), limit(1000))),
        getDocs(collection(db, "dailyClosings", dateKey, "partnerSummaries"))
      ]);
      const uniqueDocs = docs => [...new Map(docs.map(snap => [snap.id, snap])).values()];
      const transactions = uniqueDocs([...txByBusinessDateSnap.docs, ...txByTimestampSnap.docs])
        .filter(snap => (snap.data().businessDate === dateKey || dayKeyFromTimestamp(snap.data().createdAt) === dateKey));
      const transactionMap = new Map(transactions.map(snap => [snap.id, { id: snap.id, ...snap.data() }]));

      const movementDocs = new Map();
      movementByDateSnap.docs.forEach(snap => {
        if (["in", "adjustment", "sale", "sale_cancel"].includes(String(snap.data().type || ""))) movementDocs.set(snap.id, snap);
      });
      const linkedMovementIds = new Set();
      transactions.forEach(snap => {
        const data = snap.data();
        (Array.isArray(data.movementIds) ? data.movementIds : []).forEach(id => linkedMovementIds.add(String(id)));
        (Array.isArray(data.cancelMovementIds) ? data.cancelMovementIds : []).forEach(id => linkedMovementIds.add(String(id)));
      });
      const missingLinkedIds = [...linkedMovementIds].filter(id => !movementDocs.has(id));
      if (missingLinkedIds.length) {
        const linkedSnaps = await Promise.all(missingLinkedIds.map(id => getDoc(doc(db, "stockMovements", id))));
        linkedSnaps.forEach(snap => { if (snap.exists()) movementDocs.set(snap.id, snap); });
      }
      const movements = [];
      for (const snap of movementDocs.values()) {
        const data = snap.data();
        const type = String(data.type || "");
        if (!["in", "adjustment", "sale", "sale_cancel"].includes(type)) continue;
        if (type === "sale_cancel") {
          let linkedTx = transactionMap.get(String(data.transactionId || ""));
          if (!linkedTx && data.transactionId) {
            const linkedTxSnap = await getDoc(doc(db, "transactions", String(data.transactionId)));
            if (linkedTxSnap.exists()) linkedTx = { id: linkedTxSnap.id, ...linkedTxSnap.data() };
          }
          const linkedDate = linkedTx?.businessDate || dayKeyFromTimestamp(linkedTx?.createdAt);
          if (linkedDate && linkedDate !== dateKey) {
            throw new Error(`Tanggal ${dateKey} memiliki pengembalian transaksi dari tanggal ${linkedDate}. Reset tanggal ini dibatalkan agar transaksi lintas tanggal tidak rusak.`);
          }
        }
        if (dayKeyFromTimestamp(data.createdAt) === dateKey || linkedMovementIds.has(snap.id)) movements.push(snap);
      }

      const deltaByMenu = new Map();
      const requestIds = new Set();
      movements.forEach(snap => {
        const data = snap.data();
        const type = String(data.type || "");
        const qty = Number(data.qty || 0);
        let delta = 0;
        if (type === "in") delta = qty;
        else if (type === "adjustment") delta = Number(data.adjustmentDelta || 0);
        else if (type === "sale") delta = 0 - qty;
        else if (type === "sale_cancel") delta = qty;
        if (!Number.isSafeInteger(delta)) throw new Error(`Pergerakan stok ${snap.id} memiliki jumlah yang tidak valid.`);
        const menuId = String(data.menuId || "");
        if (menuId) deltaByMenu.set(menuId, (deltaByMenu.get(menuId) || 0) + delta);
        if (data.requestId) requestIds.add(String(data.requestId));
      });

      // Reset menghapus pengajuan yang masih pending pada tanggal terpilih,
      // termasuk catatan legacy berstatus voided yang dibuat oleh versi reset lama.
      // Catatan voided juga dicari berdasarkan voidedAt karena reset lama mungkin
      // membatalkan pengajuan yang dibuat pada tanggal sebelumnya.
      // Keputusan rejected/revised tetap dipertahankan agar terlihat oleh Mitra.
      // Pengajuan received yang terhubung ke pergerakan stok tanggal ini ikut dihapus.
      const requestDocs = new Map();
      [...requestByDateSnap.docs, ...requestVoidedAtSnap.docs].forEach(snap => {
        const status = String(snap.data().status || "pending").toLowerCase();
        if (["pending", "voided"].includes(status)) requestDocs.set(snap.id, snap);
      });
      const extraRequestSnaps = await Promise.all([...requestIds].filter(id => !requestDocs.has(id)).map(id => getDoc(doc(db, "stockRequests", id))));
      extraRequestSnaps.forEach(snap => {
        if (snap.exists() && ["pending", "received", "voided"].includes(String(snap.data().status || "").toLowerCase())) {
          requestDocs.set(snap.id, snap);
        }
      });
      const requestsToDelete = [...requestDocs.values()];
      const requestLocks = [];
      const requestParentUpdates = new Map();
      for (const requestSnap of requestsToDelete) {
        const requestData = requestSnap.data();
        const menuId = String(requestData.menuId || "");
        if (menuId) {
          const lockSnap = await getDoc(doc(db, "stockRequestLocks", menuId));
          if (lockSnap.exists() && lockSnap.data().requestId === requestSnap.id) requestLocks.push(lockSnap);
        }
        // Jika reset menghapus pengajuan koreksi yang sudah diterima, lepaskan
        // tautan koreksi dari batch induk agar Mitra tetap bisa mengajukan edit baru.
        const baseRequestId = String(requestData.baseRequestId || "");
        if (requestData.requestType === "adjustment" && baseRequestId) {
          const baseSnap = await getDoc(doc(db, "stockRequests", baseRequestId));
          if (baseSnap.exists() && baseSnap.data().latestAdjustmentRequestId === requestSnap.id) {
            requestParentUpdates.set(baseSnap.id, { ref: baseSnap.ref, childId: requestSnap.id });
          }
        }
      }

      const menuPlans = [];
      for (const [menuId, netDelta] of deltaByMenu.entries()) {
        if (!netDelta) continue;
        const menuRef = doc(db, "menus", menuId);
        const menuSnap = await getDoc(menuRef);
        if (!menuSnap.exists()) {
          // Menu yang telah diarsipkan bukan barang yang dapat dijual lagi.
          // Pergerakan historisnya tetap dibersihkan, sementara arsip katalog dipertahankan.
          continue;
        }
        const menu = menuSnap.data();
        if (isPartnerStockMenu(menu) && String(menu.stockBusinessDate || "") !== dateKey) {
          // Jangan mengubah saldo hari berjalan ketika yang direset adalah tanggal historis.
          continue;
        }
        const stockBefore = menuStockForDate(menu, dateKey, false);
        const stockAfter = stockBefore - netDelta;
        if (!Number.isSafeInteger(stockAfter) || stockAfter < 0) {
          throw new Error(`Reset dibatalkan: stok ${menu.name || menuId} saat ini ${integer(stockBefore)} unit, sedangkan pembalikan tanggal ini memerlukan ${integer(netDelta)} unit. Stok tanggal tersebut kemungkinan sudah digunakan pada tanggal berikutnya.`);
        }
        const movementRef = doc(collection(db, "stockMovements"));
        menuPlans.push({ menuId, menuRef, menu, movementRef, stockBefore, stockAfter, delta: 0 - netDelta });
      }

      const transactionIds = transactions.map(snap => snap.id);
      const cashflowRefsMap = new Map();
      const partnerSaleRefsMap = new Map();
      for (const txSnap of transactions) {
        const data = txSnap.data();
        if (data.cashflowId) cashflowRefsMap.set(String(data.cashflowId), doc(db, "cashflows", String(data.cashflowId)));
        if (Array.isArray(data.partnerSaleIds)) data.partnerSaleIds.forEach(id => partnerSaleRefsMap.set(String(id), doc(db, "partnerSales", String(id))));
      }
      // Firestore menolak filter "in" dengan array kosong. Jika tanggal ini
      // tidak memiliki transaksi, pencarian catatan legacy memang tidak diperlukan.
      let legacyCashflows = null;
      let legacyPartnerSales = null;
      const transactionIdsForLookup = transactionIds.slice(0, 30);
      if (transactionIdsForLookup.length > 0) {
        [legacyCashflows, legacyPartnerSales] = await Promise.all([
          getDocs(branchQuery("cashflows", where("transactionId", "in", transactionIdsForLookup), limit(1000))).catch(() => null),
          getDocs(branchQuery("partnerSales", where("transactionId", "in", transactionIdsForLookup), limit(1000))).catch(() => null)
        ]);
      }
      if (legacyCashflows) legacyCashflows.docs.forEach(snap => { if (["sale", "operational_sale"].includes(snap.data().source)) cashflowRefsMap.set(snap.id, snap.ref); });
      if (legacyPartnerSales) legacyPartnerSales.docs.forEach(snap => partnerSaleRefsMap.set(snap.id, snap.ref));
      // Fallback untuk lebih dari 30 transaksi atau transaksi legacy tanpa array link.
      if (transactionIds.length > 30) {
        for (const txId of transactionIds.slice(30)) {
          const [cashSnap, partnerSnap] = await Promise.all([
            getDocs(branchQuery("cashflows", where("transactionId", "==", txId), limit(10))),
            getDocs(branchQuery("partnerSales", where("transactionId", "==", txId), limit(50)))
          ]);
          cashSnap.docs.forEach(snap => { if (["sale", "operational_sale"].includes(snap.data().source)) cashflowRefsMap.set(snap.id, snap.ref); });
          partnerSnap.docs.forEach(snap => partnerSaleRefsMap.set(snap.id, snap.ref));
        }
      }
      const cashflowSnaps = await Promise.all([...cashflowRefsMap.values()].map(ref => getDoc(ref)));
      const cashflowRefs = cashflowSnaps.filter(snap => snap.exists() && ["sale", "operational_sale"].includes(snap.data().source)).map(snap => snap.ref);
      const partnerSaleSnaps = await Promise.all([...partnerSaleRefsMap.values()].map(ref => getDoc(ref)));
      const partnerSaleRefs = partnerSaleSnaps.filter(snap => snap.exists()).map(snap => snap.ref);
      const payoutRefs = payoutSnap.docs.map(snap => snap.ref);
      const summaryRefs = closingSummarySnap.docs.map(snap => snap.ref);
      const movementRefs = movements.map(snap => snap.ref);
      const lockRefs = requestLocks.map(snap => snap.ref);
      const closingSnap = await getDoc(closingRef);

      const operationCount = menuPlans.length * 2 + transactionIds.length + movementRefs.length
        + cashflowRefs.length + partnerSaleRefs.length + requestsToDelete.length + requestParentUpdates.size + lockRefs.length
        + payoutRefs.length + summaryRefs.length + (closingSnap.exists() ? 1 : 0);
      if (operationCount > 450) throw new Error(`Reset memiliki ${integer(operationCount)} perubahan, melebihi batas aman satu proses. Hubungi pengelola sistem untuk penanganan tanggal ini tanpa memecah saldo stok.`);

      const authRef = resetAuthRef;
      resetAuthorizationRef = authRef;
      resetPhase = "mendaftarkan otorisasi reset";
      await setDoc(authRef, {
        dateKey, startAt: startTs, endAt: endTs,
        status: "running", requestedBy: actorUid, requestedByName: actorName,
        createdAt: serverTimestamp(), transactionIds,
        menuIds: menuPlans.map(plan => plan.menuId),
        resetMovementIds: menuPlans.map(plan => plan.movementRef.id),
        stockMovementIds: movementRefs.map(ref => ref.id),
        cashflowIds: cashflowRefs.map(ref => ref.id),
        partnerSaleIds: partnerSaleRefs.map(ref => ref.id),
        stockRequestLockIds: lockRefs.map(ref => ref.id),
        stockRequestIds: requestsToDelete.map(snap => snap.id),
        stockRequestParentIds: [...requestParentUpdates.keys()],
        payoutIds: payoutRefs.map(ref => ref.id),
        closingSummaryIds: summaryRefs.map(ref => ref.id)
      }, { merge: true });

      const batch = writeBatch(db);
      const now = serverTimestamp();
      // Perubahan saldo dan catatan reset tetap ditulis berpasangan. Rules
      // memvalidasi keduanya melalui daftar ID pada otorisasi reset yang sama,
      // bukan getAfter() ke dokumen menu/movement unik pada setiap operasi.
      menuPlans.forEach(plan => {
        batch.update(plan.menuRef, {
          stock: plan.stockAfter,
          ...(isPartnerStockMenu(plan.menu) ? { stockBusinessDate: dateKey } : {}),
          updatedAt: now,
          lastMovementId: plan.movementRef.id
        });
        setBranchBatch(batch, plan.movementRef, {
          type: "reset", qty: Math.abs(plan.delta), adjustmentDelta: plan.delta, businessDate: dateKey,
          changeType: plan.delta > 0 ? "ditambah" : "dikurang",
          menuId: plan.menuId, menuName: plan.menu.name || "Menu",
          partnerId: plan.menu.partnerId || null, partnerName: plan.menu.partnerName || "—",
          stockBefore: plan.stockBefore, stockAfter: plan.stockAfter,
          note: `Pembalikan otomatis aktivitas tanggal ${dateKey}`,
          source: "daily_reset", resetDateKey: dateKey,
          actorUid, actorName, createdAt: now
        });
      });
      transactionIds.forEach(id => batch.delete(doc(db, "transactions", id)));
      movementRefs.forEach(ref => batch.delete(ref));
      cashflowRefs.forEach(ref => batch.delete(ref));
      partnerSaleRefs.forEach(ref => batch.delete(ref));
      requestsToDelete.forEach(snap => batch.delete(snap.ref));
      requestParentUpdates.forEach(item => batch.update(item.ref, {
        latestAdjustmentRequestId: null, adjustmentAcceptedAt: null, adjustmentAcceptedBy: null
      }));
      lockRefs.forEach(ref => batch.delete(ref));
      payoutRefs.forEach(ref => batch.delete(ref));
      summaryRefs.forEach(ref => batch.delete(ref));
      if (closingSnap.exists()) batch.delete(closingRef);
      // Selesaikan perubahan data dahulu selagi dokumen otorisasi masih berstatus
      // running. Seluruh aturan penghapusan membaca status running tersebut.
      // Setelah batch utama berhasil, tutup otorisasi dalam update terpisah.
      resetPhase = "memperbarui saldo menu dan menghapus aktivitas tanggal terpilih";
      await batch.commit();
      resetBatchCommitted = true;
      resetPhase = "menyelesaikan catatan otorisasi reset";
      await updateDoc(authRef, {
        status: "completed", completedAt: serverTimestamp(),
        transactionCount: transactionIds.length, stockMovementCount: movementRefs.length,
        stockRequestCount: requestsToDelete.length, adjustedMenuCount: menuPlans.length
      });
      return { dateKey, transactionCount: transactionIds.length, stockMovementCount: movementRefs.length, stockRequestCount: requestsToDelete.length, adjustedMenuCount: menuPlans.length };
    } catch (error) {
      // Jangan menandai otorisasi sebagai gagal atau membuka kembali tanggal
      // setelah batch utama sukses; data reset sudah telanjur diterapkan.
      if (resetAuthorizationRef && !resetBatchCommitted) {
        await updateDoc(resetAuthorizationRef, { status: "failed", failedAt: serverTimestamp(), failureMessage: String(error?.message || error).slice(0, 300) }).catch(() => {});
      }
      if (!resetBatchCommitted && (closingLockMode === "locked-existing" || closingLockMode === "locked-new")) {
        await updateDoc(closingRef, {
          status: "open", failedAt: serverTimestamp(), failureMessage: String(error?.message || error).slice(0, 300)
        }).catch(() => {});
      }
      throw error;
    }
    } catch (outerError) {
      try { outerError.kalapResetPhase = resetPhase; } catch (_) {}
      throw outerError;
    }
  }

  if (name === "resetEntireSystem") {
    let resetPhase = "memeriksa akun Superadmin";
    let authRef = null;
    let resetStarted = false;
    let committedChunks = 0;
    try {
      if (!actorUid) throw new Error("Sesi akun tidak ditemukan. Silakan login kembali.");
      const liveProfileSnap = await getDocFromServer(doc(db, "users", actorUid));
      if (!liveProfileSnap.exists()) throw new Error("Profil akun tidak ditemukan di Firestore.");
      const liveProfile = liveProfileSnap.data();
      if (liveProfile.active !== true || liveProfile.role !== "superadmin") {
        throw new Error("Reset seluruh sistem hanya dapat dijalankan oleh akun Superadmin yang aktif.");
      }
      if (profile?.role !== "superadmin" || profile?.active !== true) profile = { uid: actorUid, ...liveProfile };

      const resetDateKey = jakartaDateKey(new Date());
      authRef = doc(db, "systemResetAuthorizations", "active");
      resetPhase = "memeriksa proses reset sebelumnya";
      const previousAuth = await getDocFromServer(authRef);
      if (previousAuth.exists() && previousAuth.data().status === "running") {
        const previousData = previousAuth.data();
        const startedAt = asDate(previousData.createdAt);
        const age = startedAt ? Date.now() - startedAt.getTime() : 0;
        if (previousData.requestedBy === actorUid && age > 30 * 60 * 1000) {
          await updateDoc(authRef, {
            status: "failed", failedAt: serverTimestamp(),
            failureMessage: "Proses reset sebelumnya dipulihkan karena terputus lebih dari 30 menit."
          });
        } else {
          throw new Error("Sudah ada proses Reset Seluruh Sistem yang tercatat berjalan. Jangan jalankan reset kedua kali sebelum proses sebelumnya selesai.");
        }
      }

      const manifestFields = [
        "menuIds", "transactionIds", "cashflowIds", "partnerSaleIds", "stockMovementIds",
        "stockRequestIds", "stockRequestLockIds", "payoutIds", "closingIds", "closingSummaryIds"
      ];
      const emptyManifest = Object.fromEntries(manifestFields.map(field => [field, []]));
      const initialAuth = {
        resetDateKey, status: "running", requestedBy: actorUid, requestedByName: actorName,
        createdAt: serverTimestamp(), chunkIndex: 0, ...emptyManifest
      };
      resetPhase = "mengunci proses reset seluruh sistem";
      if (previousAuth.exists()) await setDoc(authRef, initialAuth, { merge: true });
      else await setDoc(authRef, initialAuth);
      resetStarted = true;

      resetPhase = "membaca semua data operasional";
      const collectionNames = [
        "transactions", "cashflows", "partnerSales", "stockMovements",
        "stockRequests", "stockRequestLocks", "partnerPayouts", "dailyClosings"
      ];
      const collectionSnapshots = await Promise.all(collectionNames.map(name => getDocs(collection(db, name))));
      const snapshotsByName = Object.fromEntries(collectionNames.map((name, index) => [name, collectionSnapshots[index]]));
      const closingSummarySnapshots = await Promise.all(snapshotsByName.dailyClosings.docs.map(closingSnap =>
        getDocs(collection(db, "dailyClosings", closingSnap.id, "partnerSummaries"))
      ));
      const allClosingSummaries = closingSummarySnapshots.flatMap(snap => snap.docs.map(summarySnap => ({
        snap: summarySnap,
        dateKey: summarySnap.ref.parent.parent?.id || ""
      })));
      const menuSnapshot = await getDocs(branchQuery("menus"));

      const operations = [];
      const stockResetAt = serverTimestamp();
      for (const menuSnap of menuSnapshot.docs) {
        const menu = menuSnap.data();
        const isPartnerMenu = isPartnerStockMenu(menu);
        const numericStock = Number(menu.stock);
        const needsReset = typeof menu.stock !== "number" || !Number.isSafeInteger(numericStock) || numericStock !== 0
          || (menu.lastMovementId !== null && menu.lastMovementId !== undefined)
          || (isPartnerMenu && String(menu.stockBusinessDate || "") !== resetDateKey);
        if (!needsReset) continue;
        const update = {
          stock: 0,
          lastMovementId: null,
          updatedAt: stockResetAt
        };
        if (isPartnerMenu) update.stockBusinessDate = resetDateKey;
        operations.push({
          action: "update", ref: menuSnap.ref, id: menuSnap.id, field: "menuIds", data: update
        });
      }
      const addDeletes = (name, field) => snapshotsByName[name].docs.forEach(snap => operations.push({
        action: "delete", ref: snap.ref, id: snap.id, field
      }));
      addDeletes("transactions", "transactionIds");
      addDeletes("cashflows", "cashflowIds");
      addDeletes("partnerSales", "partnerSaleIds");
      addDeletes("stockMovements", "stockMovementIds");
      addDeletes("stockRequests", "stockRequestIds");
      addDeletes("stockRequestLocks", "stockRequestLockIds");
      addDeletes("partnerPayouts", "payoutIds");
      addDeletes("dailyClosings", "closingIds");
      allClosingSummaries.forEach(({ snap, dateKey }) => operations.push({
        action: "delete", ref: snap.ref, id: `${dateKey}|${snap.id}`, field: "closingSummaryIds"
      }));

      const totalOperations = operations.length;
      const chunkSize = 250;
      const chunks = [];
      for (let index = 0; index < operations.length; index += chunkSize) {
        chunks.push(operations.slice(index, index + chunkSize));
      }
      const counts = {
        menusStockReset: operations.filter(item => item.action === "update").length,
        transactions: snapshotsByName.transactions.size,
        cashflows: snapshotsByName.cashflows.size,
        partnerSales: snapshotsByName.partnerSales.size,
        stockMovements: snapshotsByName.stockMovements.size,
        stockRequests: snapshotsByName.stockRequests.size,
        stockRequestLocks: snapshotsByName.stockRequestLocks.size,
        partnerPayouts: snapshotsByName.partnerPayouts.size,
        dailyClosings: snapshotsByName.dailyClosings.size,
        closingSummaries: allClosingSummaries.length
      };

      for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
        const chunk = chunks[chunkIndex];
        const manifest = Object.fromEntries(manifestFields.map(field => [field, []]));
        chunk.forEach(operation => manifest[operation.field].push(operation.id));
        resetPhase = `mempersiapkan batch ${chunkIndex + 1} dari ${chunks.length}`;
        await updateDoc(authRef, {
          ...manifest, chunkIndex: chunkIndex + 1, updatedAt: serverTimestamp()
        });
        const batch = writeBatch(db);
        chunk.forEach(operation => {
          if (operation.action === "update") batch.update(operation.ref, operation.data);
          else batch.delete(operation.ref);
        });
        resetPhase = `menerapkan batch ${chunkIndex + 1} dari ${chunks.length}`;
        await batch.commit();
        committedChunks += 1;
        if (typeof payload.onProgress === "function") payload.onProgress(chunkIndex + 1, chunks.length, totalOperations);
      }

      resetPhase = "menyelesaikan catatan reset";
      await updateDoc(authRef, {
        status: "completed", completedAt: serverTimestamp(),
        committedChunks, totalOperations,
        counts
      });
      return { resetDateKey, totalOperations, committedChunks, counts };
    } catch (error) {
      if (authRef && resetStarted) {
        await updateDoc(authRef, {
          status: "failed", failedAt: serverTimestamp(),
          failureMessage: `${resetPhase}: ${String(error?.message || error).slice(0, 240)}`,
          committedChunks
        }).catch(() => {});
      }
      try {
        error.kalapFullResetPhase = resetPhase;
        error.kalapCommittedChunks = committedChunks;
      } catch (_) {}
      throw error;
    }
  }

  throw new Error(`Aksi ${name} tidak dikenali.`);
}
function safeUnsubscribe(list) { list.forEach(unsub => { try { unsub(); } catch (_) {} }); list.length = 0; }

const DAILY_CACHE_DB_NAME = "kalap-daily-cache-v1";
const DAILY_CACHE_STORE_NAME = "snapshots";
function openDailyCacheDatabase() {
  if (!window.indexedDB) return Promise.resolve(null);
  if (!dailyCacheDatabasePromise) {
    dailyCacheDatabasePromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DAILY_CACHE_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(DAILY_CACHE_STORE_NAME)) {
          database.createObjectStore(DAILY_CACHE_STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Database cache lokal tidak dapat dibuka."));
      request.onblocked = () => reject(new Error("Database cache lokal sedang diblokir tab lain."));
    }).catch(error => {
      dailyCacheDatabasePromise = null;
      if (!dailyCacheWarningShown) {
        dailyCacheWarningShown = true;
        console.warn("Cache harian KALAP tidak tersedia; pembacaan Firestore berjalan seperti biasa.", error);
      }
      return null;
    });
  }
  return dailyCacheDatabasePromise;
}
function dailyCacheEntryId(ownerUid, ownerRole, cacheName, branchId = effectiveBranchId() || "all") {
  return `${String(ownerUid || "")}:${String(ownerRole || "")}:${String(branchId || "all")}:${String(cacheName || "")}`;
}
function toDailyCacheValue(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(toDailyCacheValue);
  if (typeof value === "object") {
    if (typeof value.toDate === "function" && Number.isFinite(value.seconds)) return value.toDate();
    const result = {};
    Object.keys(value).forEach(key => {
      if (typeof value[key] !== "function") result[key] = toDailyCacheValue(value[key]);
    });
    return result;
  }
  return value;
}
async function readDailyCache(cacheName, ownerUid, ownerRole, periodKey, branchId = effectiveBranchId() || "all") {
  try {
    const database = await openDailyCacheDatabase();
    if (!database) return null;
    return await new Promise(resolve => {
      const transaction = database.transaction(DAILY_CACHE_STORE_NAME, "readonly");
      const request = transaction.objectStore(DAILY_CACHE_STORE_NAME).get(dailyCacheEntryId(ownerUid, ownerRole, cacheName, branchId));
      request.onsuccess = () => {
        const entry = request.result;
        resolve(entry && entry.periodKey === periodKey && Array.isArray(entry.rows) ? entry : null);
      };
      request.onerror = () => resolve(null);
      transaction.onabort = () => resolve(null);
    });
  } catch (error) {
    if (!dailyCacheWarningShown) {
      dailyCacheWarningShown = true;
      console.warn("Cache harian KALAP gagal dibaca; pembacaan Firestore berjalan seperti biasa.", error);
    }
    return null;
  }
}
async function writeDailyCache(cacheName, rows, ownerUid = profile?.uid, ownerRole = profile?.role, periodKey = jakartaCachePeriodKey(), lastSyncAt = Date.now() - 5000, branchId = effectiveBranchId() || "all") {
  try {
    const database = await openDailyCacheDatabase();
    if (!database || !ownerUid || !ownerRole || !Array.isArray(rows)) return false;
    const cachedRows = toDailyCacheValue(rows);
    return await new Promise(resolve => {
      const transaction = database.transaction(DAILY_CACHE_STORE_NAME, "readwrite");
      transaction.objectStore(DAILY_CACHE_STORE_NAME).put({
        id: dailyCacheEntryId(ownerUid, ownerRole, cacheName, branchId),
        periodKey,
        savedAt: Date.now(),
        lastSyncAt: Math.max(0, Number(lastSyncAt) || (Date.now() - 5000)),
        rows: cachedRows
      });
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
    });
  } catch (error) {
    if (!dailyCacheWarningShown) {
      dailyCacheWarningShown = true;
      console.warn("Cache harian KALAP gagal disimpan; pembacaan Firestore berjalan seperti biasa.", error);
    }
    return false;
  }
}
async function updateDailyCacheRows(cacheName, rows) {
  const ownerUid = profile?.uid;
  const ownerRole = profile?.role;
  const ownerBranchId = effectiveBranchId() || "all";
  const periodKey = jakartaCachePeriodKey(new Date());
  const existing = await readDailyCache(cacheName, ownerUid, ownerRole, periodKey, ownerBranchId);
  // Jangan membuat cache periode baru dari data sesi yang dimulai sebelum pukul 03.00 WIB.
  // Periode baru harus dipopulasi melalui sinkronisasi awal Firestore pada periode tersebut.
  if (!existing) return false;
  return writeDailyCache(cacheName, rows, ownerUid, ownerRole, periodKey, existing.lastSyncAt, ownerBranchId);
}
function startDailyCachedCollectionSubscription(targetUnsubscribers, fullQuery, cacheName, onRows, buildDeltaQueries, onQueryError = onDataError) {
  const ownerUid = profile?.uid;
  const ownerRole = profile?.role;
  const ownerBranchId = effectiveBranchId() || "all";
  let cancelled = false;
  const activeUnsubscribers = [];
  const cancel = () => {
    cancelled = true;
    activeUnsubscribers.splice(0).forEach(unsubscribe => { try { unsubscribe(); } catch (_) {} });
  };
  targetUnsubscribers.push(cancel);
  const isCurrent = () => !cancelled && profile?.uid === ownerUid && profile?.role === ownerRole && (effectiveBranchId() || "all") === ownerBranchId;
  const rowsFromSnapshot = snapshot => snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
  const attach = unsubscribe => {
    if (isCurrent()) activeUnsubscribers.push(unsubscribe);
    else { try { unsubscribe(); } catch (_) {} }
  };

  (async () => {
    const periodKey = jakartaCachePeriodKey(new Date());
    let cacheEntry = await readDailyCache(cacheName, ownerUid, ownerRole, periodKey, ownerBranchId);
    if (!isCurrent()) return;
    // Jangan memakai cache lama bila pembacaan IndexedDB melintasi batas pukul 03.00 WIB.
    if (periodKey !== jakartaCachePeriodKey(new Date())) cacheEntry = null;

    if (!cacheEntry) {
      attach(onSnapshot(fullQuery, { includeMetadataChanges: true }, snapshot => {
        if (!isCurrent()) return;
        const rows = rowsFromSnapshot(snapshot);
        onRows(rows, { cached: false, fromCache: snapshot.metadata?.fromCache === true, source: "full" });
        if (snapshot.metadata?.fromCache !== true && periodKey === jakartaCachePeriodKey(new Date())) {
          writeDailyCache(cacheName, rows, ownerUid, ownerRole, periodKey, Date.now() - 5000, ownerBranchId);
        }
      }, error => { if (isCurrent()) onQueryError(error); }));
      return;
    }

    const cachedRows = cacheEntry.rows;
    onRows(cachedRows, { cached: true, fromCache: true, source: "indexeddb" });
    const operationalStartMs = jakartaCachePeriodStart(new Date()).getTime();
    const lastSyncAt = Number(cacheEntry.lastSyncAt) || operationalStartMs;
    const deltaStart = new Date(Math.max(operationalStartMs, lastSyncAt));
    const periodStart = Timestamp.fromDate(deltaStart);
    const deltaConfigs = typeof buildDeltaQueries === "function" ? buildDeltaQueries(periodStart) : [];
    if (!deltaConfigs.length) return;

    const deltaRows = deltaConfigs.map(() => []);
    let deletedIds = new Set();
    const serverSnapshotsReady = deltaConfigs.map(() => false);
    let fullFallbackStarted = false;
    const startFullFallback = error => {
      if (!isCurrent() || fullFallbackStarted) return;
      fullFallbackStarted = true;
      console.warn(`Sinkronisasi delta cache ${cacheName} gagal; beralih ke pembacaan lengkap.`, error);
      activeUnsubscribers.splice(0).forEach(unsubscribe => { try { unsubscribe(); } catch (_) {} });
      attach(onSnapshot(fullQuery, { includeMetadataChanges: true }, snapshot => {
        if (!isCurrent()) return;
        const rows = rowsFromSnapshot(snapshot);
        onRows(rows, { cached: false, fromCache: snapshot.metadata?.fromCache === true, source: "full-fallback" });
        if (snapshot.metadata?.fromCache !== true && periodKey === jakartaCachePeriodKey(new Date())) {
          writeDailyCache(cacheName, rows, ownerUid, ownerRole, periodKey, Date.now() - 5000, ownerBranchId);
        }
      }, fallbackError => { if (isCurrent()) onQueryError(fallbackError); }));
    };
    const mergedRows = () => {
      const merged = new Map(cachedRows.map(row => [row.id, row]));
      deltaRows.forEach(rows => rows.forEach(row => merged.set(row.id, { ...(merged.get(row.id) || {}), ...row })));
      deletedIds.forEach(id => merged.delete(id));
      return [...merged.values()];
    };

    deltaConfigs.forEach((config, index) => {
      attach(onSnapshot(config.query, { includeMetadataChanges: true }, snapshot => {
        if (!isCurrent()) return;
        const rows = rowsFromSnapshot(snapshot);
        if (typeof config.deletedIdsFromSnapshot === "function") {
          deletedIds = new Set(config.deletedIdsFromSnapshot(snapshot).map(id => String(id)));
        } else {
          deltaRows[index] = rows;
        }
        const currentRows = mergedRows();
        onRows(currentRows, { cached: true, fromCache: snapshot.metadata?.fromCache === true, source: "delta" });
        if (snapshot.metadata?.fromCache !== true) serverSnapshotsReady[index] = true;
        if (serverSnapshotsReady.every(Boolean) && periodKey === jakartaCachePeriodKey(new Date())) {
          writeDailyCache(cacheName, currentRows, ownerUid, ownerRole, periodKey, Date.now() - 5000, ownerBranchId);
        }
      }, error => startFullFallback(error)));
    });
  })().catch(error => {
    if (!isCurrent()) return;
    console.warn(`Cache harian ${cacheName} tidak dapat digunakan; memuat data dari Firestore.`, error);
    attach(onSnapshot(fullQuery, { includeMetadataChanges: true }, snapshot => {
      if (!isCurrent()) return;
      const rows = rowsFromSnapshot(snapshot);
      onRows(rows, { cached: false, fromCache: snapshot.metadata?.fromCache === true, source: "full-fallback" });
      const fallbackPeriodKey = jakartaCachePeriodKey(new Date());
      if (snapshot.metadata?.fromCache !== true) {
        writeDailyCache(cacheName, rows, ownerUid, ownerRole, fallbackPeriodKey, Date.now() - 5000, ownerBranchId);
      }
    }, error => { if (isCurrent()) onQueryError(error); }));
  });
}
function resetStore() {
  store = { menus: [], partners: [], users: [], transactions: [], cashflows: [], movements: [], dashboardTransactions: [], dashboardCashflows: [], dashboardMovements: [], dashboardManualRevenue: [],
  dashboardTodayTransactions: [], dashboardTodayMovements: [], dashboardTodayCashflows: [], dashboardTodayManualRevenue: [], financeTransactions: [], financeCashflows: [], financeManualRevenue: [], financePartnerSales: [], transferSales: [], partnerPayouts: [], partnerSales: [], stockRequests: [], pendingStockRequests: [], labelPrintRequests: [], pendingLabelPrintRequests: [], dailyStockMovements: [], partnerManagementTodayMovements: [], dailyClosings: [], closingSummaries: [], partnerDailySummary: null, todayClosing: null };
  menusLoaded = false;
  partnersLoaded = false;
  usersLoaded = false;
  menusDataFromDailyCache = false;
  partnersDataFromDailyCache = false;
  usersDataFromDailyCache = false;
  pendingStockRequestsLoaded = false;
  pendingLabelPrintRequestsLoaded = false;
  pageSubscriptionKey = "";
}

async function validateLoginProfile(userData) {
  const role = String(userData?.role || "");
  if (userData?.active !== true) throw new Error("Akun ini dinonaktifkan. Hubungi Admin.");
  if (!ROLE_LABELS[role]) throw new Error("Role akun tidak dikenali. Hubungi Admin.");

  // Pemeriksaan struktur profil dilakukan sebelum workspace dibuka.
  // Validasi cabang dari server dijalankan paralel di latar belakang agar
  // pengguna tidak tertahan pada layar verifikasi untuk satu pembacaan tambahan.
  if (["spv", "cashier"].includes(role) && !String(userData?.branchId || "").trim()) {
    throw new Error("Akun ini belum ditempatkan pada cabang. Hubungi Superadmin pusat.");
  }
  return { ...userData };
}

async function verifyAssignedBranchInBackground(userUid, userProfile) {
  const role = String(userProfile?.role || "");
  if (!["spv", "cashier"].includes(role)) return;
  const branchId = String(userProfile?.branchId || "").trim();
  if (!branchId) return;
  try {
    const branchSnap = await getDocFromServer(doc(db, "branches", branchId));
    if (currentUser?.uid !== userUid) return;
    if (!branchSnap.exists() || branchSnap.data()?.active !== true) {
      toast("Cabang akun ini tidak ditemukan atau sudah tidak aktif. Hubungi Superadmin pusat.", "error");
      await signOut(auth);
      return;
    }
    const branchName = String(branchSnap.data()?.name || userProfile.branchName || "");
    if (profile?.uid === userUid && profile.branchName !== branchName) {
      profile = { ...profile, branchName };
      showShell();
    }
  } catch (error) {
    // Gangguan jaringan sementara tidak membuat pengguna keluar dari sesi.
    // Firestore Rules tetap memeriksa akses cabang pada setiap query/tulisan.
    console.warn("Pemeriksaan cabang latar belakang belum selesai:", error);
  }
}

function branchMigrationErrorMessage(error) {
  const code = String(error?.code || "").replace(/^functions\//, "");
  if (code === "not-found" || code === "unimplemented") {
    return "Cloud Function initializeBranchData belum tersedia. Deploy fungsi tersebut dari folder functions.";
  }
  if (code === "permission-denied") {
    return "Cloud Function hanya dapat dijalankan oleh akun Superadmin aktif. Pastikan profil Superadmin benar.";
  }
  if (code === "internal") {
    return "Cloud Function initializeBranchData gagal di server. Periksa Logs fungsi tersebut di Firebase Console.";
  }
  if (code === "failed-precondition") {
    return "Cabang pertama belum dibuat sebagai cabang utama. Buat cabang melalui menu Cabang terlebih dahulu.";
  }
  const detail = String(error?.message || "").trim();
  return detail || "Persiapan Cabang 1 belum berhasil. Periksa status Cloud Function initializeBranchData.";
}

async function runInitialBranchMigration() {
  if (profile?.role !== "superadmin") {
    toast("Hanya Superadmin pusat yang dapat menyiapkan data cabang pertama.", "error");
    return false;
  }
  const actorUid = String(currentUser?.uid || profile?.uid || "");
  if (!actorUid) return false;
  if (branchMigrationStatus === "complete") return true;
  if (branchMigrationPromise) return branchMigrationPromise;

  branchMigrationStatus = "running";
  branchMigrationError = null;
  if (profile?.uid === actorUid && profile?.role === "superadmin" && activePage === "dashboard") renderPage();

  let task;
  task = Promise.resolve().then(async () => {
    try {
      if (typeof initializeBranchDataCallable !== "function") {
        throw Object.assign(new Error("Cloud Function initializeBranchData belum dikonfigurasi pada aplikasi."), { code: "functions/not-found" });
      }
      const result = await initializeBranchDataCallable({});
      if ((currentUser?.uid || profile?.uid) !== actorUid) return false;
      if (result?.data?.ready !== true) throw new Error("Cloud Function belum mengonfirmasi bahwa Cabang 1 siap.");
      branchMigrationStatus = "complete";
      branchMigrationError = null;
      const defaultBranch = branches.find(item => item.id === DEFAULT_BRANCH_ID);
      if (defaultBranch) defaultBranch.legacyDataMigrated = true;
      renderNav();
      if (result.data.alreadyCompleted !== true) {
        toast("Data lama berhasil dihubungkan ke cabang pertama.", "success");
      }
      return true;
    } catch (error) {
      if ((currentUser?.uid || profile?.uid) !== actorUid) {
        console.warn("Persiapan cabang selesai setelah sesi pengguna berubah.", error);
        return false;
      }
      branchMigrationStatus = "error";
      branchMigrationError = error;
      console.error("Persiapan Cabang 1 gagal; sesi pengguna tidak otomatis dikeluarkan.", {
        code: error?.code || "unknown",
        message: error?.message || String(error),
        details: error?.details || null
      });
      toast(`Persiapan Cabang 1 belum selesai. ${branchMigrationErrorMessage(error)}`, "error");
      return false;
    } finally {
      if (branchMigrationPromise === task) branchMigrationPromise = null;
      if (profile?.uid === actorUid && activePage === "dashboard" && profile?.role === "superadmin") renderPage();
    }
  });
  branchMigrationPromise = task;
  return task;
}

function renderBranchMigrationNotice() {
  if (profile?.role !== "superadmin" || !branches.some(item => item.id === DEFAULT_BRANCH_ID)
      || !["pending", "running", "error"].includes(branchMigrationStatus)) return "";
  const failed = branchMigrationStatus === "error";
  const running = branchMigrationStatus === "running";
  const message = failed
    ? branchMigrationErrorMessage(branchMigrationError)
    : running
      ? "Sedang menghubungkan data lama ke cabang pertama. Login pengguna lain tetap tidak terganggu."
      : "Cabang pertama sudah dibuat, tetapi data operasional lama belum dihubungkan. Jalankan persiapan ini satu kali agar riwayat lama masuk ke cabang pertama.";
  const button = running
    ? '<span class="muted">Memproses…</span>'
    : '<button type="button" class="btn btn-primary" id="retry-branch-migration">Hubungkan data lama</button>';
  return `<section class="panel" style="margin-bottom:14px;border:1px solid ${failed ? "#d9a441" : "#9ab6d2"};background:${failed ? "#fffaf0" : "#f4f8fc"}"><div class="panel-header"><div><h3 class="panel-title">${failed ? "Persiapan cabang belum selesai" : running ? "Menyiapkan data cabang pertama" : "Hubungkan data lama ke cabang pertama"}</h3><div class="panel-subtitle">${escapeHtml(message)}</div></div>${button}</div></section>`;
}

async function verifyBranchMigrationStatusFromServer() {
  if (profile?.role !== "superadmin") return false;
  if (branchMigrationMarkerCheckPromise) return branchMigrationMarkerCheckPromise;
  const actorUid = String(profile.uid || currentUser?.uid || "");
  let task;
  task = Promise.resolve().then(async () => {
    try {
      const [branchSnap, markerSnap] = await Promise.all([
        getDocFromServer(firestoreDoc(db, "branches", DEFAULT_BRANCH_ID)),
        getDocFromServer(firestoreDoc(db, "systemMeta", "branchMigrationV1"))
      ]);
      if (String(profile?.uid || currentUser?.uid || "") !== actorUid) return false;
      const branchData = branchSnap.exists() ? branchSnap.data() : null;
      const markerCompleted = markerSnap.exists() && markerSnap.data()?.completed === true;
      // Marker sistem menjadi sumber konfirmasi jika metadata cabang tertinggal.
      // Cabang harus tetap ada; marker yatim tidak dianggap sebagai migrasi siap.
      const completed = Boolean(branchData) && (branchData.legacyDataMigrated === true || markerCompleted);
      if (completed && markerCompleted && branchData.legacyDataMigrated !== true) {
        try {
          await updateDoc(firestoreDoc(db, "branches", DEFAULT_BRANCH_ID), {
            legacyDataMigrated: true
          });
        } catch (repairError) {
          // Migrasi tetap selesai karena marker server sudah final; perbaikan metadata
          // akan dicoba lagi pada pemeriksaan berikutnya.
          console.warn("Marker migrasi selesai, tetapi metadata Cabang 1 belum dapat diselaraskan.", repairError);
        }
      }
      const defaultBranch = branches.find(item => item.id === DEFAULT_BRANCH_ID);
      if (defaultBranch && completed) defaultBranch.legacyDataMigrated = true;
      branchMigrationStatus = completed ? "complete" : (branchData ? "pending" : "idle");
      if (completed) branchMigrationError = null;
      if (activePage === "dashboard") renderPage();
      return completed;
    } catch (error) {
      console.warn("Pemeriksaan status migrasi cabang dari server gagal; status lokal tidak dianggap selesai.", error);
      if (profile?.role === "superadmin" && branches.some(item => item.id === DEFAULT_BRANCH_ID)
        && branchMigrationStatus !== "running") {
        branchMigrationStatus = "pending";
        if (activePage === "dashboard") renderPage();
      }
      return false;
    }
  }).finally(() => {
    if (branchMigrationMarkerCheckPromise === task) branchMigrationMarkerCheckPromise = null;
  });
  branchMigrationMarkerCheckPromise = task;
  return task;
}

function subscribeBranches() {
  const canReadBranchDirectory = ["superadmin", "partner"].includes(profile?.role);
  if (!canReadBranchDirectory) return;
  const isSuperadminActor = profile?.role === "superadmin";
  const unsubscribe = onSnapshot(firestoreQuery(collection(db, "branches"), where("active", "==", true), limit(200)), { includeMetadataChanges: true }, snapshot => {
    branches = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
      .filter(item => item.active !== false)
      .sort((a, b) => (a.isDefault === true ? -1 : b.isDefault === true ? 1 : 0)
        || String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base" }));
    branchesLoaded = true;
    if (selectedBranchId && !branches.some(item => item.id === selectedBranchId)) selectedBranchId = null;
    // Migrasi data lama tetap menjadi urusan Superadmin; Mitra hanya memerlukan
    // direktori cabang aktif untuk menentukan tujuan pengajuan stok.
    if (isSuperadminActor && snapshot.metadata?.fromCache !== true) {
      const defaultBranch = branches.find(item => item.id === DEFAULT_BRANCH_ID);
      if (!defaultBranch) {
        branchMigrationStatus = "idle";
        branchMigrationVerifiedUid = profile?.uid || "";
      } else if (defaultBranch.legacyDataMigrated === true) {
        branchMigrationStatus = "complete";
        branchMigrationError = null;
        branchMigrationVerifiedUid = profile?.uid || "";
      } else if (branchMigrationStatus !== "running" && branchMigrationVerifiedUid !== String(profile?.uid || "")) {
        branchMigrationVerifiedUid = String(profile?.uid || "");
        void verifyBranchMigrationStatusFromServer();
      }
    }
    renderNav();
    if (["dashboard", "accounts", "newMenu", "requests"].includes(activePage)) renderPage();
  }, onDataError);
  unsubscribers.push(unsubscribe);
}

function openRenameBranchModal(branchId) {
  if (profile?.role !== "superadmin") return;
  const branch = branches.find(item => item.id === String(branchId));
  if (!branch) return toast("Cabang tidak ditemukan.", "error");
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-branch-modal-backdrop><section class="modal" role="dialog" aria-modal="true" aria-labelledby="rename-branch-title"><div class="modal-head"><div><h2 id="rename-branch-title">Ubah nama cabang</h2><p>Perubahan nama tidak mengubah ID cabang, akun SPV/Kasir, transaksi, stok, maupun riwayat closing.</p></div><button type="button" class="modal-close" data-branch-modal-close aria-label="Tutup">×</button></div><form id="rename-branch-form"><div class="form-field"><label for="rename-branch-name">Nama cabang</label><input id="rename-branch-name" name="name" maxlength="80" required value="${escapeHtml(branch.name || "")}"></div><div class="form-actions"><button type="button" class="btn btn-light" data-branch-modal-close>Batal</button><button type="submit" class="btn btn-primary">Simpan nama</button></div></form></section></div>`;
  root.querySelectorAll("[data-branch-modal-close], [data-branch-modal-backdrop]").forEach(element => element.addEventListener("click", event => {
    if (event.target === element || element.matches("[data-branch-modal-close]")) root.innerHTML = "";
  }));
  $("#rename-branch-form", root)?.addEventListener("submit", event => renameBranchSubmit(event, branch.id));
  $("#rename-branch-name", root)?.focus();
}

function openDeleteBranchModal(branchId) {
  if (profile?.role !== "superadmin") return;
  const branch = branches.find(item => item.id === String(branchId));
  if (!branch) return toast("Cabang tidak ditemukan.", "error");
  if (branch.id === DEFAULT_BRANCH_ID || branch.isDefault === true) {
    return toast("Cabang utama tidak dapat dihapus karena menjadi tempat data operasional lama KALAP.", "error");
  }
  if (branches.length <= 1) return toast("Cabang aktif terakhir tidak dapat dihapus.", "error");
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-branch-delete-backdrop><section class="modal" role="dialog" aria-modal="true" aria-labelledby="delete-branch-title"><div class="modal-head"><div><h2 id="delete-branch-title">Hapus cabang</h2><p>Cabang <strong>${escapeHtml(branch.name || "")}</strong> akan dikeluarkan dari daftar cabang aktif. Data menu, transaksi, stok, laporan, dan riwayat tetap disimpan. Pindahkan akun SPV/Kasir yang masih ditugaskan ke cabang ini sebelum menghapusnya.</p></div><button type="button" class="modal-close" data-branch-delete-close aria-label="Tutup">×</button></div><form id="delete-branch-form" data-branch-id="${escapeHtml(branch.id)}"><div class="form-field"><label for="delete-branch-confirm-name">Ketik nama cabang untuk mengonfirmasi</label><input id="delete-branch-confirm-name" name="confirmName" maxlength="80" autocomplete="off" required placeholder="${escapeHtml(branch.name || "Nama cabang")}"></div><div class="form-actions"><button type="button" class="btn btn-light" data-branch-delete-close>Batal</button><button type="submit" class="btn btn-danger">Hapus cabang</button></div></form></section></div>`;
  root.querySelectorAll("[data-branch-delete-close], [data-branch-delete-backdrop]").forEach(element => element.addEventListener("click", event => {
    if (event.target === element || element.matches("[data-branch-delete-close]")) root.innerHTML = "";
  }));
  root.querySelector("#delete-branch-form")?.addEventListener("submit", deleteBranchSubmit);
  root.querySelector("#delete-branch-confirm-name")?.focus();
}

async function deleteBranchSubmit(event) {
  event.preventDefault();
  if (profile?.role !== "superadmin") return;
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const branchId = String(form.dataset.branchId || "");
  const branch = branches.find(item => item.id === branchId);
  if (!branch) return toast("Cabang tidak ditemukan atau sudah tidak aktif.", "error");
  if (branchId === DEFAULT_BRANCH_ID || branch.isDefault === true) return toast("Cabang utama tidak dapat dihapus.", "error");
  if (branches.length <= 1) return toast("Cabang aktif terakhir tidak dapat dihapus.", "error");
  const confirmName = String(new FormData(form).get("confirmName") || "").trim();
  if (confirmName.toLocaleLowerCase("id-ID") !== String(branch.name || "").trim().toLocaleLowerCase("id-ID")) {
    return toast("Nama cabang yang diketik belum cocok.", "error");
  }
  setBusy(button, true, "Menghapus...");
  try {
    const branchRef = firestoreDoc(db, "branches", branchId);
    const [liveBranchSnap, assignedUsersSnap] = await Promise.all([
      getDocFromServer(branchRef),
      getDocsFromServer(firestoreQuery(collection(db, "users"), where("branchId", "==", branchId)))
    ]);
    if (!liveBranchSnap.exists() || liveBranchSnap.data()?.active !== true) {
      throw new Error("Cabang sudah tidak aktif atau telah dihapus sebelumnya.");
    }
    const assignedStaff = assignedUsersSnap.docs
      .map(item => ({ id: item.id, ...item.data() }))
      .filter(user => user.active !== false && ["spv", "cashier"].includes(String(user.role || "")));
    if (assignedStaff.length) {
      const roleSummary = `${assignedStaff.length} akun SPV/Kasir aktif`;
      throw new Error(`Cabang masih digunakan oleh ${roleSummary}. Pindahkan akun tersebut ke cabang aktif lain melalui Akun Pengguna sebelum menghapus cabang ini.`);
    }
    await updateDoc(branchRef, {
      active: false,
      deletedAt: serverTimestamp(),
      deletedBy: profile.uid,
      updatedAt: serverTimestamp(),
      updatedBy: profile.uid
    });
    const verifiedSnap = await getDocFromServer(branchRef);
    if (!verifiedSnap.exists() || verifiedSnap.data()?.active !== false) {
      throw new Error("Firebase belum mengonfirmasi penonaktifan cabang. Muat ulang daftar cabang sebelum mencoba lagi.");
    }
    branches = branches.filter(item => item.id !== branchId);
    $("#modal-root").innerHTML = "";
    branchMenuExpanded = false;
    if (selectedBranchId === branchId) await switchAdminBranch(null);
    else renderNav();
    toast(`Cabang ${branch.name || "terpilih"} berhasil dihapus dari daftar cabang aktif. Data historis tetap tersimpan.`, "success");
  } catch (error) {
    console.error("Branch delete failed", error);
    toast(`Cabang gagal dihapus: ${friendlyError(error)}`, "error");
  } finally {
    setBusy(button, false);
  }
}

async function renameBranchSubmit(event, branchId) {
  event.preventDefault();
  if (profile?.role !== "superadmin") return;
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const name = String(new FormData(form).get("name") || "").trim();
  if (!name) return toast("Nama cabang wajib diisi.", "error");
  if (name.length > 80) return toast("Nama cabang maksimal 80 karakter.", "error");
  setBusy(button, true, "Menyimpan...");
  try {
    const existingSnap = await getDocsFromServer(firestoreQuery(collection(db, "branches"), limit(200)));
    const duplicate = existingSnap.docs.find(item => item.id !== branchId
      && String(item.data().name || "").trim().toLowerCase() === name.toLowerCase());
    if (duplicate) throw new Error("Nama cabang tersebut sudah digunakan.");
    await updateDoc(firestoreDoc(db, "branches", branchId), {
      name,
      nameCustomized: true,
      updatedAt: serverTimestamp(),
      updatedBy: profile.uid
    });
    const persistedBranch = await getDocFromServer(firestoreDoc(db, "branches", branchId));
    if (!persistedBranch.exists() || String(persistedBranch.data()?.name || "").trim() !== name) {
      throw new Error("Firebase belum mengonfirmasi nama cabang yang baru. Muat ulang daftar cabang sebelum mencoba lagi.");
    }
    const localBranch = branches.find(item => item.id === branchId);
    if (localBranch) Object.assign(localBranch, persistedBranch.data());
    $("#modal-root").innerHTML = "";
    renderNav();
    if (activePage === "dashboard" || activePage === "closing" || activePage === "finance") renderPage();
    toast(`Nama cabang berhasil diubah menjadi ${name}.`, "success");
  } catch (error) {
    console.error("Branch rename failed", error);
    toast(`Nama cabang gagal diubah: ${friendlyError(error)}`, "error");
  } finally {
    setBusy(button, false);
  }
}

function openCreateBranchModal() {
  if (profile?.role !== "superadmin") return;
  const root = $("#modal-root");
  const defaultBranch = branches.find(item => item.id === DEFAULT_BRANCH_ID);
  const isNamingDefaultPlaceholder = defaultBranch
    && String(defaultBranch.name || "").trim().toLowerCase() === "cabang 1"
    && defaultBranch.nameCustomized !== true;
  const branchHelp = isNamingDefaultPlaceholder
    ? "Cabang 1 masih memakai nama bawaan. Nama yang kamu simpan di sini akan mengganti nama Cabang 1 yang sudah menampung data lama, bukan membuat cabang kedua. Setelah itu, tombol ini digunakan untuk menambah cabang berikutnya."
    : defaultBranch
      ? "Buat ruang operasional baru. Akun SPV/Kasir dapat ditempatkan ke cabang ini saat dibuat. Nama cabang yang sudah ada dapat diubah melalui ikon pensil pada daftar cabang."
      : "Cabang pertama akan menjadi cabang utama dan menerima data operasional lama yang sudah ada di KALAP.";
  const modalTitle = isNamingDefaultPlaceholder ? "Tetapkan nama cabang pertama" : "Tambah cabang";
  const submitLabel = isNamingDefaultPlaceholder ? "Simpan nama cabang" : "Simpan cabang";
  root.innerHTML = `<div class="modal-backdrop" data-branch-modal-backdrop><section class="modal" role="dialog" aria-modal="true" aria-labelledby="create-branch-title"><div class="modal-head"><div><h2 id="create-branch-title">${modalTitle}</h2><p>${escapeHtml(branchHelp)}</p></div><button type="button" class="modal-close" data-branch-modal-close aria-label="Tutup">×</button></div><form id="create-branch-form"><div class="form-field"><label for="new-branch-name">Nama cabang</label><input id="new-branch-name" name="name" maxlength="80" required placeholder="Contoh: Cabang Medan Baru"></div><div class="form-actions"><button type="button" class="btn btn-light" data-branch-modal-close>Batal</button><button type="submit" class="btn btn-primary">${submitLabel}</button></div></form></section></div>`;
  root.querySelectorAll("[data-branch-modal-close], [data-branch-modal-backdrop]").forEach(element => element.addEventListener("click", event => {
    if (event.target === element || element.matches("[data-branch-modal-close]")) root.innerHTML = "";
  }));
  $("#create-branch-form", root)?.addEventListener("submit", createBranchSubmit);
  $("#new-branch-name", root)?.focus();
}

async function createBranchSubmit(event) {
  event.preventDefault();
  if (profile?.role !== "superadmin") return;
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const name = String(new FormData(form).get("name") || "").trim();
  if (!name) return toast("Nama cabang wajib diisi.", "error");
  setBusy(button, true, "Menyimpan...");
  let createdDefaultBranch = false;
  try {
    // Gunakan data server agar cabang pertama hanya ditetapkan satu kali.
    const existingSnap = await getDocsFromServer(firestoreQuery(collection(db, "branches"), limit(200)));
    const existingRows = existingSnap.docs.map(item => ({ id: item.id, ...item.data() }));
    const defaultBranchRow = existingRows.find(item => item.id === DEFAULT_BRANCH_ID);
    const isNamingDefaultPlaceholder = defaultBranchRow
      && String(defaultBranchRow.name || "").trim().toLowerCase() === "cabang 1"
      && defaultBranchRow.nameCustomized !== true;
    if (existingRows.some(item => item.id !== (isNamingDefaultPlaceholder ? DEFAULT_BRANCH_ID : "")
      && String(item.name || "").trim().toLowerCase() === name.toLowerCase())) {
      throw new Error("Nama cabang tersebut sudah digunakan.");
    }
    if (isNamingDefaultPlaceholder) {
      await updateDoc(firestoreDoc(db, "branches", DEFAULT_BRANCH_ID), {
        name,
        nameCustomized: true,
        updatedAt: serverTimestamp(),
        updatedBy: profile.uid
      });
      const persistedDefault = await getDocFromServer(firestoreDoc(db, "branches", DEFAULT_BRANCH_ID));
      if (!persistedDefault.exists() || String(persistedDefault.data()?.name || "").trim() !== name) {
        throw new Error("Firebase belum mengonfirmasi nama Cabang 1 yang baru. Coba muat ulang lalu simpan kembali.");
      }
      const localDefault = branches.find(item => item.id === DEFAULT_BRANCH_ID);
      if (localDefault) Object.assign(localDefault, persistedDefault.data());
      $("#modal-root").innerHTML = "";
      renderNav();
      renderPage();
      toast(`Nama cabang utama berhasil disimpan: ${name}. Data lama tetap berada di cabang ini.`, "success");
      return;
    }
    const hasDefaultBranch = existingRows.some(item => item.id === DEFAULT_BRANCH_ID);
    const isDefault = !hasDefaultBranch;
    const branchId = isDefault ? DEFAULT_BRANCH_ID : null;
    const branchRef = isDefault
      ? doc(db, "branches", DEFAULT_BRANCH_ID)
      : doc(collection(db, "branches"));
    await setDoc(branchRef, {
      name,
      active: true,
      isDefault,
      legacyDataMigrated: isDefault ? false : true,
      nameCustomized: true,
      createdAt: serverTimestamp(),
      createdBy: profile.uid,
      updatedAt: serverTimestamp(),
      updatedBy: profile.uid
    });
    createdDefaultBranch = isDefault;
    if (!isDefault) {
      // New branches are immediately available, but have no inherited legacy data.
      toast(`Cabang ${name} berhasil ditambahkan.`, "success");
    }
    $("#modal-root").innerHTML = "";
    if (createdDefaultBranch) {
      branchMigrationStatus = "pending";
      toast(`Cabang ${name} berhasil dibuat. Data lama perlu dihubungkan ke cabang ini.`, "success");
      // Migrasi dilakukan oleh Superadmin sebagai langkah penyiapan cabang,
      // bukan oleh proses login pengguna.
      await runInitialBranchMigration();
    }
  } catch (error) {
    toast(friendlyError(error), "error");
  } finally {
    setBusy(button, false);
  }
}

async function switchAdminBranch(branchId = null) {
  if (profile?.role !== "superadmin") return;
  const nextId = branchId ? String(branchId) : null;
  if (nextId && !branches.some(item => item.id === nextId)) return toast("Cabang tidak ditemukan atau sudah dinonaktifkan.", "error");
  if (selectedBranchId === nextId) {
    branchMenuExpanded = false;
    renderNav();
    return;
  }
  selectedBranchId = nextId;
  branchMenuExpanded = false;
  activePage = "dashboard";
  resetStore();
  cart.clear();
  startSubscriptions();
  renderPage();
}

async function startApp() {
  if (!isFirebaseConfigured) {
    $("#firebase-setup-note")?.classList.remove("hidden");
    $("#login-submit").disabled = true;
    setOperationLoading(false);
    return;
  }
  setOperationLoading(true, "Menyiapkan KALAP", "Menghubungkan layanan dan memeriksa sesi akun.");
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  functions = getFunctions(app, "asia-southeast2");
  deletePartnerAuthUsersCallable = httpsCallable(functions, "deletePartnerAuthUsers");
  initializeBranchDataCallable = httpsCallable(functions, "initializeBranchData");
  receiveStockCallable = httpsCallable(functions, "receiveStock");
  const rememberEnabled = rememberMeEnabled();
  const rememberCheckbox = $("#login-remember");
  if (rememberCheckbox) rememberCheckbox.checked = rememberEnabled;
  // Legacy sessions from before this option default to tab/session persistence.
  // A user can opt into persistent login explicitly by checking Ingat Saya.
  try {
    // Start Auth persistence and Firestore initialization together; neither depends on the other.
    authPersistenceReady = setPersistence(auth, rememberEnabled ? browserLocalPersistence : browserSessionPersistence)
      .then(() => { authPersistenceMode = rememberEnabled; });
  } catch (persistenceError) {
    console.warn("Firebase Auth persistence could not be configured:", persistenceError);
  }
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
  } catch (cacheError) {
    console.warn("Persistent Firestore cache unavailable; using default cache.", cacheError);
    db = getFirestore(app);
  }
  // Do not block Auth session detection on persistence setup. The login form
  // still awaits authPersistenceReady before a manual sign-in operation.

  const applyProfile = userData => {
    if (!userData.active) throw new Error("Akun ini dinonaktifkan. Hubungi Admin.");
    if (!ROLE_LABELS[userData.role]) throw new Error("Role akun tidak dikenali. Hubungi Admin.");
    if (["spv", "cashier"].includes(userData.role) && !String(userData.branchId || "").trim()) throw new Error("Akun ini belum ditempatkan pada cabang. Hubungi Superadmin pusat.");
    profile = { uid: currentUser.uid, ...userData };
    selectedBranchId = null;
    branchMenuExpanded = false;
    monthKey = jakartaMonthKey(new Date());
    historyDate = jakartaDateKey(new Date());
    historySearchQuery = "";
    historyCurrentPage = 1;
    lastPartnerStickerStatusSignature = "";
    dashboardDateKey = historyDate;
    financeFromDate = historyDate;
    financeToDate = historyDate;
    financeBookMonth = jakartaMonthKey(new Date());
    manualCashBookEntries = [];
    manualCashBookLoading = false;
    manualCashBookError = "";
    manualCashBookFormDate = historyDate;
    manualCashBookEditingId = "";
    posTransactionSearchQuery = "";
    stockDailyDateKey = historyDate;
    stockDailySearchQuery = "";
    stockDailyCurrentPage = 1;
    chartDays = 31;
    activePage = userData.role === "cashier" ? "pos" : userData.role === "partner" ? "partnerHome" : "dashboard";
    showShell();
    startSubscriptions();
    renderPage();
    setOperationLoading(false);
  };

  onAuthStateChanged(auth, async user => {
    if (!user) {
      currentUser = null;
      liveStaffProfileVerificationCache.clear();
      profile = null;
      selectedBranchId = null;
      branches = [];
      branchesLoaded = false;
      branchMenuExpanded = false;
      branchMigrationStatus = "idle";
      branchMigrationError = null;
      branchMigrationPromise = null;
      safeUnsubscribe(unsubscribers);
      stopPageSubscriptions();
      safeUnsubscribe(monthUnsubscribers);
      safeUnsubscribe(dashboardUnsubscribers);
      safeUnsubscribe(dashboardTodayUnsubscribers);
      safeUnsubscribe(transferUnsubscribers);
      safeUnsubscribe(financeUnsubscribers);
      safeUnsubscribe(manualCashBookUnsubscribers);
      if (stockDailyUnsubscriber) { try { stockDailyUnsubscriber(); } catch (_) {} stockDailyUnsubscriber = null; }
      if (partnerManagementTodayUnsubscriber) { try { partnerManagementTodayUnsubscriber(); } catch (_) {} partnerManagementTodayUnsubscriber = null; }
      if (closingSummariesUnsubscriber) { try { closingSummariesUnsubscriber(); } catch (_) {} closingSummariesUnsubscriber = null; }
      if (partnerClosingUnsubscriber) { try { partnerClosingUnsubscriber(); } catch (_) {} partnerClosingUnsubscriber = null; }
      if (todayClosingUnsubscriber) { try { todayClosingUnsubscriber(); } catch (_) {} todayClosingUnsubscriber = null; }
      resetStore();
      cart.clear();
      showLogin();
      setOperationLoading(false);
      return;
    }
    currentUser = user;
    resetStore();
    setOperationLoading(true, "Memverifikasi akun", "Memastikan akun aktif dan memeriksa penempatan cabang bila diperlukan.");
    const profileRef = doc(db, "users", user.uid);
    try {
      // Try the local cache first: repeat logins can open the workspace immediately.
      let cached = null;
      try { cached = await getDocFromCache(profileRef); } catch (_) { /* first visit: no cached profile */ }
      if (cached?.exists()) {
        const preparedCachedProfile = await validateLoginProfile(cached.data());
        applyProfile(preparedCachedProfile);
        // Buka workspace dari cache terlebih dahulu. Verifikasi server dan cabang
        // berjalan setelahnya tanpa menahan layar loading.
        getDocFromServer(profileRef).then(async serverSnap => {
          if (!serverSnap.exists() || serverSnap.data().active !== true || !ROLE_LABELS[serverSnap.data().role]) {
            await signOut(auth);
            return;
          }
          const fresh = await validateLoginProfile(serverSnap.data());
          if (currentUser?.uid !== user.uid) return;
          if (["superadmin", "spv"].includes(String(fresh.role || "")) && fresh.active === true) {
            liveStaffProfileVerificationCache.set(user.uid, { profile: { uid: user.uid, ...fresh }, checkedAt: Date.now() });
          }
          const roleChanged = profile?.role !== fresh.role || profile?.partnerId !== fresh.partnerId
            || profile?.branchId !== fresh.branchId || profile?.active !== fresh.active;
          profile = { uid: user.uid, ...fresh };
          if (roleChanged) { startSubscriptions(); renderPage(); }
          void verifyAssignedBranchInBackground(user.uid, fresh);
        }).catch(error => console.warn("Profile background verification failed:", error));
        return;
      }
      const snap = await getDocFromServer(profileRef);
      if (!snap.exists()) throw new Error("Profil akun belum dibuat oleh Admin.");
      const preparedProfile = await validateLoginProfile(snap.data());
      if (["superadmin", "spv"].includes(String(preparedProfile.role || "")) && preparedProfile.active === true) {
        liveStaffProfileVerificationCache.set(user.uid, { profile: { uid: user.uid, ...preparedProfile }, checkedAt: Date.now() });
      }
      applyProfile(preparedProfile);
      void verifyAssignedBranchInBackground(user.uid, preparedProfile);
    } catch (error) {
      toast(friendlyError(error), "error");
      setOperationLoading(false);
      await signOut(auth);
    }
  });
}

function showLogin() {
  $("#login-screen").classList.remove("hidden");
  $("#app-shell").classList.add("hidden");
}
function showShell() {
  $("#login-screen").classList.add("hidden");
  $("#app-shell").classList.remove("hidden");
  const name = profile.displayName || profile.name || currentUser.email || "Pengguna";
  $("#user-name").textContent = name;
  $("#user-role").textContent = ROLE_LABELS[profile.role];
  $("#user-avatar").textContent = name.trim().charAt(0).toUpperCase();
  $("#footer-year").textContent = new Date().getFullYear();
  updateClockLabels();
}
function updateClockLabels() {
  $("#topbar-date").textContent = DATE_LONG.format(new Date());
  $("#footer-year").textContent = new Date().getFullYear();
}

function subscribeTodayClosing(dateKey = jakartaDateKey(new Date())) {
  if (todayClosingUnsubscriber) { try { todayClosingUnsubscriber(); } catch (_) {} todayClosingUnsubscriber = null; }
  store.todayClosing = null;
  if (!profile || !dateKey || !["superadmin", "spv", "cashier"].includes(profile.role)) return;
  if (profile.role === "superadmin" && !selectedBranchId) return;
  todayClosingUnsubscriber = onSnapshot(doc(db, "dailyClosings", dateKey), snap => {
    store.todayClosing = snap.exists() ? { id: snap.id, ...snap.data() } : null;
    renderIfPage("pos", "stock", "partnerHome", "partnerMenu", "requests");
  }, onDataErrorFor("Header closing tanggal berjalan"));
}

function subscribePartnerDailySummary(dateKey = jakartaDateKey(new Date())) {
  if (partnerClosingUnsubscriber) { try { partnerClosingUnsubscriber(); } catch (_) {} partnerClosingUnsubscriber = null; }
  store.partnerDailySummary = null;
  if (profile?.role !== "partner" || !profile.partnerId) return;
  const summaryRef = doc(db, "dailyClosings", dateKey, "partnerSummaries", profile.partnerId);
  partnerClosingUnsubscriber = onSnapshot(summaryRef, snap => {
    store.partnerDailySummary = snap.exists() ? { id: snap.id, ...snap.data() } : null;
    if (activePage === "partnerHome") renderPage();
  }, onDataError);
}

async function subscribeClosingSummaries(dateKey = selectedClosingDateKey) {
  const key = String(dateKey || "");
  if (!profile || !["superadmin", "spv"].includes(profile.role) || !key || activePage !== "closing") return;
  if (closingSummariesUnsubscriber && closingSummariesDateKey === key) return;
  if (closingSummariesPendingKey === key && closingSummariesDateKey === key) return;
  if (closingSummariesUnsubscriber) { try { closingSummariesUnsubscriber(); } catch (_) {} closingSummariesUnsubscriber = null; }
  closingSummariesDateKey = key;
  closingSummariesPendingKey = key;
  store.closingSummaries = [];
  const branchContext = String(effectiveBranchId() || "");
  try {
    // Rules for the nested collection validate access through its parent header.
    // Check the header first so a date that has never been closed creates no denied query.
    const closingHeader = await getDocFromServer(doc(db, "dailyClosings", key));
    if (closingSummariesPendingKey !== key || closingSummariesDateKey !== key
      || String(effectiveBranchId() || "") !== branchContext || activePage !== "closing") return;
    closingSummariesPendingKey = "";
    if (!closingHeader.exists()) {
      renderIfPage("closing");
      return;
    }
    const summariesRef = collection(db, "dailyClosings", key, "partnerSummaries");
    closingSummariesUnsubscriber = onSnapshot(summariesRef, snap => {
      store.closingSummaries = snap.docs.map(item => ({ id: item.id, ...item.data() }))
        .filter(item => item.status === "closed")
        .sort((a,b) => String(a.partnerName || "").localeCompare(String(b.partnerName || "")));
      renderIfPage("closing");
    }, error => {
      closingSummariesUnsubscriber = null;
      closingSummariesPendingKey = "";
      onDataError(error, "Ringkasan mitra di halaman Closing");
    });
  } catch (error) {
    if (closingSummariesPendingKey === key) closingSummariesPendingKey = "";
    onDataError(error, "Header closing sebelum membaca ringkasan mitra");
  }
}

function stopPageSubscriptions() {
  safeUnsubscribe(pageScopedUnsubscribers);
  if (stockRequestsPageUnsubscriber) {
    try { stockRequestsPageUnsubscriber(); } catch (_) {}
    stockRequestsPageUnsubscriber = null;
  }
  requestPageMenuDetailsLoadToken += 1;
  requestPageMenuDetailsCache = new Map();
  requestPageMenusPartial = false;
  requestMenuCatalogFullPromise = null;
  safeUnsubscribe(monthUnsubscribers);
  safeUnsubscribe(dashboardUnsubscribers);
  safeUnsubscribe(dashboardTodayUnsubscribers);
  safeUnsubscribe(transferUnsubscribers);
  safeUnsubscribe(financeUnsubscribers);
  safeUnsubscribe(manualCashBookUnsubscribers);
  manualCashBookEntries = [];
  financeManualRevenueLoading = false;
  store.financeManualRevenue = [];
  store.dashboardManualRevenue = [];
  store.dashboardTodayManualRevenue = [];
  store.dashboardTodayCashflows = [];
  manualCashBookLoading = false;
  manualCashBookError = "";
  manualCashBookEditingId = "";
  // These named bindings are module-local; explicitly clear them as well.
  if (stockDailyUnsubscriber) { try { stockDailyUnsubscriber(); } catch (_) {} stockDailyUnsubscriber = null; }
  if (partnerManagementTodayUnsubscriber) { try { partnerManagementTodayUnsubscriber(); } catch (_) {} partnerManagementTodayUnsubscriber = null; }
  partnerManagementTodayDateKey = "";
  if (closingSummariesUnsubscriber) { try { closingSummariesUnsubscriber(); } catch (_) {} closingSummariesUnsubscriber = null; }
  closingSummariesPendingKey = "";
  closingSummariesDateKey = "";
  if (dailyClosingHistoryUnsubscriber) { try { dailyClosingHistoryUnsubscriber(); } catch (_) {} dailyClosingHistoryUnsubscriber = null; }
  if (partnerClosingUnsubscriber) { try { partnerClosingUnsubscriber(); } catch (_) {} partnerClosingUnsubscriber = null; }
  if (todayClosingUnsubscriber) { try { todayClosingUnsubscriber(); } catch (_) {} todayClosingUnsubscriber = null; }
  menusLoaded = false;
  partnersLoaded = false;
  usersLoaded = false;
  menusDataFromDailyCache = false;
  partnersDataFromDailyCache = false;
  usersDataFromDailyCache = false;
  closingSummariesDateKey = "";
  store.dailyStockMovements = [];
  store.partnerManagementTodayMovements = [];
  store.closingSummaries = [];
  store.partnerDailySummary = null;
  store.todayClosing = null;
  pageSubscriptionKey = "";
}

function subscribeMenuCatalog() {
  if (profile?.role === "partner" && !profile.partnerId) return;
  const menuQuery = profile.role === "partner"
    ? branchQuery("menus", where("partnerId", "==", profile.partnerId), limit(1000))
    : branchQuery("menus", orderBy("name", "asc"), limit(3000));
  const applyMenuRows = (rows, cacheInfo = {}) => {
    store.menus = rows.slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base", numeric: true }));
    menusLoaded = true;
    menusDataFromDailyCache = cacheInfo.cached === true;
    if (cart.size) reconcileCart();
    if (profile?.role === "superadmin" && activePage === "stock" && cacheInfo.cached !== true && cacheInfo.fromCache !== true) {
      reconcileLegacyDeletedMenus(store.menus).catch(error => console.error("Rekonsiliasi menu lama gagal:", error));
    }
    if (["dashboard", "pos", "stock", "newMenu", "partnerMenu", "partnerHome", "partnerSales", "partnerSticker", "labels", "requests"].includes(activePage)) renderPage();
  };

  if (["partner", "cashier"].includes(profile.role)) {
    pageScopedUnsubscribers.push(onSnapshot(menuQuery, snapshot => {
      applyMenuRows(snapshot.docs.map(item => ({ id: item.id, ...item.data() })), { cached: false, fromCache: snapshot.metadata?.fromCache === true });
    }, onDataError));
    return;
  }

  startDailyCachedCollectionSubscription(
    pageScopedUnsubscribers,
    menuQuery,
    "menus",
    applyMenuRows,
    periodStart => [
      { query: branchQuery("menus", where("createdAt", ">=", periodStart), limit(3000)) },
      { query: branchQuery("menus", where("updatedAt", ">=", periodStart), limit(3000)) },
      {
        query: branchQuery("menuArchives", where("archivedAt", ">=", periodStart), limit(3000)),
        deletedIdsFromSnapshot: snapshot => snapshot.docs.map(item => item.data().originalMenuId || item.id)
      }
    ], onDataErrorFor("Katalog menu / menuArchives")
  );
}
function subscribePartnerDirectory() {
  if (!["superadmin", "spv"].includes(profile?.role)) return;
  const partnerQuery = branchQuery("partners", orderBy("name", "asc"), limit(2000));
  if (profile?.role === "spv") {
    pageScopedUnsubscribers.push(onSnapshot(partnerQuery, snapshot => {
      store.partners = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      partnersLoaded = true;
      partnersDataFromDailyCache = false;
      renderIfPage("partners", "accounts", "stock", "newMenu", "labels", "requests", "partnerTransfers");
    }, onDataErrorFor("Direktori Mitra SPV")));
    return;
  }
  startDailyCachedCollectionSubscription(
    pageScopedUnsubscribers,
    partnerQuery,
    "partners",
    (rows, cacheInfo = {}) => {
      store.partners = rows.slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base" }));
      partnersLoaded = true;
      partnersDataFromDailyCache = cacheInfo.cached === true;
      if (profile?.role === "superadmin" && activePage === "partners" && cacheInfo.cached !== true && cacheInfo.fromCache !== true) {
        reconcileLegacyDeletedPartners(store.partners).catch(error => console.error("Rekonsiliasi mitra lama gagal:", error));
      }
      renderIfPage("partners", "accounts", "stock", "newMenu", "labels", "requests", "partnerTransfers");
    },
    periodStart => [
      { query: branchQuery("partners", where("createdAt", ">=", periodStart), limit(2000)) },
      { query: branchQuery("partners", where("updatedAt", ">=", periodStart), limit(2000)) }
    ]
  );
}
function subscribeStockRequestsForPage(dateKey = stockDailyDateKey) {
  if (stockRequestsPageUnsubscriber) {
    try { stockRequestsPageUnsubscriber(); } catch (_) {}
    stockRequestsPageUnsubscriber = null;
  }
  if (["superadmin", "spv"].includes(profile?.role)) {
    const subscribedDateKey = String(dateKey || stockDailyDateKey || jakartaDateKey(new Date()));
    const start = dateFromKey(subscribedDateKey);
    const end = new Date(start.getTime() + 86400000);
    // Query pertama membaca dokumen baru melalui tanggal operasional. Query kedua
    // menangkap data lama yang belum memiliki businessDate, tetap pada tanggal dibuat.
    const requestQueries = [
      branchQuery("stockRequests", where("businessDate", "==", subscribedDateKey), limit(1000)),
      branchQuery("stockRequests",
        where("createdAt", ">=", Timestamp.fromDate(start)),
        where("createdAt", "<", Timestamp.fromDate(end)),
        orderBy("createdAt", "desc"), limit(1000))
    ];
    requestPageMenuDetailsLoadToken += 1;
    stockRequestsPageUnsubscriber = subscribeMergedDocumentQueries(requestQueries, rows => {
      if (subscribedDateKey !== stockDailyDateKey || activePage !== "requests") return;
      const menuLoadToken = ++requestPageMenuDetailsLoadToken;
      store.stockRequests = sortNewest(rows);
      updateRequestNavBadge();
      renderIfPage("requests");
      void loadRequestPageMenuDetails(rows, subscribedDateKey, menuLoadToken);
    }, false, null, (error, queryIndex) => onDataError(error,
      queryIndex === 0 ? "Pengajuan berdasarkan tanggal operasional" : "Pengajuan lama berdasarkan tanggal dibuat"));
  } else if (profile?.role === "partner" && profile.partnerId) {
    stockRequestsPageUnsubscriber = onSnapshot(branchQuery("stockRequests", where("partnerId", "==", profile.partnerId), limit(1000)), snap => {
      store.stockRequests = sortNewest(snap.docs.map(item => ({ id: item.id, ...item.data() })));
      renderIfPage("requests", "partnerHome", "partnerSales");
    }, onDataError);
  }
}

async function loadRequestPageMenuDetails(requestRows, dateKey, loadToken) {
  if (!requestPageMenusPartial || !Array.isArray(requestRows)) return;
  const menuIds = [...new Set(requestRows.map(row => String(row.menuId || "").trim()).filter(Boolean))];
  if (!menuIds.length) {
    if (loadToken === requestPageMenuDetailsLoadToken && dateKey === stockDailyDateKey && activePage === "requests") {
      store.menus = [];
      renderIfPage("requests");
    }
    return;
  }
  const missingIds = menuIds.filter(id => !requestPageMenuDetailsCache.has(id));
  // Limit concurrent document reads so a busy date cannot overwhelm the browser.
  for (let offset = 0; offset < missingIds.length; offset += 25) {
    const chunk = missingIds.slice(offset, offset + 25);
    const results = await Promise.all(chunk.map(async menuId => {
      try {
        const menuSnap = await getDoc(firestoreDoc(db, "menus", menuId));
        return [menuId, menuSnap.exists() ? { id: menuSnap.id, ...menuSnap.data() } : null];
      } catch (error) {
        console.warn(`Detail menu ${menuId} pada halaman pengajuan tidak dapat dibaca:`, error);
        return [menuId, null];
      }
    }));
    results.forEach(([id, menu]) => requestPageMenuDetailsCache.set(id, menu));
    if (loadToken !== requestPageMenuDetailsLoadToken || dateKey !== stockDailyDateKey || activePage !== "requests") return;
  }
  if (!requestPageMenusPartial) return;
  store.menus = menuIds.map(id => requestPageMenuDetailsCache.get(id)).filter(Boolean)
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base", numeric: true }));
  renderIfPage("requests");
}

async function ensureFullRequestMenuCatalog() {
  if (menusLoaded && !requestPageMenusPartial) return true;
  if (requestMenuCatalogFullPromise) return requestMenuCatalogFullPromise;
  requestMenuCatalogFullPromise = new Promise((resolve, reject) => {
    let initialResolved = false;
    const menuQuery = branchQuery("menus", orderBy("name", "asc"), limit(3000));
    const unsubscribe = onSnapshot(menuQuery, { includeMetadataChanges: true }, snapshot => {
      store.menus = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
        .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base", numeric: true }));
      menusLoaded = true;
      menusDataFromDailyCache = snapshot.metadata?.fromCache === true;
      requestPageMenusPartial = false;
      if (!initialResolved) { initialResolved = true; resolve(true); }
      renderIfPage("requests");
    }, error => {
      if (!initialResolved) { initialResolved = true; reject(error); }
      else onDataError(error, "Katalog menu untuk input stok manual");
    });
    pageScopedUnsubscribers.push(unsubscribe);
  }).finally(() => { requestMenuCatalogFullPromise = null; });
  return requestMenuCatalogFullPromise;
}

function subscribeLabelRequestsForPage() {
  if (profile?.role === "superadmin") {
    pageScopedUnsubscribers.push(onSnapshot(branchQuery("labelPrintRequests", orderBy("createdAt", "desc"), limit(1000)), snap => {
      store.labelPrintRequests = snap.docs.map(item => ({ id: item.id, ...item.data() }));
      store.pendingLabelPrintRequests = store.labelPrintRequests.filter(row => row.status === "pending");
      pendingLabelPrintRequestsLoaded = true;
      updateLabelPrintNavBadge();
      renderIfPage("labels");
    }, onDataError));
  } else if (profile?.role === "partner" && profile.partnerId) {
    pageScopedUnsubscribers.push(onSnapshot(branchQuery("labelPrintRequests", where("partnerId", "==", profile.partnerId), limit(1000)), snap => {
      store.labelPrintRequests = sortNewest(snap.docs.map(item => ({ id: item.id, ...item.data() })));
      renderIfPage("partnerSticker");
    }, onDataError));
  }
}

function subscribeUsersForPage() {
  if (profile?.role !== "superadmin") return;
  const usersQuery = branchQuery("users", orderBy("createdAt", "desc"), limit(2000));
  let orphanReconciliationStarted = false;
  startDailyCachedCollectionSubscription(
    pageScopedUnsubscribers,
    usersQuery,
    "users",
    (rows, cacheInfo = {}) => {
      store.users = rows.slice().sort((a, b) => (asDate(b.createdAt)?.getTime() || 0) - (asDate(a.createdAt)?.getTime() || 0));
      usersLoaded = true;
      usersDataFromDailyCache = cacheInfo.cached === true;
      if (!orphanReconciliationStarted && cacheInfo.cached !== true && cacheInfo.fromCache !== true) {
        orphanReconciliationStarted = true;
        reconcileOrphanPartnerUsers(store.users).catch(error => console.error("Rekonsiliasi profil Mitra yatim gagal:", error));
      }
      renderIfPage("accounts");
    },
    periodStart => [
      { query: branchQuery("users", where("createdAt", ">=", periodStart), limit(2000)) },
      { query: branchQuery("users", where("updatedAt", ">=", periodStart), limit(2000)) }
    ]
  );
}
function subscribeDailyClosingHistory() {
  if (!["superadmin", "spv"].includes(profile?.role)) return;
  if (dailyClosingHistoryUnsubscriber) {
    try { dailyClosingHistoryUnsubscriber(); } catch (_) {}
    dailyClosingHistoryUnsubscriber = null;
  }
  const isCentralSuperadmin = profile?.role === "superadmin" && !selectedBranchId;
  // Dashboard pusat hanya perlu status pada tanggal terpilih untuk semua cabang.
  // Ini lebih ringan daripada membaca 120 header historis dari seluruh cabang.
  const closingQuery = isCentralSuperadmin
    ? firestoreQuery(collection(db, "dailyClosings"), where("dateKey", "==", selectedClosingDateKey), limit(200))
    : branchQuery("dailyClosings", orderBy("closedAt", "desc"), limit(120));
  dailyClosingHistoryUnsubscriber = onSnapshot(closingQuery, snap => {
    store.dailyClosings = snap.docs.map(item => ({ id: item.id, ...item.data() }));
    // Tanggal pilihan tetap mengikuti tanggal Jakarta hari ini saat halaman dibuka.
    // Jangan otomatis menggantinya dengan closing terakhir dari hari sebelumnya.
    if (!isCentralSuperadmin && activePage === "closing" && !closingSummariesUnsubscriber
      && closingSummariesPendingKey !== String(selectedClosingDateKey)) {
      void subscribeClosingSummaries(selectedClosingDateKey);
    }
    renderIfPage("closing", "dashboard");
  }, onDataErrorFor("Riwayat header closing SPV"));
}

function startPageSubscriptions(page) {
  if (!profile || pageSubscriptionKey === page) return;
  pageSubscriptionKey = page;
  const role = profile.role;
  const staff = ["superadmin", "spv"].includes(role);
  const needsMenus = ["pos", "stock", "newMenu", "partners", "labels", "partnerHome", "partnerMenu", "partnerSales", "partnerSticker"].includes(page)
    || (page === "requests" && role === "partner");
  const needsPartners = ["stock", "newMenu", "partners", "labels", "partnerTransfers"].includes(page);
  if (page === "requests" && staff) {
    store.menus = [];
    menusLoaded = false;
    requestPageMenusPartial = true;
    requestPageMenuDetailsCache = new Map();
  }
  if (needsMenus) subscribeMenuCatalog();
  if (needsPartners) subscribePartnerDirectory();

  switch (page) {
    case "dashboard":
      if (staff) subscribeDashboardRange(dashboardFrom, dashboardTo);
      break;
    case "pos":
      subscribeTodayClosing(jakartaDateKey(new Date()));
      // POS juga menampilkan lima transaksi terbaru dan pencarian riwayat.
      subscribeMonthData(monthKey);
      break;
    case "transactions":
      subscribeMonthData(monthKey);
      break;
    case "stock":
      if (staff) {
        subscribeTodayClosing(jakartaDateKey(new Date()));
        subscribeStockDailyDate(stockDailyDateKey);
      }
      break;
    case "newMenu":
      break;
    case "closing":
      if (staff) subscribeDailyClosingHistory();
      break;
    case "partners":
      if (role === "superadmin") subscribePartnerManagementTodayMovements(jakartaDateKey(new Date()));
      break;
    case "accounts":
      subscribeUsersForPage();
      break;
    case "finance":
      if (role === "superadmin") {
        subscribeFinanceRange(financeFromDate, financeToDate);
        subscribeManualCashBook(financeBookMonth || jakartaMonthKey(new Date()));
      }
      break;
    case "requests":
      subscribeStockRequestsForPage();
      if (staff) {
        subscribeTodayClosing(jakartaDateKey(new Date()));
        subscribeStockDailyDate(stockDailyDateKey);
        if (pendingStockRequestsLoaded) {
          expireStaleStockRequestsForDate(jakartaDateKey(new Date()), store.pendingStockRequests)
            .catch(error => console.warn("Pembaruan pengajuan kedaluwarsa gagal:", error));
        }
      } else if (role === "partner") subscribeStockDailyDate(stockDailyDateKey);
      break;
    case "labels":
    case "partnerSticker":
      subscribeLabelRequestsForPage();
      break;
    case "partnerTransfers":
      if (role === "superadmin") subscribePartnerTransferDate(partnerTransferDate);
      break;
    case "partnerHome":
      if (role === "partner") {
        subscribeMonthData(monthKey);
        subscribePartnerDailySummary(jakartaDateKey(new Date()));
      }
      break;
    case "partnerSales":
      if (role === "partner") {
        subscribeMonthData(monthKey);
        subscribeStockDailyDate(stockDailyDateKey);
        subscribeStockRequestsForPage();
      }
      break;
    case "partnerMenu":
      break;
  }
}

function startSubscriptions() {
  stopPageSubscriptions();
  safeUnsubscribe(unsubscribers);
  store.pendingStockRequests = [];
  store.pendingLabelPrintRequests = [];
  pendingStockRequestsLoaded = false;
  pendingLabelPrintRequestsLoaded = false;
  const role = profile.role;
  if (["superadmin", "partner"].includes(role)) subscribeBranches();
  if (role === "partner" && !profile.partnerId) {
    store.menus = []; store.stockRequests = []; store.partnerSales = [];
    toast("Akun Mitra belum terhubung dengan data mitra. Minta Admin memeriksa akun ini.", "error");
    return;
  }

  const ownProfileRef = doc(db, "users", profile.uid);
  unsubscribers.push(onSnapshot(ownProfileRef, snap => {
    if (!snap.exists() || snap.data().active !== true) { signOut(auth); return; }
    const fresh = { uid: profile.uid, ...snap.data() };
    if (snap.metadata?.fromCache !== true && fresh.active === true) {
      liveStaffProfileVerificationCache.set(profile.uid, { profile: fresh, checkedAt: Date.now() });
    }
    const nameChanged = fresh.displayName !== profile.displayName;
    profile = fresh;
    if (nameChanged) showShell();
    if (activePage === "profile") renderPage();
  }, onDataErrorFor("Profil akun aktif")));

  // Keep only compact navigation queues globally. Heavy data listeners are
  // started on demand by startPageSubscriptions() for the page being viewed.
  if (["superadmin", "spv"].includes(role)) {
    unsubscribers.push(onSnapshot(branchQuery("stockRequests", where("status", "in", ["pending", "revised"]), limit(2000)), snap => {
      store.pendingStockRequests = snap.docs.map(item => ({ id: item.id, ...item.data() }));
      pendingStockRequestsLoaded = true;
      updateRequestNavBadge();
      if (activePage === "requests" || (role === "spv" && activePage === "dashboard")) renderPage();
      if (activePage === "requests") {
        expireStaleStockRequestsForDate(jakartaDateKey(new Date()), store.pendingStockRequests)
          .catch(error => console.warn("Pembaruan pengajuan kedaluwarsa gagal:", error));
      }
    }, onDataErrorFor("Badge pengajuan stok")));
  }
  if (role === "superadmin") {
    unsubscribers.push(onSnapshot(branchQuery("labelPrintRequests", where("status", "==", "pending"), limit(1000)), snap => {
      store.pendingLabelPrintRequests = snap.docs.map(item => ({ id: item.id, ...item.data() }));
      pendingLabelPrintRequestsLoaded = true;
      updateLabelPrintNavBadge();
    }, onDataError));
  }
  // Start only the active page. Dashboard users no longer preload menus,
  // partners, accounts, finance, closing history, labels, and other pages.
  startPageSubscriptions(activePage);
}

function subscribeMergedDocumentQueries(queries, onRows, waitForInitialSnapshots = false, onInitialSnapshotsReady = null, onQueryError = onDataError) {
  const rowsByQuery = queries.map(() => waitForInitialSnapshots ? null : []);
  const firstSnapshotSeen = queries.map(() => false);
  const serverSnapshotSeen = queries.map(() => false);
  let initialPhase = "waiting";
  let initialReadyNotified = false;
  const notifyInitialReady = () => {
    if (!initialReadyNotified && serverSnapshotSeen.every(Boolean)) {
      initialReadyNotified = true;
      if (typeof onInitialSnapshotsReady === "function") onInitialSnapshotsReady();
    }
  };
  const emitMergedRows = () => {
    const merged = new Map();
    rowsByQuery.forEach(rows => (rows || []).forEach(row => merged.set(row.id, row)));
    onRows([...merged.values()]);
  };
  const unsubscribers = queries.map((source, index) => onSnapshot(source, snap => {
    rowsByQuery[index] = snap.docs.map(item => ({ id: item.id, ...item.data() }));
    firstSnapshotSeen[index] = true;
    if (snap.metadata?.fromCache !== true) serverSnapshotSeen[index] = true;
    if (!waitForInitialSnapshots) {
      emitMergedRows();
      notifyInitialReady();
      return;
    }
    notifyInitialReady();
    const allFirstSnapshotsSeen = firstSnapshotSeen.every(Boolean);
    const allServerSnapshotsSeen = serverSnapshotSeen.every(Boolean);
    // Tampilkan cache gabungan sekali, lalu sinkronisasi server sekali setelah
    // semua query awal valid. Snapshot realtime selanjutnya tetap diproses.
    if (initialPhase === "waiting" && allFirstSnapshotsSeen) {
      emitMergedRows();
      initialPhase = allServerSnapshotsSeen ? "server" : "cache";
    } else if (initialPhase === "cache" && allServerSnapshotsSeen) {
      emitMergedRows();
      initialPhase = "server";
    } else if (initialPhase === "server") {
      emitMergedRows();
    }
  }, error => onQueryError(error, index)));
  return () => unsubscribers.forEach(unsubscribe => { try { unsubscribe(); } catch (_) {} });
}

function subscribeStockDailyDate(dateKey = stockDailyDateKey) {
  stockDailyDateKey = String(dateKey || jakartaDateKey(new Date()));
  const subscribedDateKey = stockDailyDateKey;
  if (stockDailyUnsubscriber) { try { stockDailyUnsubscriber(); } catch (_) {} stockDailyUnsubscriber = null; }
  store.dailyStockMovements = [];
  renderIfPage("requests");
  if (!profile || !["superadmin", "spv", "partner"].includes(profile.role)) return;
  // Superadmin berbagi listener pergerakan hari ini dengan halaman Manajemen Mitra.
  // Jika halaman Pengajuan Stok berpindah tanggal, listener hari ini dipisahkan lagi.
  if (profile.role === "superadmin" && partnerManagementTodayDateKey === jakartaDateKey(new Date())
    && (subscribedDateKey === partnerManagementTodayDateKey || !partnerManagementTodayUnsubscriber)) {
    subscribePartnerManagementTodayMovements(partnerManagementTodayDateKey);
  }

  let movementQuery;
  if (profile.role === "partner") {
    // Mitra hanya membaca movement miliknya; tanggal disaring lokal agar tidak memerlukan composite index.
    movementQuery = branchQuery("stockMovements", where("partnerId", "==", profile.partnerId), limit(5000));
  } else {
    const start = dateFromKey(stockDailyDateKey);
    const end = new Date(start.getTime() + 86400000);
    const byCreatedAt = branchQuery("stockMovements",
      where("createdAt", ">=", Timestamp.fromDate(start)),
      where("createdAt", "<", Timestamp.fromDate(end)),
      orderBy("createdAt", "desc"), limit(3000));
    const byBusinessDate = branchQuery("stockMovements",
      where("businessDate", "==", stockDailyDateKey), limit(3000));
    stockDailyUnsubscriber = subscribeMergedDocumentQueries([byCreatedAt, byBusinessDate], rows => {
      store.dailyStockMovements = sortNewest(rows);
      if (profile?.role === "superadmin" && partnerManagementTodayDateKey === subscribedDateKey
        && !partnerManagementTodayUnsubscriber) {
        store.partnerManagementTodayMovements = store.dailyStockMovements.slice();
        renderIfPage("partners");
      }
      renderIfPage("requests");
    }, false, null, error => {
      onDataError(error, "Pergerakan stok harian SPV");
    });
    return;
  }
  stockDailyUnsubscriber = onSnapshot(movementQuery, snap => {
    store.dailyStockMovements = sortNewest(snap.docs.map(item => ({ id: item.id, ...item.data() })));
    renderIfPage("requests", "partnerSales");
  }, onDataError);
}

function subscribePartnerManagementTodayMovements(dateKey = jakartaDateKey(new Date())) {
  if (partnerManagementTodayUnsubscriber) {
    try { partnerManagementTodayUnsubscriber(); } catch (_) {}
    partnerManagementTodayUnsubscriber = null;
  }
  const targetDateKey = String(dateKey || jakartaDateKey(new Date()));
  partnerManagementTodayDateKey = targetDateKey;
  store.partnerManagementTodayMovements = [];
  renderIfPage("partners");
  if (profile?.role !== "superadmin") return;
  if (stockDailyDateKey === targetDateKey && stockDailyUnsubscriber) {
    store.partnerManagementTodayMovements = store.dailyStockMovements.slice();
    renderIfPage("partners");
    return;
  }
  const start = dateFromKey(targetDateKey);
  const end = new Date(start.getTime() + 86400000);
  const movementsByCreatedAt = branchQuery("stockMovements",
    where("createdAt", ">=", Timestamp.fromDate(start)),
    where("createdAt", "<", Timestamp.fromDate(end)),
    orderBy("createdAt", "asc"), limit(3000));
  const movementsByBusinessDate = branchQuery("stockMovements",
    where("businessDate", "==", targetDateKey), limit(3000));
  partnerManagementTodayUnsubscriber = subscribeMergedDocumentQueries(
    [movementsByCreatedAt, movementsByBusinessDate], rows => {
      store.partnerManagementTodayMovements = rows;
      renderIfPage("partners");
    }, false, null, error => {
      onDataError(error, "Pergerakan stok manajemen mitra");
    }
  );
}

function subscribeMonthData(key) {
  safeUnsubscribe(monthUnsubscribers);
  monthKey = key;
  const { start, end } = monthRange(key);
  const startTs = Timestamp.fromDate(start);
  const endTs = Timestamp.fromDate(end);

  if (profile.role === "partner") {
    // Query Mitra cukup dengan partnerId. Bulan dipilah di browser agar tidak perlu composite index.
    const q = branchQuery("partnerSales", where("partnerId", "==", profile.partnerId), limit(5000));
    monthUnsubscribers.push(onSnapshot(q, snap => {
      store.partnerSales = sortNewest(snap.docs.map(item => ({ id: item.id, ...item.data() })));
      renderPage();
    }, onDataError));
    return;
  }

  let transactionQuery;
  if (profile.role === "cashier") {
    // Kasir menggunakan satu-field equality; tanggal disaring lokal.
    transactionQuery = branchQuery("transactions", where("cashierUid", "==", profile.uid), limit(5000));
  } else {
    transactionQuery = branchQuery("transactions", where("createdAt", ">=", startTs), where("createdAt", "<", endTs), orderBy("createdAt", "desc"), limit(2500));
  }
  monthUnsubscribers.push(onSnapshot(transactionQuery, snap => {
    store.transactions = sortNewest(snap.docs.map(item => ({ id: item.id, ...item.data() })));
    renderPage();
  }, profile.role === "spv" ? onDataErrorFor("Riwayat transaksi bulanan SPV") : onDataError));

}

function normalizeDateRange(fromKey, toKey) {
  let from = String(fromKey || jakartaDateKey(new Date()));
  let to = String(toKey || from);
  if (from > to) [from, to] = [to, from];
  const days = Math.floor((dateFromKey(to) - dateFromKey(from)) / 86400000) + 1;
  if (days > 366) throw new Error("Rentang dashboard maksimal 366 hari agar pemuatan tetap ringan.");
  return { from, to, start: dateFromKey(from), end: new Date(dateFromKey(to).getTime() + 86400000) };
}
function scheduleDashboardRender() {
  if (dashboardRenderFrameQueued) return;
  dashboardRenderFrameQueued = true;
  requestAnimationFrame(() => {
    dashboardRenderFrameQueued = false;
    renderIfPage("dashboard");
  });
}

function subscribeDashboardRange(fromKey = dashboardFrom, toKey = dashboardTo) {
  safeUnsubscribe(dashboardUnsubscribers);
  let range;
  try { range = normalizeDateRange(fromKey, toKey); }
  catch (error) { toast(error.message, "error"); return; }
  dashboardFrom = range.from; dashboardTo = range.to;
  if (!financeChartRangeCustomized) {
    financeChartFromDate = dashboardFrom;
    financeChartToDate = dashboardTo;
  }
  const needsDashboardCashflows = profile?.role === "spv";
  const initialSources = new Set(["transactions", "movements", ...(needsDashboardCashflows ? ["cashflows"] : [])]);
  let initialDashboardReady = false;
  const notifyDashboardDataChanged = source => {
    if (!initialDashboardReady) {
      initialSources.delete(source);
      if (initialSources.size) return;
      initialDashboardReady = true;
    }
    scheduleDashboardRender();
  };
  const startTs = Timestamp.fromDate(range.start);
  const endTs = Timestamp.fromDate(range.end);
  const build = name => branchQuery(name, where("createdAt", ">=", startTs), where("createdAt", "<", endTs), orderBy("createdAt", "asc"), limit(10000));
  dashboardUnsubscribers.push(onSnapshot(build("transactions"), snap => {
    store.dashboardTransactions = snap.docs.map(item => ({ id: item.id, ...item.data() }));
    if (dashboardDateKey >= dashboardFrom && dashboardDateKey <= dashboardTo) {
      store.dashboardTodayTransactions = store.dashboardTransactions.filter(row => transactionBusinessDate(row) === dashboardDateKey);
    }
    notifyDashboardDataChanged("transactions");
  }, onDataErrorFor("Dashboard SPV / transaksi")));
  store.dashboardManualRevenue = [];
  store.dashboardTodayManualRevenue = [];
  if (profile?.role === "superadmin") {
    const manualRevenueQuery = branchQuery("manualRevenueEntries",
      where("dateKey", ">=", range.from), where("dateKey", "<=", range.to), limit(5000));
    dashboardUnsubscribers.push(onSnapshot(manualRevenueQuery, snap => {
      store.dashboardManualRevenue = snap.docs.map(item => ({ id: item.id, ...item.data() }));
      if (dashboardDateKey >= dashboardFrom && dashboardDateKey <= dashboardTo) {
        store.dashboardTodayManualRevenue = store.dashboardManualRevenue.filter(row => String(row.dateKey || "") === dashboardDateKey);
      }
      scheduleDashboardRender();
    }, onDataError));
  }
  const movementByBusinessDate = branchQuery("stockMovements",
    where("businessDate", ">=", range.from),
    where("businessDate", "<", jakartaDateKey(range.end)), limit(10000));
  dashboardUnsubscribers.push(subscribeMergedDocumentQueries(
    [build("stockMovements"), movementByBusinessDate], rows => {
      store.dashboardMovements = rows;
      if (dashboardDateKey >= dashboardFrom && dashboardDateKey <= dashboardTo) {
        store.dashboardTodayMovements = rows.filter(row => movementBusinessDate(row) === dashboardDateKey);
      }
      notifyDashboardDataChanged("movements");
    }, true, null, onDataErrorFor("Dashboard SPV / pergerakan stok"))
  );
  if (needsDashboardCashflows) {
    dashboardUnsubscribers.push(onSnapshot(build("cashflows"), snap => {
      store.dashboardCashflows = snap.docs.map(item => ({ id: item.id, ...item.data() }));
      if (dashboardDateKey >= dashboardFrom && dashboardDateKey <= dashboardTo) {
        store.dashboardTodayCashflows = store.dashboardCashflows.filter(row => dayKeyFromTimestamp(row.createdAt) === dashboardDateKey);
      }
      notifyDashboardDataChanged("cashflows");
    }, onDataErrorFor("Dashboard SPV / pengeluaran")));
  } else {
    store.dashboardCashflows = [];
    store.dashboardTodayCashflows = [];
  }
  if (["superadmin", "spv"].includes(profile?.role)) {
    if (dashboardDateKey >= dashboardFrom && dashboardDateKey <= dashboardTo) {
      safeUnsubscribe(dashboardTodayUnsubscribers);
      store.dashboardTodayTransactions = store.dashboardTransactions.filter(row => transactionBusinessDate(row) === dashboardDateKey);
      store.dashboardTodayMovements = store.dashboardMovements.filter(row => movementBusinessDate(row) === dashboardDateKey);
      store.dashboardTodayCashflows = profile?.role === "spv"
        ? store.dashboardCashflows.filter(row => dayKeyFromTimestamp(row.createdAt) === dashboardDateKey)
        : [];
      if (profile?.role === "superadmin") {
        store.dashboardTodayManualRevenue = store.dashboardManualRevenue.filter(row => String(row.dateKey || "") === dashboardDateKey);
      }
    } else {
      subscribeDashboardToday(dashboardDateKey);
    }
  }
}
function subscribeDashboardToday(dateKey = jakartaDateKey(new Date())) {
  dashboardDateKey = String(dateKey || jakartaDateKey(new Date()));
  if (!["superadmin", "spv"].includes(profile?.role)) return;
  if (dashboardDateKey >= dashboardFrom && dashboardDateKey <= dashboardTo) {
    safeUnsubscribe(dashboardTodayUnsubscribers);
    store.dashboardTodayTransactions = store.dashboardTransactions.filter(row => transactionBusinessDate(row) === dashboardDateKey);
    store.dashboardTodayMovements = store.dashboardMovements.filter(row => movementBusinessDate(row) === dashboardDateKey);
    store.dashboardTodayCashflows = profile?.role === "spv"
      ? store.dashboardCashflows.filter(row => dayKeyFromTimestamp(row.createdAt) === dashboardDateKey)
      : [];
    if (profile?.role === "superadmin") {
      store.dashboardTodayManualRevenue = store.dashboardManualRevenue.filter(row => String(row.dateKey || "") === dashboardDateKey);
    }
    scheduleDashboardRender();
    return;
  }
  safeUnsubscribe(dashboardTodayUnsubscribers);
  store.dashboardTodayTransactions = [];
  store.dashboardTodayMovements = [];
  store.dashboardTodayCashflows = [];
  if (profile?.role === "superadmin") store.dashboardTodayManualRevenue = [];
  const start = dateFromKey(dashboardDateKey);
  const end = new Date(start.getTime() + 86400000);
  const startTs = Timestamp.fromDate(start), endTs = Timestamp.fromDate(end);
  const build = name => branchQuery(name,
    where("createdAt", ">=", startTs), where("createdAt", "<", endTs),
    orderBy("createdAt", "asc"), limit(10000));
  const initialSources = new Set(["transactions", "movements", ...(profile?.role === "spv" ? ["cashflows"] : [])]);
  const notifyTodayChanged = source => {
    initialSources.delete(source);
    if (initialSources.size === 0) scheduleDashboardRender();
  };
  dashboardTodayUnsubscribers.push(onSnapshot(build("transactions"), snap => {
    store.dashboardTodayTransactions = snap.docs.map(item => ({ id: item.id, ...item.data() }));
    notifyTodayChanged("transactions");
  }, onDataErrorFor("Dashboard SPV / transaksi tanggal pilihan")));
  if (profile?.role === "superadmin") {
    dashboardTodayUnsubscribers.push(onSnapshot(branchQuery("manualRevenueEntries",
      where("dateKey", "==", dashboardDateKey), limit(5000)), snap => {
        store.dashboardTodayManualRevenue = snap.docs.map(item => ({ id: item.id, ...item.data() }));
        scheduleDashboardRender();
      }, onDataError));
  } else {
    dashboardTodayUnsubscribers.push(onSnapshot(build("cashflows"), snap => {
      store.dashboardTodayCashflows = snap.docs.map(item => ({ id: item.id, ...item.data() }));
      notifyTodayChanged("cashflows");
    }, onDataErrorFor("Dashboard SPV / pengeluaran tanggal pilihan")));
  }
  const movementsByBusinessDate = branchQuery("stockMovements",
    where("businessDate", "==", dashboardDateKey), limit(10000));
  dashboardTodayUnsubscribers.push(subscribeMergedDocumentQueries(
    [build("stockMovements"), movementsByBusinessDate], rows => {
      store.dashboardTodayMovements = rows;
      notifyTodayChanged("movements");
    }, true, null, onDataErrorFor("Dashboard SPV / pergerakan stok tanggal pilihan")
  ));
}

function subscribeFinanceRange(
  fromKey = financeFromDate,
  toKey = financeToDate,
  chartFromKey = financeChartFromDate,
  chartToKey = financeChartToDate
) {
  safeUnsubscribe(financeUnsubscribers);
  let summaryRange, chartRange;
  try {
    summaryRange = normalizeDateRange(fromKey, toKey);
    chartRange = normalizeDateRange(chartFromKey, chartToKey);
  } catch (error) { toast(error.message, "error"); return; }

  financeFromDate = summaryRange.from;
  financeToDate = summaryRange.to;
  financeChartFromDate = chartRange.from;
  financeChartToDate = chartRange.to;
  const requestedRanges = [summaryRange, chartRange].sort((a, b) => a.from.localeCompare(b.from));
  const mergedRanges = [];
  for (const requested of requestedRanges) {
    const last = mergedRanges[mergedRanges.length - 1];
    const dayAfterLast = last
      ? jakartaDateKey(new Date(dateFromKey(last.to).getTime() + 86400000))
      : "";
    if (last && requested.from <= dayAfterLast) {
      if (requested.to > last.to) last.to = requested.to;
    } else {
      mergedRanges.push({ from: requested.from, to: requested.to });
    }
  }
  // Rentang saling tumpang tindih digabung agar dokumen tidak dibaca dua kali.
  // Interval gabungan yang lebih dari 366 hari dipecah menjadi potongan tanpa overlap.
  const ranges = [];
  for (const merged of mergedRanges) {
    let cursor = dateFromKey(merged.from);
    const finalDay = dateFromKey(merged.to);
    while (cursor <= finalDay) {
      const chunkEndCandidate = new Date(cursor.getTime() + 365 * 86400000);
      const chunkEnd = chunkEndCandidate < finalDay ? chunkEndCandidate : finalDay;
      ranges.push({ from: jakartaDateKey(cursor), to: jakartaDateKey(chunkEnd) });
      cursor = new Date(chunkEnd.getTime() + 86400000);
    }
  }

  store.financeTransactions = [];
  store.financeManualRevenue = [];
  store.financePartnerSales = [];
  financeManualRevenueLoading = true;
  const transactionBuckets = new Map();
  const manualRevenueBuckets = new Map();
  const partnerSalesBuckets = new Map();
  const publishTransactions = () => {
    const unique = new Map();
    transactionBuckets.forEach(rows => rows.forEach(row => unique.set(row.id, row)));
    store.financeTransactions = sortNewest([...unique.values()]);
    renderIfPage("finance");
  };
  const publishManualRevenue = () => {
    const unique = new Map();
    manualRevenueBuckets.forEach(rows => rows.forEach(row => unique.set(row.id, row)));
    store.financeManualRevenue = [...unique.values()].sort((a, b) =>
      String(b.dateKey || "").localeCompare(String(a.dateKey || ""))
      || (asDate(b.createdAt)?.getTime() || 0) - (asDate(a.createdAt)?.getTime() || 0));
    if (manualRevenueBuckets.size === ranges.length) financeManualRevenueLoading = false;
    renderIfPage("finance");
  };
  const publishPartnerSales = () => {
    const unique = new Map();
    partnerSalesBuckets.forEach(rows => rows.forEach(row => unique.set(row.id, row)));
    store.financePartnerSales = [...unique.values()].sort((a, b) =>
      (asDate(b.createdAt)?.getTime() || 0) - (asDate(a.createdAt)?.getTime() || 0));
    renderIfPage("finance");
  };

  ranges.forEach((range, index) => {
    const startTs = Timestamp.fromDate(dateFromKey(range.from));
    const endTs = Timestamp.fromDate(new Date(dateFromKey(range.to).getTime() + 86400000));
    const txQuery = branchQuery("transactions",
      where("createdAt", ">=", startTs), where("createdAt", "<", endTs),
      orderBy("createdAt", "asc"), limit(10000));
    financeUnsubscribers.push(onSnapshot(txQuery, snap => {
      transactionBuckets.set(index, snap.docs.map(item => ({ id: item.id, ...item.data() })));
      publishTransactions();
    }, onDataError));

    const manualRevenueQuery = branchQuery("manualRevenueEntries",
      where("dateKey", ">=", range.from), where("dateKey", "<=", range.to), limit(5000));
    financeUnsubscribers.push(onSnapshot(manualRevenueQuery, snap => {
      manualRevenueBuckets.set(index, snap.docs.map(item => ({ id: item.id, ...item.data() })));
      publishManualRevenue();
    }, error => {
      manualRevenueBuckets.set(index, []);
      if (manualRevenueBuckets.size === ranges.length) financeManualRevenueLoading = false;
      onDataError(error);
      renderIfPage("finance");
    }));

    const partnerSalesQuery = branchQuery("partnerSales",
      where("createdAt", ">=", startTs), where("createdAt", "<", endTs),
      orderBy("createdAt", "asc"), limit(10000));
    financeUnsubscribers.push(onSnapshot(partnerSalesQuery, snap => {
      partnerSalesBuckets.set(index, snap.docs.map(item => ({ id: item.id, ...item.data() })));
      publishPartnerSales();
    }, error => {
      partnerSalesBuckets.set(index, []);
      onDataError(error);
      publishPartnerSales();
    }));
  });
}

function subscribeManualCashBook(monthKey = financeBookMonth) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey || ""))) return;
  safeUnsubscribe(manualCashBookUnsubscribers);
  financeBookMonth = monthKey;
  manualCashBookEntries = [];
  manualCashBookLoading = true;
  manualCashBookError = "";
  const entriesQuery = branchQuery("manualCashBookEntries", where("monthKey", "==", monthKey), limit(1000));
  manualCashBookUnsubscribers.push(onSnapshot(entriesQuery, snap => {
    manualCashBookEntries = snap.docs.map(item => ({ id: item.id, ...item.data() }))
      .sort((a, b) => String(b.dateKey || "").localeCompare(String(a.dateKey || ""))
        || (asDate(b.createdAt)?.getTime() || 0) - (asDate(a.createdAt)?.getTime() || 0));
    manualCashBookLoading = false;
    manualCashBookError = snap.size >= 1000
      ? "Daftar mencapai 1.000 catatan. Hubungi Admin untuk pengarsipan sebelum menambah catatan baru."
      : "";
    renderIfPage("finance");
  }, error => {
    manualCashBookLoading = false;
    manualCashBookError = friendlyError(error);
    renderIfPage("finance");
    onDataError(error);
  }));
}

function manualCashBookTitle(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ""))) return "Pembukuan";
  const date = dateFromKey(dateKey);
  const dateLabel = new Intl.DateTimeFormat("id-ID", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta"
  }).format(date);
  return `Pembukuan tanggal ${dateLabel}`;
}

function updateManualCashBookDifferencePreview() {
  const form = $("#manual-cash-book-form");
  const preview = $("#manual-cash-book-difference-preview");
  if (!form || !preview) return;
  const sign = form.elements.namedItem("differenceSign")?.value || "";
  const amount = parseMoneyInput(form.elements.namedItem("differenceAmount")?.value || "");
  if (!["plus", "minus"].includes(sign)) {
    preview.className = "manual-cash-book-difference-preview";
    preview.textContent = "Pilih Plus/Minus dan masukkan nominal selisih.";
    return;
  }
  const signLabel = sign === "minus" ? "Minus (−)" : "Plus (+)";
  const signSymbol = sign === "minus" ? "−" : "+";
  preview.className = `manual-cash-book-difference-preview ${sign === "minus" ? "negative" : "positive"}`;
  preview.textContent = `Yang akan dicatat: ${signSymbol}${money(amount)} (${signLabel})`;
}

function printManualCashBookPdf() {
  if (profile?.role !== "superadmin") return toast("Hanya Superadmin yang dapat mencetak pembukuan.", "error");
  if (manualCashBookLoading) return toast("Pembukuan masih dimuat. Coba cetak setelah data selesai dimuat.", "error");
  const month = financeBookMonth || jakartaMonthKey(new Date());
  const monthLabel = new Intl.DateTimeFormat("id-ID", {
    month: "long", year: "numeric", timeZone: "Asia/Jakarta"
  }).format(dateFromKey(`${month}-01`));
  const rows = manualCashBookEntries.slice().sort((a, b) =>
    String(a.dateKey || "").localeCompare(String(b.dateKey || ""))
    || (asDate(a.createdAt)?.getTime() || 0) - (asDate(b.createdAt)?.getTime() || 0));
  const totalIncome = sumBy(rows, "income");
  const totalExpense = sumBy(rows, "expense");
  const totalPlus = rows.reduce((sum, row) => sum + (row.differenceSign === "minus" ? 0 : Number(row.differenceAmount || 0)), 0);
  const totalMinus = rows.reduce((sum, row) => sum + (row.differenceSign === "minus" ? Number(row.differenceAmount || 0) : 0), 0);
  const latestBalance = rows.length ? Number(rows[rows.length - 1].totalBalance || 0) : 0;
  const tableRows = rows.map(row => {
    const sign = row.differenceSign === "minus" ? "−" : "+";
    const signLabel = row.differenceSign === "minus" ? "Minus" : "Plus";
    return `<tr>
      <td>${escapeHtml(formatDate(dateFromKey(row.dateKey), { day: "numeric", month: "short", year: "numeric" }))}</td>
      <td>${escapeHtml(row.title || manualCashBookTitle(row.dateKey))}</td>
      <td>${escapeHtml(row.description || "—")}</td>
      <td class="number">${escapeHtml(money(row.income || 0))}</td>
      <td class="number">${escapeHtml(money(row.expense || 0))}</td>
      <td class="number">${escapeHtml(`${signLabel} (${sign}) ${money(row.differenceAmount || 0)}`)}</td>
      <td class="number">${escapeHtml(money(row.totalBalance || 0))}</td>
    </tr>`;
  }).join("");
  const printWindow = window.open("", "_blank");
  if (!printWindow) return toast("Jendela cetak diblokir browser. Izinkan pop-up untuk situs KALAP lalu coba lagi.", "error");
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Pembukuan KALAP ${escapeHtml(monthLabel)}</title>
    <style>
      *{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#222;margin:24px;font-size:11px}h1{font-size:20px;margin:0 0 5px}p{margin:0 0 18px;color:#666}.summary{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin:0 0 18px}.summary div{border:1px solid #ddd;padding:9px}.summary span{display:block;color:#666;font-size:9px;margin-bottom:5px}.summary strong{font-size:12px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:7px 6px;vertical-align:top}th{background:#f3f3f3;text-align:left;font-size:10px}.number{text-align:right;white-space:nowrap}.empty{text-align:center;padding:20px;color:#777}.footer{margin-top:14px;color:#777;font-size:9px}@page{size:A4 landscape;margin:12mm}@media print{body{margin:0}.summary{break-inside:avoid}thead{display:table-header-group}tr{break-inside:avoid}}
    </style></head><body>
      <h1>Pembukuan Manual KALAP</h1><p>Periode ${escapeHtml(monthLabel)} · Dicetak ${escapeHtml(formatDate(new Date(), { day: "numeric", month: "long", year: "numeric" }))}</p>
      <div class="summary"><div><span>Total pemasukan</span><strong>${escapeHtml(money(totalIncome))}</strong></div><div><span>Total pengeluaran</span><strong>${escapeHtml(money(totalExpense))}</strong></div><div><span>Selisih Plus (+)</span><strong>${escapeHtml(money(totalPlus))}</strong></div><div><span>Selisih Minus (−)</span><strong>${escapeHtml(money(totalMinus))}</strong></div><div><span>Saldo terakhir</span><strong>${escapeHtml(money(latestBalance))}</strong></div></div>
      <table><thead><tr><th>Tanggal</th><th>Judul</th><th>Keterangan</th><th>Pemasukan</th><th>Pengeluaran</th><th>Selisih</th><th>Total saldo</th></tr></thead><tbody>${tableRows || `<tr><td colspan="7" class="empty">Belum ada catatan pembukuan pada bulan ${escapeHtml(monthLabel)}.</td></tr>`}</tbody></table>
      <div class="footer">Dokumen dicetak dari sistem KALAP.</div>
    </body></html>`;
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

async function saveManualCashBookEntry(event) {
  event.preventDefault();
  if (profile?.role !== "superadmin") return toast("Hanya Admin yang dapat mengelola buku kas manual.", "error");
  if (selectedBranchId) return toast("Input pembukuan tidak tersedia pada tampilan Keuangan cabang. Halaman ini hanya menampilkan grafik.", "error");
  if (!effectiveBranchId()) return toast("Pilih cabang dari menu Cabang sebelum mencatat pembukuan.", "error");
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const data = Object.fromEntries(new FormData(form));
  const dateKey = String(data.dateKey || "");
  const monthKey = String(financeBookMonth || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || dateKey.slice(0, 7) !== monthKey) {
    return toast("Tanggal catatan harus berada dalam bulan pembukuan yang dipilih.", "error");
  }
  const description = String(data.description || "").trim();
  if (!description) return toast("Isi keterangan pembukuan terlebih dahulu.", "error");
  const income = parseMoneyInput(data.income);
  const expense = parseMoneyInput(data.expense);
  const differenceAmount = parseMoneyInput(data.differenceAmount);
  const totalBalance = parseMoneyInput(data.totalBalance);
  const differenceSign = String(data.differenceSign || "");
  if (!["plus", "minus"].includes(differenceSign)) {
    return toast("Pilih jenis selisih: Plus atau Minus.", "error");
  }
  if (!differenceAmount || differenceAmount <= 0) {
    return toast("Masukkan nominal selisih. Contoh: pilih Minus lalu isi 50.000.", "error");
  }
  if (!Number.isSafeInteger(income) || !Number.isSafeInteger(expense)
    || !Number.isSafeInteger(differenceAmount) || !Number.isSafeInteger(totalBalance)) {
    return toast("Nominal terlalu besar atau tidak valid. Periksa kembali angka yang dimasukkan.", "error");
  }
  const payload = {
    monthKey,
    dateKey,
    title: String(data.title || "").trim() || manualCashBookTitle(dateKey),
    description,
    income,
    expense,
    differenceSign,
    differenceAmount,
    totalBalance,
    updatedAt: serverTimestamp(),
    updatedByUid: profile.uid,
    updatedByName: profile.displayName || profile.name || currentUser?.email || "Admin"
  };
  setBusy(button, true, manualCashBookEditingId ? "Memperbarui..." : "Menyimpan...");
  try {
    if (manualCashBookEditingId) {
      await updateDoc(doc(db, "manualCashBookEntries", manualCashBookEditingId), payload);
      toast("Catatan pembukuan berhasil diperbarui.", "success");
    } else {
      await addDoc(collection(db, "manualCashBookEntries"), {
        ...payload,
        createdAt: serverTimestamp(),
        createdByUid: profile.uid,
        createdByName: profile.displayName || profile.name || currentUser?.email || "Admin"
      });
      toast("Catatan pembukuan berhasil disimpan.", "success");
    }
    manualCashBookEditingId = "";
    manualCashBookFormDate = dateKey;
    renderPage();
  } catch (error) {
    console.error("Manual cash book save failed", error);
    toast(`Catatan gagal disimpan: ${friendlyError(error)}`, "error");
  } finally {
    setBusy(button, false);
  }
}

async function deleteManualCashBookEntry(entryId, button) {
  if (profile?.role !== "superadmin") return toast("Hanya Admin yang dapat menghapus catatan buku kas.", "error");
  if (selectedBranchId) return toast("Pengelolaan pembukuan tidak tersedia pada tampilan Keuangan cabang. Halaman ini hanya menampilkan grafik.", "error");
  if (!effectiveBranchId()) return toast("Pilih cabang dari menu Cabang sebelum menghapus catatan pembukuan.", "error");
  const entry = manualCashBookEntries.find(row => row.id === entryId);
  if (!entry) return toast("Catatan tidak ditemukan. Muat ulang halaman.", "error");
  const ok = await kalapConfirm(
    `Hapus catatan “${entry.description}” tanggal ${formatDate(dateFromKey(entry.dateKey))}? Tindakan ini tidak dapat dibatalkan.`,
    { title: "Hapus catatan pembukuan", confirmText: "Hapus catatan", danger: true }
  );
  if (!ok) return;
  setBusy(button, true, "Menghapus...");
  try {
    await deleteDoc(doc(db, "manualCashBookEntries", entryId));
    if (manualCashBookEditingId === entryId) manualCashBookEditingId = "";
    toast("Catatan pembukuan berhasil dihapus.", "success");
  } catch (error) {
    toast(`Catatan gagal dihapus: ${friendlyError(error)}`, "error");
  } finally {
    setBusy(button, false);
  }
}

function editManualCashBookEntry(entryId) {
  if (profile?.role !== "superadmin" || !effectiveBranchId()) return;
  if (selectedBranchId) return toast("Pengelolaan pembukuan tidak tersedia pada tampilan Keuangan cabang. Halaman ini hanya menampilkan grafik.", "error");
  const entry = manualCashBookEntries.find(row => row.id === entryId);
  if (!entry) return toast("Catatan tidak ditemukan. Muat ulang halaman.", "error");
  manualCashBookEditingId = entryId;
  manualCashBookFormDate = entry.dateKey || `${financeBookMonth}-01`;
  renderPage();
  const form = $("#manual-cash-book-form");
  form?.scrollIntoView({ behavior: "smooth", block: "center" });
  $("#manual-cash-book-description")?.focus();
}

function subscribePartnerTransferDate(dateKey = partnerTransferDate) {
  safeUnsubscribe(transferUnsubscribers);
  partnerTransferDate = String(dateKey || jakartaDateKey(new Date()));
  const start = dateFromKey(partnerTransferDate);
  const end = new Date(start.getTime() + 86400000);
  const startTs = Timestamp.fromDate(start), endTs = Timestamp.fromDate(end);
  const salesQuery = branchQuery("partnerSales", where("createdAt", ">=", startTs), where("createdAt", "<", endTs), orderBy("createdAt", "asc"), limit(10000));
  const payoutQuery = branchQuery("partnerPayouts", where("dateKey", "==", partnerTransferDate), limit(2000));
  transferUnsubscribers.push(onSnapshot(salesQuery, snap => {
    store.transferSales = snap.docs.map(item => ({ id: item.id, ...item.data() }));
    renderIfPage("partnerTransfers");
  }, onDataError));
  transferUnsubscribers.push(onSnapshot(payoutQuery, snap => {
    store.partnerPayouts = snap.docs.map(item => ({ id: item.id, ...item.data() }));
    renderIfPage("partnerTransfers");
  }, onDataError));
}

function onDataError(error, source = "listener Firestore tidak teridentifikasi") {
  const diagnostic = {
    source,
    code: String(error?.code || "unknown"),
    message: String(error?.message || ""),
    role: String(profile?.role || "unknown"),
    branchId: String(effectiveBranchId() || "(tidak ada)")
  };
  console.error("KALAP Firestore listener error:", diagnostic, error);
  if (error?.code === "permission-denied" && Date.now() - destructiveMutationStartedAt < 12000) {
    console.warn("Permission error dari listener setelah operasi berhasil dicatat; notifikasi tidak ditampilkan sebagai kegagalan aksi.");
    return;
  }
  const key = String(error?.code || error?.message || "firestore-error");
  const now = Date.now();
  // Satu jenis error dari banyak listener cukup ditampilkan sekali selama 8 detik; sumber tiap listener tetap tercatat di Console.
  if (key === lastDataErrorKey && now - lastDataErrorAt < 8000) return;
  lastDataErrorKey = key;
  lastDataErrorAt = now;
  if (error?.code === "permission-denied") toast(`Firebase menolak akses pada ${source}. Detail sumber, role, dan branchId tercatat di Console browser.`, "error");
  else if (error?.code === "failed-precondition") {
    const detail = String(error?.message || "").trim();
    console.error("Firestore failed-precondition detail:", diagnostic, detail);
    toast(`Query Firestore belum dapat dijalankan pada ${source}. Pastikan indeks terkait berstatus Enabled.${detail ? ` Detail: ${detail.slice(0, 180)}` : ""}`, "error");
  } else toast(`${source}: ${friendlyError(error)}`, "error");
}
function onDataErrorFor(source) {
  return error => onDataError(error, source);
}
function renderIfPage(...pages) { if (pages.includes(activePage)) renderPage(); }

function navItems() {
  switch (profile.role) {
    case "superadmin":
      if (selectedBranchId) return [
        { section: "PUSAT" }, { id: "centralDashboard", label: "Dashboard seluruh cabang", icon: ICONS.dashboard, central: true },
        { type: "branches" },
        { section: "OPERASIONAL CABANG" }, { id: "dashboard", label: "Dashboard cabang", icon: ICONS.dashboard },
        { id: "pos", label: "POS Kasir", icon: ICONS.pos }, { id: "transactions", label: "Riwayat transaksi", icon: ICONS.transactions },
        { id: "stock", label: "Menu & persediaan", icon: ICONS.stock },
        { id: "closing", label: "Closing harian", icon: ICONS.closing },
        { id: "requests", label: "Pengajuan stok harian", icon: ICONS.requests, badge: pendingStockRequestCount() },
        { id: "labels", label: "Cetak stiker", icon: ICONS.labels, badge: pendingLabelPrintRequestCount() },
        { id: "finance", label: "Keuangan cabang", icon: ICONS.finance },
        { section: "AKUN" }, { id: "profile", label: "Profil saya", icon: "♙" }
      ];
      return [
        { section: "PUSAT" }, { id: "dashboard", label: "Dashboard seluruh cabang", icon: ICONS.dashboard },
        { type: "branches" },
        { section: "KATALOG MENU" }, { id: "stock", label: "Menu & persediaan", icon: ICONS.stock },
        { id: "newMenu", label: "Menu baru", icon: ICONS.newMenu },
        { id: "labels", label: "Cetak stiker", icon: ICONS.labels, badge: pendingLabelPrintRequestCount() },
        { section: "PENGELOLAAN PUSAT" }, { id: "partners", label: "Mitra", icon: ICONS.partners },
        { id: "accounts", label: "Akun pengguna", icon: ICONS.accounts },
        { id: "finance", label: "Keuangan seluruh cabang", icon: ICONS.finance },
        { id: "partnerTransfers", label: "Transferan mitra", icon: "⇄" },
        { section: "AKUN" }, { id: "profile", label: "Profil saya", icon: "♙" }
      ];
    case "spv": return [
      { section: "OVERVIEW" }, { id: "dashboard", label: "Dashboard SPV", icon: ICONS.dashboard },
      { section: "TRANSAKSI & STOK" }, { id: "pos", label: "Kasir / POS", icon: ICONS.pos }, { id: "transactions", label: "Riwayat transaksi", icon: ICONS.transactions }, { id: "closing", label: "Closing harian", icon: ICONS.closing }, { id: "stock", label: "Pemantauan stok", icon: ICONS.stock }, { id: "labels", label: "Cetak label", icon: ICONS.labels }, { id: "requests", label: "Pengajuan dan stok harian", icon: ICONS.requests, badge: pendingStockRequestCount() },
      { section: "AKUN" }, { id: "profile", label: "Profil saya", icon: "♙" }
    ];
    case "cashier": return [
      { section: "KASIR" }, { id: "pos", label: "Transaksi baru", icon: ICONS.pos }, { id: "transactions", label: "Riwayat transaksi", icon: ICONS.transactions },
      { section: "AKUN" }, { id: "profile", label: "Profil saya", icon: "♙" }
    ];
    default: return [
      { section: "PORTAL MITRA" }, { id: "partnerHome", label: "Dashboard mitra", icon: ICONS.partnerHome }, { id: "partnerMenu", label: "Menu saya", icon: ICONS.partnerMenu }, { id: "partnerSales", label: "Penjualan saya", icon: ICONS.partnerSales }, { id: "requests", label: "Pengajuan dan stok harian", icon: ICONS.requests }, { id: "partnerSticker", label: "Cetak stiker", icon: ICONS.labels }
    ];
  }
}
function renderBranchNavMenu() {
  const selected = selectedBranch();
  const rows = branches.map(branch => `<div class="branch-nav-row"><button type="button" class="branch-nav-option ${branch.id === selectedBranchId ? "active" : ""}" data-branch-select="${escapeHtml(branch.id)}"><span class="branch-option-dot" aria-hidden="true"></span><span>${escapeHtml(branch.name || "Cabang tanpa nama")}</span>${branch.id === selectedBranchId ? '<span class="branch-option-check">✓</span>' : ""}</button><div class="branch-nav-action-wrap"><button type="button" class="branch-nav-action" data-branch-actions-toggle="${escapeHtml(branch.id)}" aria-label="Opsi cabang ${escapeHtml(branch.name || "")}" aria-expanded="false" title="Opsi cabang"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></button><div class="branch-nav-action-menu" data-branch-actions-menu="${escapeHtml(branch.id)}" role="menu" hidden><button type="button" data-branch-delete-option="${escapeHtml(branch.id)}" role="menuitem">Hapus cabang</button><button type="button" data-branch-rename-option="${escapeHtml(branch.id)}" role="menuitem">Ganti nama cabang</button></div></div></div>`).join("");
  return `<div class="branch-nav-wrap"><button type="button" class="nav-link branch-nav-toggle ${selectedBranchId ? "active" : ""}" data-branch-menu-toggle aria-expanded="${branchMenuExpanded ? "true" : "false"}"><span class="nav-icon">⌂</span><span class="nav-link-label">Cabang${selected ? ` · ${escapeHtml(selected.name || "")}` : ""}</span><span class="branch-chevron">${branchMenuExpanded ? "⌃" : "⌄"}</span></button><div class="branch-nav-list ${branchMenuExpanded ? "" : "hidden"}">${rows || '<div class="branch-nav-empty">Belum ada cabang.</div>'}<button type="button" class="branch-nav-create" data-create-branch><span>＋</span> Tambah Cabang</button></div></div>`;
}
function updateRequestNavBadge() {
  const count = pendingStockRequestCount();
  $$('[data-nav="requests"]').forEach(button => {
    let badge = button.querySelector('[data-nav-badge="requests"]');
    if (count > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "nav-badge";
        badge.dataset.navBadge = "requests";
        button.appendChild(badge);
      }
      badge.textContent = count > 99 ? "99+" : integer(count);
      button.setAttribute("aria-label", `Pengajuan stok, ${integer(count)} menu menunggu keputusan`);
    } else {
      badge?.remove();
      button.removeAttribute("aria-label");
    }
  });
}
function pendingLabelPrintRequestCount() {
  return pendingLabelPrintRequestsLoaded
    ? store.pendingLabelPrintRequests.length
    : store.labelPrintRequests.filter(row => row.status === "pending").length;
}
function updateLabelPrintNavBadge() {
  const count = pendingLabelPrintRequestCount();
  $$('[data-nav="labels"]').forEach(button => {
    let badge = button.querySelector('[data-nav-badge="labels"]');
    if (count > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "nav-badge";
        badge.dataset.navBadge = "labels";
        button.appendChild(badge);
      }
      badge.textContent = count > 99 ? "99+" : integer(count);
      button.setAttribute("aria-label", `Cetak stiker, ${integer(count)} pengajuan stiker menunggu dicetak`);
    } else {
      badge?.remove();
      button.removeAttribute("aria-label");
    }
  });
}
function renderNav() {
  const root = $("#side-nav");
  root.innerHTML = navItems().map(item => item.section
    ? `<div class="nav-section-label">${item.section}</div>`
    : item.type === "branches" ? renderBranchNavMenu()
    : item.central ? `<button type="button" class="nav-link" data-central-dashboard><span class="nav-icon">${item.icon}</span><span class="nav-link-label">${item.label}</span></button>`
    : `<button class="nav-link ${activePage === item.id ? "active" : ""}" data-nav="${item.id}"${Number(item.badge || 0) > 0 ? ` aria-label="${item.id === "labels" ? `Cetak stiker, ${integer(item.badge)} pengajuan stiker menunggu dicetak` : `${escapeHtml(item.label)}, ${integer(item.badge)} menu menunggu keputusan`}"` : ""}><span class="nav-icon">${item.icon}</span><span class="nav-link-label">${item.label}</span>${Number(item.badge || 0) > 0 ? `<span class="nav-badge" data-nav-badge="${item.id}">${Number(item.badge) > 99 ? "99+" : integer(item.badge)}</span>` : ""}</button>`).join("");
  root.querySelector("[data-branch-menu-toggle]")?.addEventListener("click", () => { branchMenuExpanded = !branchMenuExpanded; renderNav(); });
  root.querySelectorAll("[data-branch-select]").forEach(button => button.addEventListener("click", () => switchAdminBranch(button.dataset.branchSelect)));
  root.querySelectorAll("[data-branch-actions-toggle]").forEach(button => button.addEventListener("click", event => {
    event.stopPropagation();
    const branchId = button.dataset.branchActionsToggle;
    const menu = root.querySelector(`[data-branch-actions-menu="${CSS.escape(branchId)}"]`);
    const shouldOpen = Boolean(menu?.hidden);
    root.querySelectorAll("[data-branch-actions-menu]").forEach(item => { item.hidden = true; });
    root.querySelectorAll("[data-branch-actions-toggle]").forEach(item => item.setAttribute("aria-expanded", "false"));
    if (menu && shouldOpen) {
      menu.hidden = false;
      button.setAttribute("aria-expanded", "true");
    }
  }));
  root.querySelectorAll("[data-branch-rename-option]").forEach(button => button.addEventListener("click", event => {
    event.stopPropagation();
    button.closest("[data-branch-actions-menu]")?.setAttribute("hidden", "");
    openRenameBranchModal(button.dataset.branchRenameOption);
  }));
  root.querySelectorAll("[data-branch-delete-option]").forEach(button => button.addEventListener("click", event => {
    event.stopPropagation();
    button.closest("[data-branch-actions-menu]")?.setAttribute("hidden", "");
    openDeleteBranchModal(button.dataset.branchDeleteOption);
  }));
  root.querySelector("[data-create-branch]")?.addEventListener("click", openCreateBranchModal);
  root.querySelector("[data-central-dashboard]")?.addEventListener("click", () => switchAdminBranch(null));
}
function renderPage() {
  if (!profile) return;
  renderNav();
  const titles = {
    dashboard: profile.role === "spv" ? "Dashboard SPV" : (profile.role === "superadmin" && selectedBranch() ? `Dashboard ${selectedBranch().name}` : "Dashboard Pusat"),
    pos: "POS Kasir", profile: "Profil saya", partnerTransfers: "Transferan mitra", transactions: "Riwayat transaksi",
    stock: profile.role === "spv" ? "Pemantauan stok" : "Menu & persediaan", newMenu: "Menu baru", closing: "Closing harian", partners: "Manajemen mitra", accounts: "Akun pengguna",
    finance: "Keuangan", requests: "Pengajuan dan Stok Harian", labels: "Cetak stiker", partnerHome: "Dashboard mitra", partnerMenu: "Menu saya", partnerSales: "Penjualan saya", partnerSticker: "Cetak stiker"
  };
  $("#breadcrumb-current").textContent = titles[activePage] || "Dashboard";
  destroyCharts();
  const page = $("#page-content");
  switch (activePage) {
    case "dashboard": page.innerHTML = profile.role === "spv" ? renderSpvDashboard() : renderSuperadminDashboard(); break;
    case "pos": page.innerHTML = renderPosPage(); break;
    case "profile": page.innerHTML = profile.role !== "partner" ? renderProfilePage() : `<div class="panel">Halaman tidak tersedia.</div>`; break;
    case "transactions": page.innerHTML = ["superadmin", "spv"].includes(profile.role) ? renderHistoryPage() : renderCashierHistoryPage(); break;
    case "stock": page.innerHTML = renderStockPage(); break;
    case "newMenu": page.innerHTML = profile.role === "superadmin" && !selectedBranchId ? renderNewMenuPage() : `<div class="panel">Akses tidak diizinkan.</div>`; break;
    case "closing": page.innerHTML = ["superadmin", "spv"].includes(profile.role) ? renderClosingPage() : `<div class="panel">Akses tidak diizinkan.</div>`; break;
    case "partners": page.innerHTML = renderPartnersPage(); break;
    case "accounts": page.innerHTML = renderAccountsPage(); break;
    case "finance": page.innerHTML = renderFinancePage(); break;
    case "partnerTransfers": page.innerHTML = profile.role === "superadmin" ? renderPartnerTransfersPage() : `<div class="panel">Akses tidak diizinkan.</div>`; break;
    case "requests": page.innerHTML = renderRequestsPage(); break;
    case "labels": page.innerHTML = renderLabelsPage(); break;
    case "partnerHome": page.innerHTML = renderPartnerHome(); break;
    case "partnerMenu": page.innerHTML = renderPartnerMenu(); break;
    case "partnerSales": page.innerHTML = renderPartnerSales(); break;
    case "partnerSticker": page.innerHTML = profile.role === "partner" ? renderPartnerStickerPage() : `<div class="panel">Akses tidak diizinkan.</div>`; break;
    default: page.innerHTML = `<div class="panel">Halaman tidak ditemukan.</div>`;
  }
  attachPageEvents();
  if (activePage === "dashboard" || activePage === "finance") mountDashboardCharts();
}
function showPage(page) {
  if (page === "closing" && !["superadmin", "spv"].includes(profile?.role)) return toast("Halaman ini hanya dapat diakses Admin dan SPV.", "error");
  if (page === "labels" && !["superadmin", "spv"].includes(profile?.role)) return toast("Cetak stiker hanya dapat diakses Admin dan SPV.", "error");
  if (page === "partnerTransfers" && profile?.role !== "superadmin") return toast("Transferan mitra hanya dapat diakses Admin.", "error");
  if (page === "newMenu" && (profile?.role !== "superadmin" || selectedBranchId)) return toast("Menu baru hanya dapat dikelola Superadmin dari halaman pusat.", "error");
  if (page === "profile" && profile?.role === "partner") return toast("Pengaturan profil tidak tersedia untuk akun Mitra.", "error");
  if (page === "partnerSticker" && profile?.role !== "partner") return toast("Pengajuan cetak stiker hanya tersedia untuk akun Mitra.", "error");
  if (page === activePage) { renderPage(); return; }
  if (page === "closing") {
    selectedClosingDateKey = jakartaDateKey(new Date());
    closingSearchQuery = "";
    closingSummaryPage = 1;
  }
  if (page === "stock" && profile?.role === "superadmin" && menusLoaded && !menusDataFromDailyCache) {
    reconcileLegacyDeletedMenus(store.menus).catch(error => console.error("Rekonsiliasi menu lama gagal:", error));
  }
  if (page === "partners" && profile?.role === "superadmin" && store.partners.length && !partnersDataFromDailyCache) {
    reconcileLegacyDeletedPartners(store.partners).catch(error => console.error("Rekonsiliasi mitra lama gagal:", error));
  }
  if (page === "requests" && ["superadmin", "spv"].includes(profile?.role) && pendingStockRequestsLoaded) {
    expireStaleStockRequestsForDate(jakartaDateKey(new Date()), store.pendingStockRequests)
      .catch(error => console.warn("Pembaruan pengajuan kedaluwarsa gagal:", error));
  }
  const currentMonth = jakartaMonthKey(new Date());
  if (["superadmin", "spv", "cashier", "partner"].includes(profile?.role) && currentMonth !== monthKey) {
    // Save the new month here; the destination page will create only its own listener.
    monthKey = currentMonth;
  }
  if (page === "partnerSales" && profile?.role === "partner" && stockDailyDateKey !== jakartaDateKey(new Date())) {
    stockDailyDateKey = jakartaDateKey(new Date());
  }
  // Stop previous page queries before starting the next page. Shared profile,
  // branch, and badge listeners in `unsubscribers` remain active.
  stopPageSubscriptions();
  activePage = page;
  if (page === "closing") void subscribeClosingSummaries(selectedClosingDateKey);
  closeSidebarDrawer();
  startPageSubscriptions(page);
  renderPage();
}
function pageHeading(title, subtitle, actions = "") {
  const description = String(subtitle || "").trim();
  return `<div class="page-heading"><div><span class="eyebrow">KALAP WORKSPACE</span><h1>${title}</h1>${description ? `<p>${description}</p>` : ""}</div><div class="heading-actions">${actions}</div></div>`;
}
function statCard(label, value, icon, foot = "Data tersinkron realtime") {
  return `<article class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></article>`;
}
function panelHeader(title, subtitle, action = "") {
  const description = String(subtitle || "").trim();
  return `<div class="panel-header"><div><h3 class="panel-title">${title}</h3>${description ? `<div class="panel-subtitle">${description}</div>` : ""}</div>${action}</div>`;
}
function selectedMonthControl() { return `<input type="month" id="month-select" value="${monthKey}" aria-label="Pilih bulan">`; }
function getMonthTransactions() { return store.transactions.filter(item => item.status !== "cancelled" && dayKeyFromTimestamp(item.createdAt).startsWith(monthKey)); }
const PARTNER_KALAP_SHARE_RATE = 0.20;
function partnerGrossAmount(row) {
  const value = Number(row?.grossTotal ?? row?.total ?? 0);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}
function partnerCommissionAmount(row) {
  const gross = partnerGrossAmount(row);
  const stored = Number(row?.kalapShare);
  return Number.isSafeInteger(stored) && stored >= 0 && stored <= gross
    ? stored
    : Math.round(gross * PARTNER_KALAP_SHARE_RATE);
}
function partnerNetAmount(row) {
  const gross = partnerGrossAmount(row);
  const stored = Number(row?.netTotal);
  return Number.isSafeInteger(stored) && stored >= 0 && stored <= gross
    ? stored
    : Math.max(0, gross - partnerCommissionAmount(row));
}
function sumPartnerNetSales(rows) { return rows.reduce((sum, row) => sum + partnerNetAmount(row), 0); }
function sumPartnerGrossSales(rows) { return rows.reduce((sum, row) => sum + partnerGrossAmount(row), 0); }
function sumPartnerCommission(rows) { return rows.reduce((sum, row) => sum + partnerCommissionAmount(row), 0); }
function partnerSaleBusinessDate(row) {
  const key = String(row?.businessDate || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : dayKeyFromTimestamp(row?.createdAt);
}
function pendingStockRequestCount(dateKey = jakartaDateKey(new Date())) {
  // Badge memakai listener kecil untuk status terbuka; riwayat lengkap hanya dimuat pada halaman pengajuan.
  const source = store.pendingStockRequests.length || pendingStockRequestsLoaded
    ? store.pendingStockRequests : store.stockRequests;
  const active = source.filter(row =>
    String(row.businessDate || dayKeyFromTimestamp(row.createdAt)) === dateKey
    && ["pending", "revised"].includes(String(row.status || "pending").toLowerCase())
  );
  return new Set(active.map(row => String(row.menuId || row.id || "").trim()).filter(Boolean)).size;
}
function getPartnerMonthSales() { return store.partnerSales.filter(item => item.status !== "cancelled" && partnerSaleBusinessDate(item).startsWith(monthKey)); }
function getPartnerTodaySales(dateKey = jakartaDateKey(new Date())) {
  return store.partnerSales.filter(item => item.status !== "cancelled" && partnerSaleBusinessDate(item) === dateKey);
}
function sortNewest(rows, field = "createdAt") { return rows.slice().sort((a,b) => (asDate(b[field])?.getTime() || 0) - (asDate(a[field])?.getTime() || 0)); }
function sumBy(list, key) { return list.reduce((sum, item) => sum + Number(item[key] || 0), 0); }
function sumTransactionItems(transactions, key) { return transactions.reduce((sum, sale) => sum + (sale.items || []).reduce((inner, item) => inner + Number(item[key] || 0), 0), 0); }

function dashboardRangeControls() {
  return `<div class="date-range-control"><label>Dari tanggal<input type="date" id="dashboard-from" value="${dashboardFrom}"></label><label>Sampai tanggal<input type="date" id="dashboard-to" value="${dashboardTo}"></label><button class="btn btn-primary" id="apply-dashboard-range" type="button">Terapkan</button></div>`;
}
function getDateKeysInRange(fromKey, toKey) {
  const range = normalizeDateRange(fromKey, toKey);
  const keys = [];
  const cursor = new Date(range.start);
  while (cursor < range.end && keys.length <= 366) {
    keys.push(jakartaDateKey(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return keys;
}
function getDashboardKeys() { return getDateKeysInRange(dashboardFrom, dashboardTo); }
function remainingStockPercent(remaining, incoming) {
  const received = Number(incoming || 0);
  if (!Number.isFinite(received) || received <= 0) return 0;
  const available = Math.max(0, Number(remaining || 0));
  return Math.round((available / received) * 100);
}
function dailyApprovedStockSummary(dateKey, transactions, movements) {
  const dayTransactions = transactions.filter(row => row.status !== "cancelled" && transactionBusinessDate(row) === dateKey);
  // Movement edit/koreksi yang sudah digabung ke jumlah akhir batch tetap menjadi
  // audit, tetapi tidak dihitung lagi sebagai stok masuk/pengurangan operasional.
  const dayMovements = movements.filter(row =>
    !row.hiddenFromDaily && !row.voided && row.supersededBySuperadminEdit !== true
    && movementBelongsToBusinessDate(row, dateKey)
  );

  // Stok masuk menghitung seluruh unit penerimaan, baik dari pengajuan Mitra maupun input manual.
  // Jumlah akhir batch memakai editedQty bila tersedia agar perubahan stok tidak terhitung ganda.
  const incomingRows = dayMovements.filter(row => row.type === "in");
  const incomingByMenu = new Map();
  for (const movement of incomingRows) {
    const menuId = String(movement.menuId || "");
    if (!menuId) continue;
    incomingByMenu.set(menuId, (incomingByMenu.get(menuId) || 0) + effectiveMovementQty(movement));
  }
  const adjustmentByMenu = new Map();
  for (const movement of dayMovements.filter(row =>
    (row.type === "adjustment" || row.type === "reset") && row.source !== "stock_daily_edit"
  )) {
    const menuId = String(movement.menuId || "");
    if (!menuId) continue;
    adjustmentByMenu.set(menuId, (adjustmentByMenu.get(menuId) || 0) + Number(movement.adjustmentDelta || 0));
  }

  const soldByMenu = new Map();
  for (const tx of dayTransactions) {
    for (const item of tx.items || []) {
      const qty = Math.max(0, Number(item.qty || 0));
      const menuId = String(item.menuId || "");
      if (menuId) soldByMenu.set(menuId, (soldByMenu.get(menuId) || 0) + qty);
    }
  }

  // Stok tersedia adalah penerimaan aktif ditambah/dikurangi koreksi hari yang sama.
  const menuIds = new Set([...incomingByMenu.keys(), ...adjustmentByMenu.keys(), ...soldByMenu.keys()]);
  const rows = [...menuIds].map(menuId => {
    const incoming = Number(incomingByMenu.get(menuId) || 0);
    const adjustedAvailable = Math.max(0, incoming + Number(adjustmentByMenu.get(menuId) || 0));
    // Penjualan selalu dihitung dari unit transaksi sebenarnya; jangan dibatasi oleh
    // stok masuk yang tercatat agar total unit terjual tidak terpotong bila ada data lama.
    const menuSold = Number(soldByMenu.get(menuId) || 0);
    const movement = incomingRows.find(row => row.menuId === menuId);
    const item = dayTransactions.flatMap(tx => tx.items || []).find(row => row.menuId === menuId);
    const menu = store.menus.find(row => row.id === menuId);
    const dayRows = dayMovements.filter(row => row.menuId === menuId);
    const returned = dayRows.filter(row => row.type === "sale_cancel").reduce((sum, row) => sum + Number(row.qty || 0), 0);
    return {
      menuId,
      name: movement?.menuName || item?.name || menu?.name || "Menu",
      partner: movement?.partnerName || item?.partnerName || menu?.partnerName || "—",
      incoming,
      sold: menuSold,
      returned,
      remaining: Math.max(0, adjustedAvailable - menuSold)
    };
  }).filter(row => row.incoming || row.sold || row.returned || row.remaining)
    .sort((a, b) => a.name.localeCompare(b.name));

  const incoming = incomingRows.reduce((sum, row) => sum + effectiveMovementQty(row), 0);
  const trackedSold = rows.reduce((sum, row) => sum + row.sold, 0);
  const remaining = rows.reduce((sum, row) => sum + row.remaining, 0);
  return { transactions: dayTransactions, movements: dayMovements, incoming, sold: trackedSold, remaining, rows };
}

function summarizeRevenueAllocation(transactions) {
  let kalapOwnedSales = 0;
  let partnerCommission = 0;
  let partnerShare = 0;
  for (const tx of transactions) {
    const partnerGrossByTransaction = new Map();
    for (const item of tx.items || []) {
      const subtotal = Number(item.subtotal || (Number(item.price || 0) * Number(item.qty || 0)));
      if (item.partnerId) partnerGrossByTransaction.set(item.partnerId, (partnerGrossByTransaction.get(item.partnerId) || 0) + subtotal);
      else kalapOwnedSales += subtotal;
    }
    for (const gross of partnerGrossByTransaction.values()) {
      const commission = Math.round(gross * PARTNER_KALAP_SHARE_RATE);
      partnerCommission += commission;
      partnerShare += gross - commission;
    }
  }
  return { kalapOwnedSales, partnerCommission, partnerShare, kalapIncome: kalapOwnedSales + partnerCommission };
}

function renderSuperadminDashboard() {
  const today = jakartaDateKey(new Date());
  const todayInDashboardRange = dashboardFrom <= today && today <= dashboardTo;
  const todayTransactions = todayInDashboardRange ? store.dashboardTransactions : store.dashboardTodayTransactions;
  const todayMovements = todayInDashboardRange ? store.dashboardMovements : store.dashboardTodayMovements;
  const txs = todayTransactions.filter(row => row.status !== "cancelled"
    && dayKeyFromTimestamp(row.createdAt) === today
    && transactionBusinessDate(row) === today);
  const dailyStock = dailyApprovedStockSummary(today, txs, todayMovements);
  const todayManualRevenue = store.dashboardTodayManualRevenue;
  const revenue = sumBy(txs, "total") + sumBy(todayManualRevenue, "omzet");
  const fromText = formatDate(dateFromKey(dashboardFrom), { day: "numeric", month: "short", year: "numeric" });
  const toText = formatDate(dateFromKey(dashboardTo), { day: "numeric", month: "short", year: "numeric" });
  const periodText = dashboardFrom === dashboardTo ? fromText : `${fromText} sampai ${toText}`;
  return `${pageHeading(selectedBranch() ? `Dashboard ${escapeHtml(selectedBranch().name)}` : "Dashboard seluruh cabang", selectedBranch() ? "Ringkasan operasional cabang yang dipilih." : "Ringkasan gabungan seluruh cabang KALAP.")}
    ${!selectedBranchId ? renderBranchMigrationNotice() : ""}
    <section class="stats-grid">
      ${statCard("Omzet hari ini", money(revenue), "↗", `${integer(txs.length)} transaksi POS · ${integer(todayManualRevenue.length)} input manual`)}
      ${statCard("Stok masuk hari ini", integer(dailyStock.incoming), "＋", "Total unit diterima dari pengajuan Mitra dan input manual")}
      ${statCard("Stok terjual hari ini", integer(dailyStock.sold), "▣", "Total unit terjual melalui transaksi POS")}
      ${statCard("Sisa stok hari ini", `${integer(dailyStock.remaining)} (${remainingStockPercent(dailyStock.remaining, dailyStock.incoming)}%)`, "▤", "Persentase dihitung dari total stok masuk hari ini")}
    </section>
    <section class="panel">${panelHeader("Grafik penjualan", `Penjualan pada ${periodText} · realtime`, dashboardRangeControls())}<div class="chart-wrap"><canvas id="sales-chart"></canvas></div><div class="chart-click-hint">Klik tanggal pada grafik untuk melihat rincian penjualan dan stok pada tanggal tersebut.</div></section>
    <section class="panel">${panelHeader("Kontribusi omzet per cabang", `Periode ${periodText}`)}<div class="chart-wrap chart-wrap-donut"><canvas id="dashboard-revenue-chart"></canvas></div><div class="helper-text">Setiap irisan menunjukkan kontribusi omzet cabang. Angka di tengah merupakan total omzet seluruh cabang pada periode yang dipilih.</div></section>`;
}
function renderSpvDashboard() {
  const today = jakartaDateKey(new Date());
  const todayInDashboardRange = dashboardFrom <= today && today <= dashboardTo;
  const sourceTransactions = todayInDashboardRange ? store.dashboardTransactions : store.dashboardTodayTransactions;
  const sourceMovements = todayInDashboardRange ? store.dashboardMovements : store.dashboardTodayMovements;
  const sourceCashflows = todayInDashboardRange ? store.dashboardCashflows : store.dashboardTodayCashflows;
  const txs = sourceTransactions.filter(row => row.status !== "cancelled" && transactionBusinessDate(row) === today);
  const moves = sourceMovements.filter(item => !item.hiddenFromDaily && !item.voided
    && item.supersededBySuperadminEdit !== true && movementBelongsToBusinessDate(item, today));
  const dailyStock = dailyApprovedStockSummary(today, txs, moves);
  const sold = txs.reduce((sum, tx) => sum + (tx.items || []).reduce((qty, item) => qty + Number(item.qty || 0), 0), 0);
  const received = dailyStock.incoming;
  const remaining = dailyStock.remaining;
  const remainingPercent = remainingStockPercent(remaining, received);
  const total = sumBy(txs, "total");
  const expenses = sourceCashflows.filter(row => row.status !== "cancelled" && row.type === "expense"
    && dayKeyFromTimestamp(row.createdAt) === today).reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const recent = sortNewest(txs).slice(0, 6);
  return `${pageHeading("Dashboard SPV", "Ringkasan menampilkan aktivitas hari ini. Filter tanggal hanya mengubah grafik.", dashboardRangeControls())}
    <section class="stats-grid">
      ${statCard("Total penjualan hari ini", money(total), "↗", `${integer(txs.length)} transaksi POS hari ini`)}
      ${statCard("Barang masuk hari ini", integer(received), "＋", "Total unit stok diterima hari ini")}
      ${statCard("Barang terjual hari ini", integer(sold), "▣", "Unit dari transaksi POS hari ini")}
      ${statCard("Pengeluaran hari ini", money(expenses), "−", "Termasuk penjualan yang dibayar KALAP hari ini")}
    </section>
    <section class="content-grid"><article class="panel">${panelHeader("Grafik penjualan", `${dashboardFrom} sampai ${dashboardTo}`, `<span class="status success">LIVE</span>`)}<div class="chart-wrap"><canvas id="sales-chart"></canvas></div><div class="chart-click-hint">Klik tanggal pada grafik untuk melihat detail barang masuk, terjual, sisa stok, transaksi, dan pengeluaran.</div></article>
      <article class="panel">${panelHeader("Ringkasan stok", "Pergerakan stok hari ini")}<div class="summary-list"><div class="summary-row"><span>Barang masuk</span><strong>${integer(received)} unit</strong></div><div class="summary-row"><span>Barang terjual</span><strong>${integer(sold)} unit</strong></div><div class="summary-row"><span>Sisa stok</span><strong>${integer(remaining)} (${remainingPercent}%)</strong></div><div class="summary-divider"></div><button class="btn btn-light btn-wide" data-nav="pos">Buka kasir / POS →</button></div></article></section>
    <section class="panel">${panelHeader("Transaksi terbaru", "Aktivitas POS hari ini", `<button class="panel-action" data-nav="transactions">Lihat semua →</button>`)}${renderTransactionTable(recent,true)}</section>`;
}
function destroyCharts() { chartInstances.forEach(chart => { try { chart.destroy(); } catch (_) {} }); chartInstances = []; }
function mountDashboardCharts() {
  const salesCanvas = $("#sales-chart");
  if (!salesCanvas || typeof Chart === "undefined") return;
  const isFinanceChart = activePage === "finance";
  const rangeFrom = isFinanceChart ? financeChartFromDate : dashboardFrom;
  const rangeTo = isFinanceChart ? financeChartToDate : dashboardTo;
  const sourceTransactions = isFinanceChart ? store.financeTransactions : store.dashboardTransactions;
  const sourceManualRevenue = isFinanceChart ? store.financeManualRevenue : store.dashboardManualRevenue;
  let keys = [];
  try { keys = getDateKeysInRange(rangeFrom, rangeTo); }
  catch (error) { toast(error.message, "error"); return; }

  const rangeTransactions = sourceTransactions.filter(row =>
    row.status !== "cancelled" && transactionBusinessDate(row) >= rangeFrom && transactionBusinessDate(row) <= rangeTo
  );
  const rangeManualRevenue = sourceManualRevenue.filter(row =>
    String(row.dateKey || "") >= rangeFrom && String(row.dateKey || "") <= rangeTo
  );
  const dailySales = new Map();
  const dailyIn = new Map();
  const dailyOut = new Map();
  for (const tx of rangeTransactions) {
    const key = transactionBusinessDate(tx);
    dailySales.set(key, (dailySales.get(key) || 0) + Number(tx.total || 0));
  }
  for (const row of rangeManualRevenue) {
    const key = String(row.dateKey || "");
    dailySales.set(key, (dailySales.get(key) || 0) + Number(row.omzet || 0));
  }
  for (const row of (isFinanceChart ? [] : store.dashboardCashflows).filter(item => item.status !== "cancelled")) {
    const key = String(row.businessDate || dayKeyFromTimestamp(row.createdAt));
    const map = row.type === "expense" ? dailyOut : dailyIn;
    map.set(key, (map.get(key) || 0) + Number(row.amount || 0));
  }
  const labels = keys.map(key => formatDate(dateFromKey(key), { day: "2-digit", month: "short" }));
  const dateTitle = items => keys[items[0]?.dataIndex]
    ? formatDate(dateFromKey(keys[items[0].dataIndex]), { day: "numeric", month: "long", year: "numeric" }) : "";
  const onChartClick = (_, elements) => {
    const item = elements?.[0];
    if (!isFinanceChart && item && keys[item.index]) openDashboardDayDetail(keys[item.index]);
  };
  const common = {
    responsive: true, maintainAspectRatio: false,
    interaction: { mode: "nearest", intersect: true }, ...(isFinanceChart ? {} : { onClick: onChartClick }),
    plugins: {
      legend: { display: false },
      tooltip: { backgroundColor: "#3b211a", padding: 11, titleFont: { family: "DM Sans", size: 10 }, bodyFont: { family: "DM Sans", size: 10 }, callbacks: { title: dateTitle } }
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: "#9b8f82", font: { size: 9 }, maxTicksLimit: 12 } },
      y: { beginAtZero: true, grid: { color: "#f0e8df" }, ticks: { color: "#9b8f82", font: { size: 9 }, callback: value => value >= 1000000 ? `${(value / 1000000).toFixed(1)}jt` : value >= 1000 ? `${Math.round(value / 1000)}rb` : value } }
    }
  };
  const isCentralSuperadmin = !isFinanceChart && profile?.role === "superadmin" && !selectedBranchId;
  let lineDatasets;
  if (isCentralSuperadmin) {
    const branchRows = branches.length ? branches : [{ id: DEFAULT_BRANCH_ID, name: "Cabang 1" }];
    const dailyByBranch = new Map(branchRows.map(branch => [branch.id, new Map()]));
    const ensureBranchMap = branchId => {
      if (!dailyByBranch.has(branchId)) dailyByBranch.set(branchId, new Map());
      return dailyByBranch.get(branchId);
    };
    for (const tx of rangeTransactions) {
      const branchId = String(tx.branchId || DEFAULT_BRANCH_ID);
      const key = transactionBusinessDate(tx);
      const map = ensureBranchMap(branchId);
      map.set(key, (map.get(key) || 0) + Number(tx.total || 0));
    }
    for (const row of rangeManualRevenue) {
      const branchId = String(row.branchId || DEFAULT_BRANCH_ID);
      const key = String(row.dateKey || "");
      const map = ensureBranchMap(branchId);
      map.set(key, (map.get(key) || 0) + Number(row.omzet || 0));
    }
    const allBranchIds = [...dailyByBranch.keys()];
    lineDatasets = allBranchIds.map((branchId, index) => {
      const branch = branchRows.find(item => item.id === branchId);
      const color = BRANCH_COLORS[Math.max(0, branchRows.findIndex(item => item.id === branchId)) % BRANCH_COLORS.length] || BRANCH_COLORS[index % BRANCH_COLORS.length];
      const map = dailyByBranch.get(branchId);
      return {
        label: branch?.name || branchId,
        data: keys.map(key => map.get(key) || 0),
        borderColor: color, backgroundColor: color, fill: false,
        tension: .3, borderWidth: 2, pointRadius: keys.length > 90 ? 0 : 3,
        pointHoverRadius: 5, pointBackgroundColor: color
      };
    });
    common.plugins.legend = { display: true, position: "bottom", labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, color: "#78685b", font: { size: 10 } } };
    common.plugins.tooltip.callbacks.label = context => `${context.dataset.label}: ${money(context.raw)}`;
  } else {
    lineDatasets = [{ label: selectedBranch()?.name || "Penjualan", data: keys.map(key => dailySales.get(key) || 0), borderColor: "#E00000", backgroundColor: "rgba(224,0,0,.12)", fill: true, tension: .3, borderWidth: 2, pointRadius: keys.length > 90 ? 0 : 3, pointHoverRadius: 5, pointBackgroundColor: "#E00000" }];
  }
  const line = new Chart(salesCanvas, { type: "line", data: { labels, datasets: lineDatasets }, options: common });
  chartInstances.push(line);

  const revenueCanvas = isFinanceChart ? $("#finance-branch-chart") : $("#dashboard-revenue-chart");
  if (revenueCanvas && profile?.role === "superadmin") {
    if (isFinanceChart) {
      const branchRows = branches.length ? branches : [{ id: DEFAULT_BRANCH_ID, name: "Cabang 1" }];
      const visibleBranchRows = selectedBranchId ? branchRows.filter(branch => branch.id === selectedBranchId) : branchRows;
      const branchMetricTotals = new Map(visibleBranchRows.map(branch => [branch.id, 0]));
      const transactionsByBranch = new Map();
      for (const tx of rangeTransactions) {
        const branchId = String(tx.branchId || DEFAULT_BRANCH_ID);
        if (!transactionsByBranch.has(branchId)) transactionsByBranch.set(branchId, []);
        transactionsByBranch.get(branchId).push(tx);
        if (financeBranchChartMetric === "omzet") {
          branchMetricTotals.set(branchId, (branchMetricTotals.get(branchId) || 0) + Number(tx.total || 0));
        }
      }
      for (const row of rangeManualRevenue) {
        const branchId = String(row.branchId || DEFAULT_BRANCH_ID);
        const value = financeBranchChartMetric === "profit" ? Number(row.kalapProfit || 0) : Number(row.omzet || 0);
        branchMetricTotals.set(branchId, (branchMetricTotals.get(branchId) || 0) + value);
      }
      if (financeBranchChartMetric === "profit") {
        for (const [branchId, branchTransactions] of transactionsByBranch.entries()) {
          const allocation = summarizeRevenueAllocation(branchTransactions);
          branchMetricTotals.set(branchId, (branchMetricTotals.get(branchId) || 0) + allocation.partnerCommission);
        }
      }
      const metricRows = [...branchMetricTotals.entries()];
      const metricTotal = metricRows.reduce((sum, [, amount]) => sum + amount, 0);
      const metricLabels = metricRows.map(([branchId]) => branchRows.find(branch => branch.id === branchId)?.name || branchId);
      const metricColors = metricRows.map(([branchId], index) => {
        const branchIndex = branchRows.findIndex(branch => branch.id === branchId);
        return BRANCH_COLORS[(branchIndex >= 0 ? branchIndex : index) % BRANCH_COLORS.length];
      });
      const branchCenterText = {
        id: "kalap-finance-branch-center-text",
        afterDraw(chart) {
          const area = chart.chartArea;
          if (!area) return;
          const ctx = chart.ctx;
          const x = (area.left + area.right) / 2;
          const y = (area.top + area.bottom) / 2;
          ctx.save();
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#8A8178";
          ctx.font = "600 8px DM Sans";
          ctx.fillText(financeBranchChartMetric === "profit" ? "TOTAL PROFIT" : "TOTAL OMZET", x, y - 9);
          ctx.fillStyle = "#202521";
          ctx.font = "800 12px Plus Jakarta Sans";
          ctx.fillText(money(metricTotal), x, y + 10);
          ctx.restore();
        }
      };
      chartInstances.push(new Chart(revenueCanvas, {
        type: "doughnut",
        data: { labels: metricLabels, datasets: [{ data: metricRows.map(([, amount]) => amount), backgroundColor: metricColors, borderColor: "#FFFFFF", borderWidth: 3, hoverOffset: 6 }] },
        options: { responsive: true, maintainAspectRatio: false, cutout: "68%", plugins: {
          legend: { display: true, position: "bottom", labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, color: "#78685b", font: { size: 10 } } },
          tooltip: { callbacks: { label: context => `${context.label}: ${money(context.raw)}` } }
        } },
        plugins: [branchCenterText]
      }));

      const transferCanvas = $("#finance-partner-transfer-chart");
      if (transferCanvas) {
        const transferTotals = new Map(visibleBranchRows.map(branch => [branch.id, 0]));
        const transferRows = store.financePartnerSales.filter(row => row.status !== "cancelled"
          && partnerSaleBusinessDate(row) >= rangeFrom && partnerSaleBusinessDate(row) <= rangeTo);
        for (const row of transferRows) {
          const branchId = String(row.branchId || DEFAULT_BRANCH_ID);
          transferTotals.set(branchId, (transferTotals.get(branchId) || 0) + partnerNetAmount(row));
        }
        for (const row of rangeManualRevenue) {
          const branchId = String(row.branchId || DEFAULT_BRANCH_ID);
          transferTotals.set(branchId, (transferTotals.get(branchId) || 0) + Number(row.partnerTransfer || 0));
        }
        const transferRowsByBranch = [...transferTotals.entries()];
        const transferTotal = transferRowsByBranch.reduce((sum, [, amount]) => sum + amount, 0);
        const transferLabels = transferRowsByBranch.map(([branchId]) => branchRows.find(branch => branch.id === branchId)?.name || branchId);
        const transferColors = transferRowsByBranch.map(([branchId], index) => {
          const branchIndex = branchRows.findIndex(branch => branch.id === branchId);
          return BRANCH_COLORS[(branchIndex >= 0 ? branchIndex : index) % BRANCH_COLORS.length];
        });
        const transferCenterText = {
          id: "kalap-finance-transfer-center-text",
          afterDraw(chart) {
            const area = chart.chartArea;
            if (!area) return;
            const ctx = chart.ctx;
            const x = (area.left + area.right) / 2;
            const y = (area.top + area.bottom) / 2;
            ctx.save();
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = "#8A8178";
            ctx.font = "600 8px DM Sans";
            ctx.fillText("TOTAL TRANSFER MITRA", x, y - 9);
            ctx.fillStyle = "#202521";
            ctx.font = "800 12px Plus Jakarta Sans";
            ctx.fillText(money(transferTotal), x, y + 10);
            ctx.restore();
          }
        };
        chartInstances.push(new Chart(transferCanvas, {
          type: "doughnut",
          data: { labels: transferLabels, datasets: [{ data: transferRowsByBranch.map(([, amount]) => amount), backgroundColor: transferColors, borderColor: "#FFFFFF", borderWidth: 3, hoverOffset: 6 }] },
          options: { responsive: true, maintainAspectRatio: false, cutout: "68%", plugins: {
            legend: { display: true, position: "bottom", labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, color: "#78685b", font: { size: 10 } } },
            tooltip: { callbacks: { label: context => `${context.label}: ${money(context.raw)}` } }
          } },
          plugins: [transferCenterText]
        }));
      }
    } else {
    const branchRows = branches.length ? branches : [{ id: DEFAULT_BRANCH_ID, name: "Cabang 1" }];
    const donutBranchRows = selectedBranchId ? branchRows.filter(branch => branch.id === selectedBranchId) : branchRows;
    const branchTotals = new Map(donutBranchRows.map(branch => [branch.id, 0]));
    for (const tx of rangeTransactions) {
      const branchId = String(tx.branchId || DEFAULT_BRANCH_ID);
      branchTotals.set(branchId, (branchTotals.get(branchId) || 0) + Number(tx.total || 0));
    }
    for (const row of rangeManualRevenue) {
      const branchId = String(row.branchId || DEFAULT_BRANCH_ID);
      branchTotals.set(branchId, (branchTotals.get(branchId) || 0) + Number(row.omzet || 0));
    }
    const donutBranches = [...branchTotals.entries()];
    const revenueTotal = donutBranches.reduce((sum, [, amount]) => sum + amount, 0);
    const branchLabels = donutBranches.map(([branchId]) => branchRows.find(branch => branch.id === branchId)?.name || branchId);
    const branchColors = donutBranches.map(([branchId], index) => {
      const branchIndex = branchRows.findIndex(branch => branch.id === branchId);
      return BRANCH_COLORS[(branchIndex >= 0 ? branchIndex : index) % BRANCH_COLORS.length];
    });
    const centerText = {
      id: "kalap-branch-revenue-center-text",
      afterDraw(chart) {
        const area = chart.chartArea;
        if (!area) return;
        const x = (area.left + area.right) / 2;
        const y = (area.top + area.bottom) / 2;
        const ctx = chart.ctx;
        ctx.save();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#8A8178";
        ctx.font = "600 8px DM Sans";
        ctx.fillText("TOTAL OMZET", x, y - 10);
        ctx.fillStyle = "#202521";
        ctx.font = "800 12px Plus Jakarta Sans";
        ctx.fillText(money(revenueTotal), x, y + 9);
        ctx.restore();
      }
    };
    const doughnut = new Chart(revenueCanvas, {
      type: "doughnut",
      data: { labels: branchLabels, datasets: [{ data: donutBranches.map(([, amount]) => amount), backgroundColor: branchColors, borderColor: "#FFFFFF", borderWidth: 3, hoverOffset: 6 }] },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: "68%",
        plugins: {
          legend: { display: true, position: "bottom", labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, color: "#78685b", font: { size: 10 } } },
          tooltip: { callbacks: { label: context => `${context.label}: ${money(context.raw)}` } }
        }
      },
      plugins: [centerText]
    });
    chartInstances.push(doughnut);
    }
  }
}
async function openDashboardDayDetail(dateKey) {
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true"><div class="modal-head"><div><h2>Detail penjualan harian</h2><p>${formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" })}</p></div><button class="modal-close" data-dashboard-detail-close>×</button></div><div class="muted">Memuat rincian tanggal…</div></section></div>`;
  const close = () => { root.innerHTML = ""; };
  root.querySelectorAll("[data-dashboard-detail-close],.modal-backdrop").forEach(el => el.addEventListener("click", event => {
    if (event.target === el || el.matches("[data-dashboard-detail-close]")) close();
  }));
  try {
    const txs = store.dashboardTransactions.filter(row => row.status !== "cancelled" && transactionBusinessDate(row) === dateKey);
    const movements = store.dashboardMovements.filter(row =>
      !row.hiddenFromDaily && !row.voided && movementBusinessDate(row) === dateKey
    );
    const showCashflowDetail = profile?.role !== "superadmin";
    const expenses = showCashflowDetail
      ? store.dashboardCashflows.filter(row => row.status !== "cancelled" && row.type === "expense" && String(row.businessDate || dayKeyFromTimestamp(row.createdAt)) === dateKey)
      : [];
    const dailyStock = dailyApprovedStockSummary(dateKey, txs, movements);
    const salesTotal = sumBy(txs, "total"), expenseTotal = sumBy(expenses, "amount");
    const operationalItems = new Map();
    for (const tx of txs.filter(row => row.paymentMethod === "kalap_operational")) {
      for (const item of tx.items || []) {
        const key = item.menuId || item.name;
        const value = operationalItems.get(key) || { name: item.name, qty: 0, total: 0 };
        value.qty += Number(item.qty || 0);
        value.total += Number(item.subtotal || 0);
        operationalItems.set(key, value);
      }
    }
    const content = `<div class="dashboard-detail-grid">
      <div class="stat-card"><div class="stat-top">Stok masuk disetujui</div><div class="stat-value">${integer(dailyStock.incoming)}</div></div>
      <div class="stat-card"><div class="stat-top">Stok terjual</div><div class="stat-value">${integer(dailyStock.sold)}</div></div>
      <div class="stat-card"><div class="stat-top">Sisa stok hari tersebut</div><div class="stat-value">${integer(dailyStock.remaining)}</div></div>
      <div class="stat-card"><div class="stat-top">Transaksi</div><div class="stat-value">${integer(txs.length)}</div></div>
      <div class="stat-card"><div class="stat-top">Total penjualan</div><div class="stat-value">${money(salesTotal)}</div></div>
      ${showCashflowDetail ? `<div class="stat-card"><div class="stat-top">Pengeluaran</div><div class="stat-value">${money(expenseTotal)}</div></div>` : ""}
    </div>
    ${showCashflowDetail
      ? `<div class="panel" style="padding:12px;margin-top:12px"><h3 class="panel-title">Rincian pengeluaran</h3>${expenses.map(row => `<div class="operational-item-row"><span>${escapeHtml(operationalCategoryLabel(row.category))} · ${escapeHtml(operationalNoteLabel(row.note || row.transactionCode || ""))}</span><strong>${money(row.amount)}</strong></div>`).join("") || `<div class="muted">Tidak ada pengeluaran pada tanggal ini.</div>`}${operationalItems.size ? `<div class="operational-items-list"><h4>Menu operasional</h4>${[...operationalItems.values()].map(row => `<div class="operational-item-row"><span>${escapeHtml(row.name)} · ${integer(row.qty)}</span><strong>${money(row.total)}</strong></div>`).join("")}</div>` : ""}</div>`
      : operationalItems.size ? `<div class="panel" style="padding:12px;margin-top:12px"><h3 class="panel-title">Menu operasional</h3>${[...operationalItems.values()].map(row => `<div class="operational-item-row"><span>${escapeHtml(row.name)} · ${integer(row.qty)}</span><strong>${money(row.total)}</strong></div>`).join("")}</div>` : ""}
    <div class="form-actions" style="justify-content:flex-end;margin-top:12px"><button class="btn btn-light" data-dashboard-detail-close>Tutup</button></div>`;
    const modal = root.querySelector(".modal");
    if (!modal) return;
    modal.innerHTML = `<div class="modal-head"><div><h2>Detail penjualan harian</h2><p>${formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" })}</p></div><button class="modal-close" data-dashboard-detail-close>×</button></div>${content}`;
    modal.querySelectorAll("[data-dashboard-detail-close]").forEach(el => el.addEventListener("click", close));
  } catch (error) {
    console.error(error);
    const modal = root.querySelector(".modal");
    if (modal) modal.innerHTML = `<div class="modal-head"><h2>Detail harian gagal dimuat</h2><button class="modal-close" data-dashboard-detail-close>×</button></div><p class="muted">${escapeHtml(friendlyError(error))}</p><button class="btn btn-light" data-dashboard-detail-close>Tutup</button>`;
    modal?.querySelectorAll("[data-dashboard-detail-close]").forEach(el => el.addEventListener("click", close));
  }
}

function renderTransactionTable(items, showAction = true) {
  if (!items.length) return `<div class="table-wrap"><table><tbody><tr><td class="table-empty">Belum ada transaksi pada periode ini.</td></tr></tbody></table></div>`;
  return `<div class="table-wrap"><table><thead><tr><th>Kode transaksi</th><th>Waktu</th><th>Kasir</th><th>Item</th><th>Total</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${items.map(tx => {
    const canCancel = showAction && tx.status === "completed" && (['superadmin','spv'].includes(profile?.role) || (profile?.role === 'cashier' && tx.cashierUid === profile.uid && Boolean(tx.cashflowId) && Array.isArray(tx.partnerSaleIds)));
    return `<tr class="${tx.status === 'cancelled' ? 'transaction-cancelled-row' : ''}"><td><strong>${escapeHtml(tx.transactionCode || tx.id.slice(0, 8).toUpperCase())}</strong></td><td>${formatDate(tx.createdAt)} · ${formatTime(tx.createdAt)}</td><td>${escapeHtml(tx.cashierName || "Kasir")}</td><td>${integer((tx.items || []).reduce((sum, item) => sum + Number(item.qty || 0), 0))} unit</td><td><strong>${money(tx.total)}</strong></td><td><span class="status ${tx.status === 'cancelled' ? 'inactive' : 'success'}">${tx.status === 'cancelled' ? 'Dibatalkan' : 'Selesai'}</span></td><td><button class="action-link" data-detail-tx="${tx.id}">Detail</button>${canCancel ? ` <button class="action-link danger-link" data-cancel-tx="${tx.id}">Batalkan</button>` : ''}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}
function renderDailyMovementTable(movements) {
  const grouped = new Map();
  for (const movement of movements) {
    const key = movement.menuId;
    if (!grouped.has(key)) grouped.set(key, { name: movement.menuName, partner: movement.partnerName || "—", incoming: 0, sold: 0, returned: 0, last: movement });
    const row = grouped.get(key);
    if (movement.type === "in") row.incoming += Number(movement.qty || 0);
    if (movement.type === "sale_cancel") row.returned += Number(movement.qty || 0);
    if (asDate(movement.createdAt) > asDate(row.last.createdAt)) row.last = movement;
  }
  const rows = [...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name));
  return `<div class="table-wrap"><table><thead><tr><th>Menu</th><th>Mitra</th><th>Barang masuk</th><th>Terjual</th><th>Stok kembali</th><th>Sisa setelah catatan terakhir</th></tr></thead><tbody>${rows.map(row=>`<tr><td><strong>${escapeHtml(row.name)}</strong></td><td>${escapeHtml(row.partner)}</td><td>${integer(row.incoming)}</td><td>${integer(row.sold)}</td><td>${integer(row.returned)}</td><td><strong>${integer(row.last.stockAfter)}</strong></td></tr>`).join("")||`<tr><td colspan="6" class="table-empty">Belum ada pergerakan stok hari ini.</td></tr>`}</tbody></table></div>`;
}
function buildHistoryTableView(items) {
  const queryText = historySearchQuery.trim().toLowerCase();
  const filtered = items.filter(tx => {
    if (!queryText) return true;
    const itemFields = (tx.items || []).flatMap(item => [item.name, item.partnerName, item.partnerId]);
    const fields = [tx.transactionCode, tx.id, tx.cashierName, tx.partnerName, ...itemFields];
    return fields.some(value => String(value || "").toLowerCase().includes(queryText));
  });
  const pages = Math.max(1, Math.ceil(filtered.length / historyPageSize));
  historyCurrentPage = Math.min(Math.max(1, historyCurrentPage), pages);
  const start = (historyCurrentPage - 1) * historyPageSize;
  const visible = filtered.slice(start, start + historyPageSize);
  const pageNumbers = pages <= 7 ? Array.from({ length: pages }, (_, index) => index + 1)
    : [...new Set([1, Math.max(2, historyCurrentPage - 1), historyCurrentPage, Math.min(pages - 1, historyCurrentPage + 1), pages])].sort((a, b) => a - b);
  const numberedButtons = pageNumbers.map((page, index) => `${index && page - pageNumbers[index - 1] > 1 ? '<span class="page-ellipsis">…</span>' : ""}<button type="button" class="${page === historyCurrentPage ? "active-page" : ""}" data-history-page-number="${page}" aria-current="${page === historyCurrentPage ? "page" : "false"}">${page}</button>`).join("");
  const searchHtml = `<div class="table-toolbar"><input id="history-search" type="search" value="${escapeHtml(historySearchQuery)}" placeholder="Cari kode transaksi, nama menu, mitra, atau kasir..." aria-label="Cari transaksi berdasarkan kode, menu, mitra, atau kasir"></div>`;
  const paginationHtml = `<div class="pagination-row"><span class="helper-text">${filtered.length ? `Menampilkan ${start + 1}–${Math.min(start + historyPageSize, filtered.length)} dari ${integer(filtered.length)} transaksi` : "0 transaksi ditemukan"} · Halaman ${historyCurrentPage} dari ${pages} · ${historyPageSize} per halaman</span><div class="page-buttons"><button type="button" data-history-page="prev" ${historyCurrentPage <= 1 ? "disabled" : ""} aria-label="Halaman sebelumnya" title="Sebelumnya">‹</button>${numberedButtons}<button type="button" data-history-page="next" ${historyCurrentPage >= pages ? "disabled" : ""} aria-label="Halaman berikutnya" title="Berikutnya">›</button></div></div>`;
  return { filtered, visible, pages, searchHtml, paginationHtml };
}

function renderHistoryPage() {
  const historyTx = store.transactions.filter(tx => dayKeyFromTimestamp(tx.createdAt) === historyDate);
  const historyView = buildHistoryTableView(historyTx);
  const selectedTx = historyTx.filter(tx => tx.status !== "cancelled");
  const totalUnits = selectedTx.reduce((sum, tx) => sum + (tx.items || []).reduce((qty, item) => qty + Number(item.qty || 0), 0), 0);
  const revenue = sumBy(selectedTx, "total");
  const selectedDateText = formatDate(dateFromKey(historyDate), { day: "numeric", month: "long", year: "numeric" });
  return `${pageHeading("Riwayat transaksi", "Telusuri transaksi kasir berdasarkan tanggal.", `<input type="date" id="history-date" value="${historyDate}" aria-label="Pilih tanggal transaksi">`)}
    <section class="stats-grid">${statCard("Penjualan tanggal ini", money(revenue), "↗", `${integer(selectedTx.length)} transaksi selesai`)}${statCard("Jumlah transaksi", integer(historyTx.length), "▣", "Termasuk transaksi dibatalkan")}${statCard("Unit terjual", integer(totalUnits), "＋", "Setelah dikurangi transaksi batal")}${statCard("Tanggal laporan", selectedDateText, "◷", "Gunakan tanggal di kanan atas")}</section>
    <section class="panel">${panelHeader("Transaksi pada tanggal ini", `${integer(historyView.filtered.length)} dari ${integer(historyTx.length)} transaksi cocok`)}${historyView.searchHtml}${renderTransactionTable(historyView.visible, true)}${historyView.paginationHtml}${selectedTx.length ? `<div style="margin-top:13px;display:flex;justify-content:flex-end"><strong>Total penjualan: ${money(revenue)}</strong></div>` : ""}</section>`;
}

function renderCashierHistoryPage() {
  const filteredAll = store.transactions.filter(tx => dayKeyFromTimestamp(tx.createdAt) === historyDate);
  const filtered = filteredAll.filter(tx => tx.status !== "cancelled");
  const historyView = buildHistoryTableView(filteredAll);
  return `${pageHeading("Riwayat transaksi", "Cari transaksi kasir berdasarkan tanggal.", `<input type="date" id="history-date" value="${historyDate}">`)}<section class="stats-grid">${statCard("Total transaksi", integer(filtered.length), "▣", formatDate(dateFromKey(historyDate)))}${statCard("Total penjualan", money(sumBy(filtered,"total")), "↗", "Nilai transaksi pada tanggal terpilih")}</section><section class="panel">${panelHeader("Daftar transaksi", `Transaksi tanggal ${formatDate(dateFromKey(historyDate))} · ${integer(historyView.filtered.length)} hasil`)}${historyView.searchHtml}${renderTransactionTable(historyView.visible, true)}${historyView.paginationHtml}<div class="helper-text">Transaksi yang dibatalkan tetap terlihat di riwayat. Stok item otomatis dikembalikan ke POS dan penjualan yang batal tidak dihitung dalam total penjualan. Riwayat transaksi tidak dapat dihapus melalui akun kasir.</div></section>`;
}

function filteredPosTransactions() {
  const queryText = posTransactionSearchQuery.trim().toLowerCase();
  const todayKey = jakartaDateKey(new Date());
  const source = queryText ? store.transactions : store.transactions.filter(tx => dayKeyFromTimestamp(tx.createdAt) === todayKey).slice(0, 5);
  return sortNewest(source.filter(tx => {
    if (!queryText) return true;
    const itemFields = (tx.items || []).flatMap(item => [item.name, item.partnerName, item.partnerId]);
    const fields = [tx.transactionCode, tx.id, tx.cashierName, tx.partnerName, ...itemFields];
    return fields.some(value => String(value || "").toLowerCase().includes(queryText));
  }));
}

function renderPosPage() {
  const availableMenus = store.menus.filter(menu => menu.active !== false && menu.deleted !== true);
  const cartItems = [...cart.values()];
  const total = cartItems.reduce((sum, row) => sum + row.price * row.qty, 0);
  const transactionRows = filteredPosTransactions();
  const transactionSubtitle = posTransactionSearchQuery.trim()
    ? `${integer(transactionRows.length)} transaksi cocok dengan pencarian`
    : "Lima transaksi terbaru hari ini · ketik untuk mencari riwayat lainnya";
  return `${pageHeading("POS Kasir", "", `<span class="status success">● Sistem siap</span>`)}
    <div class="pos-layout"><section class="panel">${panelHeader("Daftar menu", `${integer(availableMenus.length)} menu aktif`, `<span class="muted" style="font-size:10px">Klik menu untuk menambahkan</span>`)}
      <div class="pos-searchbar"><input id="pos-menu-search" type="search" value="${escapeHtml(posSearchQuery)}" placeholder="Cari nama menu atau scan QR/barcode..." autocomplete="off" aria-label="Cari atau scan menu"></div>
      <div id="pos-menu-results"></div><div id="pos-menu-pagination" class="pos-pagination"></div>
    </section><aside class="panel cart-panel">${panelHeader("Pesanan", `${cartItems.length} jenis menu dalam keranjang`)}<div class="cart-items">${cartItems.length ? cartItems.map(item => `<div class="cart-item"><div><div class="cart-item-name">${escapeHtml(item.name)}</div><div class="cart-item-price">${money(item.price)} / item</div></div><div class="qty-control"><button data-cart-dec="${item.menuId}" aria-label="Kurangi">−</button><strong>${item.qty}</strong><button data-cart-inc="${item.menuId}" aria-label="Tambah">＋</button></div></div>`).join("") : `<div class="cart-empty">Keranjang masih kosong.<br>Pilih menu di sebelah kiri.</div>`}</div><div class="cart-total"><span>Total pembayaran</span><strong>${money(total)}</strong></div><button class="btn btn-primary" id="checkout-btn" ${cartItems.length ? "" : "disabled"}>Bayar</button><button class="btn btn-light" id="clear-cart-btn" ${cartItems.length ? "" : "disabled"}>Kosongkan keranjang</button></aside></div>
    <section class="panel" style="margin-top:15px">${panelHeader("Pencarian transaksi POS", transactionSubtitle)}<div class="table-toolbar"><input id="pos-transaction-search" type="search" value="${escapeHtml(posTransactionSearchQuery)}" placeholder="Cari nama menu, kode transaksi, nama mitra, atau kasir..." aria-label="Cari transaksi berdasarkan menu, kode transaksi, mitra, atau kasir"></div><div id="pos-transaction-results">${renderTransactionTable(transactionRows, true)}</div></section>`;
}
function filteredPosMenus() {
  const queryText = posSearchQuery.trim().toLowerCase();
  return store.menus.filter(menu => menu.active !== false && menu.deleted !== true).filter(menu => !queryText ||
    [menu.name, menu.partnerName, menuBarcode(menu), menuQrPayload(menu), menu.barcode].some(value => String(value || "").toLowerCase().includes(queryText)))
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base", numeric: true }));
}

function drawPosMenuResults() {
  const resultRoot = $("#pos-menu-results");
  const pageRoot = $("#pos-menu-pagination");
  if (!resultRoot || !pageRoot) return;
  const filtered = filteredPosMenus();
  const totalPages = Math.max(1, Math.ceil(filtered.length / posPageSize));
  posCurrentPage = Math.min(Math.max(1, posCurrentPage), totalPages);
  const start = (posCurrentPage - 1) * posPageSize;
  const current = filtered.slice(start, start + posPageSize);
  resultRoot.innerHTML = current.length ? `<div class="menu-grid">${current.map(menu => { const availableStock = menuStockForDate(menu); return `<button class="menu-tile" data-add-menu="${menu.id}" ${availableStock < 1 ? "disabled" : ""}><div class="menu-tile-top"><span>Produk</span><span>${availableStock < 1 ? "Habis" : `Stok ${integer(availableStock)}`}</span></div><h3>${escapeHtml(menu.name)}</h3><div class="price">${money(menu.price)}</div><div class="stock-mini">${escapeHtml(menu.partnerName || "KALAP")}</div></button>`; }).join("")}</div>` : `<div class="cart-empty">${posSearchQuery ? "Menu tidak ditemukan. Periksa nama atau barcode." : "Belum ada menu aktif. Hubungi Admin untuk menambahkan menu."}</div>`;
  const pageNumbers = totalPages <= 7 ? Array.from({length: totalPages}, (_, i) => i + 1) : [...new Set([1, Math.max(2,posCurrentPage-1), posCurrentPage, Math.min(totalPages-1,posCurrentPage+1), totalPages])].sort((a,b)=>a-b);
  const numberedButtons = pageNumbers.map((page,index)=>`${index && page-pageNumbers[index-1]>1?'<span class="page-ellipsis">…</span>':''}<button type="button" class="${page===posCurrentPage?'active-page':''}" data-pos-page-number="${page}" aria-current="${page===posCurrentPage?'page':'false'}">${page}</button>`).join("");
  pageRoot.innerHTML = `<span class="muted">${filtered.length ? `Menampilkan ${start + 1}–${Math.min(start + posPageSize, filtered.length)} dari ${filtered.length} menu` : "0 menu ditemukan"}</span><div class="page-buttons"><button type="button" data-pos-page="prev" ${posCurrentPage <= 1 ? "disabled" : ""} aria-label="Sebelumnya" title="Sebelumnya">‹</button>${numberedButtons}<button type="button" data-pos-page="next" ${posCurrentPage >= totalPages ? "disabled" : ""} aria-label="Berikutnya" title="Berikutnya">›</button></div>`;
  $$('[data-add-menu]', resultRoot).forEach(button => button.addEventListener("click", () => addToCart(button.dataset.addMenu)));
  pageRoot.querySelector('[data-pos-page="prev"]')?.addEventListener("click", () => { posCurrentPage -= 1; drawPosMenuResults(); });
  pageRoot.querySelector('[data-pos-page="next"]')?.addEventListener("click", () => { posCurrentPage += 1; drawPosMenuResults(); });
  $$('[data-pos-page-number]', pageRoot).forEach(button => button.addEventListener("click", () => { posCurrentPage = Number(button.dataset.posPageNumber); drawPosMenuResults(); }));
}

function initPosMenuSearch() {
  const input = $("#pos-menu-search");
  if (!input) return;
  input.value = posSearchQuery;
  drawPosMenuResults();
  input.addEventListener("input", () => { posSearchQuery = input.value; posCurrentPage = 1; drawPosMenuResults(); });
  input.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const value = input.value.trim().toLowerCase();
    if (!value) return;
    const active = store.menus.filter(menu => menu.active !== false && menu.deleted !== true);
    const exact = active.find(menu => [menuBarcode(menu), menuQrPayload(menu), menu.barcode].some(code => String(code || "").toLowerCase() === value));
    const matches = exact ? [exact] : filteredPosMenus();
    if (matches.length === 1) {
      const menu = matches[0];
      posSearchQuery = "";
      if (menuStockForDate(menu) < 1) {
        input.value = ""; posCurrentPage = 1; drawPosMenuResults(); input.focus();
        toast(`STOK HABIS · ${menu.name}`, "error");
      } else addToCart(menu.id, true);
    } else if (matches.length > 1) {
      toast("Ditemukan beberapa menu. Pilih menu yang sesuai dari daftar.");
      drawPosMenuResults();
    } else {
      posSearchQuery = ""; input.value = ""; posCurrentPage = 1; drawPosMenuResults(); input.focus();
      toast("Barcode atau nama menu tidak ditemukan.", "error");
    }
  });
}

function reconcileCart() {
  for (const [id, row] of cart.entries()) {
    const menu = store.menus.find(item => item.id === id);
    if (!menu || menu.active === false) cart.delete(id);
    else if (row.qty > menuStockForDate(menu)) row.qty = menuStockForDate(menu);
    if (cart.get(id)?.qty < 1) cart.delete(id);
  }
}

function renderNewMenuPage() {
  const partners = store.partners.filter(partner => partner.active !== false)
    .slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  const activeBranches = branches.filter(branch => branch.active !== false)
    .slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base" }));
  const dataReady = branchesLoaded && partnersLoaded;
  const formReady = dataReady && activeBranches.length > 0 && partners.length > 0;
  const emptyMessage = !dataReady
    ? "Sedang memuat daftar cabang dan mitra..."
    : !activeBranches.length
      ? "Belum ada cabang aktif. Tambahkan cabang terlebih dahulu."
      : "Belum ada mitra aktif. Tambahkan mitra terlebih dahulu melalui menu Manajemen Mitra.";
  return `${pageHeading("Menu baru", "Daftarkan menu yang tersedia di KALAP.")}
    <section class="panel new-menu-panel">
      ${panelHeader("Daftarkan menu", "Pilih cabang dan mitra, masukkan nama menu dan harga jual.")}
      ${formReady ? `<form id="new-menu-page-form" class="new-menu-form">
        <div class="form-field"><label for="new-menu-branch-select">Cabang tujuan</label>
          <select name="branchId" id="new-menu-branch-select" required>
            <option value="">Pilih cabang</option>
            ${activeBranches.map(branch => `<option value="${escapeHtml(branch.id)}">${escapeHtml(branch.name || "Cabang tanpa nama")}</option>`).join("")}
          </select>
        </div>
        <div class="form-field"><label for="new-menu-partner-select">Nama mitra</label>
          <input type="search" name="partnerNameInput" id="new-menu-partner-select" list="new-menu-partner-options" placeholder="Ketik atau pilih nama mitra" autocomplete="off" required>
          <datalist id="new-menu-partner-options">${partners.map(partner => `<option value="${escapeHtml(partner.name)}"></option>`).join("")}</datalist>
        </div>
        <div class="form-field"><label>Nama menu</label><input name="name" required maxlength="80" placeholder="Contoh: Nasi ayam sambal"></div>
        <div class="form-field"><label>Harga jual (Rp)</label><input name="price" type="text" inputmode="numeric" data-money-input required placeholder="15.000"></div>
        <div class="form-actions"><button type="submit" class="btn btn-primary">Simpan</button></div>
      </form>` : `<div class="table-empty">${emptyMessage}</div>`}
    </section>`;
}

function renderStockPage() {
  const catalogOnly = profile.role === "superadmin";
  const allMenus = store.menus.filter(menu => menu.deleted !== true).slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  const activeMenus = allMenus.filter(menu => menu.active !== false);
  const q = menuListSearchQuery.trim().toLowerCase();
  const filteredMenus = allMenus.filter(menu => {
    const text = `${menu.name || ""} ${menu.partnerName || ""} ${menuBarcode(menu)} ${menuQrPayload(menu)}`.toLowerCase();
    const status = menu.active === false ? "inactive" : "active";
    return (!q || text.includes(q)) && (menuStatusFilter === "all" || menuStatusFilter === status);
  });
  const pages = Math.max(1, Math.ceil(filteredMenus.length / directoryPageSize));
  menuListCurrentPage = Math.min(menuListCurrentPage, pages);
  const visibleMenus = filteredMenus.slice((menuListCurrentPage - 1) * directoryPageSize, menuListCurrentPage * directoryPageSize);
  const stats = `<section class="stats-grid">${statCard("Total seluruh menu", integer(allMenus.length), "▤", "Semua menu terdaftar")}${statCard("Menu aktif", integer(activeMenus.length), "✓", "Menu yang dapat dijual di POS")}${!catalogOnly ? statCard("Total stok tersedia hari ini", integer(activeMenus.reduce((sum, menu) => sum + menuStockForDate(menu), 0)), "▣", "Akumulasi stok aktif saat ini") : ""}</section>`;
  const stockColumn = catalogOnly ? "" : "<th>Stok</th>";
  const stockCell = menu => catalogOnly ? "" : `<td><strong>${integer(menuStockForDate(menu))}</strong></td>`;
  const emptyColspan = catalogOnly ? (profile.role === "superadmin" ? 6 : 5) : (profile.role === "superadmin" ? 7 : 6);
  return `${pageHeading(catalogOnly ? "Menu & persediaan" : "Pemantauan stok", catalogOnly ? "Kelola daftar menu, mitra, harga, dan status menu KALAP." : "Pantau daftar menu dan ketersediaan stok hari ini.")}
    ${stats}
    <section class="panel">
      ${panelHeader("Semua menu KALAP", `${integer(filteredMenus.length)} dari ${integer(allMenus.length)} menu`, `<div class="menu-export-actions">${catalogOnly ? '<button class="btn btn-light" data-export-menus>Ekspor Menu Aktif (CSV)</button><button class="btn btn-primary" data-export-today-menus-pdf>Ekspor Menu Tersedia Hari Ini (PDF)</button><button class="btn btn-primary" data-export-active-menus-pdf>Ekspor Menu Aktif (PDF)</button><button class="btn btn-danger" data-export-inactive-menus-pdf>Ekspor Menu Nonaktif (PDF)</button>' : '<button class="btn btn-light" data-export-menus>Ekspor Menu Aktif (CSV)</button>'}</div>`)}
      <div class="table-toolbar"><input id="menu-search" type="search" value="${escapeHtml(menuListSearchQuery)}" placeholder="Cari nama menu, mitra, atau ID QR..."><select id="menu-status-filter"><option value="all" ${menuStatusFilter === "all" ? "selected" : ""}>Semua status</option><option value="active" ${menuStatusFilter === "active" ? "selected" : ""}>Aktif</option><option value="inactive" ${menuStatusFilter === "inactive" ? "selected" : ""}>Nonaktif</option></select></div>
      <div class="table-wrap"><table id="all-menu-table"><thead><tr><th>Nama menu</th><th>Mitra</th><th>Harga jual</th>${stockColumn}<th>ID QR</th><th>Status</th>${profile.role === "superadmin" ? "<th>Aksi</th>" : ""}</tr></thead><tbody>${visibleMenus.length ? visibleMenus.map(menu => `<tr data-menu-row><td><strong>${escapeHtml(menu.name)}</strong></td><td>${escapeHtml(menu.partnerName || "—")}</td><td>${money(menu.price)}</td>${stockCell(menu)}<td><code>${escapeHtml(menuQrPayload(menu))}</code></td><td><span class="status ${menu.active !== false ? "success" : "inactive"}">${menu.active !== false ? "Aktif" : "Nonaktif"}</span></td>${profile.role === "superadmin" ? `<td><div class="account-actions"><button class="action-link" data-edit-menu="${menu.id}">Edit</button><button class="action-link danger-link" data-delete-menu="${menu.id}">Hapus</button></div></td>` : ""}</tr>`).join("") : `<tr><td colspan="${emptyColspan}" class="table-empty">Tidak ada menu yang cocok dengan pencarian.</td></tr>`}</tbody></table></div>
      <div class="pagination-row"><span class="helper-text">Halaman ${menuListCurrentPage} dari ${pages} · ${integer(filteredMenus.length)} menu</span><div class="page-buttons"><button type="button" data-menu-list-page="prev" ${menuListCurrentPage <= 1 ? "disabled" : ""} aria-label="Sebelumnya" title="Sebelumnya">‹</button><button type="button" data-menu-list-page="next" ${menuListCurrentPage >= pages ? "disabled" : ""} aria-label="Berikutnya" title="Berikutnya">›</button></div></div>
    </section>`;
}


function renderPartnersPage() {
  const q = partnerListSearchQuery.trim().toLowerCase();
  const activePartners = store.partners.filter(partner => partner.active !== false);
  const filtered = activePartners.filter(partner => !q || String(partner.name||"").toLowerCase().includes(q));
  const pages = Math.max(1, Math.ceil(filtered.length / directoryPageSize));
  partnerListCurrentPage = Math.min(partnerListCurrentPage, pages);
  const visible = filtered.slice((partnerListCurrentPage-1)*directoryPageSize, partnerListCurrentPage*directoryPageSize);
  return `${pageHeading("Manajemen mitra", "", `<button class="btn btn-primary" data-open-modal="partner">＋ Tambah mitra</button>`)}
    <section class="panel">${panelHeader("Daftar mitra", `${integer(filtered.length)} dari ${integer(activePartners.length)} mitra aktif`)}
      <div class="table-toolbar"><input id="partner-directory-search" type="search" value="${escapeHtml(partnerListSearchQuery)}" placeholder="Cari nama mitra..."></div>
      <div class="product-card-grid">${visible.length ? visible.map(partner=>{
        const approvedToday = store.partnerManagementTodayMovements
          .filter(movement => movement.partnerId === partner.id && movement.type === "in"
            && movement.source === "partner_request" && movement.voided !== true && movement.hiddenFromDaily !== true)
          .reduce((sum, movement) => sum + Number(movement.editedQty || movement.qty || 0), 0);
        return `<article class="product-card"><h3>${escapeHtml(partner.name)}</h3><div class="product-meta">${integer(store.menus.filter(menu=>menu.partnerId===partner.id && menu.deleted!==true).length)} menu · Bergabung ${formatDate(partner.createdAt)}</div><div class="transfer-bank">${escapeHtml(partner.bankName||"Bank belum diisi")} · ${escapeHtml(partner.accountNumber||"—")}<br>${escapeHtml(partner.accountHolder||"")}</div><div class="product-quantity">${integer(approvedToday)}</div><div class="product-meta">Stok disetujui hari ini · <span class="status ${partner.active===false?"inactive":"success"}">${partner.active===false?"Nonaktif":"Aktif"}</span></div><div class="account-actions" style="margin-top:10px"><button type="button" class="action-link" data-edit-partner="${partner.id}">Edit rekening</button><button type="button" class="action-link danger" data-delete-partner="${partner.id}">Hapus mitra</button></div></article>`;
      }).join("") : `<div class="table-empty">Tidak ada mitra yang cocok dengan pencarian.</div>`}</div>
      <div class="pagination-row"><span class="helper-text">Halaman ${partnerListCurrentPage} dari ${pages}</span><div class="page-buttons"><button type="button" data-partner-list-page="prev" ${partnerListCurrentPage<=1?"disabled":""} aria-label="Sebelumnya" title="Sebelumnya">‹</button><button type="button" data-partner-list-page="next" ${partnerListCurrentPage>=pages?"disabled":""} aria-label="Berikutnya" title="Berikutnya">›</button></div></div>
    </section>`;
}


function renderAccountsPage() {
  const lastChanged = user => user.passwordChangedAt
    ? `${formatDate(user.passwordChangedAt)} · ${formatTime(user.passwordChangedAt)}<div class="account-log-time">Diubah oleh ${escapeHtml(user.passwordChangedByName || user.displayName || "Pengguna")}</div>`
    : "Belum ada catatan";
  const q = accountsSearchQuery.trim().toLowerCase();
  const filteredUsers = store.users.filter(user => {
    const searchable = [
      user.displayName, user.name, user.email, user.role, user.branchName,
      ROLE_LABELS[user.role], user.active === false ? "nonaktif" : "aktif"
    ].filter(Boolean).join(" ").toLowerCase();
    return !q || searchable.includes(q);
  });
  const pages = Math.max(1, Math.ceil(filteredUsers.length / accountsPageSize));
  accountsCurrentPage = Math.min(Math.max(1, accountsCurrentPage), pages);
  const start = (accountsCurrentPage - 1) * accountsPageSize;
  const visibleUsers = filteredUsers.slice(start, start + accountsPageSize);
  const rows = visibleUsers.map(user => `<tr>
    <td><strong>${escapeHtml(user.displayName || user.name || "—")}</strong><div class="account-log-time">${escapeHtml(user.email || "")}</div></td>
    <td><span class="status neutral">${ROLE_LABELS[user.role] || escapeHtml(user.role)}</span></td>
    <td>${["spv", "cashier"].includes(user.role) ? `<span class="account-log-time">${escapeHtml(user.branchName || branches.find(branch => branch.id === user.branchId)?.name || user.branchId || "Belum ditempatkan")}</span>` : `<span class="muted">—</span>`}</td>
    <td><span class="account-log-time">${lastChanged(user)}</span></td>
    <td><span class="status ${user.active === false ? "inactive" : "success"}">${user.active === false ? "Nonaktif" : "Aktif"}</span></td>
    <td><div class="account-actions"><button class="action-link" data-edit-user-name="${user.id}" ${user.role === "superadmin" ? "disabled" : ""}>Edit nama</button>
      ${["spv", "cashier"].includes(user.role) ? `<button class="action-link" data-reset-user="${user.id}">Kirim reset sandi</button>` : ""}
      ${user.role !== "superadmin" ? `<button type="button" class="action-link danger" data-toggle-user="${user.id}" data-next-active="${user.active === false ? "true" : "false"}">${user.active === false ? "Aktifkan" : "Nonaktifkan"}</button><button type="button" class="action-link danger" data-delete-user="${user.id}">Hapus akun</button>` : `<span class="muted">Akun utama</span>`}</div></td>
  </tr>`).join("");
  const pageNumbers = pages <= 7
    ? Array.from({ length: pages }, (_, index) => index + 1)
    : [...new Set([1, Math.max(2, accountsCurrentPage - 1), accountsCurrentPage, Math.min(pages - 1, accountsCurrentPage + 1), pages])].sort((a, b) => a - b);
  const numberedButtons = pageNumbers.map((page, index) => `${index && page - pageNumbers[index - 1] > 1 ? '<span class="page-ellipsis">…</span>' : ""}<button type="button" class="${page === accountsCurrentPage ? "active-page" : ""}" data-account-page-number="${page}" aria-current="${page === accountsCurrentPage ? "page" : "false"}">${page}</button>`).join("");
  const showing = filteredUsers.length
    ? `Menampilkan ${start + 1}–${Math.min(start + accountsPageSize, filteredUsers.length)} dari ${integer(filteredUsers.length)} akun`
    : "0 akun ditemukan";
  const branchOptions = branches.map(branch => `<option value="${escapeHtml(branch.id)}">${escapeHtml(branch.name)}</option>`).join("");
  return `${pageHeading("Akun pengguna", "Buat akun dan kelola akses staf. Setiap SPV/Kasir ditempatkan pada satu cabang.", `<span class="status neutral">${integer(store.users.length)} akun</span>`)}
    <div class="content-grid"><section class="panel">${panelHeader("Buat akun baru", "Akun dibuat oleh Admin melalui Firebase Authentication")}<form id="create-user-form"><div class="form-field"><label>Nama lengkap</label><input name="displayName" maxlength="80" required placeholder="Nama pengguna"></div><div class="form-field"><label>Email login</label><input name="email" type="email" required placeholder="nama@email.com"></div><div class="form-field"><label>Kata sandi awal</label><div class="password-wrap"><input id="managed-user-password" name="password" type="password" minlength="8" required placeholder="Minimal 8 karakter"><button type="button" class="password-toggle" data-password-toggle="managed-user-password" data-password-toggle-text="true" aria-controls="managed-user-password" aria-label="Tampilkan kata sandi" aria-pressed="false">Lihat</button></div><div class="helper-text">Gunakan minimal 8 karakter. Firebase Authentication tidak menerima sandi 4 karakter; batas minimum resminya 6 karakter.</div></div><div class="form-field"><label>Role akun</label><select name="role" id="managed-user-role" required><option value="spv">SPV</option><option value="cashier">Kasir</option></select></div><div class="form-field"><label>Penempatan cabang</label><select name="branchId" required ${branches.length ? "" : "disabled"}><option value="">${branches.length ? "Pilih cabang" : "Cabang sedang dimuat…"}</option>${branchOptions}</select></div><div class="form-actions"><button class="btn btn-primary" type="submit" ${branches.length ? "" : "disabled"}>Buat akun</button></div></form></section>
    <section class="panel">${panelHeader("Hak akses tiap role", "Ringkasan pembagian kewenangan")}<div class="summary-list"><div class="summary-row"><span><strong>Superadmin pusat</strong></span><span>Pemantauan seluruh cabang</span></div><div class="summary-row"><span><strong>SPV</strong></span><span>Operasional cabang yang ditetapkan</span></div><div class="summary-row"><span><strong>Kasir</strong></span><span>POS & riwayat transaksi cabang</span></div><div class="summary-divider"></div><div class="helper-text">Akun Mitra tetap dikelola melalui menu Manajemen Mitra. Pemisahan data Mitra akan dibahas pada tahap berikutnya.</div></div></section></div>
    <section class="panel">${panelHeader("Akun terdaftar", `${integer(filteredUsers.length)} dari ${integer(store.users.length)} akun`)}<div class="table-toolbar"><input id="accounts-search" type="search" value="${escapeHtml(accountsSearchQuery)}" placeholder="Cari nama, email, role, atau cabang akun..." aria-label="Cari akun pengguna"></div><div class="table-wrap"><table><thead><tr><th>Nama / email</th><th>Role</th><th>Cabang</th><th>Terakhir ubah sandi</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows || `<tr><td colspan="6" class="table-empty">${q ? "Tidak ada akun yang cocok dengan pencarian." : "Belum ada akun lain."}</td></tr>`}</tbody></table></div><div class="pagination-row"><span class="helper-text">${showing} · Halaman ${accountsCurrentPage} dari ${pages} · 7 akun per halaman</span><div class="page-buttons"><button type="button" data-account-page="prev" ${accountsCurrentPage <= 1 ? "disabled" : ""} aria-label="Halaman sebelumnya" title="Sebelumnya">‹</button>${numberedButtons}<button type="button" data-account-page="next" ${accountsCurrentPage >= pages ? "disabled" : ""} aria-label="Halaman berikutnya" title="Berikutnya">›</button></div></div><div class="profile-security-note" style="margin-top:13px"><strong>Catatan keamanan:</strong> Password asli tidak dapat dibaca Admin. Gunakan reset sandi atau minta staf mengganti sandi melalui Profil Saya. Penghapusan akun Mitra tetap mengikuti mekanisme yang sudah tersedia.</div></section>`;
}

function renderProfilePage() {
  const name = profile.displayName || profile.name || currentUser.email || "";
  return `${pageHeading("Profil saya", "Ubah nama tampilan atau kata sandi login untuk akun ini.")}
    <div class="content-grid"><section class="panel">${panelHeader("Informasi akun", "Email login tidak dapat diubah dari halaman ini.")}
      <form id="profile-form"><div class="form-field"><label>Nama tampilan</label><input name="displayName" required maxlength="80" value="${escapeHtml(name)}"></div><div class="form-field"><label>Email login</label><input value="${escapeHtml(currentUser.email || profile.email || "")}" disabled></div><div class="form-field"><label>Kata sandi saat ini</label><div class="password-wrap"><input id="profile-current-password" name="currentPassword" type="password" autocomplete="current-password" placeholder="Wajib diisi jika mengganti kata sandi"><button type="button" class="password-toggle" data-password-toggle="profile-current-password" data-password-toggle-text="true" aria-controls="profile-current-password" aria-label="Tampilkan kata sandi" aria-pressed="false">Lihat</button></div></div><div class="form-field"><label>Kata sandi baru</label><div class="password-wrap"><input id="profile-new-password" name="newPassword" type="password" minlength="8" autocomplete="new-password" placeholder="Kosongkan jika hanya mengganti nama"><button type="button" class="password-toggle" data-password-toggle="profile-new-password" data-password-toggle-text="true" aria-controls="profile-new-password" aria-label="Tampilkan kata sandi" aria-pressed="false">Lihat</button></div></div><div class="form-field"><label>Ulangi kata sandi baru</label><div class="password-wrap"><input id="profile-confirm-password" name="confirmPassword" type="password" minlength="8" autocomplete="new-password" placeholder="Ulangi kata sandi baru"><button type="button" class="password-toggle" data-password-toggle="profile-confirm-password" data-password-toggle-text="true" aria-controls="profile-confirm-password" aria-label="Tampilkan kata sandi" aria-pressed="false">Lihat</button></div></div><div class="form-actions"><button class="btn btn-primary" type="submit">Simpan perubahan</button></div></form>
    </section><section class="panel">${panelHeader("Keamanan akun", "Informasi perubahan kredensial")}
      <div class="summary-list"><div class="summary-row"><span>Email login</span><strong>${escapeHtml(currentUser.email || "—")}</strong></div><div class="summary-row"><span>Role</span><strong>${ROLE_LABELS[profile.role]}</strong></div><div class="summary-row"><span>Perubahan sandi terakhir</span><strong>${profile.passwordChangedAt ? `${formatDate(profile.passwordChangedAt)} ${formatTime(profile.passwordChangedAt)}` : "Belum tercatat"}</strong></div></div>
      <div class="profile-security-note" style="margin-top:14px">Password tidak ditampilkan atau disimpan sebagai teks biasa. Setelah berhasil mengganti password, Admin dapat melihat nama akun dan waktu perubahan sandi di menu Akun Pengguna.</div>
    </section></div>
    ${profile.role === "superadmin" && !effectiveBranchId() ? `<section class="panel" style="margin-top:15px;border:1px solid #f0c7c7"><div class="panel-header"><div><h3 class="panel-title">Zona berbahaya</h3><div class="panel-subtitle">Reset seluruh sistem menghapus data operasional sesuai mekanisme reset yang sudah tersedia. Data master menu dan mitra tetap dipertahankan.</div></div><button type="button" class="btn btn-danger" id="reset-entire-system">Reset seluruh sistem</button></div></section>` : ""}`;
}

function financeRangeControls() {
  return `<div class="date-range-control finance-range-control"><label>Dari tanggal<input type="date" id="finance-from" value="${financeFromDate}"></label><label>Sampai tanggal<input type="date" id="finance-to" value="${financeToDate}"></label><button class="btn btn-primary" id="apply-finance-range" type="button">Terapkan</button></div>`;
}
function financeChartRangeControls() {
  return `<div class="date-range-control finance-range-control"><label>Dari tanggal<input type="date" id="finance-chart-from" value="${financeChartFromDate}"></label><label>Sampai tanggal<input type="date" id="finance-chart-to" value="${financeChartToDate}"></label><button class="btn btn-primary" id="apply-finance-chart-range" type="button">Terapkan grafik</button></div>`;
}

function renderMonthlyBookSection() {
  if (profile?.role === "superadmin" && selectedBranchId) return "";
  const monthKey = financeBookMonth || jakartaMonthKey(new Date());
  const monthLabel = new Intl.DateTimeFormat("id-ID", {
    month: "long", year: "numeric", timeZone: "Asia/Jakarta"
  }).format(dateFromKey(`${monthKey}-01`));
  const editing = manualCashBookEditingId
    ? manualCashBookEntries.find(row => row.id === manualCashBookEditingId) || null
    : null;
  const monthRangeValue = monthRange(monthKey);
  const monthEnd = jakartaDateKey(new Date(monthRangeValue.end.getTime() - 86400000));
  const defaultDate = manualCashBookFormDate?.startsWith(`${monthKey}-`)
    ? manualCashBookFormDate
    : (monthKey === jakartaMonthKey(new Date()) ? jakartaDateKey(new Date()) : `${monthKey}-01`);
  const formDate = editing?.dateKey || defaultDate;
  const formTitle = editing?.title || manualCashBookTitle(formDate);
  const canManage = profile?.role === "superadmin" && Boolean(effectiveBranchId());
  const rows = manualCashBookEntries;
  const totalIncome = rows.reduce((sum, row) => sum + Number(row.income || 0), 0);
  const totalExpense = rows.reduce((sum, row) => sum + Number(row.expense || 0), 0);
  const totalPlus = rows.reduce((sum, row) => sum + (row.differenceSign === "minus" ? 0 : Number(row.differenceAmount || 0)), 0);
  const totalMinus = rows.reduce((sum, row) => sum + (row.differenceSign === "minus" ? Number(row.differenceAmount || 0) : 0), 0);
  const latestBalance = rows.length ? Number(rows[0].totalBalance || 0) : 0;
  const summaryCards = `
    <div class="manual-cash-book-summary">
      <article><small>Total pemasukan</small><strong>${money(totalIncome)}</strong></article>
      <article><small>Total pengeluaran</small><strong>${money(totalExpense)}</strong></article>
      <article class="difference-positive"><small>Total selisih Plus (+)</small><strong>${money(totalPlus)}</strong></article>
      <article class="difference-negative"><small>Total selisih Minus (−)</small><strong>${money(totalMinus)}</strong></article>
      <article><small>Selisih bersih</small><strong>${money(totalPlus - totalMinus)}</strong></article>
      <article><small>Saldo terakhir</small><strong>${money(latestBalance)}</strong></article>
    </div>`;
  const formMarkup = canManage ? `
    <form id="manual-cash-book-form" class="manual-cash-book-form">
      <div class="manual-cash-book-form-heading">
        <div><strong>${editing ? "Ubah catatan pembukuan" : "Tambah catatan pembukuan"}</strong><span>Seluruh nominal diisi manual dan tidak mengambil angka dari transaksi POS.</span></div>
        ${editing ? `<button type="button" class="btn btn-light" id="cancel-manual-cash-book-edit">Batal ubah</button>` : ""}
      </div>
      <div class="manual-cash-book-fields">
        <label class="manual-cash-book-field field-wide">Judul berdasarkan tanggal dan bulan<input id="manual-cash-book-title" name="title" type="text" maxlength="120" value="${escapeHtml(formTitle)}" data-generated-title="${escapeHtml(manualCashBookTitle(formDate))}" required></label>
        <label class="manual-cash-book-field">Tanggal<input id="manual-cash-book-date" name="dateKey" type="date" min="${monthKey}-01" max="${monthEnd}" value="${escapeHtml(formDate)}" required></label>
        <label class="manual-cash-book-field field-wide">Keterangan<textarea id="manual-cash-book-description" name="description" rows="2" maxlength="500" placeholder="Contoh: Pembelian bahan, pemasukan tambahan, pembayaran sewa..." required>${escapeHtml(editing?.description || "")}</textarea></label>
        <label class="manual-cash-book-field">Pemasukan (Rp)<input name="income" type="text" inputmode="numeric" data-money-input placeholder="0" value="${editing ? escapeHtml(formatMoneyInput(editing.income || 0)) : ""}"></label>
        <label class="manual-cash-book-field">Pengeluaran (Rp)<input name="expense" type="text" inputmode="numeric" data-money-input placeholder="0" value="${editing ? escapeHtml(formatMoneyInput(editing.expense || 0)) : ""}"></label>
        <div class="manual-cash-book-field field-wide manual-cash-book-difference-field">
          <div class="manual-cash-book-difference-labels">
            <label for="manual-cash-book-difference-sign">Jenis selisih</label>
            <label for="manual-cash-book-difference-amount">Nominal selisih (Rp)</label>
          </div>
          <div class="manual-cash-book-difference">
            <select id="manual-cash-book-difference-sign" name="differenceSign" aria-label="Pilih jenis selisih" required>
              <option value="" disabled ${!editing ? "selected" : ""}>Pilih Plus/Minus</option>
              <option value="plus" ${editing?.differenceSign === "plus" ? "selected" : ""}>Plus (+)</option>
              <option value="minus" ${editing?.differenceSign === "minus" ? "selected" : ""}>Minus (−)</option>
            </select>
            <input id="manual-cash-book-difference-amount" name="differenceAmount" type="text" inputmode="numeric" data-money-input placeholder="Contoh: 50.000" value="${editing && Number(editing.differenceAmount || 0) > 0 ? escapeHtml(formatMoneyInput(editing.differenceAmount)) : ""}" required>
          </div>
          <small class="manual-cash-book-difference-help">Pilih Plus atau Minus, lalu masukkan nominalnya. Contoh: pilih Minus dan isi 50.000 untuk mencatat −Rp50.000.</small>
          <div id="manual-cash-book-difference-preview" class="manual-cash-book-difference-preview" aria-live="polite"></div>
        </div>
        <label class="manual-cash-book-field">Total saldo (Rp)<input name="totalBalance" type="text" inputmode="numeric" data-money-input placeholder="0" value="${editing ? escapeHtml(formatMoneyInput(editing.totalBalance || 0)) : ""}" required></label>
      </div>
      <div class="manual-cash-book-form-actions"><button type="submit" class="btn btn-primary">${editing ? "Simpan Perubahan" : "Simpan Catatan"}</button></div>
    </form>` : `<div class="monthly-book-note">${profile?.role === "superadmin" && !effectiveBranchId()
      ? "Pilih cabang dari menu Cabang untuk menambah, mengubah, atau menghapus catatan buku kas. Tampilan pusat hanya untuk pemantauan gabungan."
      : "Akun ini hanya dapat melihat catatan buku kas. Input, perubahan, dan penghapusan hanya tersedia untuk Superadmin pada workspace cabang."}</div>`;
  const tableRows = rows.map(row => {
    const sign = row.differenceSign === "minus" ? "−" : "+";
    const signLabel = row.differenceSign === "minus" ? "Minus" : "Plus";
    const differenceClass = row.differenceSign === "minus" ? "negative" : "positive";
    return `<tr>
      <td><strong>${escapeHtml(formatDate(dateFromKey(row.dateKey), { day: "numeric", month: "short", year: "numeric" }))}</strong><div class="manual-cash-book-row-title">${escapeHtml(row.title || manualCashBookTitle(row.dateKey))}</div></td>
      <td>${escapeHtml(row.description || "—")}</td>
      <td class="manual-cash-book-number">${money(row.income || 0)}</td>
      <td class="manual-cash-book-number">${money(row.expense || 0)}</td>
      <td class="manual-cash-book-number ${differenceClass}"><span class="manual-cash-book-difference-label">${signLabel} (${sign})</span><strong>${money(row.differenceAmount || 0)}</strong></td>
      <td class="manual-cash-book-number"><strong>${money(row.totalBalance || 0)}</strong></td>
      ${canManage ? `<td><div class="manual-cash-book-actions"><button type="button" class="action-link" data-edit-cash-book="${escapeHtml(row.id)}">Ubah</button><button type="button" class="action-link danger" data-delete-cash-book="${escapeHtml(row.id)}">Hapus</button></div></td>` : ""}
    </tr>`;
  }).join("");
  const tableMarkup = manualCashBookLoading
    ? `<div class="monthly-book-note">Memuat catatan manual bulan ${escapeHtml(monthLabel)}...</div>`
    : manualCashBookError && !rows.length
      ? `<div class="monthly-book-note">${escapeHtml(manualCashBookError)}</div>`
      : `<div class="table-wrap manual-cash-book-table-wrap"><table class="manual-cash-book-table"><thead><tr><th>Tanggal / judul</th><th>Keterangan</th><th>Pemasukan</th><th>Pengeluaran</th><th>Selisih (jenis dan nominal)</th><th>Total saldo</th>${canManage ? "<th>Aksi</th>" : ""}</tr></thead><tbody>${tableRows || `<tr><td colspan="${canManage ? 7 : 6}" class="table-empty">Belum ada catatan manual untuk bulan ${escapeHtml(monthLabel)}.</td></tr>`}</tbody></table></div>`;
  return `<section class="panel monthly-book-panel manual-cash-book-panel">
    ${panelHeader("Pembukuan Manual", "Isi jenis selisih (Plus/Minus) dan nominalnya secara terpisah agar nilai selisih terlihat jelas.", `<button type="button" class="btn btn-light" id="print-manual-cash-book-pdf">Cetak / Simpan PDF</button>`)}
    <div class="monthly-book-toolbar">
      <label for="finance-book-month">Bulan pembukuan<input type="month" id="finance-book-month" value="${escapeHtml(monthKey)}" max="${jakartaMonthKey(new Date())}"></label>
      <span class="manual-cash-book-month-title">PEMBUKUAN BULAN ${escapeHtml(monthLabel.toLocaleUpperCase("id-ID"))}</span>
    </div>
    ${summaryCards}
    ${formMarkup}
    ${manualCashBookError && rows.length ? `<div class="monthly-book-note">${escapeHtml(manualCashBookError)}</div>` : ""}
    <div class="manual-cash-book-records-heading"><strong>Catatan ${escapeHtml(monthLabel)}</strong><span>${integer(rows.length)} catatan</span></div>
    ${tableMarkup}
  </section>`;
}

function renderManualRevenueSection(fromKey, toKey) {
  if (profile?.role === "superadmin" && selectedBranchId) return "";
  const visibleRows = store.financeManualRevenue.filter(row =>
    String(row.dateKey || "") >= fromKey && String(row.dateKey || "") <= toKey
  );
  const today = jakartaDateKey(new Date());
  const defaultDate = today >= fromKey && today <= toKey ? today : fromKey;
  const totalOmzet = sumBy(visibleRows, "omzet");
  const totalPartnerTransfer = sumBy(visibleRows, "partnerTransfer");
  const totalKalapProfit = sumBy(visibleRows, "kalapProfit");
  const rowsMarkup = visibleRows.map(row => `<tr>
    <td><strong>${escapeHtml(formatDate(dateFromKey(row.dateKey), { day: "numeric", month: "short", year: "numeric" }))}</strong></td>
    <td class="manual-cash-book-number"><strong>${money(row.omzet || 0)}</strong></td>
    <td class="manual-cash-book-number">${money(row.partnerTransfer || 0)}</td>
    <td class="manual-cash-book-number">${money(row.kalapProfit || 0)}</td>
    <td>${escapeHtml(row.createdByName || "—")}</td>
  </tr>`).join("");
  const rowsTable = financeManualRevenueLoading
    ? `<div class="monthly-book-note">Memuat catatan omzet manual...</div>`
    : `<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Omzet</th><th>Transfer ke mitra</th><th>Keuntungan KALAP</th><th>Diinput oleh</th></tr></thead><tbody>${rowsMarkup || `<tr><td colspan="5" class="table-empty">Belum ada omzet manual pada rentang tanggal ini.</td></tr>`}</tbody></table></div>`;
  const formMarkup = profile?.role === "superadmin" && Boolean(effectiveBranchId()) ? `
    <form id="manual-revenue-form" class="manual-cash-book-form">
      <div class="manual-cash-book-form-heading"><div><strong>Input omzet manual</strong><span>Untuk penjualan yang dicatat di luar POS. Data tersimpan terpisah dan ikut dihitung pada laporan serta grafik.</span></div></div>
      <div class="manual-cash-book-fields">
        <label class="manual-cash-book-field">Tanggal penjualan<input type="date" name="dateKey" min="${escapeHtml(fromKey)}" max="${escapeHtml(toKey)}" value="${escapeHtml(defaultDate)}" required></label>
        <label class="manual-cash-book-field">Total omzet (Rp)<input name="omzet" type="text" inputmode="numeric" data-money-input placeholder="Contoh: 1.500.000" required></label>
        <label class="manual-cash-book-field">Transfer ke mitra (Rp)<input name="partnerTransfer" type="text" inputmode="numeric" data-money-input placeholder="Contoh: 1.200.000" required></label>
        <label class="manual-cash-book-field">Keuntungan KALAP (Rp)<input name="kalapProfit" type="text" inputmode="numeric" data-money-input placeholder="Contoh: 300.000" required></label>
      </div>
      <div class="manual-cash-book-form-actions"><button type="submit" class="btn btn-primary">Simpan omzet manual</button></div>
      <div class="helper-text">Tanggal input harus berada di dalam rentang laporan Keuangan yang sedang dipilih. Angka yang dimasukkan akan ditambahkan ke rekap; jangan masukkan penjualan yang sudah tercatat di POS agar tidak terhitung dua kali.</div>
    </form>` : `<div class="monthly-book-note">${profile?.role === "superadmin" && !effectiveBranchId()
      ? "Pilih cabang dari menu Cabang untuk mencatat omzet manual. Dashboard pusat menampilkan gabungan seluruh cabang."
      : "Pencatatan omzet manual hanya dapat dilakukan oleh Superadmin pada workspace cabang."}</div>`;
  return `<section class="panel" style="margin-bottom:15px">
    ${panelHeader("Pencatatan omzet manual", "Catat omzet, transfer mitra, dan keuntungan KALAP untuk penjualan di luar POS.")}
    ${formMarkup}
    <div class="manual-cash-book-summary">
      <article><small>Total omzet manual</small><strong>${money(totalOmzet)}</strong></article>
      <article><small>Total transfer mitra</small><strong>${money(totalPartnerTransfer)}</strong></article>
      <article><small>Total keuntungan KALAP</small><strong>${money(totalKalapProfit)}</strong></article>
    </div>
    <div class="manual-cash-book-records-heading"><strong>Riwayat input manual</strong><span>${integer(visibleRows.length)} catatan</span></div>
    ${rowsTable}
  </section>`;
}

async function saveManualRevenueEntry(event) {
  event.preventDefault();
  if (profile?.role !== "superadmin") return toast("Hanya Superadmin yang dapat mencatat omzet manual.", "error");
  if (selectedBranchId) return toast("Input omzet manual tidak tersedia pada tampilan Keuangan cabang. Halaman ini hanya menampilkan grafik.", "error");
  if (!effectiveBranchId()) return toast("Pilih cabang dari menu Cabang sebelum mencatat omzet manual.", "error");
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const data = Object.fromEntries(new FormData(form));
  const dateKey = String(data.dateKey || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return toast("Pilih tanggal penjualan yang valid.", "error");
  if (dateKey < financeFromDate || dateKey > financeToDate) {
    return toast("Tanggal input harus berada di dalam rentang laporan Keuangan yang sedang dipilih.", "error");
  }
  const omzet = parseMoneyInput(data.omzet);
  const partnerTransfer = parseMoneyInput(data.partnerTransfer);
  const kalapProfit = parseMoneyInput(data.kalapProfit);
  if (!Number.isSafeInteger(omzet) || omzet <= 0
    || !Number.isSafeInteger(partnerTransfer) || partnerTransfer < 0
    || !Number.isSafeInteger(kalapProfit) || kalapProfit < 0) {
    return toast("Periksa kembali nominal. Omzet harus lebih dari nol dan nominal lainnya tidak boleh negatif.", "error");
  }
  const actorName = profile.displayName || profile.name || currentUser?.email || "Superadmin";
  setBusy(button, true, "Menyimpan...");
  try {
    await addDoc(collection(db, "manualRevenueEntries"), {
      dateKey,
      monthKey: dateKey.slice(0, 7),
      omzet,
      partnerTransfer,
      kalapProfit,
      source: "manual",
      createdAt: serverTimestamp(),
      createdByUid: profile.uid,
      createdByName: actorName
    });
    toast("Omzet manual berhasil disimpan dan ditambahkan ke laporan Keuangan.", "success");
    form.reset();
    const dateInput = form.elements.namedItem("dateKey");
    if (dateInput) dateInput.value = dateKey;
  } catch (error) {
    console.error("Manual revenue save failed", error);
    toast(`Omzet manual gagal disimpan: ${friendlyError(error)}`, "error");
  } finally {
    setBusy(button, false);
  }
}

function renderFinancePage() {
  const fromKey = financeFromDate || jakartaDateKey(new Date());
  const toKey = financeToDate || fromKey;
  const chartFromKey = financeChartFromDate || dashboardFrom;
  const chartToKey = financeChartToDate || chartFromKey;
  const txs = store.financeTransactions.filter(row => row.status !== "cancelled"
    && dayKeyFromTimestamp(row.createdAt) >= fromKey && dayKeyFromTimestamp(row.createdAt) <= toKey);
  const manualRows = store.financeManualRevenue.filter(row =>
    String(row.dateKey || "") >= fromKey && String(row.dateKey || "") <= toKey);
  const manualOmzet = sumBy(manualRows, "omzet");
  const omzet = sumBy(txs, "total") + manualOmzet;
  const soldQty = txs.reduce((sum, tx) => sum + (tx.items || []).reduce((qty, item) => qty + Number(item.qty || 0), 0), 0);
  const allocation = summarizeRevenueAllocation(txs);
  const partnerCommission = allocation.partnerCommission + sumBy(manualRows, "kalapProfit");
  const partnerShare = allocation.partnerShare + sumBy(manualRows, "partnerTransfer");
  const menuKeys = new Set();
  for (const tx of txs) {
    for (const item of tx.items || []) menuKeys.add(String(item.menuId || item.name || "unknown"));
  }
  const fromText = formatDate(dateFromKey(fromKey), { day: "numeric", month: "long", year: "numeric" });
  const toText = formatDate(dateFromKey(toKey), { day: "numeric", month: "long", year: "numeric" });
  const dateText = fromKey === toKey ? fromText : `${fromText} sampai ${toText}`;
  const chartFromText = formatDate(dateFromKey(chartFromKey), { day: "numeric", month: "long", year: "numeric" });
  const chartToText = formatDate(dateFromKey(chartToKey), { day: "numeric", month: "long", year: "numeric" });
  const chartDateText = chartFromKey === chartToKey ? chartFromText : `${chartFromText} sampai ${chartToText}`;

  if (profile?.role === "superadmin" && selectedBranchId) {
    const branchName = selectedBranch()?.name || "cabang terpilih";
    return `${pageHeading("Keuangan", `Grafik keuangan ${escapeHtml(branchName)}. Periode dapat diatur untuk melihat pergerakan omzet dan transfer mitra.`, financeChartRangeControls())}
      <section class="panel" style="margin-bottom:15px">${panelHeader("Grafik penjualan", `Omzet harian ${escapeHtml(branchName)} · ${chartDateText}`)}<div class="chart-wrap"><canvas id="sales-chart"></canvas></div></section>
      <section class="content-grid" style="margin-bottom:15px;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))">
        <section class="panel">${panelHeader(`Kinerja ${escapeHtml(branchName)}`, `Periode ${chartDateText}`, `<label class="finance-metric-picker"><span>Hitung berdasarkan</span><select id="finance-branch-chart-mode"><option value="omzet" ${financeBranchChartMetric === "omzet" ? "selected" : ""}>Omzet</option><option value="profit" ${financeBranchChartMetric === "profit" ? "selected" : ""}>Profit</option></select></label>`)}<div class="chart-wrap chart-wrap-donut"><canvas id="finance-branch-chart"></canvas></div><div class="helper-text">Grafik menunjukkan ${financeBranchChartMetric === "profit" ? "profit KALAP" : "omzet"} pada cabang ini.</div></section>
        <section class="panel">${panelHeader(`Transfer mitra · ${escapeHtml(branchName)}`, `Periode ${chartDateText}`)}<div class="chart-wrap chart-wrap-donut"><canvas id="finance-partner-transfer-chart"></canvas></div><div class="helper-text">Grafik menunjukkan nilai bersih penjualan Mitra yang menjadi hak transfer pada cabang ini.</div></section>
      </section>`;
  }

  return `${pageHeading("Keuangan", `Laporan omzet, pendapatan KALAP, dan pembagian hasil pada ${dateText}.`, financeRangeControls())}
    <section class="stats-grid">
      ${statCard("Omzet penjualan", money(omzet), "↗", `${integer(txs.length)} transaksi POS · ${integer(manualRows.length)} input manual`)}
      ${statCard("Keuntungan KALAP", money(partnerCommission), "％", "Komisi POS + keuntungan dari input manual")}
      ${statCard("Bagian mitra", money(partnerShare), "◉", "Bagian POS + transfer mitra dari input manual")}
      ${statCard("Unit terjual", `${integer(soldQty)} unit`, "▣", "Jumlah item dari transaksi POS")}
      ${statCard("Menu terjual", integer(menuKeys.size), "▤", "Jumlah jenis menu dari transaksi POS")}
    </section>
    <section class="panel" style="margin-bottom:15px">${panelHeader("Grafik penjualan", `Omzet harian pada ${chartDateText}`, financeChartRangeControls())}<div class="chart-wrap"><canvas id="sales-chart"></canvas></div></section>
    <section class="content-grid" style="margin-bottom:15px;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))">
      <section class="panel">${panelHeader(profile?.role === "superadmin" && !selectedBranchId ? "Kinerja per cabang" : `Kinerja ${selectedBranch()?.name || "cabang"}`, `Periode ${chartDateText}`, `<label class="finance-metric-picker"><span>Hitung berdasarkan</span><select id="finance-branch-chart-mode"><option value="omzet" ${financeBranchChartMetric === "omzet" ? "selected" : ""}>Omzet</option><option value="profit" ${financeBranchChartMetric === "profit" ? "selected" : ""}>Profit</option></select></label>`)}<div class="chart-wrap chart-wrap-donut"><canvas id="finance-branch-chart"></canvas></div><div class="helper-text">Setiap irisan menunjukkan ${financeBranchChartMetric === "profit" ? "profit KALAP" : "omzet"} ${profile?.role === "superadmin" && !selectedBranchId ? "masing-masing cabang" : "cabang terpilih"}. Filter tanggal grafik berlaku untuk panel ini.</div></section>
      <section class="panel">${panelHeader(profile?.role === "superadmin" && !selectedBranchId ? "Transfer mitra seluruh cabang" : `Transfer mitra · ${selectedBranch()?.name || "cabang"}`, `Periode ${chartDateText}`)}<div class="chart-wrap chart-wrap-donut"><canvas id="finance-partner-transfer-chart"></canvas></div><div class="helper-text">Irisan menunjukkan nilai bersih penjualan Mitra yang menjadi hak transfer${profile?.role === "superadmin" && !selectedBranchId ? " per cabang" : " pada cabang terpilih"}. Angka di tengah adalah total nilai transfer pada rentang tanggal grafik.</div></section>
    </section>
    ${renderManualRevenueSection(fromKey, toKey)}
    ${renderMonthlyBookSection()}`;
}
function renderCentralClosingPage() {
  const dateKey = selectedClosingDateKey || jakartaDateKey(new Date());
  const today = jakartaDateKey(new Date());
  const isFuture = dateKey > today;
  const dateLabel = formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" });
  const branchRows = branches.map(branch => {
    const closingId = branchClosingId(dateKey, branch.id);
    const header = store.dailyClosings.find(row => row.id === closingId
      || (String(row.branchId || "") === branch.id && String(row.dateKey || "") === dateKey));
    return { branch, header, status: String(header?.status || "open") };
  });
  const closedCount = branchRows.filter(row => row.status === "closed").length;
  const processingCount = branchRows.filter(row => ["closing", "reopening"].includes(row.status)).length;
  const pendingCount = branchRows.filter(row => !["closed", "closing", "reopening"].includes(row.status)).length;
  const salesTotal = branchRows.reduce((sum, row) => sum + (row.status === "closed" ? Number(row.header?.salesTotal || 0) : 0), 0);
  const transactionCount = branchRows.reduce((sum, row) => sum + (row.status === "closed" ? Number(row.header?.transactionCount || 0) : 0), 0);
  const action = isFuture
    ? '<span class="status neutral">Tanggal yang akan datang belum dapat di-closing</span>'
    : pendingCount > 0
      ? `<button class="btn btn-primary" id="close-day-btn">Tutup cabang yang belum closing (${integer(pendingCount)})</button>`
      : processingCount > 0
        ? `<span class="status pending">Semua cabang sudah closing atau sedang diproses</span>`
        : '<span class="status success">Semua cabang sudah closing</span>';
  const statusLabel = status => status === "closed"
    ? '<span class="status success">Sudah closing</span>'
    : status === "closing"
      ? '<span class="status pending">Sedang diproses</span>'
      : status === "reopening"
        ? '<span class="status pending">Sedang dibuka ulang</span>'
        : status === "reopened"
          ? '<span class="status neutral">Dibuka kembali</span>'
          : '<span class="status neutral">Belum closing</span>';
  const rows = branchRows.map(({ branch, header, status }) => `<tr>
    <td><strong>${escapeHtml(branch.name || "Cabang tanpa nama")}</strong></td>
    <td>${statusLabel(status)}</td>
    <td>${status === "closed" ? `${escapeHtml(header?.closedByName || "—")}<div class="account-log-time">${formatTime(header?.closedAt)}</div>` : "—"}</td>
    <td>${status === "closed" ? money(header?.salesTotal || 0) : "—"}</td>
    <td>${status === "closed" ? integer(header?.transactionCount || 0) : "—"}</td>
    <td><button type="button" class="action-link" data-open-closing-branch="${escapeHtml(branch.id)}">Buka cabang</button></td>
  </tr>`).join("");
  const allClosed = branchRows.length > 0 && pendingCount === 0 && processingCount === 0;
  return `${pageHeading("Closing seluruh cabang", `Pantau closing ${dateLabel}. Superadmin hanya akan menutup cabang yang belum selesai; cabang yang sudah ditutup oleh SPV dilewati otomatis.`, `<input type="date" id="closing-date-select" max="${today}" value="${dateKey}" aria-label="Pilih tanggal closing">${action}`)}
    <section class="stats-grid">
      ${statCard("Jumlah cabang", integer(branchRows.length), "⌂", "Cabang aktif yang dipantau")}
      ${statCard("Sudah closing", integer(closedCount), "✓", "Closing oleh SPV atau Superadmin")}
      ${statCard("Belum closing", integer(pendingCount), "◷", "Cabang yang masih perlu ditutup")}
      ${statCard("Omzet cabang selesai", money(salesTotal), "↗", `${integer(transactionCount)} transaksi dari cabang yang sudah closing`)}
    </section>
    <section class="panel">
      ${panelHeader("Status closing per cabang", allClosed ? "Semua cabang aktif sudah menyelesaikan closing tanggal ini." : "Cabang yang sudah closing tidak akan diproses ulang saat Superadmin menjalankan closing pusat.")}
      <div class="table-wrap"><table><thead><tr><th>Cabang</th><th>Status</th><th>Ditutup oleh</th><th>Omzet</th><th>Transaksi</th><th>Aksi</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="table-empty">Belum ada cabang yang dibuat.</td></tr>'}</tbody></table></div>
      <div class="helper-text">Superadmin tetap dapat membuka halaman closing tiap cabang untuk melihat detail, membatalkan closing, atau melakukan penutupan satu cabang secara terpisah.</div>
    </section>`;
}

function renderClosingPage() {
  if (profile?.role === "superadmin" && !selectedBranchId) return renderCentralClosingPage();
  const activeClosingBranchId = effectiveBranchId();
  const closedDays=store.dailyClosings.filter(row=>row.status==="closed")
    .sort((a, b) => String(b.dateKey || b.id || "").localeCompare(String(a.dateKey || a.id || "")));
  const today=jakartaDateKey(new Date());
  const selectedHeader=store.dailyClosings.find(row => row.id === branchClosingId(selectedClosingDateKey, activeClosingBranchId)
    || (String(row.dateKey || "") === selectedClosingDateKey
      && (!activeClosingBranchId || String(row.branchId || activeClosingBranchId) === activeClosingBranchId)));
  const selectedStatus=String(selectedHeader?.status || "");
  const selectedDateIsToday=selectedClosingDateKey===today;
  const selectedDateIsHistorical=selectedClosingDateKey<today;
  const selectedDateIsFuture=selectedClosingDateKey>today;
  const canCloseSelectedDate=!selectedDateIsFuture && (
    (selectedDateIsToday && ["superadmin", "spv"].includes(profile?.role))
    || (selectedDateIsHistorical && profile?.role === "superadmin")
  );
  const canCancelSelectedClosing = profile?.role === "superadmin" && ["closed", "reopening"].includes(selectedStatus);
  const historyFiltered=closedDays.filter(row=>{const q=closingHistorySearchQuery.trim().toLowerCase();return !q||[row.dateKey || row.id,row.closedByName].some(value=>String(value||"").toLowerCase().includes(q));});
  const historyPages=Math.max(1,Math.ceil(historyFiltered.length/closingPageSize));closingHistoryPage=Math.min(closingHistoryPage,historyPages);
  const historyRows=historyFiltered.slice((closingHistoryPage-1)*closingPageSize,closingHistoryPage*closingPageSize);
  const summaries=store.closingSummaries.filter(row=>row.status === "closed").filter(row=>{const q=closingSearchQuery.trim().toLowerCase();return !q||[row.partnerName,row.disposition,...(row.items||[]).map(item=>item.menuName)].some(value=>String(value||"").toLowerCase().includes(q));});
  const summaryPages=Math.max(1,Math.ceil(summaries.length/closingPageSize));closingSummaryPage=Math.min(closingSummaryPage,summaryPages);
  const visibleSummaries=summaries.slice((closingSummaryPage-1)*closingPageSize,closingSummaryPage*closingPageSize);
  const closeAction = selectedStatus === "closed"
    ? `<span class="status success">Closing tanggal ini selesai</span>${canCancelSelectedClosing ? `<button class="btn btn-danger" id="reopen-day-btn">Batalkan Closing</button>` : ""}`
    : selectedStatus === "reopening"
      ? `<span class="status pending">Pembatalan closing belum selesai</span>${canCancelSelectedClosing ? `<button class="btn btn-primary" id="reopen-day-btn">Lanjutkan Pembatalan</button>` : ""}`
      : selectedStatus === "closing"
        ? `<span class="status pending">Closing sedang diproses…</span>`
        : selectedStatus === "reopened"
          ? `<span class="status neutral">Closing tanggal ini sudah dibatalkan</span>${canCloseSelectedDate ? `<button class="btn btn-primary" id="close-day-btn">${selectedDateIsToday ? "Tutup ulang penjualan hari ini" : "Tutup ulang tanggal ini"}</button>` : ""}`
          : canCloseSelectedDate
            ? `<button class="btn btn-primary" id="close-day-btn">${selectedDateIsToday ? "Tutup penjualan hari ini" : "Tutup tanggal ini"}</button>`
            : selectedDateIsFuture
              ? `<span class="status neutral">Tanggal yang akan datang belum dapat di-closing</span>`
              : `<span class="status neutral">Belum ada closing pada tanggal ini · hanya Superadmin yang dapat menutup tanggal lampau</span>`;
  const selectedDateText=formatDate(dateFromKey(selectedClosingDateKey),{day:"numeric",month:"long",year:"numeric"});
  const payments=selectedHeader?.paymentBreakdown||{cash:0,qris:0,transfer:0,kalap_operational:0};
  const operationalItems=selectedHeader?.operationalItems||[];
  return `${pageHeading("Closing harian", "Tutup penjualan hari ini atau tanggal sebelumnya yang terlewat, lalu pilih tanggal untuk melihat laporan closing.", `<input type="date" id="closing-date-select" max="${today}" value="${selectedClosingDateKey}" aria-label="Pilih tanggal closing">${closeAction}`)}
    <section class="stats-grid">${statCard("Total penjualan",money(selectedHeader?.salesTotal||0),"↗",selectedHeader?selectedDateText:"Pilih tanggal yang sudah closing")}${statCard("Stok terjual",integer(selectedHeader?.soldQty||0),"▣","Total unit terjual")}${statCard("Sisa stok",integer(selectedHeader?.totalRemaining||0),"▤","Stok pada saat closing")}${statCard("Total transaksi",integer(selectedHeader?.transactionCount||0),"▦","Transaksi pada tanggal terpilih")}</section>
    <section class="panel" style="margin-bottom:15px">${panelHeader("Metode pembayaran",`Rincian penerimaan dan beban pada ${selectedDateText}`)}
      <div class="daily-payment-grid"><div class="daily-payment-card"><small>Cash / Tunai</small><strong>${money(payments.cash||0)}</strong></div><div class="daily-payment-card"><small>QRIS</small><strong>${money(payments.qris||0)}</strong></div><div class="daily-payment-card"><small>Transfer</small><strong>${money(payments.transfer||0)}</strong></div><div class="daily-payment-card"><small>Operasional</small><strong>${money(payments.kalap_operational||0)}</strong></div></div>
      <div class="operational-items-list"><h4>Rincian menu operasional</h4>${operationalItems.map(item=>`<div class="operational-item-row"><span>${escapeHtml(item.name)} · ${integer(item.qty)} unit</span><strong>${money(item.amount)}</strong></div>`).join("")||`<div class="muted">Tidak ada transaksi dengan metode Operasional pada tanggal ini.</div>`}</div>
    </section>
    <section class="panel" style="margin-bottom:15px">${panelHeader("Riwayat closing",`${integer(closedDays.length)} hari tersimpan`)}
      <div class="table-toolbar"><input id="closing-history-search" type="search" placeholder="Cari tanggal atau nama petugas..." value="${escapeHtml(closingHistorySearchQuery||"")}"></div>
      <div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Ditutup oleh</th><th>Transaksi</th><th>Penjualan</th><th>Sisa stok</th><th>Aksi</th></tr></thead><tbody>${historyRows.map(row=>{const rowDateKey=String(row.dateKey || row.id || "").slice(-10);return `<tr><td><strong>${formatDate(dateFromKey(rowDateKey),{day:"numeric",month:"short",year:"numeric"})}</strong></td><td>${escapeHtml(row.closedByName||"—")}</td><td>${integer(row.transactionCount||0)}</td><td>${money(row.salesTotal||0)}</td><td>${integer(row.totalRemaining||0)} unit</td><td><button class="action-link" data-view-closing="${rowDateKey}">Detail</button></td></tr>`;}).join("")||`<tr><td colspan="6" class="table-empty">Belum ada riwayat closing.</td></tr>`}</tbody></table></div>
      <div class="pagination-row"><span class="helper-text">${closingHistoryPage}/${historyPages}</span><div class="page-buttons"><button type="button" data-closing-history-page="prev" aria-label="Sebelumnya" title="Sebelumnya" ${closingHistoryPage<=1?"disabled":""}>‹</button><span class="page-current">${closingHistoryPage}/${historyPages}</span><button type="button" data-closing-history-page="next" aria-label="Berikutnya" title="Berikutnya" ${closingHistoryPage>=historyPages?"disabled":""}>›</button></div></div>
    </section>
    <section class="panel">${panelHeader(`Detail closing · ${selectedDateText}`,selectedHeader?`Ditutup oleh ${escapeHtml(selectedHeader.closedByName||"tim KALAP")} · ${formatTime(selectedHeader.closedAt)}`:"Belum ada snapshot closing untuk tanggal ini.")}
      <div class="table-toolbar"><input id="closing-search" type="search" placeholder="Cari nama mitra atau menu..." value="${escapeHtml(closingSearchQuery)}"></div>
      <div class="table-wrap"><table><thead><tr><th>Mitra</th><th>Menu dan sisa</th><th>Unit terjual</th><th>Total sisa</th><th>Pilihan mitra</th></tr></thead><tbody>${visibleSummaries.map(row=>`<tr><td><strong>${escapeHtml(row.partnerName||"—")}</strong></td><td>${(row.items||[]).map(item=>`<div><strong>${escapeHtml(item.menuName||"—")}</strong> <span class="muted">· sisa ${integer(item.remainingStock||0)}</span></div>`).join("")||"—"}</td><td>${integer((row.items||[]).reduce((sum,item)=>sum+Number(item.soldQty||0),0))}</td><td><strong>${integer(row.totalRemaining||0)} unit</strong></td><td><span class="status ${row.disposition==="share"?"success":row.disposition==="pickup"?"pending":"neutral"}">${row.disposition==="share"?"Bagikan":row.disposition==="pickup"?"Jemput":"Belum dipilih"}</span><div class="account-log-time">${row.dispositionAt?`${formatDate(row.dispositionAt)} ${formatTime(row.dispositionAt)} · ${escapeHtml(row.dispositionByName||"")}`:"Menunggu pilihan mitra"}</div></td></tr>`).join("")||`<tr><td colspan="5" class="table-empty">${selectedHeader?"Belum ada ringkasan mitra untuk tanggal ini.":"Pilih tanggal closing di atas."}</td></tr>`}</tbody></table></div>
      <div class="pagination-row"><span class="helper-text">${integer(summaries.length)} mitra · ${closingSummaryPage}/${summaryPages}</span><div class="page-buttons"><button type="button" data-closing-summary-page="prev" aria-label="Sebelumnya" title="Sebelumnya" ${closingSummaryPage<=1?"disabled":""}>‹</button><span class="page-current">${closingSummaryPage}/${summaryPages}</span><button type="button" data-closing-summary-page="next" aria-label="Berikutnya" title="Berikutnya" ${closingSummaryPage>=summaryPages?"disabled":""}>›</button></div></div>
    </section>`;
}

function stockRequestStatusLabel(status) {
  return ({ pending: "Menunggu persetujuan", revised: "Jumlah direvisi", rejected: "Ditolak", received: "Diterima", voided: "Dibatalkan", expired: "Kedaluwarsa" })[status] || "Status tidak dikenal";
}

function renderDailyStockLedger() {
  const selectedDate = stockDailyDateKey;
  const hiddenBatchIds = new Set(store.dailyStockMovements
    .filter(row => row.type === "in" && row.hiddenFromDaily === true).map(row => row.id));
  const voidedRequestIds = new Set(store.stockRequests
    .filter(row => row.status === "voided").map(row => row.id));
  // editedQty pada batch ini adalah jumlah bersih final; movement edit dan
  // movement koreksi turunannya tetap tersimpan sebagai audit, tetapi tidak
  // dijumlahkan lagi pada daftar/angka operasional.
  const allRows = store.dailyStockMovements.filter(row =>
    movementBelongsToBusinessDate(row, selectedDate)
    && !row.hiddenFromDaily
    && !row.voided
    // Koreksi Mitra yang telah digabung ke jumlah batch disembunyikan dari
    // operasional; catatan edit Superadmin tetap terlihat sebagai jejak perubahan.
    && (row.supersededBySuperadminEdit !== true || row.source === "stock_daily_edit")
    && !(row.requestId && voidedRequestIds.has(row.requestId))
    && !(row.source === "stock_daily_edit" && hiddenBatchIds.has(String(row.sourceMovementId || "")))
    && ["in", "adjustment"].includes(row.type)
  );
  const q = stockDailySearchQuery.trim().toLowerCase();
  const filtered = allRows.filter(row => [row.menuName, row.partnerName, row.actorName, row.note, row.source]
    .some(value => String(value || "").toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(filtered.length / stockDailyPageSize));
  stockDailyCurrentPage = Math.min(Math.max(1, stockDailyCurrentPage), pages);
  const visible = filtered.slice((stockDailyCurrentPage - 1) * stockDailyPageSize, stockDailyCurrentPage * stockDailyPageSize);
  // Edit batch adalah revisi jumlah akhir, bukan stok masuk tambahan kedua kali.
  // Movement edit ditampilkan di tabel sebagai jejak, tetapi tidak dijumlahkan ulang.
  const operationalRows = allRows.filter(row => row.source !== "stock_daily_edit");
  const incomingQty = operationalRows.reduce((sum, row) => sum + (row.type === "in" ? Number(row.editedQty || row.qty || 0) : Math.max(0, Number(row.adjustmentDelta || 0))), 0);
  const reducedQty = operationalRows.reduce((sum, row) => sum + (row.type === "adjustment" && Number(row.adjustmentDelta || 0) < 0 ? Math.abs(Number(row.adjustmentDelta)) : 0), 0);
  const rows = visible.map(row => {
    const adjustment = row.type === "adjustment";
    const delta = Number(row.adjustmentDelta || (adjustment ? 0 : row.qty || 0));
    const amount = adjustment ? `${delta > 0 ? "+" : "−"}${integer(Math.abs(delta))} unit` : `+${integer(row.editedQty || row.qty)} unit`;
    const amountClass = amount.startsWith("+") ? "stock-amount-positive" : "stock-amount-negative";
    const kind = adjustment ? (delta > 0 ? "Koreksi · Ditambah" : "Koreksi · Dikurangi") : "Stok disetujui";
    const source = row.source === "partner_request" ? "Pengajuan mitra · diterima"
      : row.source === "partner_stock_adjustment" ? "Koreksi pengajuan mitra"
      : row.source === "manual" ? "Input manual Admin/SPV"
      : row.source === "stock_daily_edit" ? "Penyesuaian edit stok"
      : row.source === "stock_daily_delete" ? "Penghapusan batch stok"
      : "Pencatatan stok";
    const relatedRequest = row.requestId ? store.stockRequests.find(request => request.id === row.requestId) : null;
    const relatedRequestIds = new Set(row.requestId ? [row.requestId] : []);
    let expandedCorrectionTree = true;
    while (expandedCorrectionTree && relatedRequestIds.size) {
      expandedCorrectionTree = false;
      for (const request of store.stockRequests) {
        if (request.requestType === "adjustment" && request.baseRequestId
          && relatedRequestIds.has(request.baseRequestId) && !relatedRequestIds.has(request.id)) {
          relatedRequestIds.add(request.id);
          expandedCorrectionTree = true;
        }
      }
    }
    const descendantCorrections = store.stockRequests.filter(request => request.requestType === "adjustment"
      && relatedRequestIds.has(request.baseRequestId));
    const hasAcceptedCorrection = Boolean(row.requestId && (relatedRequest?.latestAdjustmentRequestId
      || descendantCorrections.some(request => request.status === "received")));
    const hasPendingCorrection = descendantCorrections.some(request => ["pending", "revised"].includes(String(request.status || "")));
    const isFutureSchedule = row.scheduledForFuture === true && movementBusinessDate(row) > jakartaDateKey(new Date());
    const superadminOverride = profile?.role === "superadmin";
    // Superadmin aktif tidak dibatasi oleh status koreksi/pengajuan atau tanggal jadwal.
    // SPV tetap mengikuti pembatasan operasional semula.
    const canManageBatch = row.type === "in" && (superadminOverride
      || (profile?.role === "spv" && !isFutureSchedule));
    const canEditBatch = canManageBatch && (superadminOverride || (!hasAcceptedCorrection && !hasPendingCorrection));
    const canDeleteBatch = canManageBatch && (superadminOverride || !hasPendingCorrection);
    const actions = canManageBatch && (superadminOverride || !hasPendingCorrection)
      ? `<div class="daily-stock-actions">${canEditBatch ? `<button type="button" class="btn btn-light btn-compact" data-edit-daily-stock="${row.id}">Edit</button>` : `<span class="muted">${hasAcceptedCorrection ? "Memiliki riwayat koreksi" : ""}</span>`}${canDeleteBatch ? `<button type="button" class="btn btn-danger btn-compact" data-delete-daily-stock="${row.id}">Hapus</button>` : ""}</div>`
      : isFutureSchedule ? `<span class="muted">Terjadwal</span>`
      : hasPendingCorrection ? `<span class="muted">Koreksi menunggu keputusan</span>`
      : adjustment ? `<span class="muted">Penyesuaian stok</span>` : "—";
    const editedNote = Number.isInteger(Number(row.editedQty)) && Number(row.editedQty) > 0
      ? `<div class="muted">Jumlah akhir batch: ${integer(row.editedQty)} unit</div>` : "";
    const dateCell = isFutureSchedule
      ? `Terjadwal · ${formatDate(dateFromKey(movementBusinessDate(row)))}<div class="muted">Dibuat ${formatDate(row.createdAt)} · ${formatTime(row.createdAt)}</div>`
      : `${formatDate(row.createdAt)} · ${formatTime(row.createdAt)}`;
    const plannedBalance = isFutureSchedule ? `Rencana ${integer(row.stockAfter)} unit` : `${integer(row.stockAfter)} unit`;
    const movementBranchName = row.branchName || branches.find(branch => branch.id === String(row.branchId || ""))?.name || (row.branchId === DEFAULT_BRANCH_ID ? "Cabang 1" : row.branchId || "Cabang belum tercatat");
    return `<tr><td><strong>${escapeHtml(row.menuName || "Menu")}</strong><div class="muted">${escapeHtml(row.partnerName || "—")} · ${escapeHtml(movementBranchName)}</div></td><td><span class="status ${adjustment ? (delta < 0 ? "inactive" : "pending") : "success"}">${isFutureSchedule ? "Stok dijadwalkan" : kind}</span></td><td><strong class="${amountClass}">${amount}</strong><div class="muted">${source}</div>${editedNote}</td><td>${plannedBalance}</td><td>${escapeHtml(row.note || "—")}</td><td>${dateCell}<div class="muted">${escapeHtml(row.actorName || "")}</div></td><td>${actions}</td></tr>`;
  }).join("");
  const selectedText = formatDate(dateFromKey(selectedDate), { day: "numeric", month: "long", year: "numeric" });
  const staff = ["superadmin", "spv"].includes(profile.role);
  const pageNumbers = pages <= 7 ? Array.from({ length: pages }, (_, i) => i + 1)
    : [...new Set([1, Math.max(2, stockDailyCurrentPage - 1), stockDailyCurrentPage, Math.min(pages - 1, stockDailyCurrentPage + 1), pages])].sort((a,b) => a-b);
  const numberedButtons = pageNumbers.map((page, index) => `${index && page - pageNumbers[index - 1] > 1 ? '<span class="page-ellipsis">…</span>' : ""}<button type="button" class="${page === stockDailyCurrentPage ? "active-page" : ""}" data-stock-daily-page-number="${page}" aria-current="${page === stockDailyCurrentPage ? "page" : "false"}">${page}</button>`).join("");
  const headerAction = staff
    ? `<div class="daily-stock-actions"><span class="status neutral">${integer(allRows.length)} item</span><button type="button" class="btn btn-danger btn-compact" id="reset-daily-operations">Reset harian</button></div>`
    : `<span class="status neutral">${integer(allRows.length)} item</span>`;
  return `<section class="panel" style="margin-top:16px">${panelHeader(staff ? "Stok masuk disetujui" : "Stok harian", staff ? `Daftar stok yang diterima dan penyesuaian stok pada ${selectedText}. Gunakan filter tanggal di atas untuk memeriksa tanggal lain.` : `Catatan stok masuk dan koreksi pada ${selectedText}.`, headerAction)}
    <div class="table-toolbar"><input id="stock-daily-search" type="search" value="${escapeHtml(stockDailySearchQuery)}" placeholder="Cari menu, mitra, sumber, atau catatan..." autocomplete="off"></div>
    <div class="stats-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));margin:0 0 14px"><div class="stat-card"><div class="stat-top">Barang masuk / tambahan</div><div class="stat-value">${integer(incomingQty)} unit</div></div><div class="stat-card"><div class="stat-top">Koreksi pengurangan</div><div class="stat-value">${integer(reducedQty)} unit</div></div></div>
    <div class="table-wrap"><table><thead><tr><th>Menu / mitra</th><th>Jenis</th><th>Jumlah / sumber</th><th>Sisa setelah catatan</th><th>Catatan</th><th>Tanggal / petugas</th><th>Aksi</th></tr></thead><tbody>${rows || `<tr><td colspan="7" class="table-empty">Belum ada stok yang disetujui atau koreksi pada tanggal ini.</td></tr>`}</tbody></table></div>
    <div class="pagination-row"><span class="helper-text">${integer(filtered.length)} item · halaman ${stockDailyCurrentPage} dari ${pages}</span><div class="page-buttons"><button type="button" data-stock-daily-page="prev" ${stockDailyCurrentPage <= 1 ? "disabled" : ""} aria-label="Sebelumnya" title="Sebelumnya">‹</button>${numberedButtons}<button type="button" data-stock-daily-page="next" ${stockDailyCurrentPage >= pages ? "disabled" : ""} aria-label="Berikutnya" title="Berikutnya">›</button></div></div>
    ${staff ? `<div class="helper-text">Hapus membatalkan batch beserta seluruh koreksi yang telah diterima, mengurangi saldo bersih satu kali, dan mempertahankan jejak audit. Penghapusan ditolak jika masih ada pengajuan lain yang menunggu atau saldo tidak mencukupi.</div>` : ""}
  </section>`;
}

function renderRequestsPage() {
  const staffCanReceive = ["superadmin", "spv"].includes(profile.role);
  // Daftar pengajuan mengikuti tanggal yang sama dengan stok harian.
  // Catatan voided adalah sisa reset versi lama, bukan keputusan yang perlu
  // ditampilkan kepada Mitra maupun Admin.
  const allRequests = sortNewest(store.stockRequests.filter(row =>
    String(row.businessDate || dayKeyFromTimestamp(row.createdAt)) === stockDailyDateKey
    && String(row.status || "pending").toLowerCase() !== "voided"
  ));
  const q = requestSearchQuery.trim().toLowerCase();
  const filtered = allRequests.filter(row => {
    const menu = store.menus.find(item => item.id === row.menuId);
    const requestBranchName = row.branchName || branches.find(branch => branch.id === String(row.branchId || ""))?.name || row.branchId;
    return !q || [row.partnerName, row.menuName, requestBranchName, row.note, row.status, row.changeType,
      menuBarcode(menu || {}), menuQrPayload(menu || {})]
      .some(value => String(value || "").toLowerCase().includes(q));
  });
  const pageSize = 7;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  requestCurrentPage = Math.min(Math.max(1, requestCurrentPage), pages);
  const visible = filtered.slice((requestCurrentPage - 1) * pageSize, requestCurrentPage * pageSize);
  const pendingRequests = filtered.filter(row => ["pending", "revised", "expired"].includes(String(row.status || "pending").toLowerCase()));
  requestBulkCandidateIds = pendingRequests.map(row => row.id);
  if (!pendingRequests.length) requestSelectAll = false;
  const pendingCount = new Set(pendingRequests.map(row => String(row.menuId || row.id || "").trim()).filter(Boolean)).size;
  const header = staffCanReceive
    ? pageHeading("Pengajuan dan Stok Harian", "Kelola pengajuan mitra, input manual, dan telusuri catatan stok berdasarkan tanggal.", `<span class="status pending">${integer(pendingCount)} menu menunggu pada tanggal ini</span>`)
    : pageHeading("Pengajuan dan Stok Harian", "Ajukan stok untuk menu Anda dan telusuri riwayat stok masuk berdasarkan tanggal.");
  const form = staffCanReceive ? "" : renderStockRequestForm();
  const requestDateFilter = `<input type="date" id="stock-daily-date" value="${stockDailyDateKey}" aria-label="Tanggal pengajuan dan stok harian" title="Pilih tanggal pengajuan dan stok">`;
  const actionHeader = staffCanReceive ? `<button type="button" class="btn btn-primary" id="open-manual-stock-input">＋ Input</button>` : "";
  const rows = visible.map(row => {
    const status = row.status || "pending";
    const canProcess = staffCanReceive && ["pending", "revised", "expired"].includes(status);
    const isAdjustment = row.requestType === "adjustment";
    const previousQty = Number(row.previousQty || 0);
    const changeLabel = row.changeType === "ditambah" ? "Ditambah"
      : row.changeType === "dikurang" ? "Dikurangi"
      : row.changeType === "diedit" ? "Diedit" : "";
    const changeDetail = row.changeType
      ? `<div class="muted request-extra"><strong>${changeLabel}</strong>${previousQty ? ` · ${integer(previousQty)} → ${integer(row.qty)} unit` : ""}${row.changeQty ? ` (${row.changeType === "dikurang" ? "−" : "+"}${integer(row.changeQty)} unit)` : ""}</div>`
      : "";
    const requestKind = isAdjustment
      ? `<div class="muted request-extra">Pengajuan koreksi stok · ${row.changeType === "dikurang" ? "pengurangan" : "penambahan"} dari jumlah sebelumnya ${integer(previousQty)} unit</div>` : "";
    const revision = status === "revised"
      ? `<div class="muted request-extra">${row.previousQty ? `Sebelumnya ${integer(row.previousQty)} unit. ` : ""}${escapeHtml(row.revisionNote || "Menunggu persetujuan atas jumlah revisi.")}</div>` : "";
    const partnerStatus = status === "rejected"
      ? `<div class="muted request-extra">${escapeHtml(row.rejectReason || "Pengajuan ditolak.")}</div>`
      : status === "revised" ? `<div class="muted request-extra">Direvisi oleh ${escapeHtml(row.revisedByName || "tim KALAP")}</div>` : "";
    let actions;
    if (canProcess) {
      actions = `<div class="request-actions"><button type="button" class="btn btn-primary btn-compact" data-accept-request="${row.id}">Terima</button><button type="button" class="btn btn-light btn-compact" data-revise-request="${row.id}">Revisi</button><button type="button" class="btn btn-danger btn-compact" data-reject-request="${row.id}">Tolak</button></div>`;
    } else {
      const hasPendingCorrection = store.stockRequests.some(request => request.requestType === "adjustment"
        && request.baseRequestId === row.id && ["pending", "revised"].includes(request.status));
      const editAction = profile.role === "partner" && status === "received" && !row.latestAdjustmentRequestId && !hasPendingCorrection
        ? `<button class="action-link" data-edit-received-stock="${row.id}">Edit stok</button>` : "";
      const correctedLabel = profile.role === "partner" && status === "received" && row.latestAdjustmentRequestId
        ? `<div class="muted request-extra">Batch ini sudah dikoreksi. Gunakan riwayat koreksi terbaru untuk perubahan berikutnya.</div>`
        : profile.role === "partner" && status === "received" && hasPendingCorrection
          ? `<div class="muted request-extra">Pengajuan edit untuk batch ini sedang menunggu persetujuan Admin/SPV.</div>` : "";
      // Pengajuan menampilkan status; edit/hapus batch hanya tersedia di
      // tabel "Stok masuk disetujui" agar tidak ada dua tempat aksi yang berbeda.
      actions = `<span class="status ${status === "received" ? "success" : ["rejected", "voided", "expired"].includes(status) ? "inactive" : "pending"}">${stockRequestStatusLabel(status)}</span>${staffCanReceive ? "" : partnerStatus}${correctedLabel}${editAction}`;
    }
    const branchName = row.branchName || branches.find(branch => branch.id === String(row.branchId || ""))?.name || (row.branchId === DEFAULT_BRANCH_ID ? "Cabang 1" : row.branchId || "Cabang belum tercatat");
    return `<tr>${staffCanReceive ? `<td><strong>${escapeHtml(row.partnerName || "Mitra")}</strong></td>` : ""}<td><strong>${escapeHtml(row.menuName || "—")}</strong><div class="muted request-extra">Cabang: ${escapeHtml(branchName)}</div>${requestKind}${changeDetail}${revision}</td><td>${profile.role === "partner" ? `<span class="partner-stock-positive">${integer(row.qty)} unit</span>` : `${integer(row.qty)} unit`}</td><td>${escapeHtml(row.note || "—")}</td><td>${formatDate(row.createdAt)} · ${formatTime(row.createdAt)}</td><td>${actions}</td></tr>`;
  }).join("");
  const bulkToolbar = staffCanReceive && pendingRequests.length
    ? `<div class="request-bulk-toolbar"><label><input type="checkbox" id="request-select-all"><span>Terima semua stok</span></label><span class="helper-text">${integer(pendingRequests.length)} pengajuan dapat diproses</span></div>`
    : "";
  const pageNumbers = pages <= 7 ? Array.from({ length: pages }, (_, i) => i + 1)
    : [...new Set([1, Math.max(2, requestCurrentPage - 1), requestCurrentPage, Math.min(pages - 1, requestCurrentPage + 1), pages])].sort((a,b) => a-b);
  const numberedButtons = pageNumbers.map((page, index) => `${index && page - pageNumbers[index - 1] > 1 ? '<span class="page-ellipsis">…</span>' : ""}<button type="button" class="${page === requestCurrentPage ? "active-page" : ""}" data-request-page-number="${page}" aria-current="${page === requestCurrentPage ? "page" : "false"}">${page}</button>`).join("");
  const pagination = filtered.length > pageSize
    ? `<div class="pagination-row request-pagination"><span class="helper-text">${integer(filtered.length)} pengajuan · halaman ${requestCurrentPage} dari ${pages}</span><div class="page-buttons"><button type="button" data-request-page="prev" ${requestCurrentPage <= 1 ? "disabled" : ""} aria-label="Sebelumnya" title="Sebelumnya">‹</button>${numberedButtons}<button type="button" data-request-page="next" ${requestCurrentPage >= pages ? "disabled" : ""} aria-label="Berikutnya" title="Berikutnya">›</button></div></div>`
    : "";
  return `${header}${form}<section class="panel">${panelHeader(staffCanReceive ? "Daftar pengajuan dari mitra" : "Riwayat pengajuan Anda", `${integer(filtered.length)} pengajuan pada ${formatDate(dateFromKey(stockDailyDateKey))}`, actionHeader)}
    <div class="table-toolbar">${requestDateFilter}<input id="request-search" type="search" value="${escapeHtml(requestSearchQuery)}" placeholder="Cari nama menu, mitra, status, atau scan QR..." autocomplete="off"></div>
    ${bulkToolbar}
    <div class="table-wrap"><table><thead><tr>${staffCanReceive ? "<th>Mitra</th>" : ""}<th>Menu</th><th>Jumlah diajukan</th><th>Catatan</th><th>Tanggal</th><th>Status / aksi</th></tr></thead><tbody>${rows || `<tr><td colspan="${staffCanReceive ? 6 : 5}" class="table-empty">Belum ada pengajuan yang sesuai dengan pencarian.</td></tr>`}</tbody></table></div>
    ${pagination}
  </section>${renderDailyStockLedger()}`;
}

function renderPartnerTransfersPage() {
  const grouped=new Map();
  for(const sale of store.transferSales.filter(row=>row.status!=="cancelled")){const id=sale.partnerId;if(!id)continue;const row=grouped.get(id)||{partnerId:id,partnerName:sale.partnerName||"Mitra",gross:0,commission:0,transfer:0,qty:0,transactions:0};row.gross+=partnerGrossAmount(sale);row.commission+=partnerCommissionAmount(sale);row.transfer+=partnerNetAmount(sale);row.qty+=Number(sale.qty||0);row.transactions+=1;grouped.set(id,row);}
  const paidMap=new Map(store.partnerPayouts.map(row=>[row.partnerId,row]));
  const rows=[...grouped.values()].map(row=>{const partner=store.partners.find(item=>item.id===row.partnerId)||{};return {...row,partner,payout:paidMap.get(row.partnerId)||null};}).sort((a,b)=>a.partnerName.localeCompare(b.partnerName));
  const gross=rows.reduce((sum,row)=>sum+row.gross,0),commission=rows.reduce((sum,row)=>sum+row.commission,0),transfer=rows.reduce((sum,row)=>sum+row.transfer,0);
  return `${pageHeading("Transferan mitra", "Rekap penjualan harian, potongan 20% untuk KALAP, dan nominal bersih yang perlu ditransfer.", `<input type="date" id="partner-transfer-date" value="${partnerTransferDate}" aria-label="Tanggal penjualan mitra">`)}
    <section class="stats-grid">${statCard("Total penjualan mitra",money(gross),"↗",`${integer(rows.length)} mitra terjual`)}${statCard("Bagian KALAP · 20%",money(commission),"−","Potongan otomatis dari penjualan kotor")}${statCard("Total transfer mitra",money(transfer),"⇄","Nominal bersih setelah potongan")}${statCard("Tanggal laporan",formatDate(dateFromKey(partnerTransferDate)),"◷","Pilih tanggal dari kontrol di atas")}</section>
    <section class="panel">${panelHeader("Rincian transfer",`${integer(rows.length)} mitra pada ${formatDate(dateFromKey(partnerTransferDate))}`,`<span class="status neutral">POTONGAN 20%</span>`)}
      <div class="table-toolbar"><input type="search" id="partner-transfer-search" placeholder="Cari nama mitra, bank, atau nomor rekening..."></div>
      <div class="table-wrap"><table><thead><tr><th>Mitra / rekening</th><th>Transaksi / unit</th><th>Penjualan kotor</th><th>Potongan KALAP 20%</th><th>Transfer bersih</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows.map(row=>`<tr data-transfer-row data-search="${escapeHtml(`${row.partnerName} ${row.partner.bankName||""} ${row.partner.accountNumber||""}`.toLowerCase())}"><td><strong>${escapeHtml(row.partnerName)}</strong><div class="transfer-bank">${escapeHtml(row.partner.bankName||"Bank belum diisi")} · ${escapeHtml(row.partner.accountNumber||"Rekening belum diisi")}<br>${escapeHtml(row.partner.accountHolder||"")}</div></td><td>${integer(row.transactions)} transaksi<br><span class="muted">${integer(row.qty)} unit</span></td><td><strong>${money(row.gross)}</strong></td><td>${money(row.commission)}</td><td><strong>${money(row.transfer)}</strong></td><td><span class="status ${row.payout?.status==="paid"?"success":"pending"}">${row.payout?.status==="paid"?"Sudah ditransfer":"Menunggu transfer"}</span>${row.payout?.markedPaidAt?`<div class="account-log-time">${formatDate(row.payout.markedPaidAt)} ${formatTime(row.payout.markedPaidAt)}</div>`:""}</td><td><div class="account-actions"><button class="action-link" data-copy-bank="${row.partnerId}">Salin rekening</button>${row.payout?.status==="paid"?`<button class="action-link" data-mark-payout="${row.partnerId}" disabled>Sudah dibayar</button>`:`<button class="action-link" data-mark-payout="${row.partnerId}">Tandai transfer</button>`}</div></td></tr>`).join("")||`<tr><td colspan="7" class="table-empty">Belum ada penjualan mitra pada tanggal ini.</td></tr>`}</tbody></table></div>
      <div class="profile-security-note" style="margin-top:12px">Perhitungan: penjualan kotor × 20% = bagian KALAP; penjualan kotor − bagian KALAP = transfer bersih. Pencatatan “Tandai transfer” hanya memperbarui status administrasi, bukan mengirim uang dari bank.</div>
    </section>`;
}
async function markPartnerPayoutPaid(partnerId,button) {
  requireRole("superadmin");
  const existingPayout=store.partnerPayouts.find(row=>row.partnerId===partnerId && row.dateKey===partnerTransferDate);
  if(existingPayout?.status==="paid") return toast("Transfer mitra ini sudah ditandai lunas.","info");
  const sales=store.transferSales.filter(row=>row.status!=="cancelled"&&row.partnerId===partnerId);
  const gross=sumPartnerGrossSales(sales);
  const commission=sumPartnerCommission(sales);
  const transfer=sumPartnerNetSales(sales);
  if(!gross)return toast("Belum ada penjualan untuk mitra ini pada tanggal tersebut.","error");
  const partner=store.partners.find(row=>row.id===partnerId);if(!partner)return toast("Data mitra tidak ditemukan.","error");
  if(!partner.bankName||!partner.accountNumber||!partner.accountHolder)return toast("Lengkapi nama bank, nomor rekening, dan pemilik rekening pada menu Mitra terlebih dahulu.","error");
  if(!await kalapConfirm(`Tandai transfer untuk ${partner.name}?\nPenjualan: ${money(gross)}\nBagian KALAP 20%: ${money(commission)}\nTransfer bersih: ${money(transfer)}\n\nPastikan transfer bank benar-benar sudah dilakukan.`, {title:"Konfirmasi transfer mitra", confirmText:"Ya, tandai lunas", danger:false}))return;
  setBusy(button,true,"Menyimpan...");
  try{const payoutId=`${partnerTransferDate}_${partnerId}`;await setDoc(doc(db,"partnerPayouts",payoutId),{dateKey:partnerTransferDate,partnerId,partnerName:partner.name,grossSales:gross,kalapShare:commission,transferAmount:transfer,bankName:partner.bankName,accountNumber:partner.accountNumber,accountHolder:partner.accountHolder,status:"paid",markedPaidAt:serverTimestamp(),markedPaidBy:profile.uid,markedPaidByName:profile.displayName||profile.email||"Admin",updatedAt:serverTimestamp()},{merge:true});toast(`Status transfer ${partner.name} berhasil ditandai.`,"success");}
  catch(error){toast(friendlyError(error),"error");}finally{setBusy(button,false);}
}

function renderPartnerHome() {
  const sales = getPartnerMonthSales();
  const totalSales = sumPartnerNetSales(sales);
  const todaySales = getPartnerTodaySales(jakartaDateKey(new Date()));
  const todayNetIncome = sumPartnerNetSales(todaySales);
  const sold = sales.reduce((sum,row)=>sum+Number(row.qty||0),0);
  const activeMenus = store.menus.filter(menu => menu.active !== false && menu.deleted !== true);
  const stock = activeMenus.reduce((sum,menu)=>sum+menuStockForDate(menu),0);
  const liveSales = todaySales.slice().sort((a,b)=>(asDate(b.createdAt)||0)-(asDate(a.createdAt)||0)).slice(0,8);
  const closing = store.partnerDailySummary;
  const closingHasTitipan = Boolean((closing?.items || []).some(item =>
    Number(item.receivedQty || 0) > 0 || Number(item.soldQty || 0) > 0 || Number(item.remainingStock || 0) > 0
  ));
  const closingPanel = closing?.status === "closed" ? `
    <section class="panel partner-closing-panel" style="margin-bottom:15px;border:1px solid #FFA97B;background:linear-gradient(135deg,#FFECCB 0%,#fff8ec 100%)">
      <div class="panel-header"><div><h3 class="panel-title">Penjualan hari ini sudah selesai</h3><div class="panel-subtitle">Closing ${formatDate(dateFromKey(closing.dateKey),{day:"numeric",month:"long",year:"numeric"})}. Berikut sisa produk yang tercatat di sistem.</div></div><span class="status success">CLOSED</span></div>
      <div class="stats-grid" style="margin:12px 0"><div class="stat-card"><div class="stat-top">Sisa produk</div><div class="stat-value">${integer(closing.totalRemaining||0)} unit</div></div><div class="stat-card"><div class="stat-top">Produk terjual hari ini</div><div class="stat-value">${integer((closing.items||[]).reduce((sum,item)=>sum+Number(item.soldQty||0),0))} unit</div></div></div>
      <div class="table-wrap"><table><thead><tr><th>Menu</th><th>Terjual</th><th>Sisa sistem</th></tr></thead><tbody>${(closing.items||[]).map(item=>`<tr><td><strong>${escapeHtml(item.menuName||"—")}</strong></td><td>${integer(item.soldQty||0)}</td><td><strong>${integer(item.remainingStock||0)}</strong></td></tr>`).join("")||`<tr><td colspan="3" class="table-empty">Tidak ada menu yang tercatat untuk hari ini.</td></tr>`}</tbody></table></div>
      <div class="profile-security-note" style="margin-top:12px"><strong>Konfirmasi sisa produk:</strong> ${closingHasTitipan ? "pilih apakah sisa makanan akan dibagikan atau dijemput oleh tim KALAP. Pilihan ini akan langsung terlihat oleh SPV." : "tidak ada titipan atau stok masuk yang tercatat untuk hari ini, sehingga pilihan Bagikan/Jemput tidak tersedia."}</div>
      <div class="form-actions" style="justify-content:flex-end;margin-top:12px"><button class="btn ${closing.disposition==="share"?"btn-success":"btn-light"}" data-partner-disposition="share" ${closingHasTitipan ? "" : "disabled"}>Bagikan</button><button class="btn ${closing.disposition==="pickup"?"btn-success":"btn-primary"}" data-partner-disposition="pickup" ${closingHasTitipan ? "" : "disabled"}>Jemput</button></div>
      <div class="helper-text">${!closingHasTitipan ? "Tidak ada titipan hari ini; tidak ada tindakan sisa produk yang perlu dipilih." : closing.disposition==="share"?"Pilihan saat ini: sisa produk dibagikan.":closing.disposition==="pickup"?"Pilihan saat ini: sisa produk dijemput tim KALAP.":"Belum memilih tindakan untuk sisa produk."}${closingHasTitipan ? " Pilihan dapat diperbarui sampai tim operasional menindaklanjuti." : ""}</div>
    </section>` : "";
  return `${pageHeading(`Halo, ${escapeHtml(profile.displayName || "Mitra")}`, "Pantau menu terdaftar, stok, dan penjualan produk milik Anda saja.", `<span class="status success"><span class="live-pulse"></span> LIVE REALTIME</span>`)}
    ${closingPanel}
    <section class="stats-grid partner-dashboard-stats">${statCard("Pendapatan hari ini", money(todayNetIncome), "↗", `${integer(todaySales.length)} transaksi · sudah dipotong 20%`)}${statCard("Pendapatan bersih bulan ini", money(totalSales), "◷", `${integer(sales.length)} catatan · setelah potongan 20%`)}${statCard("Produk terjual", integer(sold), "▣", "Unit produk Anda yang laku bulan ini")}${statCard("Stok tersedia", integer(stock), "▤", "Stok aktif produk Anda")}${statCard("Menu terdaftar", integer(activeMenus.length), "＋", "Menu yang terhubung dengan akun Anda")}</section>
    <section class="content-grid equal"><article class="panel">${panelHeader("Menu milik Anda", "", `<button class="panel-action" data-nav="partnerMenu">Lihat semua →</button>`)}
      <div class="summary-list">${activeMenus.slice(0,8).map(menu=>{const soldQty=sales.reduce((sum,sale)=>sum+(sale.items||[]).filter(item=>item.menuId===menu.id).reduce((n,item)=>n+Number(item.qty||0),0),0);return `<div class="summary-row"><span>${escapeHtml(menu.name)}<small class="partner-menu-meta"><span class="partner-menu-price">${money(menu.price)}</span> · ${escapeHtml(partnerBranchName(menu.branchId))} · terjual <strong class="partner-menu-sold">${integer(soldQty)}</strong> bulan ini</small></span><strong>${integer(menuStockForDate(menu))} stok</strong></div>`;}).join("") || `<div class="muted">Belum ada menu yang terhubung dengan akun ini. Hubungi Admin untuk mendaftarkan menu.</div>`}</div>
    </article><article class="panel">${panelHeader("Aktivitas terbaru", formatDate(dateFromKey(jakartaDateKey(new Date())), { day: "numeric", month: "long", year: "numeric" }), `<span class="status success">HARI INI</span>`)}
      <div class="table-wrap"><table><thead><tr><th>Waktu</th><th>Produk</th><th>Unit</th><th>Pendapatan bersih</th></tr></thead><tbody>${liveSales.map(row=>`<tr><td>${formatDate(row.createdAt)} · ${formatTime(row.createdAt)}</td><td>${(row.items||[]).map(item=>escapeHtml(item.name)).join(", ")}</td><td>${integer(row.qty)}</td><td><strong>${money(partnerNetAmount(row))}</strong></td></tr>`).join("") || `<tr><td colspan="4" class="table-empty">Belum ada aktivitas penjualan produk Anda hari ini.</td></tr>`}</tbody></table></div>
    </article></section>`;
}
function groupPendingStickerRequestsByPartner(requests) {
  const groups = new Map();
  const normalizePartnerName = value => String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("id-ID")
    .trim()
    .replace(/\s+/g, " ");

  // Use the canonical partner record when possible. Older requests may have a
  // blank/stale partnerId, so resolve them by the partner name (or requester
  // profile) before falling back to a raw ID. This prevents one Mitra's later
  // requests from appearing as a second, separate group.
  const partnerById = new Map((store.partners || []).map(partner => [String(partner.id || "").trim(), partner]));
  const partnersByName = new Map();
  for (const partner of store.partners || []) {
    const normalized = normalizePartnerName(partner.name);
    if (!normalized) continue;
    if (!partnersByName.has(normalized)) partnersByName.set(normalized, []);
    partnersByName.get(normalized).push(partner);
  }
  const userById = new Map((store.users || []).map(user => [String(user.id || user.uid || "").trim(), user]));

  requests.forEach((row, index) => {
    const rawPartnerId = String(row.partnerId || "").trim();
    const normalizedName = normalizePartnerName(row.partnerName);
    let partner = rawPartnerId ? partnerById.get(rawPartnerId) : null;

    if (!partner && row.requestedBy) {
      const requester = userById.get(String(row.requestedBy).trim());
      const requesterPartnerId = String(requester?.partnerId || "").trim();
      if (requesterPartnerId) partner = partnerById.get(requesterPartnerId) || null;
    }

    if (!partner && normalizedName) {
      const nameMatches = partnersByName.get(normalizedName) || [];
      if (nameMatches.length === 1) partner = nameMatches[0];
    }

    const resolvedPartnerId = String(partner?.id || rawPartnerId).trim();
    // A normalized name is a safer fallback than requestedBy: a single Mitra
    // may have more than one login/user record, but should still have one queue.
    const key = resolvedPartnerId
      ? `partner:${resolvedPartnerId}`
      : normalizedName
        ? `name:${normalizedName}`
        : `requester:${String(row.requestedBy || row.id || index)}`;
    const partnerName = String(partner?.name || row.partnerName || "Mitra").trim() || "Mitra";
    const createdAt = asDate(row.createdAt)?.getTime() || 0;

    if (!groups.has(key)) {
      groups.set(key, {
        key,
        partnerId: resolvedPartnerId,
        partnerName,
        requests: [],
        firstCreatedAt: createdAt || Number.MAX_SAFE_INTEGER,
        firstSeenOrder: index
      });
    }
    const group = groups.get(key);
    group.requests.push(row);
    if (!group.partnerId && resolvedPartnerId) group.partnerId = resolvedPartnerId;
    if ((!group.partnerName || group.partnerName === "Mitra") && partnerName !== "Mitra") group.partnerName = partnerName;
    if (createdAt) group.firstCreatedAt = Math.min(group.firstCreatedAt, createdAt);
  });

  return Array.from(groups.values())
    .map(group => ({
      ...group,
      requests: group.requests.slice().sort((a, b) =>
        (asDate(a.createdAt)?.getTime() || 0) - (asDate(b.createdAt)?.getTime() || 0)
      )
    }))
    // Keep the order in which each Mitra first entered the queue, but keep all
    // requests from that Mitra together even when other Mitra submitted later.
    .sort((a, b) => a.firstCreatedAt - b.firstCreatedAt || a.firstSeenOrder - b.firstSeenOrder);
}

function renderLabelsPage() {
  const menus = store.menus.filter(menu => menu.active !== false && menu.deleted !== true).slice().sort((a,b) => String(a.name||"").localeCompare(String(b.name||"")));
  const partners = store.partners.filter(partner => partner.active !== false);
  const pendingStickerRequests = profile?.role === "superadmin"
    ? store.labelPrintRequests.filter(row => row.status === "pending").slice().sort((a,b) => (asDate(a.createdAt)?.getTime() || 0) - (asDate(b.createdAt)?.getTime() || 0))
    : [];
  const partnerGroups = groupPendingStickerRequestsByPartner(pendingStickerRequests);
  const groupedQueueHtml = partnerGroups.map(group => {
    const totalCopies = group.requests.reduce((sum, row) => sum + Math.max(0, Number(row.copies) || 0), 0);
    const uniqueMenuCount = new Set(group.requests.map(row => String(row.menuId || row.menuName || ""))).size;
    const requestRows = group.requests.map(row => `<tr>
      <td><strong>${escapeHtml(row.menuName || "Menu")}</strong><div class="muted">${money(row.price || 0)}</div></td>
      <td><strong>${integer(row.copies || 0)} stiker</strong></td>
      <td>${formatDate(row.createdAt)} · ${formatTime(row.createdAt)}</td>
      <td><button type="button" class="btn btn-primary btn-sm" data-print-partner-sticker-request="${escapeHtml(row.id)}">Cetak</button></td>
    </tr>`).join("");
    return `<section class="panel sticker-partner-queue-group" style="margin-top:12px">
      <div class="panel-header"><div><h3 class="panel-title">${escapeHtml(group.partnerName)}</h3><div class="panel-subtitle">${integer(uniqueMenuCount)} menu · ${integer(group.requests.length)} pengajuan</div></div><span class="status pending">${integer(totalCopies)} stiker</span></div>
      <div class="table-wrap"><table><thead><tr><th>Menu</th><th>Jumlah cetak</th><th>Waktu pengajuan</th><th>Aksi</th></tr></thead><tbody>${requestRows}</tbody></table></div>
    </section>`;
  }).join("");
  const stickerQueuePanel = profile?.role === "superadmin" ? `<section class="panel" style="margin-bottom:14px">
    ${panelHeader("Antrean pengajuan stiker Mitra", `${integer(pendingStickerRequests.length)} pengajuan dari ${integer(partnerGroups.length)} Mitra`, `<span class="status ${pendingStickerRequests.length ? "pending" : "success"}">${pendingStickerRequests.length ? "MENUNGGU" : "KOSONG"}</span>`)}
    ${groupedQueueHtml || `<div class="table-empty">Belum ada pengajuan cetak stiker dari Mitra.</div>`}
    <div class="helper-text" style="margin-top:12px">Pengajuan dikelompokkan berdasarkan Mitra. Klik Cetak pada menu yang ingin dicetak; jumlah stiker mengikuti permintaan Mitra.</div>
  </section>` : "";
  return `${pageHeading("Cetak stiker", "", `<span class="status neutral">30 × 40 mm</span>`)}
    ${stickerQueuePanel}
    <section class="panel">${panelHeader("Pilih beberapa label", `${integer(menus.length)} menu aktif · ${integer(partners.length)} mitra`)}
      ${menus.length ? `<form id="label-print-form" class="label-selector-grid">
        <div class="form-field label-unified-field"><label for="label-unified-search">Cari mitra / menu / scan QR</label><input id="label-unified-search" type="search" autocomplete="off" placeholder="Cari nama menu atau scan QR..." value=""><div id="label-search-results" class="label-search-results" aria-live="polite"></div></div>
        <div class="label-selection-summary" id="label-selection-summary" style="grid-column:1/-1" hidden></div>
        <div class="label-print-actions"><button class="btn btn-primary" type="submit" ${labelSelections.length ? "" : "disabled"}>Cetak semua label</button></div>
      </form>` : `<div class="table-empty">Belum ada menu aktif yang dapat dicetak.</div>`}
    </section>`;
}

const PARTNER_STICKER_PRINT_STATUS_TTL_MS = 24 * 60 * 60 * 1000;
function isPartnerStickerPrintStatusActive(row, now = Date.now()) {
  if (row?.status !== "printed") return false;
  // The 24-hour window starts only when the admin has completed the print dialog.
  const printedAt = asDate(row.printedAt);
  if (!printedAt || Number.isNaN(printedAt.getTime())) return false;
  const elapsed = now - printedAt.getTime();
  return elapsed < PARTNER_STICKER_PRINT_STATUS_TTL_MS;
}
function partnerStickerStatusSignature() {
  const partnerId = String(profile?.partnerId || "");
  return store.labelPrintRequests.filter(row => row.partnerId === partnerId && row.status === "printed")
    .map(row => `${row.id}:${asDate(row.printedAt)?.getTime() || 0}:${isPartnerStickerPrintStatusActive(row) ? "active" : "expired"}`)
    .sort().join("|");
}

function schedulePartnerStickerStatusExpiry() {
  if (partnerStickerStatusExpiryTimeout !== null) {
    clearTimeout(partnerStickerStatusExpiryTimeout);
    partnerStickerStatusExpiryTimeout = null;
  }
  if (profile?.role !== "partner" || activePage !== "partnerSticker") return;
  const partnerId = String(profile?.partnerId || "");
  const now = Date.now();
  const nextExpiry = store.labelPrintRequests
    .filter(row => row.partnerId === partnerId && row.status === "printed")
    .map(row => asDate(row.printedAt)?.getTime())
    .filter(printedAt => Number.isFinite(printedAt))
    .map(printedAt => printedAt + PARTNER_STICKER_PRINT_STATUS_TTL_MS)
    .filter(expiryAt => expiryAt > now)
    .sort((a, b) => a - b)[0];
  if (!nextExpiry) return;
  partnerStickerStatusExpiryTimeout = setTimeout(() => {
    partnerStickerStatusExpiryTimeout = null;
    if (profile?.role === "partner" && activePage === "partnerSticker") renderPage();
  }, Math.max(0, nextExpiry - Date.now() + 20));
}

function renderPartnerStickerPage() {
  const partnerId = String(profile?.partnerId || "");
  const menus = getPartnerStickerEligibleMenus();
  const requests = store.labelPrintRequests.filter(row => row.partnerId === partnerId);
  const pendingCount = requests.filter(row => row.status === "pending").length;
  const printedCount = requests.filter(isPartnerStickerPrintStatusActive).length;
  lastPartnerStickerStatusSignature = partnerStickerStatusSignature();
  schedulePartnerStickerStatusExpiry();
  const statusBadges = [
    pendingCount > 0 ? `<span class="status pending">Belum dicetak · ${integer(pendingCount)}</span>` : "",
    printedCount > 0 ? `<span class="status success">Sudah dicetak · ${integer(printedCount)}</span>` : ""
  ].filter(Boolean).join("");
  const statusBadgeGroup = statusBadges
    ? `<div style="display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap">${statusBadges}</div>`
    : "";
  const pages = Math.max(1, Math.ceil(menus.length / partnerStickerPageSize));
  partnerStickerCurrentPage = Math.min(Math.max(1, partnerStickerCurrentPage), pages);
  const start = (partnerStickerCurrentPage - 1) * partnerStickerPageSize;
  const visibleMenus = menus.slice(start, start + partnerStickerPageSize);
  const pageNumbers = pages <= 7 ? Array.from({ length: pages }, (_, index) => index + 1)
    : [...new Set([1, Math.max(2, partnerStickerCurrentPage - 1), partnerStickerCurrentPage, Math.min(pages - 1, partnerStickerCurrentPage + 1), pages])].sort((a, b) => a - b);
  const numberedButtons = pageNumbers.map((page, index) => `${index && page - pageNumbers[index - 1] > 1 ? '<span class="page-ellipsis">…</span>' : ""}<button type="button" class="${page === partnerStickerCurrentPage ? "active-page" : ""}" data-partner-sticker-page-number="${page}" aria-current="${page === partnerStickerCurrentPage ? "page" : "false"}">${page}</button>`).join("");
  const pagination = menus.length > partnerStickerPageSize
    ? `<div class="pagination-row"><span class="helper-text">${integer(menus.length)} menu · halaman ${partnerStickerCurrentPage} dari ${pages} · ${partnerStickerPageSize} menu per halaman</span><div class="page-buttons"><button type="button" data-partner-sticker-page="prev" ${partnerStickerCurrentPage <= 1 ? "disabled" : ""} aria-label="Sebelumnya" title="Sebelumnya">‹</button>${numberedButtons}<button type="button" data-partner-sticker-page="next" ${partnerStickerCurrentPage >= pages ? "disabled" : ""} aria-label="Berikutnya" title="Berikutnya">›</button></div></div>`
    : "";
  return `${pageHeading("Cetak stiker", "Ketuk nama menu untuk memasukkan jumlah stiker yang ingin dicetak.", `<span class="status neutral">30 × 40 mm</span>`)}
    <section class="panel">
      ${panelHeader("Daftar menu cetak stiker", `${integer(menus.length)} menu aktif milik Anda`, statusBadgeGroup)}
      ${menus.length ? `<div class="partner-action-menu-grid">${visibleMenus.map(menu => `<button type="button" class="partner-action-menu" data-partner-sticker-menu="${escapeHtml(menu.id)}"><span class="partner-action-menu-copy"><strong class="partner-action-menu-name">${escapeHtml(menu.name || "Menu")}</strong><small class="partner-action-menu-meta">${money(menu.price || 0)}</small></span><span class="partner-action-menu-cta">Pilih menu <span aria-hidden="true">›</span></span></button>`).join("")}</div>${pagination}` : `<div class="table-empty">Belum ada menu aktif yang terhubung dengan akun Mitra ini.</div>`}
    </section>`;
}

function renderPartnerMenu() {
  const ownMenus = store.menus.filter(menu => menu.deleted !== true)
    .sort((a, b) => partnerBranchName(a.branchId).localeCompare(partnerBranchName(b.branchId), "id", { sensitivity: "base" })
      || String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base" }));
  return `${pageHeading("Menu saya", "Daftar katalog produk yang terhubung dengan akun Anda, dipisahkan berdasarkan cabang.")}
    <section class="panel">${panelHeader("Katalog produk", `${integer(ownMenus.length)} menu terdaftar`)}<div class="table-wrap"><table><thead><tr><th>Nama menu</th><th>Cabang</th><th>Harga jual</th></tr></thead><tbody>${ownMenus.map(menu => `<tr><td><strong>${escapeHtml(menu.name)}</strong></td><td>${escapeHtml(partnerBranchName(menu.branchId))}</td><td><span class="partner-menu-price">${money(menu.price)}</span></td></tr>`).join("") || `<tr><td colspan="3" class="table-empty">Belum ada menu yang terhubung dengan akun ini.</td></tr>`}</tbody></table></div><div class="helper-text">Stok dan pengajuan setiap menu dipisahkan berdasarkan cabang. Harga dan data menu dikelola oleh KALAP.</div></section>`;
}

function getPartnerLiveStockRows(dateKey = jakartaDateKey(new Date())) {
  const ownMenus = store.menus.filter(menu => menu.active !== false && menu.deleted !== true);
  const ownMenuIds = new Set(ownMenus.map(menu => menu.id));
  const requests = store.stockRequests.filter(row =>
    ownMenuIds.has(row.menuId)
    && String(row.businessDate || dayKeyFromTimestamp(row.createdAt)) === dateKey
    && ["pending", "revised", "received"].includes(String(row.status || "pending").toLowerCase())
    && row.requestType !== "adjustment"
  );
  const movements = store.dailyStockMovements.filter(row =>
    ownMenuIds.has(row.menuId)
    && movementBusinessDate(row) === dateKey
    && row.voided !== true && row.hiddenFromDaily !== true
    && row.supersededBySuperadminEdit !== true
  );
  const requestedMenuIds = new Set(requests.map(row => row.menuId));
  const receivedMenuIds = new Set(movements.filter(row => row.type === "in").map(row => row.menuId));
  const visibleMenuIds = new Set([...requestedMenuIds, ...receivedMenuIds]);

  return ownMenus.filter(menu => visibleMenuIds.has(menu.id)).map(menu => {
    const menuRequests = requests.filter(row => row.menuId === menu.id);
    const menuMovements = movements.filter(row => row.menuId === menu.id);
    const incoming = menuMovements.filter(row => row.type === "in").reduce((sum, row) => sum + effectiveMovementQty(row), 0);
    const sold = menuMovements.filter(row => row.type === "sale").reduce((sum, row) => sum + Number(row.qty || 0), 0)
      - menuMovements.filter(row => row.type === "sale_cancel").reduce((sum, row) => sum + Number(row.qty || 0), 0);
    const pending = menuRequests.filter(row => ["pending", "revised"].includes(String(row.status || "").toLowerCase()));
    const pendingQty = pending.reduce((sum, row) => sum + Number(row.qty || 0), 0);
    const stock = menuStockForDate(menu, dateKey, false);
    const status = pending.length ? "Menunggu persetujuan" : stock > 0 ? "Tersedia" : "Habis";
    return { menu, incoming, pendingQty, sold: Math.max(0, sold), stock, status, displayedQty: incoming || pendingQty };
  }).sort((a, b) => String(a.menu.name || "").localeCompare(String(b.menu.name || "")));
}

function renderPartnerSales() {
  const today = jakartaDateKey(new Date());
  const rows = getPartnerLiveStockRows(today);
  return `${pageHeading("Penjualan saya", "Stok titipan hari ini yang berubah otomatis setiap ada transaksi.", `<span class="status success"><span class="live-pulse"></span> LIVE REALTIME</span>`)}
    <section class="panel">${panelHeader("Stok produk hari ini", `${integer(rows.length)} menu diajukan atau dimasukkan hari ini`, `<span class="status success">REALTIME</span>`)}
      <div class="table-wrap"><table><thead><tr><th>Nama menu / cabang</th><th>Harga jual</th><th>Stok masuk</th><th>Terjual</th><th>Sisa stok</th><th>Status</th></tr></thead><tbody>${rows.map(row => `<tr><td><strong>${escapeHtml(row.menu.name)}</strong><div class="muted request-extra">Cabang: ${escapeHtml(partnerBranchName(row.menu.branchId))}</div></td><td>${money(row.menu.price)}</td><td><span class="partner-stock-positive">${integer(row.displayedQty)} unit</span>${row.pendingQty > 0 ? `<div class="muted">${integer(row.pendingQty)} menunggu persetujuan</div>` : ""}</td><td>${integer(row.sold)} unit</td><td><strong class="partner-stock-negative">${integer(row.stock)} unit</strong></td><td><span class="status ${row.pendingQty > 0 ? "pending" : row.stock > 0 ? "success" : "inactive"}">${escapeHtml(row.status)}</span></td></tr>`).join("") || `<tr><td colspan="6" class="table-empty">Belum ada menu yang diajukan atau dimasukkan untuk hari ini.</td></tr>`}</tbody></table></div>
      <div class="helper-text">Daftar ini hanya menampilkan menu yang diajukan atau menerima input stok pada hari ini. Sisa stok mengikuti penjualan POS secara realtime.</div>
    </section>`;
}

async function newMenuPageSubmit(event) {
  event.preventDefault();
  if (profile?.role !== "superadmin" || selectedBranchId) return toast("Menu baru hanya dapat dikelola Superadmin dari halaman pusat.", "error");
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const data = Object.fromEntries(new FormData(form));
  const branchId = String(data.branchId || "").trim();
  if (!branches.some(branch => branch.id === branchId && branch.active !== false)) return toast("Pilih cabang aktif terlebih dahulu.", "error");
  const typedPartner = String(data.partnerNameInput || "").trim().toLowerCase();
  const matchedPartner = store.partners.find(row => row.active !== false && String(row.name || "").trim().toLowerCase() === typedPartner);
  if (!matchedPartner) return toast("Pilih nama mitra yang terdaftar dari daftar saran.", "error");
  setBusy(button, true, "Menyimpan...");
  try {
    const result = await callApi("createMenu", {
      branchId, name: String(data.name || "").trim(), partnerId: matchedPartner.id, price: parseMoneyInput(data.price)
    });
    form.reset();
    toast(`Menu ${result.name} berhasil didaftarkan. QR Code dibuat otomatis.`, "success");
  } catch (error) { toast(friendlyError(error), "error"); }
  finally { setBusy(button, false); }
}

function attachPageEvents() {
  $("#retry-branch-migration")?.addEventListener("click", () => { void runInitialBranchMigration(); });
  $("#apply-dashboard-range")?.addEventListener("click", () => {
    const from = $("#dashboard-from")?.value || dashboardFrom;
    const to = $("#dashboard-to")?.value || dashboardTo;
    try { normalizeDateRange(from,to); subscribeDashboardRange(from,to); }
    catch(error) { toast(error.message,"error"); }
  });
  $("#apply-finance-range")?.addEventListener("click", () => {
    const from = $("#finance-from")?.value || "";
    const to = $("#finance-to")?.value || "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return toast("Pilih tanggal awal dan tanggal akhir terlebih dahulu.", "error");
    }
    try {
      const range = normalizeDateRange(from, to);
      financeFromDate = range.from;
      financeToDate = range.to;
      subscribeFinanceRange(financeFromDate, financeToDate, financeChartFromDate, financeChartToDate);
      renderPage();
    } catch (error) { toast(error.message, "error"); }
  });
  $("#finance-branch-chart-mode")?.addEventListener("change", event => {
    const value = event.target.value === "profit" ? "profit" : "omzet";
    if (financeBranchChartMetric === value) return;
    financeBranchChartMetric = value;
    renderPage();
  });
  $("#apply-finance-chart-range")?.addEventListener("click", () => {
    const from = $("#finance-chart-from")?.value || "";
    const to = $("#finance-chart-to")?.value || "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return toast("Pilih tanggal awal dan tanggal akhir grafik terlebih dahulu.", "error");
    }
    try {
      const range = normalizeDateRange(from, to);
      financeChartFromDate = range.from;
      financeChartToDate = range.to;
      financeChartRangeCustomized = true;
      subscribeFinanceRange(financeFromDate, financeToDate, financeChartFromDate, financeChartToDate);
      renderPage();
    } catch (error) { toast(error.message, "error"); }
  });
  $("#finance-book-month")?.addEventListener("change", event => {
    const value = event.target.value || "";
    if (!/^\d{4}-\d{2}$/.test(value) || value > jakartaMonthKey(new Date())) {
      return toast("Pilih bulan yang valid dan tidak melebihi bulan berjalan.", "error");
    }
    financeBookMonth = value;
    manualCashBookFormDate = value === jakartaMonthKey(new Date()) ? jakartaDateKey(new Date()) : `${value}-01`;
    manualCashBookEditingId = "";
    subscribeManualCashBook(value);
    renderPage();
  });
  $("#manual-cash-book-form")?.addEventListener("submit", saveManualCashBookEntry);
  $("#manual-revenue-form")?.addEventListener("submit", saveManualRevenueEntry);
  $("#print-manual-cash-book-pdf")?.addEventListener("click", printManualCashBookPdf);
  $("#manual-cash-book-difference-sign")?.addEventListener("change", updateManualCashBookDifferencePreview);
  $("#manual-cash-book-difference-amount")?.addEventListener("input", updateManualCashBookDifferencePreview);
  updateManualCashBookDifferencePreview();
  $("#manual-cash-book-date")?.addEventListener("change", event => {
    const value = event.target.value || "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.slice(0, 7) !== financeBookMonth) {
      return toast("Tanggal harus berada di bulan pembukuan yang dipilih.", "error");
    }
    manualCashBookFormDate = value;
    const title = $("#manual-cash-book-title");
    if (title && (!title.value.trim() || title.value === title.dataset.generatedTitle)) {
      title.value = manualCashBookTitle(value);
      title.dataset.generatedTitle = manualCashBookTitle(value);
    }
  });
  $("#cancel-manual-cash-book-edit")?.addEventListener("click", () => {
    manualCashBookEditingId = "";
    renderPage();
  });
  $$('[data-edit-cash-book]').forEach(button => button.addEventListener("click", () => editManualCashBookEntry(button.dataset.editCashBook)));
  $$('[data-delete-cash-book]').forEach(button => button.addEventListener("click", () => deleteManualCashBookEntry(button.dataset.deleteCashBook, button)));
  $("#month-select")?.addEventListener("change", event => {
    const value = event.target.value;
    if (!/^\d{4}-\d{2}$/.test(value)) return;
    subscribeMonthData(value);
  });
  $("#chart-days")?.addEventListener("input", event => {
    chartDays = Number(event.target.value);
    $("#chart-days-label").textContent = `${chartDays} hari`;
    destroyCharts(); mountSuperadminCharts();
  });
  $("#history-date")?.addEventListener("change", event => {
    const value = event.target.value;
    if (!value) return;
    historyDate = value;
    historySearchQuery = "";
    historyCurrentPage = 1;
    const newMonth = value.slice(0, 7);
    if (newMonth !== monthKey) subscribeMonthData(newMonth);
    else renderPage();
  });
  $("#history-search")?.addEventListener("input", event => {
    historySearchQuery = event.target.value;
    historyCurrentPage = 1;
    const caret = event.target.selectionStart ?? historySearchQuery.length;
    renderPage();
    const input = $("#history-search");
    if (input) { input.focus(); input.setSelectionRange(caret, caret); }
  });
  $$('[data-history-page]').forEach(button => button.addEventListener("click", () => {
    historyCurrentPage += button.dataset.historyPage === "next" ? 1 : -1;
    renderPage();
  }));
  $$('[data-history-page-number]').forEach(button => button.addEventListener("click", () => {
    historyCurrentPage = Number(button.dataset.historyPageNumber);
    renderPage();
  }));
  $("#create-user-form")?.addEventListener("submit", createUserSubmit);
  $("#profile-form")?.addEventListener("submit", saveOwnProfileSubmit);
  $("#create-partner-form")?.addEventListener("submit", createPartnerSubmit);
  initMoneyInputs();
  $$('[data-partner-stock-menu]').forEach(button => button.addEventListener("click", () => {
    openPartnerQuantityModal("stock", button.dataset.partnerStockMenu);
  }));
  $$('[data-partner-stock-page]').forEach(button => button.addEventListener("click", () => {
    partnerStockRequestCurrentPage += button.dataset.partnerStockPage === "next" ? 1 : -1;
    renderPage();
  }));
  $$('[data-partner-stock-page-number]').forEach(button => button.addEventListener("click", () => {
    partnerStockRequestCurrentPage = Number(button.dataset.partnerStockPageNumber);
    renderPage();
  }));
  $$('[data-partner-sticker-menu]').forEach(button => button.addEventListener("click", () => {
    openPartnerQuantityModal("sticker", button.dataset.partnerStickerMenu);
  }));
  $$('[data-partner-sticker-page]').forEach(button => button.addEventListener("click", () => {
    partnerStickerCurrentPage += button.dataset.partnerStickerPage === "next" ? 1 : -1;
    renderPage();
  }));
  $$('[data-partner-sticker-page-number]').forEach(button => button.addEventListener("click", () => {
    partnerStickerCurrentPage = Number(button.dataset.partnerStickerPageNumber);
    renderPage();
  }));
  $("#new-menu-page-form")?.addEventListener("submit", newMenuPageSubmit);
  $("#request-search")?.addEventListener("input", event => { requestSearchQuery = event.target.value; requestCurrentPage = 1; requestSelectAll = false; renderPage(); const input=$("#request-search"); input?.focus(); input?.setSelectionRange(input.value.length,input.value.length); });
  $("#open-manual-stock-input")?.addEventListener("click", openManualStockInputModal);
  $("#request-select-all")?.addEventListener("change", event => {
    if (!event.target.checked) { requestSelectAll = false; return renderPage(); }
    requestSelectAll = true;
    acceptAllStockRequests(null);
  });
  $$('[data-request-page]').forEach(button => button.addEventListener("click", () => { requestCurrentPage += button.dataset.requestPage === "next" ? 1 : -1; renderPage(); }));
  $$('[data-request-page-number]').forEach(button => button.addEventListener("click", () => { requestCurrentPage = Number(button.dataset.requestPageNumber); renderPage(); }));
  $("#stock-daily-date")?.addEventListener("change", event => {
    if (!event.target.value) return;
    stockDailyDateKey = event.target.value;
    stockDailyCurrentPage = 1;
    stockDailySearchQuery = "";
    requestCurrentPage = 1;
    requestSearchQuery = "";
    requestSelectAll = false;
    if (["superadmin", "spv"].includes(profile?.role)) subscribeStockRequestsForPage(stockDailyDateKey);
    subscribeStockDailyDate(stockDailyDateKey);
  });
  $("#stock-daily-search")?.addEventListener("input", event => {
    stockDailySearchQuery = event.target.value;
    stockDailyCurrentPage = 1;
    const value = event.target.value;
    renderPage();
    const input = $("#stock-daily-search");
    if (input) { input.focus(); input.setSelectionRange(value.length, value.length); }
  });
  $$('[data-stock-daily-page]').forEach(button => button.addEventListener("click", () => {
    stockDailyCurrentPage += button.dataset.stockDailyPage === "next" ? 1 : -1;
    renderPage();
  }));
  $$('[data-stock-daily-page-number]').forEach(button => button.addEventListener("click", () => {
    stockDailyCurrentPage = Number(button.dataset.stockDailyPageNumber); renderPage();
  }));
  $$('[data-edit-daily-stock]').forEach(button => button.addEventListener("click", () => openDailyStockEditModal(button.dataset.editDailyStock)));
  $$('[data-delete-daily-stock]').forEach(button => button.addEventListener("click", () => deleteDailyStockMovement(button.dataset.deleteDailyStock, button)));
  $("#reset-daily-operations")?.addEventListener("click", event => resetDailyOperations(stockDailyDateKey, event.currentTarget));
  $("#closing-search")?.addEventListener("input", event => { closingSearchQuery = event.target.value; closingSummaryPage = 1; renderPage(); const input=$("#closing-search"); input?.focus(); input?.setSelectionRange(input.value.length,input.value.length); });
  $$('[data-closing-history-page]').forEach(button => button.addEventListener("click", () => { closingHistoryPage += button.dataset.closingHistoryPage === "next" ? 1 : -1; renderPage(); }));
  $$('[data-closing-summary-page]').forEach(button => button.addEventListener("click", () => { closingSummaryPage += button.dataset.closingSummaryPage === "next" ? 1 : -1; renderPage(); }));
  $$('[data-view-closing]').forEach(button => button.addEventListener("click", () => setClosingDate(button.dataset.viewClosing)));
  $("#close-day-btn")?.addEventListener("click", event => closeBusinessDay(event.currentTarget));
  $$('[data-open-closing-branch]').forEach(button => button.addEventListener("click", () => switchAdminBranch(button.dataset.openClosingBranch)));
  $("#reopen-day-btn")?.addEventListener("click", event => reopenBusinessDay(event.currentTarget));
  $("#closing-date-select")?.addEventListener("change", event => setClosingDate(event.target.value));
  $("#closing-history-search")?.addEventListener("input",event=>{closingHistorySearchQuery=event.target.value;closingHistoryPage=1;renderPage();const el=$("#closing-history-search");el?.focus();el?.setSelectionRange(el.value.length,el.value.length);});
  $("#partner-transfer-date")?.addEventListener("change", event => subscribePartnerTransferDate(event.target.value));
  $("#partner-transfer-search")?.addEventListener("input",event=>{const q=event.target.value.trim().toLowerCase();$$('[data-transfer-row]').forEach(row=>row.classList.toggle("hidden",!row.dataset.search.includes(q)));});
  $$('[data-copy-bank]').forEach(button=>button.addEventListener("click",async()=>{const partner=store.partners.find(item=>item.id===button.dataset.copyBank);if(!partner)return;const text=`${partner.name}\n${partner.bankName||""} ${partner.accountNumber||""}\n${partner.accountHolder||""}`;try{await navigator.clipboard.writeText(text);toast("Detail rekening disalin.","success");}catch(_){toast(text,"info");}}));
  $$('[data-mark-payout]').forEach(button => button.addEventListener("click", () => markPartnerPayoutPaid(button.dataset.markPayout, button)));
  $$('[data-partner-disposition]').forEach(button => button.addEventListener("click", () => choosePartnerDisposition(button.dataset.partnerDisposition, button)));
  $("#menu-search")?.addEventListener("input", filterMenuRows);
  $("#menu-status-filter")?.addEventListener("change", filterMenuRows);
  $$('[data-menu-list-page]').forEach(button => button.addEventListener("click", () => { menuListCurrentPage += button.dataset.menuListPage === "next" ? 1 : -1; renderPage(); }));
  $("#partner-directory-search")?.addEventListener("input", event => { partnerListSearchQuery = event.target.value; partnerListCurrentPage = 1; renderPage(); const input=$("#partner-directory-search"); input?.focus(); input?.setSelectionRange(input.value.length,input.value.length); });
  $$('[data-partner-list-page]').forEach(button => button.addEventListener("click", () => { partnerListCurrentPage += button.dataset.partnerListPage === "next" ? 1 : -1; renderPage(); }));
  $("#accounts-search")?.addEventListener("input", event => {
    accountsSearchQuery = event.target.value;
    accountsCurrentPage = 1;
    renderPage();
    const input = $("#accounts-search");
    if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  });
  $$('[data-account-page]').forEach(button => button.addEventListener("click", () => {
    accountsCurrentPage += button.dataset.accountPage === "next" ? 1 : -1;
    renderPage();
  }));
  $$('[data-account-page-number]').forEach(button => button.addEventListener("click", () => {
    accountsCurrentPage = Number(button.dataset.accountPageNumber);
    renderPage();
  }));
  $("#checkout-btn")?.addEventListener("click", openPaymentModal);
  $("#pos-menu-search") && initPosMenuSearch();
  $("#pos-transaction-search")?.addEventListener("input", event => {
    posTransactionSearchQuery = event.target.value;
    const caret = event.target.selectionStart ?? posTransactionSearchQuery.length;
    renderPage();
    const input = $("#pos-transaction-search");
    if (input) { input.focus(); input.setSelectionRange(caret, caret); }
  });
  $("#clear-cart-btn")?.addEventListener("click", () => { cart.clear(); renderPage(); });
  $$('[data-cart-inc]').forEach(button => button.addEventListener("click", () => changeCart(button.dataset.cartInc, 1)));
  $$('[data-cart-dec]').forEach(button => button.addEventListener("click", () => changeCart(button.dataset.cartDec, -1)));
  $$('[data-open-modal]').forEach(button => button.addEventListener("click", () => openManagementModal(button.dataset.openModal)));
  $$('[data-edit-menu]').forEach(button => button.addEventListener("click", () => editMenu(button.dataset.editMenu)));
  $$('[data-delete-menu]').forEach(button => button.addEventListener("click", () => deleteMenu(button.dataset.deleteMenu, button)));
  $$('[data-accept-request]').forEach(button => button.addEventListener("click", () => acceptStockRequest(button.dataset.acceptRequest, button)));
  $$('[data-revise-request]').forEach(button => button.addEventListener("click", () => openReviseStockRequestModal(button.dataset.reviseRequest)));
  $$('[data-reject-request]').forEach(button => button.addEventListener("click", () => openRejectStockRequestModal(button.dataset.rejectRequest)));
  $$('[data-edit-received-stock]').forEach(button => button.addEventListener("click", () => openReceivedStockAdjustmentModal(button.dataset.editReceivedStock)));
  $$('[data-print-label]').forEach(button => button.addEventListener("click", () => openLabelModal(button.dataset.printLabel)));
  $$('[data-print-partner-sticker-request]').forEach(button => button.addEventListener("click", () => printPartnerStickerRequest(button.dataset.printPartnerStickerRequest, button)));
  $("#label-print-form")?.addEventListener("submit", handleBulkLabelPrint);
  $("#label-unified-search")?.addEventListener("input", () => {
    labelSearchCurrentPage = 1;
    refreshUnifiedLabelSearch();
  });
  $("#label-unified-search")?.addEventListener("keydown", handleLabelSearchKeydown);
  updateLabelSelectionSummary();
  refreshUnifiedLabelSearch();
  $('[data-export-menus]')?.addEventListener("click", exportMenusCsv);
  $('[data-export-today-menus-pdf]')?.addEventListener("click", exportAvailableMenusPdf);
  $('[data-export-active-menus-pdf]')?.addEventListener("click", () => exportMenusByStatusPdf("active"));
  $('[data-export-inactive-menus-pdf]')?.addEventListener("click", () => exportMenusByStatusPdf("inactive"));
  $("#reset-entire-system")?.addEventListener("click", event => resetEntireSystem(event.currentTarget));
  $$('[data-detail-tx]').forEach(button => button.addEventListener("click", () => showTransactionDetail(button.dataset.detailTx)));
  $$('[data-cancel-tx]').forEach(button => button.addEventListener("click", () => cancelTransactionFromHistory(button.dataset.cancelTx, button)));
  $$('[data-edit-user-name]').forEach(button => button.addEventListener("click", () => editManagedUserName(button.dataset.editUserName)));
  $$('[data-edit-partner]').forEach(button => button.addEventListener("click", () => editPartnerBank(button.dataset.editPartner)));
  $$('[data-delete-partner]').forEach(button => button.addEventListener("click", () => deleteManagedPartner(button.dataset.deletePartner, button)));
  $$('[data-toggle-user]').forEach(button => button.addEventListener("click", () => toggleManagedUser(button.dataset.toggleUser, button.dataset.nextActive === "true", button)));
  $$('[data-delete-user]').forEach(button => button.addEventListener("click", () => deleteManagedUser(button.dataset.deleteUser, button)));
  $$('[data-reset-user]').forEach(button => button.addEventListener("click", () => sendManagedUserPasswordReset(button.dataset.resetUser, button)));
  $$('[data-nav]').forEach(button => button.addEventListener("click", () => showPage(button.dataset.nav)));
}

function addToCart(menuId, focusSearch = false) {
  const menu = store.menus.find(item => item.id === menuId);
  const availableStock = menuStockForDate(menu);
  if (!menu || availableStock < 1) return toast("Stok menu habis.", "error");
  const current = cart.get(menuId);
  if (current && current.qty >= availableStock) return toast("Jumlah melebihi stok yang tersedia.", "error");
  cart.set(menuId, { menuId, name: menu.name, price: Number(menu.price), qty: (current?.qty || 0) + 1 });
  renderPage();
  if (focusSearch) { const input = $("#pos-menu-search"); input?.focus(); input?.select(); }
}
function changeCart(menuId, delta) {
  const row = cart.get(menuId);
  const menu = store.menus.find(item => item.id === menuId);
  if (!row || !menu) return;
  const next = row.qty + delta;
  if (next <= 0) cart.delete(menuId);
  else if (next > menuStockForDate(menu)) return toast("Jumlah melebihi stok yang tersedia.", "error");
  else row.qty = next;
  renderPage();
}

function openPaymentModal() {
  if (busy || !cart.size) return;
  const cartItems=[...cart.values()];
  const total=cartItems.reduce((sum,row)=>sum+row.price*row.qty,0);
  const root=$("#modal-root");
  root.innerHTML=`<div class="modal-backdrop" data-payment-backdrop><section class="modal" role="dialog" aria-modal="true" aria-labelledby="payment-title"><div class="modal-head"><div><h2 id="payment-title">Pilih metode pembayaran</h2><p>Total transaksi: <strong>${money(total)}</strong></p></div><button class="modal-close" data-payment-cancel aria-label="Tutup">×</button></div><div class="payment-choice-grid"><button type="button" class="payment-choice" data-pay-method="cash"><span class="payment-symbol">${PAYMENT_ICONS.cash}</span><span>Tunai</span></button><button type="button" class="payment-choice" data-pay-method="qris"><span class="payment-symbol">${PAYMENT_ICONS.qris}</span><span>QRIS</span></button><button type="button" class="payment-choice" data-pay-method="transfer"><span class="payment-symbol">${PAYMENT_ICONS.transfer}</span><span>Transfer</span></button><button type="button" class="payment-choice operational-choice" data-pay-method="kalap_operational"><span class="payment-symbol">${PAYMENT_ICONS.kalap_operational}</span><span>Operasional</span></button></div><div id="cash-tender-step"></div><div class="form-actions"><button type="button" class="btn btn-light" data-payment-cancel>Kembali</button></div></section></div>`;
  root.querySelectorAll('[data-pay-method]').forEach(button=>button.addEventListener('click',()=>{
    const method=button.dataset.payMethod;
    if(method==='kalap_operational'){
      const box=root.querySelector('#cash-tender-step');
      box.innerHTML=`<div class="cash-tender-box"><div class="cash-payment-total"><span>Total operasional</span><strong>${money(total)}</strong></div><div class="form-field"><label for="operational-payment-note">Catatan penggunaan operasional</label><input id="operational-payment-note" type="text" maxlength="120" autocomplete="off" placeholder="Contoh: sedekah" required></div><button type="button" class="btn btn-primary btn-wide" id="confirm-operational-payment">Konfirmasi operasional</button></div>`;
      const noteInput=box.querySelector('#operational-payment-note');
      const confirmBtn=box.querySelector('#confirm-operational-payment');
      confirmBtn.addEventListener('click',()=>{
        const note=String(noteInput.value||'').trim();
        if(!note){toast('Isi catatan penggunaan operasional terlebih dahulu.','error');noteInput.focus();return;}
        checkout('kalap_operational',null,confirmBtn,note);
      });
      noteInput.focus();
      return;
    }
    if(method!=='cash'){checkout(method);return;}
    const box=root.querySelector('#cash-tender-step');
    box.innerHTML=`<div class="cash-tender-box"><div class="cash-payment-total"><span>Total belanja</span><strong>${money(total)}</strong></div><div class="form-field"><label for="cash-amount-received">Uang diterima (Rp)</label><input id="cash-amount-received" type="text" inputmode="numeric" data-money-input placeholder="Masukkan nominal uang" required></div><div class="cash-change-panel"><span>Kembalian</span><strong id="cash-change-value">${money(0)}</strong></div><button type="button" class="btn btn-primary btn-wide" id="confirm-cash-payment" disabled>Konfirmasi & bayar</button></div>`;
    const input=box.querySelector('#cash-amount-received'), change=box.querySelector('#cash-change-value'), confirmBtn=box.querySelector('#confirm-cash-payment');
    initMoneyInputs(box);
    const updateCashChange=()=>{const received=parseMoneyInput(input.value);const valid=Number.isSafeInteger(received)&&received>=total;const result=valid?received-total:0;change.textContent=money(result);confirmBtn.disabled=!valid;};
    input.addEventListener('input',updateCashChange);
    confirmBtn.addEventListener('click',()=>checkout('cash',parseMoneyInput(input.value),confirmBtn));
    input.focus();
  }));
  root.querySelectorAll('[data-payment-cancel]').forEach(item=>item.addEventListener('click',()=>root.innerHTML=""));
  root.querySelector('[data-payment-backdrop]')?.addEventListener('click',event=>{if(event.target===event.currentTarget)root.innerHTML="";});
}
async function checkout(paymentMethod, amountReceived = null, button = null, operationalNote = "") {
  if (busy || !cart.size) return;
  if (!['cash','qris','transfer','kalap_operational'].includes(paymentMethod)) return toast("Metode pembayaran tidak valid.","error");
  const root=$("#modal-root"); const buttonToBusy=button||root.querySelector(`[data-pay-method="${paymentMethod}"]`);
  if(paymentMethod==='cash'){
    const total=[...cart.values()].reduce((sum,row)=>sum+row.price*row.qty,0);
    amountReceived = parseMoneyInput(amountReceived);
    if(!Number.isSafeInteger(Number(amountReceived))||Number(amountReceived)<total) return toast("Uang diterima belum mencukupi total belanja.","error");
  }
  busy=true;if(buttonToBusy)setBusy(buttonToBusy,true,"Menyimpan...");
  try{
    const payload={items:[...cart.values()].map(row=>({menuId:row.menuId,qty:row.qty})),paymentMethod,...(paymentMethod==='cash'?{amountReceived:Number(amountReceived)}:{}),...(paymentMethod==='kalap_operational'?{operationalNote:String(operationalNote||'').trim()}:{})};
    const result=await callApi("createSale",payload);
    cart.clear();posSearchQuery="";posCurrentPage=1;renderPage();showReceipt(result);
  }catch(error){root.innerHTML="";toast(friendlyError(error),"error");}
  finally{busy=false;}
}

function showReceipt(result) {
  const modal = $("#modal-root");
  const createdAt=result.createdAt||new Date();
  const totalQty=(result.items||[]).reduce((sum,item)=>sum+Number(item.qty||0),0);
  modal.innerHTML = `<div class="modal-backdrop receipt-stage"><div class="receipt-view" role="dialog" aria-modal="true" aria-label="Resi transaksi">
    <div class="receipt-paper"><div class="receipt-brand">KALAP.</div><div class="receipt-subtitle">BUKTI PEMBELIAN</div><div class="receipt-dash"></div>
      <div class="receipt-meta"><span>No. Transaksi</span><strong>${escapeHtml(result.transactionCode||"—")}</strong></div>
      <div class="receipt-meta"><span>Tanggal</span><span>${formatDate(createdAt,{day:"2-digit",month:"short",year:"numeric"})}</span></div>
      <div class="receipt-meta"><span>Waktu</span><span>${formatTime(createdAt)} WIB</span></div>
      <div class="receipt-meta"><span>Kasir</span><span>${escapeHtml(result.cashierName||profile.displayName||"KALAP")}</span></div>
      <div class="receipt-dash"></div>
      ${(result.items||[]).map(item=>`<div class="receipt-item"><div><strong>${escapeHtml(item.name)}</strong><small>${integer(item.qty)} x ${money(item.price)}</small></div><strong>${money(item.subtotal)}</strong></div>`).join("")}
      <div class="receipt-dash"></div>
      <div class="receipt-meta"><span>Total item</span><strong>${integer(totalQty)}</strong></div>
      <div class="receipt-grand-total"><span>TOTAL</span><strong>${money(result.total)}</strong></div>
      ${result.paymentMethod === "cash" ? `<div class="receipt-meta"><span>Uang diterima</span><strong>${money(result.amountReceived)}</strong></div><div class="receipt-meta"><span>Kembalian</span><strong>${money(result.changeAmount)}</strong></div>` : ""}
      <div class="receipt-dash"></div>
      <div class="receipt-meta"><span>${result.paymentMethod === "kalap_operational" ? "Penanggung biaya" : "Metode pembayaran"}</span><strong>${escapeHtml(paymentMethodLabel(result.paymentMethod))}</strong></div>
      ${result.paymentMethod === "kalap_operational" && result.operationalNote ? `<div class="receipt-meta"><span>Catatan operasional</span><strong>${escapeHtml(result.operationalNote)}</strong></div>` : ""}
      <div class="receipt-dash"></div><div class="receipt-thanks">TERIMA KASIH<br><small>Selamat menikmati pesanan Anda.</small></div>
    </div>
    <button type="button" class="btn btn-primary btn-wide" id="receipt-back">← Kembali ke POS</button>
  </div></div>`;
  modal.querySelector("#receipt-back").addEventListener("click",()=>{modal.innerHTML="";showPage("pos");});
}

async function cancelTransactionFromHistory(transactionId, button) {
  const transaction = store.transactions.find(item => item.id === transactionId);
  if (!transaction || transaction.status !== "completed") return toast("Transaksi ini sudah diproses atau tidak dapat dibatalkan.", "error");
  const itemSummary = (transaction.items || []).map(item => `${item.name} (${integer(item.qty)} unit)`).join(", ");
  const message = `Batalkan transaksi ${transaction.transactionCode || transactionId}?\n\n${itemSummary}\nTotal ${money(transaction.total)}\n\nStok akan dikembalikan ke POS dan catatan penjualan terkait ditandai batal.`;
  if (!await kalapConfirm(message, { title: "Batalkan transaksi", confirmText: "Ya, batalkan", danger: true })) return;
  setBusy(button, true, "Membatalkan...");
  try {
    const result = await callApi("cancelSale", { transactionId, reason: "Dibatalkan melalui riwayat transaksi." });
    $("#modal-root").innerHTML = "";
    toast(`Transaksi ${result.transactionCode} dibatalkan. Stok berhasil dikembalikan.`, "success");
    renderPage();
  } catch (error) { toast(friendlyError(error), "error"); }
  finally { setBusy(button, false); }
}

function showTransactionDetail(transactionId) {
  const tx = store.transactions.find(item => item.id === transactionId);
  if (!tx) return toast("Detail transaksi tidak ditemukan pada periode ini.", "error");
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-detail-backdrop><section class="modal"><div class="modal-head"><div><h2>Detail transaksi</h2><p>${escapeHtml(tx.transactionCode || tx.id)} · ${formatDate(tx.createdAt)} ${formatTime(tx.createdAt)}</p></div><button class="modal-close" data-detail-close>×</button></div><div class="receipt-box"><div class="receipt-line"><span>Kasir</span><strong>${escapeHtml(tx.cashierName || "—")}</strong></div><div class="receipt-line"><span>${tx.paymentMethod === "kalap_operational" ? "Penanggung biaya" : "Pembayaran"}</span><strong>${escapeHtml(paymentMethodLabel(tx.paymentMethod))}</strong></div>${(tx.items || []).map(item=>`<div class="receipt-line" style="align-items:flex-start"><span><strong>${escapeHtml(item.name)}</strong><br>${integer(item.qty)} × ${money(item.price)}<br><small>Stok: ${integer(item.stockBefore)} → ${integer(item.stockAfter)}</small></span><strong>${money(item.subtotal)}</strong></div>`).join("")}<div class="receipt-line receipt-total"><span>Total</span><strong>${money(tx.total)}</strong></div></div>${tx.status === "cancelled" ? `<div class="transaction-cancel-note">Transaksi dibatalkan oleh ${escapeHtml(tx.cancelledByName || "tim KALAP")}. Stok telah dikembalikan ke POS.</div>` : ""}<div class="form-actions">${tx.status === "completed" && (['superadmin','spv'].includes(profile?.role) || (profile?.role === 'cashier' && tx.cashierUid === profile.uid && Boolean(tx.cashflowId) && Array.isArray(tx.partnerSaleIds))) ? `<button class="btn btn-danger" data-cancel-tx="${tx.id}">Batalkan transaksi</button>` : ""}<button class="btn btn-primary" data-detail-close>Tutup</button></div></section></div>`;
  root.querySelector('[data-cancel-tx]')?.addEventListener("click", event => cancelTransactionFromHistory(tx.id, event.currentTarget));
  root.querySelectorAll("[data-detail-close], [data-detail-backdrop]").forEach(item=>item.addEventListener("click",event=>{if(event.target===item||item.matches("[data-detail-close]"))root.innerHTML="";}));
}

function openManagementModal(type) {
  const root = $("#modal-root");
  if (type === "partner") {
    root.innerHTML = `<div class="modal-backdrop" data-modal-backdrop><section class="modal"><div class="modal-head"><div><h2>Tambah mitra</h2></div><button class="modal-close" data-modal-close>×</button></div><form id="create-partner-form"><div class="form-field"><label>Nama lengkap</label><input name="displayName" required maxlength="80" autocomplete="name" placeholder="Nama lengkap mitra"></div><div class="form-field"><label>Email login</label><input name="email" type="email" required autocomplete="username" placeholder="nama@email.com"></div><div class="form-field"><label>Kata sandi</label><div class="password-wrap"><input id="create-partner-password" name="password" type="password" minlength="8" required autocomplete="new-password" placeholder="Minimal 8 karakter"><button type="button" class="password-toggle" data-password-toggle="create-partner-password" data-password-toggle-text="true" aria-controls="create-partner-password" aria-label="Tampilkan kata sandi" aria-pressed="false">Lihat</button></div></div><div class="form-field"><label>Bank</label><input name="bankName" required maxlength="50" placeholder="Contoh: BCA / BRI / Mandiri"></div><div class="form-field"><label>Norek</label><input name="accountNumber" required inputmode="numeric" maxlength="40" placeholder="Nomor rekening"></div><div class="form-field"><label>Nama pemilik</label><input name="accountHolder" required maxlength="80" placeholder="Nama pemilik rekening"></div><div class="form-actions"><button type="button" class="btn btn-light" data-modal-close>Batal</button><button class="btn btn-primary" type="submit">Simpan mitra</button></div></form></section></div>`;
    root.querySelector("#create-partner-form").addEventListener("submit", createPartnerSubmit);

  }
  root.querySelectorAll("[data-modal-close], [data-modal-backdrop]").forEach(item=>item.addEventListener("click", event=>{ if(event.target===item || item.matches("[data-modal-close]")) root.innerHTML=""; }));
}
async function deleteMenu(menuId, button) {
  if (profile?.role !== "superadmin") return toast("Hanya Superadmin yang dapat menghapus menu.", "error");
  const menu = store.menus.find(item => item.id === menuId);
  if (!menu) return toast("Menu tidak ditemukan.", "error");
  const message = `Hapus menu ${menu.name}? Dokumen menu akan dihapus dari koleksi aktif dan salinan lengkapnya dipindahkan ke arsip. Menu tidak lagi tampil di POS/katalog/cetak label. Riwayat penjualan dan pergerakan stok tetap dipertahankan untuk audit.`;
  if (!await kalapConfirm(message, { title: "Hapus menu", confirmText: "Hapus menu", danger: true })) return;
  setBusy(button, true, "Menghapus...");
  try {
    beginDestructiveMutation();
    await callApi("deleteMenu", { menuId });
    store.menus = store.menus.filter(item => item.id !== menuId);
    if (menusLoaded) updateDailyCacheRows("menus", store.menus);
    toast(`Menu ${menu.name} berhasil dihapus dari katalog aktif.`, "success");
    renderPage();
  } catch (error) { toast(friendlyError(error), "error"); }
  finally { setBusy(button, false); }
}

function editMenu(menuId) {
  const menu = store.menus.find(item=>item.id===menuId);
  if (!menu) return;
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-modal-backdrop><section class="modal"><div class="modal-head"><div><h2>Edit menu</h2><p>Perubahan harga dan status berlaku setelah disimpan.</p></div><button class="modal-close" data-modal-close>×</button></div><form id="edit-menu-form"><div class="form-field"><label>Nama menu</label><input name="name" value="${escapeHtml(menu.name)}" maxlength="80" required></div><div class="form-field"><label>Harga jual (Rp)</label><input name="price" type="text" inputmode="numeric" data-money-input value="${formatMoneyInput(menu.price)}" required></div><div class="form-field"><label>Status</label><select name="active"><option value="true" ${menu.active!==false?"selected":""}>Aktif</option><option value="false" ${menu.active===false?"selected":""}>Nonaktif</option></select></div><div class="form-actions"><button type="button" class="btn btn-light" data-modal-close>Batal</button><button class="btn btn-primary" type="submit">Simpan perubahan</button></div></form></section></div>`;
  initMoneyInputs(root);
  root.querySelector("#edit-menu-form").addEventListener("submit", async event=>{
    event.preventDefault(); const form=event.currentTarget; const button=form.querySelector("button[type=submit]"); setBusy(button,true);
    try { const data=Object.fromEntries(new FormData(form)); await callApi("updateMenu", { menuId, name:data.name, category:menu.category || "", price:parseMoneyInput(data.price), active:data.active==="true" }); root.innerHTML=""; toast("Menu berhasil diperbarui.","success"); }
    catch(error){toast(friendlyError(error),"error");} finally{setBusy(button,false);}
  });
  root.querySelectorAll("[data-modal-close], [data-modal-backdrop]").forEach(item=>item.addEventListener("click",event=>{if(event.target===item||item.matches("[data-modal-close]"))root.innerHTML="";}));
}

function editPartnerBank(partnerId) {
  requireRole("superadmin");
  const partner=store.partners.find(item=>item.id===partnerId);if(!partner)return;
  const root=$("#modal-root");
  root.innerHTML=`<div class="modal-backdrop" data-partner-edit-backdrop><section class="modal"><div class="modal-head"><div><h2>Rekening mitra</h2><p>${escapeHtml(partner.name)}</p></div><button class="modal-close" data-partner-edit-close>×</button></div><form id="partner-bank-form"><div class="form-field"><label>Nama bank</label><input name="bankName" value="${escapeHtml(partner.bankName||"")}" placeholder="BCA / BRI / Mandiri"></div><div class="form-field"><label>Nomor rekening</label><input name="accountNumber" inputmode="numeric" value="${escapeHtml(partner.accountNumber||"")}"></div><div class="form-field"><label>Nama pemilik rekening</label><input name="accountHolder" value="${escapeHtml(partner.accountHolder||"")}"></div><div class="form-actions"><button type="button" class="btn btn-light" data-partner-edit-close>Batal</button><button type="submit" class="btn btn-primary">Simpan rekening</button></div></form></section></div>`;
  root.querySelector("#partner-bank-form").addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget;const button=form.querySelector('[type="submit"]');const data=Object.fromEntries(new FormData(form));setBusy(button,true,"Menyimpan...");try{await updateDoc(doc(db,"partners",partnerId),{bankName:String(data.bankName||"").trim(),accountNumber:String(data.accountNumber||"").trim(),accountHolder:String(data.accountHolder||"").trim(),updatedAt:serverTimestamp(),updatedBy:profile.uid});root.innerHTML="";toast("Rekening mitra berhasil diperbarui.","success");}catch(error){toast(friendlyError(error),"error");}finally{setBusy(button,false);}});
  root.querySelectorAll("[data-partner-edit-close],[data-partner-edit-backdrop]").forEach(el=>el.addEventListener("click",e=>{if(e.target===el||el.matches("[data-partner-edit-close]"))root.innerHTML="";}));
}

async function createPartnerSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const data = Object.fromEntries(new FormData(form));
  data.displayName = String(data.displayName || "").trim();
  data.email = String(data.email || "").trim().toLowerCase();
  data.password = String(data.password || "");
  data.bankName = String(data.bankName || "").trim();
  data.accountNumber = String(data.accountNumber || "").trim();
  data.accountHolder = String(data.accountHolder || "").trim();
  if (data.password.length < 8) return toast("Kata sandi minimal 8 karakter.", "error");
  if (!data.displayName || !data.email || !data.bankName || !data.accountNumber || !data.accountHolder) {
    return toast("Lengkapi seluruh data mitra terlebih dahulu.", "error");
  }
  setBusy(button, true, "Membuat akun...");
  try {
    await callApi("createManagedUser", { ...data, role: "partner" });
    form.reset();
    $("#modal-root").innerHTML = "";
    toast("Akun login dan data Mitra berhasil dibuat.", "success");
    if (activePage !== "partners") showPage("partners");
  } catch (error) {
    toast(friendlyError(error), "error");
  } finally {
    setBusy(button, false);
  }
}
async function createUserSubmit(event) {
  event.preventDefault(); const form=event.currentTarget; const button=form.querySelector("button[type=submit]"); const data=Object.fromEntries(new FormData(form));
  setBusy(button,true);
  try { await callApi("createManagedUser", data); form.reset(); toast(data.role==="partner"?"Akun Mitra dibuat dan data mitra otomatis terhubung.":"Akun berhasil dibuat. Sampaikan email dan kata sandi awal secara pribadi.","success"); }
  catch(error){toast(friendlyError(error),"error");} finally{setBusy(button,false);}
}
async function choosePartnerDisposition(disposition, button) {
  if (profile?.role !== "partner" || !profile.partnerId) return;
  if (!["share", "pickup"].includes(disposition)) return;
  const summary = store.partnerDailySummary;
  if (!summary || summary.status !== "closed") return toast("Ringkasan closing hari ini belum tersedia.", "error");
  const hasDailyTitipan = (summary.items || []).some(item =>
    Number(item.receivedQty || 0) > 0 || Number(item.soldQty || 0) > 0 || Number(item.remainingStock || 0) > 0
  );
  if (!hasDailyTitipan) return toast("Tidak ada titipan atau stok masuk hari ini. Pilihan Bagikan/Jemput tidak tersedia.", "error");
  const label = disposition === "share" ? "Bagikan sisa produk" : "Jemput sisa produk";
  if (!await kalapConfirm(`Konfirmasi pilihan: ${label}? Pilihan ini akan langsung terlihat oleh SPV.`, {title:"Konfirmasi sisa produk", confirmText:"Kirim pilihan"})) return;
  setBusy(button, true, "Menyimpan...");
  try {
    await updateDoc(doc(db, "dailyClosings", summary.dateKey, "partnerSummaries", profile.partnerId), {
      disposition,
      dispositionAt: serverTimestamp(),
      dispositionByUid: profile.uid,
      dispositionByName: profile.displayName || profile.email || "Mitra",
      updatedAt: serverTimestamp()
    });
    toast(`Pilihan “${disposition === "share" ? "Bagikan" : "Jemput"}” berhasil dikirim ke SPV.`, "success");
  } catch (error) { toast(friendlyError(error), "error"); }
  finally { setBusy(button, false); }
}

async function reopenBusinessDay(button) {
  requireRole("superadmin");
  const dateKey = selectedClosingDateKey || jakartaDateKey(new Date());
  const currentDayKey = jakartaDateKey(new Date());
  const isHistoricalClosing = dateKey !== currentDayKey;
  const headerRef = doc(db, "dailyClosings", dateKey);
  const actorName = profile.displayName || profile.email || "Superadmin";
  let restoreStarted = false;
  try {
    const initial = await getDocFromServer(headerRef);
    if (!initial.exists()) return toast("Data closing pada tanggal yang dipilih tidak ditemukan.", "error");
    const initialStatus = String(initial.data().status || "");
    if (initialStatus === "reopened") return toast("Closing pada tanggal ini sudah dibatalkan.", "success");
    if (!['closed', 'reopening'].includes(initialStatus)) {
      return toast(initialStatus === "closing" ? "Closing masih sedang diproses. Tunggu sampai selesai." : "Hanya closing yang sudah selesai yang dapat dibatalkan.", "error");
    }
    if (isHistoricalClosing) {
      const ok = await kalapConfirm(
        `Batalkan status closing untuk ${formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" })}?\n\nKarena tanggal ini sudah berlalu, stok dan transaksi hari berjalan tidak akan diubah. Ringkasan closing historis tetap disimpan sebagai arsip.`,
        { title: "Batalkan closing tanggal sebelumnya", confirmText: "Ya, batalkan closing", danger: true }
      );
      if (!ok) return;
      setBusy(button, true, "Membatalkan closing...");
      await runTransaction(db, async tx => {
        const current = await tx.get(headerRef);
        if (!current.exists()) throw new Error("Data closing tidak ditemukan.");
        const status = String(current.data().status || "");
        if (status === "reopened") return;
        if (!["closed", "reopening"].includes(status)) throw new Error("Status closing tidak dapat dibatalkan.");
        tx.update(headerRef, {
          status: "reopened",
          reopenedAt: serverTimestamp(),
          reopenedByUid: profile.uid,
          reopenedByName: actorName,
          historicalCancelOnly: true,
          updatedAt: serverTimestamp()
        });
      });
      subscribeClosingSummaries(dateKey);
      toast(`Status closing ${dateKey} berhasil dibatalkan. Stok hari berjalan tetap aman.`, "success");
      renderPage();
      return;
    }
    const ok = await kalapConfirm(
      `Batalkan closing untuk ${formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" })}?\n\nSaldo stok Mitra akan dikembalikan seperti tepat sebelum closing. Kunci transaksi pada tanggal tersebut dibuka kembali sehingga transaksi tambahan, input stok, dan pengajuan Mitra dapat dilakukan. Transaksi dan riwayat yang sudah ada tidak dihapus. Setelah selesai, kamu bisa melakukan closing lagi.`,
      { title: "Batalkan closing harian", confirmText: "Ya, batalkan closing", danger: true }
    );
    if (!ok) return;

    setBusy(button, true, "Membuka kembali hari...");

    // Pasang status reopening terlebih dahulu agar proses lain tetap terkunci
    // selama stok dan ringkasan dipulihkan. Status ini aman untuk dicoba ulang.
    await runTransaction(db, async tx => {
      const current = await tx.get(headerRef);
      if (!current.exists()) throw new Error("Data closing tidak ditemukan.");
      const status = String(current.data().status || "");
      if (status === "reopened") return;
      if (status === "closing") throw new Error("Closing masih berjalan. Tunggu sampai prosesnya selesai.");
      if (!['closed', 'reopening'].includes(status)) throw new Error("Status closing tidak dapat dibatalkan.");
      if (status === "closed") {
        tx.update(headerRef, {
          status: "reopening",
          reopeningAt: serverTimestamp(),
          reopeningByUid: profile.uid,
          reopeningByName: actorName,
          updatedAt: serverTimestamp()
        });
      }
    });

    const headerSnap = await getDocFromServer(headerRef);
    if (!headerSnap.exists()) throw new Error("Data closing hilang saat proses pemulihan.");
    const header = headerSnap.data();
    let stockSnapshots = Array.isArray(header.stockBeforeClosing) ? header.stockBeforeClosing : [];
    let usedLegacySummary = false;

    // Closing yang dibuat sebelum fitur snapshot dipasang belum memiliki
    // stockBeforeClosing. Pulihkan dari sisa per menu dalam partnerSummaries.
    const currentMenusSnap = await getDocs(branchQuery("menus"));
    if (!stockSnapshots.length) {
      // Penutupan versi lama belum menyimpan snapshot khusus pada header.
      // Ambil sisa menu dari ringkasan lama; untuk menu legacy yang tidak ikut
      // diringkas (mis. partnerId kosong) rekonstruksi dari ledger pergerakan.
      const [summarySnap, movementsByTimeSnap, movementsByDateSnap] = await Promise.all([
        getDocs(collection(db, "dailyClosings", dateKey, "partnerSummaries")),
        getDocs(branchQuery("stockMovements",
          where("createdAt", ">=", Timestamp.fromDate(dateFromKey(dateKey))),
          where("createdAt", "<", Timestamp.fromDate(new Date(dateFromKey(dateKey).getTime() + 86400000))), limit(10000))),
        getDocs(branchQuery("stockMovements", where("businessDate", "==", dateKey), limit(10000)))
      ]);
      const summaryStockByMenu = new Map();
      summarySnap.docs.forEach(summary => (summary.data().items || []).forEach(item => {
        if (item?.menuId) summaryStockByMenu.set(String(item.menuId), Math.max(0, Number(item.remainingStock || 0)));
      }));
      const movementDocs = new Map();
      [movementsByTimeSnap, movementsByDateSnap].forEach(snap => snap.docs.forEach(item => movementDocs.set(item.id, item.data())));
      const ledgerStockByMenu = new Map();
      for (const movement of movementDocs.values()) {
        if (!movementBelongsToBusinessDate(movement, dateKey)) continue;
        const menuId = String(movement.menuId || "");
        if (!menuId) continue;
        ledgerStockByMenu.set(menuId, (ledgerStockByMenu.get(menuId) || 0) + movementStockDelta(movement));
      }
      stockSnapshots = currentMenusSnap.docs
        .filter(item => isPartnerStockMenu(item.data()))
        .map(item => {
          const menuId = item.id;
          const reconstructed = summaryStockByMenu.has(menuId)
            ? summaryStockByMenu.get(menuId)
            : Math.max(0, Number(ledgerStockByMenu.get(menuId) || 0));
          return { menuId, stock: reconstructed, stockBusinessDate: dateKey };
        });
      usedLegacySummary = true;
      if (!stockSnapshots.length && Number(header.totalRemaining || 0) > 0) {
        throw new Error("Data sisa stok closing lama tidak ditemukan pada ringkasan maupun riwayat pergerakan. Pembatalan dihentikan agar saldo tidak dipulihkan dengan angka tebakan.");
      }
    }

    const existingMenuIds = new Set(currentMenusSnap.docs.map(item => item.id));
    const uniqueSnapshots = new Map();
    for (const item of stockSnapshots) {
      const menuId = String(item?.menuId || "").trim();
      if (!menuId || !existingMenuIds.has(menuId)) continue;
      const stock = Number(item.stock);
      if (!Number.isSafeInteger(stock) || stock < 0) throw new Error(`Snapshot stok untuk menu ${menuId} tidak valid. Pemulihan dihentikan agar saldo tidak salah.`);
      uniqueSnapshots.set(menuId, { menuId, stock, stockBusinessDate: dateKey });
    }

    restoreStarted = true;
    const restoreRows = [...uniqueSnapshots.values()];
    for (let i = 0; i < restoreRows.length; i += 450) {
      const batch = writeBatch(db);
      restoreRows.slice(i, i + 450).forEach(item => {
        batch.update(doc(db, "menus", item.menuId), {
          stock: item.stock,
          stockBusinessDate: item.stockBusinessDate,
          updatedAt: serverTimestamp()
        });
      });
      await batch.commit();
    }

    const summarySnap = await getDocs(collection(db, "dailyClosings", dateKey, "partnerSummaries"));
    for (let i = 0; i < summarySnap.docs.length; i += 450) {
      const batch = writeBatch(db);
      summarySnap.docs.slice(i, i + 450).forEach(summary => {
        batch.update(summary.ref, {
          status: "reopened",
          disposition: "pending",
          dispositionAt: null,
          dispositionByUid: null,
          dispositionByName: null,
          reopenedAt: serverTimestamp(),
          reopenedByUid: profile.uid,
          updatedAt: serverTimestamp()
        });
      });
      await batch.commit();
    }

    await updateDoc(headerRef, {
      status: "reopened",
      reopenedAt: serverTimestamp(),
      reopenedByUid: profile.uid,
      reopenedByName: actorName,
      restoredMenuCount: restoreRows.length,
      legacySummaryRestore: usedLegacySummary,
      updatedAt: serverTimestamp()
    });

    selectedClosingDateKey = dateKey;
    closingSearchQuery = "";
    closingHistoryPage = 1;
    closingSummaryPage = 1;
    subscribeClosingSummaries(dateKey);
    toast(`Closing ${dateKey} dibatalkan. ${integer(restoreRows.length)} saldo menu dipulihkan dan tanggal tersebut sudah dibuka kembali.`, "success");
    renderPage();
  } catch (error) {
    console.error("Reopen daily closing failed", error);
    // Status reopening sengaja dipertahankan bila pemulihan sempat berjalan.
    // Operator dapat menekan tombol Lanjutkan Pembatalan; penulisan saldo aman
    // diulang karena semua nilainya berasal dari snapshot tetap.
    toast(`Pembatalan closing gagal${restoreStarted ? " saat memulihkan stok" : ""}: ${friendlyError(error)}. ${restoreStarted ? "Tanggal tetap terkunci; tekan Lanjutkan Pembatalan setelah masalah diatasi." : "Closing belum dibuka kembali."}`, "error");
  } finally {
    setBusy(button, false);
  }
}

async function closeBusinessDay(button) {
  requireRole("superadmin", "spv");
  if (profile?.role === "superadmin" && !selectedBranchId) return closeAllBranchesBusinessDay(button);
  return closeBusinessDayForBranch(button, effectiveBranchId(), { confirmed: false, manageBusy: true, notify: true });
}

async function closeAllBranchesBusinessDay(button) {
  requireRole("superadmin");
  const dateKey = selectedClosingDateKey || jakartaDateKey(new Date());
  const todayKey = jakartaDateKey(new Date());
  if (dateKey > todayKey) return toast("Tanggal yang akan datang belum dapat di-closing.", "error");
  let branchList = branches.filter(branch => branch.active !== false);
  try {
    const freshBranches = await getDocsFromServer(firestoreQuery(collection(db, "branches"), limit(200)));
    branchList = freshBranches.docs.map(item => ({ id: item.id, ...item.data() })).filter(item => item.active !== false);
    branches = branchList;
  } catch (error) {
    console.error("Unable to refresh branches before central closing", error);
    return toast(`Daftar cabang gagal dimuat: ${friendlyError(error)}`, "error");
  }
  if (!branchList.length) return toast("Belum ada cabang aktif untuk di-closing.", "error");
  // Periksa status dalam kelompok kecil agar pusat tidak membuka ratusan read
  // sekaligus ketika jumlah cabang bertambah.
  const statusChecks = [];
  for (let offset = 0; offset < branchList.length; offset += 20) {
    const slice = branchList.slice(offset, offset + 20);
    const checked = await Promise.all(slice.map(async branch => {
      const id = branchClosingId(dateKey, branch.id);
      try {
        const snap = await getDocFromServer(firestoreDoc(db, "dailyClosings", id));
        return { branch, status: snap.exists() ? String(snap.data().status || "open") : "open" };
      } catch (error) {
        return { branch, status: "unavailable", error };
      }
    }));
    statusChecks.push(...checked);
  }
  const toClose = statusChecks.filter(row => !["closed", "closing", "reopening"].includes(row.status));
  const alreadyClosed = statusChecks.filter(row => row.status === "closed").length;
  const inProgress = statusChecks.filter(row => ["closing", "reopening"].includes(row.status)).length;
  const unavailable = statusChecks.filter(row => row.status === "unavailable");
  if (unavailable.length) {
    return toast(`Status ${unavailable.length} cabang belum dapat diperiksa. Tidak ada closing yang dijalankan agar tidak menutup cabang secara keliru.`, "error");
  }
  if (!toClose.length) {
    return toast(alreadyClosed === branchList.length
      ? `Semua ${branchList.length} cabang sudah closing. Tidak ada proses yang diulang.`
      : `Tidak ada cabang yang bisa diproses sekarang. ${alreadyClosed} sudah closing dan ${inProgress} sedang diproses.`, "info");
  }
  const isHistorical = dateKey < todayKey;
  const label = formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" });
  const ok = await kalapConfirm(
    `Jalankan closing pusat untuk ${toClose.length} dari ${branchList.length} cabang pada ${label}?

${alreadyClosed} cabang yang sudah ditutup oleh SPV/Superadmin akan dilewati. ${inProgress} cabang yang sedang diproses juga dilewati.

${isHistorical ? "Closing historis hanya membuat arsip dan tidak mengubah stok atau transaksi hari berjalan." : "Cabang yang diproses akan dikunci dari transaksi baru dan saldo stok harian Mitra akan ditutup seperti proses closing SPV."}`,
    { title: "Closing seluruh cabang", confirmText: `Tutup ${toClose.length} cabang`, danger: !isHistorical }
  );
  if (!ok) return;
  setBusy(button, true, "Menutup cabang...");
  const results = [];
  try {
    for (const row of toClose) {
      const result = await closeBusinessDayForBranch(button, row.branch.id, { confirmed: true, manageBusy: false, notify: false });
      results.push({ branch: row.branch, result });
    }
    const closed = results.filter(row => row.result?.status === "closed").length;
    const failed = results.filter(row => row.result?.status === "failed");
    const skipped = results.filter(row => row.result?.status === "skipped").length;
    const failedNames = failed.map(row => row.branch.name || row.branch.id).slice(0, 4).join(", ");
    if (failed.length) {
      toast(`Closing pusat selesai sebagian: ${closed} cabang ditutup, ${alreadyClosed} sudah ditutup sebelumnya, ${inProgress + skipped} dilewati, ${failed.length} gagal${failedNames ? ` (${failedNames})` : ""}. Periksa detail error pada Console.`, "error");
    } else {
      toast(`Closing pusat selesai: ${closed} cabang ditutup, ${alreadyClosed} sudah ditutup sebelumnya, ${inProgress + skipped} dilewati.`, "success");
    }
    renderPage();
  } finally {
    setBusy(button, false);
  }
}

async function closeBusinessDayForBranch(button, branchId, options = {}) {
  requireRole("superadmin", "spv");
  const { confirmed = false, manageBusy = true, notify = true } = options;
  const resolvedBranchId = String(branchId || "").trim();
  if (!resolvedBranchId) {
    const error = new Error("Penutupan harus memiliki cabang yang jelas.");
    if (notify) toast(error.message, "error");
    return { status: "failed", error };
  }
  const todayKey = jakartaDateKey(new Date());
  const dateKey = selectedClosingDateKey || todayKey;
  const isHistoricalClosing = dateKey < todayKey;
  if (dateKey > todayKey) {
    if (notify) toast("Tanggal yang akan datang belum dapat di-closing.", "error");
    return { status: "failed", error: new Error("Tanggal yang akan datang belum dapat di-closing.") };
  }
  if (isHistoricalClosing && profile?.role !== "superadmin") {
    const error = new Error("Closing untuk tanggal sebelumnya hanya dapat dilakukan Superadmin.");
    if (notify) toast(error.message, "error");
    return { status: "failed", error };
  }
  const headerId = branchClosingId(dateKey, resolvedBranchId);
  const headerRef = firestoreDoc(db, "dailyClosings", headerId);
  try {
    const existingSnap = await getDocFromServer(headerRef);
    const existingStatus = existingSnap.exists() ? String(existingSnap.data().status || "open") : "open";
    if (existingStatus === "closed") {
      if (notify) toast(`Closing ${dateKey} untuk cabang ini sudah selesai.`, "info");
      return { status: "skipped", reason: "already-closed" };
    }
    if (["closing", "reopening"].includes(existingStatus)) {
      if (notify) toast(`Closing ${dateKey} untuk cabang ini sedang diproses.`, "info");
      return { status: "skipped", reason: "in-progress" };
    }
  } catch (error) {
    if (notify) toast(`Status closing cabang gagal diperiksa: ${friendlyError(error)}`, "error");
    return { status: "failed", error };
  }
  const branchName = branches.find(item => item.id === resolvedBranchId)?.name || resolvedBranchId;
  const dateLabel = formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" });
  const confirmMessage = isHistoricalClosing
    ? `Buat closing historis untuk ${branchName} pada ${dateLabel}?\n\nSistem akan merekap transaksi dan pergerakan stok pada tanggal tersebut sebagai arsip. Stok menu dan transaksi hari berjalan TIDAK akan diubah atau di-reset.`
    : `Tutup penjualan ${branchName} untuk ${dateLabel}?\n\nSetelah ditutup, kasir tidak dapat membuat transaksi baru untuk tanggal ini. Sisa stok mitra akan dikosongkan menjadi 0; mitra dapat mengirim stok baru pada hari berikutnya. Riwayat sisa stok tetap tersimpan pada ringkasan closing.`;
  if (!confirmed) {
    const ok = await kalapConfirm(confirmMessage, {
      title: isHistoricalClosing ? "Closing tanggal sebelumnya" : "Closing harian",
      confirmText: isHistoricalClosing ? "Simpan closing historis" : "Tutup hari ini",
      danger: !isHistoricalClosing
    });
    if (!ok) return { status: "cancelled" };
  }
  if (manageBusy) setBusy(button, true, isHistoricalClosing ? "Menyimpan closing historis..." : "Menutup hari...");
  try {
    const startResult = await runTransaction(db, async tx => {
      const current = await tx.get(headerRef);
      const currentStatus = current.exists() ? String(current.data().status || "open") : "open";
      // Status diperiksa ulang di dalam transaksi agar closing pusat dan SPV
      // tidak dapat menutup cabang yang sama dua kali secara bersamaan.
      if (currentStatus === "closed") return "already-closed";
      if (["closing", "reopening"].includes(currentStatus)) return "in-progress";
      setBranchTransaction(tx, headerRef, {
        branchId: resolvedBranchId,
        dateKey, status: "closing", startedAt: serverTimestamp(), closedAt: null,
        startedByUid: profile.uid, startedByName: profile.displayName || profile.email || "Staff",
        historicalCloseOnly: isHistoricalClosing,
        createdAt: current.exists() ? current.data().createdAt || serverTimestamp() : serverTimestamp()
      }, { merge: true });
      return "started";
    });
    if (startResult !== "started") {
      if (notify) toast(startResult === "already-closed"
        ? `Closing ${dateKey} untuk ${branchName} sudah dilakukan oleh pengguna lain; dilewati.`
        : `Closing ${dateKey} untuk ${branchName} sedang diproses; dilewati.`, "info");
      return { status: "skipped", reason: startResult };
    }

    // Hanya proses yang berhasil memperoleh kunci transaksi yang boleh
    // menyiapkan saldo stok. Ini mencegah SPV dan Superadmin menjalankan
    // rollover bersamaan untuk cabang/tanggal yang sama.
    if (!isHistoricalClosing) {
      await rolloverPartnerStocksForDate(dateKey, resolvedBranchId, { allowOwnClosingLock: true });
    }

    const start = dateFromKey(dateKey);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const startTs = Timestamp.fromDate(start), endTs = Timestamp.fromDate(end);
    const movementQueries = [branchQueryForBranch("stockMovements", resolvedBranchId, where("createdAt", ">=", startTs), where("createdAt", "<", endTs))];
    if (isHistoricalClosing) movementQueries.push(branchQueryForBranch("stockMovements", resolvedBranchId, where("businessDate", "==", dateKey), limit(10000)));
    const [menusSnap, partnersSnap, txSnap, movementSnaps] = await Promise.all([
      getDocs(branchQueryForBranch("menus", resolvedBranchId)),
      getDocs(collection(db, "partners")),
      getDocs(branchQueryForBranch("transactions", resolvedBranchId, where("createdAt", ">=", startTs), where("createdAt", "<", endTs))),
      Promise.all(movementQueries.map(movementQuery => getDocs(movementQuery)))
    ]);
    const menus = menusSnap.docs.map(item => ({ id: item.id, ...item.data() }));
    const partnerMenuDocs = menusSnap.docs.filter(item => isPartnerStockMenu(item.data()));
    const movementDocMap = new Map();
    movementSnaps.forEach(snap => snap.docs.forEach(item => movementDocMap.set(item.id, item)));
    const movements = [...movementDocMap.values()].map(item => item.data());
    const closingMovements = isHistoricalClosing
      ? movements.filter(row => movementBelongsToBusinessDate(row, dateKey))
      : movements;
    const historicalNetByMenu = new Map();
    if (isHistoricalClosing) {
      for (const movement of closingMovements) {
        const menuId = String(movement.menuId || "");
        if (!menuId) continue;
        const delta = movementStockDelta(movement);
        if (Number.isSafeInteger(delta)) historicalNetByMenu.set(menuId, (historicalNetByMenu.get(menuId) || 0) + delta);
      }
    }
    // Simpan snapshot historical dari ledger tanggal terpilih saja. Tidak menulis
    // saldo ke dokumen menu saat menutup hari yang sudah berlalu.
    const stockBeforeClosing = partnerMenuDocs.map(item => {
      const data = item.data();
      const stock = isHistoricalClosing
        ? Math.max(0, Number(historicalNetByMenu.get(item.id) || 0))
        : menuStockForDate(data, dateKey, false);
      return { menuId: item.id, stock, stockBusinessDate: dateKey };
    });
    if (stockBeforeClosing.length > 5000 || new TextEncoder().encode(JSON.stringify(stockBeforeClosing)).length > 500000) {
      throw new Error("Snapshot stok terlalu besar untuk disimpan dalam satu closing. Hubungi pengelola sistem sebelum menutup hari ini.");
    }
    const transactions = txSnap.docs.map(item => ({ id: item.id, ...item.data() })).filter(item => item.status !== "cancelled");
    const grouped = new Map(partnersSnap.docs.map(item => [item.id, {
      partnerId: item.id, partnerName: item.data().name || "Mitra", items: [], totalRemaining: 0
    }]));
    for (const menu of menus) {
      if (!menu.partnerId) continue;
      if (!grouped.has(menu.partnerId)) grouped.set(menu.partnerId, { partnerId: menu.partnerId, partnerName: menu.partnerName || "Mitra", items: [], totalRemaining: 0 });
      const group = grouped.get(menu.partnerId);
      const menuMovements = closingMovements.filter(row => row.menuId === menu.id);
      const soldQty = menuMovements.filter(row => row.type === "sale").reduce((sum,row)=>sum+Number(row.qty||0),0) - menuMovements.filter(row => row.type === "sale_cancel").reduce((sum,row)=>sum+Number(row.qty||0),0);
      const receivedQty = menuMovements.filter(row => row.type === "in").reduce((sum,row)=>sum+Number(row.qty||0),0);
      const remainingStock = isHistoricalClosing
        ? Math.max(0, Number(historicalNetByMenu.get(menu.id) || 0))
        : menuStockForDate(menu, dateKey, false);
      group.totalRemaining += remainingStock;
      group.items.push({ menuId: menu.id, menuName: menu.name || "Menu", barcode: menu.barcode || "", price: Number(menu.price||0), active: menu.active !== false, soldQty, receivedQty, remainingStock });
    }
    const groups = [...grouped.values()];
    if (groups.length > 499) throw new Error("Jumlah mitra melebihi batas satu batch closing. Hubungi pengelola sistem untuk memecah proses closing.");
    const salesTotal = transactions.reduce((sum,row)=>sum+Number(row.total||0),0);
    const paymentBreakdown = { cash:0, qris:0, transfer:0, kalap_operational:0 };
    const operationalItemsMap = new Map();
    for (const sale of transactions) {
      const method = paymentBreakdown[sale.paymentMethod] !== undefined ? sale.paymentMethod : "cash";
      paymentBreakdown[method] += Number(sale.total||0);
      if (sale.paymentMethod === "kalap_operational") for (const item of sale.items||[]) {
        const key = item.menuId || item.name;
        const row = operationalItemsMap.get(key) || { menuId:item.menuId||null, name:item.name||"Menu", qty:0, amount:0 };
        row.qty += Number(item.qty||0); row.amount += Number(item.subtotal||0); operationalItemsMap.set(key,row);
      }
    }
    const operationalItems = [...operationalItemsMap.values()];
    const soldQty = closingMovements.filter(row=>row.type==="sale").reduce((sum,row)=>sum+Number(row.qty||0),0) - closingMovements.filter(row=>row.type==="sale_cancel").reduce((sum,row)=>sum+Number(row.qty||0),0);
    const receivedQty = closingMovements.filter(row=>row.type==="in").reduce((sum,row)=>sum+Number(row.qty||0),0);
    const totalRemaining = groups.reduce((sum,row)=>sum+row.totalRemaining,0);
    const batch = writeBatch(db);
    for (const group of groups) {
      const summaryRef = firestoreDoc(db, "dailyClosings", headerRef.id, "partnerSummaries", group.partnerId);
      setBranchBatch(batch, summaryRef, {
        dateKey, partnerId: group.partnerId, partnerName: group.partnerName,
        status: "closed", items: group.items, totalRemaining: group.totalRemaining,
        disposition: "pending", closedAt: serverTimestamp(), createdAt: serverTimestamp()
      });
    }
    batch.update(headerRef, {
      status: "closed", closedAt: serverTimestamp(), closedByUid: profile.uid,
      closedByName: profile.displayName || profile.email || "Staff",
      historicalCloseOnly: isHistoricalClosing,
      salesTotal, transactionCount: transactions.length, soldQty, receivedQty,
      paymentBreakdown, operationalItems,
      totalRemaining, partnerCount: groups.length,
      stockBeforeClosing,
      updatedAt: serverTimestamp()
    });
    await batch.commit();
    // Penutupan historis hanya membuat arsip. Reset saldo hanya dijalankan untuk tanggal hari ini.
    if (!isHistoricalClosing) {
      for (let i = 0; i < partnerMenuDocs.length; i += 450) {
        const stockResetBatch = writeBatch(db);
        partnerMenuDocs.slice(i, i + 450).forEach(item => stockResetBatch.update(item.ref, {
          stock: 0, stockBusinessDate: "closed", updatedAt: serverTimestamp()
        }));
        await stockResetBatch.commit();
      }
    }
    selectedClosingDateKey = dateKey;
    closingSearchQuery = "";
    closingHistoryPage = 1;
    closingSummaryPage = 1;
    if (!(profile?.role === "superadmin" && !selectedBranchId)) subscribeClosingSummaries(dateKey);
    if (notify) {
      toast(isHistoricalClosing
        ? `Closing historis ${dateKey} untuk ${branchName} berhasil disimpan. Stok dan transaksi hari berjalan tidak diubah.`
        : `Closing ${dateKey} untuk ${branchName} berhasil. ${integer(transactions.length)} transaksi dan sisa ${integer(totalRemaining)} unit tercatat.`, "success");
      renderPage();
    }
    return { status: "closed", branchId: resolvedBranchId, transactionCount: transactions.length, totalRemaining };
  } catch (error) {
    console.error(`Daily closing failed for ${resolvedBranchId}`, error);
    try {
      const latest = await getDoc(headerRef);
      if (latest.exists() && latest.data().status === "closing") {
        await updateDoc(headerRef, { status: "open", failedAt: serverTimestamp(), failureMessage: String(error?.message || "Closing gagal").slice(0,180) });
      }
    } catch (unlockError) { console.error("Unable to release closing lock", unlockError); }
    if (notify) toast(`Closing ${branchName} gagal: ${friendlyError(error)}`, "error");
    return { status: "failed", branchId: resolvedBranchId, error };
  } finally { if (manageBusy) setBusy(button, false); }
}

function setClosingDate(dateKey) {
  selectedClosingDateKey = dateKey;
  closingSearchQuery = "";
  closingSummaryPage = 1;
  subscribeDailyClosingHistory();
  if (!(profile?.role === "superadmin" && !selectedBranchId)) subscribeClosingSummaries(dateKey);
  renderPage();
}

async function saveOwnProfileSubmit(event) {
  event.preventDefault();
  if (!profile || profile.role === "partner") return;
  const form=event.currentTarget; const button=form.querySelector('[type="submit"]'); const data=Object.fromEntries(new FormData(form));
  const displayName=String(data.displayName||"").trim();
  const currentPassword=String(data.currentPassword||"");
  const newPassword=String(data.newPassword||"");
  const confirmPassword=String(data.confirmPassword||"");
  if(!displayName) return toast("Nama tampilan wajib diisi.","error");
  if(newPassword && newPassword.length<8) return toast("Kata sandi baru minimal 8 karakter.","error");
  if(newPassword && newPassword!==confirmPassword) return toast("Ulangi kata sandi baru belum cocok.","error");
  if(newPassword && !currentPassword) return toast("Masukkan kata sandi saat ini untuk verifikasi.","error");
  setBusy(button,true,"Menyimpan...");
  try {
    if(newPassword){
      const credential=EmailAuthProvider.credential(currentUser.email,currentPassword);
      await reauthenticateWithCredential(currentUser,credential);
      await updatePassword(currentUser,newPassword);
    }
    await updateDoc(doc(db,"users",profile.uid),{
      displayName,
      updatedAt:serverTimestamp(),
      ...(newPassword?{passwordChangedAt:serverTimestamp(),passwordChangedByName:displayName}: {})
    });
    await updateProfile(currentUser,{displayName});
    profile={...profile,displayName,...(newPassword?{passwordChangedAt:new Date(),passwordChangedByName:displayName}:{})};
    showShell();
    toast(newPassword?"Nama dan kata sandi berhasil diperbarui.":"Nama berhasil diperbarui.","success");
    renderPage();
  } catch(error){toast(friendlyError(error),"error");}
  finally{setBusy(button,false);}
}

function editManagedUserName(userId) {
  requireRole("superadmin");
  const user=store.users.find(item=>item.id===userId);
  if(!user||user.role==="superadmin") return;
  const root=$("#modal-root");
  root.innerHTML=`<div class="modal-backdrop" data-account-edit-backdrop><section class="modal"><div class="modal-head"><div><h2>Edit nama akun</h2><p>${escapeHtml(user.email||"")}</p></div><button class="modal-close" data-account-edit-close>×</button></div><form id="edit-managed-user-form"><div class="form-field"><label>Nama baru</label><input name="displayName" maxlength="80" required value="${escapeHtml(user.displayName||"")}"></div><div class="form-actions"><button type="button" class="btn btn-light" data-account-edit-close>Batal</button><button type="submit" class="btn btn-primary">Simpan nama</button></div></form></section></div>`;
  root.querySelector("#edit-managed-user-form").addEventListener("submit",async event=>{
    event.preventDefault();const form=event.currentTarget;const button=form.querySelector('[type="submit"]');const name=String(new FormData(form).get("displayName")||"").trim();if(!name)return;
    setBusy(button,true);
    try{
      await updateDoc(doc(db,"users",userId),{displayName:name,updatedAt:serverTimestamp(),updatedBy:profile.uid});
      if(user.role==="partner"&&user.partnerId) await updateDoc(doc(db,"partners",user.partnerId),{name,updatedAt:serverTimestamp()});
      root.innerHTML="";toast("Nama akun berhasil diperbarui.","success");
    }catch(error){toast(friendlyError(error),"error");}finally{setBusy(button,false);}
  });
  root.querySelectorAll("[data-account-edit-close],[data-account-edit-backdrop]").forEach(item=>item.addEventListener("click",event=>{if(event.target===item||item.matches("[data-account-edit-close]"))root.innerHTML="";}));
}

async function toggleManagedUser(userId,nextActive,button) {
  requireRole("superadmin");
  const user=store.users.find(item=>item.id===userId);
  if(!user||user.role==="superadmin") return;
  const message=nextActive?`Aktifkan kembali akun ${user.displayName||user.email}?`:`Nonaktifkan akses ${user.displayName||user.email} dari KALAP?`;
  if(!await kalapConfirm(message, {title:"Konfirmasi status akun", confirmText:nextActive?"Aktifkan akun":"Nonaktifkan akun", danger:!nextActive})) return;
  setBusy(button,true,"Memproses...");
  try{
    await updateDoc(doc(db,"users",userId),{active:Boolean(nextActive),updatedAt:serverTimestamp(),updatedBy:profile.uid});
    store.users = store.users.map(item => item.id === userId ? { ...item, active: Boolean(nextActive) } : item);
    if (usersLoaded) await updateDailyCacheRows("users", store.users);
    toast(nextActive?"Akun diaktifkan kembali.":"Akses akun dinonaktifkan.","success");
  }
  catch(error){toast(friendlyError(error),"error");}finally{setBusy(button,false);}
}


async function archiveAndDeleteMenuRecord(menuId, reason = "Menu dihapus dari katalog KALAP.") {
  requireRole("superadmin");
  const menuRef = doc(db, "menus", menuId);
  const archiveRef = doc(db, "menuArchives", menuId);
  await runTransaction(db, async tx => {
    const menuSnap = await tx.get(menuRef);
    const archiveSnap = await tx.get(archiveRef);
    if (!menuSnap.exists()) return;
    if (!archiveSnap.exists()) {
      const data = menuSnap.data();
      setBranchTransaction(tx, archiveRef, {
        ...data, originalMenuId: menuId, active: false, deleted: true,
        archivedAt: serverTimestamp(), archivedBy: profile.uid, archiveReason: reason
      });
    }
    tx.delete(menuRef);
  });
}

async function queryPartnerDocs(collectionName, partnerId) {
  return getDocs(branchQuery(collectionName, where("partnerId", "==", partnerId)));
}

async function deletePartnerAuthenticationUsers(partnerId, extraUserIds = [], includePartnerLinkedUsers = true) {
  if (typeof deletePartnerAuthUsersCallable !== "function") {
    throw new Error("Layanan penghapusan akun login belum siap. Deploy Cloud Function deletePartnerAuthUsers terlebih dahulu.");
  }
  const result = await deletePartnerAuthUsersCallable({
    partnerId: String(partnerId || "").trim(),
    extraUserIds: [...new Set(extraUserIds.map(id => String(id || "").trim()).filter(Boolean))],
    includePartnerLinkedUsers: Boolean(includePartnerLinkedUsers)
  });
  return {
    deletedAuthUsers: Number(result?.data?.deletedAuthUsers || 0),
    alreadyMissingAuthUsers: Number(result?.data?.alreadyMissingAuthUsers || 0)
  };
}

async function queryPartnerRelatedDocs(collectionName, partnerId, partnerName) {
  const reads = [getDocs(branchQuery(collectionName, where("partnerId", "==", partnerId)))];
  if (partnerName) reads.push(getDocs(branchQuery(collectionName, where("partnerName", "==", partnerName))));
  const snapshots = await Promise.all(reads);
  const unique = new Map();
  snapshots.forEach(snapshot => snapshot.docs.forEach(item => {
    const data = item.data();
    const exactPartnerMatch = String(data.partnerId || "") === partnerId;
    const legacyNameMatch = !String(data.partnerId || "").trim()
      && String(data.partnerName || "").trim() === partnerName;
    if (exactPartnerMatch || legacyNameMatch) unique.set(item.ref.path, item);
  }));
  return { docs: [...unique.values()], size: unique.size };
}

async function queryPartnerSummaryDocs(partnerId, partnerName) {
  const reads = [getDocs(firestoreQuery(collectionGroup(db, "partnerSummaries"), where("partnerId", "==", partnerId)))];
  if (partnerName) reads.push(getDocs(firestoreQuery(collectionGroup(db, "partnerSummaries"), where("partnerName", "==", partnerName))));
  const snapshots = await Promise.all(reads);
  const unique = new Map();
  snapshots.forEach(snapshot => snapshot.docs.forEach(item => {
    const data = item.data();
    const exactPartnerMatch = String(data.partnerId || "") === partnerId;
    const legacyNameMatch = !String(data.partnerId || "").trim()
      && String(data.partnerName || "").trim() === partnerName;
    if (exactPartnerMatch || legacyNameMatch) unique.set(item.ref.path, item);
  }));
  return { docs: [...unique.values()], size: unique.size };
}

async function queryMenuLinkedDocs(collectionName, menuIds) {
  const uniqueIds = [...new Set(menuIds.map(id => String(id || "").trim()).filter(Boolean))];
  const snapshots = [];
  // Firestore `in` queries accept up to 30 values; batches of 10 remain compatible
  // with older deployed Firestore query limits and avoid unnecessarily broad reads.
  for (let offset = 0; offset < uniqueIds.length; offset += 10) {
    const ids = uniqueIds.slice(offset, offset + 10);
    if (!ids.length) continue;
    snapshots.push(await getDocs(branchQuery(collectionName, where("menuId", "in", ids))));
  }
  const unique = new Map();
  snapshots.forEach(snapshot => snapshot.docs.forEach(item => unique.set(item.ref.path, item)));
  return [...unique.values()];
}

async function deletePartnerRecordsPermanently(partnerId, extraUserIds = [], partnerNameHint = "") {
  requireRole("superadmin");
  const normalizedPartnerId = String(partnerId || "").trim();
  if (!normalizedPartnerId) throw new Error("ID Mitra tidak valid.");

  const partnerRef = doc(db, "partners", normalizedPartnerId);
  const partnerSnap = await getDoc(partnerRef);
  const linkedUserUid = partnerSnap.exists() ? String(partnerSnap.data().linkedUserUid || "") : "";
  const partnerName = String(partnerSnap.exists() ? partnerSnap.data().name || partnerNameHint : partnerNameHint || "").trim();
  let legacyPartnerName = partnerName;
  if (partnerName) {
    const [sameNamePartners, sameNameArchives] = await Promise.all([
      getDocs(branchQuery("partners", where("name", "==", partnerName))),
      getDocs(branchQuery("partnerArchives", where("name", "==", partnerName)))
    ]);
    const ambiguousName = [...sameNamePartners.docs, ...sameNameArchives.docs]
      .some(item => item.id !== normalizedPartnerId);
    if (ambiguousName) legacyPartnerName = "";
  }

  const [usersSnap, menusSnap, menuArchivesSnap, partnerSalesSnap, movementsByPartnerSnap,
    requestsByPartnerSnap, locksByPartnerSnap, labelsByPartnerSnap, payoutsSnap, summariesSnap] = await Promise.all([
    queryPartnerDocs("users", normalizedPartnerId),
    queryPartnerRelatedDocs("menus", normalizedPartnerId, legacyPartnerName),
    queryPartnerRelatedDocs("menuArchives", normalizedPartnerId, legacyPartnerName),
    queryPartnerRelatedDocs("partnerSales", normalizedPartnerId, legacyPartnerName),
    queryPartnerRelatedDocs("stockMovements", normalizedPartnerId, legacyPartnerName),
    queryPartnerRelatedDocs("stockRequests", normalizedPartnerId, legacyPartnerName),
    queryPartnerRelatedDocs("stockRequestLocks", normalizedPartnerId, legacyPartnerName),
    queryPartnerRelatedDocs("labelPrintRequests", normalizedPartnerId, legacyPartnerName),
    queryPartnerRelatedDocs("partnerPayouts", normalizedPartnerId, legacyPartnerName),
    queryPartnerSummaryDocs(normalizedPartnerId, legacyPartnerName)
  ]);

  const userDocs = new Map(usersSnap.docs
    .filter(item => item.data().role === "partner" && String(item.data().partnerId || "") === normalizedPartnerId)
    .map(item => [item.ref.path, item]));
  const additionalUserIds = [...new Set([...extraUserIds, linkedUserUid].filter(Boolean))];
  const additionalUsersToRead = additionalUserIds.filter(userId => !userDocs.has(doc(db, "users", String(userId)).path));
  const additionalUserSnaps = await Promise.all(additionalUsersToRead.map(userId => getDoc(doc(db, "users", String(userId)))));
  additionalUserSnaps.forEach((userSnap, index) => {
    if (!userSnap.exists()) return;
    const userId = additionalUsersToRead[index];
    const userRef = doc(db, "users", String(userId));
    const userData = userSnap.data();
    const belongsToPartner = userData.role === "partner"
      && (String(userData.partnerId || "") === normalizedPartnerId
        || (!userData.partnerId && String(userId) === linkedUserUid));
    if (belongsToPartner) userDocs.set(userRef.path, userSnap);
  });

  // Firebase Authentication terpisah dari dokumen users/{uid}. Penghapusan akun
  // login dilakukan setelah seluruh data operasional selesai dibersihkan, tetapi
  // sebelum profil akses dan dokumen induk Mitra dihapus.
  let deletedAuthUserCount = 0;
  let alreadyMissingAuthUserCount = 0;

  const menuIds = new Set([
    ...menusSnap.docs.map(item => item.id),
    ...menuArchivesSnap.docs.map(item => item.id)
  ]);
  partnerSalesSnap.docs.forEach(item => {
    (Array.isArray(item.data().items) ? item.data().items : []).forEach(line => {
      if (line?.menuId) menuIds.add(String(line.menuId));
    });
  });
  movementsByPartnerSnap.docs.forEach(item => {
    if (item.data().menuId) menuIds.add(String(item.data().menuId));
  });
  const menuIdList = [...menuIds];

  const [movementsByMenu, requestsByMenu, labelsByMenu, menuLocks] = await Promise.all([
    queryMenuLinkedDocs("stockMovements", menuIdList),
    queryMenuLinkedDocs("stockRequests", menuIdList),
    queryMenuLinkedDocs("labelPrintRequests", menuIdList),
    Promise.all(menuIdList.map(menuId => getDoc(doc(db, "stockRequestLocks", menuId))))
  ]);

  const movementDocs = new Map();
  [...movementsByPartnerSnap.docs, ...movementsByMenu].forEach(item => movementDocs.set(item.ref.path, item));
  const requestDocs = new Map();
  [...requestsByPartnerSnap.docs, ...requestsByMenu].forEach(item => requestDocs.set(item.ref.path, item));
  const labelDocs = new Map();
  [...labelsByPartnerSnap.docs, ...labelsByMenu].forEach(item => labelDocs.set(item.ref.path, item));
  const lockDocs = new Map();
  [...locksByPartnerSnap.docs, ...menuLocks.filter(item => item.exists())].forEach(item => lockDocs.set(item.ref.path, item));

  const deletedMovementIds = new Set([...movementDocs.values()].map(item => item.id));
  const deletedPartnerSaleIds = new Set(partnerSalesSnap.docs.map(item => item.id));
  const transactionIds = new Set();
  [...movementDocs.values(), ...partnerSalesSnap.docs].forEach(item => {
    const transactionId = String(item.data().transactionId || "").trim();
    if (transactionId) transactionIds.add(transactionId);
  });

  const deleteRefs = new Map();
  const updateOps = new Map();
  const closingAdjustments = new Map();
  const addDelete = ref => { if (ref) deleteRefs.set(ref.path, ref); };
  const addUpdate = (ref, data) => {
    if (!ref) return;
    const existing = updateOps.get(ref.path);
    updateOps.set(ref.path, { ref, data: { ...(existing?.data || {}), ...data } });
  };
  const getClosingAdjustment = dateKey => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ""))) return null;
    if (!closingAdjustments.has(dateKey)) closingAdjustments.set(dateKey, {
      salesRemoved: 0, transactionCountRemoved: 0, soldQtyRemoved: 0, receivedQtyRemoved: 0,
      partnerSummaryCount: 0, partnerSummaryRemaining: 0,
      paymentBreakdownRemoved: { cash: 0, qris: 0, transfer: 0, kalap_operational: 0 },
      operationalItemsRemoved: new Map()
    });
    return closingAdjustments.get(dateKey);
  };

  // Ringkasan per Mitra berada di subkoleksi dailyClosings/{tanggal}/partnerSummaries.
  // Data agregat di dokumen closing induk juga perlu disesuaikan agar tidak menyisakan
  // saldo menu, jumlah transaksi, atau omzet Mitra yang sudah dihapus.
  summariesSnap.docs.forEach(item => {
    const summary = item.data();
    const dateKey = String(summary.dateKey || item.ref.parent?.parent?.id || "");
    const adjustment = getClosingAdjustment(dateKey);
    if (!adjustment) return;
    adjustment.partnerSummaryCount += 1;
    const remaining = Number(summary.totalRemaining || 0);
    if (Number.isFinite(remaining) && remaining > 0) adjustment.partnerSummaryRemaining += remaining;
  });

  for (const movementSnap of movementDocs.values()) {
    const movement = movementSnap.data();
    const dateKey = movementBusinessDate(movement);
    if (!dateKey || !movementBelongsToBusinessDate(movement, dateKey)) continue;
    const adjustment = getClosingAdjustment(dateKey);
    if (!adjustment) continue;
    const qty = Number(movement.qty || 0);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    if (movement.type === "sale") adjustment.soldQtyRemoved += qty;
    else if (movement.type === "sale_cancel") adjustment.soldQtyRemoved -= qty;
    else if (movement.type === "in") adjustment.receivedQtyRemoved += qty;
  }

  // Remove partner-owned operational records, including legacy records that only
  // retain a menuId instead of partnerId.
  [
    ...menusSnap.docs, ...menuArchivesSnap.docs, ...requestDocs.values(),
    ...lockDocs.values(), ...movementDocs.values(), ...partnerSalesSnap.docs,
    ...payoutsSnap.docs, ...labelDocs.values(), ...summariesSnap.docs
  ].forEach(item => addDelete(item.ref));

  // A POS transaction can contain items from multiple partners. Remove only this
  // partner's lines and preserve other partners' lines and their financial totals.
  // Read independent transactions in small parallel batches to avoid one-by-one waits.
  const transactionIdList = [...transactionIds];
  for (let offset = 0; offset < transactionIdList.length; offset += 20) {
    const transactionBatch = transactionIdList.slice(offset, offset + 20);
    await Promise.all(transactionBatch.map(async transactionId => {
      const saleRef = doc(db, "transactions", transactionId);
      const saleSnap = await getDoc(saleRef);
      if (!saleSnap.exists()) return;
      const sale = saleSnap.data();
      const saleItems = Array.isArray(sale.items) ? sale.items : [];
      const isPartnerLine = item => String(item?.partnerId || "") === normalizedPartnerId
        || menuIds.has(String(item?.menuId || ""))
        || deletedMovementIds.has(String(item?.movementId || ""));
      const remainingItems = saleItems.filter(item => !isPartnerLine(item));
      const removedItems = saleItems.filter(isPartnerLine);
      const cashflowRefs = [];

      // Closing harian menyimpan agregat transaksi. Kurangi hanya subtotal Mitra
      // yang dihapus, dan hanya untuk transaksi yang masih berstatus selesai.
      if (sale.status !== "cancelled") {
        const adjustment = getClosingAdjustment(transactionBusinessDate(sale));
        if (adjustment) {
          const removedSubtotal = Math.max(0, Number(sale.total || 0) - (remainingItems.length
            ? remainingItems.reduce((sum, item) => {
                const storedSubtotal = Number(item?.subtotal);
                const fallbackSubtotal = Number(item?.price) * Number(item?.qty);
                const subtotal = Number.isSafeInteger(storedSubtotal) && storedSubtotal >= 0
                  ? storedSubtotal : fallbackSubtotal;
                return sum + (Number.isSafeInteger(subtotal) && subtotal >= 0 ? subtotal : 0);
              }, 0)
            : 0));
          adjustment.salesRemoved += removedSubtotal;
          if (!remainingItems.length) adjustment.transactionCountRemoved += 1;
          const paymentMethod = String(sale.paymentMethod || "cash").toLowerCase();
          if (Object.prototype.hasOwnProperty.call(adjustment.paymentBreakdownRemoved, paymentMethod)) {
            adjustment.paymentBreakdownRemoved[paymentMethod] += removedSubtotal;
          }
          if (paymentMethod === "kalap_operational") {
            removedItems.forEach(item => {
              const key = String(item?.menuId || item?.name || "");
              if (!key) return;
              const current = adjustment.operationalItemsRemoved.get(key) || { qty: 0, amount: 0 };
              current.qty += Number(item?.qty || 0);
              current.amount += Number(item?.subtotal || (Number(item?.price || 0) * Number(item?.qty || 0)));
              adjustment.operationalItemsRemoved.set(key, current);
            });
          }
        }
      }

      if (sale.cashflowId) {
        const cashflowRef = doc(db, "cashflows", String(sale.cashflowId));
        const cashflowSnap = await getDoc(cashflowRef);
        if (cashflowSnap.exists()) cashflowRefs.push(cashflowSnap);
      }
      if (!cashflowRefs.length) {
        const legacyCashflows = await getDocs(branchQuery("cashflows", where("transactionId", "==", transactionId)));
        cashflowRefs.push(...legacyCashflows.docs);
      }

      if (remainingItems.length) {
        const remainingTotal = remainingItems.reduce((sum, item) => {
          const storedSubtotal = Number(item?.subtotal);
          const fallbackSubtotal = Number(item?.price) * Number(item?.qty);
          const subtotal = Number.isSafeInteger(storedSubtotal) && storedSubtotal >= 0
            ? storedSubtotal : fallbackSubtotal;
          if (!Number.isSafeInteger(subtotal) || subtotal < 0 || !Number.isSafeInteger(sum + subtotal)) {
            throw new Error(`Total transaksi ${sale.transactionCode || transactionId} tidak valid saat menghapus data mitra.`);
          }
          return sum + subtotal;
        }, 0);
        if (remainingTotal < 1) throw new Error(`Sisa transaksi ${sale.transactionCode || transactionId} tidak memiliki total yang valid.`);

        const removedMovementIds = new Set(removedItems.map(item => String(item?.movementId || "")).filter(Boolean));
        const movementIds = Array.isArray(sale.movementIds)
          ? sale.movementIds.filter(id => !deletedMovementIds.has(String(id)) && !removedMovementIds.has(String(id)))
          : remainingItems.map(item => item?.movementId).filter(Boolean);
        const partnerSaleIds = Array.isArray(sale.partnerSaleIds)
          ? sale.partnerSaleIds.filter(id => !deletedPartnerSaleIds.has(String(id)))
          : [];
        const cancelMovementIds = Array.isArray(sale.cancelMovementIds)
          ? sale.cancelMovementIds.filter(id => !deletedMovementIds.has(String(id)))
          : undefined;
        const saleUpdate = {
          items: remainingItems,
          movementIds,
          partnerSaleIds,
          total: remainingTotal,
          updatedAt: serverTimestamp()
        };
        if (cancelMovementIds) saleUpdate.cancelMovementIds = cancelMovementIds;
        if (String(sale.paymentMethod || "").toLowerCase() === "cash" && Number.isSafeInteger(Number(sale.amountReceived))) {
          saleUpdate.changeAmount = Math.max(0, Number(sale.amountReceived) - remainingTotal);
        }
        addUpdate(saleRef, saleUpdate);
        cashflowRefs.forEach(cashflowSnap => addUpdate(cashflowSnap.ref, { amount: remainingTotal, updatedAt: serverTimestamp() }));
      } else {
        addDelete(saleRef);
        cashflowRefs.forEach(cashflowSnap => addDelete(cashflowSnap.ref));
      }
    }));
  }

  // Bersihkan referensi menu dan hitung ulang agregat tanggal closing yang terdampak.
  // Header closing tetap dipertahankan karena dapat memuat data Mitra lain.
  const closingDates = [...closingAdjustments.keys()];
  for (let offset = 0; offset < closingDates.length; offset += 20) {
    const dateKeys = closingDates.slice(offset, offset + 20);
    const closingSnaps = await Promise.all(dateKeys.map(dateKey => getDoc(doc(db, "dailyClosings", dateKey))));
    closingSnaps.forEach((closingSnap, index) => {
      if (!closingSnap.exists()) return;
      const dateKey = dateKeys[index];
      const closing = closingSnap.data();
      const adjustment = closingAdjustments.get(dateKey);
      const patch = {};
      if (Number.isFinite(Number(closing.salesTotal))) patch.salesTotal = Math.max(0, Number(closing.salesTotal) - adjustment.salesRemoved);
      if (Number.isFinite(Number(closing.transactionCount))) patch.transactionCount = Math.max(0, Number(closing.transactionCount) - adjustment.transactionCountRemoved);
      if (Number.isFinite(Number(closing.soldQty))) patch.soldQty = Math.max(0, Number(closing.soldQty) - adjustment.soldQtyRemoved);
      if (Number.isFinite(Number(closing.receivedQty))) patch.receivedQty = Math.max(0, Number(closing.receivedQty) - adjustment.receivedQtyRemoved);
      if (Number.isFinite(Number(closing.totalRemaining))) {
        let removedRemaining = adjustment.partnerSummaryCount > 0 ? adjustment.partnerSummaryRemaining : 0;
        if (adjustment.partnerSummaryCount === 0 && Array.isArray(closing.stockBeforeClosing)) {
          removedRemaining = closing.stockBeforeClosing.reduce((sum, item) =>
            sum + (menuIds.has(String(item?.menuId || "")) ? Math.max(0, Number(item?.stock || 0)) : 0), 0);
        }
        patch.totalRemaining = Math.max(0, Number(closing.totalRemaining) - removedRemaining);
      }
      if (Number.isFinite(Number(closing.partnerCount)) && adjustment.partnerSummaryCount > 0) {
        patch.partnerCount = Math.max(0, Number(closing.partnerCount) - adjustment.partnerSummaryCount);
      }
      if (closing.paymentBreakdown && typeof closing.paymentBreakdown === "object") {
        const nextBreakdown = { ...closing.paymentBreakdown };
        Object.entries(adjustment.paymentBreakdownRemoved).forEach(([method, amount]) => {
          if (Object.prototype.hasOwnProperty.call(nextBreakdown, method)) {
            nextBreakdown[method] = Math.max(0, Number(nextBreakdown[method] || 0) - amount);
          }
        });
        patch.paymentBreakdown = nextBreakdown;
      }
      if (Array.isArray(closing.stockBeforeClosing)) {
        patch.stockBeforeClosing = closing.stockBeforeClosing.filter(item => !menuIds.has(String(item?.menuId || "")));
      }
      if (Array.isArray(closing.operationalItems) && adjustment.operationalItemsRemoved.size) {
        patch.operationalItems = closing.operationalItems.map(item => {
          const key = String(item?.menuId || item?.name || "");
          const removed = adjustment.operationalItemsRemoved.get(key);
          if (!removed) return item;
          return {
            ...item,
            qty: Math.max(0, Number(item.qty || 0) - removed.qty),
            amount: Math.max(0, Number(item.amount || 0) - removed.amount)
          };
        }).filter(item => Number(item.qty || 0) > 0 || Number(item.amount || 0) > 0);
      }
      if (Object.keys(patch).length) addUpdate(closingSnap.ref, { ...patch, updatedAt: serverTimestamp() });
    });
  }

  // Revoke application access first. If a later batch fails, the inactive profile
  // and partner record remain visible so Superadmin can safely retry the cleanup.
  const disableOps = [];
  if (partnerSnap.exists()) disableOps.push({ ref: partnerRef });
  for (const userSnap of userDocs.values()) {
    if (userSnap.data().active !== false) disableOps.push({ ref: userSnap.ref });
  }
  for (let offset = 0; offset < disableOps.length; offset += 400) {
    const batch = writeBatch(db);
    disableOps.slice(offset, offset + 400).forEach(operation => batch.update(operation.ref, {
      active: false, updatedAt: serverTimestamp(), updatedBy: profile.uid
    }));
    await batch.commit();
  }

  const operations = [
    ...[...updateOps.values()].map(item => ({ type: "update", ref: item.ref, data: item.data })),
    ...[...deleteRefs.values()].map(ref => ({ type: "delete", ref }))
  ];
  for (let offset = 0; offset < operations.length; offset += 400) {
    const batch = writeBatch(db);
    operations.slice(offset, offset + 400).forEach(operation => {
      if (operation.type === "update") batch.update(operation.ref, operation.data);
      else batch.delete(operation.ref);
    });
    await batch.commit();
  }

  // Hapus identitas login setelah data operasional berhasil dibersihkan. Profil
  // users/{uid} dan dokumen Mitra masih tersedia untuk validasi server dan retry.
  const authenticationCleanup = await deletePartnerAuthenticationUsers(
    normalizedPartnerId, [...additionalUserIds, ...[...userDocs.values()].map(item => item.id)]
  );
  deletedAuthUserCount = authenticationCleanup.deletedAuthUsers;
  alreadyMissingAuthUserCount = authenticationCleanup.alreadyMissingAuthUsers;

  // Delete access profiles and partner master/archive documents last, after every
  // dependent Firestore record and Firebase Authentication identity is removed.
  const finalRefs = [
    ...[...userDocs.values()].map(item => item.ref),
    doc(db, "partnerArchives", normalizedPartnerId),
    partnerRef
  ];
  for (let offset = 0; offset < finalRefs.length; offset += 400) {
    const batch = writeBatch(db);
    finalRefs.slice(offset, offset + 400).forEach(ref => batch.delete(ref));
    await batch.commit();
  }

  store.partners = store.partners.filter(item => item.id !== normalizedPartnerId);
  store.menus = store.menus.filter(item => item.partnerId !== normalizedPartnerId && !(legacyPartnerName && !item.partnerId && item.partnerName === legacyPartnerName));
  store.users = store.users.filter(item => item.partnerId !== normalizedPartnerId && !userDocs.has(doc(db, "users", item.id).path));
  const cacheWrites = [];
  if (partnersLoaded) cacheWrites.push(updateDailyCacheRows("partners", store.partners));
  if (menusLoaded) cacheWrites.push(updateDailyCacheRows("menus", store.menus));
  if (usersLoaded) cacheWrites.push(updateDailyCacheRows("users", store.users));
  await Promise.all(cacheWrites);

  return {
    menuCount: menusSnap.size + menuArchivesSnap.size,
    requestCount: requestDocs.size,
    transactionCount: transactionIds.size,
    deletedUserCount: userDocs.size,
    deletedAuthUserCount,
    alreadyMissingAuthUserCount
  };
}

let legacyMenuReconcileRunning = false;
async function reconcileLegacyDeletedMenus(menus) {
  if (profile?.role !== "superadmin" || legacyMenuReconcileRunning) return;
  const stale = menus.filter(menu => menu.deleted === true);
  if (!stale.length) return;
  legacyMenuReconcileRunning = true;
  try {
    for (const menu of stale) {
      const requests = await getDocs(branchQuery("stockRequests", where("menuId", "==", menu.id), limit(500)));
      if (requests.docs.some(snap => ["pending", "revised"].includes(snap.data().status))) continue;
      const lockRef = doc(db, "stockRequestLocks", menu.id);
      const lockSnap = await getDoc(lockRef);
      if (lockSnap.exists()) await deleteDoc(lockRef).catch(() => {});
      await archiveAndDeleteMenuRecord(menu.id, "Migrasi otomatis: menu lama berstatus dihapus.");
    }
  } finally {
    legacyMenuReconcileRunning = false;
  }
}

async function deactivatePartnerOperationalData(partnerId, reason = "Akun mitra dinonaktifkan.") {
  const [menusSnap, requestsSnap, locksSnap] = await Promise.all([
    getDocs(branchQuery("menus", where("partnerId", "==", partnerId), limit(2000))),
    getDocs(branchQuery("stockRequests", where("partnerId", "==", partnerId), limit(2000))),
    getDocs(branchQuery("stockRequestLocks", where("partnerId", "==", partnerId), limit(2000)))
  ]);
  const writes = [];
  menusSnap.docs.forEach(snapshot => {
    if (snapshot.data().active !== false) writes.push({
      type: "update", ref: snapshot.ref,
      data: { active: false, updatedAt: serverTimestamp(), updatedBy: profile.uid }
    });
  });
  requestsSnap.docs.forEach(snapshot => {
    if (["pending", "revised"].includes(snapshot.data().status)) writes.push({
      type: "update", ref: snapshot.ref,
      data: { status: "rejected", rejectReason: reason, rejectedAt: serverTimestamp(), rejectedBy: profile.uid, rejectedByName: profile.displayName || "Admin" }
    });
  });
  locksSnap.docs.forEach(snapshot => writes.push({ type: "delete", ref: snapshot.ref }));
  for (let offset = 0; offset < writes.length; offset += 400) {
    const batch = writeBatch(db);
    writes.slice(offset, offset + 400).forEach(write => {
      if (write.type === "delete") batch.delete(write.ref);
      else batch.update(write.ref, write.data);
    });
    await batch.commit();
  }
}

async function deleteManagedPartner(partnerId, button) {
  requireRole("superadmin");
  const partner = store.partners.find(item => item.id === partnerId);
  if (!partner) return;

  const menuCount = store.menus.filter(item => item.partnerId === partnerId).length;
  const requestCount = store.stockRequests.filter(item => item.partnerId === partnerId).length;
  if (!await kalapConfirm(
    `Hapus mitra ${partner.name} secara permanen? ${menuCount} menu, ${requestCount} pengajuan, profil akun, identitas login Firebase Authentication, data stok, stiker, penjualan, pembayaran, dan ringkasan closing yang terkait akan dihapus. Jika transaksi juga berisi menu mitra lain, data menu mitra lain tetap dipertahankan. Penghapusan ini tidak dapat dibatalkan.`,
    { title: "Hapus mitra permanen", confirmText: "Hapus permanen", danger: true }
  )) return;

  setBusy(button, true, "Menghapus...");
  setOperationLoading(true, "Menghapus data Mitra", "Membersihkan menu, stok, transaksi, ringkasan closing, dan akun login. Jangan tutup halaman ini.");
  try {
    const deletionResult = await deletePartnerRecordsPermanently(partnerId, [], partner.name);
    partnerListCurrentPage = 1;
    const authStatus = deletionResult.alreadyMissingAuthUserCount
      ? ` ${deletionResult.alreadyMissingAuthUserCount} identitas login memang sudah tidak ada di Firebase Authentication.`
      : "";
    toast(`Mitra ${partner.name}, ${deletionResult.deletedAuthUserCount} identitas login, profil akses, dan seluruh data Firestore yang terkait berhasil dibersihkan.${authStatus}`, "success");
    renderIfPage("partners", "accounts");
  } catch (error) {
    toast(`Penghapusan mitra belum selesai: ${friendlyError(error)}. Identitas login mungkin sudah dihapus; tekan Hapus permanen lagi untuk melanjutkan pembersihan data.`, "error");
  } finally {
    setOperationLoading(false);
    setBusy(button, false);
  }
}

let legacyOrphanPartnerUsersRunning = false;
async function reconcileOrphanPartnerUsers(users) {
  if (profile?.role !== "superadmin" || legacyOrphanPartnerUsersRunning) return;
  legacyOrphanPartnerUsersRunning = true;
  try {
    for (const user of users) {
      if (user.role !== "partner" || !user.partnerId) continue;
      const partnerSnap = await getDoc(doc(db, "partners", String(user.partnerId)));
      if (partnerSnap.exists()) continue;
      try {
        await deletePartnerRecordsPermanently(user.partnerId, [user.id], user.partnerName || user.displayName || "");
        console.info(`Profil dan seluruh data Firestore Mitra yatim ${user.id} dibersihkan karena data mitra ${user.partnerId} tidak ditemukan.`);
      } catch (error) {
        console.error(`Profil Mitra yatim ${user.id} belum dapat dibersihkan:`, error);
      }
    }
  } finally {
    legacyOrphanPartnerUsersRunning = false;
  }
}

let legacyPartnerReconcileRunning = false;
async function reconcileLegacyDeletedPartners(partners) {
  if (profile?.role !== "superadmin" || legacyPartnerReconcileRunning) return;
  legacyPartnerReconcileRunning = true;
  try {
    for (const partner of partners) {
      // Partner manual yang tidak pernah ditautkan ke akun tidak ikut diproses.
      if (!Object.prototype.hasOwnProperty.call(partner, "linkedUserUid")) continue;
      let orphaned = !partner.linkedUserUid;
      if (partner.linkedUserUid) {
        const linkedUserSnap = await getDoc(doc(db, "users", String(partner.linkedUserUid)));
        if (!linkedUserSnap.exists()) orphaned = true;
        else {
          const linkedUser = linkedUserSnap.data();
          orphaned = linkedUser.role !== "partner" || linkedUser.partnerId !== partner.id;
        }
      }
      if (!orphaned) continue;
      try {
        await deletePartnerRecordsPermanently(partner.id, [], partner.name);
      } catch (error) {
        console.error(`Rekonsiliasi mitra ${partner.id} belum selesai:`, error);
      }
    }
  } finally {
    legacyPartnerReconcileRunning = false;
  }
}

async function deleteManagedUser(userId,button) {
  requireRole("superadmin");
  const user=store.users.find(item=>item.id===userId);
  if(!user || user.role==="superadmin" || user.uid===profile.uid) return;
  let partnerIdToDelete = null;
  if (user.role === "partner" && user.partnerId) {
    const linkedPartnerSnap = await getDoc(doc(db, "partners", String(user.partnerId)));
    const linkedUid = linkedPartnerSnap.exists() ? String(linkedPartnerSnap.data().linkedUserUid || "") : "";
    // Do not remove a partner profile that has already been relinked to another account.
    if (!linkedPartnerSnap.exists() || !linkedUid || linkedUid === userId) partnerIdToDelete = String(user.partnerId);
  }
  const warning = partnerIdToDelete
    ? `Hapus akun Mitra ${user.displayName||user.email} secara permanen dari KALAP? Profil akses, data mitra, semua menu, stok, pengajuan, stiker, penjualan, pembayaran, ringkasan closing, serta bagian transaksi yang terkait dengan mitra ini akan dihapus dari Firestore. Data menu mitra lain di dalam transaksi yang sama tetap dipertahankan.`
    : `Hapus akun ${user.displayName||user.email} beserta profil aksesnya dari KALAP?`;
  if(!await kalapConfirm(warning + "\n\nUntuk akun Mitra, identitas login Firebase Authentication juga akan dihapus melalui layanan server KALAP. Akun yang dihapus tidak dapat digunakan untuk masuk kembali.", {title:"Hapus akun secara permanen", confirmText:"Hapus akun", danger:true})) return;
  setBusy(button,true,"Menghapus...");
  setOperationLoading(true, "Menghapus akun", partnerIdToDelete
    ? "Membersihkan data Mitra, transaksi, ringkasan closing, dan identitas login. Jangan tutup halaman ini."
    : "Menghapus profil akses dan identitas login akun.");
  try{
    if (partnerIdToDelete) {
      const deletionResult = await deletePartnerRecordsPermanently(partnerIdToDelete, [userId], user.partnerName || user.displayName || "");
      const authStatus = deletionResult.alreadyMissingAuthUserCount
        ? ` ${deletionResult.alreadyMissingAuthUserCount} identitas login sudah tidak ada sebelumnya di Firebase Authentication.`
        : "";
      toast(`Profil akses Mitra dan seluruh data Firestore yang terkait berhasil dibersihkan.${authStatus}`,"success");
    } else {
      let authenticationCleanup = { deletedAuthUsers: 0, alreadyMissingAuthUsers: 0 };
      if (user.role === "partner") {
        // Akun Mitra yatim atau yang sudah tidak tertaut ke data mitra tetap
        // dihapus dari Authentication, tanpa menyentuh Mitra lain yang tertaut.
        authenticationCleanup = await deletePartnerAuthenticationUsers(user.partnerId || "", [userId], false);
      }
      await deleteDoc(doc(db,"users",userId));
      store.users = store.users.filter(item => item.id !== userId);
      if (usersLoaded) await updateDailyCacheRows("users", store.users);
      toast(user.role === "partner"
        ? `Profil akses berhasil dihapus. ${authenticationCleanup.deletedAuthUsers} identitas login dihapus dan ${authenticationCleanup.alreadyMissingAuthUsers} sudah tidak ada sebelumnya.`
        : "Profil akses akun berhasil dihapus dari Firestore.","success");
    }
  } catch(error){toast(`Penghapusan akun belum selesai: ${friendlyError(error)}. Identitas login mungkin sudah dihapus; coba hapus kembali untuk melanjutkan pembersihan data.`,"error");}
  finally{setOperationLoading(false);setBusy(button,false);}
}

async function sendManagedUserPasswordReset(userId,button) {
  requireRole("superadmin");
  const user=store.users.find(item=>item.id===userId);
  if(!user||!["spv","cashier"].includes(user.role)) return;
  if(!await kalapConfirm(`Kirim tautan reset kata sandi ke ${user.email}?`, {title:"Kirim reset kata sandi", confirmText:"Kirim tautan"})) return;
  setBusy(button,true,"Mengirim...");
  try{await sendPasswordResetEmail(auth,user.email);toast(`Tautan reset kata sandi dikirim ke ${user.email}.`,"success");}
  catch(error){toast(friendlyError(error),"error");}finally{setBusy(button,false);}
}

function filterMenuRows() {
  menuListSearchQuery = document.querySelector('#menu-search')?.value || "";
  menuStatusFilter = document.querySelector('#menu-status-filter')?.value || "all";
  menuListCurrentPage = 1;
  renderPage();
  const input = $("#menu-search");
  if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
}


function exportMenusCsv() {
  if(!["superadmin","spv"].includes(profile?.role)) return;
  const catalogOnly = profile.role === "superadmin";
  const activeMenus = store.menus.filter(menu => menu.deleted !== true && menu.active !== false);
  const rows=[catalogOnly ? ["Nama menu","Mitra","Harga jual","ID QR","Status"] : ["Nama menu","Mitra","Harga jual","Stok","ID QR","Status"],...activeMenus.map(menu=>catalogOnly ? [menu.name,menu.partnerName||"",menu.price,menuQrPayload(menu),"Aktif"] : [menu.name,menu.partnerName||"",menu.price,menuStockForDate(menu),menuQrPayload(menu),"Aktif"])];
  const csv=rows.map(row=>row.map(value=>`"${String(value??"").replace(/"/g,'""')}"`).join(",")).join("\r\n");
  const blob=new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8;"});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`KALAP-menu-aktif-${jakartaDateKey(new Date())}.csv`;a.click();URL.revokeObjectURL(url);
}

function pdfSafeText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}


function buildAvailableMenusPdf(menuRows, dateKey) {
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const rowsPerPage = 27;
  const pages = [];
  for (let offset = 0; offset < menuRows.length; offset += rowsPerPage) {
    const pageRows = menuRows.slice(offset, offset + rowsPerPage);
    const commands = [];
    // Latar merah KALAP; teks putih dan garis pembatas krem-khaki.
    commands.push("0.878 0 0 rg 0 0 595.28 841.89 re f");
    commands.push("1 1 1 rg");
    commands.push("BT /F1 18 Tf 48 790 Td (KALAP - MENU TERSEDIA) Tj ET");
    commands.push(`0.94 0.92 0.83 rg BT /F1 10 Tf 48 770 Td (Tanggal: ${pdfSafeText(formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" }))}) Tj ET`);
    commands.push("0.91 0.89 0.79 RG 0.8 w 48 748 m 547 748 l S");
    // Garis pemisah vertikal antara nama menu dan harga tanpa judul kolom.
    commands.push("0.91 0.89 0.79 RG 0.55 w 420 738 m 420 105 l S");
    let y = 724;
    for (const row of pageRows) {
      const name = pdfSafeText(row.name).slice(0, 58);
      const price = pdfSafeText(money(row.price));
      commands.push(`1 1 1 rg BT /F1 10 Tf 52 ${y} Td (${name}) Tj ET`);
      commands.push(`1 1 1 rg BT /F1 10 Tf 440 ${y} Td (${price}) Tj ET`);
      commands.push(`0.91 0.89 0.79 RG 0.35 w 48 ${y - 8} m 547 ${y - 8} l S`);
      y -= 22;
    }
    commands.push(`0.94 0.92 0.83 rg BT /F1 8 Tf 48 34 Td (Halaman ${pages.length + 1}) Tj ET`);
    pages.push(commands.join("\n"));
  }

  const objects = [];
  const addObject = value => { objects.push(value); return objects.length; };
  const catalogId = addObject("");
  const pagesId = addObject("");
  const fontId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const pageIds = [];
  for (const content of pages) {
    const contentId = addObject(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const pageId = addObject(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n%KALAP\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" });
}

function exportAvailableMenusPdf() {
  if (profile?.role !== "superadmin") return toast("Ekspor menu harian hanya tersedia untuk Superadmin.", "error");
  const todayKey = jakartaDateKey(new Date());
  const availableMenus = store.menus
    .filter(menu => menu.active !== false && menu.deleted !== true && menuStockForDate(menu, todayKey) > 0)
    .slice()
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base", numeric: true }));
  if (!availableMenus.length) return toast("Belum ada menu dengan stok tersedia hari ini untuk diekspor.", "info");
  try {
    const blob = buildAvailableMenusPdf(availableMenus, todayKey);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `KALAP-menu-tersedia-${todayKey}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`${integer(availableMenus.length)} menu tersedia berhasil diekspor ke PDF.`, "success");
  } catch (error) {
    console.error("Ekspor PDF menu harian gagal:", error);
    toast("PDF menu harian gagal dibuat. Silakan coba lagi.", "error");
  }
}

function groupMenusByPartner(menuRows) {
  const partnerById = new Map(store.partners.map(partner => [String(partner.id), partner]));
  const partnerByName = new Map(store.partners.map(partner => [String(partner.name || "").trim().toLocaleLowerCase("id-ID"), partner]));
  const groups = new Map();
  for (const menu of menuRows) {
    const storedPartnerId = String(menu.partnerId || "").trim();
    const storedPartnerName = String(menu.partnerName || "").trim();
    const partner = (storedPartnerId ? partnerById.get(storedPartnerId) : null)
      || (storedPartnerName ? partnerByName.get(storedPartnerName.toLocaleLowerCase("id-ID")) : null);
    const partnerId = storedPartnerId || String(partner?.id || "").trim();
    const partnerName = String(partner?.name || storedPartnerName || "Tanpa Mitra").trim() || "Tanpa Mitra";
    const key = partnerId || `name:${partnerName.toLocaleLowerCase("id-ID")}`;
    if (!groups.has(key)) groups.set(key, { partnerId, partnerName, items: [] });
    groups.get(key).items.push(menu);
  }
  return [...groups.values()]
    .map(group => ({
      ...group,
      items: group.items.slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base", numeric: true }))
    }))
    .sort((a, b) => a.partnerName.localeCompare(b.partnerName, "id", { sensitivity: "base", numeric: true }));
}

function buildPartnerGroupedMenusPdf(menuRows, status, dateKey) {
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const groups = groupMenusByPartner(menuRows);
  const pages = [];
  let commands = [];
  let y = 0;
  const statusLabel = status === "active" ? "MENU AKTIF" : "MENU NONAKTIF";

  const startPage = pageNumber => {
    commands = [];
    // Pertahankan identitas PDF KALAP: latar merah, teks putih, garis krem-khaki.
    commands.push("0.878 0 0 rg 0 0 595.28 841.89 re f");
    commands.push(`1 1 1 rg BT /F2 18 Tf 48 790 Td (KALAP - DAFTAR ${statusLabel}) Tj ET`);
    commands.push(`0.94 0.92 0.83 rg BT /F1 10 Tf 48 770 Td (Tanggal ekspor: ${pdfSafeText(formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" }))}) Tj ET`);
    commands.push("0.91 0.89 0.79 RG 0.8 w 48 750 m 547 750 l S");
    if (pageNumber > 1) commands.push(`0.94 0.92 0.83 rg BT /F1 8 Tf 490 770 Td (Halaman ${pageNumber}) Tj ET`);
    y = 730;
  };
  const finishPage = () => {
    commands.push(`0.94 0.92 0.83 rg BT /F1 8 Tf 48 30 Td (Halaman ${pages.length + 1}) Tj ET`);
    pages.push(commands.join("\n"));
  };
  const drawPartnerHeading = (group, continuation = false) => {
    // Judul mitra memisahkan setiap tabel; label kolom Nama Menu/Harga sengaja tidak ditampilkan.
    commands.push("0.91 0.89 0.79 RG 0.9 w 48 " + (y + 7) + " m 547 " + (y + 7) + " l S");
    commands.push(`1 1 1 rg BT /F2 12 Tf 52 ${y - 10} Td (${pdfSafeText(group.partnerName + (continuation ? " (lanjutan)" : ""))}) Tj ET`);
    commands.push(`0.94 0.92 0.83 rg BT /F1 9 Tf 475 ${y - 10} Td (${group.items.length} menu) Tj ET`);
    y -= 27;
    commands.push("0.91 0.89 0.79 RG 0.55 w 48 " + (y + 5) + " m 547 " + (y + 5) + " l S");
    // Garis vertikal dibuat per baris agar tidak memotong tabel mitra lain atau seluruh halaman.
  };

  startPage(1);
  for (const group of groups) {
    // Pastikan satu baris mitra dan setidaknya satu baris menu muat bersama.
    if (y < 105) {
      finishPage();
      startPage(pages.length + 1);
    }
    drawPartnerHeading(group, false);
    for (let index = 0; index < group.items.length; index += 1) {
      if (y < 62) {
        finishPage();
        startPage(pages.length + 1);
        drawPartnerHeading(group, true);
      }
      const row = group.items[index];
      const name = pdfSafeText(row.name || "Menu tanpa nama").slice(0, 58);
      const price = pdfSafeText(money(row.price));
      commands.push(`1 1 1 rg BT /F1 10 Tf 52 ${y - 10} Td (${name}) Tj ET`);
      commands.push(`1 1 1 rg BT /F1 10 Tf 440 ${y - 10} Td (${price}) Tj ET`);
      commands.push(`0.91 0.89 0.79 RG 0.35 w 420 ${y + 4} m 420 ${y - 17} l S`);
      commands.push(`0.91 0.89 0.79 RG 0.35 w 48 ${y - 17} m 547 ${y - 17} l S`);
      y -= 22;
    }
    y -= 18;
  }
  if (pages.length === 0 || commands.length) finishPage();

  const objects = [];
  const addObject = value => { objects.push(value); return objects.length; };
  const catalogId = addObject("");
  const pagesId = addObject("");
  const regularFontId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const boldFontId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageIds = [];
  for (const content of pages) {
    const contentId = addObject(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const pageId = addObject(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n%KALAP\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" });
}

function exportMenusByStatusPdf(status) {
  if (profile?.role !== "superadmin") return toast("Ekspor menu aktif/nonaktif hanya tersedia untuk Superadmin.", "error");
  if (!['active', 'inactive'].includes(status)) return;
  const statusLabel = status === "active" ? "aktif" : "nonaktif";
  const dateKey = jakartaDateKey(new Date());
  const selectedMenus = store.menus
    .filter(menu => menu.deleted !== true && (status === "active" ? menu.active !== false : menu.active === false))
    .slice()
    .sort((a, b) => String(a.partnerName || "").localeCompare(String(b.partnerName || ""), "id", { sensitivity: "base", numeric: true })
      || String(a.name || "").localeCompare(String(b.name || ""), "id", { sensitivity: "base", numeric: true }));
  if (!selectedMenus.length) return toast(`Belum ada menu ${statusLabel} untuk diekspor.`, "info");
  try {
    const groups = groupMenusByPartner(selectedMenus);
    const blob = buildPartnerGroupedMenusPdf(selectedMenus, status, dateKey);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `KALAP-menu-${statusLabel}-${dateKey}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`${integer(selectedMenus.length)} menu ${statusLabel} dari ${integer(groups.length)} mitra berhasil diekspor ke PDF.`, "success");
  } catch (error) {
    console.error(`Ekspor PDF menu ${statusLabel} gagal:`, error);
    toast(`PDF menu ${statusLabel} gagal dibuat. Silakan coba lagi.`, "error");
  }
}

function selectLabelMenu(menuId) {
  const menu = store.menus.find(row => row.id === menuId && row.active !== false && row.deleted !== true);
  if (!menu) return false;
  if (labelSelections.some(item => item.menuId === menu.id)) {
    toast(`${menu.name} sudah ada dalam daftar cetak.`, "info");
    return false;
  }
  labelSelections.push({ menuId: menu.id, copies: 1 });
  labelSearchQuery = "";
  labelSearchCurrentPage = 1;
  const input = $("#label-unified-search");
  if (input) { input.value = ""; input.focus(); }
  updateLabelSelectionSummary();
  refreshUnifiedLabelSearch();
  return true;
}

function refreshUnifiedLabelSearch() {
  const input = $("#label-unified-search"), results = $("#label-search-results");
  if (!input || !results) return;
  const queryText = String(input.value || "").trim().toLowerCase();
  labelSearchQuery = input.value;
  if (!queryText) {
    labelSearchCurrentPage = 1;
    results.innerHTML = "";
    return;
  }

  const allMatches = store.menus.filter(menu => menu.active !== false && menu.deleted !== true &&
    [menu.name, menu.partnerName, `${menu.name || ""} — ${menu.partnerName || "Mitra"}`, menuBarcode(menu), menuQrPayload(menu), menu.barcode]
      .some(value => String(value || "").toLowerCase().includes(queryText)))
    .sort((a,b) => String(a.name||"").localeCompare(String(b.name||"")));

  const totalPages = Math.max(1, Math.ceil(allMatches.length / labelSearchPageSize));
  labelSearchCurrentPage = Math.min(Math.max(1, labelSearchCurrentPage), totalPages);
  const start = (labelSearchCurrentPage - 1) * labelSearchPageSize;
  const visibleMenus = allMatches.slice(start, start + labelSearchPageSize);
  if (!allMatches.length) {
    results.innerHTML = `<div class="label-search-empty">Tidak ada menu atau mitra yang cocok. Pastikan QR berasal dari label menu KALAP.</div>`;
    return;
  }
  const pageNumbers = totalPages <= 7
    ? Array.from({ length: totalPages }, (_, index) => index + 1)
    : [...new Set([1, Math.max(2, labelSearchCurrentPage - 1), labelSearchCurrentPage, Math.min(totalPages - 1, labelSearchCurrentPage + 1), totalPages])].sort((a,b) => a - b);
  const numberedButtons = pageNumbers.map((page, index) => `${index && page - pageNumbers[index - 1] > 1 ? '<span class="page-ellipsis">…</span>' : ""}<button type="button" class="${page === labelSearchCurrentPage ? "active-page" : ""}" data-label-search-page-number="${page}" aria-current="${page === labelSearchCurrentPage ? "page" : "false"}">${page}</button>`).join("");
  const listHtml = visibleMenus.map(menu => {
    const alreadyAdded = labelSelections.some(item => item.menuId === menu.id);
    return `<button type="button" class="label-search-result ${alreadyAdded ? "selected" : ""}" data-label-menu="${menu.id}" ${alreadyAdded ? "disabled" : ""}><strong>${escapeHtml(menu.name)}</strong><span>${escapeHtml(menu.partnerName || "—")} · ${money(menu.price)} · ${alreadyAdded ? "Sudah ditambahkan" : "＋ Tambahkan"}</span></button>`;
  }).join("");
  const firstItem = start + 1;
  const lastItem = Math.min(start + labelSearchPageSize, allMatches.length);
  const paginationHtml = `<div class="pagination-row label-search-pagination"><span class="helper-text">Menampilkan ${firstItem}–${lastItem} dari ${integer(allMatches.length)} menu · Halaman ${labelSearchCurrentPage} dari ${totalPages}</span><div class="page-buttons"><button type="button" data-label-search-page="prev" ${labelSearchCurrentPage <= 1 ? "disabled" : ""} aria-label="Halaman sebelumnya" title="Sebelumnya">‹</button>${numberedButtons}<button type="button" data-label-search-page="next" ${labelSearchCurrentPage >= totalPages ? "disabled" : ""} aria-label="Halaman berikutnya" title="Berikutnya">›</button></div></div>`;
  results.innerHTML = listHtml + paginationHtml;
  $$('[data-label-menu]', results).forEach(button => button.addEventListener("click", () => selectLabelMenu(button.dataset.labelMenu)));
  results.querySelector('[data-label-search-page="prev"]')?.addEventListener("click", () => { labelSearchCurrentPage = Math.max(1, labelSearchCurrentPage - 1); refreshUnifiedLabelSearch(); });
  results.querySelector('[data-label-search-page="next"]')?.addEventListener("click", () => { labelSearchCurrentPage = Math.min(totalPages, labelSearchCurrentPage + 1); refreshUnifiedLabelSearch(); });
  $$('[data-label-search-page-number]', results).forEach(button => button.addEventListener("click", () => { labelSearchCurrentPage = Number(button.dataset.labelSearchPageNumber); refreshUnifiedLabelSearch(); }));
}

function updateLabelSelectionSummary() {
  const target = $("#label-selection-summary");
  if (!target) return;
  const validSelections = labelSelections.filter(entry => store.menus.some(menu => menu.id === entry.menuId && menu.active !== false && menu.deleted !== true));
  if (validSelections.length !== labelSelections.length) labelSelections = validSelections;
  const totalCopies = labelSelections.reduce((sum, entry) => sum + Number(entry.copies || 0), 0);
  const rows = labelSelections.map(entry => {
    const menu = store.menus.find(item => item.id === entry.menuId);
    if (!menu) return "";
    return `<div class="summary-row" style="gap:12px;align-items:center"><span style="min-width:0;flex:1"><strong>${escapeHtml(menu.name)}</strong><small style="display:block;color:#8b958c">${escapeHtml(menu.partnerName || "—")} · ${money(menu.price)} · QR ${escapeHtml(menuQrPayload(menu))}</small></span><label style="width:105px;flex:0 0 105px">Jumlah <input type="number" min="1" max="500" step="1" value="${integer(entry.copies || 1)}" data-label-copies="${entry.menuId}" aria-label="Jumlah label ${escapeHtml(menu.name)}" style="padding:8px;margin-top:4px"></label><button type="button" class="btn btn-danger btn-compact" data-label-remove="${entry.menuId}">Hapus</button></div>`;
  }).join("");
  target.hidden = labelSelections.length === 0;
  target.innerHTML = labelSelections.length
    ? `<div class="helper-text" style="margin-bottom:8px">${integer(labelSelections.length)} menu dipilih · ${integer(totalCopies)} label akan dicetak.</div>${rows}`
    : "";
  target.querySelectorAll("[data-label-copies]").forEach(input => input.addEventListener("change", () => {
    const entry = labelSelections.find(item => item.menuId === input.dataset.labelCopies);
    const copies = Number(input.value);
    if (!entry) return;
    if (!Number.isInteger(copies) || copies < 1 || copies > 500) { input.value = entry.copies; return toast("Jumlah label tiap menu harus antara 1 sampai 500.", "error"); }
    entry.copies = copies;
    updateLabelSelectionSummary();
  }));
  target.querySelectorAll("[data-label-remove]").forEach(button => button.addEventListener("click", () => {
    labelSelections = labelSelections.filter(item => item.menuId !== button.dataset.labelRemove);
    updateLabelSelectionSummary();
    refreshUnifiedLabelSearch();
  }));
  const submit = $("#label-print-form")?.querySelector('[type="submit"]');
  if (submit) submit.disabled = !labelSelections.length || totalCopies < 1 || totalCopies > 500;
}

function handleLabelSearchKeydown(event) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  const rawQuery = String(event.currentTarget.value || "").trim();
  const queryText = rawQuery.toLowerCase();
  const normalizedQuery = queryText.replace(/[\s-]/g, "");
  if (!queryText) return;
  const active = store.menus.filter(menu => menu.active !== false && menu.deleted !== true);
  const exact = active.find(menu => [menuBarcode(menu), menuQrPayload(menu), menu.barcode].some(value => {
    const candidate = String(value || "").trim().toLowerCase();
    return candidate === queryText || candidate.replace(/[\s-]/g, "") === normalizedQuery;
  }));
  if (exact) { selectLabelMenu(exact.id); return; }
  const matches = active.filter(menu => String(menu.name || "").trim().toLowerCase() === queryText);
  if (matches.length === 1) selectLabelMenu(matches[0].id);
  else if (matches.length > 1) toast(`Ada ${matches.length} menu dengan nama tersebut. Pilih menu dan mitra yang benar dari daftar.`, "info");
  else toast("Menu tidak ditemukan. Coba kata kunci lain atau scan QR menu KALAP.", "error");
}

function getPartnerStickerEligibleMenus() {
  const partnerId = String(profile?.partnerId || "");
  if (profile?.role !== "partner" || !partnerId) return [];
  return store.menus
    .filter(menu => String(menu.partnerId || "") === partnerId && menu.active !== false && menu.deleted !== true)
    .slice()
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
}

async function partnerStickerSubmit(event) {
  event.preventDefault();
  if (profile?.role !== "partner" || !currentUser?.uid) return toast("Fitur ini hanya tersedia untuk akun Mitra.", "error");
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const menuId = String(form.dataset.menuId || "");
  const copies = Number(form.elements.qty?.value);
  const selectedMenu = getPartnerStickerEligibleMenus().find(item => item.id === menuId);
  if (!selectedMenu) return toast("Menu tidak ditemukan atau bukan milik akun Mitra Anda.", "error");
  if (!Number.isInteger(copies) || copies < 1 || copies > 500) return toast("Jumlah stiker harus berupa angka bulat 1–500.", "error");

  setBusy(button, true, "Mengirim pengajuan...");
  try {
    const liveProfileSnap = await getDocFromServer(doc(db, "users", currentUser.uid));
    if (!liveProfileSnap.exists()) throw new Error("Profil Mitra tidak ditemukan.");
    const liveProfile = liveProfileSnap.data();
    if (liveProfile.active !== true || liveProfile.role !== "partner" || !liveProfile.partnerId) {
      throw new Error("Profil akun harus aktif dan memiliki role Mitra serta partnerId yang valid.");
    }

    const menuSnap = await getDocFromServer(doc(db, "menus", selectedMenu.id));
    if (!menuSnap.exists()) throw new Error(`Menu ${selectedMenu.name} tidak ditemukan.`);
    const menu = { id: menuSnap.id, ...menuSnap.data() };
    if (menu.partnerId !== liveProfile.partnerId) throw new Error(`Menu ${selectedMenu.name} bukan milik akun Mitra Anda. Pengajuan dibatalkan.`);
    if (menu.active === false || menu.deleted === true) throw new Error(`Menu ${selectedMenu.name} tidak aktif dan tidak dapat diajukan untuk cetak stiker.`);
    const branchId = String(menu.branchId || DEFAULT_BRANCH_ID);
    const price = Number(menu.price || 0);
    const menuName = String(menu.name || "").trim();
    if (!menuName || !Number.isSafeInteger(price) || price < 0) throw new Error(`Data nama atau harga menu ${selectedMenu.name} tidak valid. Hubungi Admin.`);

    const partnerName = String(liveProfile.partnerName || profile.partnerName || profile.displayName || "Mitra");
    const requestedByName = String(liveProfile.displayName || profile.displayName || "Mitra");
    const requestRef = doc(collection(db, "labelPrintRequests"));
    const batch = writeBatch(db);
    setBranchBatch(batch, requestRef, {
      branchId,
      partnerId: liveProfile.partnerId,
      partnerName,
      requestedBy: currentUser.uid,
      requestedByName,
      menuId: menu.id,
      menuName,
      price,
      barcode: String(menu.barcode || ""),
      copies,
      status: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await batch.commit();

    toast(`${integer(copies)} stiker untuk ${menuName} berhasil diajukan.`, "success");
    closePartnerQuantityModal();
    renderPage();
  } catch (error) {
    console.error("Pengajuan cetak stiker gagal:", error);
    toast(friendlyError(error), "error");
  } finally {
    setBusy(button, false);
  }
}

function printPartnerStickerRequest(requestId, button) {
  if (profile?.role !== "superadmin") return toast("Hanya Superadmin yang dapat mencetak pengajuan stiker Mitra.", "error");
  const request = store.labelPrintRequests.find(row => row.id === requestId && row.status === "pending");
  if (!request) return toast("Pengajuan sudah diproses atau tidak ditemukan.", "info");
  const copies = Number(request.copies);
  if (!Number.isInteger(copies) || copies < 1 || copies > 500) return toast("Jumlah stiker pada pengajuan tidak valid.", "error");
  const menu = {
    id: String(request.menuId || ""),
    name: String(request.menuName || "Menu Mitra"),
    price: Number(request.price || 0),
    barcode: String(request.barcode || "")
  };
  if (!menu.id || !Number.isSafeInteger(menu.price) || menu.price < 0) return toast("Data menu pada pengajuan tidak lengkap. Periksa menu dan ajukan ulang.", "error");
  if (typeof window.qrcode !== "function") return toast("Pustaka QR belum termuat. Periksa koneksi internet, lalu muat ulang halaman.", "error");
  setBusy(button, true, "Menyiapkan QR...");
  try {
    printMenuLabels(menu, copies, {
      onCleanup: completed => {
        if (!completed && button?.isConnected) setBusy(button, false);
      },
      onAfterPrint: async () => {
        try {
          await updateDoc(doc(db, "labelPrintRequests", requestId), {
            status: "printed",
            printedAt: serverTimestamp(),
            printedBy: currentUser.uid,
            printedByName: String(profile.displayName || profile.email || "Superadmin"),
            updatedAt: serverTimestamp()
          });
          toast(`${integer(copies)} stiker untuk ${menu.name} selesai dikirim ke proses cetak.`, "success");
        } catch (error) {
          console.error("Status pengajuan stiker gagal diperbarui:", error);
          toast(`Dialog cetak sudah ditutup, tetapi status antrean belum berubah: ${friendlyError(error)}`, "error");
        } finally {
          if (button?.isConnected) setBusy(button, false);
        }
      }
    });
    toast(`Menyiapkan ${integer(copies)} stiker ${menu.name}.`, "info");
  } catch (error) {
    setBusy(button, false);
    console.error(error);
    toast(error?.message || "Pekerjaan cetak stiker gagal disiapkan.", "error");
  }
}

function handleBulkLabelPrint(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const selections = labelSelections.map(entry => ({
    menu: store.menus.find(item => item.id === entry.menuId && item.active !== false && item.deleted !== true),
    copies: Number(entry.copies)
  })).filter(entry => entry.menu);
  const totalCopies = selections.reduce((sum, entry) => sum + entry.copies, 0);
  if (!selections.length) return toast("Tambahkan minimal satu menu sebelum mencetak.", "error");
  if (selections.some(entry => !Number.isInteger(entry.copies) || entry.copies < 1 || entry.copies > 500) || totalCopies > 500) return toast("Jumlah total label harus antara 1 sampai 500.", "error");
  if (typeof window.qrcode !== "function") return toast("Pustaka QR belum termuat. Periksa koneksi internet, lalu muat ulang halaman.", "error");
  setBusy(button, true, "Menyiapkan QR...");
  try {
    printMenuLabels(selections);
    toast(`${integer(selections.length)} menu · ${integer(totalCopies)} label disiapkan dalam satu pekerjaan cetak QR ukuran 30 × 40 mm.`, "success");
  } catch (error) {
    console.error(error);
    toast(error?.message || "QR gagal disiapkan. Periksa koneksi internet dan ulangi.", "error");
  } finally {
    setTimeout(() => setBusy(button, false), 700);
  }
}

function drawMenuQr(target, value) {
  if (!target || typeof window.qrcode !== "function") throw new Error("Pustaka QR belum termuat.");
  const code = String(value || "").trim();
  if (!/^\d{12}$/.test(code)) throw new Error("ID QR menu harus berupa 12 digit angka.");

  // Fixed QR Version 1 / Error Correction M: exactly 21 x 21 modules.
  // Each module is mapped to a whole number of 203-DPI printer dots to avoid
  // fractional scaling, gray edges, and uneven black squares on ECO80BT.
  const qr = window.qrcode(1, "M");
  qr.addData(code, "Numeric");
  qr.make();
  const modules = qr.getModuleCount();
  if (modules !== 21) throw new Error(`Ukuran QR tidak sesuai (ditemukan ${modules} modul).`);

  const printerDotsPerModule = 7; // Fixed 30 × 40 mm portrait label.
  const moduleMm = printerDotsPerModule * 25.4 / 203;
  const quietZone = 4;
  const totalModules = modules + quietZone * 2;
  const sizeMm = totalModules * moduleMm;

  target.innerHTML = "";
  target.style.background = "#fff";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "QR Code menu KALAP");
  svg.setAttribute("viewBox", `0 0 ${totalModules} ${totalModules}`);
  svg.setAttribute("width", `${sizeMm.toFixed(3)}mm`);
  svg.setAttribute("height", `${sizeMm.toFixed(3)}mm`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.style.setProperty("width", `${sizeMm.toFixed(3)}mm`, "important");
  svg.style.setProperty("height", `${sizeMm.toFixed(3)}mm`, "important");
  svg.style.maxWidth = "100%";
  svg.style.maxHeight = "100%";
  svg.style.flex = "0 0 auto";
  svg.style.display = "block";
  svg.style.shapeRendering = "crispEdges";

  const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  background.setAttribute("x", "0");
  background.setAttribute("y", "0");
  background.setAttribute("width", String(totalModules));
  background.setAttribute("height", String(totalModules));
  background.setAttribute("fill", "#fff");
  svg.appendChild(background);

  let pathData = "";
  for (let row = 0; row < modules; row += 1) {
    for (let col = 0; col < modules; col += 1) {
      if (qr.isDark(row, col)) {
        const x = col + quietZone;
        const y = row + quietZone;
        pathData += `M${x} ${y}h1v1h-1z`;
      }
    }
  }
  const modulesPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  modulesPath.setAttribute("d", pathData);
  modulesPath.setAttribute("fill", "#000");
  modulesPath.setAttribute("shape-rendering", "crispEdges");
  svg.appendChild(modulesPath);
  target.appendChild(svg);
  return svg;
}

function openLabelModal(menuId) {
  const menu = store.menus.find(item => item.id === menuId && item.deleted !== true);
  if (!menu) return;
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-label-backdrop><section class="modal"><div class="modal-head"><div><h2>Cetak label</h2><p>${escapeHtml(menu.name)} · ${money(menu.price)}</p></div><button class="modal-close" data-label-close>×</button></div><div id="label-preview" class="label-preview"><div class="label-preview-name">${escapeHtml(menu.name)}</div><div id="label-preview-barcode" class="label-preview-barcode"></div><div class="label-preview-price">${money(menu.price)}</div></div><form id="label-print-form"><div class="form-field"><label>Jumlah label yang dicetak</label><input name="copies" type="number" min="1" max="300" value="1" required></div><div class="form-actions"><button type="button" class="btn btn-light" data-label-close>Batal</button><button type="submit" class="btn btn-primary">Cetak sekarang</button></div></form></section></div>`;
  try { drawMenuQr(root.querySelector("#label-preview-barcode"), menuQrPayload(menu)); }
  catch (error) { root.querySelector("#label-preview-barcode").textContent = "QR tidak dapat dibuat. Periksa koneksi internet."; }
  root.querySelector("#label-print-form").addEventListener("submit", event => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const copies = Math.min(300, Math.max(1, Number(formData.get("copies")) || 1));
    root.innerHTML = "";
    printMenuLabels(menu, copies);
  });
  root.querySelectorAll("[data-label-close], [data-label-backdrop]").forEach(item => item.addEventListener("click", event => {
    if (event.target === item || item.matches("[data-label-close]")) root.innerHTML = "";
  }));
}

function printMenuLabels(menuOrItems, copies = 1, options = {}) {
  if (typeof window.qrcode !== "function") throw new Error("Pustaka QR belum termuat.");
  const items = Array.isArray(menuOrItems) ? menuOrItems : [{ menu: menuOrItems, copies }];
  const normalizedItems = items.map(entry => ({ menu: entry.menu, copies: Number(entry.copies) }));
  const totalCopies = normalizedItems.reduce((sum, entry) => sum + entry.copies, 0);
  if (!normalizedItems.length || normalizedItems.some(entry => !entry.menu || !Number.isInteger(entry.copies) || entry.copies < 1 || entry.copies > 500) || totalCopies > 500) throw new Error("Jumlah label harus antara 1 sampai 500 untuk seluruh menu.");
  if (document.body.classList.contains("printing-labels")) throw new Error("Pekerjaan cetak label sebelumnya belum selesai.");

  // KALAP hanya mendukung label GAP ukuran 30 × 40 mm (portrait).
  const layout = { width: 30, height: 40, qrWidth: 27, qrHeight: 26, qrSize: 25.4, rows: "auto minmax(0, 1fr) 4.2mm", padding: ".6mm 1mm" };
  let root = document.getElementById("label-print-root");
  if (!root) { root = document.createElement("div"); root.id = "label-print-root"; document.body.appendChild(root); }
  root.innerHTML = "";
  root.dataset.size = "30x40";

  // Semua menu dan jumlah salinannya digabung ke satu dialog / spool job.
  const fragment = document.createDocumentFragment();
  normalizedItems.forEach(({ menu, copies: itemCopies }) => {
    const template = document.createElement("div");
    template.className = "print-label";
    // Nama menu dibiarkan pada ukuran yang mudah dibaca dan dibungkus ke baris berikutnya.
    // Area QR akan menyesuaikan sisa ruang agar nama panjang tetap terlihat utuh.
    template.innerHTML = `<div class="print-label-name">${escapeHtml(menu.name || "Menu")}</div><div class="print-label-barcode"></div><div class="print-label-price">${money(menu.price)}</div>`;
    drawMenuQr(template.querySelector(".print-label-barcode"), menuQrPayload(menu));
    for (let index = 0; index < itemCopies; index += 1) fragment.appendChild(template.cloneNode(true));
  });
  root.appendChild(fragment);

  let printStyle = document.getElementById("kalap-label-print-dynamic-style");
  if (!printStyle) {
    printStyle = document.createElement("style");
    printStyle.id = "kalap-label-print-dynamic-style";
    document.head.appendChild(printStyle);
  }
  const { width, height, qrWidth, qrHeight, qrSize, rows, padding } = layout;
  printStyle.textContent = `
    @page { size: 30mm 40mm; margin: 0 !important; }
    @media print {
      html, body { width: 30mm !important; min-width: 30mm !important; height: 40mm !important; min-height: 40mm !important; margin: 0 !important; padding: 0 !important; background: #fff !important; }
      body.printing-labels { width: 30mm !important; min-width: 30mm !important; }
      body.printing-labels > *:not(#label-print-root) { display: none !important; }
      body.printing-labels #label-print-root { display: block !important; position: static !important; width: 30mm !important; max-width: 30mm !important; margin: 0 !important; padding: 0 !important; }
      body.printing-labels .print-label { display: grid !important; grid-template-columns: 1fr !important; grid-template-rows: ${rows} !important; row-gap: .2mm !important; align-content: center !important; justify-items: center !important; width: 30mm !important; min-width: 30mm !important; max-width: 30mm !important; height: 40mm !important; min-height: 40mm !important; max-height: 40mm !important; margin: 0 !important; padding: ${padding} !important; box-sizing: border-box !important; overflow: hidden !important; border: 0 !important; box-shadow: none !important; background: #fff !important; color: #000 !important; break-after: page !important; page-break-after: always !important; }
      body.printing-labels .print-label:last-child { break-after: auto !important; page-break-after: auto !important; }
      body.printing-labels .print-label-name { display:block !important; width:100% !important; min-width:0 !important; height:auto !important; min-height:0 !important; max-height:none !important; line-height:1.05 !important; align-self:center !important; white-space:normal !important; overflow-wrap:anywhere !important; word-break:normal !important; overflow:visible !important; text-overflow:clip !important; text-align:center !important; font:600 7.5pt/1.05 Arial,sans-serif !important; transform: translateY(1.5mm) !important; }
      body.printing-labels .print-label-barcode { display:flex !important; align-items:center !important; justify-content:center !important; width:${qrWidth}mm !important; max-width:100% !important; height:100% !important; min-height:0 !important; max-height:${qrHeight}mm !important; align-self:stretch !important; overflow:hidden !important; background:#fff !important; transform: translateY(1.5mm) !important; }
      body.printing-labels .print-label-barcode svg { display: block !important; width: ${qrSize}mm !important; height: ${qrSize}mm !important; max-width: 100% !important; max-height: 100% !important; shape-rendering: crispEdges !important; }
      body.printing-labels .print-label-price { height: auto !important; line-height: 1.05 !important; align-self: center !important; font: 700 9pt/1.05 Arial, sans-serif !important; white-space: nowrap !important; transform: translate(.5mm, -1mm) !important; }
    }
  `;

  document.body.classList.add("printing-labels");
  let cleaned = false;
  let safetyTimer = null;
  const cleanup = completed => {
    if (cleaned) return;
    cleaned = true;
    if (safetyTimer) clearTimeout(safetyTimer);
    document.body.classList.remove("printing-labels");
    root.innerHTML = "";
    delete root.dataset.size;
    window.removeEventListener("afterprint", onAfterPrint);
    if (typeof options.onCleanup === "function") {
      Promise.resolve().then(() => options.onCleanup(completed)).catch(error => {
        console.error("Callback pembersihan cetak gagal:", error);
      });
    }
    if (completed && typeof options.onAfterPrint === "function") {
      Promise.resolve().then(() => options.onAfterPrint()).catch(error => {
        console.error("Callback setelah cetak gagal:", error);
      });
    }
  };
  const onAfterPrint = () => cleanup(true);
  window.addEventListener("afterprint", onAfterPrint, { once: true });

  // One browser print invocation sends the complete set as a single job.
  // Each GAP label remains one physical page so the printer can detect the gap.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    try { window.print(); }
    catch (error) { cleanup(false); console.error(error); toast("Dialog cetak gagal dibuka. Periksa driver printer.", "error"); }
  }));
  safetyTimer = setTimeout(() => cleanup(false), 15 * 60 * 1000);
}

function closePartnerQuantityModal() {
  const root = $("#modal-root");
  if (root) root.innerHTML = "";
}

function resolvePartnerMenuForBranch(sourceMenu, branchId) {
  const targetBranchId = String(branchId || DEFAULT_BRANCH_ID);
  const normalizeName = value => String(value || "").trim().toLocaleLowerCase("id-ID").replace(/\s+/g, " ");
  const sourceName = normalizeName(sourceMenu?.name);
  if (!sourceName) return null;
  const sameBranch = store.menus.filter(item => item.partnerId === profile?.partnerId
    && String(item.branchId || DEFAULT_BRANCH_ID) === targetBranchId
    && item.active !== false && item.deleted !== true
    && normalizeName(item.name) === sourceName);
  const exactSource = sameBranch.find(item => item.id === sourceMenu?.id);
  if (exactSource) return exactSource;
  if (sameBranch.length === 1) return sameBranch[0];
  const sourceBarcode = String(sourceMenu?.barcode || "").trim();
  if (sourceBarcode) {
    const byBarcode = sameBranch.filter(item => String(item.barcode || "").trim() === sourceBarcode);
    if (byBarcode.length === 1) return byBarcode[0];
  }
  const byPrice = sameBranch.filter(item => Number(item.price || 0) === Number(sourceMenu?.price || 0));
  return byPrice.length === 1 ? byPrice[0] : null;
}

function partnerBranchName(branchId) {
  const id = String(branchId || DEFAULT_BRANCH_ID);
  return branches.find(branch => branch.id === id)?.name
    || (id === DEFAULT_BRANCH_ID ? "Cabang 1" : id);
}

function partnerMenuBranchChoices(sourceMenu) {
  const activeBranches = branches.filter(branch => branch.active !== false);
  const choices = activeBranches.map(branch => ({
    branch,
    menu: resolvePartnerMenuForBranch(sourceMenu, branch.id)
  }));
  const sourceBranchId = String(sourceMenu?.branchId || DEFAULT_BRANCH_ID);
  if (!choices.some(item => item.branch.id === sourceBranchId)) {
    // Jangan tampilkan cabang yang hilang/nonaktif seolah-olah masih dapat menerima stok.
    const sourceBranch = {
      id: sourceBranchId,
      name: sourceBranchId === DEFAULT_BRANCH_ID ? "Cabang 1" : sourceBranchId,
      active: false
    };
    choices.unshift({ branch: sourceBranch, menu: null });
  }
  return choices;
}

function openPartnerQuantityModal(kind, menuId) {
  if (profile?.role !== "partner" || !profile.partnerId) return toast("Fitur ini hanya tersedia untuk akun Mitra.", "error");
  const menu = store.menus.find(item => item.id === String(menuId)
    && item.partnerId === profile.partnerId && item.active !== false && item.deleted !== true);
  if (!menu) return toast("Menu tidak ditemukan atau bukan milik akun Mitra Anda.", "error");
  if (kind !== "sticker" && !branchesLoaded) return toast("Daftar cabang masih dimuat. Silakan pilih menu kembali beberapa saat lagi.", "info");
  const isSticker = kind === "sticker";
  const max = isSticker ? 500 : 100000;
  const title = isSticker ? "Ajukan cetak stiker" : "Ajukan stok masuk";
  const label = isSticker ? "Jumlah stiker yang ingin dicetak" : "Jumlah stok yang ingin diajukan";
  const submitLabel = isSticker ? "Ajukan cetak stiker" : "Kirim pengajuan stok";
  const branchChoices = isSticker ? [] : partnerMenuBranchChoices(menu);
  const currentBranchId = String(menu.branchId || DEFAULT_BRANCH_ID);
  const availableBranchChoices = branchChoices.filter(choice => choice.branch.active !== false && Boolean(choice.menu));
  if (!isSticker && !availableBranchChoices.length) {
    return toast("Menu ini belum terhubung dengan cabang aktif. Hubungi Admin untuk mendaftarkan menu pada cabang tujuan.", "error");
  }
  const selectedBranchChoice = !isSticker
    ? (availableBranchChoices.find(choice => choice.branch.id === currentBranchId) || availableBranchChoices[0])
    : null;
  const initialMenu = selectedBranchChoice?.menu || menu;
  const branchOptions = branchChoices.map(choice => {
    const branchName = String(choice.branch.name || choice.branch.id);
    const available = choice.branch.active !== false && Boolean(choice.menu);
    const isSelected = available && choice.branch.id === selectedBranchChoice?.branch.id;
    const unavailableLabel = choice.branch.active === false ? " — cabang nonaktif" : " — menu belum terdaftar";
    return `<option value="${escapeHtml(choice.branch.id)}" data-menu-id="${escapeHtml(choice.menu?.id || "")}" ${isSelected ? "selected" : ""} ${available ? "" : "disabled"}>${escapeHtml(branchName)}${available ? "" : unavailableLabel}</option>`;
  }).join("");
  const branchField = !isSticker ? `<div class="form-field"><label for="partner-quantity-branch">Cabang tujuan stok</label><select id="partner-quantity-branch" name="branchId" required>${branchOptions}</select><small class="helper-text">Jumlah yang diajukan hanya masuk ke cabang yang dipilih. Cabang yang belum memiliki menu ini tidak dapat dipilih.</small></div>` : "";
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop partner-quantity-backdrop" data-partner-quantity-backdrop><section class="modal partner-quantity-modal" role="dialog" aria-modal="true" aria-labelledby="partner-quantity-title"><div class="modal-head"><div><h2 id="partner-quantity-title">${title}</h2><p>Pastikan nama menu dan cabang tujuan sudah benar.</p></div><button type="button" class="modal-close" data-partner-quantity-close aria-label="Tutup">×</button></div><div class="partner-quantity-menu-confirm"><small>Menu yang dipilih</small><strong>${escapeHtml(initialMenu.name || "Menu")}</strong><span>${money(initialMenu.price || 0)}</span></div><form id="partner-quantity-form" data-menu-id="${escapeHtml(initialMenu.id)}" data-kind="${isSticker ? "sticker" : "stock"}"><div class="form-field"><label for="partner-quantity-input">${label}</label><input id="partner-quantity-input" name="qty" type="number" min="1" max="${max}" step="1" inputmode="numeric" placeholder="Masukkan jumlah" required></div>${branchField}<div class="form-actions"><button type="button" class="btn btn-light" data-partner-quantity-close>Batal</button><button type="submit" class="btn btn-primary">${submitLabel}</button></div></form></section></div>`;
  root.querySelectorAll("[data-partner-quantity-close]").forEach(button => button.addEventListener("click", closePartnerQuantityModal));
  root.querySelector("[data-partner-quantity-backdrop]")?.addEventListener("click", event => {
    if (event.target === event.currentTarget) closePartnerQuantityModal();
  });
  const branchSelect = root.querySelector("#partner-quantity-branch");
  branchSelect?.addEventListener("change", () => {
    const option = branchSelect.selectedOptions[0];
    const targetMenuId = String(option?.dataset.menuId || "");
    const targetMenu = store.menus.find(item => item.id === targetMenuId && item.partnerId === profile?.partnerId);
    const form = root.querySelector("#partner-quantity-form");
    const submit = form?.querySelector('[type="submit"]');
    if (!targetMenu) {
      if (submit) submit.disabled = true;
      return toast("Menu untuk cabang tersebut belum tersedia. Daftarkan menu yang sama pada cabang tujuan terlebih dahulu.", "error");
    }
    form.dataset.menuId = targetMenu.id;
    if (submit) submit.disabled = false;
    const priceNode = root.querySelector(".partner-quantity-menu-confirm span");
    if (priceNode) priceNode.textContent = money(targetMenu.price || 0);
  });
  root.querySelector("#partner-quantity-form")?.addEventListener("submit", isSticker ? partnerStickerSubmit : stockRequestSubmit);
  requestAnimationFrame(() => root.querySelector("#partner-quantity-input")?.focus());
}

async function stockRequestSubmit(event) {
  event.preventDefault();
  if (profile?.role !== "partner" || !profile.partnerId) return toast("Fitur ini hanya tersedia untuk akun Mitra.", "error");
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const menuId = String(form.dataset.menuId || "");
  const branchId = String(form.elements.branchId?.value || "").trim();
  const qty = Number(form.elements.qty?.value);
  const menu = store.menus.find(item => item.id === menuId && item.partnerId === profile.partnerId && item.active !== false && item.deleted !== true);
  if (!menu) return toast("Menu tidak ditemukan atau bukan milik akun Mitra Anda.", "error");
  if (!branchId || String(menu.branchId || DEFAULT_BRANCH_ID) !== branchId) return toast("Pilih cabang yang memiliki menu tersebut sebelum mengirim pengajuan.", "error");
  if (!Number.isInteger(qty) || qty < 1 || qty > 100000) return toast("Jumlah stok harus berupa angka bulat 1–100.000.", "error");
  const todayKey = jakartaDateKey(new Date());
  const hasManualStockToday = (Array.isArray(menu.manualStockInputDates) && menu.manualStockInputDates.map(String).includes(todayKey))
    || store.dailyStockMovements.some(row => row.menuId === menuId
      && movementBusinessDate(row) === todayKey
      && row.source === "manual" && row.type === "in"
      && !row.voided && !row.hiddenFromDaily && row.supersededBySuperadminEdit !== true);
  if (hasManualStockToday) {
    return kalapAlert("Stok untuk menu ini sudah diinput oleh tim hari ini. Pengajuan Mitra tidak perlu dibuat agar stok tidak tercatat dua kali.", "Stok sudah diinput oleh tim");
  }

  setBusy(button, true, "Mengirim pengajuan...");
  try {
    await callApi("createStockRequest", { menuId: menu.id, qty, branchId });
    const todayKey = jakartaDateKey(new Date());
    if (stockDailyDateKey !== todayKey) {
      stockDailyDateKey = todayKey;
      stockDailyCurrentPage = 1;
      stockDailySearchQuery = "";
      requestCurrentPage = 1;
      requestSearchQuery = "";
      subscribeStockDailyDate(todayKey);
    }
    const selectedBranchName = branches.find(item => item.id === branchId)?.name || branchId;
    toast(`${integer(qty)} unit ${menu.name} berhasil diajukan ke ${selectedBranchName}.`, "success");
    closePartnerQuantityModal();
    renderPage();
  } catch (error) {
    const message = friendlyError(error);
    if (String(error?.message || "").includes("STOK_SUDAH_DIINPUT_TIM:")) {
      kalapAlert(String(error.message).replace("STOK_SUDAH_DIINPUT_TIM: ", ""), "Stok sudah diinput oleh tim");
    } else {
      toast(message, "error");
    }
  } finally {
    setBusy(button, false);
  }
}

async function acceptStockRequest(requestId, button) {
  const requestKey = String(requestId || "");
  if (requestBulkApprovalRunning || !requestKey || activeStockApprovalIds.has(requestKey)) return;
  const request = store.stockRequests.find(item => item.id === requestKey);
  if (!request || !["pending", "revised", "expired"].includes(request.status)) return;
  const requestMenu = store.menus.find(menu => menu.id === request.menuId);
  const targetBranchId = String(request.branchId || requestMenu?.branchId || DEFAULT_BRANCH_ID);
  if (profile?.role === "superadmin" && effectiveBranchId() !== targetBranchId) {
    return toast(`Pilih workspace ${partnerBranchName(targetBranchId)} terlebih dahulu untuk menerima pengajuan ini.`, "info");
  }
  if (profile?.role === "spv" && String(effectiveBranchId() || "") !== targetBranchId) {
    return toast("Pengajuan ini bukan milik cabang yang ditugaskan pada akun SPV.", "error");
  }
  activeStockApprovalIds.add(requestKey);
  setBusy(button, true, "Menyimpan...");
  try {
    const result = await callApi("receiveStock", {
      menuId: request.menuId, qty: Number(request.qty), branchId: request.branchId || store.menus.find(menu => menu.id === request.menuId)?.branchId || DEFAULT_BRANCH_ID,
      note: `Penerimaan pengajuan mitra ${request.partnerName || ""}`, requestId
    });
    if ($("#manual-stock-input-form")) $("#modal-root").innerHTML = "";
    if (result.lockReleasePending) {
      toast(`Stok ${result.menuName} sudah berhasil diterima dan dicatat. Pengunci pengajuan belum terlepas; jangan ulangi penerimaan. Hubungi Admin untuk membersihkan pengunci.`, "info");
    } else {
      toast(result.adjustmentType
        ? `Koreksi diterima. Stok ${result.menuName} ${result.adjustmentType} ${integer(Math.abs(result.stockDelta))} unit.`
        : `Pengajuan diterima. ${integer(result.qty)} unit ${result.menuName} ditambahkan ke stok.`, "success");
    }
  } catch (error) {
    console.error("Penerimaan stok gagal:", { code: error?.code || "", phase: error?.kalapStockPhase || "", message: error?.message || error });
    toast(stockFirestoreError("Penerimaan stok", error), "error");
  }
  finally { activeStockApprovalIds.delete(requestKey); setBusy(button, false); }
}

async function acceptAllStockRequests(button) {
  if (requestBulkApprovalRunning) return;
  if (!["superadmin", "spv"].includes(profile?.role)) {
    requestSelectAll = false;
    renderPage();
    return toast("Hanya SPV atau Superadmin yang dapat menyetujui semua pengajuan.", "error");
  }
  const requests = requestBulkCandidateIds
    .map(id => store.stockRequests.find(item => item.id === id))
    .filter(item => item && ["pending", "revised", "expired"].includes(String(item.status || "").toLowerCase()));
  if (!requests.length) {
    requestSelectAll = false;
    renderPage();
    return toast("Tidak ada pengajuan yang menunggu persetujuan.", "info");
  }
  if (profile?.role === "superadmin") {
    const activeBranchId = effectiveBranchId();
    const hasCrossBranchRequest = requests.some(request => {
      const menu = store.menus.find(item => item.id === request.menuId);
      return String(request.branchId || menu?.branchId || DEFAULT_BRANCH_ID) !== String(activeBranchId || "");
    });
    if (hasCrossBranchRequest) {
      return toast("Pilih workspace cabang yang sesuai sebelum menyetujui pengajuan stok.", "info");
    }
  }
  requestBulkApprovalRunning = true;
  const checkbox = $("#request-select-all");
  if (checkbox) checkbox.disabled = true;
  try {
    const confirmed = await kalapConfirm(
      `Setujui seluruh ${integer(requests.length)} pengajuan stok yang sedang ditampilkan setelah filter pencarian? Jumlah stok akan langsung ditambahkan atau disesuaikan ke saldo menu terkait.`,
      { title: "Terima semua stok", confirmText: "Setujui semua", danger: false }
    );
    if (!confirmed) return;
    setBusy(button, true, "Memproses...");
    let succeeded = 0;
    const failures = [];
    const lockWarnings = [];
    for (const request of requests) {
      const requestKey = String(request.id || "");
      if (!requestKey || activeStockApprovalIds.has(requestKey)) {
        failures.push(`${request.menuName || "Menu"}: pengajuan sedang diproses.`);
        continue;
      }
      activeStockApprovalIds.add(requestKey);
      try {
        const receivedResult = await callApi("receiveStock", {
          menuId: request.menuId,
          qty: Number(request.qty),
          branchId: request.branchId || store.menus.find(menu => menu.id === request.menuId)?.branchId || DEFAULT_BRANCH_ID,
          note: `Penerimaan pengajuan mitra ${request.partnerName || ""}`,
          requestId: request.id
        });
        succeeded += 1;
        if (receivedResult?.lockReleasePending) {
          lockWarnings.push(`${request.menuName || "Menu"}: stok sudah diterima, tetapi pengunci belum terlepas.`);
        }
      } catch (error) {
        failures.push(`${request.menuName || "Menu"}: ${stockFirestoreError("Penerimaan stok", error)}`);
      } finally {
        activeStockApprovalIds.delete(requestKey);
      }
    }
    if (failures.length) {
      const details = failures.slice(0, 2).join(" · ");
      toast(`${succeeded} pengajuan berhasil disetujui, ${failures.length} gagal. ${details}`, "error");
    } else if (lockWarnings.length) {
      toast(`${succeeded} pengajuan stok berhasil disetujui. Periksa pengunci: ${lockWarnings.slice(0, 2).join(" · ")}`, "info");
    } else {
      toast(`${succeeded} pengajuan stok berhasil disetujui.`, "success");
    }
  } catch (error) {
    toast(friendlyError(error), "error");
  } finally {
    requestBulkApprovalRunning = false;
    requestSelectAll = false;
    setBusy(button, false);
    renderPage();
  }
}

function openReviseStockRequestModal(requestId) {
  const request = store.stockRequests.find(item => item.id === requestId);
  if (!request || (!["pending", "revised"].includes(request.status)
    && !(profile?.role === "superadmin" && request.status === "expired"))) return;
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-request-modal-backdrop><section class="modal"><div class="modal-head"><div><h2>Revisi jumlah pengajuan</h2><p>${escapeHtml(request.partnerName || "Mitra")} · ${escapeHtml(request.menuName || "Menu")}</p></div><button class="modal-close" data-request-modal-close>×</button></div><form id="revise-stock-request-form"><div class="form-field"><label>Jumlah baru</label><input name="qty" type="number" min="1" max="100000" step="1" value="${Number(request.qty)}" required></div><div class="form-field"><label>Catatan revisi (opsional)</label><input name="note" maxlength="160" placeholder="Contoh: jumlah disesuaikan dengan stok yang diterima"></div><div class="form-actions"><button type="button" class="btn btn-light" data-request-modal-close>Batal</button><button type="submit" class="btn btn-primary">Simpan revisi</button></div></form></section></div>`;
  root.querySelector("#revise-stock-request-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const data = Object.fromEntries(new FormData(form));
    setBusy(button, true, "Menyimpan...");
    try {
      await callApi("reviseStockRequest", { requestId, qty: Number(data.qty), note: data.note || "" });
      root.innerHTML = "";
      toast("Jumlah pengajuan berhasil direvisi. Pengajuan tetap menunggu persetujuan.", "success");
    } catch (error) { toast(stockFirestoreError("Revisi koreksi stok", error), "error"); }
    finally { setBusy(button, false); }
  });
  root.querySelectorAll("[data-request-modal-close], [data-request-modal-backdrop]").forEach(item => item.addEventListener("click", event => {
    if (event.target === item || item.matches("[data-request-modal-close]")) root.innerHTML = "";
  }));
}

function openRejectStockRequestModal(requestId) {
  const request = store.stockRequests.find(item => item.id === requestId);
  if (!request || !["pending", "revised"].includes(request.status)) return;
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-request-modal-backdrop><section class="modal"><div class="modal-head"><div><h2>Tolak pengajuan stok</h2><p>${escapeHtml(request.partnerName || "Mitra")} · ${escapeHtml(request.menuName || "Menu")} · ${integer(request.qty)} unit</p></div><button class="modal-close" data-request-modal-close>×</button></div><form id="reject-stock-request-form"><div class="form-field"><label>Alasan penolakan</label><input name="reason" maxlength="160" placeholder="Contoh: jumlah tidak sesuai / stok belum diterima"></div><div class="form-actions"><button type="button" class="btn btn-light" data-request-modal-close>Batal</button><button type="submit" class="btn btn-primary">Tolak pengajuan</button></div></form></section></div>`;
  root.querySelector("#reject-stock-request-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const reason = String(new FormData(form).get("reason") || "").trim();
    setBusy(button, true, "Memproses...");
    try {
      await callApi("rejectStockRequest", { requestId, reason });
      root.innerHTML = "";
      toast("Pengajuan ditolak. Stok tidak berubah.", "success");
    } catch (error) { toast(friendlyError(error), "error"); }
    finally { setBusy(button, false); }
  });
  root.querySelectorAll("[data-request-modal-close], [data-request-modal-backdrop]").forEach(item => item.addEventListener("click", event => {
    if (event.target === item || item.matches("[data-request-modal-close]")) root.innerHTML = "";
  }));
}

function openReceivedStockAdjustmentModal(requestId) {
  const request = store.stockRequests.find(item => item.id === requestId);
  if (!request || request.status !== "received" || profile?.role !== "partner") return;
  const currentQty = Number(request.receivedQty ?? request.qty);
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-request-modal-backdrop><section class="modal"><div class="modal-head"><div><h2>Ajukan edit stok diterima</h2><p>${escapeHtml(request.menuName || "Menu")} · Jumlah tercatat ${integer(currentQty)} unit</p></div><button class="modal-close" data-request-modal-close>×</button></div>
    <form id="received-stock-adjustment-form"><div class="form-field"><label>Jumlah stok yang benar</label><input name="qty" type="number" min="1" max="100000" step="1" value="${currentQty}" required><small class="helper-text">Masukkan jumlah total yang seharusnya tercatat untuk pengajuan ini, bukan selisihnya. Admin/SPV akan memeriksa sebelum saldo stok berubah.</small></div><div class="form-field"><label>Alasan koreksi</label><input name="note" maxlength="160" placeholder="Contoh: sebelumnya salah input jumlah"></div><div class="form-actions"><button type="button" class="btn btn-light" data-request-modal-close>Batal</button><button type="submit" class="btn btn-primary">Kirim permintaan edit</button></div></form></section></div>`;
  root.querySelector("#received-stock-adjustment-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const data = Object.fromEntries(new FormData(form));
    setBusy(button, true, "Mengirim...");
    try {
      const result = await callApi("createStockAdjustmentRequest", { requestId, qty: Number(data.qty), note: data.note || "" });
      root.innerHTML = "";
      const detail = result.deltaQty > 0 ? `ditambah ${integer(result.deltaQty)}` : `dikurangi ${integer(Math.abs(result.deltaQty))}`;
      toast(`Permintaan edit stok dikirim: ${detail} dari ${integer(result.previousQty)} menjadi ${integer(result.qty)} unit. Menunggu persetujuan Admin/SPV.`, "success");
    } catch (error) { toast(friendlyError(error), "error"); }
    finally { setBusy(button, false); }
  });
  root.querySelectorAll("[data-request-modal-close], [data-request-modal-backdrop]").forEach(item => item.addEventListener("click", event => {
    if (event.target === item || item.matches("[data-request-modal-close]")) root.innerHTML = "";
  }));
}

async function deleteReceivedStockRequest(requestId, button) {
  if (profile?.role !== "superadmin") return toast("Hanya Superadmin yang dapat menghapus riwayat pengajuan diterima.", "error");
  const request = store.stockRequests.find(item => item.id === requestId);
  if (!request || request.status !== "received") return;
  const confirmed = await kalapConfirm(
    `Hapus riwayat pengajuan ${request.menuName || "menu"} milik ${request.partnerName || "mitra"}? Saldo stok dan catatan pergerakan stok tidak akan dihapus atau diubah.`,
    { title: "Hapus riwayat pengajuan", confirmText: "Hapus riwayat", danger: true }
  );
  if (!confirmed) return;
  setBusy(button, true, "Menghapus...");
  try {
    beginDestructiveMutation();
    await callApi("deleteReceivedStockRequest", { requestId });
    toast("Riwayat pengajuan berhasil dihapus. Saldo stok tetap aman.", "success");
  } catch (error) { toast(friendlyError(error), "error"); }
  finally { setBusy(button, false); }
}

async function openManualStockInputModal(event) {
  if (!["superadmin", "spv"].includes(profile?.role)) return toast("Input stok manual hanya dapat dilakukan Admin/SPV.", "error");
  const triggerButton = event?.currentTarget || $("#open-manual-stock-input");
  if (!menusLoaded || requestPageMenusPartial) {
    setBusy(triggerButton, true, "Memuat menu...");
    try {
      await ensureFullRequestMenuCatalog();
    } catch (error) {
      console.error("Katalog menu untuk input manual gagal dimuat:", error);
      toast(`Katalog menu gagal dimuat: ${friendlyError(error)}`, "error");
      setBusy(triggerButton, false);
      return;
    }
    setBusy(triggerButton, false);
  }
  const targetBusinessDate = String(stockDailyDateKey || jakartaDateKey(new Date()));
  const todayBusinessDate = jakartaDateKey(new Date());
  if (targetBusinessDate < todayBusinessDate) return toast("Input stok hanya dapat dilakukan untuk hari ini atau tanggal yang akan datang.", "error");
  const futureTarget = targetBusinessDate > todayBusinessDate;
  const root = $("#modal-root");
  const targetDateLabel = formatDate(dateFromKey(targetBusinessDate), { day: "numeric", month: "long", year: "numeric" });
  root.innerHTML = `<div class="modal-backdrop" data-manual-stock-backdrop><section class="modal"><div class="modal-head"><div><h2>Input stok manual</h2><p>Tujuan tanggal: <strong>${targetDateLabel}</strong>. Scan QR/barcode menu atau ketik nama menu.${futureTarget ? " Stok akan dijadwalkan dan baru tersedia saat tanggal tersebut dimulai." : " Stok hanya ditambahkan jika tidak ada pengajuan yang menunggu."}</p></div><button class="modal-close" data-manual-stock-close>×</button></div>
    <form id="manual-stock-input-form"><div class="form-field"><label>Scan QR / cari nama menu</label><input id="manual-stock-lookup" type="search" autocomplete="off" placeholder="Scan QR atau ketik nama menu..." autofocus></div>
      <div id="manual-stock-search-results" class="manual-lookup-results"></div><div id="manual-stock-selected" class="manual-existing-banner"></div>
      <input type="hidden" name="menuId" value="">
      <div id="manual-stock-quantity-fields" class="hidden"><div class="form-field"><label>Jumlah stok masuk tanggal ${targetDateLabel}</label><input name="qty" type="number" min="1" max="100000" step="1" placeholder="Jumlah unit" required></div><div class="form-field"><label>Catatan (opsional)</label><input name="note" maxlength="160" placeholder="Contoh: stok kiriman tanggal ${targetDateLabel}"></div><div class="form-actions"><button class="btn btn-primary" type="submit">Simpan stok</button></div></div>
      <div id="manual-stock-pending" class="hidden"></div>
    </form></section></div>`;
  const lookup = root.querySelector("#manual-stock-lookup");
  const results = root.querySelector("#manual-stock-search-results");
  const selected = root.querySelector("#manual-stock-selected");
  const quantityFields = root.querySelector("#manual-stock-quantity-fields");
  const pendingBox = root.querySelector("#manual-stock-pending");
  const close = () => { root.innerHTML = ""; };
  root.querySelectorAll("[data-manual-stock-close], [data-manual-stock-backdrop]").forEach(item => item.addEventListener("click", event => {
    if (event.target === item || item.matches("[data-manual-stock-close]")) close();
  }));

  const selectMenu = async menu => {
    if (!menu) return;
    root.querySelector('[name="menuId"]').value = menu.id;
    lookup.value = `${menu.name} · ${menuQrPayload(menu)}`;
    results.innerHTML = "";
    selected.classList.add("show");
    selected.innerHTML = `<strong>${escapeHtml(menu.name)}</strong><br><small>Mitra: ${escapeHtml(menu.partnerName || "—")} · Stok sekarang: ${integer(menuStockForDate(menu))} unit · QR ID: ${escapeHtml(menuQrPayload(menu))}</small>`;
    quantityFields.classList.add("hidden");
    pendingBox.classList.add("hidden");
    pendingBox.innerHTML = "";
    let pending = store.stockRequests.filter(request => request.menuId === menu.id
      && String(request.businessDate || dayKeyFromTimestamp(request.createdAt)) === targetBusinessDate
      && ["pending", "revised"].includes(request.status));
    if (!futureTarget) {
      try {
        const lockSnap = await getDoc(doc(db, "stockRequestLocks", menu.id));
        if (lockSnap.exists()) {
          const lock = lockSnap.data();
          const requestSnap = lock.requestId ? await getDoc(doc(db, "stockRequests", lock.requestId)) : null;
          if (requestSnap?.exists() && ["pending", "revised"].includes(requestSnap.data().status)
            && String(requestSnap.data().businessDate || dayKeyFromTimestamp(requestSnap.data().createdAt)) === targetBusinessDate) {
            const lockedRequest = { id: requestSnap.id, ...requestSnap.data() };
            if (!pending.some(row => row.id === lockedRequest.id)) pending.push(lockedRequest);
            if (!store.stockRequests.some(row => row.id === lockedRequest.id)) store.stockRequests.push(lockedRequest);
          }
        }
      } catch (error) {
        console.warn("Pemeriksaan pengajuan aktif gagal:", error);
        toast("Status pengajuan tidak dapat diperiksa. Jangan input manual sebelum data tersinkron.", "error");
        pending = pending.length ? pending : [{ id: "", menuId: menu.id, menuName: menu.name, partnerName: menu.partnerName, qty: 0, status: "pending", checkFailed: true }];
      }
    }
    if (pending.length) {
      pendingBox.classList.remove("hidden");
      const pendingQty = pending.reduce((sum, row) => sum + Math.max(0, Number(row.qty || 0)), 0);
      pendingBox.innerHTML = `<div class="manual-pending-summary">Pengajuan stok: ${integer(pendingQty)}</div>${pending.filter(row => row.id).map(row => `<button type="button" class="btn btn-primary" data-manual-approve-request="${row.id}">Setuju</button>`).join("")}`;
      pendingBox.querySelectorAll("[data-manual-approve-request]").forEach(button => button.addEventListener("click", () => acceptStockRequest(button.dataset.manualApproveRequest, button)));
    } else {
      quantityFields.classList.remove("hidden");
      quantityFields.querySelector('[name="qty"]').focus();
    }
  };

  const drawMatches = () => {
    const q = lookup.value.trim().toLowerCase();
    if (!q) { results.innerHTML = ""; return; }
    const matches = store.menus.filter(menu => menu.active !== false
      && [menu.name, menuBarcode(menu), menuQrPayload(menu), menu.barcode, menu.partnerName].some(value => String(value || "").toLowerCase().includes(q))).slice(0, 8);
    results.innerHTML = matches.map(menu => `<button type="button" data-manual-stock-select="${menu.id}"><strong>${escapeHtml(menu.name)}</strong><br><small>${escapeHtml(menu.partnerName || "—")} · stok ${integer(menuStockForDate(menu))} · QR ${escapeHtml(menuQrPayload(menu))}</small></button>`).join("")
      || `<div class="helper-text">Menu tidak ditemukan. Pastikan menu sudah didaftarkan di Menu Baru.</div>`;
    results.querySelectorAll("[data-manual-stock-select]").forEach(button => button.addEventListener("click", () => selectMenu(store.menus.find(menu => menu.id === button.dataset.manualStockSelect))));
  };
  lookup.addEventListener("input", drawMatches);
  lookup.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const q = lookup.value.trim().toLowerCase();
    const exact = store.menus.find(menu => menu.active !== false && [menuBarcode(menu), menuQrPayload(menu), menu.barcode].some(value => String(value || "").toLowerCase() === q));
    const matches = exact ? [exact] : store.menus.filter(menu => menu.active !== false && String(menu.name || "").trim().toLowerCase() === q);
    if (matches.length === 1) selectMenu(matches[0]);
    else if (matches.length > 1) drawMatches();
    else toast("Menu tidak ditemukan. Ketik nama menu atau scan QR yang terdaftar.", "error");
  });
  root.querySelector("#manual-stock-input-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const menu = store.menus.find(row => row.id === data.menuId);
    if (!menu) return toast("Pilih menu terlebih dahulu.", "error");
    const businessDate = targetBusinessDate;
    const todayKey = jakartaDateKey(new Date());
    if (businessDate < todayKey) return toast("Tanggal input sudah lewat. Pilih hari ini atau tanggal yang akan datang.", "error");
    const localPending = store.stockRequests.filter(row => row.menuId === menu.id
      && String(row.businessDate || dayKeyFromTimestamp(row.createdAt)) === businessDate
      && ["pending", "revised"].includes(String(row.status || "pending").toLowerCase()));
    if (localPending.length) {
      pendingBox.classList.remove("hidden");
      quantityFields.classList.add("hidden");
      const pendingQty = localPending.reduce((sum, row) => sum + Math.max(0, Number(row.qty || 0)), 0);
      pendingBox.innerHTML = `<div class="manual-pending-summary">Pengajuan stok: ${integer(pendingQty)}</div>${localPending.filter(row => row.id).map(row => `<button type="button" class="btn btn-primary" data-manual-approve-request="${row.id}">Setuju</button>`).join("")}`;
      pendingBox.querySelectorAll("[data-manual-approve-request]").forEach(approveButton => approveButton.addEventListener("click", () => acceptStockRequest(approveButton.dataset.manualApproveRequest, approveButton)));
      return;
    }
    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, "Menyimpan...");
    try {
      const result = await callApi("receiveStock", { menuId: menu.id, qty: Number(data.qty), note: data.note || "Input manual oleh Admin/SPV", businessDate });
      const branchId = effectiveBranchId() || String(menu.branchId || "cabang-1");
      menu.manualStockInputDates = [...new Set([...(Array.isArray(menu.manualStockInputDates) ? menu.manualStockInputDates : []), businessDate])].sort();
      if (!result.scheduledForFuture) {
        menu.stock = Number(result.stockAfter ?? menu.stock ?? 0);
        if (isPartnerStockMenu(menu)) menu.stockBusinessDate = businessDate;
        menu.updatedAt = new Date();
        if (result.movementId) menu.lastMovementId = result.movementId;
      }
      if (result.movementId) {
        store.dailyStockMovements = [{
          id: result.movementId, type: "in", qty: Number(result.qty || data.qty),
          businessDate, ...(result.scheduledForFuture ? { scheduledForFuture: true } : {}),
          menuId: menu.id, menuName: result.menuName || menu.name,
          partnerId: menu.partnerId || null, partnerName: menu.partnerName || "—",
          stockBefore: Number(result.stockBefore || 0), stockAfter: Number(result.stockAfter || 0),
          note: data.note || "Input manual oleh Admin/SPV", source: "manual", branchId,
          requestId: null, actorUid: currentUser?.uid || null,
          actorName: profile?.displayName || profile?.email || "Pengguna", createdAt: new Date()
        }, ...store.dailyStockMovements.filter(row => row.id !== result.movementId)];
      }
      close();
      renderPage();
      if (result.scheduledForFuture) {
        toast(`Stok ${result.menuName} sebanyak ${integer(result.qty)} unit berhasil dijadwalkan untuk ${formatDate(dateFromKey(businessDate), { day: "numeric", month: "long", year: "numeric" })}. Stok tersedia saat tanggal tersebut dimulai.`, "success");
      } else {
        toast(`Stok ${result.menuName} bertambah ${integer(result.qty)} unit.`, "success");
      }
    } catch (error) { toast(stockFirestoreError("Input stok manual", error), "error"); }
    finally { setBusy(button, false); }
  });
  lookup.focus();
}

function openDailyStockEditModal(movementId) {
  if (!["superadmin", "spv"].includes(profile?.role)) return toast("Hanya SPV atau Superadmin yang dapat mengedit stok harian.", "error");
  const movement = store.dailyStockMovements.find(item => item.id === movementId);
  if (!movement || movement.type !== "in" || movement.voided) return toast("Batch stok ini tidak dapat diedit.", "error");
  let currentQty = Number(movement.editedQty ?? movement.qty ?? 0);
  if (profile?.role === "superadmin" && movement.requestId && movement.editedAsNetTotal !== true) {
    const seen = new Set();
    let parent = store.stockRequests.find(item => item.id === movement.requestId) || null;
    let nextId = String(parent?.latestAdjustmentRequestId || "").trim();
    while (nextId && !seen.has(nextId) && seen.size < 20) {
      seen.add(nextId);
      const correction = store.stockRequests.find(item => item.id === nextId);
      if (!correction) break;
      if (correction.status === "received" && correction.requestType === "adjustment") {
        const delta = Number(correction.deltaQty ?? (Number(correction.qty) - Number(correction.previousQty)));
        if (Number.isSafeInteger(delta)) currentQty += delta;
      }
      parent = correction;
      nextId = String(parent.latestAdjustmentRequestId || "").trim();
    }
  }
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-daily-stock-edit-backdrop><section class="modal"><div class="modal-head"><div><h2>Edit stok masuk</h2><p>${escapeHtml(movement.menuName || "Menu")} · ${escapeHtml(movement.partnerName || "—")}</p></div><button class="modal-close" data-daily-stock-edit-close>×</button></div><form id="daily-stock-edit-form"><div class="form-field"><label>Jumlah akhir batch</label><input name="qty" type="number" min="1" max="100000" step="1" value="${currentQty}" required></div><div class="form-field"><label>Catatan perubahan</label><input name="note" maxlength="160" placeholder="Contoh: koreksi jumlah input"></div><div class="form-actions"><button type="button" class="btn btn-light" data-daily-stock-edit-close>Batal</button><button type="submit" class="btn btn-primary">Simpan perubahan</button></div></form></section></div>`;
  root.querySelector("#daily-stock-edit-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('[type="submit"]');
    const data = Object.fromEntries(new FormData(form));
    const qty = Number(data.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 100000) return toast("Jumlah stok harus antara 1 sampai 100.000.", "error");
    setBusy(button, true, "Menyimpan...");
    try {
      const result = await callApi("editDailyStockMovement", { movementId, qty, note: data.note });
      const currentMovement = store.dailyStockMovements.find(row => row.id === movementId) || movement;
      currentMovement.editedQty = Number(result.nextQty ?? qty);
      currentMovement.editedFromQty = Number(result.oldQty ?? currentMovement.qty ?? 0);
      currentMovement.editedAt = new Date();
      currentMovement.editedBy = currentUser?.uid || null;
      currentMovement.editedByName = profile?.displayName || profile?.email || "SPV";
      currentMovement.editNote = String(data.note || "Jumlah batch stok diperbarui.");
      if (Number(result.delta || 0) !== 0 || result.menuAligned === true) {
        const menu = store.menus.find(row => row.id === (result.menuId || currentMovement.menuId));
        if (menu) {
          menu.stock = Number(result.stockAfter ?? menu.stock ?? 0);
          if (isPartnerStockMenu(menu)) menu.stockBusinessDate = result.businessDate || jakartaDateKey(new Date());
          menu.updatedAt = new Date();
          if (result.adjustmentMovementId) menu.lastMovementId = result.adjustmentMovementId;
        }
        if (result.adjustmentMovementId) {
          store.dailyStockMovements = [{
            id: result.adjustmentMovementId, type: "adjustment", qty: Math.abs(Number(result.delta)),
            adjustmentDelta: Number(result.delta), businessDate: result.businessDate || jakartaDateKey(new Date()),
            changeType: Number(result.delta) > 0 ? "ditambah" : "dikurang",
            menuId: currentMovement.menuId, menuName: currentMovement.menuName || result.menuName || "Menu",
            partnerId: currentMovement.partnerId || null, partnerName: currentMovement.partnerName || "—",
            stockBefore: Number(result.stockBefore || 0), stockAfter: Number(result.stockAfter || 0),
            note: String(data.note || `Edit jumlah batch stok menjadi ${qty} unit`),
            source: "stock_daily_edit", sourceMovementId: movementId,
            requestId: currentMovement.requestId || null, branchId: effectiveBranchId() || currentMovement.branchId || "cabang-1",
            actorUid: currentUser?.uid || null, actorName: profile?.displayName || profile?.email || "SPV",
            createdAt: new Date()
          }, ...store.dailyStockMovements.filter(row => row.id !== result.adjustmentMovementId)];
        }
      }
      if (currentMovement.requestId) {
        const request = store.stockRequests.find(row => row.id === currentMovement.requestId);
        if (request) {
          request.qty = qty; request.receivedQty = qty; request.editedAt = new Date();
          request.editedBy = currentUser?.uid || null; request.editedByName = profile?.displayName || profile?.email || "SPV";
          request.editNote = String(data.note || "Jumlah batch stok diperbarui.");
        }
      }
      root.innerHTML = "";
      renderPage();
      toast("Jumlah stok berhasil diperbarui dan selisihnya sudah disesuaikan ke saldo POS.", "success");
    } catch (error) { toast(friendlyError(error), "error"); }
    finally { setBusy(button, false); }
  });
  root.querySelectorAll("[data-daily-stock-edit-close], [data-daily-stock-edit-backdrop]").forEach(item => item.addEventListener("click", event => {
    if (event.target === item || item.matches("[data-daily-stock-edit-close]")) root.innerHTML = "";
  }));
}

async function deleteDailyStockMovement(movementId, button) {
  if (!["superadmin", "spv"].includes(profile?.role)) return toast("Hanya SPV atau Superadmin yang dapat menghapus stok harian.", "error");
  const movement = store.dailyStockMovements.find(item => item.id === movementId);
  if (!movement || movement.type !== "in" || movement.voided) return toast("Batch stok tidak ditemukan atau sudah dihapus.", "error");
  const effectiveQty = Number(movement.editedQty || movement.qty || 0);
  const dateLabel = formatDate(movement.createdAt, { day: "numeric", month: "long", year: "numeric" });
  const ok = await kalapConfirm(
    `Batalkan penerimaan stok ${movement.menuName || "menu"} (jumlah batch saat ini ${integer(effectiveQty)} unit) tanggal ${dateLabel}? Saldo yang dikurangi dihitung dari jumlah akhir batch setelah edit dan seluruh koreksi yang telah diterima. Batch asli disembunyikan dari daftar operasional, pengajuan terkait ditandai dibatalkan, dan catatan audit tetap disimpan. Jika sebagian batch sudah terjual, saldo yang masih tersedia dikurangi sampai nol dan jumlah yang sudah terpakai dicatat di audit.`,
    { title: "Hapus stok masuk", confirmText: "Hapus stok", danger: true }
  );
  if (!ok) return;
  setBusy(button, true, "Menghapus...");
  try {
    beginDestructiveMutation();
    const result = await callApi("deleteDailyStockMovement", { movementId });
    toast(result.scheduledCancelled
      ? "Jadwal stok berhasil dibatalkan. Saldo stok hari ini tidak berubah."
      : `Penerimaan stok berhasil dibatalkan. Saldo disesuaikan dari ${integer(result.stockBefore)} menjadi ${integer(result.stockAfter)} unit.${result.alreadyConsumedQty ? ` ${integer(result.alreadyConsumedQty)} unit sudah terpakai dan dicatat dalam audit.` : ""}`, "success");
  } catch (error) { toast(stockFirestoreError("Penghapusan stok", error), "error"); }
  finally { setBusy(button, false); }
}

async function resetEntireSystem(button) {
  if (profile?.role !== "superadmin" || profile?.active !== true) {
    return toast("Reset seluruh sistem hanya dapat dilakukan oleh Superadmin aktif.", "error");
  }
  const confirmed = await confirmFullSystemReset();
  if (!confirmed) return;
  setBusy(button, true, "Menyiapkan reset...");
  try {
    beginDestructiveMutation();
    const result = await callApi("resetEntireSystem", {
      onProgress: (current, total) => { if (button) button.textContent = `Reset ${current}/${total}...`; }
    });
    const count = result.counts || {};
    toast(`Reset selesai. ${integer(count.menusStockReset)} saldo menu menjadi 0; ${integer(count.transactions)} transaksi, ${integer(count.stockMovements)} pergerakan stok, ${integer(count.stockRequests)} pengajuan, dan seluruh data operasional terkait dibersihkan. Menu, mitra, dan akun login tetap tersimpan.`, "success");
    stockDailyDateKey = jakartaDateKey(new Date());
    stockDailyCurrentPage = 1;
    requestCurrentPage = 1;
    // Snapshot Firestore yang sudah aktif akan memperbarui tabel dan dashboard
    // setelah setiap batch. Render ulang hanya untuk mereset halaman/filter lokal.
    renderPage();
  } catch (error) {
    console.error("Reset Seluruh Sistem gagal", {
      code: error?.code || "unknown", phase: error?.kalapFullResetPhase || "tidak diketahui",
      committedChunks: error?.kalapCommittedChunks || 0, message: error?.message || String(error), error
    });
    const phase = String(error?.kalapFullResetPhase || "proses reset");
    const partial = Number(error?.kalapCommittedChunks || 0);
    toast(`Reset gagal pada tahap ${phase}. ${partial ? `${partial} batch sudah berhasil diterapkan; jalankan ulang setelah memeriksa data.` : "Tidak ada batch perubahan yang berhasil diterapkan."} Detail: ${friendlyError(error)}`, "error");
  } finally {
    setBusy(button, false);
  }
}

async function resetDailyOperations(dateKey, button) {
  if (!["superadmin", "spv"].includes(profile?.role)) return toast("Hanya SPV atau Superadmin yang dapat melakukan reset harian.", "error");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ""))) return toast("Tanggal reset tidak valid.", "error");
  const selectedText = formatDate(dateFromKey(dateKey), { day: "numeric", month: "long", year: "numeric" });
  const ok = await kalapConfirm(
    `Reset seluruh aktivitas KALAP tanggal ${selectedText}? Stok masuk dan penyesuaian pada tanggal itu akan dibalik dari saldo, transaksi serta catatan keuangan terkait akan dihapus, dan pengajuan yang masih menunggu pada tanggal itu akan dihapus permanen tanpa status batal atau pemberitahuan di akun Mitra. Pengajuan yang sudah Direvisi atau Ditolak tetap terlihat oleh Mitra. Data closing tanggal itu juga dibersihkan. Tindakan ini tidak dapat dibatalkan.`,
    { title: "Reset harian", confirmText: "Ya, reset tanggal ini", danger: true }
  );
  if (!ok) return;
  setBusy(button, true, "Mereset...");
  try {
    const result = await callApi("resetDailyOperations", { dateKey });
    toast(`Reset ${dateKey} selesai. ${integer(result.transactionCount)} transaksi, ${integer(result.stockMovementCount)} pergerakan stok, dan ${integer(result.stockRequestCount || 0)} pengajuan dihapus.`, "success");
    stockDailyCurrentPage = 1;
    subscribeStockDailyDate(dateKey);
    if (activePage === "closing") subscribeClosingSummaries(dateKey);
    renderPage();
  } catch (error) {
    console.error("Reset Harian gagal", { code: error?.code || "unknown", message: error?.message || String(error), error });
    if (error?.code === "permission-denied") {
      const detail = String(error?.message || "Missing or insufficient permissions.").slice(0, 160);
      const stage = String(error?.kalapResetPhase || "tahap tidak diketahui");
      toast(`Reset ditolak Firestore pada tahap ${stage} (${error.code}): ${detail}.`, "error");
    } else {
      toast(friendlyError(error), "error");
    }
  }
  finally { setBusy(button, false); }
}

function renderStockRequestForm() {
  const ownMenus = store.menus.filter(menu => menu.partnerId === profile.partnerId && menu.active !== false && menu.deleted !== true)
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  const pages = Math.max(1, Math.ceil(ownMenus.length / partnerStockRequestPageSize));
  partnerStockRequestCurrentPage = Math.min(Math.max(1, partnerStockRequestCurrentPage), pages);
  const start = (partnerStockRequestCurrentPage - 1) * partnerStockRequestPageSize;
  const visibleMenus = ownMenus.slice(start, start + partnerStockRequestPageSize);
  const pageNumbers = pages <= 7 ? Array.from({ length: pages }, (_, index) => index + 1)
    : [...new Set([1, Math.max(2, partnerStockRequestCurrentPage - 1), partnerStockRequestCurrentPage, Math.min(pages - 1, partnerStockRequestCurrentPage + 1), pages])].sort((a, b) => a - b);
  const numberedButtons = pageNumbers.map((page, index) => `${index && page - pageNumbers[index - 1] > 1 ? '<span class="page-ellipsis">…</span>' : ""}<button type="button" class="${page === partnerStockRequestCurrentPage ? "active-page" : ""}" data-partner-stock-page-number="${page}" aria-current="${page === partnerStockRequestCurrentPage ? "page" : "false"}">${page}</button>`).join("");
  const pagination = ownMenus.length > partnerStockRequestPageSize ? `<div class="pagination-row"><span class="helper-text">${integer(ownMenus.length)} menu · halaman ${partnerStockRequestCurrentPage} dari ${pages} · ${partnerStockRequestPageSize} menu per halaman</span><div class="page-buttons"><button type="button" data-partner-stock-page="prev" ${partnerStockRequestCurrentPage <= 1 ? "disabled" : ""} aria-label="Sebelumnya" title="Sebelumnya">‹</button>${numberedButtons}<button type="button" data-partner-stock-page="next" ${partnerStockRequestCurrentPage >= pages ? "disabled" : ""} aria-label="Berikutnya" title="Berikutnya">›</button></div></div>` : "";
  return `<section class="panel" style="margin-bottom:15px">${panelHeader("Ajukan stok", "Pilih menu dan jumlah, lalu tentukan cabang tujuan pada formulir berikutnya.")}
    ${ownMenus.length ? `<div class="partner-action-menu-grid">${visibleMenus.map(menu => { const menuBranchId = String(menu.branchId || DEFAULT_BRANCH_ID); const menuBranchName = branches.find(branch => branch.id === menuBranchId)?.name || (menuBranchId === DEFAULT_BRANCH_ID ? "Cabang 1" : menuBranchId); return `<button type="button" class="partner-action-menu" data-partner-stock-menu="${escapeHtml(menu.id)}"><span class="partner-action-menu-copy"><strong class="partner-action-menu-name">${escapeHtml(menu.name || "Menu")}</strong><small class="partner-action-menu-meta">${money(menu.price || 0)} · ${escapeHtml(menuBranchName)}</small></span><span class="partner-action-menu-cta">Pilih menu <span aria-hidden="true">›</span></span></button>`; }).join("")}</div>${pagination}` : `<div class="table-empty">Belum ada menu aktif yang terdaftar untuk akun ini.</div>`}
  </section>`;
}

function closeSidebarDrawer(){
  const sidebar=$("#sidebar"),backdrop=$("#sidebar-backdrop"),toggle=$("#mobile-menu-btn");
  sidebar?.classList.remove("open");backdrop?.classList.remove("open");toggle?.setAttribute("aria-expanded","false");
}
function toggleSidebarDrawer(){
  const sidebar=$("#sidebar"),backdrop=$("#sidebar-backdrop"),toggle=$("#mobile-menu-btn");
  const opening=!sidebar.classList.contains("open");sidebar.classList.toggle("open",opening);backdrop?.classList.toggle("open",opening);toggle?.setAttribute("aria-expanded",String(opening));
}

// Keep orientation state in sync with the actual viewport. The PWA manifest allows every orientation.
function updateKalapOrientation() {
  document.documentElement.dataset.orientation = window.innerWidth > window.innerHeight ? "landscape" : "portrait";
}
function releaseKalapRuntimeOrientationLock() {
  // Clear any runtime lock left by a previous in-app view. The installed PWA's
  // default orientation is configured as "any" in manifest.webmanifest.
  try { screen.orientation?.unlock?.(); } catch (error) { /* Browser may not expose the API. */ }
}
window.addEventListener("resize", updateKalapOrientation, { passive: true });
window.addEventListener("orientationchange", updateKalapOrientation, { passive: true });
if (screen.orientation?.addEventListener) screen.orientation.addEventListener("change", updateKalapOrientation);
window.addEventListener("pageshow", releaseKalapRuntimeOrientationLock, { passive: true });
releaseKalapRuntimeOrientationLock();
updateKalapOrientation();

let deferredInstallPrompt=null;
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();deferredInstallPrompt=event;$("#install-app-btn")?.classList.remove("hidden");});
$("#install-app-btn")?.addEventListener("click",async()=>{if(!deferredInstallPrompt)return;deferredInstallPrompt.prompt();await deferredInstallPrompt.userChoice;deferredInstallPrompt=null;$("#install-app-btn")?.classList.add("hidden");});
window.addEventListener("appinstalled",()=>{$("#install-app-btn")?.classList.add("hidden");toast("KALAP berhasil dipasang di perangkat.","success");});
if("serviceWorker" in navigator && (location.protocol==="https:" || location.hostname==="localhost")){
  window.addEventListener("load", async ()=>{
    try {
      const registration = await navigator.serviceWorker.register("./service-worker.js?v=2.4.8", { updateViaCache: "none" });
      // Ask Chrome to check the new shell immediately; the WebAPK manifest itself
      // is refreshed separately by Chrome's Android WebAPK updater.
      await registration.update().catch(()=>{});
    } catch(error) {
      console.warn("PWA service worker tidak terdaftar:", error);
    }
  });
}

// Global interactions
$("#login-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!isFirebaseConfigured) return;
  const button=$("#login-submit");
  setBusy(button,true,"Menghubungkan...");
  setOperationLoading(true, "Menghubungkan ke KALAP", "Memverifikasi email dan kata sandi akun.");
  try {
    const remember = $("#login-remember")?.checked === true;
    await authPersistenceReady.catch(() => {});
    if (authPersistenceMode !== remember) {
      await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
      authPersistenceMode = remember;
    }
    await signInWithEmailAndPassword(auth, $("#login-email").value.trim(), $("#login-password").value);
    saveRememberMePreference(remember);
    $("#login-password").value="";
  }
  catch(error){setOperationLoading(false);toast(friendlyError(error),"error");}
  finally{setBusy(button,false);}
});
document.addEventListener("click", event => {
  const button = event.target.closest("[data-password-toggle]");
  if (!button) return;
  const fieldId = String(button.dataset.passwordToggle || "");
  const field = fieldId ? document.getElementById(fieldId) : null;
  if (!field || field.disabled) return;
  const shown = field.type === "text";
  field.type = shown ? "password" : "text";
  const nextLabel = shown ? "Tampilkan kata sandi" : "Sembunyikan kata sandi";
  button.setAttribute("aria-label", nextLabel);
  button.setAttribute("title", nextLabel);
  button.setAttribute("aria-pressed", String(!shown));
  if (button.dataset.passwordToggleText === "true") {
    button.textContent = shown ? "Lihat" : "Sembunyikan";
  }
  const icon = button.querySelector("svg");
  if (icon) {
    icon.innerHTML = shown
      ? '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'
      : '<path d="m3 3 18 18"/><path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a16.5 16.5 0 0 1-3.1 3.9M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7c1.1 0 2.1-.2 3-.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>';
  }
  field.focus({ preventScroll: true });
});
$("#logout-btn").addEventListener("click",async()=>{saveRememberMePreference(false);if(auth)await signOut(auth);});
$("#mobile-menu-btn").addEventListener("click",toggleSidebarDrawer);
$("#sidebar-backdrop")?.addEventListener("click",closeSidebarDrawer);
document.addEventListener("keydown",event=>{if(event.key==="Escape")closeSidebarDrawer();});

let lastJakartaDay = jakartaDateKey(new Date());
setInterval(() => {
  updateClockLabels();
  if (profile?.role === "partner" && activePage === "partnerSticker") {
    const signature = partnerStickerStatusSignature();
    if (signature !== lastPartnerStickerStatusSignature) renderPage();
  }
  const currentDay = jakartaDateKey(new Date());
  if (currentDay !== lastJakartaDay) {
    const previousDay = lastJakartaDay;
    lastJakartaDay = currentDay;
    historyDate = currentDay;
    const currentMonth = currentDay.slice(0, 7);
    if (["superadmin", "spv"].includes(profile?.role)) {
      dashboardDateKey = currentDay;
      if (profile.role === "superadmin") {
        const rollingStart = dateFromKey(currentDay);
        rollingStart.setUTCDate(rollingStart.getUTCDate() - 29);
        const rollingFrom = jakartaDateKey(rollingStart);
        // Perbarui state rentang tanpa membaca data Dashboard jika halaman lain sedang dibuka.
        dashboardFrom = rollingFrom;
        dashboardTo = currentDay;
        if (activePage === "dashboard") subscribeDashboardRange(rollingFrom, currentDay);
        if (activePage === "partners") subscribePartnerManagementTodayMovements(currentDay);
        // Laporan Keuangan mengikuti hari baru hanya saat halaman Keuangan sedang aktif.
        if (activePage === "finance" && financeFromDate === previousDay && financeToDate === previousDay) {
          financeFromDate = currentDay;
          financeToDate = currentDay;
          subscribeFinanceRange(currentDay, currentDay);
        }
      } else if (activePage === "dashboard") {
        // SPV mempertahankan rentang grafik pilihan, tetapi ringkasan hariannya berganti ke hari baru.
        subscribeDashboardToday(currentDay);
      }
    }
    stockDailyDateKey = currentDay;
    stockDailySearchQuery = "";
    stockDailyCurrentPage = 1;
    requestCurrentPage = 1;
    requestSelectAll = false;
    if (profile) {
      // Daily listeners are active only while a page that consumes them is open.
      if (["superadmin", "spv", "partner"].includes(profile.role)
        && ["requests", "stock", "partnerSales"].includes(activePage)) subscribeStockDailyDate(currentDay);
      if (activePage === "requests" && ["superadmin", "spv"].includes(profile.role)) subscribeStockRequestsForPage(currentDay);
      if (["superadmin", "spv", "cashier"].includes(profile.role)
        && ["pos", "stock", "requests"].includes(activePage)) subscribeTodayClosing(currentDay);
      if (profile.role === "partner" && activePage === "partnerHome") subscribePartnerDailySummary(currentDay);
      updateRequestNavBadge();
      if (activePage === "requests" && ["superadmin", "spv"].includes(profile.role) && pendingStockRequestsLoaded) {
        stockRequestExpiryDayKey = "";
        expireStaleStockRequestsForDate(currentDay, store.pendingStockRequests)
          .catch(error => console.warn("Pengajuan hari sebelumnya gagal ditutup:", error));
      }
    }
    if (profile && currentMonth !== monthKey) {
      monthKey = currentMonth;
      if (["pos", "transactions", "partnerHome", "partnerSales"].includes(activePage)) subscribeMonthData(currentMonth);
    }
    if (profile && activePage === "closing") {
      selectedClosingDateKey = currentDay;
      closingSearchQuery = "";
      closingSummaryPage = 1;
      subscribeClosingSummaries(currentDay);
    }
    if (profile && ["dashboard", "transactions", "partnerHome", "partnerMenu", "closing", "pos", "requests", "partners", "stock"].includes(activePage)) renderPage();
  }
}, 60000);

startApp();

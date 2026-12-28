const { onInit } = require("firebase-functions/v2/core");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");

// Defer Firebase Admin SDK loading and initialization until the function
// instance starts. This keeps Firebase CLI endpoint discovery lightweight.
let db;
let auth;

onInit(() => {
  const { getApps, initializeApp } = require("firebase-admin/app");
  const { getAuth } = require("firebase-admin/auth");
  const { getFirestore } = require("firebase-admin/firestore");

  if (getApps().length === 0) initializeApp();
  db = getFirestore();
  auth = getAuth();
});

const getJakartaDateKey = (date = new Date()) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit"
}).format(date);

const timestampToJakartaDateKey = (value) => {
  if (!value) return "";
  const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return getJakartaDateKey(date);
};

const isPartnerStockMenuServer = (menu) => {
  if (String(menu?.partnerId || "").trim()) return true;
  const partnerName = String(menu?.partnerName || "").trim();
  return Boolean(partnerName && !["—", "-", "–", "N/A"].includes(partnerName));
};

const getMovementDateKeyServer = (row) => {
  const stored = String(row?.businessDate || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(stored) ? stored : timestampToJakartaDateKey(row?.createdAt);
};

const getMovementDeltaServer = (row) => {
  if (!row || row.voided === true) return 0;
  const qty = Math.max(0, Number(row.qty || 0));
  if (row.type === "in" || row.type === "sale_cancel") return qty;
  if (row.type === "sale") return -qty;
  if (["adjustment", "reset"].includes(String(row.type || ""))) return Number(row.adjustmentDelta || 0);
  return 0;
};

const readMenuMovementLedgerServer = async (branchId, menuId, dateKey) => {
  const { Timestamp } = require("firebase-admin/firestore");
  const start = new Date(`${dateKey}T00:00:00.000+07:00`);
  const end = new Date(start.getTime() + 86400000);
  const collection = db.collection("stockMovements");
  const queries = [
    collection.where("branchId", "==", branchId)
      .where("menuId", "==", menuId)
      .where("businessDate", "==", dateKey)
      .limit(10001),
    collection.where("branchId", "==", branchId)
      .where("menuId", "==", menuId)
      .where("createdAt", ">=", Timestamp.fromDate(start))
      .where("createdAt", "<", Timestamp.fromDate(end))
      .orderBy("createdAt", "desc")
      .limit(10001)
  ];
  const snapshots = await Promise.all(queries.map(query => query.get()));
  if (snapshots.some(snapshot => snapshot.size > 10000)) {
    throw new HttpsError("resource-exhausted", "Catatan pergerakan untuk menu ini melebihi 10.000 baris pada tanggal yang dipilih. Input dibatalkan agar saldo tidak salah hitung.", { phase: "membaca ledger stok menu" });
  }
  const rows = new Map();
  snapshots.forEach(snapshot => snapshot.docs.forEach(docSnap => rows.set(docSnap.id, { id: docSnap.id, ...docSnap.data() })));
  return [...rows.values()].filter(row => {
    if (String(row.branchId || "cabang-1").trim() !== branchId) return false;
    if (String(row.menuId || "").trim() !== menuId) return false;
    if (getMovementDateKeyServer(row) !== dateKey) return false;
    if (row.scheduledForFuture === true) return true;
    if (!row.createdAt) return true;
    const createdAt = typeof row.createdAt.toDate === "function" ? row.createdAt.toDate() : new Date(row.createdAt);
    return !Number.isNaN(createdAt.getTime()) && createdAt >= start && createdAt < end;
  });
};

/**
 * Input manual stok dijalankan di server agar SPV tidak perlu mendapat izin
 * tulis langsung ke stockRequests / stockRequestLocks. Pemeriksaan cabang,
 * closing, pengajuan aktif, saldo menu, dan ledger dilakukan sebelum commit.
 */
const processManualReceiveStock = async (actorUidInput, payloadInput) => {
  const actorUid = String(actorUidInput || "").trim();
  let phase = "memverifikasi akun";
  if (!actorUid) throw new HttpsError("unauthenticated", "Silakan login kembali sebelum input stok manual.", { phase });

  try {
    const { FieldValue } = require("firebase-admin/firestore");
    const payload = payloadInput && typeof payloadInput === "object" ? payloadInput : {};
    const actorRef = db.collection("users").doc(actorUid);
    const actorSnap = await actorRef.get();
    const actor = actorSnap.exists ? actorSnap.data() : null;
    if (!actor || actor.active !== true || !["superadmin", "spv"].includes(String(actor.role || ""))) {
      throw new HttpsError("permission-denied", "Akun tidak memiliki izin input stok manual. Pastikan profil users/{UID} aktif dan role Superadmin/SPV.", { phase });
    }

    const isSuperadminActor = actor.role === "superadmin";
    const assignedBranchId = String(actor.branchId || "").trim();
    const suppliedBranchId = String(payload.branchId || "").trim();
    const branchId = isSuperadminActor ? suppliedBranchId : assignedBranchId;
    if (!branchId) throw new HttpsError("failed-precondition", "Pilih cabang terlebih dahulu sebelum input stok manual.", { phase: "memvalidasi cabang" });
    if (!isSuperadminActor && suppliedBranchId && suppliedBranchId !== assignedBranchId) {
      throw new HttpsError("permission-denied", "Akun SPV hanya dapat input stok pada cabang yang ditugaskan.", { phase: "memvalidasi cabang" });
    }

    phase = "memvalidasi cabang aktif";
    const branchRef = db.collection("branches").doc(branchId);
    const branchSnap = await branchRef.get();
    if (!branchSnap.exists || branchSnap.data()?.active !== true) {
      throw new HttpsError("failed-precondition", "Cabang tidak ditemukan atau sudah dinonaktifkan.", { phase });
    }

    const menuId = String(payload.menuId || "").trim();
    const qty = Number(payload.qty);
    if (!menuId || !Number.isSafeInteger(qty) || qty < 1 || qty > 100000) {
      throw new HttpsError("invalid-argument", "Pilih menu dan masukkan jumlah stok antara 1 sampai 100.000.", { phase: "memvalidasi menu dan jumlah" });
    }

    const todayKey = getJakartaDateKey(new Date());
    const businessDate = String(payload.businessDate || todayKey).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) {
      throw new HttpsError("invalid-argument", "Tanggal input stok tidak valid.", { phase: "memvalidasi tanggal" });
    }
    const [year, month, day] = businessDate.split("-").map(Number);
    const parsedDate = new Date(Date.UTC(year, month - 1, day));
    if (parsedDate.getUTCFullYear() !== year || parsedDate.getUTCMonth() !== month - 1 || parsedDate.getUTCDate() !== day) {
      throw new HttpsError("invalid-argument", "Tanggal input stok tidak valid.", { phase: "memvalidasi tanggal" });
    }
    if (businessDate < todayKey) {
      throw new HttpsError("failed-precondition", "Input stok tidak dapat dilakukan untuk tanggal yang sudah lewat.", { phase: "memvalidasi tanggal" });
    }
    const isFutureSchedule = businessDate > todayKey;
    const menuRef = db.collection("menus").doc(menuId);
    const preflightMenuSnap = await menuRef.get();
    if (!preflightMenuSnap.exists) throw new HttpsError("not-found", "Menu tidak ditemukan.", { phase: "memeriksa menu" });
    const preflightMenu = preflightMenuSnap.data();
    const menuBranchId = String(preflightMenu.branchId || "cabang-1").trim();
    if (menuBranchId !== branchId) {
      throw new HttpsError("permission-denied", "Menu bukan milik cabang yang sedang dipilih atau ditugaskan kepada akun SPV.", { phase: "memvalidasi kepemilikan menu" });
    }
    if (preflightMenu.active === false && !isSuperadminActor) {
      throw new HttpsError("failed-precondition", "Menu ini sudah nonaktif dan tidak dapat menerima stok.", { phase: "memvalidasi menu aktif" });
    }
    const partnerStockMenu = isPartnerStockMenuServer(preflightMenu);
    if (isFutureSchedule && !partnerStockMenu) {
      throw new HttpsError("failed-precondition", "Penjadwalan stok mendatang hanya tersedia untuk menu mitra.", { phase: "memvalidasi jadwal stok" });
    }

    const closingId = branchId === "cabang-1" ? businessDate : `${branchId}__${businessDate}`;
    const closingRef = db.collection("dailyClosings").doc(closingId);
    const lockRef = db.collection("stockRequestLocks").doc(menuId);
    const movementRef = db.collection("stockMovements").doc();
    const requestQuery = db.collection("stockRequests").where("menuId", "==", menuId).limit(1001);

    const dateStart = new Date(`${businessDate}T00:00:00.000+07:00`);
    const dateEnd = new Date(dateStart.getTime() + 86400000);
    const preflightUpdatedAt = preflightMenu.updatedAt;
    const getTimestampMs = value => {
      if (!value) return null;
      const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
      return Number.isNaN(date.getTime()) ? null : date.getTime();
    };
    const preflightVersion = {
      stock: Number(preflightMenu.stock || 0),
      stockBusinessDate: String(preflightMenu.stockBusinessDate || ""),
      lastMovementId: String(preflightMenu.lastMovementId || ""),
      updatedAtMs: getTimestampMs(preflightUpdatedAt)
    };

    let preparedLedgerRows = null;
    if (isFutureSchedule || (partnerStockMenu && String(preflightMenu.stockBusinessDate || "") !== businessDate)) {
      phase = isFutureSchedule ? "membaca jadwal stok menu" : "membaca ledger stok menu";
      preparedLedgerRows = await readMenuMovementLedgerServer(branchId, menuId, businessDate);
    }

    phase = "memvalidasi pengajuan, pengunci, dan status closing";
    const result = await db.runTransaction(async tx => {
      const [actorCheckSnap, branchCheckSnap, menuSnap, closingSnap, lockSnap, requestRowsSnap] = await Promise.all([
        tx.get(actorRef), tx.get(branchRef), tx.get(menuRef), tx.get(closingRef), tx.get(lockRef), tx.get(requestQuery)
      ]);
      const currentActor = actorCheckSnap.exists ? actorCheckSnap.data() : null;
      if (!currentActor || currentActor.active !== true || currentActor.role !== actor.role
        || !["superadmin", "spv"].includes(String(currentActor.role || ""))) {
        throw new HttpsError("permission-denied", "Akun sudah tidak aktif atau hak akses berubah. Silakan login kembali.", { phase: "memverifikasi ulang akun" });
      }
      if (!isSuperadminActor && String(currentActor.branchId || "").trim() !== assignedBranchId) {
        throw new HttpsError("permission-denied", "Penempatan cabang akun SPV berubah. Muat ulang sesi akun.", { phase: "memverifikasi ulang cabang SPV" });
      }
      if (!branchCheckSnap.exists || branchCheckSnap.data()?.active !== true) {
        throw new HttpsError("failed-precondition", "Cabang sudah tidak aktif.", { phase });
      }
      if (!menuSnap.exists()) throw new HttpsError("not-found", "Menu tidak ditemukan.", { phase });
      const menu = menuSnap.data();
      const currentMenuBranchId = String(menu.branchId || "cabang-1").trim();
      if (currentMenuBranchId !== branchId) {
        throw new HttpsError("permission-denied", "Menu tidak termasuk cabang yang dipilih atau cabang penugasan SPV.", { phase });
      }
      if (menu.active === false && !isSuperadminActor) {
        throw new HttpsError("failed-precondition", "Menu ini sudah nonaktif dan tidak dapat menerima stok.", { phase });
      }
      if (isFutureSchedule && !isPartnerStockMenuServer(menu)) {
        throw new HttpsError("failed-precondition", "Penjadwalan stok mendatang hanya tersedia untuk menu mitra.", { phase });
      }
      const currentUpdatedAtMs = getTimestampMs(menu.updatedAt);
      if (Number(menu.stock || 0) !== preflightVersion.stock
        || String(menu.stockBusinessDate || "") !== preflightVersion.stockBusinessDate
        || String(menu.lastMovementId || "") !== preflightVersion.lastMovementId
        || currentUpdatedAtMs !== preflightVersion.updatedAtMs) {
        throw new HttpsError("aborted", "Saldo menu berubah ketika data stok dibaca. Silakan tekan Simpan kembali.", { phase: "memvalidasi ulang saldo menu" });
      }
      const closingStatus = closingSnap.exists ? String(closingSnap.data()?.status || "") : "open";
      if (!isSuperadminActor && ["closing", "closed", "reopening"].includes(closingStatus)) {
        throw new HttpsError("failed-precondition", "Closing harian sudah dilakukan. Input stok tersedia setelah tanggal closing dibuka kembali.", { phase: "memeriksa status closing" });
      }

      const requestRows = requestRowsSnap.docs.map(docSnap => ({ id: docSnap.id, ref: docSnap.ref, ...docSnap.data() }));
      const requestById = new Map(requestRows.map(row => [row.id, row]));
      // Dokumen pengajuan/pengunci lama yang belum memiliki branchId selalu
      // mengikuti cabang default sistem (cabang-1), bukan cabang menu yang
      // kebetulan sedang diproses. Ini konsisten dengan migrasi dan pembacaan
      // data legacy pada alur pengajuan stok lainnya.
      const requestBranch = row => String(row.branchId || "cabang-1").trim();
      const requestDate = row => String(row.businessDate || timestampToJakartaDateKey(row.createdAt));
      const activeStatuses = new Set(["pending", "revised"]);
      const sameBranchRows = requestRows.filter(row => requestBranch(row) === branchId);
      const waitingForTargetDate = sameBranchRows.filter(row => activeStatuses.has(String(row.status || "").toLowerCase()) && requestDate(row) === businessDate);
      if (waitingForTargetDate.length) {
        const waitingQty = waitingForTargetDate.reduce((sum, row) => sum + Math.max(0, Number(row.qty || 0)), 0);
        throw new HttpsError("failed-precondition", `Menu ini masih memiliki pengajuan ${waitingQty} unit yang menunggu persetujuan. Setujui atau tolak pengajuan tersebut, bukan input manual.`, { phase: "memeriksa pengajuan menu" });
      }

      let lockRequestSnap = null;
      let lockRequestData = null;
      let lockRequestId = "";
      if (lockSnap.exists) {
        const lockData = lockSnap.data() || {};
        const lockBranchId = String(lockData.branchId || "cabang-1").trim();
        if (lockBranchId !== branchId) {
          throw new HttpsError("permission-denied", "Pengunci menu terdaftar pada cabang lain. Tidak ada perubahan yang dilakukan.", { phase: "memvalidasi pengunci cabang" });
        }
        lockRequestId = String(lockData.requestId || "").trim();
        if (lockRequestId) {
          lockRequestData = requestById.get(lockRequestId) || null;
          if (!lockRequestData) {
            lockRequestSnap = await tx.get(db.collection("stockRequests").doc(lockRequestId));
            lockRequestData = lockRequestSnap.exists ? { id: lockRequestId, ...lockRequestSnap.data() } : null;
          }
          if (lockRequestData && String(lockRequestData.menuId || menuId).trim() !== menuId) {
            throw new HttpsError("failed-precondition", "Pengunci menu merujuk pengajuan yang tidak cocok. Periksa data pengunci terlebih dahulu.", { phase: "memvalidasi hubungan pengunci dan menu" });
          }
          if (lockRequestData && requestBranch(lockRequestData) !== branchId) {
            throw new HttpsError("permission-denied", "Pengajuan yang dirujuk pengunci bukan milik cabang ini.", { phase: "memvalidasi pengajuan pada pengunci" });
          }
        }
      }

      // Semua pembacaan transaksi sudah selesai. Sekarang tutup pengajuan lama
      // untuk menu ini dan lepaskan penguncinya di server dalam transaksi yang sama.
      const staleRows = sameBranchRows.filter(row => activeStatuses.has(String(row.status || "").toLowerCase())
        && requestDate(row) && requestDate(row) < businessDate);
      const staleIdSet = new Set(staleRows.map(row => row.id));
      if (requestRowsSnap.size > 1000) {
        throw new HttpsError("resource-exhausted", "Riwayat pengajuan menu melebihi batas pemeriksaan aman. Input dibatalkan agar tidak melewati pengajuan yang masih aktif.", { phase: "memeriksa riwayat pengajuan menu" });
      }
      if (lockRequestData && activeStatuses.has(String(lockRequestData.status || "").toLowerCase())
        && requestDate(lockRequestData) && requestDate(lockRequestData) < businessDate && !staleIdSet.has(lockRequestId)) {
        staleRows.push(lockRequestData);
        staleIdSet.add(lockRequestId);
      }
      if (staleRows.length > 450) {
        throw new HttpsError("resource-exhausted", "Terlalu banyak pengajuan lama pada menu ini untuk ditutup dalam satu transaksi. Minta Admin memeriksa riwayat pengajuan sebelum input manual.", { phase: "menutup pengajuan lama" });
      }
      const now = FieldValue.serverTimestamp();
      for (const stale of staleRows) {
        tx.update(db.collection("stockRequests").doc(stale.id), {
          status: "expired", expiredAt: now, expiredBy: actorUid,
          expiredByName: String(currentActor.displayName || currentActor.email || "Admin/SPV"),
          expiredForBusinessDate: businessDate
        });
      }

      if (lockSnap.exists) {
        const lockData = lockSnap.data() || {};
        const lockIsStale = !lockRequestData
          || !activeStatuses.has(String(lockRequestData.status || "").toLowerCase())
          || staleIdSet.has(lockRequestId);
        if (lockIsStale) {
          tx.delete(lockRef);
        } else if (!isFutureSchedule) {
          throw new HttpsError("failed-precondition", "Menu sedang dikunci oleh pengajuan stok yang masih aktif. Selesaikan pengajuan tersebut terlebih dahulu.", { phase: "memeriksa pengunci menu" });
        }
      }

      let stockBefore;
      if (isFutureSchedule) {
        if (!Array.isArray(preparedLedgerRows)) throw new HttpsError("aborted", "Jadwal stok menu belum dapat dibaca. Silakan coba kembali.", { phase });
        stockBefore = preparedLedgerRows.reduce((sum, row) => sum + getMovementDeltaServer(row), 0);
        stockBefore = Math.max(0, stockBefore);
      } else if (isPartnerStockMenuServer(menu) && String(menu.stockBusinessDate || "") !== businessDate) {
        if (!Array.isArray(preparedLedgerRows)) throw new HttpsError("aborted", "Ledger stok menu belum dapat dibaca. Silakan coba kembali.", { phase });
        const ledgerBalance = preparedLedgerRows.reduce((sum, row) => {
          const delta = getMovementDeltaServer(row);
          if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(sum + delta)) {
            throw new HttpsError("failed-precondition", "Catatan ledger menu memiliki jumlah tidak valid. Input dibatalkan agar saldo tidak salah.", { phase: "menghitung ledger menu" });
          }
          return sum + delta;
        }, 0);
        stockBefore = Math.max(0, ledgerBalance);
      } else {
        stockBefore = Math.max(0, Number(menu.stock || 0));
      }
      const stockAfter = stockBefore + qty;
      if (!Number.isSafeInteger(stockBefore) || !Number.isSafeInteger(stockAfter)) {
        throw new HttpsError("failed-precondition", "Jumlah stok melebihi batas angka yang aman.", { phase: "menghitung saldo stok" });
      }

      const manualStockInputDates = [...new Set([
        ...(Array.isArray(menu.manualStockInputDates)
          ? menu.manualStockInputDates.filter(value => /^\d{4}-\d{2}-\d{2}$/.test(String(value)) && String(value) >= todayKey)
          : []),
        businessDate
      ])].sort();
      const menuUpdate = { manualStockInputDates };
      if (!isFutureSchedule) {
        menuUpdate.stock = stockAfter;
        if (isPartnerStockMenuServer(menu)) menuUpdate.stockBusinessDate = businessDate;
        menuUpdate.updatedAt = now;
        menuUpdate.lastMovementId = movementRef.id;
      }
      tx.update(menuRef, menuUpdate);
      tx.create(movementRef, {
        type: "in",
        qty,
        businessDate,
        ...(isFutureSchedule ? { scheduledForFuture: true } : {}),
        menuId,
        menuName: String(menu.name || "Menu"),
        partnerId: menu.partnerId || null,
        partnerName: menu.partnerName || "—",
        stockBefore,
        stockAfter,
        note: String(payload.note || "Input manual oleh Admin/SPV").slice(0, 160),
        source: "manual",
        branchId,
        requestId: null,
        actorUid,
        actorName: String(currentActor.displayName || currentActor.email || "Pengguna"),
        createdAt: now
      });
      return {
        menuName: String(menu.name || "Menu"), stockBefore, stockAfter, qty, stockDelta: qty,
        requestId: null, adjustmentType: null, businessDate, scheduledForFuture: isFutureSchedule,
        movementId: movementRef.id, expiredRequestIds: [...staleIdSet]
      };
    });

    return result;
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    const sourceCode = String(error?.code || "unknown");
    const sourceMessage = String(error?.message || "unknown").replace(/\s+/g, " ").slice(0, 300);
    console.error("Cloud Function input stok manual gagal.", { actorUid, phase, code: sourceCode, message: sourceMessage, stack: error?.stack || null });
    throw new HttpsError("internal", "Input stok manual gagal disimpan oleh server.", { phase, sourceCode, sourceMessage });
  }
};

/**
 * Menutup pengajuan kedaluwarsa melalui Admin SDK. Halaman tidak lagi menulis
 * stockRequests/stockRequestLocks langsung dari browser sehingga SPV tidak
 * terhalang Rules saat sinkronisasi harian.
 */
const processExpireStaleStockRequests = async (actorUidInput, payloadInput) => {
  const { FieldValue } = require("firebase-admin/firestore");
  const actorUid = String(actorUidInput || "").trim();
  if (!actorUid) throw new HttpsError("unauthenticated", "Silakan login kembali.");
  const payload = payloadInput && typeof payloadInput === "object" ? payloadInput : {};
  const actorSnap = await db.collection("users").doc(actorUid).get();
  const actor = actorSnap.exists ? actorSnap.data() : null;
  if (!actor || actor.active !== true || !["superadmin", "spv"].includes(String(actor.role || ""))) {
    throw new HttpsError("permission-denied", "Akun tidak memiliki izin memperbarui pengajuan stok.");
  }
  const isSuperadminActor = actor.role === "superadmin";
  const assignedBranchId = String(actor.branchId || "").trim();
  const suppliedBranchId = String(payload.branchId || "").trim();
  const branchId = isSuperadminActor ? suppliedBranchId : assignedBranchId;
  if (!isSuperadminActor && suppliedBranchId && suppliedBranchId !== assignedBranchId) {
    throw new HttpsError("permission-denied", "SPV hanya dapat memperbarui pengajuan pada cabang penugasannya.");
  }
  if (!isSuperadminActor && !branchId) throw new HttpsError("failed-precondition", "Profil SPV belum memiliki cabang penugasan.");
  if (branchId) {
    const branchSnap = await db.collection("branches").doc(branchId).get();
    if (!branchSnap.exists || branchSnap.data()?.active !== true) {
      throw new HttpsError("failed-precondition", "Cabang tidak ditemukan atau sudah dinonaktifkan.");
    }
  }
  const dateKey = String(payload.businessDate || getJakartaDateKey(new Date())).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new HttpsError("invalid-argument", "Tanggal pengajuan tidak valid.");
  let activeQuery = db.collection("stockRequests").where("status", "in", ["pending", "revised"]);
  if (branchId) activeQuery = activeQuery.where("branchId", "==", branchId);
  activeQuery = activeQuery.limit(2000);
  const activeSnap = await activeQuery.get();
  const candidates = activeSnap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })).filter(row => {
    const rowBranchId = String(row.branchId || "cabang-1").trim();
    const rowDate = String(row.businessDate || timestampToJakartaDateKey(row.createdAt));
    return (!branchId || rowBranchId === branchId) && rowDate && rowDate < dateKey;
  });
  const expiredIds = [];
  const actorRef = db.collection("users").doc(actorUid);
  const branchRef = branchId ? db.collection("branches").doc(branchId) : null;
  const chunks = [];
  for (let index = 0; index < candidates.length; index += 15) chunks.push(candidates.slice(index, index + 15));
  for (const chunk of chunks) {
    const results = await Promise.all(chunk.map(async candidate => db.runTransaction(async tx => {
      const requestRef = db.collection("stockRequests").doc(candidate.id);
      const lockRef = candidate.menuId ? db.collection("stockRequestLocks").doc(String(candidate.menuId)) : null;
      const reads = [tx.get(actorRef), tx.get(requestRef)];
      if (branchRef) reads.push(tx.get(branchRef));
      if (lockRef) reads.push(tx.get(lockRef));
      const snapshots = await Promise.all(reads);
      const currentActor = snapshots[0].exists ? snapshots[0].data() : null;
      const requestSnap = snapshots[1];
      let cursor = 2;
      const currentBranch = branchRef ? snapshots[cursor++] : null;
      const lockSnap = lockRef ? snapshots[cursor++] : null;
      if (!currentActor || currentActor.active !== true || currentActor.role !== actor.role) return false;
      if (!isSuperadminActor && String(currentActor.branchId || "").trim() !== assignedBranchId) return false;
      if (currentBranch && (!currentBranch.exists || currentBranch.data()?.active !== true)) return false;
      if (!requestSnap.exists) return false;
      const row = requestSnap.data();
      const rowBranchId = String(row.branchId || "cabang-1").trim();
      const rowDate = String(row.businessDate || timestampToJakartaDateKey(row.createdAt));
      if ((branchId && rowBranchId !== branchId)
        || !["pending", "revised"].includes(String(row.status || "").toLowerCase())
        || !rowDate || rowDate >= dateKey) return false;
      tx.update(requestRef, {
        status: "expired", expiredAt: FieldValue.serverTimestamp(), expiredBy: actorUid,
        expiredByName: String(currentActor.displayName || currentActor.email || "Admin/SPV"),
        expiredForBusinessDate: dateKey
      });
      if (lockSnap?.exists()) {
        const lock = lockSnap.data() || {};
        const lockBranchId = String(lock.branchId || rowBranchId).trim();
        if (lockBranchId === rowBranchId && String(lock.requestId || "") === candidate.id) tx.delete(lockRef);
      }
      return true;
    })));
    results.forEach((didExpire, index) => { if (didExpire) expiredIds.push(chunk[index].id); });
  }
  return { expiredCount: expiredIds.length, expiredIds, branchId: branchId || null, businessDate: dateKey };
};


/**
 * Persetujuan pengajuan stok Mitra dijalankan sebagai transaksi server.
 * Firestore Rules tetap melindungi akses aplikasi lainnya; fungsi ini secara
 * eksplisit memverifikasi akun, status aktif, dan cabang SPV sebelum menulis.
 */
const processReceiveStock = async (actorUidInput, payloadInput) => {
    const incomingPayload = payloadInput && typeof payloadInput === "object" ? payloadInput : {};
    if (!String(incomingPayload.requestId || "").trim()) {
      return processManualReceiveStock(actorUidInput, incomingPayload);
    }
    const actorUid = String(actorUidInput || "").trim();
    let phase = "memverifikasi akun";
    if (!actorUid) {
      throw new HttpsError("unauthenticated", "Silakan login kembali sebelum menerima stok.", { phase });
    }

    try {
      const { FieldValue, Timestamp } = require("firebase-admin/firestore");
      const actorSnap = await db.collection("users").doc(actorUid).get();
      const actor = actorSnap.exists ? actorSnap.data() : null;
      if (!actor || actor.active !== true || !["superadmin", "spv"].includes(String(actor.role || ""))) {
        throw new HttpsError("permission-denied", "Akun tidak memiliki izin penerimaan stok. Periksa profil users/{UID}, status aktif, dan role.", { phase });
      }

      const isSuperadminActor = actor.role === "superadmin";
      const assignedBranchId = String(actor.branchId || "").trim();
      const payload = payloadInput && typeof payloadInput === "object" ? payloadInput : {};
      const suppliedBranchId = String(payload.branchId || "").trim();
      const branchId = isSuperadminActor ? suppliedBranchId : assignedBranchId;
      if (!branchId) {
        throw new HttpsError("failed-precondition", "Pilih cabang terlebih dahulu sebelum menerima stok.", { phase: "memvalidasi cabang" });
      }
      if (!isSuperadminActor && suppliedBranchId && suppliedBranchId !== assignedBranchId) {
        throw new HttpsError("permission-denied", "Akun SPV hanya dapat menerima stok pada cabang yang ditugaskan.", { phase: "memvalidasi cabang" });
      }

      phase = "memvalidasi cabang aktif";
      const branchSnap = await db.collection("branches").doc(branchId).get();
      if (!branchSnap.exists || branchSnap.data()?.active !== true) {
        throw new HttpsError("failed-precondition", "Cabang tidak ditemukan atau sudah dinonaktifkan.", { phase });
      }

      const payloadRequestId = String(payload.requestId || "").trim();
      const menuId = String(payload.menuId || "").trim();
      if (!payloadRequestId || !menuId) {
        throw new HttpsError("invalid-argument", "ID pengajuan dan ID menu wajib tersedia.", { phase: "memvalidasi data pengajuan" });
      }

      const todayKey = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(new Date());
      const actorName = String(actor.displayName || actor.email || "Pengguna").trim() || "Pengguna";
      const actorRef = db.collection("users").doc(actorUid);
      const branchRef = db.collection("branches").doc(branchId);
      const menuRef = db.collection("menus").doc(menuId);
      const requestRef = db.collection("stockRequests").doc(payloadRequestId);
      const lockRef = db.collection("stockRequestLocks").doc(menuId);
      const closingId = branchId === "cabang-1" ? todayKey : `${branchId}__${todayKey}`;
      const closingRef = db.collection("dailyClosings").doc(closingId);
      const movementRef = db.collection("stockMovements").doc();
      let releaseLockAfterCommit = false;

      const isPartnerStockMenu = (menu) => {
        if (String(menu?.partnerId || "").trim()) return true;
        const partnerName = String(menu?.partnerName || "").trim();
        return Boolean(partnerName && !["—", "-", "–", "N/A"].includes(partnerName));
      };
      const timestampDate = (value) => {
        if (!value) return null;
        if (typeof value.toDate === "function") return value.toDate();
        const date = value instanceof Date ? value : new Date(value);
        return Number.isNaN(date.getTime()) ? null : date;
      };
      const timestampDayKey = (value) => {
        const date = timestampDate(value);
        if (!date) return "";
        return new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit"
        }).format(date);
      };
      const movementBusinessDate = (row) => {
        const key = String(row?.businessDate || "").trim();
        return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : timestampDayKey(row?.createdAt);
      };
      const movementStockDelta = (row) => {
        if (!row || row.voided === true) return 0;
        const qty = Math.max(0, Number(row.qty || 0));
        if (row.type === "in" || row.type === "sale_cancel") return qty;
        if (row.type === "sale") return -qty;
        if (["adjustment", "reset"].includes(String(row.type || ""))) return Number(row.adjustmentDelta || 0);
        return 0;
      };
      const movementBelongsToBusinessDate = (row, dateKey) => {
        if (movementBusinessDate(row) !== dateKey) return false;
        if (row?.scheduledForFuture === true) return true;
        const createdAt = timestampDate(row?.createdAt);
        if (!createdAt) return true;
        const start = new Date(`${dateKey}T00:00:00.000+07:00`);
        const end = new Date(start.getTime() + 86400000);
        return createdAt.getTime() >= start.getTime() && createdAt.getTime() < end.getTime();
      };
      const stockVersion = (menu) => {
        const updatedAt = timestampDate(menu?.updatedAt);
        return {
          stock: Number(menu?.stock || 0),
          stockBusinessDate: String(menu?.stockBusinessDate || ""),
          lastMovementId: String(menu?.lastMovementId || ""),
          updatedAtMs: updatedAt ? updatedAt.getTime() : null
        };
      };
      const sameStockVersion = (left, right) =>
        left.stock === right.stock
        && left.stockBusinessDate === right.stockBusinessDate
        && left.lastMovementId === right.lastMovementId
        && left.updatedAtMs === right.updatedAtMs;

      // Siapkan ledger sebelum transaksi. Query komposit di dalam transaction
      // bisa gagal ketika indeks gabungan belum terpasang pada proyek. Di sini
      // hanya dipakai indeks tunggal tanggal, lalu cabang/menu disaring di server.
      // Versi saldo menu diperiksa ulang di dalam transaction agar ledger tidak
      // digunakan bila ada penjualan/pergerakan stok yang terjadi bersamaan.
      phase = "memeriksa saldo awal menu dari server";
      const preflightMenuSnap = await menuRef.get();
      if (!preflightMenuSnap.exists) {
        throw new HttpsError("not-found", "Menu tidak ditemukan.", { phase });
      }
      const preflightMenu = preflightMenuSnap.data();
      const preflightStockVersion = stockVersion(preflightMenu);
      let preparedLedgerRows = null;

      if (isPartnerStockMenu(preflightMenu) && String(preflightMenu.stockBusinessDate || "") !== todayKey) {
        phase = "membaca ledger harian dari server";
        const start = new Date(`${todayKey}T00:00:00.000+07:00`);
        const end = new Date(start.getTime() + 86400000);
        const movementCollection = db.collection("stockMovements");
        const ledgerQueries = [
          movementCollection.where("businessDate", "==", todayKey).limit(10001),
          movementCollection.where("createdAt", ">=", Timestamp.fromDate(start))
            .where("createdAt", "<", Timestamp.fromDate(end))
            .orderBy("createdAt", "desc")
            .limit(10001)
        ];
        const ledgerSnaps = await Promise.all(ledgerQueries.map((query) => query.get()));
        if (ledgerSnaps.some((snapshot) => snapshot.size > 10000)) {
          throw new HttpsError("resource-exhausted", "Pergerakan stok harian melebihi 10.000 catatan. Penerimaan dibatalkan agar saldo tidak salah hitung.", { phase });
        }
        const movementMap = new Map();
        ledgerSnaps.forEach((snapshot) => snapshot.docs.forEach((docSnap) => movementMap.set(docSnap.id, docSnap)));
        preparedLedgerRows = [...movementMap.values()]
          .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
          .filter((row) => {
            const rowBranchId = String(row.branchId || "cabang-1").trim();
            return rowBranchId === branchId
              && String(row.menuId || "").trim() === menuId
              && movementBelongsToBusinessDate(row, todayKey);
          });
      }

      phase = "memvalidasi pengajuan, menu, dan cabang";
      const result = await db.runTransaction(async (tx) => {
        // Semua pembacaan dokumen dilakukan sebelum penulisan transaksi.
        const [actorCheckSnap, branchCheckSnap, menuSnap, requestSnap, lockSnap, closingSnap] = await Promise.all([
          tx.get(actorRef), tx.get(branchRef), tx.get(menuRef), tx.get(requestRef), tx.get(lockRef), tx.get(closingRef)
        ]);
        const currentActor = actorCheckSnap.exists ? actorCheckSnap.data() : null;
        if (!currentActor || currentActor.active !== true
          || !["superadmin", "spv"].includes(String(currentActor.role || ""))
          || currentActor.role !== actor.role) {
          throw new HttpsError("permission-denied", "Akun tidak lagi aktif atau hak akses berubah. Silakan login kembali.", { phase: "memverifikasi akun dalam transaksi" });
        }
        if (!isSuperadminActor && String(currentActor.branchId || "").trim() !== assignedBranchId) {
          throw new HttpsError("permission-denied", "Penempatan cabang akun SPV berubah. Muat ulang sesi akun sebelum menerima stok.", { phase: "memverifikasi cabang akun" });
        }
        if (!branchCheckSnap.exists || branchCheckSnap.data()?.active !== true) {
          throw new HttpsError("failed-precondition", "Cabang tidak ditemukan atau sudah dinonaktifkan.", { phase: "memvalidasi cabang aktif" });
        }
        if (!menuSnap.exists) {
          throw new HttpsError("not-found", "Menu tidak ditemukan.", { phase });
        }
        if (!requestSnap.exists) {
          throw new HttpsError("not-found", "Pengajuan stok tidak ditemukan.", { phase });
        }

        const menu = menuSnap.data();
        const requestData = requestSnap.data();
        if (!sameStockVersion(stockVersion(menu), preflightStockVersion)) {
          throw new HttpsError("aborted", "Saldo menu berubah ketika ledger sedang dibaca. Muat ulang pengajuan lalu coba terima kembali.", { phase: "memvalidasi ulang saldo menu" });
        }
        const menuBranchId = String(menu.branchId || "cabang-1");
        const requestBranchId = String(requestData.branchId || menuBranchId);
        if (menuBranchId !== branchId || requestBranchId !== branchId || requestData.menuId !== menuId) {
          throw new HttpsError("permission-denied", "Pengajuan atau menu bukan milik cabang yang ditugaskan pada akun.", { phase });
        }
        if (menu.active === false && !isSuperadminActor) {
          throw new HttpsError("failed-precondition", "Menu ini sudah nonaktif dan tidak dapat menerima stok.", { phase });
        }
        if (!["pending", "revised", "expired"].includes(String(requestData.status || ""))) {
          throw new HttpsError("failed-precondition", "Pengajuan stok sudah diproses atau tidak lagi menunggu persetujuan.", { phase });
        }
        const requestBusinessDate = String(requestData.businessDate || timestampDayKey(requestData.createdAt));
        if (requestBusinessDate !== todayKey && !isSuperadminActor && requestData.status !== "expired") {
          throw new HttpsError("failed-precondition", "Pengajuan dari hari sebelumnya sudah kedaluwarsa. Mitra perlu membuat pengajuan baru.", { phase });
        }
        if (!isSuperadminActor && requestData.partnerId !== menu.partnerId) {
          throw new HttpsError("permission-denied", "Mitra pada pengajuan tidak cocok dengan menu.", { phase });
        }
        if (lockSnap.exists) {
          const lockData = lockSnap.data();
          const lockBranchId = String(lockData.branchId || menuBranchId);
          if (lockBranchId !== branchId) {
            throw new HttpsError("permission-denied", "Pengunci stok terdaftar pada cabang lain.", { phase });
          }
          if (!isSuperadminActor && String(lockData.requestId || "") !== payloadRequestId) {
            throw new HttpsError("failed-precondition", "Menu sedang dikunci oleh pengajuan stok lain.", { phase });
          }
        }
        const closingStatus = closingSnap.exists ? String(closingSnap.data()?.status || "") : "open";
        if (!isSuperadminActor && ["closing", "closed", "reopening"].includes(closingStatus)) {
          throw new HttpsError("failed-precondition", "Closing harian sudah dilakukan. Pengajuan stok tidak dapat diterima sebelum tanggal dibuka kembali.", { phase });
        }

        let qty = Number(requestData.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > 100000) {
          throw new HttpsError("failed-precondition", "Jumlah pada pengajuan tidak valid.", { phase });
        }
        let stockDelta = qty;
        let movementQty = qty;
        let movementType = "in";
        let adjustmentType = null;
        let baseRequestRef = null;
        let baseRequestData = null;

        if (requestData.requestType === "adjustment") {
          const baseRequestId = String(requestData.baseRequestId || "").trim();
          if (!baseRequestId) {
            throw new HttpsError("failed-precondition", "Catatan stok sumber untuk koreksi ini tidak ditemukan.", { phase });
          }
          baseRequestRef = db.collection("stockRequests").doc(baseRequestId);
          const baseRequestSnap = await tx.get(baseRequestRef);
          if (!baseRequestSnap.exists) {
            throw new HttpsError("failed-precondition", "Riwayat stok sumber sudah tidak tersedia.", { phase });
          }
          baseRequestData = baseRequestSnap.data();
          if (baseRequestData.status !== "received"
            || (!isSuperadminActor && baseRequestData.latestAdjustmentRequestId)) {
            throw new HttpsError("failed-precondition", "Riwayat stok sumber sudah tidak tersedia atau sudah dikoreksi melalui pengajuan lain.", { phase });
          }
          if (baseRequestData.menuId !== menuId
            || (!isSuperadminActor && baseRequestData.partnerId !== requestData.partnerId)
            || String(baseRequestData.branchId || menuBranchId) !== branchId) {
            throw new HttpsError("failed-precondition", "Riwayat koreksi tidak cocok dengan cabang, menu, dan mitra.", { phase });
          }
          const baseBusinessDate = String(baseRequestData.businessDate || timestampDayKey(baseRequestData.receivedAt || baseRequestData.createdAt));
          if (baseBusinessDate !== todayKey && !isSuperadminActor) {
            throw new HttpsError("failed-precondition", "Koreksi stok dari hari sebelumnya tidak dapat diterapkan ke stok hari ini. Buat pengajuan stok baru.", { phase });
          }
          stockDelta = Number(requestData.deltaQty);
          if (!Number.isSafeInteger(stockDelta) || stockDelta === 0) {
            throw new HttpsError("failed-precondition", "Selisih penyesuaian stok tidak valid.", { phase });
          }
          movementType = "adjustment";
          movementQty = Math.abs(stockDelta);
          adjustmentType = stockDelta > 0 ? "ditambah" : "dikurang";
        }

        let stockBefore;
        if (isPartnerStockMenu(menu) && String(menu.stockBusinessDate || "") !== todayKey) {
          phase = "memvalidasi dan menghitung ledger menu untuk tanggal berjalan";
          if (!Array.isArray(preparedLedgerRows)) {
            throw new HttpsError("aborted", "Ledger stok belum berhasil disiapkan. Muat ulang pengajuan lalu coba kembali.", { phase });
          }
          const ledgerBalance = preparedLedgerRows.reduce((sum, row) => {
            const delta = movementStockDelta(row);
            if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(sum + delta)) {
              throw new HttpsError("failed-precondition", "Catatan ledger memiliki jumlah tidak valid. Penerimaan dibatalkan agar saldo tidak keliru.", { phase });
            }
            return sum + delta;
          }, 0);
          stockBefore = Math.max(0, ledgerBalance);
        } else {
          stockBefore = Math.max(0, Number(menu.stock || 0));
        }

        const stockAfter = stockBefore + stockDelta;
        if (!Number.isSafeInteger(stockBefore) || !Number.isSafeInteger(stockAfter) || stockAfter < 0) {
          throw new HttpsError("failed-precondition", stockDelta < 0
            ? `Stok tersedia hanya ${stockBefore} unit. Pengurangan ${Math.abs(stockDelta)} unit tidak dapat dilakukan karena stok tidak mencukupi.`
            : "Jumlah stok melebihi batas angka yang aman.", { phase });
        }

        const now = FieldValue.serverTimestamp();
        phase = "menulis saldo menu, riwayat stok, dan status pengajuan secara atomik";
        const menuUpdate = {
          stock: stockAfter,
          updatedAt: now,
          lastMovementId: movementRef.id
        };
        if (isPartnerStockMenu(menu)) menuUpdate.stockBusinessDate = todayKey;
        tx.update(menuRef, menuUpdate);

        tx.create(movementRef, {
          type: movementType,
          qty: movementQty,
          businessDate: todayKey,
          ...(movementType === "adjustment" ? { adjustmentDelta: stockDelta, changeType: adjustmentType } : {}),
          menuId,
          menuName: String(menu.name || "Menu"),
          partnerId: menu.partnerId || null,
          partnerName: menu.partnerName || "—",
          stockBefore,
          stockAfter,
          note: String(payload.note || (movementType === "adjustment" ? `Koreksi stok mitra: ${adjustmentType}` : "")),
          source: movementType === "adjustment" ? "partner_stock_adjustment" : "partner_request",
          branchId,
          requestId: payloadRequestId,
          actorUid,
          actorName,
          createdAt: now
        });

        tx.update(requestRef, {
          status: "received",
          receivedAt: now,
          receivedBy: actorUid,
          receivedByName: actorName,
          receivedQty: qty,
          receivedDelta: stockDelta,
          movementId: movementRef.id
        });
        if (baseRequestRef) {
          tx.update(baseRequestRef, {
            latestAdjustmentRequestId: payloadRequestId,
            adjustmentAcceptedAt: now,
            adjustmentAcceptedBy: actorUid
          });
        }
        releaseLockAfterCommit = lockSnap.exists && String(lockSnap.data()?.requestId || "") === payloadRequestId;

        return {
          menuName: String(menu.name || "Menu"),
          stockBefore,
          stockAfter,
          qty,
          stockDelta,
          requestId: payloadRequestId,
          adjustmentType,
          businessDate: todayKey,
          movementId: movementRef.id
        };
      });

      if (releaseLockAfterCommit) {
        phase = "melepas pengunci pengajuan";
        try {
          const latestLockSnap = await lockRef.get();
          if (latestLockSnap.exists && String(latestLockSnap.data()?.requestId || "") === payloadRequestId) {
            await lockRef.delete();
          }
        } catch (lockError) {
          console.error("Penerimaan stok sudah tersimpan tetapi lock belum terhapus.", {
            actorUid, branchId, requestId: payloadRequestId,
            code: lockError?.code || "unknown", message: lockError?.message || "unknown"
          });
          result.lockReleasePending = true;
        }
      }

      return result;
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      const sourceCode = String(error?.code || "unknown");
      const sourceMessage = String(error?.message || "unknown").replace(/\s+/g, " ").slice(0, 300);
      console.error("Cloud Function receiveStock gagal.", {
        actorUid,
        phase,
        code: sourceCode,
        message: sourceMessage,
        stack: error?.stack || null
      });
      throw new HttpsError(
        "internal",
        "Penerimaan stok gagal disimpan oleh server. Detail teknis tersedia pada pesan diagnostik.",
        { phase, sourceCode, sourceMessage }
      );
    }
};

const receiveStockFunctionOptions = {
  region: "asia-southeast2",
  cors: true,
  timeoutSeconds: 120,
  memory: "512MiB",
  maxInstances: 10
};

// Tetap sediakan callable lama untuk kompatibilitas, tetapi aplikasi web
// menggunakan endpoint HTTP di bawah agar kegagalan fetch/CORS dapat
// ditampilkan dengan pesan yang dapat didiagnosis.
exports.receiveStock = onCall(
  receiveStockFunctionOptions,
  async (call) => processReceiveStock(call.auth?.uid, call.data)
);

// Endpoint HTTP dengan CORS eksplisit. Token Firebase tetap wajib dan
// diverifikasi oleh Admin SDK sebelum proses penerimaan dijalankan.
exports.receiveStockHttp = onRequest(
  {
    ...receiveStockFunctionOptions,
    cors: true,
    invoker: "public"
  },
  async (req, res) => {
    res.set("Cache-Control", "no-store");

    if (req.method === "GET") {
      return res.status(200).json({
        ok: true,
        function: "receiveStockHttp",
        region: "asia-southeast2"
      });
    }
    if (req.method !== "POST") {
      return res.status(405).json({
        error: { status: "invalid-argument", message: "Metode HTTP tidak didukung." }
      });
    }

    try {
      const authorization = String(req.get("authorization") || "");
      const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
      if (!tokenMatch) {
        throw new HttpsError("unauthenticated", "Sesi login tidak ditemukan. Silakan login kembali.");
      }

      let decodedToken;
      try {
        decodedToken = await auth.verifyIdToken(tokenMatch[1]);
      } catch (_) {
        throw new HttpsError("unauthenticated", "Sesi login tidak valid atau sudah berakhir. Silakan login kembali.");
      }
      const requestBody = req.body && typeof req.body === "object" ? req.body : {};
      const payload = requestBody.data && typeof requestBody.data === "object"
        ? requestBody.data
        : requestBody;

      const result = payload.action === "expireStaleStockRequests"
        ? await processExpireStaleStockRequests(decodedToken.uid, payload)
        : await processReceiveStock(decodedToken.uid, payload);
      return res.status(200).json({ data: result });
    } catch (error) {
      const code = error instanceof HttpsError ? error.code : "internal";
      const statusByCode = {
        "invalid-argument": 400,
        "unauthenticated": 401,
        "permission-denied": 403,
        "not-found": 404,
        "already-exists": 409,
        "failed-precondition": 409,
        "aborted": 409,
        "resource-exhausted": 429,
        "unavailable": 503,
        "deadline-exceeded": 504,
        "internal": 500
      };
      const httpStatus = statusByCode[code] || 500;
      const message = error instanceof HttpsError
        ? error.message
        : "Penerimaan stok gagal diproses oleh server.";
      const details = error instanceof HttpsError && error.details
        ? error.details
        : null;

      console.error("HTTP receiveStockHttp gagal.", {
        code,
        message,
        details,
        stack: error?.stack || null
      });

      return res.status(httpStatus).json({
        error: { status: code, message, details }
      });
    }
  }
);


// Endpoint khusus input stok manual. Sengaja dipisahkan dari receiveStockHttp
// agar operasi manual tidak pernah masuk ke jalur penerimaan pengajuan yang
// mewajibkan requestId. Keamanan tetap ditegakkan oleh processManualReceiveStock
// melalui verifikasi akun aktif, role, penugasan cabang, menu, closing, request,
// lock, saldo, dan ledger di server.
exports.receiveManualStockHttp = onRequest(
  {
    ...receiveStockFunctionOptions,
    cors: true,
    invoker: "public"
  },
  async (req, res) => {
    res.set("Cache-Control", "no-store");

    if (req.method === "GET") {
      return res.status(200).json({
        ok: true,
        function: "receiveManualStockHttp",
        region: "asia-southeast2"
      });
    }
    if (req.method !== "POST") {
      return res.status(405).json({
        error: { status: "invalid-argument", message: "Metode HTTP tidak didukung." }
      });
    }

    try {
      const authorization = String(req.get("authorization") || "");
      const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
      if (!tokenMatch) {
        throw new HttpsError("unauthenticated", "Sesi login tidak ditemukan. Silakan login kembali.");
      }

      let decodedToken;
      try {
        decodedToken = await auth.verifyIdToken(tokenMatch[1]);
      } catch (_) {
        throw new HttpsError("unauthenticated", "Sesi login tidak valid atau sudah berakhir. Silakan login kembali.");
      }

      const requestBody = req.body && typeof req.body === "object" ? req.body : {};
      const payload = requestBody.data && typeof requestBody.data === "object"
        ? requestBody.data
        : requestBody;

      // Tidak meneruskan payload ke processReceiveStock. Fungsi manual dipanggil
      // langsung dan tidak membutuhkan requestId karena ini bukan persetujuan request.
      const result = await processManualReceiveStock(decodedToken.uid, payload);
      return res.status(200).json({ data: result });
    } catch (error) {
      const code = error instanceof HttpsError ? error.code : "internal";
      const statusByCode = {
        "invalid-argument": 400,
        "unauthenticated": 401,
        "permission-denied": 403,
        "not-found": 404,
        "already-exists": 409,
        "failed-precondition": 409,
        "aborted": 409,
        "resource-exhausted": 429,
        "unavailable": 503,
        "deadline-exceeded": 504,
        "internal": 500
      };
      const httpStatus = statusByCode[code] || 500;
      const message = error instanceof HttpsError
        ? error.message
        : "Input stok manual gagal diproses oleh server.";
      const details = error instanceof HttpsError && error.details
        ? error.details
        : null;

      console.error("HTTP receiveManualStockHttp gagal.", {
        code,
        message,
        details,
        stack: error?.stack || null
      });

      return res.status(httpStatus).json({
        error: { status: code, message, details }
      });
    }
  }
);


// Endpoint pengajuan cetak stiker Mitra. Penyimpanan dilakukan melalui Admin SDK
// setelah server memverifikasi akun, kepemilikan menu, status menu, dan jumlah.
// Ini menghindari kegagalan tulis klien akibat variasi field menu lama di Rules.
exports.createPartnerStickerRequestHttp = onRequest(
  {
    ...receiveStockFunctionOptions,
    cors: true,
    invoker: "public"
  },
  async (req, res) => {
    res.set("Cache-Control", "no-store");

    if (req.method === "GET") {
      return res.status(200).json({
        ok: true,
        function: "createPartnerStickerRequestHttp",
        region: "asia-southeast2"
      });
    }
    if (req.method !== "POST") {
      return res.status(405).json({
        error: { status: "invalid-argument", message: "Metode HTTP tidak didukung." }
      });
    }

    let phase = "memverifikasi sesi Mitra";
    try {
      const authorization = String(req.get("authorization") || "");
      const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
      if (!tokenMatch) {
        throw new HttpsError("unauthenticated", "Sesi login tidak ditemukan. Silakan login kembali.", { phase });
      }

      let decodedToken;
      try {
        decodedToken = await auth.verifyIdToken(tokenMatch[1]);
      } catch (_) {
        throw new HttpsError("unauthenticated", "Sesi login tidak valid atau sudah berakhir. Silakan login kembali.", { phase });
      }

      const requestBody = req.body && typeof req.body === "object" ? req.body : {};
      const payload = requestBody.data && typeof requestBody.data === "object"
        ? requestBody.data
        : requestBody;
      const menuId = String(payload.menuId || "").trim();
      const copies = Number(payload.copies);
      if (!menuId || !Number.isSafeInteger(copies) || copies < 1 || copies > 500) {
        throw new HttpsError("invalid-argument", "Pilih menu dan masukkan jumlah stiker antara 1 sampai 500.", { phase: "memvalidasi menu dan jumlah stiker" });
      }

      phase = "memverifikasi profil Mitra";
      const actorRef = db.collection("users").doc(decodedToken.uid);
      const actorSnap = await actorRef.get();
      const actor = actorSnap.exists ? actorSnap.data() : null;
      const partnerId = String(actor?.partnerId || "").trim();
      if (!actor || actor.active !== true || actor.role !== "partner" || !partnerId) {
        throw new HttpsError("permission-denied", "Akun Mitra tidak aktif atau profil belum terhubung dengan data Mitra yang valid.", { phase });
      }

      phase = "memverifikasi kepemilikan menu";
      const menuRef = db.collection("menus").doc(menuId);
      const menuSnap = await menuRef.get();
      if (!menuSnap.exists) {
        throw new HttpsError("not-found", "Menu yang dipilih tidak ditemukan.", { phase });
      }
      const menu = menuSnap.data() || {};
      if (String(menu.partnerId || "") !== partnerId) {
        throw new HttpsError("permission-denied", "Menu tersebut bukan milik akun Mitra Anda. Pengajuan stiker dibatalkan.", { phase });
      }
      if (menu.active === false || menu.deleted === true) {
        throw new HttpsError("failed-precondition", "Menu tidak aktif dan tidak dapat diajukan untuk cetak stiker.", { phase });
      }

      const menuName = String(menu.name || "").trim();
      const price = Number(menu.price ?? 0);
      if (!menuName || !Number.isSafeInteger(price) || price < 0) {
        throw new HttpsError("failed-precondition", "Data nama atau harga menu tidak valid. Hubungi Admin.", { phase: "memvalidasi data menu" });
      }

      phase = "menyimpan pengajuan cetak stiker";
      const { FieldValue } = require("firebase-admin/firestore");
      const requestRef = db.collection("labelPrintRequests").doc();
      const partnerName = String(actor.partnerName || actor.displayName || "Mitra");
      const requestedByName = String(actor.displayName || actor.email || "Mitra");
      await requestRef.create({
        branchId: String(menu.branchId || "cabang-1").trim(),
        partnerId,
        partnerName,
        requestedBy: decodedToken.uid,
        requestedByName,
        menuId,
        menuName,
        price,
        barcode: String(menu.barcode ?? ""),
        copies,
        status: "pending",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });

      return res.status(200).json({
        data: { requestId: requestRef.id, menuName, copies, status: "pending" }
      });
    } catch (error) {
      const code = error instanceof HttpsError ? error.code : "internal";
      const statusByCode = {
        "invalid-argument": 400,
        "unauthenticated": 401,
        "permission-denied": 403,
        "not-found": 404,
        "already-exists": 409,
        "failed-precondition": 409,
        "resource-exhausted": 429,
        "unavailable": 503,
        "deadline-exceeded": 504,
        "internal": 500
      };
      const message = error instanceof HttpsError
        ? error.message
        : "Pengajuan cetak stiker gagal disimpan oleh server.";
      const details = error instanceof HttpsError && error.details
        ? error.details
        : { phase };
      console.error("HTTP createPartnerStickerRequestHttp gagal.", {
        code, message, details, stack: error?.stack || null
      });
      return res.status(statusByCode[code] || 500).json({
        error: { status: code, message, details }
      });
    }
  }
);


/**
 * Menghapus identitas login Firebase Authentication milik Mitra.
 * Penghapusan dokumen Firestore dan seluruh data operasional tetap dilakukan
 * oleh alur deletePartnerRecordsPermanently pada aplikasi web.
 */
exports.deletePartnerAuthUsers = onCall(
  {
    region: "asia-southeast2",
    timeoutSeconds: 120,
    memory: "256MiB",
    maxInstances: 3
  },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError("unauthenticated", "Silakan login kembali sebagai Superadmin.");
    }

    const actorUid = request.auth.uid;
    const actorSnap = await db.collection("users").doc(actorUid).get();
    const actor = actorSnap.exists ? actorSnap.data() : null;
    if (!actor || actor.role !== "superadmin" || actor.active !== true) {
      throw new HttpsError("permission-denied", "Hanya Superadmin aktif yang dapat menghapus akun Mitra.");
    }

    const partnerId = String(request.data?.partnerId || "").trim();
    const extraUserIds = Array.isArray(request.data?.extraUserIds)
      ? [...new Set(request.data.extraUserIds.map(value => String(value || "").trim()).filter(Boolean))]
      : [];
    const includePartnerLinkedUsers = request.data?.includePartnerLinkedUsers === true;

    if (partnerId.length > 256 || extraUserIds.length > 100 || extraUserIds.some(uid => uid.length > 128)) {
      throw new HttpsError("invalid-argument", "Data akun Mitra tidak valid.");
    }

    const targetUids = new Set();
    let linkedUserUid = "";

    if (partnerId) {
      const partnerSnap = await db.collection("partners").doc(partnerId).get();
      if (partnerSnap.exists) {
        linkedUserUid = String(partnerSnap.data()?.linkedUserUid || "").trim();
        if (includePartnerLinkedUsers && linkedUserUid && linkedUserUid !== actorUid) {
          const linkedUserSnap = await db.collection("users").doc(linkedUserUid).get();
          if (!linkedUserSnap.exists || linkedUserSnap.data()?.role === "partner") {
            targetUids.add(linkedUserUid);
          }
        }
      }

      if (includePartnerLinkedUsers) {
        const partnerUsers = await db.collection("users").where("partnerId", "==", partnerId).get();
        partnerUsers.docs.forEach(userDoc => {
          const user = userDoc.data();
          if (user.role === "partner" && userDoc.id !== actorUid) targetUids.add(userDoc.id);
        });
      }
    }

    // UID tambahan hanya diterima jika dokumen users membuktikan bahwa akun itu
    // adalah Mitra yang sedang diproses, atau merupakan UID yang ditautkan oleh
    // dokumen Mitra. Ini mencegah pemanggil mengirim UID akun lain secara bebas.
    for (const uid of extraUserIds) {
      if (uid === actorUid) continue;
      const targetSnap = await db.collection("users").doc(uid).get();
      if (!targetSnap.exists) {
        if (uid === linkedUserUid) targetUids.add(uid);
        continue;
      }
      const target = targetSnap.data();
      const belongsToPartner = target.role === "partner" && (
        !partnerId || String(target.partnerId || "") === partnerId || uid === linkedUserUid
      );
      if (belongsToPartner) targetUids.add(uid);
    }

    let deletedAuthUsers = 0;
    let alreadyMissingAuthUsers = 0;
    const targetUidList = [...targetUids];
    // Delete a small group concurrently: avoid serial network round-trips while
    // keeping load bounded and allowing a failed batch to be retried safely.
    for (let offset = 0; offset < targetUidList.length; offset += 10) {
      const uidBatch = targetUidList.slice(offset, offset + 10);
      const results = await Promise.all(uidBatch.map(async (uid) => {
        try {
          await auth.deleteUser(uid);
          return { uid, status: "deleted" };
        } catch (error) {
          if (error?.code === "auth/user-not-found") return { uid, status: "missing" };
          console.error("Gagal menghapus identitas Firebase Authentication Mitra.", {
            actorUid,
            partnerId,
            targetUid: uid,
            code: error?.code || "unknown"
          });
          return { uid, status: "failed", code: error?.code || "unknown" };
        }
      }));

      deletedAuthUsers += results.filter(result => result.status === "deleted").length;
      alreadyMissingAuthUsers += results.filter(result => result.status === "missing").length;
      if (results.some(result => result.status === "failed")) {
        throw new HttpsError(
          "internal",
          "Identitas login Mitra belum berhasil dihapus. Data Firestore belum dilanjutkan untuk dihapus; silakan ulangi tindakan."
        );
      }
    }

    return { deletedAuthUsers, alreadyMissingAuthUsers };
  }
);


/**
 * Menghubungkan data lama ke cabang default yang dibuat Superadmin.
 * Fungsi ini hanya boleh dipanggil Superadmin dan tidak pernah membuat/mengubah
 * penempatan akun SPV/Kasir. Login pengguna tidak memicu fungsi ini.
 */
exports.initializeBranchData = onCall(
  {
    region: "asia-southeast2",
    timeoutSeconds: 540,
    memory: "1GiB",
    maxInstances: 1,
    concurrency: 1
  },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError("unauthenticated", "Silakan login sebagai Superadmin untuk menyiapkan data cabang.");
    }

    const actorSnap = await db.collection("users").doc(request.auth.uid).get();
    const actor = actorSnap.exists ? actorSnap.data() : null;
    if (!actor || actor.active !== true || String(actor.role || "") !== "superadmin") {
      throw new HttpsError("permission-denied", "Hanya akun Superadmin pusat yang dapat menyiapkan data lama cabang.");
    }

    const { FieldValue } = require("firebase-admin/firestore");
    const branchId = "cabang-1";
    const branchRef = db.collection("branches").doc(branchId);
    const branchSnap = await branchRef.get();
    if (!branchSnap.exists || branchSnap.data()?.active !== true || branchSnap.data()?.isDefault !== true) {
      throw new HttpsError("failed-precondition", "Cabang default belum dibuat. Buat cabang pertama melalui menu Cabang terlebih dahulu.");
    }
    const branchName = String(branchSnap.data()?.name || "Cabang 1");
    const markerRef = db.collection("systemMeta").doc("branchMigrationV1");
    const markerSnap = await markerRef.get();
    if (markerSnap.exists && markerSnap.data()?.completed === true) {
      await branchRef.set({ legacyDataMigrated: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return { ready: true, alreadyCompleted: true, branchId, branchName };
    }

    const writer = db.bulkWriter();
    const counts = {};
    const collections = [
      "menus", "menuArchives", "transactions", "stockMovements", "stockRequests",
      "stockRequestLocks", "cashflows", "partnerSales", "partnerPayouts",
      "dailyClosings", "manualRevenueEntries", "manualCashBookEntries", "labelPrintRequests"
    ];
    let migratedTotal = 0;

    try {
      for (const collectionName of collections) {
        let migrated = 0;
        const snapshot = await db.collection(collectionName).get();
        for (const document of snapshot.docs) {
          const data = document.data();
          if (typeof data.branchId === "string" && data.branchId.length > 0) continue;
          writer.update(document.ref, { branchId, branchMigratedAt: FieldValue.serverTimestamp() });
          migrated += 1;
        }
        counts[collectionName] = migrated;
        migratedTotal += migrated;
      }

      // Akun users sengaja tidak disentuh. SPV/Kasir harus diberi penempatan
      // cabang oleh Superadmin ketika akun dibuat; akun tanpa branchId ditolak saat login.
      await writer.close();

      await branchRef.set({
        legacyDataMigrated: true,
        legacyDataMigratedAt: FieldValue.serverTimestamp(),
        legacyDataMigratedBy: request.auth.uid,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });

      await markerRef.set({
        completed: true,
        version: 2,
        defaultBranchId: branchId,
        migratedCounts: counts,
        migratedTotal,
        completedAt: FieldValue.serverTimestamp(),
        completedBy: request.auth.uid
      }, { merge: true });

      return { ready: true, alreadyCompleted: false, branchId, branchName, migratedCounts: counts, migratedTotal };
    } catch (error) {
      try { await writer.close(); } catch (_) {}
      console.error("Migrasi data lama cabang gagal.", {
        actorUid: request.auth.uid,
        branchId,
        code: error?.code || "unknown",
        message: error?.message || "unknown",
        stack: error?.stack || null
      });
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Persiapan data lama cabang belum selesai. Coba lagi setelah memeriksa Logs Cloud Functions.");
    }
  }
);

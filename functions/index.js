const { onInit } = require("firebase-functions/v2/core");
const { onCall, HttpsError } = require("firebase-functions/v2/https");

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

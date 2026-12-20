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

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");
const { createHash, randomUUID } = require("node:crypto");

initializeApp({\n  databaseURL: process.env.FIREBASE_DATABASE_URL || "https://our-ledger-2b0cc-default-rtdb.asia-southeast1.firebasedatabase.app"\n});
const REGION = "asia-southeast1";
const ROOT = "ourLittleLedger";
const MEMBERS = Object.freeze({
  peijun: { displayName: "佩筠" },
  benson: { displayName: "Benson" }
});

function digest(code) {
  return createHash("sha256").update(code, "utf8").digest("hex");
}

exports.redeemInvitation = onCall({
  region: REGION,
  enforceAppCheck: true,
  maxInstances: 10
}, async (request) => {
  const code = typeof request.data?.code === "string" ? request.data.code.trim() : "";
  if (code.length < 12 || code.length > 128) {
    throw new HttpsError("invalid-argument", "邀請碼格式不正確。");
  }

  const db = getDatabase();
  const inviteRef = db.ref(`${ROOT}/invitations/${digest(code)}`);
  const snapshot = await inviteRef.get();
  const invite = snapshot.val();

  if (!invite || invite.usedAt || !MEMBERS[invite.member] ||
      !Number.isSafeInteger(invite.expiresAt) || invite.expiresAt <= Date.now()) {
    throw new HttpsError("permission-denied", "邀請碼無效、已使用或已過期。");
  }

  // The member UID is stable: both valid invitations for one member resolve to
  // the same UID, so a second device cannot create a second ledger identity.
  const uidRef = db.ref(`${ROOT}/memberUids/${invite.member}`);
  const uidResult = await uidRef.transaction(
    current => current === null ? randomUUID() : current,
    undefined,
    false
  );
  const uid = uidResult.snapshot.val();
  if (!uidResult.committed || typeof uid !== "string" || uid.length < 20 || uid.length > 128) {
    throw new HttpsError("failed-precondition", "成員 UID 設定異常，請聯絡管理者。");
  }

  // Consume the one-time code atomically before returning a credential.
  // Concurrent requests may both pass the initial read, but only one transaction commits.
  const now = Date.now();
  const consumed = await inviteRef.transaction(current => {
    if (!current || current.usedAt || current.member !== invite.member ||
        current.expiresAt !== invite.expiresAt || current.expiresAt <= now) return;
    return { ...current, usedAt: now };
  }, undefined, false);

  if (!consumed.committed || !consumed.snapshot.val()?.usedAt) {
    throw new HttpsError("permission-denied", "邀請碼無效、已使用或已過期。");
  }

  try {
    const customToken = await getAuth().createCustomToken(uid, {
      member: invite.member,
      displayName: MEMBERS[invite.member].displayName,
      app: "ourLittleLedger"
    });
    return {
      customToken,
      member: invite.member,
      displayName: MEMBERS[invite.member].displayName
    };
  } catch (error) {
    // Do not expose internal auth errors to the client. The consumed code can be
    // replaced by an administrator with a fresh one-time invitation.
    console.error("Custom token creation failed after invitation redemption", error);
    throw new HttpsError("internal", "登入憑證建立失敗，請聯絡管理者重新核發邀請碼。");
  }
});

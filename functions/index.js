const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");
const { createHash, randomUUID } = require("node:crypto");

initializeApp();
const REGION = "asia-southeast1";
const ROOT = "ourLittleLedger";
const MEMBERS = Object.freeze({
  peijun: { displayName: "佩筠" },
  benson: { displayName: "Benson" }
});

function digest(code) {
  return createHash("sha256").update(String(code).trim(), "utf8").digest("hex");
}

/**
 * One-time invitation redemption.
 * Only a SHA-256 digest is stored in RTDB. The raw code is never stored.
 * The transaction atomically consumes the invitation before issuing a custom token.
 */
exports.redeemInvitation = onCall({ region: REGION, enforceAppCheck: true }, async (request) => {
  const code = typeof request.data?.code === "string" ? request.data.code.trim() : "";
  if (code.length < 12 || code.length > 128) {
    throw new HttpsError("invalid-argument", "邀請碼格式不正確。");
  }

  const hash = digest(code);
  const inviteRef = getDatabase().ref(`${ROOT}/invitations/${hash}`);
  const inviteSnapshot = await inviteRef.get();
  const invite = inviteSnapshot.val();
  if (!invite || invite.usedAt || !invite.member || !MEMBERS[invite.member] ||
      !Number.isFinite(invite.expiresAt) || invite.expiresAt <= Date.now()) {
    throw new HttpsError("permission-denied", "邀請碼無效、已使用或已過期。");
  }

  const member = MEMBERS[invite.member];
  const uidRef = getDatabase().ref(`${ROOT}/memberUids/${invite.member}`);
  const uidResult = await uidRef.transaction((current) => {
    if (current === null) return randomUUID();
    if (typeof current === "string" && current.length >= 20 && current.length <= 128) return current;
    return;
  }, undefined, false);
  const uid = uidResult.snapshot.val();
  if (!uidResult.committed || typeof uid !== "string") {
    throw new HttpsError("failed-precondition", "成員 UID 設定異常，請聯絡管理者。");
  }

  const customToken = await getAuth().createCustomToken(uid, {
    member: invite.member,
    displayName: member.displayName,
    app: "ourLittleLedger"
  });

  const result = await inviteRef.transaction((current) => {
    if (!current || current.usedAt || current.member !== invite.member || current.expiresAt !== invite.expiresAt || current.expiresAt <= Date.now()) return;
    return { ...current, usedAt: Date.now() };
  }, undefined, false);
  const redeemed = result.snapshot.val();

  if (!result.committed || !redeemed) {
    throw new HttpsError("permission-denied", "邀請碼無效、已使用或已過期。");
  }

  return { customToken, member: redeemed.member, displayName: member.displayName };
});

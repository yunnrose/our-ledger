export const MEMBER_KEYS = Object.freeze(["peijun", "benson"]);

export function integerAmount(value, { allowZero = false } = {}) {
  const n = Number(value);
  return Number.isSafeInteger(n) && (allowZero ? n >= 0 : n > 0) ? n : null;
}

export function buildExpenseShares(amount, payer, splitType = "split") {
  if (!integerAmount(amount) || !MEMBER_KEYS.includes(payer)) throw new Error("Invalid expense amount or payer");
  if (splitType === "peijun") return { peijun: amount, benson: 0 };
  if (splitType === "benson") return { peijun: 0, benson: amount };
  if (splitType !== "split") throw new Error("Invalid split type");
  const payerShare = Math.ceil(amount / 2);
  return payer === "peijun"
    ? { peijun: payerShare, benson: amount - payerShare }
    : { peijun: amount - payerShare, benson: payerShare };
}

export function calculateV2Settlement(transactions = {}, now = new Date()) {
  let net = 0, monthlyExpense = 0, pendingCount = 0;
  const parts = new Intl.DateTimeFormat("en-US", {timeZone:"Asia/Taipei",year:"numeric",month:"2-digit"}).formatToParts(now);
  const month = parts.find(p => p.type === "year").value + "-" + parts.find(p => p.type === "month").value;
  for (const tx of Object.values(transactions || {})) {
    if (!tx || tx.status === "voided") continue;
    if (tx.type === "expense" && tx.status === "pending") { pendingCount++; continue; }
    if (tx.type === "expense" && tx.status === "confirmed") {
      const amount = integerAmount(tx.amount);
      const shares = tx.shares || {};
      if (!amount || !MEMBER_KEYS.includes(tx.payer) ||
          integerAmount(shares.peijun, {allowZero:true}) === null || integerAmount(shares.benson, {allowZero:true}) === null ||
          shares.peijun + shares.benson !== amount) continue;
      net += tx.payer === "peijun" ? amount - shares.peijun : -(amount - shares.benson);
      if (String(tx.date || "").startsWith(month)) monthlyExpense += amount;
    } else if (tx.type === "repayment" && tx.status === "confirmed") {
      const amount = integerAmount(tx.amount);
      if (!amount || !MEMBER_KEYS.includes(tx.payer) || !MEMBER_KEYS.includes(tx.receiver) || tx.payer === tx.receiver) continue;
      net += tx.payer === "benson" ? amount : -amount;
    }
  }
  return { net, monthlyExpense, pendingCount };
}

export function calculateExperience(transactions = {}) {
  const live = Object.values(transactions || {}).filter(tx => tx && tx.status !== "voided");
  const expenses = live.filter(tx => tx.type === "expense" && tx.status === "confirmed").length;
  const repayments = live.filter(tx => tx.type === "repayment" && tx.status === "confirmed").length;
  const completedPending = live.filter(tx => tx.type === "expense" && tx.status === "confirmed" && tx.completedFromPending === true).length;
  const xp = expenses * 10 + repayments * 10 + completedPending * 15;
  return { xp, level: Math.floor(xp / 100) + 1, progress: xp % 100 };
}

export function validateRepayment({ payer, receiver, amount }, net) {
  if (!MEMBER_KEYS.includes(payer) || !MEMBER_KEYS.includes(receiver) || payer === receiver) return "payer_receiver";
  if (!integerAmount(amount)) return "invalid_amount";
  const expected = net > 0 ? "benson" : net < 0 ? "peijun" : null;
  if (!expected) return "nothing_due";
  if (payer !== expected) return "wrong_payer";
  if (amount > Math.abs(net)) return "overpayment";
  if (receiver !== (expected === "benson" ? "peijun" : "benson")) return "wrong_receiver";
  return null;
}

export function validateNewTransaction(tx, operator) {
  if (!tx || !["expense", "repayment"].includes(tx.type)) return "invalid_type";
  if (!MEMBER_KEYS.includes(operator) || !MEMBER_KEYS.includes(tx.payer)) return "invalid_member";
  if (typeof tx.title !== "string" || !tx.title.trim() || tx.title.length > 80) return "invalid_title";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tx.date || "")) return "invalid_date";
  const [year, month, day] = tx.date.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "invalid_date";
  if (tx.type === "expense") {
    if (tx.status === "pending") return tx.amount === 0 ? null : "invalid_pending_amount";
    if (tx.status !== "confirmed" || !integerAmount(tx.amount)) return "invalid_expense_amount";
    const s = tx.shares || {};
    if (integerAmount(s.peijun, {allowZero:true}) === null || integerAmount(s.benson, {allowZero:true}) === null || s.peijun + s.benson !== tx.amount) return "invalid_shares";
    return null;
  }
  if (tx.status !== "confirmed" || !integerAmount(tx.amount) || !MEMBER_KEYS.includes(tx.receiver) || tx.receiver === tx.payer) return "invalid_repayment";
  return null;
}

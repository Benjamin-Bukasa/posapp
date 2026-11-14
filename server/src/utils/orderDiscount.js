const calculateOrderDiscount = (subtotal, amount = 0, reason = "") => {
  const discountAmount = Number(amount);
  const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if ((typeof amount !== "number" && typeof amount !== "string") ||
      !Number.isFinite(discountAmount) || discountAmount < 0 ||
      Math.abs(discountAmount * 100 - Math.round(discountAmount * 100)) > 0.000001) {
    fail("La réduction doit être un montant positif avec au maximum deux décimales.");
  }
  const subtotalCents = Math.round(Number(subtotal) * 100);
  const discountCents = Math.round(discountAmount * 100);
  if (discountCents > subtotalCents) fail("La réduction ne peut pas dépasser le montant de la facture.");
  if (typeof reason !== "string" || reason.length > 1000) fail("Le motif de réduction doit contenir au maximum 1000 caractères.");
  const discountReason = reason.trim();
  if (discountCents > 0 && !discountReason) fail("Le motif de réduction est obligatoire.");
  return {
    discountAmount: discountCents / 100,
    discountReason: discountCents > 0 ? discountReason : null,
    total: (subtotalCents - discountCents) / 100,
  };
};
module.exports = { calculateOrderDiscount };

const { createHash } = require("node:crypto");
const { fail } = require("./restaurantOrderRules");
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .filter(
              (key) =>
                !["approvalToken", "approvalTokens", "managerPin"].includes(
                  key,
                ),
            )
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
const fingerprint = (value) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
const cents = (value) => {
  const number = Number(value);
  if (
    !Number.isFinite(number) ||
    number < 0 ||
    Math.abs(number * 100 - Math.round(number * 100)) > 0.00001
  )
    fail("Montant invalide (deux décimales maximum).", 400);
  return Math.round(number * 100);
};
const lineGross = (item, convert) =>
  item.isGift
    ? 0
    : Math.round(
        (item.settlementUnitPrice ??
          convert(item.unitPrice, item.currencyCode)) * 100,
      ) * item.quantity;
const totals = (order, convert = (value) => Number(value)) => {
  const gross = order.items.reduce(
    (sum, item) => sum + lineGross(item, convert),
    0,
  );
  return {
    subtotal: gross,
    total: Math.max(0, gross - cents(order.discountAmount || 0)),
  };
};
const validatePayments = (payments, remaining) => {
  if (!Array.isArray(payments) || !payments.length || payments.length > 6)
    fail("Choisissez un ou plusieurs moyens de règlement.", 400);
  const normalized = payments.map((item) => {
    if (
      !item ||
      !["CASH", "CARD", "MOBILE_MONEY", "TRANSFER"].includes(item.method)
    )
      fail("Moyen de paiement invalide.", 400);
    const amount = cents(item.amount);
    if (!amount) fail("Le montant du règlement doit être positif.", 400);
    const tendered =
      item.method === "CASH" ? cents(item.tendered ?? item.amount) : amount;
    if (tendered < amount) fail("Les espèces reçues sont insuffisantes.", 400);
    return {
      method: item.method,
      amount: amount / 100,
      tendered: tendered / 100,
      change: (tendered - amount) / 100,
    };
  });
  const amount = normalized.reduce((sum, item) => sum + cents(item.amount), 0);
  if (amount > remaining) fail("Le règlement dépasse le reste à payer.", 400);
  return { payments: normalized, amount };
};
const validateOptions = (input, definitions = []) => {
  if (!Array.isArray(input) || input.length > 40)
    fail("Options invalides.", 400);
  const seen = new Set();
  let supplement = 0;
  const options = input.map((id) => {
    if (seen.has(id)) fail("Option répétée.", 400);
    seen.add(id);
    const option = definitions.find(
      (item) => item.id === id && item.active !== false,
    );
    if (!option) fail("Option inconnue ou désactivée.", 400);
    supplement += cents(option.price || 0);
    return {
      id: option.id,
      label: option.label,
      group: option.group || "",
      price: Number(option.price || 0),
      instruction: option.instruction || "",
    };
  });
  for (const group of new Set(definitions.map((item) => item.group || ""))) {
    const members = definitions.filter((item) => (item.group || "") === group);
    const selected = options.filter((item) => item.group === group);
    if (members.some((item) => item.required) && !selected.length)
      fail("Choisissez une option pour " + group, 400);
    if (members.some((item) => item.exclusive) && selected.length > 1)
      fail("Une seule option est autorisée pour " + group, 400);
  }
  return { options, supplement: supplement / 100 };
};
module.exports = {
  canonical,
  fingerprint,
  cents,
  totals,
  validatePayments,
  validateOptions,
};

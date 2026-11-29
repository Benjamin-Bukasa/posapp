const { randomUUID } = require("node:crypto");
const COURSES = Object.freeze({
  ENTREE: "Entrée",
  PLAT: "Consistant",
  DESSERT: "Dessert",
  BOISSON: "Boissons",
});
const serviceGroup = (item) =>
  Number(
    item.serviceGroup ??
      { ENTREE: 0, PLAT: 1, DESSERT: 2, BOISSON: 0 }[item.course] ??
      0,
  );
const matchesService = (item, course) =>
  String(course).startsWith("GROUP:")
    ? serviceGroup(item) === Number(String(course).slice(6))
    : item.course === course;
const fail = (message, status = 409) => {
  throw Object.assign(new Error(message), { status });
};
const assertUnpaid = (order) => {
  if (order.status !== "UNPAID")
    fail("Une addition réglée ou annulée ne peut plus être modifiée.");
};
const assertCancelable = (order) => {
  if(order.paidOrderId)fail("Une addition ayant reçu un règlement ne peut plus être annulée.");
  assertUnpaid(order);
  if (order.billState === "ISSUED")
    fail("Annulez l addition lancee avant d annuler la commande.");
};
const assertRevision = (order, revision) => {
  if (!Number.isInteger(revision) || revision !== order.revision)
    fail(
      "La commande a changé sur un autre poste. Actualisez avant de continuer.",
    );
};
const normalizeItems = (input, catalog, previous = []) => {
  if (!Array.isArray(input) || !input.length || input.length > 150)
    fail("Une commande doit contenir entre 1 et 150 lignes.", 400);
  const seen = new Set();
  const items = input.map((line) => {
    if (!line || typeof line !== "object") fail("Ligne invalide.", 400);
    const id = String(line.lineId || randomUUID());
    const product = catalog.find((item) => item.id === line.productId);
    const quantity = Number(line.quantity);
    const group = serviceGroup(line);
    if (
      !Number.isInteger(group) ||
      group < 0 ||
      group > 149 ||
      seen.has(id) ||
      id.length > 80 ||
      !product ||
      !product.isActive ||
      product.kind !== "ARTICLE" ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 999 ||
      !COURSES[line.course]
    )
      fail("Article, quantité ou étape de service invalide.", 400);
    if (line.isGift && !String(line.giftReasonNote || "").trim())
      fail("Le motif de l article offert est obligatoire.", 400);
    seen.add(id);
    const original = previous.find((item) => item.lineId === id);
    const note = String(line.note || "")
      .trim()
      .slice(0, 300);
    return {
      lineId: id,
      productId: product.id,
      product: product.name,
      quantity,
      course: line.course,
      serviceGroup: group,
      note,
      unitPrice: Number(product.unitPrice),
      isGift: Boolean(line.isGift),
      giftReasonType: line.isGift ? "MANUAL" : null,
      giftReasonNote: line.isGift
        ? String(line.giftReasonNote || "")
            .trim()
            .slice(0, 300)
        : "",
      currencyCode: product.currencyCode || "USD",
      imageUrl: original?.imageUrl || "",
      stage: original?.stage || "WAITING",
    };
  });
  return items;
};
const transitionCourse = (order, course, action) => {
  if (order.status === "CANCELED") fail("Cette commande est annulée.");
  if (!COURSES[course] && !/^GROUP:(?:0|[1-9][0-9]{0,2})$/.test(course))
    fail("Étape inconnue.", 400);
  const from = action === "send" ? "WAITING" : "SENT";
  const to = action === "send" ? "SENT" : "SERVED";
  if (
    !order.items.some(
      (item) => matchesService(item, course) && (item.stage === from || action==="serve"&&item.stage==="READY"),
    )
  )
    fail(
      action === "send"
        ? "Aucun plat à lancer pour cette étape."
        : "Lancez cette étape avant de la marquer servie.",
    );
  return order.items.map((item) =>
    matchesService(item, course) && item.stage === from
      ? { ...item, stage: to }
      : item,
  );
};
const quantities = (items) => {
  const result = new Map();
  for (const item of items)
    result.set(
      JSON.stringify([
        item.productId,
        Boolean(item.isGift),
        item.isGift ? item.giftReasonType || "MANUAL" : "",
        item.isGift ? item.giftReasonNote || "" : "",
      ]),
      (result.get(
        JSON.stringify([
          item.productId,
          Boolean(item.isGift),
          item.isGift ? item.giftReasonType || "MANUAL" : "",
          item.isGift ? item.giftReasonNote || "" : "",
        ]),
      ) || 0) + Number(item.quantity),
    );
  return result;
};
const assertPaymentMatches = (order, revision, input) => {
  assertUnpaid(order);
  assertRevision(order, revision);
  const expected = quantities(order.items),
    actual = quantities(input);
  if (
    expected.size !== actual.size ||
    [...expected].some(([id, quantity]) => actual.get(id) !== quantity)
  )
    fail(
      "L’addition ne correspond plus à la commande enregistrée. Actualisez-la.",
    );
};
module.exports = {
  serviceGroup,
  matchesService,
  COURSES,
  fail,
  assertUnpaid,
  assertCancelable,
  assertRevision,
  normalizeItems,
  transitionCourse,
  assertPaymentMatches,
};

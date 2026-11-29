const { randomUUID } = require("node:crypto");
const { fail } = require("../utils/restaurantOrderRules");
const { consumeInventoryLotsFefo } = require("../utils/inventoryLotStore");
const consumeLines = async (tx, user, order, items, predicate = () => true) => {
  const needed = items.filter(
    (item) =>
      predicate(item) && item.quantity > (item.stockConsumedQuantity || 0),
  );
  if (!needed.length) return items;
  const zone = user.defaultStorageZoneId
    ? await tx.storageZone.findFirst({
        where: {
          id: user.defaultStorageZoneId,
          tenantId: user.tenantId,
          storeId: user.storeId,
          zoneType: "STORE",
        },
      })
    : await tx.storageZone.findFirst({
        where: {
          tenantId: user.tenantId,
          storeId: user.storeId,
          zoneType: "STORE",
        },
        orderBy: { createdAt: "asc" },
      });
  if (!zone)
    fail("Configurez une zone de stock boutique avant la préparation.", 400);
  const products = await tx.product.findMany({
    where: {
      tenantId: user.tenantId,
      id: { in: needed.map((item) => item.productId) },
      kind: "ARTICLE",
    },
    include: { components: { include: { componentProduct: true } } },
  });
  const replacements = new Map();
  for (const item of needed) {
    const article = products.find((product) => product.id === item.productId);
    if (!article?.components?.length)
      fail("Fiche technique manquante : " + item.product, 400);
    const delta = item.quantity - (item.stockConsumedQuantity || 0),
      ingredients = [];
    for (const component of [...article.components].sort((a, b) =>
      String(a.componentProductId).localeCompare(String(b.componentProductId)),
    )) {
      if (
        !component.componentProductId ||
        component.componentProduct?.tenantId !== user.tenantId ||
        component.componentProduct.kind !== "COMPONENT"
      )
        fail("Composant de recette invalide.", 400);
      const quantity = Number(component.quantity) * delta;
      if (!Number.isInteger(quantity) || quantity <= 0)
        fail(
          "Exprimez les recettes en unités entières de stock (par exemple grammes).",
          400,
        );
      await consumeInventoryLotsFefo(tx, {
        tenantId: user.tenantId,
        storeId: user.storeId,
        storageZoneId: zone.id,
        productId: component.componentProductId,
        quantity,
      });
      await tx.inventoryMovement.create({
        data: {
          tenantId: user.tenantId,
          productId: component.componentProductId,
          storageZoneId: zone.id,
          quantity,
          movementType: "OUT",
          sourceType: "DIRECT",
          sourceId: order.id,
          createdById: user.id,
        },
      });
      ingredients.push({
        productId: component.componentProductId,
        name: component.componentProduct.name,
        perUnit: Number(component.quantity),
        storageZoneId: zone.id,
      });
    }
    replacements.set(item.lineId, {
      ...item,
      stockConsumedQuantity: item.quantity,
      stockIngredients: ingredients,
    });
  }
  return items.map((item) => replacements.get(item.lineId) || item);
};
const recordRemovedPrepared = async (tx, user, order, nextItems, reason) => {
  for (const old of order.items) {
    const next = nextItems.find(
      (item) => item.lineId === old.lineId && item.productId === old.productId,
    );
    const quantity = Math.max(
      0,
      (old.stockConsumedQuantity || 0) - (next?.quantity || 0),
    );
    if (!quantity) continue;
    if (!String(reason || "").trim())
      fail(
        "Un motif de perte est obligatoire pour les plats déjà préparés.",
        400,
      );
    await tx.$executeRawUnsafe(
      'INSERT INTO "restaurantWaste" ("id","tenantId","storeId","orderId","actorId","lineId","productId","productName","quantity","reason","ingredients") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)',
      randomUUID(),
      user.tenantId,
      user.storeId,
      order.id,
      user.id,
      old.lineId,
      old.productId,
      old.product,
      quantity,
      String(reason).trim().slice(0, 300),
      JSON.stringify(
        (old.stockIngredients || []).map((item) => ({
          ...item,
          quantity: item.perUnit * quantity,
        })),
      ),
    );
  }
};
module.exports = { consumeLines, recordRemovedPrepared };

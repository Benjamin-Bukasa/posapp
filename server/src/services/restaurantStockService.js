const mergeIngredients = (previous, current, oldQuantity, newQuantity) => {
  const totals = new Map();
  for (const [ingredients, portions] of [[previous, oldQuantity], [current, newQuantity-oldQuantity]]) {
    for (const ingredient of ingredients) {
      const key = ingredient.productId + ":" + ingredient.storageZoneId;
      const old = totals.get(key);
      totals.set(key,{...ingredient, quantity:(old?.quantity || 0)+ingredient.perUnit*portions});
    }
  }
  return [...totals.values()].map(({quantity,...ingredient})=>({...ingredient,perUnit:quantity/newQuantity}));
};
﻿const { randomUUID } = require("node:crypto");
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
    if (!article) fail("Article restaurant introuvable.", 400);
    const delta = item.quantity - (item.stockConsumedQuantity || 0),
      ingredients = [];
    const missing = [];
    if (!article.components?.length) missing.push({reason:"NO_RECIPE"});
    if (!zone) missing.push({reason:"NO_STOCK_ZONE"});
    for (const component of [...(article.components || [])].sort((a, b) =>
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
      const consumedLots = zone ? await consumeInventoryLotsFefo(tx, {
        tenantId: user.tenantId,
        storeId: user.storeId,
        storageZoneId: zone.id,
        productId: component.componentProductId,
        quantity,
        allowPartial: true,
      }) : [];
      const consumedQuantity = consumedLots.reduce((sum,lot)=>sum+Number(lot.consumedQuantity || 0),0);
      if(consumedQuantity < quantity) missing.push({productId:component.componentProductId,required:quantity,consumed:consumedQuantity,shortfall:quantity-consumedQuantity});
      if(consumedQuantity > 0) await tx.inventoryMovement.create({
        data: {
          tenantId: user.tenantId,
          productId: component.componentProductId,
          storageZoneId: zone.id,
          quantity: consumedQuantity,
          movementType: "OUT",
          sourceType: "DIRECT",
          sourceId: order.id,
          createdById: user.id,
        },
      });
      if(consumedQuantity > 0) ingredients.push({
        productId: component.componentProductId,
        name: component.componentProduct.name,
        perUnit: consumedQuantity / delta,
        storageZoneId: zone.id,
      });
    }
    if(missing.length) await tx.auditLog.create({data:{tenantId:user.tenantId,userId:user.id,action:"RESTAURANT_STOCK_SHORTFALL",entity:"restaurantOrder",entityId:order.id,meta:{lineId:item.lineId,productId:item.productId,quantity:delta,missing}}});
    // This quantity marks portions already processed for preparation/payment;
    // stockIngredients records only the quantities actually deducted.
    replacements.set(item.lineId, {
      ...item,
      stockConsumedQuantity: item.quantity,
      stockIngredients: mergeIngredients(item.stockIngredients || [],ingredients,item.stockConsumedQuantity || 0,item.quantity),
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

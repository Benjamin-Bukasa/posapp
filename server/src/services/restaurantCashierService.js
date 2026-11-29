const { randomUUID } = require("node:crypto");
const prisma = require("../config/prisma");
const core = require("./restaurantOrderService");
const { fail, assertRevision } = require("../utils/restaurantOrderRules");
const {
  assertOpenBill,
  requireRestaurantPermission,
  resolveMetadata,
} = require("../utils/restaurantOperations");
const {
  loadTenantCurrencySettings,
  convertAmount,
} = require("../utils/currencySettings");
const allocateCents = (amount, weights) => {
  const cents = Math.round(Number(amount) * 100),
    total = weights.reduce((sum, n) => sum + n, 0);
  if (!total) return weights.map(() => 0);
  const raw = weights.map((n) => (cents * n) / total),
    values = raw.map(Math.floor);
  let remainder = cents - values.reduce((sum, n) => sum + n, 0);
  const indices = raw
    .map((n, i) => i)
    .sort((a, b) => raw[b] - values[b] - (raw[a] - values[a]) || a - b);
  for (const i of indices) {
    if (remainder-- <= 0) break;
    values[i]++;
  }
  return values.map((n) => n / 100);
};
const voidBill = async (user, id, body) =>
  prisma.$transaction(async (tx) => {
    requireRestaurantPermission(user, "restaurant.void_bill");
    const order = await core.lockedOrder(tx, user, id);
    await require("./restaurantConfigurationService").assertOrderCategory(
      tx,
      user,
      order,
    );
    if (order.paidOrderId)
      fail("Une addition ayant reçu un règlement ne peut plus être annulée.");
    await require("./restaurantConfigurationService").requireApproval(
      tx,
      user,
      order,
      "void_bill",
      body,
      true,
    );
    assertRevision(order, body.revision);
    if (order.status !== "UNPAID" || order.billState !== "ISSUED")
      fail("Seule une addition lancée et non réglée peut être annulée.");
    const reason = String(body.reason || "")
      .trim()
      .slice(0, 300);
    if (!reason)
      fail("Le motif d’annulation de l’addition est obligatoire.", 400);
    const next = await core.save(tx, { ...order, billState: "OPEN" });
    await core.supersedeJobs(tx, next, "CASH", "BILL");
    await core.record(tx, user, next, "BILL_VOID", { reason }, "CASH");
    return next;
  });
const redistribute = async (user, id, body, operation) =>
  prisma.$transaction(
    async (tx) => {
      requireRestaurantPermission(user, "restaurant." + operation);
      if (
        !Array.isArray(body.targets) ||
        !body.targets.length ||
        body.targets.length > 12 ||
        !Array.isArray(body.allocations) ||
        !body.allocations.length
      )
        fail("Choisissez des articles et une ou plusieurs destinations.", 400);
      if (operation === "transfer" && body.targets.length !== 1)
        fail("Un transfert doit avoir une destination unique.", 400);
      await tx.$executeRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))",
        `restaurant-move:${user.tenantId}:${user.storeId}`,
      );
      const ids = [
        id,
        ...body.targets.map((target) => target?.orderId).filter(Boolean),
      ];
      if (new Set(ids).size !== ids.length)
        fail(
          "Les tickets source et destinations doivent être différents.",
          400,
        );
      const locked = new Map();
      for (const targetId of [...ids].sort())
        locked.set(targetId, await core.lockedOrder(tx, user, targetId));
      const source = locked.get(id);
      for (const order of locked.values())
        await require("./restaurantConfigurationService").assertOrderCategory(
          tx,
          user,
          order,
        );
      assertRevision(source, body.revision);
      assertOpenBill(source);
      const currency = await loadTenantCurrencySettings(tx, user.tenantId);
      const gross = (items) =>
        items.reduce(
          (sum, item) =>
            sum +
            (item.isGift
              ? 0
              : convertAmount(
                  item.unitPrice,
                  item.currencyCode,
                  currency.primaryCurrencyCode,
                  currency,
                ) * item.quantity),
          0,
        );
      const targets = [];
      for (const [index, target] of body.targets.entries()) {
        if (!target || typeof target !== "object")
          fail("Destination invalide.", 400);
        if (target.orderId) {
          const order = locked.get(target.orderId);
          assertRevision(order, target.revision);
          assertOpenBill(order);
          targets.push({ ...order, items: [...order.items] });
        } else {
          const meta = await resolveMetadata(
            tx,
            user,
            {
              ...target,
              covers: 0,
              ticketLabel: target.ticketLabel || `Note ${index + 1}`,
            },
            { ...source, covers: 0, name: source.name },
          );
          const targetId = randomUUID();
          const rows = await tx.$queryRawUnsafe(
            'INSERT INTO "restaurantOrders" ("id","tenantId","storeId","createdById","name","mode","items","tableId","covers") VALUES ($1,$2,$3,$4,$5,$6,\'[]\'::jsonb,$7,0) RETURNING *',
            targetId,
            user.tenantId,
            user.storeId,
            user.id,
            meta.name,
            meta.mode,
            meta.tableId,
          );
          targets.push(rows[0]);
        }
      }
      const consumedMoved = new Map();
      const moved = targets.map(() => []),
        requested = new Map();
      for (const allocation of body.allocations) {
        if (!allocation || typeof allocation !== "object")
          fail("Répartition invalide.", 400);
        const index = Number(allocation.targetIndex),
          quantity = Number(allocation.quantity),
          line = source.items.find((item) => item.lineId === allocation.lineId);
        if (
          !line ||
          !Number.isInteger(index) ||
          index < 0 ||
          index >= targets.length ||
          !Number.isInteger(quantity) ||
          quantity < 1
        )
          fail("Répartition invalide.", 400);
        const total = (requested.get(line.lineId) || 0) + quantity;
        if (total > line.quantity)
          fail("La quantité répartie dépasse la quantité commandée.", 400);
        requested.set(line.lineId, total);
        const prepared = Math.min(
          quantity,
          Math.max(
            0,
            (line.stockConsumedQuantity || 0) -
              (consumedMoved.get(line.lineId) || 0),
          ),
        );
        consumedMoved.set(
          line.lineId,
          (consumedMoved.get(line.lineId) || 0) + prepared,
        );
        moved[index].push({
          ...line,
          lineId: randomUUID(),
          quantity,
          stockConsumedQuantity: prepared,
        });
      }
      if (moved.some((lines) => !lines.length))
        fail("Chaque destination doit recevoir au moins un article.", 400);
      const remaining = source.items
        .map((item) => ({
          ...item,
          quantity: item.quantity - (requested.get(item.lineId) || 0),
          stockConsumedQuantity: Math.max(
            0,
            (item.stockConsumedQuantity || 0) -
              (consumedMoved.get(item.lineId) || 0),
          ),
        }))
        .filter((item) => item.quantity > 0);
      const discounts = allocateCents(source.discountAmount || 0, [
        gross(remaining),
        ...moved.map(gross),
      ]);
      const before = source.items;
      const nextSource = await core.save(tx, {
        ...source,
        items: remaining,
        status: remaining.length ? "UNPAID" : "CANCELED",
        covers: remaining.length ? source.covers : 0,
        discountAmount: discounts[0],
        discountReason: discounts[0] ? source.discountReason : "",
      });
      await core.supersedeJobs(tx, nextSource, "CASH", "BILL");
      await core.record(
        tx,
        user,
        nextSource,
        operation.toUpperCase(),
        {
          previousItems: before,
          moves: targets.map((target, index) => ({
            to: { id: target.id, name: target.name },
            items: moved[index],
          })),
          instruction: "TRANSFERT UNIQUEMENT - NE PAS REPREPARER",
        },
        "KITCHEN",
      );
      const result = [];
      for (const [index, target] of targets.entries()) {
        const items = [...target.items, ...moved[index]];
        if (items.length > 150)
          fail("Le ticket destination contient trop de lignes.", 400);
        const covers =
          target.covers +
          (!remaining.length && index === 0 && target.mode === "Sur place"
            ? source.covers
            : 0);
        if (covers > 500) fail("Le nombre de couverts dépasse 500.", 400);
        const next = await core.save(tx, {
          ...target,
          items,
          covers,
          discountAmount:
            Number(target.discountAmount || 0) + discounts[index + 1],
          discountReason: [
            target.discountReason,
            discounts[index + 1] ? source.discountReason : "",
          ]
            .filter(Boolean)
            .join(" / ")
            .slice(0, 1000),
        });
        await core.supersedeJobs(tx, next, "CASH", "BILL");
        await core.record(
          tx,
          user,
          next,
          operation.toUpperCase(),
          {
            from: { id: source.id, name: source.name },
            movedItems: moved[index],
            instruction: "TRANSFERT UNIQUEMENT - NE PAS REPREPARER",
          },
          "KITCHEN",
        );
        result.push(next);
      }
      return { source: nextSource, targets: result };
    },
    { timeout: 30000 },
  );
module.exports = {
  voidBill: require("../utils/restaurantBroadcast")(voidBill),
  redistribute: require("../utils/restaurantBroadcast")(redistribute),
  allocateCents,
};

const prisma = require("../config/prisma");
const { randomUUID } = require("node:crypto");
const core = require("./restaurantOrderService");
const {lockOrderTable,closeTableInTransaction}=require("./restaurantTableClosureService");
const config = require("./restaurantConfigurationService");
const { consumeLines } = require("./restaurantStockService");
const {
  serviceGroup,
  assertRevision,
  fail,
} = require("../utils/restaurantOrderRules");
const {
  fingerprint,
  totals,
  cents,
  validatePayments,
} = require("../utils/restaurantPlatformRules");
const {
  loadTenantCurrencySettings,
  convertAmount,
} = require("../utils/currencySettings");
const {
  getCurrentCashSession,
  linkPaymentToCashSession,
  ensureCashSessionTables,
} = require("../utils/cashSessionStore");
const { ensureInventoryLotTables } = require("../utils/inventoryLotStore");
const {
  ensureOrderItemOfferTable,
  replaceOrderItemOffers,
} = require("../utils/orderItemOfferStore");
const ledger = async (tx, order) =>
  tx.$queryRawUnsafe(
    'SELECT "id","actorId","amount","allocations","payments","createdAt" FROM "restaurantSettlements" WHERE "tenantId"=$1 AND "orderId"=$2 ORDER BY "createdAt"',
    order.tenantId,
    order.id,
  );
const account = async (tx, user, order) => {
  const currency = await loadTenantCurrencySettings(tx, user.tenantId);
  const sale = order.paidOrderId
    ? (
        await tx.$queryRawUnsafe(
          'SELECT "subtotal","total","currencyCode" FROM "orders" WHERE "id"=$1 AND "tenantId"=$2',
          order.paidOrderId,
          user.tenantId,
        )
      )[0]
    : null;
  const summary = sale
    ? { subtotal: cents(sale.subtotal), total: cents(sale.total) }
    : totals(order, (amount, code) =>
        convertAmount(amount, code, currency.primaryCurrencyCode, currency),
      );
  const settlements = await ledger(tx, order),
    received =
      order.status === "PAID" && !settlements.length
        ? summary.total
        : settlements.reduce((sum, row) => sum + cents(row.amount), 0);
  const prices = Object.fromEntries(
    order.items.map((item) => [
      item.lineId,
      item.settlementUnitPrice ??
        Math.round(
          convertAmount(
            item.unitPrice,
            item.currencyCode,
            currency.primaryCurrencyCode,
            currency,
          ) * 100,
        ) / 100,
    ]),
  );
  return {
    ...summary,
    prices,
    received,
    remaining: Math.max(0, summary.total - received),
    settlements,
    currencyCode: sale?.currencyCode || currency.primaryCurrencyCode,
  };
};
const getAccount = async (user, id) => {
  config.requireRight(user, "restaurant.pay");
  return prisma.$transaction(async (tx) => {
    const order = await core.lockedOrder(tx, user, id);
    await config.assertOrderCategory(tx, user, order);
    return { ...(await account(tx, user, order)), order };
  });
};
const settle = async (user, id, body) => {
  config.requireRight(user, "restaurant.pay");
  if (!/^[a-zA-Z0-9-]{8,100}$/.test(body.intentId || ""))
    fail("Identifiant de règlement requis.", 400);
  await ensureCashSessionTables();
  await ensureInventoryLotTables();
  await ensureOrderItemOfferTable();
  const session = await getCurrentCashSession({
    tenantId: user.tenantId,
    userId: user.id,
    storeId: user.storeId,
  });
  return prisma.$transaction(
    async (tx) => {
      const cash = session ? (
        await tx.$queryRawUnsafe(
          'SELECT * FROM "cashSessions" WHERE "id"=$1 AND "tenantId"=$2 AND "userId"=$3 AND "storeId"=$4 FOR UPDATE',
          session.id,
          user.tenantId,
          user.id,
          user.storeId,
        )
      )[0] : null;
      const tableId=await lockOrderTable(tx,user,id);
      const order = await core.lockedOrder(tx, user, id);
      if((order.tableId||null)!==tableId)fail("La table de cette commande a changé. Actualisez avant de régler.");
      await config.assertOrderCategory(tx, user, order);
      const previous = (
        await tx.$queryRawUnsafe(
          'SELECT * FROM "restaurantSettlements" WHERE "tenantId"=$1 AND "id"=$2',
          user.tenantId,
          body.intentId,
        )
      )[0];
      const hash = fingerprint({
        orderId: id,
        payments: body.payments,
        allocations: body.allocations || [],
        person: body.person || null,
      });
      if (previous) {
        if (
          previous.orderId !== id ||
          previous.actorId !== user.id ||
          previous.fingerprint !== hash
        )
          fail("Cet identifiant correspond à un autre règlement.");
        return {
          order,
          account: await account(tx, user, order),
          replayed: true,
          tableClosed: Boolean(order.tableClosedAt),
        };
      }
      if (!session) fail("Ouvrez votre caisse avant un règlement.", 400);
      assertRevision(order, body.revision);
      if (order.status !== "UNPAID" || (order.billState !== "ISSUED" && body.quickCheckout !== true))
        fail("L’addition doit être lancée et non réglée.");
      if (!cash || cash.status !== "OPEN") fail("La caisse est clôturée.");
      const currency = await loadTenantCurrencySettings(tx, user.tenantId),
        state = await account(tx, user, order);
      if (state.currencyCode !== currency.primaryCurrencyCode)
        fail(
          "La devise principale a changé depuis le premier règlement. Rétablissez la devise de cette addition avant de continuer.",
          409,
        );
      const selection =
        state.total === 0 &&
        Array.isArray(body.payments) &&
        body.payments.length === 0
          ? { amount: 0, payments: [] }
          : validatePayments(body.payments, state.remaining);
      const allocations = body.allocations || [];
      if (!Array.isArray(allocations) || allocations.length > 150)
        fail("Répartition invalide.", 400);
      const allocated = new Map();
      for (const row of state.settlements)
        for (const item of row.allocations || [])
          allocated.set(
            item.lineId,
            (allocated.get(item.lineId) || 0) + item.quantity,
          );
      let selectedGross = 0;
      const seen = new Set();
      for (const item of allocations) {
        if (!item || typeof item !== "object")
          fail("Article à régler invalide.", 400);
        const line = order.items.find((line) => line.lineId === item.lineId);
        if (
          !line ||
          seen.has(item.lineId) ||
          !Number.isInteger(item.quantity) ||
          item.quantity < 1 ||
          item.quantity + (allocated.get(item.lineId) || 0) > line.quantity
        )
          fail("Article déjà réglé ou quantité de paiement invalide.", 400);
        seen.add(item.lineId);
        selectedGross += line.isGift
          ? 0
          : Math.round(state.prices[line.lineId] * 100) * item.quantity;
      }
      if (allocations.length) {
        const expected = state.subtotal
          ? Math.round((selectedGross * state.total) / state.subtotal)
          : 0;
        if (selection.amount !== Math.min(state.remaining, expected))
          fail("Le montant ne correspond pas aux articles choisis.", 400);
        if (state.settlements.some((row) => !(row.allocations || []).length))
          fail(
            "Un versement libre existe déjà : continuez le règlement par montant.",
            400,
          );
      }
      let saleId = order.paidOrderId;
      if (!saleId) {
        order.items = await consumeLines(tx, user, order, order.items);
        order.items = order.items.map((item) => ({
          ...item,
          settlementUnitPrice: state.prices[item.lineId],
        }));
        const sale = await tx.order.create({
          data: {
            tenantId: user.tenantId,
            storeId: user.storeId,
            createdById: user.id,
            status: "DRAFT",
            subtotal: state.subtotal / 100,
            discountAmount: Number(order.discountAmount || 0),
            discountReason: order.discountReason || null,
            tax: 0,
            total: state.total / 100,
            currencyCode: currency.primaryCurrencyCode,
          },
        });
        saleId = sale.id;
        const created = [];
        for (const item of order.items)
          created.push(
            await tx.orderItem.create({
              data: {
                orderId: saleId,
                productId: item.productId,
                quantity: item.quantity,
                unitPrice: item.settlementUnitPrice,
                total: item.isGift
                  ? 0
                  : (Math.round(item.settlementUnitPrice * 100) *
                      item.quantity) /
                    100,
                currencyCode: currency.primaryCurrencyCode,
              },
            }),
          );
        await replaceOrderItemOffers(tx, {
          tenantId: user.tenantId,
          orderId: saleId,
          createdItems: created,
          sourceItems: order.items,
        });
      }
      const payments = [];
      for (const payment of selection.payments) {
        const row = await tx.payment.create({
          data: {
            tenantId: user.tenantId,
            orderId: saleId,
            amount: payment.amount,
            method: payment.method,
            currencyCode: currency.primaryCurrencyCode,
            status: "COMPLETED",
            reference: "Restaurant " + order.name,
            paidAt: new Date(),
          },
        });
        await linkPaymentToCashSession(tx, {
          tenantId: user.tenantId,
          cashSessionId: session.id,
          paymentId: row.id,
          amount: payment.amount,
          method: payment.method,
        });
        payments.push({ ...payment, id: row.id });
      }
      await tx.$executeRawUnsafe(
        'INSERT INTO "restaurantSettlements" ("id","tenantId","storeId","orderId","saleId","cashSessionId","actorId","amount","fingerprint","allocations","payments") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb)',
        body.intentId,
        user.tenantId,
        user.storeId,
        id,
        saleId,
        session.id,
        user.id,
        selection.amount / 100,
        hash,
        JSON.stringify(allocations),
        JSON.stringify(payments),
      );
      const paid = selection.amount === state.remaining;
      await tx.order.update({
        where: { id: saleId },
        data: { status: paid ? "PAID" : "DRAFT" },
      });
      await tx.$executeRawUnsafe(
        'UPDATE "restaurantOrders" SET "paidOrderId"=$1,"items"=$2::jsonb,"status"=$3,"billState"=\'ISSUED\',"revision"="revision"+1,"updatedAt"=NOW() WHERE "id"=$4',
        saleId,
        JSON.stringify(order.items),
        paid ? "PAID" : "UNPAID",
        id,
      );
      const next = {
        ...order,
        paidOrderId: saleId,
        billState: "ISSUED",
        status: paid ? "PAID" : "UNPAID",
        revision: order.revision + 1,
      };
      await core.record(tx, user, next, paid ? "PAID" : "PARTIAL_PAYMENT", {
        intentId: body.intentId,
        amount: selection.amount / 100,
        payments,
        person: String(body.person || "").slice(0, 60),
        remaining: (state.remaining - selection.amount) / 100,
      });
      await core.supersedeJobs(tx, next, "CASH", "BILL");
      await core.addJob(tx, next, "CASH", {
        kind: "SETTLEMENT",
        items: next.items,
        paid,
        payments,
        amount: selection.amount / 100,
        total: state.total / 100,
        received: (state.received + selection.amount) / 100,
        remaining: (state.remaining - selection.amount) / 100,
        currencySettings: currency,
        intentId: body.intentId,
        person: String(body.person || "").slice(0, 60),
      });
      const closure=paid&&next.tableId ? await closeTableInTransaction(tx,user,next.tableId,{strict:false}) : null;
      if(closure?.closed){next.tableClosedAt=closure.closedAt;next.tableClosedById=user.id;next.revision++;}
      return { order: next, account: await account(tx, user, next),tableClosed:Boolean(closure?.closed) };
    },
    { timeout: 30000 },
  );
};
const kitchen = async (user, id, body) => {
  config.requireRight(user, "restaurant.kitchen");
  await ensureInventoryLotTables();
  return prisma.$transaction(
    async (tx) => {
      const order = await core.lockedOrder(tx, user, id);
      await config.assertOrderCategory(tx, user, order);
      assertRevision(order, body.revision);
      if (order.status === "CANCELED") fail("Commande annulée.");
      const transitions = {
          prepare: ["SENT", "PREPARING"],
          ready: ["PREPARING", "READY"],
          serve: ["READY", "SERVED"],
        },
        transition = transitions[body.action];
      if (!transition) fail("Action cuisine invalide.", 400);
      const matches = (item) =>
        serviceGroup(item) === Number(body.group) &&
        item.stage === transition[0];
      if (!order.items.some(matches))
        fail("Le service a déjà changé. Actualisez.");
      let items =
        body.action === "prepare"
          ? await consumeLines(tx, user, order, order.items, matches)
          : order.items;
      items = items.map((item) =>
        matches(item)
          ? {
              ...item,
              stage: transition[1],
              stageChangedAt: new Date().toISOString(),
            }
          : item,
      );
      const next = await core.save(tx, { ...order, items });
      await core.record(
        tx,
        user,
        next,
        "KITCHEN_" + body.action.toUpperCase(),
        { group: Number(body.group) },
      );
      return next;
    },
    { timeout: 30000 },
  );
};
module.exports = {
  getAccount,
  settle: require("../utils/restaurantBroadcast")(settle),
  kitchen: require("../utils/restaurantBroadcast")(kitchen),
  account,
  ledger,
};

const prisma = require("../config/prisma");
const { randomUUID } = require("node:crypto");
const config = require("./restaurantConfigurationService");
const { totals } = require("../utils/restaurantPlatformRules");
const {
  loadTenantCurrencySettings,
  convertAmount,
} = require("../utils/currencySettings");
const { fail } = require("../utils/restaurantOrderRules");
const report = async (user, sessionId, internal = false, db = prisma) => {
  if (
    !internal &&
    !require("../utils/permissionAccess").hasPermission(
      user,
      "restaurant.reports",
      "restaurant.closure_print",
    )
  )
    config.requireRight(user, "restaurant.reports");
  const sessions = await db.$queryRawUnsafe(
    'SELECT * FROM "cashSessions" WHERE "tenantId"=$1 AND "storeId"=$2 AND ($3::text IS NULL OR "id"=$3) AND ($3::text IS NOT NULL OR "userId"=$4 AND "status"=\'OPEN\') ORDER BY "openedAt" DESC LIMIT 1',
    user.tenantId,
    user.storeId,
    sessionId || null,
    user.id,
  );
  const session = sessions[0];
  if (!session) fail("Session de caisse introuvable.", 404);
  if (session.status === "CLOSED") {
    const saved = (
      await db.$queryRawUnsafe(
        'SELECT "report" FROM "restaurantReportSnapshots" WHERE "tenantId"=$1 AND "storeId"=$2 AND "cashSessionId"=$3',
        user.tenantId,
        user.storeId,
        session.id,
      )
    )[0];
    if (saved) return saved.report;
  }
  const currency = await loadTenantCurrencySettings(db, user.tenantId);
  const convert = (n, code) =>
    convertAmount(n, code, currency.primaryCurrencyCode, currency);
  const open = await db.$queryRawUnsafe(
    'SELECT * FROM "restaurantOrders" WHERE "tenantId"=$1 AND "storeId"=$2 AND "status"=\'UNPAID\' ORDER BY "createdAt"',
    user.tenantId,
    user.storeId,
  );
  const settlements = await db.$queryRawUnsafe(
    'SELECT settlement.*,r."name" FROM "restaurantSettlements" settlement JOIN "restaurantOrders" r ON r."id"=settlement."orderId" WHERE settlement."tenantId"=$1 AND settlement."storeId"=$2 AND settlement."cashSessionId"=$3 AND r."status"<>\'CANCELED\' ORDER BY settlement."createdAt"',
    user.tenantId,
    user.storeId,
    session.id,
  );
  const events = await db.$queryRawUnsafe(
    'SELECT event."action",event."actorId",event."payload",event."createdAt",r."name" FROM "restaurantOrderEvents" event JOIN "restaurantOrders" r ON r."id"=event."orderId" WHERE r."tenantId"=$1 AND r."storeId"=$2 AND event."createdAt">=$3 AND event."createdAt"<=COALESCE($4::timestamptz,NOW()) AND event."action" IN (\'CANCEL\',\'CHANGE\',\'MANAGER_APPROVAL\',\'BILL_VOID\') ORDER BY event."createdAt"',
    user.tenantId,
    user.storeId,
    session.openedAt,
    session.closedAt,
  );
  const losses = await db.$queryRawUnsafe(
    'SELECT * FROM "restaurantWaste" WHERE "tenantId"=$1 AND "storeId"=$2 AND "createdAt">=$3 AND "createdAt"<=COALESCE($4::timestamptz,NOW()) ORDER BY "createdAt"',
    user.tenantId,
    user.storeId,
    session.openedAt,
    session.closedAt,
  );
  const ids = [...new Set(settlements.map((row) => row.orderId))];
  const sold = ids.length
    ? await db.$queryRawUnsafe(
        'SELECT * FROM "restaurantOrders" WHERE "tenantId"=$1 AND "id"=ANY($2::text[])',
        user.tenantId,
        ids,
      )
    : [];
  const allSettlements = ids.length
    ? await db.$queryRawUnsafe(
        'SELECT "id","orderId","cashSessionId","amount","createdAt" FROM "restaurantSettlements" WHERE "tenantId"=$1 AND "orderId"=ANY($2::text[]) ORDER BY "createdAt","id"',
        user.tenantId,
        ids,
      )
    : [];
  const firstSessions = new Map(),
    discounts = new Map();
  let discountCents = 0;
  for (const row of allSettlements) {
    if (!firstSessions.has(row.orderId))
      firstSessions.set(row.orderId, row.cashSessionId);
    const order = sold.find((order) => order.id === row.orderId),
      total = totals(order, convert).total,
      discount = Math.round(Number(order.discountAmount || 0) * 100),
      previous = discounts.get(row.orderId) || 0,
      next = previous + Math.round(Number(row.amount) * 100);
    const share = total
      ? Math.round((discount * Math.min(total, next)) / total) -
        Math.round((discount * Math.min(total, previous)) / total)
      : firstSessions.get(row.orderId) === row.cashSessionId
        ? discount
        : 0;
    if (row.cashSessionId === session.id) discountCents += share;
    discounts.set(row.orderId, next);
  }
  const balances = [];
  for (const order of open) {
    const received = (
      await db.$queryRawUnsafe(
        'SELECT COALESCE(SUM("amount"),0) AS "amount" FROM "restaurantSettlements" WHERE "tenantId"=$1 AND "orderId"=$2',
        user.tenantId,
        order.id,
      )
    )[0].amount;
    balances.push({
      id: order.id,
      name: order.name,
      covers: order.covers,
      total: totals(order, convert).total / 100,
      received: Number(received),
      remaining: Math.max(
        0,
        totals(order, convert).total / 100 - Number(received),
      ),
      createdAt: order.createdAt,
    });
  }
  const byMethod = {};
  for (const row of settlements)
    for (const payment of row.payments) {
      byMethod[payment.method] =
        (byMethod[payment.method] || 0) + Number(payment.amount);
    }
  const result = {
    sessionId: session.id,
    kind: session.status === "CLOSED" ? "FINAL" : "PROVISIONAL",
    generatedAt: session.closedAt || new Date().toISOString(),
    currencyCode: currency.primaryCurrencyCode,
    session,
    openOrders: balances,
    settlements,
    byMethod,
    events,
    losses,
    discountTotal: discountCents / 100,
    giftedItems: sold
      .filter((row) => firstSessions.get(row.id) === session.id)
      .flatMap((row) =>
        row.items
          .filter((item) => item.isGift)
          .map((item) => ({
            table: row.name,
            createdAt: row.createdAt,
            actorId: row.createdById,
            product: item.product,
            quantity: item.quantity,
            reason: item.giftReasonNote,
          })),
      ),
    expectedCash:
      Number(session.openingFloat) +
      Number(session.totalCashSales) +
      Number(session.totalCashIn) -
      Number(session.totalCashOut),
  };
  if (session.status === "CLOSED")
    await db.$executeRawUnsafe(
      'INSERT INTO "restaurantReportSnapshots" ("cashSessionId","tenantId","storeId","report") VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT ("cashSessionId") DO NOTHING',
      session.id,
      user.tenantId,
      user.storeId,
      JSON.stringify(result),
    );
  return result;
};
const assertClose = async (user, session, body, db = prisma) => {
  const orders = await db.$queryRawUnsafe(
    'SELECT "id","name" FROM "restaurantOrders" WHERE "tenantId"=$1 AND "storeId"=$2 AND "status"=\'UNPAID\' AND jsonb_array_length("items")>0',
    user.tenantId,
    session.storeId,
  );
  if (!orders.length) return;
  if (!body.carryOpenOrders)
    throw Object.assign(
      new Error(
        "Des additions sont ouvertes. Réglez-les ou demandez une passation explicite.",
      ),
      { status: 409, openOrders: orders },
    );
  config.requireRight(user, "restaurant.handover");
  const reason = String(body.handoverReason || "").trim();
  if (!reason)
    fail("Le motif de passation des additions est obligatoire.", 400);
  await db.$executeRawUnsafe(
    'INSERT INTO "restaurantShiftEvents" ("id","tenantId","storeId","cashSessionId","actorId","reason","openOrderIds") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)',
    randomUUID(),
    user.tenantId,
    session.storeId,
    session.id,
    user.id,
    reason.slice(0, 300),
    JSON.stringify(orders.map((row) => row.id)),
  );
};
module.exports = { report, assertClose };

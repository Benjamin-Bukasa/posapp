const platform = require("./restaurantConfigurationService");
const stock = require("./restaurantStockService");
const { fingerprint } = require("../utils/restaurantPlatformRules");
const { cashierCategoryWhere } = require("../utils/cashierCategory");
const { randomUUID } = require("node:crypto");
const prisma = require("../config/prisma");
const { loadTenantCurrencySettings } = require("../utils/currencySettings");
const {
  requireRestaurantPermission,
  assertOpenBill,
  resolveMetadata,
} = require("../utils/restaurantOperations");
const { calculateOrderDiscount } = require("../utils/orderDiscount");
const { convertAmount } = require("../utils/currencySettings");
const {
  fail,
  matchesService,
  serviceGroup,
  assertCancelable,
  assertRevision,
  normalizeItems,
  transitionCourse,
  assertPaymentMatches,
} = require("../utils/restaurantOrderRules");
const scope = (user) => {
  if (!user.storeId)
    fail(
      "Rattachez ce compte à une boutique pour gérer le service restaurant.",
      400,
    );
};
const lockedOrder = async (tx, user, id) => {
  scope(user);
  const rows = await tx.$queryRawUnsafe(
    'SELECT * FROM "restaurantOrders" WHERE "id"=$1 AND "tenantId"=$2 AND "storeId"=$3 FOR UPDATE',
    id,
    user.tenantId,
    user.storeId,
  );
  if (!rows[0]) fail("Commande introuvable.", 404);
  await platform.assertOrderCategory(tx, user, rows[0]);
  return rows[0];
};
const assertActor = (user, order, action = "update") =>
  requireRestaurantPermission(user, "restaurant." + action);
const addJob = async (tx, order, destination, payload) => {
  const id = randomUUID();
  await tx.$executeRawUnsafe(
    'INSERT INTO "restaurantPrintJobs" ("id","orderId","destination","payload") VALUES ($1,$2,$3,$4::jsonb)',
    id,
    order.id,
    destination,
    JSON.stringify({
      ...payload,
      name: order.name,
      mode: order.mode,
      tableId: order.tableId,
      covers: order.covers,
      orderId: order.id,
      revision: order.revision,
      createdAt: new Date().toISOString(),
    }),
  );
  return id;
};
const supersedeJobs = async (tx, order, destination, kind = null) =>
  tx.$queryRawUnsafe(
    `UPDATE "restaurantPrintJobs" SET "supersededAt"=NOW() WHERE "orderId"=$1 AND "destination"=$2 AND "printedAt" IS NULL AND "supersededAt" IS NULL AND ("claimToken" IS NULL OR "claimExpiresAt" < NOW()) AND ($3::text IS NULL OR "payload"->>'kind'=$3) RETURNING "id"`,
    order.id,
    destination,
    kind,
  );
const record = async (
  tx,
  user,
  order,
  action,
  extra = {},
  destination = null,
) => {
  const payload = {
    kind: action,
    name: order.name,
    mode: order.mode,
    tableId: order.tableId,
    covers: order.covers,
    status: order.status,
    billState: order.billState,
    discountAmount: Number(order.discountAmount || 0),
    discountReason: order.discountReason || "",
    items: order.items,
    ...extra,
  };
  await tx.$executeRawUnsafe(
    'INSERT INTO "restaurantOrderEvents" ("id","orderId","actorId","action","revision","payload") VALUES ($1,$2,$3,$4,$5,$6::jsonb)',
    randomUUID(),
    order.id,
    user.id,
    action,
    order.revision,
    JSON.stringify(payload),
  );
  if (destination) await addJob(tx, order, destination, payload);
};
const save = async (tx, order) => {
  const rows = await tx.$queryRawUnsafe(
    'UPDATE "restaurantOrders" SET "name"=$1,"mode"=$2,"items"=$3::jsonb,"status"=$4,"revision"="revision"+1,"updatedAt"=NOW(),"tableId"=$6,"covers"=$7,"billState"=$8,"discountAmount"=$9,"discountReason"=$10 WHERE "id"=$5 RETURNING *',
    order.name,
    order.mode,
    JSON.stringify(order.items),
    order.status,
    order.id,
    order.tableId || null,
    order.covers || 0,
    order.billState || "OPEN",
    Number(order.discountAmount || 0),
    order.discountReason || "",
  );
  return rows[0];
};
const catalogFor = async (tx, tenantId, input, category = {}) =>
  tx.product.findMany({
    where: {
      tenantId,
      ...cashierCategoryWhere(category, tenantId),
      id: {
        in: [
          ...new Set(
            (Array.isArray(input) ? input : []).map((item) => item.productId),
          ),
        ],
      },
    },
  });
const financials = async (tx, user, body, items, previous = null) => {
  if (
    items.some((item) => {
      const old = previous?.items.find((old) => old.lineId === item.lineId);
      return item.isGift
        ? !old?.isGift ||
            item.quantity > old.quantity ||
            item.giftReasonNote !== old.giftReasonNote
        : Boolean(old?.isGift);
    })
  )
    requireRestaurantPermission(user, "restaurant.gift");
  const amount = body.discountAmount ?? previous?.discountAmount ?? 0;
  const reason = body.discountReason ?? previous?.discountReason ?? "";
  if (
    Number(amount) !== Number(previous?.discountAmount || 0) ||
    reason !== (previous?.discountReason || "")
  )
    requireRestaurantPermission(user, "restaurant.discount");
  const currency = await loadTenantCurrencySettings(tx, user.tenantId);
  const gross = items.reduce(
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
  const discount = calculateOrderDiscount(gross, amount, reason);
  return {
    discountAmount: discount.discountAmount,
    discountReason: discount.discountReason || "",
  };
};
const create = async (user, body) => {
  scope(user);
  requireRestaurantPermission(user, "restaurant.create");
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      `restaurant-shift:${user.tenantId}:${user.storeId}`,
    );
    // The client ticket ID makes creation safe to retry after a lost response.
    const id = String(body.id || "");
    if (!/^[a-zA-Z0-9-]{8,100}$/.test(id))
      fail("Identifiant de ticket invalide.", 400);
    await tx.$executeRawUnsafe(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      `restaurant:${user.tenantId}:${id}`,
    );
    const existing = await tx.$queryRawUnsafe(
      'SELECT * FROM "restaurantOrders" WHERE "id"=$1 AND "tenantId"=$2 AND "storeId"=$3',
      id,
      user.tenantId,
      user.storeId,
    );
    if (existing[0]) {
      requireRestaurantPermission(user, "restaurant.create");
      await platform.assertOrderCategory(tx, user, existing[0]);
      return existing[0];
    }
    const fields = await resolveMetadata(tx, user, body);
    let items = normalizeItems(
      body.items,
      await catalogFor(tx, user.tenantId, body.items, body),
    );
    items = await platform.applyOptions(tx, user, body, items);
    const categoryId = await platform.assertOrderCategory(tx, user, {
      id,
      items,
    });
    const discount = await financials(tx, user, body, items);
    const first = Math.min(
      ...items.filter((item) => item.course !== "BOISSON").map(serviceGroup),
    );
    items = items.map((item) =>
      serviceGroup(item) === first || item.course === "BOISSON"
        ? { ...item, stage: "SENT" }
        : item,
    );
    const rows = await tx.$queryRawUnsafe(
      'INSERT INTO "restaurantOrders" ("id","tenantId","storeId","createdById","name","mode","items","tableId","covers","discountAmount","discountReason") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11) RETURNING *',
      id,
      user.tenantId,
      user.storeId,
      user.id,
      fields.name,
      fields.mode,
      JSON.stringify(items),
      fields.tableId,
      fields.covers,
      discount.discountAmount,
      discount.discountReason,
    );
    await tx.$executeRawUnsafe(
      'UPDATE "restaurantOrders" SET "categoryId"=$1 WHERE "id"=$2',
      categoryId,
      id,
    );
    const policy = await platform.settings(tx, user);
    await platform.requireApproval(
      tx,
      user,
      rows[0],
      items.some((item) => item.isGift) ? "gift" : "discount",
      { ...body },
      (items.some((item) => item.isGift) && policy.giftApproval) ||
        (Number(discount.discountAmount) >= policy.discountApprovalThreshold &&
          Number(discount.discountAmount) > 0),
    );
    rows[0].categoryId = categoryId;
    await record(tx, user, rows[0], "ORDER", {}, "KITCHEN");
    return rows[0];
  });
};
const mutate = async (user, id, body, action, course) =>
  prisma.$transaction(async (tx) => {
    if (body.commandId && !/^[a-zA-Z0-9-]{8,100}$/.test(body.commandId))
      fail("Identifiant de synchronisation invalide.", 400);
    const order = await lockedOrder(tx, user, id);
    await platform.assertOrderCategory(tx, user, order);
    if (body.commandId) {
      const cached = (
        await tx.$queryRawUnsafe(
          'SELECT * FROM "restaurantCommands" WHERE "tenantId"=$1 AND "id"=$2',
          user.tenantId,
          body.commandId,
        )
      )[0];
      if (cached) {
        if (
          cached.orderId !== id ||
          cached.actorId !== user.id ||
          cached.fingerprint !== fingerprint({ action, course, body })
        )
          fail("Opération de synchronisation différente.");
        return cached.result;
      }
    }
    assertActor(
      user,
      order,
      action === "cancel"
        ? "cancel"
        : ["send", "serve"].includes(action)
          ? "courses"
          : "update",
    );
    assertRevision(order, body.revision);
    let next = { ...order };
    const snapshot = (value) => ({
      name: value.name,
      mode: value.mode,
      tableId: value.tableId,
      covers: value.covers,
      status: value.status,
      billState: value.billState,
      discountAmount: Number(value.discountAmount || 0),
      discountReason: value.discountReason || "",
      items: value.items,
    });
    const extra = { before: snapshot(order) };
    if (action === "update") {
      assertOpenBill(order);
      Object.assign(next, await resolveMetadata(tx, user, body, order));
      next.items = normalizeItems(
        body.items,
        await catalogFor(tx, user.tenantId, body.items, body),
        order.items,
      );
      if (
        order.items.some(
          (old) =>
            !next.items.some(
              (item) =>
                item.lineId === old.lineId &&
                item.productId === old.productId &&
                item.quantity >= old.quantity,
            ),
        )
      )
        requireRestaurantPermission(user, "restaurant.remove_item");
      next.items = await platform.applyOptions(
        tx,
        user,
        body,
        next.items,
        order,
      );
      Object.assign(next, await financials(tx, user, body, next.items, order));
      extra.previousItems = order.items;
    } else if (action === "cancel") {
      assertCancelable(order);
      const reason = String(body.reason || "").trim();
      if (!reason || reason.length > 300)
        fail("Indiquez un motif d’annulation (300 caractères maximum).", 400);
      next.status = "CANCELED";
      extra.reason = reason;
      extra.canceledByName = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || null;
      extra.canceledById = user.id;
      extra.billWasIssued = order.billState === "ISSUED";
    } else {
      if (action === "send")
        extra.releasedLineIds = order.items
          .filter(
            (item) => matchesService(item, course) && item.stage === "WAITING",
          )
          .map((item) => item.lineId);
      if (action === "serve")
        order.items = await stock.consumeLines(
          tx,
          user,
          order,
          order.items,
          (item) => matchesService(item, course) && item.stage !== "WAITING",
        );
      next.items = transitionCourse(order, course, action);
    }
    const policy = await platform.settings(tx, user);
    if (action === "cancel")
      await platform.requireApproval(
        tx,
        user,
        order,
        "cancel",
        body,
        policy.preparedCancelApproval &&
          order.items.some((item) => item.stockConsumedQuantity > 0),
      );
    if (action === "update") {
      if (
        next.items.some(
          (item) =>
            item.isGift &&
            !order.items.some(
              (old) =>
                old.lineId === item.lineId &&
                old.isGift &&
                old.quantity >= item.quantity,
            ),
        )
      )
        await platform.requireApproval(
          tx,
          user,
          order,
          "gift",
          body,
          policy.giftApproval,
        );
      if (Number(next.discountAmount) > Number(order.discountAmount || 0))
        await platform.requireApproval(
          tx,
          user,
          order,
          "discount",
          body,
          Number(next.discountAmount) >= policy.discountApprovalThreshold,
        );
      if (
        order.items.some(
          (old) =>
            (old.stockConsumedQuantity || 0) >
            (next.items.find((item) => item.lineId === old.lineId)?.quantity ||
              0),
        )
      )
        await platform.requireApproval(
          tx,
          user,
          order,
          "remove_item",
          body,
          policy.preparedCancelApproval,
        );
    }
    if (["update", "cancel"].includes(action))
      await stock.recordRemovedPrepared(
        tx,
        user,
        order,
        action === "cancel" ? [] : next.items,
        body.reason || body.wasteReason,
      );
    next = await save(tx, next);
    extra.after = snapshot(next);
    const superseded = await supersedeJobs(tx, next, "KITCHEN");
    if (["update", "cancel"].includes(action))
      await supersedeJobs(tx, next, "CASH", "BILL");
    if (superseded.length && ["send", "serve"].includes(action))
      extra.kind = "STATE";
    const kind = {
      update: "CHANGE",
      cancel: "CANCEL",
      send: "COURSE",
      serve: "SERVED",
    }[action];
    await record(
      tx,
      user,
      next,
      kind,
      { ...extra, ...(course ? { course } : {}) },
      action === "serve" && !superseded.length ? null : "KITCHEN",
    );
    if (body.commandId)
      await tx.$executeRawUnsafe(
        'INSERT INTO "restaurantCommands" ("id","tenantId","storeId","actorId","orderId","fingerprint","result") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)',
        String(body.commandId).slice(0, 100),
        user.tenantId,
        user.storeId,
        user.id,
        id,
        fingerprint({ action, course, body }),
        JSON.stringify(next),
      );
    return next;
  });
const list = async (user, query = {}) => {
  if (!user.storeId) return [];
  const access = await platform.getConfiguration(user);
  if (access.categoryId) query = { ...query, categoryId: access.categoryId };
  if (
    access.allowedCategoryIds.length &&
    query.categoryId &&
    !access.allowedCategoryIds.includes(query.categoryId)
  )
    fail("Activité non autorisée.", 403);
  const result = await prisma.$queryRawUnsafe(
    `SELECT restaurant.*, (SELECT CONCAT_WS(' ',u."firstName",u."lastName") FROM "users" u WHERE u."id"=restaurant."createdById") AS "createdByName", (SELECT COUNT(*)::int FROM "restaurantPrintJobs" job WHERE job."orderId"=restaurant."id" AND job."printedAt" IS NULL AND job."supersededAt" IS NULL) AS "pendingPrints"
    FROM "restaurantOrders" restaurant WHERE "tenantId"=$1 AND "storeId"=$2
    AND (($3::text IS NULL AND $4::text IS NULL) OR NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(restaurant."items") line
      LEFT JOIN "products" product ON product."id"=line->>'productId' AND product."tenantId"=restaurant."tenantId"
      LEFT JOIN "productCategories" category ON category."id"=product."categoryId" AND category."tenantId"=restaurant."tenantId"
      WHERE product."id" IS NULL OR ($3::text IS NOT NULL AND product."categoryId" IS DISTINCT FROM $3) OR ($3::text IS NULL AND $4::text IS NOT NULL AND LOWER(category."name") IS DISTINCT FROM LOWER($4))
    ))
    AND ("status"='UNPAID' OR EXISTS (SELECT 1 FROM "restaurantPrintJobs" job WHERE job."orderId"=restaurant."id" AND job."printedAt" IS NULL AND job."supersededAt" IS NULL)
      OR ("status"='PAID' AND ("tableClosedAt" IS NULL OR $5::boolean) AND EXISTS (SELECT 1 FROM jsonb_array_elements("items") item WHERE item->>'stage'<>'SERVED')))
    ORDER BY "createdAt" ASC`,
    user.tenantId,
    user.storeId,
    String(query.categoryId || "").trim() || null,
    String(query.categoryName || "").trim() || null,
    query.includeClosedService === true,
  );
  const permitted = [];
  for (const order of result) {
    try {
      await platform.assertOrderCategory(prisma, user, order);
      permitted.push(order);
    } catch (error) {
      if (error.status !== 403) throw error;
    }
  }
  return permitted;
};
const bill = async (user, id, body = {}) =>
  prisma.$transaction(async (tx) => {
    const order = await lockedOrder(tx, user, id);
    assertRevision(order, body.revision);
    await platform.assertOrderCategory(tx, user, order);
    if (order.status === "CANCELED") fail("Commande annulée.");
    assertOpenBill(order);
    requireRestaurantPermission(user, "restaurant.bill");
    order.billState = "ISSUED";
    const issued = await save(tx, order);
    await record(tx, user, issued, "BILL_ISSUED");
    await supersedeJobs(tx, issued, "CASH", "BILL");
    await addJob(tx, issued, "CASH", {
      kind: "BILL",
      items: order.items,
      currencySettings: await loadTenantCurrencySettings(tx, user.tenantId),
      discountAmount: Number(order.discountAmount || 0),
      discountReason: order.discountReason,
      covers: order.covers,
    });
    return issued;
  });
const jobs = async (user, id) => {
  scope(user);
  await lockedOrder(prisma, user, id);
  return prisma.$queryRawUnsafe(
    'SELECT job."id",job."destination",job."createdAt" FROM "restaurantPrintJobs" job INNER JOIN "restaurantOrders" restaurant ON restaurant."id"=job."orderId" WHERE restaurant."id"=$1 AND restaurant."tenantId"=$2 AND restaurant."storeId"=$3 AND job."printedAt" IS NULL AND job."supersededAt" IS NULL ORDER BY job."createdAt"',
    id,
    user.tenantId,
    user.storeId,
  );
};
const printAction = async (user, orderId, jobId, action, body = {}) =>
  prisma.$transaction(async (tx) => {
    await lockedOrder(tx, user, orderId);
    const rows = await tx.$queryRawUnsafe(
      'SELECT * FROM "restaurantPrintJobs" WHERE "id"=$1 AND "orderId"=$2 FOR UPDATE',
      jobId,
      orderId,
    );
    const job = rows[0];
    if (!job) fail("Ticket d’impression introuvable.", 404);
    if (job.printedAt || job.supersededAt) return { printed: true };
    if (action === "claim") {
      if (job.claimToken && new Date(job.claimExpiresAt).getTime() > Date.now())
        fail("Ce ticket est déjà en cours d’impression sur un autre poste.");
      const claimToken = randomUUID();
      await tx.$executeRawUnsafe(
        'UPDATE "restaurantPrintJobs" SET "claimToken"=$1,"claimExpiresAt"=NOW()+INTERVAL \'60 seconds\' WHERE "id"=$2',
        claimToken,
        jobId,
      );
      return { ...job, claimToken };
    }
    if (job.claimToken !== body.claimToken || !body.claimToken)
      fail("Autorisation d’impression expirée.");
    if (action === "ack")
      await tx.$executeRawUnsafe(
        'UPDATE "restaurantPrintJobs" SET "printedAt"=NOW(),"claimToken"=NULL,"claimExpiresAt"=NULL WHERE "id"=$1',
        jobId,
      );
    else
      await tx.$executeRawUnsafe(
        'UPDATE "restaurantPrintJobs" SET "claimToken"=NULL,"claimExpiresAt"=NULL WHERE "id"=$1',
        jobId,
      );
    return { success: true };
  });
// Invoked inside the existing sale transaction: edits, cancellations and payments share this row lock.
const lockForPayment = async (
  tx,
  user,
  id,
  revision,
  items,
  discountAmount = 0,
  discountReason = "",
) => {
  const order = await lockedOrder(tx, user, id);
  requireRestaurantPermission(user, "restaurant.pay");
  if (order.billState !== "ISSUED")
    fail("Lancez d abord l addition avant de regler.");
  if (
    Number(discountAmount) !== Number(order.discountAmount || 0) ||
    String(discountReason || "") !== String(order.discountReason || "")
  )
    fail("La reduction ne correspond pas a l addition.");
  assertPaymentMatches(order, revision, items);
  return order;
};
const markPaid = async (tx, user, order, sale, amountReceived) => {
  await tx.$executeRawUnsafe(
    'UPDATE "restaurantOrders" SET "status"=\'PAID\',"paidOrderId"=$1,"revision"="revision"+1,"updatedAt"=NOW() WHERE "id"=$2',
    sale.id,
    order.id,
  );
  const paid = { ...order, status: "PAID", revision: order.revision + 1 };
  await supersedeJobs(tx, paid, "CASH", "BILL");
  await record(tx, user, paid, "PAID", { saleId: sale.id });
  await addJob(tx, paid, "CASH", {
    kind: "RECEIPT",
    items: order.items,
    sale: {
      id: sale.id,
      createdAt: sale.createdAt,
      status: "PAID",
      currencyCode: sale.currencyCode,
      subtotal: sale.subtotal,
      tax: sale.tax,
      total: sale.total,
      discountAmount: sale.discountAmount,
      discountReason: sale.discountReason,
      loyaltyAmount: sale.loyaltyAmount,
      loyaltyPointsUsed: sale.loyaltyPointsUsed,
      store: sale.store ? { name: sale.store.name } : null,
      customer: sale.customer
        ? {
            firstName: sale.customer.firstName,
            lastName: sale.customer.lastName,
            phone: sale.customer.phone,
          }
        : null,
      items: (sale.items || []).map((item) => ({
        quantity: item.quantity,
        isGift: Boolean(item.isGift),
        giftReasonType: item.giftReasonType,
        giftReasonNote: item.giftReasonNote,
        unitPrice: item.unitPrice,
        total: item.total,
        currencyCode: sale.currencyCode,
        product: { name: item.product?.name, sku: item.product?.sku },
      })),
      payments: (sale.payments || []).map((payment) => ({
        method: payment.method,
        amount: payment.amount,
        currencyCode: sale.currencyCode,
      })),
    },
    amountReceived,
  });
};
module.exports = {
  lockedOrder,
  save,
  record,
  addJob,
  supersedeJobs,
  create: require("../utils/restaurantBroadcast")(create),
  mutate: require("../utils/restaurantBroadcast")(mutate),
  list,
  bill: require("../utils/restaurantBroadcast")(bill),
  jobs,
  printAction,
  lockForPayment,
  markPaid,
};

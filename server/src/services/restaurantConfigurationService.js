const prisma = require("../config/prisma");
const bcrypt = require("bcryptjs");
const { randomUUID } = require("node:crypto");
const { hasPermission } = require("../utils/permissionAccess");
const { fail } = require("../utils/restaurantOrderRules");
const {
  fingerprint,
  cents,
  validateOptions,
} = require("../utils/restaurantPlatformRules");
const requireRight = (user, code) => {
  if (!hasPermission(user, code)) fail("Permission requise : " + code, 403);
};
const defaults = {
  discountApprovalThreshold: 20,
  giftApproval: true,
  preparedCancelApproval: true,
  categoryId: null,
  options: {},
};
const settings = async (db, user) => ({
  ...defaults,
  ...(
    await db.$queryRawUnsafe(
      'SELECT "settings" FROM "restaurantConfigurations" WHERE "tenantId"=$1 AND "storeId"=$2',
      user.tenantId,
      user.storeId,
    )
  )[0]?.settings,
});
const allowedCategories = async (db, user) => {
  const row = (
    await db.$queryRawUnsafe(
      'SELECT "categoryIds" FROM "restaurantUserAccess" WHERE "tenantId"=$1 AND "userId"=$2',
      user.tenantId,
      user.id,
    )
  )[0];
  return row?.categoryIds || [];
};
const assertCategory = async (db, user, categoryId) => {
  const categories = await allowedCategories(db, user);
  if (categories.length && !categories.includes(categoryId))
    fail("Cette activité n’est pas affectée à votre compte.", 403);
  const config = await settings(db, user);
  if (config.categoryId && categoryId !== config.categoryId)
    fail("Cette caisse est affectée à une autre activité.", 403);
};
const assertOrderCategory = async (db, user, order) => {
  let categoryId = order.categoryId;
  if (!categoryId && order.items.length) {
    const rows = await db.product.findMany({
      where: {
        tenantId: user.tenantId,
        id: { in: order.items.map((item) => item.productId) },
      },
      select: { categoryId: true },
    });
    const ids = [...new Set(rows.map((row) => row.categoryId))];
    if (ids.length !== 1)
      fail("Rattachez tous les articles à une activité unique.", 400);
    categoryId = ids[0];
  }
  await assertCategory(db, user, categoryId);
  return categoryId;
};
const getConfiguration = async (user) => {
  const config = await settings(prisma, user),
    categories = await allowedCategories(prisma, user);
  const catalog = await prisma.product.findMany({
    where: {
      tenantId: user.tenantId,
      kind: "ARTICLE",
      isActive: true,
      ...(categories.length && !hasPermission(user, "restaurant.configure")
        ? { categoryId: { in: categories } }
        : {}),
    },
    select: { id: true, name: true, categoryId: true },
  });
  return { ...config, allowedCategoryIds: categories, catalog };
};
const saveConfiguration = async (user, body) => {
  requireRight(user, "restaurant.configure");
  if (!user.storeId)
    fail("Choisissez une boutique pour ce compte administrateur.", 400);
  const amount = cents(body.discountApprovalThreshold ?? 20) / 100;
  const options = body.options || {};
  if (typeof options !== "object" || Array.isArray(options))
    fail("Configuration des options invalide.", 400);
  const ids = Object.keys(options);
  if (ids.length > 1000) fail("Trop d’articles configurés.", 400);
  const products = await prisma.product.findMany({
    where: { tenantId: user.tenantId, id: { in: ids }, kind: "ARTICLE" },
    select: { id: true },
  });
  if (products.length !== ids.length) fail("Article hors du tenant.", 400);
  for (const definitions of Object.values(options)) {
    if (!Array.isArray(definitions) || definitions.length > 40)
      fail("Maximum 40 options par article.", 400);
    const seen = new Set();
    for (const option of definitions) {
      if (
        !option ||
        !/^[a-zA-Z0-9_-]{1,60}$/.test(option.id) ||
        seen.has(option.id) ||
        !String(option.label || "").trim()
      )
        fail("Identifiant ou libellé d’option invalide.", 400);
      seen.add(option.id);
      cents(option.price || 0);
      if (
        String(option.label).length > 100 ||
        String(option.instruction || "").length > 200
      )
        fail("Libellé d’option trop long.", 400);
    }
  }
  if (
    body.categoryId &&
    !(await prisma.productCategory.findFirst({
      where: { id: body.categoryId, tenantId: user.tenantId },
    }))
  )
    fail("Catégorie inconnue.", 400);
  const config = {
    discountApprovalThreshold: amount,
    giftApproval: body.giftApproval !== false,
    preparedCancelApproval: body.preparedCancelApproval !== false,
    categoryId: body.categoryId || null,
    options,
  };
  await prisma.$executeRawUnsafe(
    'INSERT INTO "restaurantConfigurations" ("tenantId","storeId","settings") VALUES ($1,$2,$3::jsonb) ON CONFLICT ("tenantId","storeId") DO UPDATE SET "settings"=EXCLUDED."settings","updatedAt"=NOW()',
    user.tenantId,
    user.storeId,
    JSON.stringify(config),
  );
  return config;
};
const users = async (user) => {
  requireRight(user, "restaurant.configure");
  return prisma.$queryRawUnsafe(
    'SELECT u."id",u."firstName",u."lastName",u."role",u."storeId",COALESCE(a."categoryIds",\'[]\'::jsonb) AS "categoryIds",(a."pinHash" IS NOT NULL) AS "hasPin" FROM "users" u LEFT JOIN "restaurantUserAccess" a ON a."userId"=u."id" AND a."tenantId"=u."tenantId" WHERE u."tenantId"=$1 AND u."isActive"=TRUE ORDER BY u."firstName"',
    user.tenantId,
  );
};
const saveAccess = async (user, id, body) => {
  requireRight(user, "restaurant.configure");
  const target = await prisma.user.findFirst({
    where: { id, tenantId: user.tenantId },
    include: { permissions: { include: { permission: true } } },
  });
  if (!target) fail("Utilisateur introuvable.", 404);
  if (!Array.isArray(body.categoryIds)) fail("Catégories invalides.", 400);
  const ids = [...new Set(body.categoryIds)];
  if (!Array.isArray(body.categoryIds) || ids.length > 100)
    fail("Catégories invalides.", 400);
  const count = await prisma.productCategory.count({
    where: { id: { in: ids }, tenantId: user.tenantId },
  });
  if (count !== ids.length) fail("Catégorie hors du tenant.", 400);
  let pinHash = null;
  if (body.pin || body.clearPin) requireRight(user, "restaurant.approve");
  if (body.pin) {
    if (!/^\d{6,12}$/.test(String(body.pin)))
      fail("Le code responsable doit contenir 6 à 12 chiffres.", 400);
    if (!hasPermission(target, "restaurant.approve"))
      fail(
        "Attribuez d’abord la permission de validation responsable à cet utilisateur.",
        400,
      );
    pinHash = await bcrypt.hash(String(body.pin), 12);
  }
  await prisma.$executeRawUnsafe(
    'INSERT INTO "restaurantUserAccess" ("userId","tenantId","categoryIds","pinHash") VALUES ($1,$2,$3::jsonb,$4) ON CONFLICT ("userId") DO UPDATE SET "categoryIds"=EXCLUDED."categoryIds","pinHash"=CASE WHEN $5::boolean THEN NULL ELSE COALESCE(EXCLUDED."pinHash","restaurantUserAccess"."pinHash") END,"updatedAt"=NOW()',
    id,
    user.tenantId,
    JSON.stringify(ids),
    pinHash,
    body.clearPin === true,
  );
  return { success: true };
};
const approve = async (user, body) => {
  if (!user.storeId) fail("Boutique requise.", 400);
  const count = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      "restaurant-pin:" + user.tenantId + ":" + user.id,
    );
    const attempts = await tx.$queryRawUnsafe(
      'SELECT COUNT(*)::int AS "count" FROM "restaurantPinAttempts" WHERE "actorId"=$1 AND "createdAt">NOW()-INTERVAL \'5 minutes\'',
      user.id,
    );
    if (attempts[0].count >= 5) return false;
    await tx.$executeRawUnsafe(
      'INSERT INTO "restaurantPinAttempts" ("actorId") VALUES ($1)',
      user.id,
    );
    return true;
  });
  if (!count) fail("Trop de tentatives. Réessayez dans cinq minutes.", 429);
  const manager = await prisma.user.findFirst({
    where: { id: body.managerId, tenantId: user.tenantId, isActive: true },
    include: { permissions: { include: { permission: true } } },
  });
  const rows = await prisma.$queryRawUnsafe(
    'SELECT "pinHash" FROM "restaurantUserAccess" WHERE "userId"=$1 AND "tenantId"=$2',
    body.managerId || "",
    user.tenantId,
  );
  if (
    !manager ||
    (manager.storeId && manager.storeId !== user.storeId) ||
    !hasPermission(manager, "restaurant.approve") ||
    !rows[0]?.pinHash ||
    !(await bcrypt.compare(String(body.pin || ""), rows[0].pinHash))
  )
    fail("Responsable ou code invalide.", 403);
  if (
    !["discount", "gift", "cancel", "void_bill", "remove_item"].includes(
      body.action,
    ) ||
    !Number.isInteger(body.revision) ||
    !body.orderId
  )
    fail("Opération à valider invalide.", 400);
  await prisma.$executeRawUnsafe(
    'DELETE FROM "restaurantPinAttempts" WHERE "actorId"=$1',
    user.id,
  );
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    'INSERT INTO "restaurantApprovals" ("id","tenantId","storeId","actorId","managerId","orderId","revision","action","fingerprint","expiresAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW()+INTERVAL \'2 minutes\')',
    id,
    user.tenantId,
    user.storeId,
    user.id,
    manager.id,
    body.orderId,
    body.revision,
    body.action,
    fingerprint(body.payload || {}),
  );
  return { approvalToken: id };
};
const requireApproval = async (tx, user, order, action, body, needed) => {
  if (!needed) return;
  if (hasPermission(user, "restaurant.approve")) return;
  const rows = await tx.$queryRawUnsafe(
    'SELECT * FROM "restaurantApprovals" WHERE "id"=$1 AND "tenantId"=$2 AND "storeId"=$3 FOR UPDATE',
    body.approvalTokens?.[action] || body.approvalToken || "",
    user.tenantId,
    user.storeId,
  );
  const approval = rows[0];
  if (
    !approval ||
    approval.usedAt ||
    new Date(approval.expiresAt) <= new Date() ||
    approval.actorId !== user.id ||
    approval.orderId !== order.id ||
    approval.revision !== order.revision ||
    approval.action !== action ||
    approval.fingerprint !== fingerprint(body)
  )
    throw Object.assign(new Error("Validation responsable requise."), {
      status: 403,
      approvalRequired: true,
      action,
      orderId: order.id,
      revision: order.revision,
    });
  const manager = await tx.user.findFirst({
    where: { id: approval.managerId, tenantId: user.tenantId, isActive: true },
    include: { permissions: { include: { permission: true } } },
  });
  if (
    !manager ||
    !hasPermission(manager, "restaurant.approve") ||
    (manager.storeId && manager.storeId !== user.storeId)
  )
    fail("Le responsable n’est plus autorisé à valider cette opération.", 403);
  await tx.$executeRawUnsafe(
    'UPDATE "restaurantApprovals" SET "usedAt"=NOW() WHERE "id"=$1',
    approval.id,
  );
  await tx.$executeRawUnsafe(
    'INSERT INTO "restaurantOrderEvents" ("id","orderId","actorId","action","revision","payload") VALUES ($1,$2,$3,\'MANAGER_APPROVAL\',$4,$5::jsonb)',
    randomUUID(),
    order.id,
    approval.managerId,
    order.revision,
    JSON.stringify({ action, requestedBy: user.id, approvalId: approval.id }),
  );
};
const applyOptions = async (tx, user, body, items, previous) => {
  const config = await settings(tx, user);
  return items.map((item) => {
    const source =
      body.items.find((line) => line.lineId === item.lineId) ||
      body.items.find((line) => line.productId === item.productId);
    const old = previous?.items.find((line) => line.lineId === item.lineId);
    const selected =
      source?.optionIds ?? old?.options?.map((option) => option.id) ?? [];
    const unchanged =
      old &&
      JSON.stringify([...selected].sort()) ===
        JSON.stringify((old.options || []).map((option) => option.id).sort());
    const result = unchanged
      ? { options: old.options || [], supplement: 0 }
      : validateOptions(selected, config.options[item.productId] || []);
    const same =
      old && fingerprint(old.options || []) === fingerprint(result.options);
    return {
      ...item,
      baseUnitPrice: same
        ? (old.baseUnitPrice ?? old.unitPrice)
        : Number(item.unitPrice),
      unitPrice: same
        ? old.unitPrice
        : Number((Number(item.unitPrice) + result.supplement).toFixed(2)),
      options: result.options,
      stockConsumedQuantity: Math.min(
        old?.stockConsumedQuantity || 0,
        item.quantity,
      ),
      stockIngredients: old?.stockIngredients || [],
      note: item.note,
      optionSummary: result.options
        .map(
          (option) =>
            option.label +
            (option.instruction ? " (" + option.instruction + ")" : ""),
        )
        .join(", "),
    };
  });
};
module.exports = {
  allowedCategories,
  settings,
  getConfiguration,
  saveConfiguration,
  users,
  saveAccess,
  approve,
  requireApproval,
  requireRight,
  assertCategory,
  assertOrderCategory,
  applyOptions,
};

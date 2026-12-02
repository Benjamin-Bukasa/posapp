const { randomUUID } = require("node:crypto");
const prisma = require("../config/prisma");
const { hasPermission } = require("./permissionAccess");
const { fail, assertUnpaid } = require("./restaurantOrderRules");
const requireRestaurantPermission = (user, code) => {
  if (!hasPermission(user, code)) fail("Permission requise : " + code, 403);
};
const assertOpenBill = (order) => {
  assertUnpaid(order);
  if (order.paidOrderId)
    fail("Une addition avec un règlement partiel est figée.");
  if (order.billState === "ISSUED")
    fail(
      "Annulez d’abord l’addition lancée avant de modifier ou annuler la commande.",
    );
};
const resolveMetadata = async (tx, user, body, previous = null) => {
  const mode = body.mode || previous?.mode;
  if (!["Sur place", "À emporter", "Livraison"].includes(mode))
    fail("Mode de vente invalide.", 400);
  let tableId = null,
    name = String(body.name || previous?.name || "À emporter")
      .trim()
      .slice(0, 60);
  if (mode === "Sur place") {
    tableId = body.tableId || previous?.tableId;
    if (!tableId)
      fail(
        "Choisissez un numéro de table prédéfini par l’administration.",
        400,
      );
    if (!previous || previous.tableId !== tableId)
      requireRestaurantPermission(user, "restaurant.tables");
    const rows = await tx.$queryRawUnsafe(
      'SELECT * FROM "restaurantTables" WHERE "id"=$1 AND "tenantId"=$2 AND "storeId"=$3 AND "isActive"=TRUE FOR SHARE',
      tableId,
      user.tenantId,
      user.storeId,
    );
    if (!rows[0])
      fail("Table inexistante, inactive ou hors de cette boutique.", 400);
    name =
      previous?.tableId === tableId ? previous.name : `Table ${rows[0].number}`;
    if (body.ticketLabel)
      name =
        `Table ${rows[0].number} · ${String(body.ticketLabel).trim()}`.slice(
          0,
          60,
        );
  } else if (!previous || previous.mode !== mode) {
    requireRestaurantPermission(user, "restaurant.takeaway");
  }
  const covers =
    mode === "Sur place" ? Number(body.covers ?? previous?.covers ?? 0) : 0;
  if (!Number.isInteger(covers) || covers < 0 || covers > 500)
    fail("Nombre de couverts invalide (0 à 500).", 400);
  if (covers !== Number(previous?.covers || 0))
    requireRestaurantPermission(user, "restaurant.covers");
  return { name, mode, tableId, covers };
};
const listTables = async (user, query = {}) => {
  const manage = hasPermission(user, "restaurant.manage_tables");
  const storeId = manage ? query.storeId || null : user.storeId;
  if (!manage && !storeId) return [];
  return prisma.$queryRawUnsafe(
    'SELECT table_config.*, (SELECT COUNT(*)::int FROM "restaurantOrders" o WHERE o."tableId"=table_config."id" AND o."tenantId"=table_config."tenantId" AND o."tableClosedAt" IS NULL AND o."status" IN (\'PAID\',\'CANCELED\')) AS "completedOrdersCount", (SELECT COUNT(*)::int FROM "restaurantOrders" o WHERE o."tableId"=table_config."id" AND o."tenantId"=table_config."tenantId" AND o."tableClosedAt" IS NULL AND o."status"=\'UNPAID\') AS "unpaidOrdersCount", store."name" AS "storeName" FROM "restaurantTables" table_config JOIN "stores" store ON store."id"=table_config."storeId" WHERE table_config."tenantId"=$1 AND ($2::text IS NULL OR table_config."storeId"=$2) AND ($3::boolean OR table_config."isActive"=TRUE) ORDER BY store."name", table_config."number"',
    user.tenantId,
    storeId,
    manage && query.includeInactive === "true",
  );
};
const saveTable = async (user, id, body) => {
  requireRestaurantPermission(user, "restaurant.manage_tables");
  return prisma.$transaction(async (tx) => {
    let previous = null;
    if (id) {
      const rows = await tx.$queryRawUnsafe(
        'SELECT * FROM "restaurantTables" WHERE "id"=$1 AND "tenantId"=$2 FOR UPDATE',
        id,
        user.tenantId,
      );
      previous = rows[0];
      if (!previous) fail("Table introuvable.", 404);
    }
    const number = Number(body.number ?? previous?.number),
      capacity = Number(body.capacity ?? previous?.capacity ?? 4),
      storeId = body.storeId || previous?.storeId;
    if (
      !Number.isInteger(number) ||
      number < 1 ||
      number > 9999 ||
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      capacity > 500
    )
      fail("Numéro ou capacité de table invalide.", 400);
    const store = await tx.store.findFirst({
      where: { id: storeId, tenantId: user.tenantId },
      select: { id: true },
    });
    if (!store) fail("Boutique invalide.", 400);
    const isActive = body.isActive ?? previous?.isActive ?? true;
    if (typeof isActive !== "boolean") fail("État de table invalide.", 400);
    if (
      previous &&
      (number !== previous.number || storeId !== previous.storeId || !isActive)
    ) {
      const orders = await tx.$queryRawUnsafe(
        'SELECT "id" FROM "restaurantOrders" WHERE "tableId"=$1 AND "status"=\'UNPAID\' LIMIT 1',
        id,
      );
      if (orders.length)
        fail(
          "Cette table possède une addition non réglée. Réglez ou transférez ses tickets avant de la modifier.",
        );
    }
    const room = String(body.room ?? previous?.room ?? "Salle")
      .trim()
      .slice(0, 60);
    const positionX = Number(body.positionX ?? previous?.positionX ?? 0),
      positionY = Number(body.positionY ?? previous?.positionY ?? 0);
    if (
      !Number.isInteger(positionX) ||
      positionX < 0 ||
      positionX > 5 ||
      !Number.isInteger(positionY) ||
      positionY < 0 ||
      positionY > 20
    )
      fail("Position de table invalide.", 400);
    const label = String(body.label ?? previous?.label ?? "")
      .trim()
      .slice(0, 80);
    const duplicate = await tx.$queryRawUnsafe(
      'SELECT "id" FROM "restaurantTables" WHERE "tenantId"=$1 AND "storeId"=$2 AND "number"=$3 AND "id"<>$4',
      user.tenantId,
      storeId,
      number,
      id || "",
    );
    if (duplicate.length)
      fail("Ce numéro de table existe déjà dans cette boutique.");
    return (
      await tx.$queryRawUnsafe(
        'INSERT INTO "restaurantTables" ("id","tenantId","storeId","number","label","capacity","isActive","room","positionX","positionY") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT ("id") DO UPDATE SET "storeId"=EXCLUDED."storeId","number"=EXCLUDED."number","label"=EXCLUDED."label","capacity"=EXCLUDED."capacity","isActive"=EXCLUDED."isActive","room"=EXCLUDED."room","positionX"=EXCLUDED."positionX","positionY"=EXCLUDED."positionY" RETURNING *',
        id || randomUUID(),
        user.tenantId,
        storeId,
        number,
        label,
        capacity,
        isActive,
        room,
        positionX,
        positionY,
      )
    )[0];
  });
};
module.exports = {
  requireRestaurantPermission,
  assertOpenBill,
  resolveMetadata,
  listTables,
  saveTable,
};

const fail = (status, message) => Object.assign(new Error(message), {status});
const normalizeExpiryDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw fail(400, 'Date d’expiration invalide (AAAA-MM-JJ).');
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) throw fail(400, 'Date d’expiration invalide.');
  return date;
};
const updateLotExpiryDates = async (prisma, user, body, restricted) => {
  const date = normalizeExpiryDate(body.expiryDate);
  const reason = String(body.reason || '').trim();
  if (!reason || reason.length > 1000) throw fail(400, 'Un motif de correction est obligatoire (1000 caractères maximum).');
  const lots = body.lots;
  if (!Array.isArray(lots) || !lots.length || lots.length > 2000 || lots.some(item => !item || typeof item.id !== 'string' || !Object.hasOwn(item,'expectedExpiryDate'))) throw fail(400, 'Sélectionnez entre 1 et 2000 lots avec leur date actuelle.');
  const ids = lots.map(item => item.id);
  if (new Set(ids).size !== ids.length) throw fail(400, 'La sélection contient des doublons.');
  if (restricted && !user.storeId) throw fail(403, 'Aucune boutique affectée.');
  return prisma.$transaction(async (tx) => {
    const parameters = [user.tenantId, ...ids];
    let scope = '';
    if (restricted) { parameters.push(user.storeId); scope = ` AND "storeId" = $${parameters.length}`; }
    const rows = await tx.$queryRawUnsafe(`SELECT * FROM "inventoryLots" WHERE "tenantId" = $1 AND "id" IN (${ids.map((_,i)=>'$'+(i+2)).join(',')})${scope} ORDER BY "id" FOR UPDATE`, ...parameters);
    if (rows.length !== ids.length) throw fail(404, 'Un ou plusieurs lots sont introuvables ou inaccessibles.');
    for (const row of rows) {
      const expected = lots.find(item => item.id === row.id).expectedExpiryDate;
      const expectedTime = expected == null ? null : new Date(expected).getTime();
      const actualTime = row.expiryDate == null ? null : new Date(row.expiryDate).getTime();
      if (expectedTime !== actualTime) throw fail(409, 'Une date a changé depuis votre sélection. Actualisez la liste.');
      if (row.manufacturedAt && date.toISOString().slice(0,10) < new Date(row.manufacturedAt).toISOString().slice(0,10)) throw fail(400, 'La date d’expiration doit suivre la date de fabrication.');
    }
    let updated = 0;
    for (const row of rows) {
      if (row.expiryDate && new Date(row.expiryDate).getTime() === date.getTime()) continue;
      await tx.$executeRawUnsafe('UPDATE "inventoryLots" SET "expiryDate" = $1, "updatedAt" = NOW() WHERE "id" = $2 AND "tenantId" = $3', date, row.id, user.tenantId);
      await tx.auditLog.create({data:{tenantId:user.tenantId,userId:user.id,action:'INVENTORY_LOT_EXPIRY_UPDATED',entity:'inventoryLot',entityId:row.id,meta:{previousExpiryDate:row.expiryDate ? new Date(row.expiryDate).toISOString() : null,expiryDate:date.toISOString(),reason,productId:row.productId,batchNumber:row.batchNumber,storeId:row.storeId}}});
      updated++;
    }
    return {updated, selected:rows.length, expiryDate:date.toISOString()};
  }, {timeout:60000});
};
module.exports = {normalizeExpiryDate, updateLotExpiryDates};

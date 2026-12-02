const fail=(status,message)=>Object.assign(new Error(message),{status});
async function closeTable(db,user,tableId){
  if(!user.storeId)throw fail(400,'Affectez ce compte à une boutique.');
  return db.$transaction(async(tx)=>{
    const [table]=await tx.$queryRawUnsafe('SELECT * FROM "restaurantTables" WHERE "id"=$1 AND "tenantId"=$2 AND "storeId"=$3 FOR UPDATE',tableId,user.tenantId,user.storeId);
    if(!table)throw fail(404,'Table introuvable dans votre boutique.');
    const orders=await tx.$queryRawUnsafe('SELECT * FROM "restaurantOrders" WHERE "tenantId"=$1 AND "storeId"=$2 AND "tableId"=$3 AND "tableClosedAt" IS NULL ORDER BY "id" FOR UPDATE',user.tenantId,user.storeId,tableId);
    if(orders.some(order=>!['PAID','CANCELED'].includes(order.status)))throw fail(409,'Réglez ou annulez toutes les commandes de cette table avant de la fermer.');
    if(!orders.length)return {id:tableId,closed:0};
    const closedAt=new Date();
    await tx.$executeRawUnsafe('UPDATE "restaurantOrders" SET "tableClosedAt"=$1,"tableClosedById"=$2,"updatedAt"=NOW(),"revision"="revision"+1 WHERE "tenantId"=$3 AND "storeId"=$4 AND "tableId"=$5 AND "tableClosedAt" IS NULL',closedAt,user.id,user.tenantId,user.storeId,tableId);
    await tx.auditLog.create({data:{tenantId:user.tenantId,userId:user.id,action:'RESTAURANT_TABLE_CLOSED',entity:'restaurantTable',entityId:tableId,meta:{number:table.number,closedAt:closedAt.toISOString(),orderIds:orders.map(order=>order.id)}}});
    return {id:tableId,closed:orders.length,closedAt:closedAt.toISOString()};
  });
}
module.exports={closeTable};

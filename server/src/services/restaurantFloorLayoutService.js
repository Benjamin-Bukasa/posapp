const fail = (status, message) => Object.assign(new Error(message), {status});
async function saveFloorLayout(db,user,body) {
  const {storeId,room,tables}=body;
  if(typeof storeId!=='string' || typeof room!=='string' || !room.trim() || room.length>60 || !Array.isArray(tables) || !tables.length || tables.length>126)throw fail(400,'Plan de salle invalide (126 tables maximum par salle).');
  const ids=new Set(),cells=new Set();
  for(const table of tables){
    if(!table || typeof table.id!=='string' || ids.has(table.id) || !Number.isInteger(table.positionX) || table.positionX<0 || table.positionX>5 || !Number.isInteger(table.positionY) || table.positionY<0 || table.positionY>20 || !Number.isInteger(table.expectedPositionX) || !Number.isInteger(table.expectedPositionY))throw fail(400,'Position ou table invalide.');
    const cell=`${table.positionX}:${table.positionY}`;
    if(cells.has(cell))throw fail(400,'Deux tables ne peuvent pas occuper le même emplacement.');
    ids.add(table.id);cells.add(cell);
  }
  return db.$transaction(async(tx)=>{
    const store=await tx.store.findFirst({where:{id:storeId,tenantId:user.tenantId},select:{id:true}});
    if(!store)throw fail(404,'Boutique introuvable.');
    const rows=await tx.$queryRawUnsafe('SELECT * FROM "restaurantTables" WHERE "tenantId"=$1 AND "storeId"=$2 AND COALESCE(NULLIF("room",\'\'),\'Salle\')=$3 AND "isActive"=TRUE ORDER BY "id" FOR UPDATE',user.tenantId,storeId,room.trim());
    if(rows.length!==tables.length || rows.some(row=>!ids.has(row.id)))throw fail(409,'La liste des tables a changé. Actualisez le plan avant de réessayer.');
    for(const row of rows){
      const draft=tables.find(table=>table.id===row.id);
      if((draft.expectedPositionX!==Number(row.positionX||0) || draft.expectedPositionY!==Number(row.positionY||0)))throw fail(409,'Le plan a été modifié par un autre utilisateur. Actualisez la page.');
    }
    for(const table of tables)await tx.$executeRawUnsafe('UPDATE "restaurantTables" SET "positionX"=$1,"positionY"=$2 WHERE "id"=$3 AND "tenantId"=$4',table.positionX,table.positionY,table.id,user.tenantId);
    await tx.auditLog.create({data:{tenantId:user.tenantId,userId:user.id,action:'RESTAURANT_FLOOR_LAYOUT_UPDATED',entity:'restaurantFloor',entityId:storeId,meta:{room:room.trim(),before:rows.map(({id,positionX,positionY})=>({id,positionX,positionY})),after:tables.map(({id,positionX,positionY})=>({id,positionX,positionY}))}}});
    return {updated:tables.length};
  });
}
module.exports={saveFloorLayout};

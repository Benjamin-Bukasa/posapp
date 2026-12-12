const {consumeInventoryLotsFefo}=require('../utils/inventoryLotStore');
const ACTION='SALE_STOCK_ACCOUNTED';
async function consumeSaleStock(tx,user,orderId,storeId,storageZoneId,requirements){
 const consumed=[],missing=[];
 for(const [productId,quantity] of [...requirements.entries()].sort(([a],[b])=>a.localeCompare(b))){
  const lots=await consumeInventoryLotsFefo(tx,{tenantId:user.tenantId,storeId,storageZoneId,productId,quantity,allowPartial:true});
  const actual=lots.reduce((sum,lot)=>sum+Number(lot.consumedQuantity||0),0);
  if(actual>0){
   await tx.inventoryMovement.create({data:{tenantId:user.tenantId,productId,storageZoneId,quantity:actual,movementType:'OUT',sourceType:'DIRECT',sourceId:orderId,createdById:user.id}});
   consumed.push({productId,quantity:actual});
  }
  if(actual<quantity)missing.push({productId,required:quantity,consumed:actual,shortfall:quantity-actual});
 }
 // Mark even stock-free sales so cancellation never reconstructs stock from
 // a recipe that may have been added or changed since the sale.
 await tx.auditLog.create({data:{tenantId:user.tenantId,userId:user.id,action:ACTION,entity:'order',entityId:orderId,meta:{consumed,missing}}});
 return {consumed,missing};
}
async function accountedSaleStock(db,tenantId,orderId,fallback){
 const marker=await db.auditLog.findFirst({where:{tenantId,entity:'order',entityId:orderId,action:ACTION},select:{id:true}});
 if(!marker)return fallback;
 const movements=await db.inventoryMovement.findMany({where:{tenantId,sourceId:orderId,sourceType:'DIRECT',movementType:{in:['OUT','IN']}},select:{productId:true,quantity:true,movementType:true}});
 const requirements=new Map();
 for(const row of movements)requirements.set(row.productId,(requirements.get(row.productId)||0)+Number(row.quantity)*(row.movementType==='OUT'?1:-1));
 return new Map([...requirements].filter(([,quantity])=>quantity>0));
}
function adjustAccountedRequirements(previous,next,actual){
 if(actual===previous)return next;
 const result=new Map();
 for(const id of new Set([...previous.keys(),...next.keys(),...actual.keys()])){
  const quantity=Math.max(0,(actual.get(id)||0)+(next.get(id)||0)-(previous.get(id)||0));
  if(quantity>0)result.set(id,quantity);
 }
 return result;
}
module.exports={consumeSaleStock,accountedSaleStock,adjustAccountedRequirements};

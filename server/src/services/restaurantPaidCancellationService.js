const prisma=require('../config/prisma');
const core=require('./restaurantOrderService');
const config=require('./restaurantConfigurationService');
const {lockOrderTable}=require('./restaurantTableClosureService');
const {hasPermission}=require('../utils/permissionAccess');
const {ensureCashSessionTables,adjustLinkedPaymentCashTotals}=require('../utils/cashSessionStore');
const {ensureOrderAuditTables,recordOrderAudit}=require('../utils/orderAuditStore');
const {emitToStore,emitToTenant}=require('../socket');
const fail=(status,message)=>Object.assign(new Error(message),{status});

async function cancelPaidRestaurantSale(user,saleId,reason){
 if(!hasPermission(user,'sales.cancel'))throw fail(403,'Permission d’annulation de vente requise.');
 const note=String(reason||'').trim();
 if(!note||note.length>300)throw fail(400,'Indiquez un motif d’annulation de 1 à 300 caractères.');
 const sale=await prisma.order.findFirst({where:{id:saleId,tenantId:user.tenantId},include:{items:true,payments:true}});
 if(!sale)throw fail(404,'Vente introuvable.');
 if(user.storeId&&sale.storeId!==user.storeId)throw fail(403,'Cette vente appartient à une autre boutique.');
 if(sale.createdById!==user.id&&!hasPermission(user,'sales.cancel_store'))throw fail(403,'Vous ne pouvez pas annuler la vente d’un autre caissier.');
 const actor={...user,storeId:sale.storeId};
 const [linked]=await prisma.$queryRawUnsafe('SELECT "id" FROM "restaurantOrders" WHERE "paidOrderId"=$1 AND "tenantId"=$2 AND "storeId"=$3',saleId,user.tenantId,sale.storeId);
 if(!linked)throw fail(404,'Addition restaurant introuvable.');
 await ensureCashSessionTables();await ensureOrderAuditTables();
 const result=await prisma.$transaction(async tx=>{
  // Match settlement/closure lock ordering: cash sessions, table, order.
  const sessions=await tx.$queryRawUnsafe('SELECT DISTINCT link."cashSessionId" AS "id" FROM "cashSessionPayments" link JOIN "payements" p ON p."id"=link."paymentId" WHERE p."orderId"=$1 AND p."tenantId"=$2 ORDER BY link."cashSessionId"',saleId,user.tenantId);
  for(const session of sessions)await tx.$queryRawUnsafe('SELECT "id" FROM "cashSessions" WHERE "id"=$1 AND "tenantId"=$2 FOR UPDATE',session.id,user.tenantId);
  await lockOrderTable(tx,actor,linked.id);
  const order=await core.lockedOrder(tx,actor,linked.id);
  await config.assertOrderCategory(tx,actor,order);
  const [lockedSale]=await tx.$queryRawUnsafe('SELECT * FROM "orders" WHERE "id"=$1 AND "tenantId"=$2 FOR UPDATE',saleId,user.tenantId);
  if(!lockedSale||order.paidOrderId!==saleId)throw fail(409,'Le lien de cette addition a changé. Actualisez la liste.');
  if(lockedSale.status==='CANCELED'&&order.status==='CANCELED')return {id:saleId,status:'CANCELED',replayed:true};
  if(lockedSale.status!=='PAID'||order.status!=='PAID')throw fail(409,'Seule une addition entièrement réglée peut être annulée depuis les ventes.');
  const payments=await tx.payment.findMany({where:{tenantId:user.tenantId,orderId:saleId,status:'COMPLETED'},orderBy:{id:'asc'}});
  for(const payment of payments){
   await adjustLinkedPaymentCashTotals(tx,{tenantId:user.tenantId,paymentId:payment.id,previousAmount:Number(payment.amount),previousMethod:payment.method,nextAmount:0,nextMethod:payment.method});
   await tx.payment.update({where:{id:payment.id},data:{status:'FAILED'}});
  }
  await tx.order.update({where:{id:saleId},data:{status:'CANCELED'}});
  const next=await core.save(tx,{...order,status:'CANCELED'});
  await core.supersedeJobs(tx,order,'CASH');
  await core.supersedeJobs(tx,order,'KITCHEN');
  const canceledByName=[user.firstName,user.lastName].filter(Boolean).join(' ')||user.email||'Utilisateur';
  await core.record(tx,actor,next,'CANCEL',{reason:note,canceledById:user.id,canceledByName,billWasIssued:true,wasPaid:true,saleId,payments,stockRestored:false},'KITCHEN');
  await recordOrderAudit(tx,{tenantId:user.tenantId,orderId:saleId,action:'CANCELED',actorUserId:user.id,reason:note,details:{before:{...lockedSale,items:sale.items,payments},after:{status:'CANCELED'},restaurantOrderId:order.id,canceledByName,stockRestored:false,paymentReversal:true,changes:[{field:"status",label:"Statut",before:"PAID",after:"CANCELED"},{field:"paymentStatus",label:"Encaissements",before:"COMPLETED",after:"FAILED"}]}});
  return {id:saleId,status:'CANCELED',restaurantOrderId:order.id};
 },{maxWait:15000,timeout:45000});
 for(const event of ['sale:updated','payment:updated','restaurant:changed','cash:session:movement']){
  emitToTenant(user.tenantId,event,{id:saleId,storeId:sale.storeId,status:'CANCELED'});
  emitToStore(sale.storeId,event,{id:saleId,storeId:sale.storeId,status:'CANCELED'});
 }
 return result;
}
module.exports={cancelPaidRestaurantSale};

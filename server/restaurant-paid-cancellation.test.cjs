const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const filename=path.join(__dirname,'src/services/restaurantPaidCancellationService.js');
const user={id:'cashier',tenantId:'tenant',storeId:'store',firstName:'Alice',lastName:'Caisse'};
function setup({canCancel=true,canCancelStore=false,failAudit=false,paid=true}={}){
 const state={sale:{id:'sale',tenantId:'tenant',storeId:'store',createdById:'cashier',status:paid?'PAID':'DRAFT',total:20,items:[{productId:'dish',quantity:2}],payments:[]},order:{id:'restaurant',tenantId:'tenant',storeId:'store',paidOrderId:'sale',status:paid?'PAID':'UNPAID',revision:5,items:[{lineId:'line',productId:'dish',quantity:2,stockConsumedQuantity:2}],tableId:'table',tableClosedAt:'2026-12-12T10:00:00Z'},payments:[{id:'cash',amount:12,method:'CASH',status:'COMPLETED'},{id:'card',amount:8,method:'CARD',status:'COMPLETED'}],adjustments:[],events:[],audits:[],superseded:[]};
 const db={order:{findFirst:async({where})=>{assert.equal(where.tenantId,'tenant');return {...state.sale,payments:state.payments};}},$queryRawUnsafe:async(sql,...args)=>{assert.equal(args[1],'tenant');return [{id:'restaurant'}];},$transaction:async run=>{
  const work=structuredClone(state);
  const tx={work,$queryRawUnsafe:async(sql,...args)=>{
   if(sql.includes('SELECT DISTINCT')){assert.ok(sql.includes('JOIN "payements" p'));return [{id:'session'}];}
   if(sql.includes('cashSessions')){assert.equal(args[1],'tenant');return [{id:'session'}];}
   if(sql.includes('FROM "orders"')){assert.equal(args[1],'tenant');return [work.sale];}
   throw Error(sql);
  },payment:{findMany:async({where})=>{assert.equal(where.tenantId,'tenant');return work.payments.filter(p=>p.status===where.status);},update:async({where,data})=>Object.assign(work.payments.find(p=>p.id===where.id),data)},order:{update:async({data})=>Object.assign(work.sale,data)}};
  const result=await run(tx);Object.assign(state,work);return result;
 }};
 const stubs={
 '../config/prisma':db,
 './restaurantOrderService':{lockedOrder:async(tx,actor,id)=>{assert.equal(actor.storeId,'store');assert.equal(id,'restaurant');return structuredClone(tx.work.order);},save:async(tx,order)=>{tx.work.order={...order,revision:order.revision+1};return tx.work.order;},supersedeJobs:async(tx,order,destination)=>{assert.equal(order.id,'restaurant');tx.work.superseded.push(destination);},record:async(tx,actor,order,action,payload,destination)=>tx.work.events.push({action,payload,destination})},
 './restaurantConfigurationService':{assertOrderCategory:async(tx,actor,order)=>{assert.equal(order.tenantId,actor.tenantId);}},
 './restaurantTableClosureService':{lockOrderTable:async()=>{}},
 '../utils/permissionAccess':{hasPermission:(actor,permission)=>permission==='sales.cancel'?canCancel:canCancelStore},
 '../utils/cashSessionStore':{ensureCashSessionTables:async()=>{},adjustLinkedPaymentCashTotals:async(tx,data)=>tx.work.adjustments.push(data)},
 '../utils/orderAuditStore':{ensureOrderAuditTables:async()=>{},recordOrderAudit:async(tx,data)=>{if(failAudit)throw Error('audit failure');tx.work.audits.push(data);}},
 '../socket':{emitToTenant(){},emitToStore(){}},
 };
 const module={exports:{}};vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module,exports:module.exports,console,require:name=>{if(!(name in stubs))throw Error(name);return stubs[name];}},{filename});
 return {state,cancel:module.exports.cancelPaidRestaurantSale};
}
test('paid cancellation reverses every mixed payment and preserves sale/order/items/history without restoring stock',async()=>{
 const {state,cancel}=setup();const result=await cancel(user,'sale','Erreur de facturation');
 assert.equal(result.status,'CANCELED');assert.equal(state.sale.status,'CANCELED');assert.equal(state.order.status,'CANCELED');assert.equal(state.sale.items.length,1);assert.equal(state.order.tableClosedAt,'2026-12-12T10:00:00Z');
 assert.equal(state.adjustments.length,2);assert.equal(state.adjustments.reduce((sum,row)=>sum+row.previousAmount,0),20);assert.ok(state.payments.every(p=>p.status==='FAILED'));assert.equal(state.events[0].action,'CANCEL');assert.equal(state.events[0].payload.wasPaid,true);assert.equal(state.events[0].payload.stockRestored,false);assert.equal(state.events[0].payload.canceledByName,'Alice Caisse');assert.equal(state.audits[0].reason,'Erreur de facturation');assert.equal(state.audits[0].details.before.items.length,1);assert.equal(state.superseded.length,2);
});
test('retrying cancellation does not reverse the payments twice',async()=>{
 const {state,cancel}=setup();await cancel(user,'sale','Erreur');const result=await cancel(user,'sale','Erreur');assert.equal(result.replayed,true);assert.equal(state.adjustments.length,2);assert.equal(state.events.length,1);
});
test('audit failure rolls back financial cancellation and preserves history consistency',async()=>{
 const {state,cancel}=setup({failAudit:true});await assert.rejects(cancel(user,'sale','Erreur'),/audit failure/);assert.equal(state.sale.status,'PAID');assert.ok(state.payments.every(p=>p.status==='COMPLETED'));assert.equal(state.adjustments.length,0);assert.equal(state.events.length,0);
});
test('reason and RBAC are mandatory and another store cannot be canceled',async()=>{
 for(const attempt of [()=>setup().cancel(user,'sale',''),()=>setup({canCancel:false}).cancel(user,'sale','Erreur'),()=>setup().cancel({...user,storeId:'foreign'},'sale','Erreur'),()=>setup().cancel({...user,id:'other'},'sale','Erreur')])await assert.rejects(attempt,error=>[400,403].includes(error.status));
});
test('partially paid bills remain protected from the full-paid cancellation route',async()=>{
 const {state,cancel}=setup({paid:false});await assert.rejects(cancel(user,'sale','Erreur'),error=>error.status===409);assert.equal(state.adjustments.length,0);
});

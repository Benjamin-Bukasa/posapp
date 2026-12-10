const test=require('node:test'),assert=require('node:assert/strict');
const mock=(path,exports)=>{const id=require.resolve(path);require.cache[id]={id,filename:id,loaded:true,exports};};
let state;
const user={id:'cashier',tenantId:'tenant',storeId:'store'};
const currency={primaryCurrencyCode:'USD'};
const db={$transaction:async(run)=>{
 const before=structuredClone(state);
 const tx={
  order:{create:async({data})=>{state.sale={id:'sale',...data};return state.sale;},update:async({data})=>Object.assign(state.sale,data)},
  orderItem:{create:async({data})=>({id:'sale-item',...data})},
  payment:{create:async({data})=>{const row={id:'payment-'+state.payments.length,...data};state.payments.push(row);return row;}},
  auditLog:{create:async({data})=>state.audits.push(data)},
  $queryRawUnsafe:async(sql,...args)=>{
   if(sql.startsWith('SELECT "tableId"'))return [{tableId:state.order.tableId}];
   if(sql.includes('FROM "restaurantTables"'))return [{id:'table',number:1}];
   if(sql.includes('FROM "restaurantOrders"')&&sql.includes('"tableClosedAt" IS NULL'))return [state.order,...state.others].filter(order=>!order.tableClosedAt);
   if(sql.startsWith('SELECT * FROM "restaurantSettlements"'))return state.settlements.filter(row=>row.id===args[1]);
   if(sql.startsWith('SELECT "id","actorId"'))return state.settlements;
   if(sql.includes('FROM "cashSessions"'))return [{id:'cash',status:'OPEN'}];
   if(sql.includes('FROM "orders"'))return state.sale?[state.sale]:[];
   throw Error(sql);
  },
  $executeRawUnsafe:async(sql,...args)=>{
   if(sql.startsWith('INSERT INTO "restaurantSettlements"'))state.settlements.push({id:args[0],orderId:args[3],actorId:args[6],amount:args[7],fingerprint:args[8],allocations:JSON.parse(args[9]),payments:JSON.parse(args[10])});
   else if(sql.includes('SET "paidOrderId"'))state.order={...state.order,paidOrderId:args[0],items:JSON.parse(args[1]),status:args[2],billState:'ISSUED',revision:state.order.revision+1};
   else if(sql.includes('SET "tableClosedAt"')){for(const order of [state.order,...state.others]){order.tableClosedAt=args[0].toISOString();order.tableClosedById=args[1];order.revision++;}}
   else throw Error(sql);
   return 1;
  },
 };
 try{return await run(tx);}catch(error){state=before;throw error;}
}};
mock('./src/config/prisma',db);
mock('./src/services/restaurantOrderService',{lockedOrder:async()=>structuredClone(state.order),record:async(_tx,_user,_order,action)=>state.events.push(action),supersedeJobs:async()=>{},addJob:async(_tx,_order,destination,payload)=>state.jobs.push({destination,payload})});
mock('./src/services/restaurantConfigurationService',{requireRight:()=>{},assertOrderCategory:async()=>{}});
mock('./src/services/restaurantStockService',{consumeLines:async(_tx,_user,_order,items)=>items});
mock('./src/utils/currencySettings',{loadTenantCurrencySettings:async()=>currency,convertAmount:amount=>amount});
mock('./src/utils/cashSessionStore',{ensureCashSessionTables:async()=>{},getCurrentCashSession:async()=>({id:'cash'}),linkPaymentToCashSession:async(_tx,payment)=>{state.cash+=payment.amount;}});
mock('./src/utils/inventoryLotStore',{ensureInventoryLotTables:async()=>{}});
mock('./src/utils/orderItemOfferStore',{ensureOrderItemOfferTable:async()=>{},replaceOrderItemOffers:async()=>{}});
const {settle}=require('./src/services/restaurantSettlementService');
const setup=()=>{state={order:{id:'order',tenantId:'tenant',storeId:'store',tableId:'table',name:'Table 1',status:'UNPAID',billState:'OPEN',revision:3,discountAmount:0,items:[{lineId:'line',productId:'dish',product:'Plat',quantity:1,unitPrice:10,currencyCode:'USD',isGift:false}]},others:[],sale:null,payments:[],settlements:[],audits:[],jobs:[],events:[],cash:0};};
const body=(amount=10)=>({intentId:'quick-payment-123',revision:3,quickCheckout:true,payments:[{method:'CASH',amount,tendered:20}]});
test('simple checkout records payment, closes table and queues receipt without any printer connection',async()=>{
 setup();const result=await settle(user,'order',body());assert.equal(result.order.status,'PAID');assert.equal(result.order.billState,'ISSUED');assert.equal(result.tableClosed,true);assert.ok(result.order.tableClosedAt);assert.equal(result.account.remaining,0);assert.equal(state.cash,10);assert.equal(state.sale.status,'PAID');assert.equal(state.payments.length,1);assert.equal(state.jobs[0].destination,'CASH');assert.equal(state.jobs[0].payload.kind,'SETTLEMENT');assert.equal(state.audits[0].action,'RESTAURANT_TABLE_CLOSED');
});
test('replaying an uncertain response does not duplicate payment or closure',async()=>{
 setup();await settle(user,'order',body());const replay=await settle(user,'order',body());assert.equal(replay.replayed,true);assert.equal(replay.tableClosed,true);assert.equal(state.payments.length,1);assert.equal(state.jobs.length,1);assert.equal(state.audits.length,1);
});
test('partial payment keeps table open',async()=>{
 setup();const result=await settle(user,'order',body(4));assert.equal(result.order.status,'UNPAID');assert.equal(result.account.remaining,600);assert.equal(result.tableClosed,false);assert.equal(state.audits.length,0);
});
test('full payment of one split note does not close the other unpaid note',async()=>{
 setup();state.others=[{id:'other-note',status:'UNPAID',revision:1}];const result=await settle(user,'order',body());assert.equal(result.order.status,'PAID');assert.equal(result.tableClosed,false);assert.equal(state.order.tableClosedAt,undefined);assert.equal(state.payments.length,1);
});
test('refused payment keeps original bill editable and writes no sale',async()=>{
 setup();await assert.rejects(settle(user,'order',{...body(),payments:[{method:'CASH',amount:10,tendered:5}]}));assert.equal(state.order.billState,'OPEN');assert.equal(state.sale,null);assert.equal(state.payments.length,0);
});

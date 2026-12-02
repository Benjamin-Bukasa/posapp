const test=require('node:test'),assert=require('node:assert/strict');
const mock=(path,exports)=>{const id=require.resolve(path);require.cache[id]={id,filename:id,loaded:true,exports};};
let order,writes,lossChecks;
const tx={
 $queryRawUnsafe:async(sql,...args)=>{
  if(sql.startsWith('SELECT * FROM "restaurantOrders"'))return [structuredClone(order)];
  if(sql.startsWith('UPDATE "restaurantOrders"')){order={...order,status:args[3],items:JSON.parse(args[2]),revision:order.revision+1};return [structuredClone(order)];}
  if(sql.startsWith('UPDATE "restaurantPrintJobs"'))return [];
  throw Error('Unexpected query: '+sql);
 },
 $executeRawUnsafe:async(sql,...args)=>{writes.push({sql,args});return 1;},
};
mock('./src/config/prisma',{$transaction:async(run)=>run(tx)});
mock('./src/services/restaurantConfigurationService',{assertOrderCategory:async()=>{},settings:async()=>({preparedCancelApproval:true}),requireApproval:async()=>{}});
mock('./src/services/restaurantStockService',{recordRemovedPrepared:async(...args)=>{lossChecks.push(args);}});
const service=require('./src/services/restaurantOrderService');
const user={id:'cashier',tenantId:'tenant',storeId:'store',role:'SUPERADMIN',firstName:'Alice',lastName:'Caisse'};
const setup=()=>{order={id:'command',tenantId:'tenant',storeId:'store',createdById:'cashier',name:'Table 4',mode:'Sur place',status:'UNPAID',revision:3,billState:'ISSUED',items:[{lineId:'line',productId:'dish',product:'Plat',quantity:1,unitPrice:10,stage:'READY',stockConsumedQuantity:1}]};writes=[];lossChecks=[];};
test('backend cancels an issued bill and preserves actor, reason, articles and kitchen cancellation',async()=>{
 setup();const result=await service.mutate(user,order.id,{revision:3,reason:'Commande test'},'cancel');
 assert.equal(result.status,'CANCELED');assert.equal(result.items.length,1);assert.equal(lossChecks.length,1);
 const event=writes.find(entry=>entry.sql.includes('INSERT INTO "restaurantOrderEvents"'));
 assert.equal(event.args[2],'cashier');assert.equal(event.args[3],'CANCEL');
 const payload=JSON.parse(event.args[5]);assert.equal(payload.reason,'Commande test');assert.equal(payload.canceledByName,'Alice Caisse');assert.equal(payload.billWasIssued,true);
 assert.ok(writes.some(entry=>entry.sql.includes('INSERT INTO "restaurantPrintJobs"')&&entry.args[2]==='KITCHEN'));
});
test('backend refuses cancellations after any payment, without writing an event',async()=>{
 setup();order.paidOrderId='partial-payment';
 await assert.rejects(service.mutate(user,order.id,{revision:3,reason:'Test'},'cancel'),/règlement/);
 assert.equal(writes.length,0);
});
test('backend requires a reason and rejects stale revisions',async()=>{
 setup();await assert.rejects(service.mutate(user,order.id,{revision:3,reason:' '},'cancel'),error=>error.status===400);
 await assert.rejects(service.mutate(user,order.id,{revision:2,reason:'Test'},'cancel'),error=>error.status===409);
 assert.equal(writes.length,0);
});

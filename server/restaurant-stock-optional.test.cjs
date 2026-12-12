const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module');
function load(relative,stubs={}){const filename=path.join(__dirname,relative),req=createRequire(filename),module={exports:{}};vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module,exports:module.exports,console,Buffer,require:name=>name in stubs?stubs[name]:req(name)},{filename});return module.exports;}
const lotsService=load('src/utils/inventoryLotStore.js',{'../config/prisma':{},'../socket':{emitToTenant(){}}});
const service=load('src/services/restaurantStockService.js',{'../utils/inventoryLotStore':lotsService});
const user={id:'cashier',tenantId:'tenant',storeId:'store'};
const line=(extra={})=>({lineId:'line',productId:'dish',product:'Plat',quantity:4,...extra});
function database({stock=2,recipe=true,zone=true,foreign=false}={}){
 const state={stock,movements:[],audits:[],calls:0};
 const article={id:'dish',components:recipe?[{componentProductId:'ingredient',quantity:1,componentProduct:{tenantId:foreign?'other':'tenant',kind:'COMPONENT',name:'Ingrédient'}}]:[]};
 const tx={
  storageZone:{findFirst:async({where})=>{assert.equal(where.tenantId,'tenant');assert.equal(where.storeId,'store');return zone?{id:'zone'}:null;}},
  product:{findMany:async({where})=>{assert.equal(where.tenantId,'tenant');assert.equal(where.kind,'ARTICLE');return [article];}},
  inventory:{findFirst:async()=>({id:'inventory',quantity:state.stock}),update:async({data})=>{state.stock=data.quantity;},create:async({data})=>{state.stock=data.quantity;}},
  inventoryMovement:{create:async({data})=>state.movements.push(data)},auditLog:{create:async({data})=>state.audits.push(data)},
  $queryRawUnsafe:async(sql)=>{
   state.calls++;
   if(sql.includes('SUM("quantity")'))return [{quantity:state.stock,totalQuantity:state.stock}];
   if(sql.includes('FROM "inventoryLots"'))return state.stock>0?[{id:'lot',tenantId:'tenant',productId:'ingredient',quantity:state.stock}]:[];
   throw Error(sql);
  },
  $executeRawUnsafe:async(sql)=>{const match=sql.match(/"quantity" = "quantity" - ([0-9.]+)/);if(match)state.stock-=Number(match[1]);return 1;},
 };
 return {tx,state};
}
test('recipe-free restaurant items can be prepared/paid and are not consumed again',async()=>{
 const {tx,state}=database({recipe:false});const items=await service.consumeLines(tx,user,{id:'order'},[line()]);
 assert.equal(items[0].stockConsumedQuantity,4);assert.equal(state.movements.length,0);assert.equal(state.audits[0].meta.missing[0].reason,'NO_RECIPE');
 await service.consumeLines(tx,user,{id:'order'},items);assert.equal(state.audits.length,1);
});
test('restaurant consumes only available stock and logs the shortage without blocking payment',async()=>{
 const {tx,state}=database({stock:2});const items=await service.consumeLines(tx,user,{id:'order'},[line()]);
 assert.equal(state.stock,0);assert.equal(state.movements[0].quantity,2);assert.equal(items[0].stockConsumedQuantity,4);assert.equal(items[0].stockIngredients[0].perUnit,0.5);assert.equal(state.audits[0].meta.missing[0].shortfall,2);
 await service.consumeLines(tx,user,{id:'order'},items);assert.equal(state.movements.length,1);
});
test('zero stock and missing stock zone do not block restaurant preparation',async()=>{
 for(const options of [{stock:0},{zone:false}]){const {tx,state}=database(options);const items=await service.consumeLines(tx,user,{id:'order'},[line()]);assert.equal(items[0].stockConsumedQuantity,4);assert.equal(state.movements.length,0);assert.equal(state.audits.length,1);}
});
test('normal inventory consumers still reject insufficient stock by default',async()=>{
 const {tx,state}=database({stock:2});await assert.rejects(lotsService.consumeInventoryLotsFefo(tx,{tenantId:'tenant',storeId:'store',storageZoneId:'zone',productId:'ingredient',quantity:4}),error=>error.status===400);
 assert.equal(state.stock,2);
});
test('fully available restaurant recipes deduct the actual quantity without a shortage',async()=>{
 const {tx,state}=database({stock:10});const items=await service.consumeLines(tx,user,{id:'order'},[line()]);assert.equal(state.stock,6);assert.equal(state.audits.length,0);assert.equal(items[0].stockIngredients[0].perUnit,1);
});
test('cross-tenant recipe components are rejected',async()=>{
 const {tx,state}=database({foreign:true});await assert.rejects(service.consumeLines(tx,user,{id:'order'},[line()]),error=>error.status===400);assert.equal(state.movements.length,0);
});
test('adding portions preserves actual ingredient consumption across preparation steps',async()=>{
 const {tx,state}=database({stock:2});let items=await service.consumeLines(tx,user,{id:'order'},[line()]);state.stock=10;
 items=await service.consumeLines(tx,user,{id:'order'},[{...items[0],quantity:6}]);assert.equal(state.stock,8);assert.equal(items[0].stockIngredients[0].perUnit,4/6);assert.equal(state.movements.length,2);
});

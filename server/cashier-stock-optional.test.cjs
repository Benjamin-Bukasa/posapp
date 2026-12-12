const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {createRequire}=require('node:module');
function load(file,stubs={},suffix=''){
 const filename=path.join(__dirname,file),req=createRequire(filename),module={exports:{}};
 vm.runInNewContext(fs.readFileSync(filename,'utf8')+suffix,{module,exports:module.exports,Buffer,console,require:name=>Object.hasOwn(stubs,name)?stubs[name]:name.startsWith('../')&&stubs.fallback?stubs.fallback:req(name)},{filename});return module.exports;
}
function database(stock){
 const state={stock,movements:[],audits:[]};
 const tx={inventoryMovement:{create:async({data})=>state.movements.push(data),findMany:async({where})=>{assert.equal(where.tenantId,'tenant');assert.equal(where.sourceId,'sale');return state.movements;}},auditLog:{create:async({data})=>state.audits.push({...data,id:'audit'}),findFirst:async({where})=>{assert.equal(where.tenantId,'tenant');assert.equal(where.entityId,'sale');return state.audits[0]||null;}}};
 const service=load('src/services/cashierStockService.js',{'../utils/inventoryLotStore':{consumeInventoryLotsFefo:async(db,args)=>{assert.equal(args.allowPartial,true);assert.equal(args.tenantId,'tenant');const actual=Math.min(args.quantity,state.stock);state.stock-=actual;return actual?[{consumedQuantity:actual}]:[];}}});
 return {tx,state,service};
}
const user={id:'cashier',tenantId:'tenant'};
test('general cashier sells beyond available stock and records only actual consumption',async()=>{
 const {tx,state,service}=database(2);const result=await service.consumeSaleStock(tx,user,'sale','store','zone',new Map([['ingredient',5]]));
 assert.equal(state.stock,0);assert.equal(state.movements[0].quantity,2);assert.equal(result.missing[0].shortfall,3);
 const actual=await service.accountedSaleStock(tx,'tenant','sale',new Map([['ingredient',5]]));assert.equal(actual.get('ingredient'),2);
});
test('zero-stock and recipe-free sales never restore theoretical stock on cancellation',async()=>{
 for(const requirements of [new Map(),new Map([['ingredient',5]])]){
 const {tx,state,service}=database(0);await service.consumeSaleStock(tx,user,'sale','store','zone',requirements);
 const actual=await service.accountedSaleStock(tx,'tenant','sale',new Map([['ingredient',100]]));assert.equal(actual.size,0);assert.equal(state.movements.length,0);
 }
});
test('legacy sales retain their existing stock restoration path',async()=>{
 const {tx,service}=database(0);const legacy=new Map([['ingredient',5]]);assert.equal(await service.accountedSaleStock(tx,'tenant','sale',legacy),legacy);
});
test('edits do not replenish missing stock or reconsume shortages for unchanged quantities',async()=>{
 const {service}=database(0);const previous=new Map([['ingredient',5]]),actual=new Map([['ingredient',2]]);
 assert.equal(service.adjustAccountedRequirements(previous,new Map([['ingredient',5]]),actual).get('ingredient'),2);
 assert.equal(service.adjustAccountedRequirements(previous,new Map([['ingredient',4]]),actual).get('ingredient'),1);
 assert.equal(service.adjustAccountedRequirements(previous,new Map(),actual).size,0);
});
test('sale pricing includes recipe-free articles without adding stock requirements',async()=>{
 const fallback=new Proxy({convertAmount:value=>Number(value),normalizeCurrencyCode:code=>code||'USD',getCurrencyCodeMap:async()=>new Map([['service','USD']])},{get:(obj,key)=>obj[key]||(()=>{})});
 const controller=load('src/controllers/orderController.js',{'../config/prisma':{product:{findMany:async({where})=>{assert.equal(where.tenantId,'tenant');return [{id:'service',name:'Service',kind:'ARTICLE',isActive:true,unitPrice:15,components:[]}];}}},fallback},'\nmodule.exports.testBuildSale=buildSaleFromItems;');
 const sale=await controller.testBuildSale({tenantId:'tenant',items:[{productId:'service',quantity:2}],currencySettings:{primaryCurrencyCode:'USD'}});
 assert.equal(sale.total,30);assert.equal(sale.orderItems[0].quantity,2);assert.equal(sale.inventoryRequirements.size,0);
});

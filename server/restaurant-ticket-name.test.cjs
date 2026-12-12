const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
function load(file,stubs){const module={exports:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),{module,exports:module.exports,console,require:name=>{if(!(name in stubs))throw Error(name);return stubs[name];}});return module.exports;}
test('printed restaurant business name is persisted per tenant and retained when other clients omit it',async()=>{
 const saved=new Map();
 const store=load('src/utils/receiptSettingsStore.js',{'../config/prisma':{$executeRawUnsafe:async(sql,...args)=>{
  if(sql.includes('INSERT INTO')){assert.equal(args.length,39);assert.ok(sql.includes('$39,CURRENT_TIMESTAMP'));saved.set(args[1],{tenantId:args[1],restaurantBusinessName:args[37],restaurantStoreName:args[38],paperFormat:args[2]});}
 },$queryRawUnsafe:async(sql,tenantId)=>{assert.ok(sql.includes('"restaurantBusinessName"'));return saved.has(tenantId)?[saved.get(tenantId)]:[];}}});
 let result=await store.upsertReceiptSettings({tenantId:'one',settings:{restaurantBusinessName:'Lili Bloom Restaurant',restaurantStoreName:'LILI BLOOM'}});assert.equal(result.restaurantBusinessName,'Lili Bloom Restaurant');
 result=await store.upsertReceiptSettings({tenantId:'one',settings:{paperFormat:'58mm'}});assert.equal(result.restaurantBusinessName,'Lili Bloom Restaurant');assert.equal(result.paperFormat,'58mm');assert.equal(result.restaurantStoreName,'LILI BLOOM');
 assert.equal((await store.getReceiptSettings({tenantId:'other'})).restaurantBusinessName,'');
 result=await store.upsertReceiptSettings({tenantId:'one',settings:{restaurantBusinessName:''}});assert.equal(result.restaurantBusinessName,null);
});
test('API trims the display name and validates length without changing the tenant identity',async()=>{
 let saved;const controller=load('src/controllers/receiptSettingsController.js',{'../utils/receiptSettingsStore':{getReceiptSettings:async()=>({}),upsertReceiptSettings:async args=>{saved=args;return args.settings;}}});
 const call=async value=>{let status=200,body;await controller.updateCurrentReceiptSettings({user:{tenantId:'tenant'},body:value},{json:v=>{body=v;},status:v=>{status=v;return {json:v=>{body=v;}};}});return {status,body};};
 assert.equal((await call({restaurantBusinessName:'  Resto Lili  '})).status,200);assert.equal(saved.tenantId,'tenant');assert.equal(saved.settings.restaurantBusinessName,'Resto Lili');
 assert.equal((await call({restaurantBusinessName:'x'.repeat(161)})).status,400);assert.equal((await call({restaurantBusinessName:{name:'invalid'}})).status,400);
 assert.equal((await call({restaurantStoreName:'  LILI BLOOM  '})).status,200);assert.equal(saved.settings.restaurantStoreName,'LILI BLOOM');
 assert.equal((await call({restaurantStoreName:'x'.repeat(161)})).status,400);
 await call({paperFormat:'58mm'});assert.equal(Object.hasOwn(saved.settings,'restaurantBusinessName'),false);assert.equal(Object.hasOwn(saved.settings,'restaurantStoreName'),false);
});

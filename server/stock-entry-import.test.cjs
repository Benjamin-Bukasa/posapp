const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {createRequire}=require('node:module');
const filename=path.resolve(__dirname,'src/controllers/stockEntryController.js'),req=createRequire(filename),xlsx=req('xlsx'),templates=req('../utils/xlsxTemplates');
const user={id:'admin',tenantId:'tenant'};
const row=(extra={})=>({'Type entrée':'DIRECT','Référence':'ENT-1','Boutique':'Boutique','Zone de stockage':'Dépôt','Code composant':'PROD1','Composant':'Savon','Quantité':10,'Unité':'Pièce','Coût unitaire':'2,50','Numéro de lot':'LOT-A','Date de fabrication':'01/12/2026','Date d’expiration':'01/01/2027','Numéro de bon de réception':'BR-1','Note':'Réception',...extra});
function setup({failLot=false,seller=false,canCreateArticle=true}={}){
 const state={entries:[],lots:[],queries:[],articles:[],recipes:[],audits:[]};let current;
 const scope=where=>assert.equal(where.tenantId,'tenant');
 const db={
  store:{findFirst:async({where})=>{scope(where);return where.name.equals==='Boutique'?{id:'store',name:'Boutique'}:null;}},
  storageZone:{findFirst:async({where})=>{scope(where);assert.equal(where.storeId,'store');return where.name.equals==='Dépôt'?{id:'zone',storeId:'store'}:null;}},
  product:{findFirst:async({where})=>{scope(where);assert.equal(where.kind,'COMPONENT');state.queries.push(where);const products=[{id:'one',sku:'PROD1',name:'Savon',saleUnitId:'unit'},{id:'two',sku:'PROD2',name:'Crème',stockUnitId:'unit'}];return products.find(p=>where.sku?p.sku===where.sku.equals:p.name===where.name.equals);}},
  unitOfMeasure:{findFirst:async({where})=>{scope(where);return where.OR.some(q=>Object.values(q)[0].equals==='Pièce')?{id:'unit'}:null;}},
  $transaction:async run=>{
   const working={entries:structuredClone(state.entries),lots:structuredClone(state.lots),articles:structuredClone(state.articles),recipes:structuredClone(state.recipes),audits:structuredClone(state.audits)};current=working;
   const tx={
    stockEntry:{create:async({data})=>{const result={...data,id:'entry-'+working.entries.length,items:data.items.create.map((item,index)=>({...item,id:'item-'+index}))};working.entries.push(result);return result;}},
    $queryRawUnsafe:async(sql,...args)=>{if(sql.includes('FOR UPDATE')){assert.equal(args[1],'tenant');return [{id:args[0]}];}return [{lastNumber:working.articles.length}];},
    $executeRawUnsafe:async()=>1,
    product:{findFirst:async({where})=>{
     scope(where);
     if(where.kind==='ARTICLE')return working.articles.find(article=>working.recipes.some(recipe=>recipe.productId===article.id&&recipe.componentProductId===where.components.some.componentProductId));
     return {id:where.id,tenantId:'tenant',kind:'COMPONENT',name:where.id==='one'?'Savon':'Crème',unitPrice:12,currencyCode:'USD',saleUnitId:'unit',isActive:true};
    },create:async({data})=>{const article={id:'article-'+working.articles.length,...data};working.articles.push(article);return article;},update:async()=>{}},
    productComponent:{create:async({data})=>working.recipes.push(data)},auditLog:{create:async({data})=>working.audits.push(data)},
   };
   const result=await run(tx);for(const key of ['entries','lots','articles','recipes','audits'])state[key]=working[key];return result;
  },
 };
 const noop=async()=>{};
 const stubs={hasPermission:()=>canCreateArticle,loadTenantCurrencySettings:async()=>({primaryCurrencyCode:'USD'}),isRestrictedSeller:()=>seller,ensureComponentItems:async({items})=>items,loadApprovalFlow:async()=>({steps:[]}),setStockEntryItemLots:async(tx,tenantId,items,sources)=>{if(failLot)throw Error('lot failed');assert.equal(tenantId,'tenant');current.lots.push(sources);},setCurrencyCodes:async(tx,key,ids,currency)=>{assert.equal(currency,'USD');assert.equal(key,'stockEntryItems');}};
 const fallback=new Proxy(stubs,{get:(target,key)=>target[key]||noop});const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module,exports:module.exports,Buffer,console,__dirname:path.dirname(filename),require:name=>name==='../config/prisma'?db:name==='../utils/xlsxTemplates'?templates:name==='../services/componentArticleService'?req(name):name.startsWith('../')?fallback:req(name)},{filename});
 const call=async(rows,sheetName='StockEntries')=>{let body,status=200;await module.exports.importStockEntries({user:{...user,storeId:seller?'store':null},file:{buffer:templates.buildWorkbookBuffer([{name:sheetName,rows}])}},{json:value=>{body=value;},status:code=>{status=code;return {json:value=>{body=value;}};}});return {status,body};};
 return {state,call,controller:module.exports};
}
test('download opens on the data table and contains all stock-entry fields and multiple components',async()=>{
 const {controller}=setup();let buffer;await controller.downloadStockEntryTemplate({}, {setHeader(){},send:value=>{buffer=value;}});const book=xlsx.read(buffer,{type:'buffer'});
 assert.equal(book.SheetNames[0],'StockEntries');const rows=templates.readSheetRows(buffer,'StockEntries');assert.equal(rows.length,2);
 for(const field of ['Faire de ce composant un article','Quantité','Unité','Coût unitaire','Code composant','Composant','Zone de stockage','Numéro de lot','Date de fabrication','Date d’expiration','Numéro de bon de réception','Note'])assert.ok(field in rows[0],field);
});
test('two components in one Excel file become one document with quantities, units, cost and lot metadata',async()=>{
 const {state,call}=setup();const {body}=await call([row(),row({'Code composant':'PROD2','Composant':'Crème','Quantité':3})]);
 assert.equal(body.created,1);assert.equal(body.failed,0);assert.equal(state.entries[0].items.length,2);assert.deepEqual(Array.from(state.entries[0].items,i=>i.quantity),[10,3]);assert.equal(state.entries[0].items[0].unitId,'unit');assert.equal(state.entries[0].items[0].unitCost,2.5);assert.equal(state.entries[0].status,'PENDING');assert.match(state.entries[0].note,/BR-1/);assert.equal(state.lots[0][0].batchNumber,'LOT-A');assert.equal(state.lots[0][0].manufacturedAt,'2026-12-01T00:00:00.000Z');
});
test('different references create separate entries and a missing unit uses the component default',async()=>{
 const {state,call}=setup();const {body}=await call([row({'Unité':''}),row({'Référence':'ENT-2'})]);assert.equal(body.created,2);assert.equal(state.entries[0].items[0].unitId,'unit');
});
test('legacy headings continue to work',async()=>{
 const {call}=setup();const {body}=await call([{reference:'LEGACY',boutique:'Boutique',zone:'Dépôt',produit:'Savon','code produit':'PROD1',qte:4,unite:'Pièce','cout unitaire':1}]);assert.equal(body.created,1);assert.equal(body.failed,0);
});
test('a bad component line blocks its whole document but permits an independent valid reference',async()=>{
 const {state,call}=setup();const {body}=await call([row(),row({'Code composant':'UNKNOWN'}),row({'Référence':'VALID'})]);assert.equal(body.created,1);assert.equal(body.failed,2);assert.equal(state.entries.length,1);
});
test('invalid costs, quantities, dates and mismatched product names are rejected',async()=>{
 for(const changed of [{'Coût unitaire':'abc'},{'Coût unitaire':-1},{'Quantité':1.5},{'Quantité':0},{'Date d’expiration':'31/02/2027'},{'Date d’expiration':'2026-01-01'},{'Composant':'Crème'},{'Unité':'UNKNOWN'},{'Boutique':'Foreign'}]){
  const {state,call}=setup();const {body}=await call([row(changed)]);assert.equal(body.created,0,JSON.stringify(changed));assert.equal(body.failed,1);assert.equal(state.entries.length,0);
 }
});
test('lot persistence failure rolls back the document and its stock lines',async()=>{
 const {state,call}=setup({failLot:true});const {body}=await call([row()]);assert.equal(body.created,0);assert.equal(state.entries.length,0);
});
test('missing data worksheet returns an explicit error instead of an empty successful import',async()=>{
 const {call}=setup();const {status,body}=await call([row()],'Instructions');assert.equal(status,400);assert.match(body.message,/StockEntries/);
});

test('Yes creates one linked article while No and blank keep stock components only',async()=>{
 for(const value of ['Yes','YES','oui','No','no','','non']) {
  const {state,call}=setup();const result=await call([row({'Faire de ce composant un article':value})]);
  assert.equal(result.body.created,1,value);assert.equal(result.body.failed,0,value);
  const count=['yes','oui'].includes(value.toLowerCase())?1:0;
  assert.equal(state.articles.length,count,value);assert.equal(state.recipes.length,count,value);
  if(count){assert.equal(state.articles[0].kind,'ARTICLE');assert.equal(state.recipes[0].componentProductId,'one');assert.equal(state.recipes[0].quantity,1);}
 }
});
test('repeated Yes for the same component across lines and documents never duplicates its article',async()=>{
 const {state,call}=setup();const yes=row({'Faire de ce composant un article':'Yes'});
 const result=await call([yes,{...yes,'Numéro de lot':'SECOND'},{...yes,'Référence':'OTHER'}]);
 assert.equal(result.body.created,2);assert.equal(state.articles.length,1);assert.equal(state.recipes.length,1);
});
test('unknown Yes/No values and insufficient article permissions reject the whole entry',async()=>{
 for(const config of [{value:'maybe',permission:true},{value:'Yes',permission:false}]){
  const {state,call}=setup({canCreateArticle:config.permission});const result=await call([row({'Faire de ce composant un article':config.value}),row()]);
  assert.equal(result.body.created,0);assert.equal(result.body.failed,2);assert.equal(state.articles.length,0);assert.equal(state.entries.length,0);
 }
 const allowed=setup({canCreateArticle:false});assert.equal((await allowed.call([row({'Faire de ce composant un article':'No'})])).body.created,1);
});
test('stock entry failure also rolls back the optional article and its recipe',async()=>{
 const {state,call}=setup({failLot:true});const result=await call([row({'Faire de ce composant un article':'Yes'})]);
 assert.equal(result.body.created,0);assert.equal(state.articles.length,0);assert.equal(state.recipes.length,0);assert.equal(state.entries.length,0);
});

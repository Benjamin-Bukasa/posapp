const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {createRequire}=require('node:module');
const filename=path.resolve(__dirname,'src/controllers/productController.js');
const realRequire=createRequire(filename);
function setup(){
 const products=[{id:'article',tenantId:'tenant',kind:'ARTICLE',isActive:true,name:'Plat',currencyCode:'USD'},{id:'without',tenantId:'tenant',kind:'ARTICLE',isActive:true,name:'Vide'},{id:'foreign',tenantId:'other',kind:'ARTICLE',isActive:true,name:'Autre'}];
 let recipes=[{tenantId:'tenant',productId:'article'},{tenantId:'other',productId:'foreign'}];
 const queries=[];
 const matches=(p,w)=>p.tenantId===w.tenantId&&(!w.kind||p.kind===w.kind)&&(!w.components||recipes.some(r=>r.productId===p.id&&r.tenantId===w.components.some.tenantId));
 const db={$executeRawUnsafe:async()=>0,$queryRawUnsafe:async()=>[],$transaction:async tasks=>Promise.all(tasks),product:{findFirst:async({where})=>products.find(p=>p.id===where.id&&p.tenantId===where.tenantId),findMany:async({where,skip=0,take})=>{queries.push(where);return products.filter(p=>matches(p,where)).slice(skip,take?skip+take:undefined);},count:async({where})=>products.filter(p=>matches(p,where)).length},productComponent:{deleteMany:async({where})=>{recipes=recipes.filter(r=>r.tenantId!==where.tenantId||r.productId!==where.productId);}}};
 const noop=async()=>{};
 const fallback=new Proxy({FAMILY_KIND:{FAMILY:'FAMILY',SUB_FAMILY:'SUB_FAMILY'},normalizeCurrencyCode:code=>code||'USD',sendExport:(res,rows)=>res.json(rows)},{get:(obj,key)=>obj[key]||noop});
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module,exports:module.exports,__dirname:path.dirname(filename),Buffer,console,require:name=>name==='../config/prisma'?db:name==='../utils/listing'?realRequire(name):name.startsWith('../')?fallback:realRequire(name)},{filename});
 const controller=module.exports;
 const call=async(fn,query={},params={})=>{let body,status=200;await controller[fn]({user:{tenantId:'tenant',id:'admin'},query,params},{json:value=>{body=value;return value;},status:value=>{status=value;return {json:value=>{body=value;}};}});assert.equal(status,200);return body;};
 return {call,queries};
}
test('deleting a technical sheet removes it from the filtered list, preserves its article and respects tenant scope',async()=>{
 const {call}=setup();
 const query={kind:'ARTICLE',includeComponents:'true',hasTechnicalSheet:'true',paginate:'false'};
 assert.deepEqual(Array.from(await call('listProducts',query),r=>r.id),['article']);
 await call('deleteAllProductComponents',{}, {id:'article'});
 assert.equal((await call('listProducts',query)).length,0);
 assert.deepEqual(Array.from(await call('listProducts',{kind:'ARTICLE',paginate:'false'}),r=>r.id),['article','without']);
});
test('technical-sheet pagination uses the same filter for totals and returned rows',async()=>{
 const {call}=setup();const result=await call('listProducts',{kind:'ARTICLE',hasTechnicalSheet:'true',paginate:'true',page:'1',pageSize:'10'});
 assert.equal(result.meta.total,1);assert.deepEqual(Array.from(result.data,r=>r.id),['article']);
});

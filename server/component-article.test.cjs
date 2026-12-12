const test=require('node:test');
const assert=require('node:assert/strict');
const {ensureComponentArticle}=require('./src/services/componentArticleService');
const user={id:'admin',tenantId:'tenant'};
const component={id:'component',tenantId:'tenant',kind:'COMPONENT',name:'Savon',unitPrice:12,currencyCode:'CDF',categoryId:'beauty',familyId:'care',saleUnitId:'unit',stockUnitId:'unit',dosageUnitId:'unit',scanCode:'12345',isActive:true};
function database({existing=null,failRecipe=false}={}){
 const db={state:{component:{...component},articles:[],recipes:[],audits:[],extended:[]},queries:[]};
 db.$transaction=async run=>{
  const state=structuredClone(db.state);
  const tx={
   product:{findFirst:async({where})=>{assert.equal(where.tenantId,user.tenantId);assert.equal(where.kind,'ARTICLE');assert.equal(where.components.some.componentProductId,component.id);return existing||state.articles[0]||null;},update:async({where,data})=>{assert.equal(where.id,component.id);Object.assign(state.component,data);},create:async({data})=>{assert.equal(state.component.scanCode,null);const result={id:'article',...data};state.articles.push(result);return result;}},
   productComponent:{create:async({data})=>{if(failRecipe)throw Error('recipe failure');state.recipes.push(data);}},
   auditLog:{create:async({data})=>state.audits.push(data)},
   $executeRawUnsafe:async(sql,...args)=>{db.queries.push({sql,args});if(sql.startsWith('UPDATE'))state.extended.push(args);return 1;},
   $queryRawUnsafe:async()=>[{lastNumber:29}],
  };
  const result=await run(tx);db.state=state;return result;
 };
 return db;
}
test('editing with article creation copies commercial fields, transfers barcode and links one stock unit',async()=>{
 const db=database();const result=await db.$transaction(tx=>ensureComponentArticle(tx,user,{...component}));
 assert.equal(result.sku,'ART0030');assert.equal(result.scanCode,'12345');assert.equal(db.state.component.scanCode,null);
 for(const key of ['name','unitPrice','currencyCode','categoryId','familyId','saleUnitId','dosageUnitId'])assert.equal(result[key],component[key]);
 assert.equal(db.state.component.kind,'COMPONENT');assert.deepEqual(db.state.recipes[0],{tenantId:'tenant',productId:'article',componentProductId:'component',componentName:'Savon',quantity:1,dosageUnitId:'unit'});
 assert.deepEqual(db.state.extended,[['article','component','tenant']]);assert.equal(db.state.audits.length,1);
});
test('repeated submission reuses the linked article without duplicating recipes',async()=>{
 const db=database();await db.$transaction(tx=>ensureComponentArticle(tx,user,{...component}));await db.$transaction(tx=>ensureComponentArticle(tx,user,{...component}));
 assert.equal(db.state.articles.length,1);assert.equal(db.state.recipes.length,1);assert.equal(db.state.audits.length,1);
});
test('failure linking the recipe rolls back article and barcode transfer',async()=>{
 const db=database({failRecipe:true});await assert.rejects(db.$transaction(tx=>ensureComponentArticle(tx,user,component)),/recipe failure/);
 assert.equal(db.state.component.scanCode,'12345');assert.equal(db.state.articles.length,0);assert.equal(db.state.recipes.length,0);
});
test('another tenant and non-components are rejected before writes',async()=>{
 const db=database();for(const changed of [{tenantId:'foreign'},{kind:'ARTICLE'}])await assert.rejects(db.$transaction(tx=>ensureComponentArticle(tx,user,{...component,...changed})),error=>error.status===400);
 assert.equal(db.queries.length,0);
});

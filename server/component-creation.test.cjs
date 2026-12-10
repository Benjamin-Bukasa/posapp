const test=require('node:test'),assert=require('node:assert/strict');
const {createComponentBundle}=require('./src/services/componentCreationService');
const user={id:'admin',tenantId:'tenant'};
const initial=()=>({products:[],collections:[],families:[],recipes:[],audits:[],extended:[]});
const database=(seed=initial(),failArticle=false)=>{
 const db={state:structuredClone(seed),queries:[]};
 db.$transaction=async(run)=>{
  const state=structuredClone(db.state);
  const tx={
   productCategory:{findFirst:async({where})=>where.id==='category'&&where.tenantId==='tenant'?{id:'category'}:null},
   unitOfMeasure:{findMany:async({where})=>where.id.in.filter(id=>id==='unit').map(id=>({id}))},
   product:{findFirst:async({where})=>state.products.find(p=>p.tenantId===where.tenantId&&p.scanCode===where.scanCode),create:async({data})=>{if(failArticle&&data.kind==='ARTICLE')throw Error('simulated article failure');const row={id:'product-'+state.products.length,...data};state.products.push(row);return row;}},
   productComponent:{create:async({data})=>{state.recipes.push(data);}},auditLog:{create:async({data})=>state.audits.push(data)},
   $queryRawUnsafe:async(sql,...args)=>{
    db.queries.push({sql,args});
    if(sql.includes('FROM "productCollections"'))return state.collections.filter(row=>row.tenantId===args[0]&&row.name.trim().toLowerCase()===args[1].toLowerCase());
    if(sql.includes('FROM "productFamilies"'))return state.families.filter(row=>row.tenantId===args[0]&&row.name.trim().toLowerCase()===args[1].toLowerCase()&&row.kind===args[2]);
    if(sql.includes('lastNumber'))return [{lastNumber:state.products.filter(row=>row.sku?.startsWith(args[0].includes('ART')?'ART':'PROD')).length}];
    if(sql.includes('taxRates'))return args[0]==='tax'?[{id:'tax'}]:[];
    throw Error(sql);
   },
   $executeRawUnsafe:async(sql,...args)=>{
    if(sql.includes('pg_advisory_xact_lock'))return 1;
    if(sql.includes('INSERT INTO "productCollections"'))state.collections.push({id:args[0],tenantId:args[1],name:args[2]});
    else if(sql.includes('INSERT INTO "productFamilies"'))state.families.push({id:args[0],tenantId:args[1],name:args[2],kind:args[3],collectionId:args[4],parentFamilyId:args[5]});
    else if(sql.startsWith('UPDATE "products"'))state.extended.push(args);
    else throw Error(sql);
    return 1;
   },
  };
  const result=await run(tx);db.state=state;return result;
 };return db;
};
const body=()=>({name:'Vernis rouge',unitPrice:12,currencyCode:'USD',categoryId:'category',managementUnitId:'unit',collectionName:'Beauté',familyName:'Ongles',subFamilyName:'Vernis',createArticle:true,scanCode:'SCAN-1'});
test('atomic creation creates classification, stock component and one-to-one sale article',async()=>{
 const db=database();const result=await createComponentBundle(db,user,body());
 assert.equal(db.state.collections.length,1);assert.equal(db.state.families.length,2);assert.equal(db.state.products.length,2);
 assert.equal(result.component.kind,'COMPONENT');assert.equal(result.article.kind,'ARTICLE');
 assert.equal(result.component.scanCode,null);assert.equal(result.article.scanCode,'SCAN-1');assert.equal(result.article.currencyCode,'USD');
 assert.deepEqual(db.state.recipes[0],{tenantId:'tenant',productId:result.article.id,componentProductId:result.component.id,componentName:'Vernis rouge',quantity:1,dosageUnitId:null});
 assert.equal(db.state.audits[0].meta.articleId,result.article.id);
 assert.equal(db.state.families[1].parentFamilyId,db.state.families[0].id);
});
test('unchecked option creates only a stock component and keeps its barcode',async()=>{
 const db=database();const result=await createComponentBundle(db,user,{...body(),createArticle:false});
 assert.equal(result.article,null);assert.equal(db.state.products.length,1);assert.equal(result.component.scanCode,'SCAN-1');assert.equal(db.state.recipes.length,0);
});
const existing=()=>({...initial(),collections:[{id:'collection',tenantId:'tenant',name:'Beauté'}],families:[{id:'family',tenantId:'tenant',name:'Ongles',kind:'FAMILY',collectionId:'collection'},{id:'subfamily',tenantId:'tenant',name:'Vernis',kind:'SUB_FAMILY',parentFamilyId:'family'}]});
test('existing names are reported before creating any component or reference',async()=>{
 const db=database(existing());await assert.rejects(createComponentBundle(db,user,{...body(),familyName:'ongles'}),error=>error.code==='REFERENCE_EXISTS'&&error.existing.length===3&&error.canReuse);
 assert.equal(db.state.products.length,0);assert.equal(db.state.collections.length,1);assert.equal(db.state.families.length,2);
});
test('explicit confirmation reuses existing classification without duplicating it',async()=>{
 const db=database(existing());const result=await createComponentBundle(db,user,{...body(),reuseExistingReferences:true});
 assert.equal(db.state.collections.length,1);assert.equal(db.state.families.length,2);assert.equal(result.component.familyId,'family');assert.equal(db.state.extended[0][2],'subfamily');
});
test('cross-tenant references are never reused',async()=>{
 const data=existing();data.collections.forEach(row=>row.tenantId='other');data.families.forEach(row=>row.tenantId='other');
 const db=database(data);const result=await createComponentBundle(db,user,body());assert.notEqual(result.component.familyId,'family');assert.equal(db.state.collections.length,2);
});
test('a family or subfamily from another parent cannot be silently reassigned',async()=>{
 const data=existing();data.families[0].collectionId='another';const db=database(data);
 await assert.rejects(createComponentBundle(db,user,{...body(),reuseExistingReferences:true}),error=>error.code==='REFERENCE_EXISTS'&&!error.canReuse);
 assert.equal(db.state.products.length,0);
});
test('failure creating the article rolls back the component and new references',async()=>{
 const db=database(initial(),true);await assert.rejects(createComponentBundle(db,user,body()),/simulated/);
 assert.equal(db.state.products.length,0);assert.equal(db.state.families.length,0);assert.equal(db.state.collections.length,0);assert.equal(db.state.recipes.length,0);
});
test('invalid references, prices and hierarchy are rejected without writes',async()=>{
 for(const changed of [{unitPrice:-1},{categoryId:'foreign'},{managementUnitId:'foreign'},{subFamilyName:'Sub',familyName:''},{createArticle:'true'}]){
  const db=database();await assert.rejects(createComponentBundle(db,user,{...body(),...changed}),error=>error.status===400);assert.equal(db.state.products.length,0);
 }
});

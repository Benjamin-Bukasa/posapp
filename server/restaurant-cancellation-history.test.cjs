const test=require('node:test'),assert=require('node:assert/strict');
const dbPath=require.resolve('./src/config/prisma');
const queries=[];
const db={$queryRawUnsafe:async(sql,...args)=>{
 if(sql.includes('restaurantUserAccess'))return [{categoryIds:['restaurant']}];
 queries.push({sql,args});
 return [{id:'canceled',items:[{product:'Plat',quantity:2}],reason:'Erreur de table',canceledById:'cashier',canceledByName:'Alice Caisse',billWasIssued:true,totalCount:2n}];
}};
require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:db};
const {cancellations}=require('./src/services/restaurantCancellationHistoryService');
test('cancellation history preserves actor, reason and items and serializes totals',async()=>{
 const result=await cancellations({id:'u',tenantId:'t',storeId:'s'},{page:2,search:'Alice'});
 assert.equal(result.total,2);assert.equal(result.data[0].reason,'Erreur de table');assert.equal(result.data[0].canceledByName,'Alice Caisse');assert.equal(result.data[0].billWasIssued,true);assert.doesNotThrow(()=>JSON.stringify(result));
 assert.deepEqual(queries[0].args,['t','s','["restaurant"]','%Alice%',20,20]);
 assert.match(queries[0].sql,/restaurant\."status"='CANCELED'/);
});
test('no assigned store returns no history without querying other stores',async()=>{
 const count=queries.length;
 assert.deepEqual(await cancellations({id:'u',tenantId:'t'},{}),{data:[],total:0});assert.equal(queries.length,count);
});

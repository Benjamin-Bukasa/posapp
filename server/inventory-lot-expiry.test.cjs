const test = require('node:test');
const assert = require('node:assert/strict');
const {normalizeExpiryDate, updateLotExpiryDates} = require('./src/services/inventoryLotExpiryService');
const user={id:'admin',tenantId:'tenant-a',storeId:'store-a'};
const lot=(id)=>({id,tenantId:'tenant-a',storeId:'store-a',expiryDate:new Date('2025-01-01'),manufacturedAt:new Date('2024-01-01'),productId:'p',batchNumber:'b'});
const body=(ids)=>({lots:ids.map(id=>({id,expectedExpiryDate:'2025-01-01T00:00:00.000Z'})),expiryDate:'2027-01-01',reason:'Correction de saisie'});
const database=(rows)=>{
 const result={writes:[],audits:[],query:null};
 result.$transaction=async(run)=>{
   const writes=[],audits=[];
   const value=await run({
     $queryRawUnsafe:async(sql,...args)=>{result.query={sql,args};return rows;},
     $executeRawUnsafe:async(...args)=>writes.push(args),
     auditLog:{create:async(data)=>audits.push(data)},
   });
   result.writes.push(...writes);result.audits.push(...audits);return value;
 };return result;
};
test('strict dates reject impossible or malformed dates',()=>{
 for(const value of ['2026-02-30','invalid',null,'2026-1-1'])assert.throws(()=>normalizeExpiryDate(value));
 assert.equal(normalizeExpiryDate('2028-02-29').toISOString(),'2028-02-29T00:00:00.000Z');
});
test('bulk correction is tenant/store scoped, parameterized, and audits each lot without changing quantity',async()=>{
 const db=database([lot('a'),lot('b')]);const result=await updateLotExpiryDates(db,user,body(['a','b']),true);
 assert.equal(result.updated,2);assert.equal(db.audits.length,2);
 assert.deepEqual(db.query.args,['tenant-a','a','b','store-a']);
 assert.match(db.query.sql,/FOR UPDATE/);assert.match(db.query.sql,/"storeId"/);
 assert.equal(db.audits[0].data.meta.reason,'Correction de saisie');
 assert.ok(db.writes.every(([sql])=>!sql.includes('quantity')));
});
test('stale date anywhere in selection prevents every update',async()=>{
 const changed=lot('b');changed.expiryDate=new Date('2026-01-01');const db=database([lot('a'),changed]);
 await assert.rejects(updateLotExpiryDates(db,user,body(['a','b']),false),error=>error.status===409);
 assert.equal(db.writes.length,0);assert.equal(db.audits.length,0);
});
test('missing or foreign lots fail atomically',async()=>{
 const db=database([lot('a')]);
 await assert.rejects(updateLotExpiryDates(db,user,body(['a','foreign']),false),error=>error.status===404);
 assert.equal(db.writes.length,0);
});
test('reject missing reason, duplicate selection and expiry before manufacture',async()=>{
 await assert.rejects(updateLotExpiryDates(database([]),user,{...body(['a']),reason:''},false),error=>error.status===400);
 await assert.rejects(updateLotExpiryDates(database([]),user,body(['a','a']),false),error=>error.status===400);
 const manufactured=lot('a');manufactured.manufacturedAt=new Date('2028-01-01');
 await assert.rejects(updateLotExpiryDates(database([manufactured]),user,body(['a']),false),error=>error.status===400);
});

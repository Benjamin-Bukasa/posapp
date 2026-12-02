const test=require('node:test'),assert=require('node:assert/strict');
const {closeTable}=require('./src/services/restaurantTableClosureService');
const user={id:'cashier',tenantId:'tenant',storeId:'store'};
function database(orders,table={id:'t',number:4}){
 const db={writes:[],audits:[],queries:[]};
 db.$transaction=async(run)=>{
  const writes=[],audits=[];
  const result=await run({
   $queryRawUnsafe:async(sql,...args)=>{db.queries.push({sql,args});assert.match(sql,/FOR UPDATE/);return sql.includes('restaurantTables')?(table?[table]:[]):orders;},
   $executeRawUnsafe:async(...args)=>writes.push(args),auditLog:{create:async(data)=>audits.push(data)},
  });
  db.writes.push(...writes);db.audits.push(...audits);return result;
 };return db;
}
test('close a paid and canceled table while preserving order status, contents and financial data',async()=>{
 const db=database([{id:'paid',status:'PAID'},{id:'canceled',status:'CANCELED'}]);
 const result=await closeTable(db,user,'t');assert.equal(result.closed,2);assert.equal(db.writes.length,1);
 const [sql,...args]=db.writes[0];assert.match(sql,/"tableClosedAt"/);assert.doesNotMatch(sql,/SET "status"|DELETE|"items"=/);
 assert.deepEqual(args.slice(1),['cashier','tenant','store','t']);assert.deepEqual(db.audits[0].data.meta.orderIds,['paid','canceled']);assert.equal(db.audits[0].data.userId,'cashier');
 assert.deepEqual(db.queries[0].args,['t','tenant','store']);
});
test('unpaid or partially paid table cannot close and writes nothing',async()=>{
 const db=database([{id:'partial',status:'UNPAID',paidOrderId:'sale'},{id:'paid',status:'PAID'}]);
 await assert.rejects(closeTable(db,user,'t'),e=>e.status===409);assert.equal(db.writes.length,0);assert.equal(db.audits.length,0);
});
test('table with only canceled commands may close',async()=>{
 const db=database([{id:'canceled',status:'CANCELED'}]);assert.equal((await closeTable(db,user,'t')).closed,1);
});
test('already closed or unused table is idempotent',async()=>{
 const db=database([]);assert.equal((await closeTable(db,user,'t')).closed,0);assert.equal(db.writes.length,0);
});
test('cross-store and unassigned accounts cannot close tables',async()=>{
 const db=database([],null);await assert.rejects(closeTable(db,user,'foreign'),e=>e.status===404);
 await assert.rejects(closeTable(db,{...user,storeId:null},'t'),e=>e.status===400);assert.equal(db.writes.length,0);
});

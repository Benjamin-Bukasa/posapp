const test=require('node:test'),assert=require('node:assert/strict');
const {saveFloorLayout}=require('./src/services/restaurantFloorLayoutService');
const user={id:'admin',tenantId:'tenant'};
const tables=[{id:'a',positionX:0,positionY:0,expectedPositionX:0,expectedPositionY:0},{id:'b',positionX:1,positionY:0,expectedPositionX:1,expectedPositionY:0}];
const body=()=>({storeId:'store',room:'Salle',tables:structuredClone(tables)});
const database=(rows)=>{
 const db={writes:[],audits:[],args:[]};
 db.$transaction=async(run)=>{
   const writes=[],audits=[];
   const value=await run({store:{findFirst:async({where})=>where.tenantId==='tenant'?{id:'store'}:null},
     $queryRawUnsafe:async(sql,...args)=>{db.args=args;assert.match(sql,/FOR UPDATE/);return rows;},
     $executeRawUnsafe:async(...args)=>writes.push(args),auditLog:{create:async(data)=>audits.push(data)}});
   db.writes=writes;db.audits=audits;return value;
 };return db;
};
const saved=()=>tables.map(({id,expectedPositionX,expectedPositionY})=>({id,positionX:expectedPositionX,positionY:expectedPositionY}));
test('room layout saves atomically with tenant scope and audit',async()=>{
 const db=database(saved());const result=await saveFloorLayout(db,user,body());
 assert.equal(result.updated,2);assert.equal(db.writes.length,2);assert.ok(db.writes.every(([sql])=>!sql.includes('updatedAt')));assert.equal(db.audits.length,1);assert.deepEqual(db.args,['tenant','store','Salle']);
});
test('reject overlapping tables and invalid coordinates before writes',async()=>{
 const db=database(saved()),draft=body();draft.tables[1].positionX=0;
 await assert.rejects(saveFloorLayout(db,user,draft),e=>e.status===400);
 draft.tables[1].positionX=6;
 await assert.rejects(saveFloorLayout(db,user,draft),e=>e.status===400);assert.equal(db.writes.length,0);
});
test('changed membership or concurrent edits reject the entire layout',async()=>{
 const db=database(saved().slice(0,1));await assert.rejects(saveFloorLayout(db,user,body()),e=>e.status===409);
 const rows=saved();rows[1].positionX=3;const stale=database(rows);
 await assert.rejects(saveFloorLayout(stale,user,body()),e=>e.status===409);assert.equal(stale.writes.length,0);
});

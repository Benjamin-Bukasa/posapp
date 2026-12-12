const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const {tableRows,filterRows}=require('./src/utils/restaurantShiftTable');
const fixture=()=>({sessionId:'session',currencyCode:'USD',kind:'PROVISIONAL',session:{userId:'cashier'},byMethod:{CASH:6,CARD:4},settlements:[{id:'settlement',name:'Table 1',actorId:'cashier',createdAt:'2026-12-12T12:00:00Z',amount:10,payments:[{method:'CASH',amount:6},{method:'CARD',amount:4}]}],openOrders:[{id:'open',name:'Table 2',createdAt:'2026-12-12T11:00:00Z',covers:2,total:20,received:5,remaining:15}],giftedItems:[{table:'Table 1',product:'Jus',quantity:1,reason:'Anniversaire'}],losses:[{id:'loss',actorId:'chef',createdAt:'2026-12-12T12:30:00Z',productName:'Soupe',quantity:1,reason:'Plat tombé'}],events:[{name:'À emporter',actorId:'cashier',action:'CANCEL',createdAt:'2026-12-12T13:00:00Z',payload:{reason:'Erreur client',canceledByName:'Alice'}}]});
test('service table includes settlements, open balances, gifts, losses and cancellations without double-counting payments',()=>{
 const rows=tableRows(fixture(),{cashier:'Alice',chef:'Bob'});assert.equal(rows.length,6);assert.equal(rows.filter(row=>row.type==='SETTLEMENT').reduce((sum,row)=>sum+row.amount,0),10);assert.equal(rows.find(row=>row.type==='OPEN').amount,15);assert.equal(rows.find(row=>row.type==='GIFT').amount,null);assert.equal(rows.find(row=>row.type==='CANCEL').detail,'Erreur client');
});
test('all filters combine and do not modify a closed report snapshot',()=>{
 const report={...fixture(),kind:'FINAL'},before=JSON.stringify(report);const rows=tableRows(report,{cashier:'Alice',chef:'Bob'});
 const filtered=filterRows(rows,{search:'Table 1',type:'SETTLEMENT',userId:'cashier',method:'CARD',dateFrom:'2026-12-12T00:00:00Z',dateTo:'2026-12-13T00:00:00Z'});
 assert.equal(filtered.length,1);assert.equal(filtered[0].amount,4);assert.equal(JSON.stringify(report),before);
 assert.equal(filterRows(rows,{search:'anniversaire'})[0].type,'GIFT');assert.equal(filterRows(rows,{userId:'chef'})[0].type,'LOSS');
});
test('date filtering is exclusive at the end and does not invent dates for old gift snapshots',()=>{
 const rows=tableRows(fixture());assert.equal(filterRows(rows,{dateTo:'2026-12-12T12:00:00Z'}).length,1);
 assert.throws(()=>filterRows(rows,{dateFrom:'invalid'}),error=>error.status===400);assert.throws(()=>filterRows(rows,{dateFrom:'2026-12-13',dateTo:'2026-12-12'}),error=>error.status===400);
});
function service(){
 const filename=path.join(__dirname,'src/services/restaurantShiftTableService.js'),module={exports:{}},req=createRequire(filename);const checks=[];
 const stubs={'../config/prisma':{$queryRawUnsafe:async(sql,...args)=>{checks.push({sql,args});return [{id:'session',userId:'cashier',status:'OPEN'}];},user:{findMany:async({where})=>{assert.equal(where.tenantId,'tenant');return [{id:'cashier',firstName:'Alice'},{id:'chef',firstName:'Bob'}];}}},'./restaurantConfigurationService':{requireRight:(user,permission)=>{assert.equal(permission,'restaurant.reports');if(user.denied)throw Object.assign(Error('Refusé'),{status:403});}},'./restaurantReportService':{report:async(user,id)=>{assert.equal(user.tenantId,'tenant');assert.equal(id,'session');return fixture();}},'../utils/cashSessionStore':{ensureCashSessionTables:async()=>{}}};
 vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module,exports:module.exports,require:name=>stubs[name]||req(name)},{filename});return {...module.exports,checks};
}
test('table pagination never limits exports and respects user/report filters',async()=>{
 const api=service(),user={tenantId:'tenant',storeId:'store'};const result=await api.data(user,'session',{type:'SETTLEMENT',page:2,pageSize:1});assert.equal(result.data.length,1);assert.equal(result.rows.length,2);assert.equal(result.total,2);assert.equal(result.filteredReceived,10);
 const onlyCard=await api.data(user,'session',{method:'CARD',pageSize:1});assert.equal(onlyCard.rows.length,1);assert.equal(onlyCard.rows[0].amount,4);
});
test('session selector is scoped to tenant/store and refuses users without report permission',async()=>{
 const api=service();await api.sessions({tenantId:'tenant',storeId:'store'});assert.deepEqual(Array.from(api.checks[0].args),['tenant','store']);assert.match(api.checks[0].sql,/session\."tenantId"=\$1 AND session\."storeId"=\$2/);
 assert.equal((await api.sessions({tenantId:'tenant'})).length,0);await assert.rejects(api.data({denied:true},'session'),error=>error.status===403);
});
test('Excel and PDF exports contain the filtered rows in the report column order',async()=>{
 const {sendExport}=require('./src/utils/exporter'),xlsx=require('xlsx');const api=service();const result=await api.data({tenantId:'tenant',storeId:'store'},'session',{method:'CARD'});
 for(const format of ['xlsx','pdf']){
  let buffer;const res={locals:{},setHeader(){},send:value=>{buffer=value;}};await sendExport(res,result.rows,'rapport-service-restaurant',format,{columns:api.exportColumns});
  assert.ok(buffer.length>1000);
  if(format==='pdf')assert.equal(buffer.subarray(0,5).toString(),'%PDF-');
  else{const rows=xlsx.utils.sheet_to_json(xlsx.read(buffer,{type:'buffer'}).Sheets.Export);assert.equal(rows.length,1);assert.equal(rows[0].Paiement,'Carte');assert.equal(rows[0].Montant,4);}
 }
});

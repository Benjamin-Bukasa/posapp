const test = require('node:test');
const assert = require('node:assert/strict');
const cache = (name, exports) => { const id = require.resolve(name); require.cache[id] = { id, filename: id, loaded: true, exports }; };
let queries = [];
let exportRequests=[];
const fixture = [
  { id: 'food', tenantId: 'tenant-a', product: { categoryId: 'resto' } },
  { id: 'flowers', tenantId: 'tenant-a', product: { categoryId: 'fleury' } },
  { id: 'other-tenant', tenantId: 'tenant-b', product: { categoryId: 'resto' } },
];
const matching = (where) => fixture.filter((row) => row.tenantId === where.tenantId && (!where.product?.categoryId || row.product.categoryId === where.product.categoryId));
const prisma = {
  inventory: {
    findMany: async (query) => { queries.push(query); return matching(query.where); },
    count: async ({ where }) => matching(where).length,
  },
  $executeRawUnsafe: async () => 0,
  $queryRawUnsafe: async (sql) => { queries.push(sql); return sql.includes('SELECT COUNT(*)') ? [{count:0}] : []; },
  $transaction: async (action) => typeof action === 'function' ? action(prisma) : Promise.all(action),
};
cache('./src/config/prisma', prisma);
cache('./src/socket', { emitToTenant: () => {} });
cache('./src/utils/exporter', { sendExport: (_res, rows,filename,format) => {exportRequests.push({rows,filename,format});return rows;} });
cache('./src/utils/documentCodeStore', { attachDocumentCodes: async (_table, rows) => rows });
const lotStore = require('./src/utils/inventoryLotStore');
lotStore.materializeResidualUntrackedLot = async () => {};
const { listInventory } = require('./src/controllers/inventoryController');
const { listInventorySessions } = require('./src/utils/inventorySessionStore');
const response = { json: (data) => data };

test('stock pagination filters by category before counting and retains the tenant scope', async () => {
  queries = [];
  const data = await listInventory({ user: {tenantId:'tenant-a', role:'SUPERADMIN'}, query: {categoryId:'resto', paginate:'true', page:'1'} }, response);
  assert.deepEqual(data.data.map((row) => row.id), ['food']);
  assert.equal(data.meta.total, 1);
  assert.deepEqual(queries[0].where.product, {categoryId:'resto', tenantId:'tenant-a'});
});
test('export and unfiltered requests preserve expected scope', async () => {
  const exported = await listInventory({user:{tenantId:'tenant-a',role:'SUPERADMIN'},query:{categoryId:'fleury',export:'csv'}}, response);
  assert.equal(exported.length,1);
  const all = await listInventory({user:{tenantId:'tenant-a',role:'SUPERADMIN'},query:{}}, response);
  assert.deepEqual(all.map((row) => row.id), ['food','flowers']);
});
test('lot query includes the category and tenant and escapes category input', async () => {
  queries = [];
  await lotStore.listInventoryLots({tenantId:'tenant-a',categoryId:"resto' OR true --"});
  const sql = queries.find((query) => typeof query === 'string' && query.includes('FROM "inventoryLots" lot'));
  assert.ok(sql.includes('lot."tenantId" = \'tenant-a\''));
  assert.ok(sql.includes('product."categoryId" = \'resto\'\' OR true --\''));
});
test('session list and pagination use matching category predicates scoped to the session tenant', async () => {
  queries = [];
  await listInventorySessions({tenantId:'tenant-a',categoryId:'resto',paginate:true});
  const sqlQueries = queries.filter((query) => typeof query === 'string');
  assert.equal(sqlQueries.length,2);
  for (const sql of sqlQueries) {
    assert.ok(sql.includes('EXISTS ('));
    assert.ok(sql.includes('category_product."categoryId" = \'resto\''));
    assert.ok(sql.includes('category_product."tenantId" = session."tenantId"'));
    assert.ok(sql.includes('session."tenantId" = \'tenant-a\''));
  }
});
const sessionStore = require('./src/utils/inventorySessionStore');
sessionStore.getInventorySessionById = async (tenantId) => tenantId === 'tenant-a' ? {id:'session',code:'INV-1'} : null;
sessionStore.getInventorySessionItems = async () => [
  {product:{name:'Burger',categoryId:'resto'},systemQuantity:3},
  {product:{name:'Roses',categoryId:'fleury'},systemQuantity:4},
];
sessionStore.getInventorySessionApprovals = async () => [];
cache('./src/services/approvalNotificationService', {});
const { exportById } = require('./src/controllers/inventorySessionController');
test('a count export contains only the selected category', async () => {
  const rows = await exportById({user:{tenantId:'tenant-a'},params:{id:'session'},query:{categoryId:'resto',export:'xlsx'}},response);
  assert.deepEqual(rows.map((row) => row.produit), ['Burger']);
});

test('Excel and PDF stock exports honor a third activity without mixing tenants',async()=>{
 fixture.push({id:'hammer',tenantId:'tenant-a',product:{categoryId:'hardware'}});
 try{for(const format of ['xlsx','pdf']){
   exportRequests=[];
   const rows=await listInventory({user:{tenantId:'tenant-a',role:'SUPERADMIN'},query:{categoryId:'hardware',export:format}},response);
   assert.deepEqual(rows.map(row=>row.id),['hammer']);assert.equal(exportRequests[0].format,format);
 }}finally{fixture.pop();}
});

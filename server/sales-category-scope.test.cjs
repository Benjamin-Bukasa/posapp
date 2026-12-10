const test=require('node:test'),assert=require('node:assert/strict');
const {cashierOrderScope}=require('./src/utils/cashierOrderScope');
const match=(record,filter)=>{
 if(filter===null||typeof filter!=='object')return record===filter;
 if(record==null)return false;
 return Object.entries(filter).every(([key,value])=>{
  if(key==='OR')return value.some(part=>match(record,part));
  if(key==='AND')return value.every(part=>match(record,part));
  if(key==='NOT')return !match(record,value);
  if(key==='is')return match(record,value);
  if(key==='some')return Array.isArray(record)&&record.some(item=>match(item,value));
  if(key==='every')return Array.isArray(record)&&record.every(item=>match(item,value));
  if(key==='equals')return filter.mode==='insensitive'?String(record).toLowerCase()===String(value).toLowerCase():record===value;
  if(key==='mode')return true;
  if(key==='in')return value.includes(record);
  return match(record[key],value);
 });
};
const product=(categoryId,name,tenantId='tenant')=>({tenantId,categoryId,category:categoryId?{tenantId,name}:null});
const restaurant=product('resto','RESTAURANT'),flowers=product('flowers','Fleury'),hardware=product('hardware','Quincaillerie'),uncategorized=product(null,null);
const sale=(id,products)=>({id,items:products.map(product=>({product}))});
const orders=[sale('restaurant',[restaurant]),sale('flowers',[flowers]),sale('hardware',[hardware]),sale('uncategorized',[uncategorized]),sale('mixed',[restaurant,flowers]),sale('empty',[]),sale('foreign',[product('resto','Restaurant','other')])];
test('restaurant sales scope excludes other activities, mixed and empty tickets',()=>{
 assert.deepEqual(orders.filter(order=>match(order,cashierOrderScope({salesChannel:'RESTAURANT'},'tenant'))).map(order=>order.id),['restaurant']);
});
test('general sales scope includes every non-restaurant category and uncategorized sales',()=>{
 assert.deepEqual(orders.filter(order=>match(order,cashierOrderScope({salesChannel:'GENERAL'},'tenant'))).map(order=>order.id),['flowers','hardware','uncategorized']);
});
test('assigned categories remain enforced alongside the application scope',()=>{
 assert.deepEqual(orders.filter(order=>match(order,cashierOrderScope({salesChannel:'GENERAL'},'tenant',['hardware']))).map(order=>order.id),['hardware']);
 assert.equal(orders.some(order=>match(order,cashierOrderScope({salesChannel:'RESTAURANT'},'tenant',['flowers']))),false);
});
test('unscoped admin list keeps existing global behavior',()=>{
 assert.deepEqual(cashierOrderScope({},'tenant'),{});
});

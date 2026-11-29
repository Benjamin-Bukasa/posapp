const test=require('node:test');
const assert=require('node:assert/strict');
const {cashierCategoryWhere}=require('./src/utils/cashierCategory');
test('general cashier excludes Restaurant and keeps uncategorized articles',()=>{
 assert.deepEqual(cashierCategoryWhere({salesChannel:'GENERAL',categoryName:'Restaurant'},'tenant'),{OR:[{categoryId:null},{category:{is:{tenantId:'tenant',NOT:{name:{equals:'Restaurant',mode:'insensitive'}}}}}]});
});
test('restaurant channel enforces Restaurant despite conflicting legacy category',()=>{
 assert.deepEqual(cashierCategoryWhere({salesChannel:'RESTAURANT',categoryId:'flowers'},'tenant'),{category:{is:{tenantId:'tenant',name:{equals:'Restaurant',mode:'insensitive'}}}});
});

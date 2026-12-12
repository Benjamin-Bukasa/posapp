import test from "node:test";
import assert from "node:assert/strict";
import { canCancelRestaurantSale } from "./restaurantSalePermissions.js";
const sale={storeId:"store",createdById:"cashier",status:"PAID"};
test("a cashier can cancel their paid sale only with cancellation permission",()=>{
 assert.equal(canCancelRestaurantSale({id:"cashier",storeId:"store",role:"SELLER",permissions:["sales.cancel"]},sale),true);
 assert.equal(canCancelRestaurantSale({id:"cashier",storeId:"store",role:"SELLER",permissions:["sales.read"]},sale),false);
});
test("store-wide cancellation stays in the assigned store",()=>{
 const user={id:"manager",storeId:"store",permissions:["sales.cancel","sales.cancel_store"]};
 assert.equal(canCancelRestaurantSale(user,sale),true);assert.equal(canCancelRestaurantSale(user,{...sale,storeId:"other"}),false);
});
test("a superadmin without an assigned store can cancel paid sales in the accessible tenant list",()=>{
 assert.equal(canCancelRestaurantSale({id:"admin",role:"SUPERADMIN"},sale),true);
});

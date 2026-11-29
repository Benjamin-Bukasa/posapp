import test from "node:test";
import assert from "node:assert/strict";
import {matchesSalesCategory as resto, salesCategoryQuery as restoQuery} from "./salesCategory.js";
import {matchesSalesCategory as general, salesCategoryQuery as generalQuery} from "../../../front-end/src/utils/salesCategory.js";
const products = [
  {id:"fries",category:"Restaurant"},
  {id:"bouquet",category:"Fleury"},
  {id:"hammer",category:{name:"Quincaillerie"}},
  {id:"other",category:null},
];
test("Restaurant goes only to resto, every other activity goes to front-end",()=>{
  assert.deepEqual(products.filter(resto).map(p=>p.id),["fries"]);
  assert.deepEqual(products.filter(general).map(p=>p.id),["bouquet","hammer","other"]);
  for(const product of products)assert.notEqual(resto(product),general(product));
});
test("classification ignores case and surrounding spaces",()=>{
  assert.equal(resto({category:{name:"  RESTAURANT  "}}),true);
  assert.equal(general({category:"restaurant"}),false);
  assert.equal(general({category:"Fleuristerie"}),true);
});
test("API channel cannot be changed by legacy category environment settings",()=>{
  assert.deepEqual(restoQuery(),{salesChannel:"RESTAURANT",categoryName:"Restaurant"});
  assert.deepEqual(generalQuery(),{salesChannel:"GENERAL"});
});

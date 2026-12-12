import test from "node:test";
import assert from "node:assert/strict";
import {restaurantSlipHtml} from "./restaurantBrowserPrint.js";
import {buildRestaurantSlip} from "./restaurantService.js";
import {buildClosureReceiptHtml,buildClosureEscPosReceipt} from "./closureReceipt.js";
const payload={name:"Table 1",orderId:"order",createdAt:"2026-12-12T12:00:00Z",items:[{product:"Soupe",quantity:1,unitPrice:10,currencyCode:"USD"}],total:10,paid:true,received:10,remaining:0,payments:[]};
const settings={restaurantBusinessName:"Lili Bloom Restaurant"};
test("restaurant name is used on browser invoices, bills and kitchen slips",()=>{
 for(const [destination,kind] of [["CASH","SETTLEMENT"],["CASH","BILL"],["KITCHEN","ORDER"]]){
  const html=restaurantSlipHtml({destination,payload:{...payload,kind}},settings,{businessName:"Old tenant name"});assert.ok(html.includes('class="subtitle">Lili Bloom Restaurant'));assert.ok(!html.includes('Old tenant name'));
 }
 const safe=restaurantSlipHtml({destination:"CASH",payload:{...payload,kind:"BILL"}},{restaurantBusinessName:'<script>alert(1)</script>'});assert.ok(safe.includes('&lt;script&gt;'));assert.ok(!safe.includes('<script>'));
});
test("USB tickets and closure receipts use the same restaurant business name",()=>{
 for(const [destination,kind] of [["CASH","SETTLEMENT"],["CASH","BILL"],["KITCHEN","ORDER"]])assert.match(new TextDecoder().decode(buildRestaurantSlip({destination,payload:{...payload,kind}},settings)),/Lili Bloom Restaurant/);
 const report={businessName:"Old tenant name",storeName:"Boutique"};
 assert.ok(buildClosureReceiptHtml({report,receiptSettings:settings}).includes('Lili Bloom Restaurant'));
 assert.match(new TextDecoder().decode(buildClosureEscPosReceipt({report,receiptSettings:settings})),/Lili Bloom Restaurant/);
});

test("first restaurant ticket line defaults to LILI BLOOM and accepts an admin override",()=>{
 for(const name of ["Lili Bloom GB Boutique","LILI BLOOM GB BOUTIQUE"]){
  const job={destination:"CASH",payload:{...payload,kind:"BILL"}};
  const html=restaurantSlipHtml(job,{}, {storeName:name,businessName:"Entreprise"});assert.ok(html.includes('class="title">LILI BLOOM</div>'));assert.ok(!html.includes(name));
  const bytes=buildRestaurantSlip(job,{}, {storeName:name,businessName:"Entreprise"});assert.match(new TextDecoder().decode(bytes),/LILI BLOOM/);assert.ok(!new TextDecoder().decode(bytes).includes(name));
 }
 const custom=restaurantSlipHtml({destination:"KITCHEN",payload:{...payload,kind:"ORDER"}},{restaurantStoreName:"Ma boutique"},{storeName:"Lili Bloom GB Boutique"});assert.ok(custom.includes('class="title">Ma boutique</div>'));
 const other=restaurantSlipHtml({destination:"CASH",payload:{...payload,kind:"BILL"}},{},{storeName:"Autre boutique"});assert.ok(other.includes('class="title">Autre boutique</div>'));
});

test("legacy saved names and tenant names do not leak the old branding into the ticket preview",()=>{
 const html=restaurantSlipHtml({destination:"CASH",payload:{...payload,kind:"BILL"}},{restaurantStoreName:"LILI BLOOM GB BOUTIQUE",restaurantBusinessName:"Lili Bloom GB Boutique"},{storeName:"Lili Bloom GB Boutique",businessName:"LILI BLOOM GB BOUTIQUE"});
 assert.ok(html.includes('class="title">LILI BLOOM</div>'));assert.ok(html.includes('class="subtitle">LILI BLOOM</div>'));assert.ok(!html.toUpperCase().includes("GB BOUTIQUE"));
});

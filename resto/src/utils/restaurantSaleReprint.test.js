import test from "node:test";
import assert from "node:assert/strict";
import {restaurantSaleReprint} from "./restaurantSaleReprint.js";
import {restaurantSlipHtml} from "./restaurantBrowserPrint.js";
import {buildRestaurantSlip} from "./restaurantService.js";
const sale={id:"sale",status:"PAID",currencyCode:"USD",createdAt:"2026-12-12T12:00:00Z",subtotal:20,total:20,store:{name:"Lili Bloom GB Boutique"},createdBy:{firstName:"Alice",lastName:"Caisse"},items:[{product:{name:"Soupe"},quantity:2,unitPrice:10,total:20}],payments:[{status:"COMPLETED",amount:20,originalAmount:25,originalCurrencyCode:"USD",method:"CASH"}],restaurantOrder:{id:"restaurant",name:"Table 4",mode:"Sur place",covers:3,status:"PAID"}};
test("restaurant reprint retains the original sale, table, covers and cashier and targets CASH only",()=>{
 const before=JSON.stringify(sale);const result=restaurantSaleReprint(sale,{firstName:"Autre"});assert.equal(result.job.destination,"CASH");assert.equal(result.job.payload.sale,sale);assert.equal(result.job.payload.name,"Table 4");assert.equal(result.job.payload.covers,3);assert.equal(result.job.payload.amountReceived,25);assert.equal(result.context.cashierName,"Alice Caisse");assert.equal(JSON.stringify(sale),before);
});
test("browser and USB reprints keep restaurant naming and table details",()=>{
 const {job,context,receiptSettings}=restaurantSaleReprint(sale,{tenantName:"Lili Bloom"},{restaurantStoreName:"LILI BLOOM"});
 const html=restaurantSlipHtml(job,receiptSettings,context);for(const text of ["LILI BLOOM","Table 4","Couverts : 3","Alice Caisse","Soupe"])assert.ok(html.includes(text),text);
 const text=new TextDecoder().decode(buildRestaurantSlip(job,receiptSettings,context));for(const value of ["LILI BLOOM","Table 4","COUVERTS: 3","Alice Caisse"])assert.ok(text.includes(value),value);assert.ok(text.indexOf("LILI BLOOM")<text.indexOf("FACTURE REGLEE"));
});
test("canceled or unpaid restaurant sales cannot be reprinted as paid invoices",()=>{
 for(const status of ["CANCELED","DRAFT"])assert.throws(()=>restaurantSaleReprint({...sale,status},{}));assert.throws(()=>restaurantSaleReprint({...sale,restaurantOrder:{...sale.restaurantOrder,status:"CANCELED"}},{}));
});
test("foreign payment originals are retained without recalculating old change",()=>{
 const result=restaurantSaleReprint({...sale,payments:[{...sale.payments[0],originalCurrencyCode:"CDF",originalAmount:60000}]},{});assert.equal(result.job.payload.sale.payments[0].originalAmount,60000);assert.equal(result.receiptSettings.showChange,false);
});

test("saved final receipt payload is reused with its original options, amounts and cash change",()=>{
 const receiptPayload={kind:"SETTLEMENT",paid:true,name:"Table 4",total:20,received:20,remaining:0,items:[{product:"Soupe",quantity:2,options:[{label:"Sans sel"}]}],payments:[{method:"CASH",amount:20,tendered:25,change:5}]};
 const result=restaurantSaleReprint({...sale,restaurantOrder:{...sale.restaurantOrder,receiptPayload}},{},{});assert.equal(result.job.payload,receiptPayload);assert.equal(result.job.payload.payments[0].change,5);assert.equal(result.job.payload.items[0].options[0].label,"Sans sel");
});

import test from "node:test";
import assert from "node:assert/strict";
import {restaurantSlipHtml} from "./restaurantBrowserPrint.js";
test("browser kitchen ticket escapes input and hides prices",()=>{
 const html=restaurantSlipHtml({destination:"KITCHEN",payload:{name:"<script>bad</script>",items:[{product:"Soupe",quantity:2,serviceGroup:1,unitPrice:98765,note:"Sans sel"}],total:98765}});
 assert.ok(!html.includes("<script>"));assert.ok(html.includes("&lt;script&gt;"));assert.ok(!html.includes("98765"));assert.ok(html.includes("À suivre 1"));assert.ok(html.includes("Sans sel"));
});
test("browser cashier receipt includes settlement totals",()=>{
 const html=restaurantSlipHtml({destination:"CASH",payload:{kind:"SETTLEMENT",paid:true,total:25,remaining:0,items:[]}});
 assert.ok(html.includes("FACTURE RÉGLÉE"));assert.ok(html.includes("Total</td>"));assert.ok(html.includes("25,00"));assert.ok(html.includes("Reste à payer"));
});

test("restaurant documents reuse cashier layout and configured shop header",()=>{
 const html=restaurantSlipHtml({destination:"CASH",payload:{kind:"BILL",orderId:"abc12345",name:"Table 4",covers:3,items:[{quantity:2,product:"Plat",unitPrice:10,currencyCode:"USD"}],discountAmount:2,discountReason:"Fidélité"}}, {paperFormat:"58mm",headerText:"Adresse boutique",showLogo:true,logoUrl:"/logo.png"}, {storeName:"Mon restaurant",cashierName:"Alice"});
 for(const text of ['width: 58mm','class="receipt"','Mon restaurant','Adresse boutique','Alice','ADDITION NON RÉGLÉE','Couverts : 3','Réduction','Fidélité','18,00','/logo.png']) assert.ok(html.includes(text),text);
 assert.ok(!html.includes('window.print'));
});
test("printed sale receipt shows persisted sale items and prices",()=>{
 const html=restaurantSlipHtml({destination:"CASH",payload:{kind:"RECEIPT",name:"À emporter",sale:{id:"sale",total:12,currencyCode:"USD",items:[{product:{name:"Soupe"},quantity:2,unitPrice:6}],store:{name:"Resto"}}}});
 assert.ok(html.includes('Soupe'));assert.ok(html.includes('12,00'));assert.ok(html.includes('FACTURE RÉGLÉE'));
});

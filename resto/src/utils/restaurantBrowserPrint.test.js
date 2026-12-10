import test from "node:test";
import assert from "node:assert/strict";
import {restaurantSlipHtml} from "./restaurantBrowserPrint.js";
test("browser kitchen ticket escapes input and hides prices",()=>{
 const html=restaurantSlipHtml({destination:"KITCHEN",payload:{name:"<script>bad</script>",items:[{product:"Soupe",quantity:2,serviceGroup:1,unitPrice:98765,note:"Sans sel"}],total:98765}});
 assert.ok(!html.includes("<script>"));assert.ok(html.includes("&lt;script&gt;"));assert.ok(!html.includes("98765"));assert.ok(html.includes("À suivre 1"));assert.ok(html.includes("Sans sel"));
});
test("browser cashier receipt includes settlement totals",()=>{
 const html=restaurantSlipHtml({destination:"CASH",payload:{kind:"SETTLEMENT",paid:true,total:25,remaining:0,items:[]}});
 assert.ok(html.includes("FACTURE RÉGLÉE"));assert.ok(html.includes("Total : 25"));assert.ok(html.includes("Reste : 0"));
});

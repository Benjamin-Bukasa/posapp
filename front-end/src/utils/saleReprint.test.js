import test from "node:test";
import assert from "node:assert/strict";
import {saleReprintOptions} from "./saleReprint.js";
const sale={id:"sale",status:"PAID",currencyCode:"USD",total:20,items:[{quantity:1,unitPrice:20}],store:{name:"Boutique"},createdBy:{firstName:"Alice",lastName:"Caisse"},payments:[{status:"COMPLETED",method:"CASH",amount:20,originalAmount:25,originalCurrencyCode:"USD"}]};
test("reprint preserves the original sale, cashier, store and cash tendered",()=>{
 const before=JSON.stringify(sale),options=saleReprintOptions(sale,{firstName:"Autre"},{paperFormat:"58mm"});assert.equal(options.order,sale);assert.equal(options.amountReceived,25);assert.equal(options.cashierName,"Alice Caisse");assert.equal(options.storeName,"Boutique");assert.equal(options.receiptSettings.paperFormat,"58mm");assert.equal(JSON.stringify(sale),before);
});
test("foreign currency reprints retain original payment details without inventing historical change",()=>{
 const order={...sale,payments:[{...sale.payments[0],originalAmount:60000,originalCurrencyCode:"CDF"}]};const options=saleReprintOptions(order,{},{});assert.equal(options.order.payments[0].originalAmount,60000);assert.equal(options.amountReceived,20);assert.equal(options.receiptSettings.showChange,false);assert.equal(options.receiptSettings.showAmountReceived,false);
});
test("canceled and unpaid sales cannot be printed as paid receipts",()=>{
 for(const status of ["CANCELED","DRAFT"])assert.throws(()=>saleReprintOptions({...sale,status},{}),/vente payée/);
});

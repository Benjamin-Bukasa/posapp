export function restaurantSaleReprint(order,user,settings={}){
 if(order?.status!=="PAID"||order.restaurantOrder?.status==="CANCELED")throw new Error("Seule une vente payée peut être réimprimée.");
 const restaurant=order.restaurantOrder;
 const context={storeName:order.store?.name||user?.storeName,cashierName:[order.createdBy?.firstName,order.createdBy?.lastName].filter(Boolean).join(" ")||order.createdBy?.email||"Caissier",businessName:user?.tenantName||"POSapp"};
 if(restaurant?.receiptPayload) return {job:{id:"receipt-"+order.id,destination:"CASH",payload:restaurant.receiptPayload},receiptSettings:settings,context};
 const payment=(order.payments||[]).find(row=>row.status==="COMPLETED")||order.payments?.[0];
 const sameCurrency=!payment?.originalCurrencyCode||payment.originalCurrencyCode===(order.currencyCode||payment.currencyCode||"USD");
 const amountReceived=Number(payment?.originalAmount!=null&&sameCurrency?payment.originalAmount:payment?.amount??order.total??0);
 return {
  job:{id:"receipt-"+order.id,destination:"CASH",payload:{kind:"RECEIPT",sale:order,orderId:restaurant?.id||order.id,name:restaurant?.name||"Vente "+String(order.id).slice(-8).toUpperCase(),mode:restaurant?.mode||"",covers:restaurant?.covers||0,amountReceived,createdAt:order.createdAt}},
  receiptSettings:sameCurrency?settings:{...settings,showAmountReceived:false,showChange:false},
  context,
 };
}

// Manual copies may use the Windows default printer. The local job ledger
// requires an explicit printer whenever a jobId is supplied.
export function restaurantReprintOptions(target, createId = () => crypto.randomUUID()) {
 const printerName = String(target.printer || "").trim();
 return {
  printerServiceUrl: target.url,
  printerName,
  ...(printerName ? {jobId: "reprint-" + createId()} : {}),
 };
}

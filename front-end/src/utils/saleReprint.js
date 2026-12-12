export function saleReprintOptions(order,user,receiptSettings={}) {
  if(order?.status!=="PAID")throw new Error("Seule une vente payée peut être réimprimée depuis cette action.");
  const payment=(order.payments||[]).find(row=>row.status==="COMPLETED") || order.payments?.[0];
  const currency=order.currencyCode||payment?.currencyCode||"USD";
  const hasOriginal=payment?.originalAmount!=null;
  const sameCurrency=!payment?.originalCurrencyCode||payment.originalCurrencyCode===currency;
  const amountReceived=Number(hasOriginal&&sameCurrency?payment.originalAmount:payment?.amount??order.total??0);
  const cashierName=[order.createdBy?.firstName,order.createdBy?.lastName].filter(Boolean).join(" ")||order.createdBy?.email||"Caissier";
  return {
    order,amountReceived,cashierName,
    storeName:order.store?.name||user?.storeName||"Boutique",
    businessName:order.store?.name||user?.storeName||"POSapp",
    // Original foreign cash is retained on the payment. Its historical exchange
    // rate/change is not stored, so do not recalculate it using today's rate.
    receiptSettings:sameCurrency?receiptSettings:{...receiptSettings,showAmountReceived:false,showChange:false},
  };
}

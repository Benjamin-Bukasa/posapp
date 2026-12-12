import { buildReceiptHtml } from "./printSaleReceipt.js";
import { convertToPrimaryAmount, formatPrimaryAmount } from "./currency.js";
import { normalizeReceiptSettings } from "./receiptSettings.js";
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const groupOf = item => Number(item.serviceGroup ?? ({ENTREE:0,PLAT:1,DESSERT:2}[item.course] || 0));
const nameOf = item => typeof item.product === "object" ? item.product?.name : item.product || item.name || "Article";
export function restaurantSlipHtml(job, receiptSettings = {}, context = {}) {
  const data = job.payload;
  const kitchen = job.destination === "KITCHEN";
  const settings = normalizeReceiptSettings(receiptSettings);
  const sale = data.sale;
  const money = value => formatPrimaryAmount(value, data.currencySettings || {primaryCurrencyCode:sale?.currencyCode || "USD"});
  const quantity = item => Number(item.quantity ?? item.cartQty ?? 0);
  const lineAmount = item => item.isGift ? 0 : convertToPrimaryAmount(item.unitPrice || 0, item.currencyCode || sale?.currencyCode, data.currencySettings) * quantity(item);
  let items = data.items || sale?.items || [];
  if (kitchen && data.kind === "COURSE") items = items.filter(item => data.releasedLineIds?.includes(item.lineId));
  const titles = {ORDER:"NOUVELLE COMMANDE",STATE:"COMMANDE À JOUR — REMPLACE LES BONS EN ATTENTE",COURSE:"LANCER LA SUITE",CHANGE:"MODIFICATION — REMPLACE LE BON PRÉCÉDENT",CANCEL:"ANNULATION — NE PAS PRÉPARER",TRANSFER:"TRANSFERT — NE PAS REPRÉPARER",SPLIT:"PARTAGE — NE PAS REPRÉPARER"};
  const title = kitchen ? "BON CUISINE" : data.kind === "BILL_VOID" ? "ANNULATION ADDITION" : data.kind === "RECEIPT" || (data.kind === "SETTLEMENT" && data.paid) ? "FACTURE RÉGLÉE" : data.kind === "SETTLEMENT" ? "ACOMPTE" : "ADDITION NON RÉGLÉE";
  const meta = [data.name,data.mode,data.covers ? "Couverts : " + data.covers : "",data.revision != null ? "Version : " + data.revision : "",kitchen ? titles[data.kind] || data.kind : "",data.reason ? "Motif : " + data.reason : ""].filter(Boolean).join("\n");
  const row = item => '<tr><td class="item-name"><div class="item-title">' + escape(quantity(item) + " × " + nameOf(item)) + '</div>' +
    (!kitchen ? '<div class="item-meta">' + escape(money(convertToPrimaryAmount(item.unitPrice || 0,item.currencyCode || sale?.currencyCode,data.currencySettings))) + ' / unité</div>' : '') +
    (item.options?.length ? '<div class="item-meta">' + escape(item.options.map(option=>option.label).join(", ")) + '</div>' : '') +
    (item.note ? '<div class="item-meta">Note : ' + escape(item.note) + '</div>' : '') +
    (item.isGift && !kitchen ? '<div class="item-meta">Offert</div>' : '') + '</td>' +
    (!kitchen ? '<td class="item-total">' + escape(item.isGift ? "Offert" : money(lineAmount(item))) + '</td>' : '') + '</tr>';
  let rows = '';
  if(kitchen) {
    if(data.kind === "CHANGE") for(const old of data.previousItems || []) {
      const current = items.find(item=>item.lineId===old.lineId);
      if(!current || JSON.stringify([current.quantity,current.productId,groupOf(current),current.course,current.note,current.optionIds]) !== JSON.stringify([old.quantity,old.productId,groupOf(old),old.course,old.note,old.optionIds])) rows += '<tr><td><strong>RETIRER / REMPLACER</strong></td></tr>' + row(old);
    }
    if(["TRANSFER","SPLIT"].includes(data.kind)) {
      if(data.from) rows += '<tr><td>Depuis : ' + escape(data.from.name) + '</td></tr>';
      for(const move of data.moves || []) rows += '<tr><td>Vers : ' + escape(move.to?.name) + '</td></tr>' + (move.items || []).map(row).join('');
      rows += (data.movedItems || []).map(row).join('');
    }
    for(const group of [...new Set(items.map(groupOf))].sort((a,b)=>a-b)) {
      rows += '<tr><td class="item-title" style="border-bottom:1px dashed;padding-top:8px">' + (group ? 'À suivre ' + group : 'Premier service') + '</td></tr>';
      rows += items.filter(item=>groupOf(item)===group).map(row).join('');
    }
  } else rows = items.map(row).join('');
  const subtotal = sale?.subtotal ?? items.reduce((sum,item)=>sum+lineAmount(item),0);
  const discount = Number(data.discountAmount ?? sale?.discountAmount ?? 0);
  const total = Number(data.total ?? sale?.total ?? Math.max(0,subtotal-discount));
  const amounts = [];
  if(!kitchen && data.kind !== "BILL_VOID") {
    if(settings.showSubtotal) amounts.push(["Sous-total",money(subtotal)]);
    if(discount) {amounts.push(["Réduction",money(discount)]);amounts.push(["Motif",data.discountReason || sale?.discountReason || ""]);}
    if(settings.showTotal) amounts.push(["Total",money(total)]);
    if(data.kind === "SETTLEMENT") {
      if(settings.showAmountReceived) amounts.push(["Reçu cumulé",money(data.received)]);
      amounts.push(["Reste à payer",money(data.remaining)]);
      for(const payment of data.payments || []) {
        const method = {CASH:"Espèces",CARD:"Carte",MOBILE_MONEY:"Mobile Money",TRANSFER:"Virement"}[payment.method] || payment.method;
        if(settings.showPaymentMethod) amounts.push([method,money(payment.amount)]);
        if(payment.method === "CASH") {if(settings.showAmountReceived) amounts.push(["Remis client",money(payment.tendered)]);if(settings.showChange) amounts.push(["Monnaie",money(payment.change)]);}
      }
    } else if(data.kind === "RECEIPT") {
      for(const payment of sale?.payments || []) if(settings.showPaymentMethod) amounts.push([{CASH:"Espèces",CARD:"Carte",MOBILE_MONEY:"Mobile Money",TRANSFER:"Virement"}[payment.method] || payment.method,money(payment.amount)]);
      const received = Number(data.amountReceived ?? sale?.payments?.[0]?.amount ?? total);
      if(settings.showAmountReceived) amounts.push(["Remis client",money(received)]);
      if(settings.showChange) amounts.push(["Monnaie",money(Math.max(0,received-total))]);
    } else if(data.kind === "BILL") amounts.push(["À régler en caisse",""]);
  }
  const order = sale || {id:data.orderId,createdAt:data.createdAt,total,items:[]};
  return buildReceiptHtml({order,amountReceived:data.amountReceived,cashierName:data.cashierName || context.cashierName,storeName:sale?.store?.name || data.storeName || context.storeName,businessName:data.businessName || context.businessName || "POSapp",receiptSettings:{...settings,showItems:true,showLoyaltyPoints:!kitchen && settings.showLoyaltyPoints},documentTitle:title,documentMeta:meta,itemRowsHtml:rows,totalsRowsHtml:amounts.map(([label,value])=>'<tr' + (label==='Total' ? ' class="grand-total"' : '') + '><td>' + escape(label) + '</td><td class="value">' + escape(value) + '</td></tr>').join('')}).replace(/<script>[\s\S]*?<\/script>/g,'');
}
export async function printRestaurantSlipInBrowser(job, receiptSettings = {}, context = {}) {
  const frame = document.createElement("iframe");
  frame.title = "Impression du ticket";
  frame.style.cssText = "position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
  document.body.appendChild(frame);
  try {
    const win = frame.contentWindow;
    win.document.open();win.document.write(restaurantSlipHtml(job, receiptSettings, context));win.document.close();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.all([...win.document.images].map(image => image.complete ? Promise.resolve() : new Promise(resolve => {image.onload = resolve; image.onerror = resolve; setTimeout(resolve,3000);})));
    win.addEventListener("afterprint", () => frame.remove(), {once:true});
    win.focus();win.print();
    // Keep the document alive for browsers whose print dialog is asynchronous.
    setTimeout(() => frame.remove(), 300000);
  } catch (error) { frame.remove();throw error; }
}

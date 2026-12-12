import { receiptStoreName, receiptBusinessName } from "./receiptStoreName.js";
import { normalizeReceiptSettings } from "./receiptSettings.js";
import { serviceGroup } from "./restaurant.js";
import { convertToPrimaryAmount, formatPrimaryAmount } from "./currency.js";
import buildEscPosReceipt from "./escposReceipt.js";
export const COURSES = Object.freeze({
  ENTREE: "Entrée",
  PLAT: "Consistant",
  DESSERT: "Dessert",
  BOISSON: "Boissons",
});
export const STAGES = Object.freeze({
  WAITING: "À suivre",
  SENT: "En préparation",
  SERVED: "Servi",
  PREPARING: "En préparation",
  READY: "Prêt",
});
const normalizeDestination = (url, printer) => {
  const parsed = new URL(url);
  if (!["http:", "https:"].includes(parsed.protocol))
    throw new Error("Adresse du service d’impression invalide.");
  const host = ["localhost", "127.0.0.1", "[::1]"].includes(
    parsed.hostname.toLowerCase(),
  )
    ? "loopback"
    : parsed.hostname.toLowerCase();
  return `${parsed.protocol}//${host}:${parsed.port}${parsed.pathname.replace(/\/$/, "")}|${printer.trim().toLowerCase()}`;
};
export const printerTarget = (settings, destination) => {
  if (!["KITCHEN", "CASH"].includes(destination))
    throw new Error("Destination d’impression inconnue.");
  const prefix = settings.sharedPrinter || destination === "KITCHEN" ? "kitchen" : "cash";
  const url = settings[`${prefix}Url`]?.trim();
  const printer = settings[`${prefix}Printer`]?.trim();
  if (!url || !printer)
    throw new Error(
      `Configurez explicitement l’imprimante ${destination === "KITCHEN" ? "de cuisine" : "de caisse"}. Aucun ticket n’est envoyé à l’imprimante par défaut.`,
    );
  normalizeDestination(url, printer);
  return { url: url.replace(/\/$/, ""), printer };
};
const ascii = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E\n]/g, " ");
const line = (item) =>
  `${item.quantity} x ${item.product}${item.options?.length ? "\n   " + item.options.map((option) => option.label).join(", ") : ""}${item.note ? `\n   NOTE: ${item.note}` : ""}`;
const buildRestaurantSlipBody = (job, receiptSettings = {}, context = {}) => {
  const data = job.payload;
  if (job.destination === "CASH" && data.kind === "SETTLEMENT") {
    const text =
      (data.paid
        ? "FACTURE REGLEE"
        : "ACOMPTE - ADDITION PARTIELLEMENT REGLEE") +
      "\n" +
      data.name +
      " - " +
      data.mode +
      "\n" +
      new Date(data.createdAt).toLocaleString("fr-FR") +
      "\n" +
      data.items
        .map((item) => line(item) + (item.isGift ? " - OFFERT" : "\n  " + formatPrimaryAmount(convertToPrimaryAmount(item.unitPrice,item.currencyCode,data.currencySettings),data.currencySettings) + " / unite - " + formatPrimaryAmount(convertToPrimaryAmount(item.unitPrice,item.currencyCode,data.currencySettings) * item.quantity,data.currencySettings)))
        .join("\n") +
      "\n------------------------------\nTOTAL: " +
      formatPrimaryAmount(data.total, data.currencySettings) +
      "\nRECU CUMULE: " +
      formatPrimaryAmount(data.received, data.currencySettings) +
      "\nRESTE: " +
      formatPrimaryAmount(data.remaining, data.currencySettings) +
      "\n" +
      data.payments
        .map(
          (item) =>
            item.method +
            " " +
            item.amount.toFixed(2) +
            (item.method === "CASH"
              ? " / Recu " +
                item.tendered.toFixed(2) +
                " / Rendu " +
                item.change.toFixed(2)
              : ""),
        )
        .join("\n") +
      "\nReglement " +
      data.intentId +
      "\n";
    return new Uint8Array([
      27,
      64,
      ...new TextEncoder().encode(ascii(text) + "\n\n\n"),
      29,
      86,
      0,
    ]);
  }
  if (job.destination === "CASH" && data.kind === "RECEIPT") {
    const settings=normalizeReceiptSettings(receiptSettings);
    const metadata=["FACTURE REGLEE",[data.name,data.mode].filter(Boolean).join(" - "),data.covers?"COUVERTS: "+data.covers:""].filter(Boolean).join("\n");
    return buildEscPosReceipt({
      order:data.sale,amountReceived:data.amountReceived,
      cashierName:context.cashierName,
      storeName:data.sale?.store?.name || context.storeName,
      businessName:data.businessName || context.businessName || "POSapp",
      receiptSettings:{...settings,showHeaderText:true,headerText:[settings.showHeaderText?settings.headerText:"",metadata].filter(Boolean).join("\n")},
    });
  }
  if (job.destination === "CASH" && data.kind === "BILL_VOID")
    return new Uint8Array([
      27,
      64,
      ...new TextEncoder().encode(
        ascii(
          "ANNULATION ADDITION NON REGLEE\n" +
            data.name +
            "\nMotif: " +
            data.reason +
            "\nCommande ouverte pour correction\n\n\n",
        ),
      ),
      29,
      86,
      0,
    ]);
  let text = `${job.destination === "KITCHEN" ? "BON CUISINE" : "ADDITION NON REGLEE"}\n${data.name} - ${data.mode}\nCommande ${String(data.orderId).slice(-8)} / v${data.revision}\n${new Date(data.createdAt).toLocaleString("fr-FR")}\n--------------------------------\n`;
  if (data.covers) text += "COUVERTS: " + data.covers + "\n";
  if (job.destination === "KITCHEN") {
    const titles = {
      ORDER: "NOUVELLE COMMANDE",
      STATE: "COMMANDE A JOUR - REMPLACE LES BONS EN ATTENTE",
      COURSE: "LANCER LA SUITE",
      CHANGE: "MODIFICATION - REMPLACE LE BON PRECEDENT",
      CANCEL: "ANNULATION - NE PAS PREPARER",
    };
    text += `${titles[data.kind] || data.kind}\n`;
    if (["TRANSFER", "SPLIT"].includes(data.kind)) {
      text += "TRANSFERT / PARTAGE - NE PAS REPREPARER\n";
      if (data.from) text += "Depuis: " + data.from.name + "\n";
      for (const move of data.moves || []) {
        text += "Vers: " + move.to.name + "\n";
        for (const item of move.items) text += line(item) + "\n";
      }
      for (const item of data.movedItems || []) text += line(item) + "\n";
    }
    if (data.reason) text += `Motif: ${data.reason}\n`;
    if (data.kind === "CHANGE") {
      for (const old of data.previousItems || []) {
        const current = data.items.find((item) => item.lineId === old.lineId);
        if (
          !current ||
          current.quantity !== old.quantity ||
          current.productId !== old.productId ||
          current.course !== old.course ||
          serviceGroup(current) !== serviceGroup(old) ||
          current.note !== old.note
        )
          text += `RETIRER/REMPLACER: ${line(old)} (${COURSES[old.course]})\n`;
      }
      text += "COMMANDE A JOUR:\n";
    }
    const groups = [...new Set((data.items || []).map(serviceGroup))].sort(
      (a, b) => a - b,
    );
    for (const group of groups) {
      const items = (data.items || []).filter(
        (item) =>
          serviceGroup(item) === group &&
          (data.kind !== "COURSE" ||
            data.releasedLineIds?.includes(item.lineId)),
      );
      if (!items.length) continue;
      text +=
        group === 0
          ? "\nPREMIER SERVICE\n"
          : "\n--- A SUIVRE " + group + " ---\n";
      for (const item of items)
        text += `${data.kind === "CANCEL" ? "ANNULE" : STAGES[item.stage]?.toUpperCase() || "A SUIVRE"} | ${line(item)}\n`;
    }
  } else {
    if (data.kind !== "BILL") throw new Error("Document caisse inconnu.");
    let total = 0;
    for (const item of data.items || []) {
      const amount = item.isGift
        ? 0
        : convertToPrimaryAmount(
            item.unitPrice,
            item.currencyCode,
            data.currencySettings,
          ) * item.quantity;
      total += amount;
      text += `${line(item)}${item.isGift ? " - OFFERT" : ""}\n  ${formatPrimaryAmount(amount, data.currencySettings)}\n`;
    }
    if (Number(data.discountAmount || 0) > 0)
      text +=
        "REDUCTION: " +
        formatPrimaryAmount(data.discountAmount, data.currencySettings) +
        "\nMotif: " +
        data.discountReason +
        "\n";
    text += `--------------------------------\nTOTAL: ${formatPrimaryAmount(Math.max(0, total - Number(data.discountAmount || 0)), data.currencySettings)}\nA REGLER EN CAISSE\n`;
  }
  return new Uint8Array([
    27,
    64,
    ...new TextEncoder().encode(ascii(text) + "\n\n\n"),
    29,
    86,
    0,
  ]);
};
// Keep the same shop header, paper width and footer as the cashier receipt.
export const buildRestaurantSlip = (job, receiptSettings = {}, context = {}) => {
  const data = job.payload;
  const raw = buildRestaurantSlipBody(job, receiptSettings, context);
  if (job.destination === "CASH" && data.kind === "RECEIPT") return raw;
  const settings = normalizeReceiptSettings(receiptSettings);
  const width = settings.paperFormat === "58mm" ? 32 : 48;
  const header = [];
  if (settings.showStoreName) header.push(receiptStoreName(settings,data.storeName || context.storeName || "POSapp"));
  if (settings.showBusinessName) header.push(receiptBusinessName(settings,data.businessName || context.businessName || "POSapp"));
  if (settings.showHeaderText && settings.headerText) header.push(settings.headerText);
  if (settings.showCashier && (data.cashierName || context.cashierName)) header.push("Imprime par: " + (data.cashierName || context.cashierName));
  const wrap = value => ascii(value).split("\n").flatMap(line => {
    const result = [];
    while(line.length > width) {let end = line.lastIndexOf(" ", width); if(end < 1) end = width;result.push(line.slice(0,end));line=line.slice(end).trimStart();}
    return [...result,line];
  }).join("\n");
  const body = wrap(new TextDecoder().decode(raw.slice(2,-3)).trimEnd());
  const footer = settings.showFooterText ? wrap(settings.footerText || "Merci pour votre achat") : "";
  return new Uint8Array([27,64,27,97,1,...new TextEncoder().encode(wrap(header.join("\n"))+"\n"),27,97,0,...new TextEncoder().encode("-".repeat(width)+"\n"+body+"\n"+"-".repeat(width)+"\n"),27,97,1,...new TextEncoder().encode(footer+"\n\n\n"),29,86,0]);
};
export const ticketSignature = (ticket) =>
  JSON.stringify({
    name: ticket.name,
    mode: ticket.mode,
    tableId: ticket.tableId || null,
    covers: Number(ticket.covers || 0),
    discountAmount: Number(ticket.discountAmount || 0),
    discountReason: ticket.discountReason || "",
    items: ticket.items.map((item) => ({
      lineId: item.lineId,
      productId: item.id,
      quantity: item.cartQty,
      course: item.course || "PLAT",
      serviceGroup: serviceGroup(item),
      optionIds:
        item.optionIds || item.options?.map((option) => option.id) || [],
      note: item.note || "",
      isGift: Boolean(item.isGift),
      giftReasonNote: item.giftReasonNote || "",
    })),
  });
export const serverTicket = (order, products = []) => {
  const ticket = {
    ...order,
    serverId: order.id,
    items: order.items.map((item) => {
      const product = products.find((product) => product.id === item.productId);
      return {
        ...product,
        id: item.productId,
        lineId: item.lineId,
        product: item.product,
        cartQty: item.quantity,
        price: item.unitPrice,
        currencyCode: item.currencyCode,
        imageUrl: product?.imageUrl || item.imageUrl,
        quantity: product?.quantity ?? 999,
        hasTechnicalSheet: product?.hasTechnicalSheet ?? true,
        course: item.course,
        serviceGroup: serviceGroup(item),
        note: item.note,
        stage: item.stage,
        options: item.options || [],
        optionIds: item.options?.map((option) => option.id) || [],
        stockConsumedQuantity: item.stockConsumedQuantity || 0,
        isGift: Boolean(item.isGift),
        giftReasonType: item.isGift ? "MANUAL" : null,
        giftReasonNote: item.giftReasonNote || "",
      };
    }),
  };
  ticket.savedSignature = ticketSignature(ticket);
  return ticket;
};

export const buildShiftSlip = (report, receiptSettings = {}) => {
  const rows = [
    ...(receiptSettings.restaurantBusinessName ? [receiptSettings.restaurantBusinessName] : []),
    report.kind === "FINAL"
      ? "CLOTURE DEFINITIVE"
      : "RAPPORT PROVISOIRE - NON CLOTURE",
    new Date(report.generatedAt).toLocaleString("fr-FR"),
    "Session " + report.sessionId,
    "Devise " + report.currencyCode,
    "Cash theorique: " + Number(report.expectedCash).toFixed(2),
    "Cash compte: " + (report.session.closingCounted ?? "-"),
    "Ecart: " + (report.session.variance ?? "-"),
    "REDUCTIONS: " + Number(report.discountTotal).toFixed(2),
    "ENCAISSEMENTS",
    ...Object.entries(report.byMethod).map(
      ([method, amount]) => method + ": " + Number(amount).toFixed(2),
    ),
    "ADDITIONS OUVERTES",
    ...report.openOrders.map(
      (row) =>
        row.name +
        " / Recu " +
        row.received.toFixed(2) +
        " / Reste " +
        row.remaining.toFixed(2),
    ),
    "REGLEMENTS",
    ...report.settlements.map(
      (row) => row.name + " / " + Number(row.amount).toFixed(2),
    ),
    "OFFERTS",
    ...report.giftedItems.map(
      (row) => row.quantity + " x " + row.product + " / " + row.reason,
    ),
    "PERTES",
    ...report.losses.map(
      (row) => row.quantity + " x " + row.productName + " / " + row.reason,
    ),
    "CONTROLES",
    ...report.events.map(
      (row) =>
        row.action +
        " / " +
        row.name +
        " / " +
        (row.payload.reason || row.payload.action || "") +
        " / " +
        row.actorId,
    ),
  ];
  return new Uint8Array([
    27,
    64,
    ...new TextEncoder().encode(ascii(rows.join("\n")) + "\n\n\n"),
    29,
    86,
    0,
  ]);
};

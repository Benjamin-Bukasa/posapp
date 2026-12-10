const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
export function restaurantSlipHtml(job) {
  const data = job.payload;
  const kitchen = job.destination === "KITCHEN";
  const lines = (data.items || []).map(item => {
    const group = item.serviceGroup ?? ({ENTREE:0,PLAT:1,DESSERT:2}[item.course] || 0);
    return (kitchen ? (group ? "À suivre " + group + " · " : "Premier service · ") : "") + (item.quantity ?? item.cartQty ?? 0) + " × " + (item.product || item.name || "") +
      (item.options?.length ? "\n  " + item.options.map(option => option.label).join(", ") : "") +
      (item.note ? "\n  Note : " + item.note : "") +
      (!kitchen && item.unitPrice != null ? " · " + item.unitPrice : "");
  });
  const text = [kitchen ? "BON CUISINE" : data.kind === "SETTLEMENT" ? (data.paid ? "FACTURE RÉGLÉE" : "ACOMPTE") : "ADDITION", data.name, data.mode, data.kind, data.createdAt, ...lines,
    ...(!kitchen ? [data.total != null ? "Total : " + data.total : "", data.remaining != null ? "Reste : " + data.remaining : ""] : [])].filter(Boolean).join("\n");
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Ticket restaurant</title><style>@page{margin:4mm}body{font:12px monospace;margin:0}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body><pre>' + escape(text) + '</pre></body></html>';
}
export async function printRestaurantSlipInBrowser(job) {
  const frame = document.createElement("iframe");
  frame.title = "Impression du ticket";
  frame.style.cssText = "position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
  document.body.appendChild(frame);
  try {
    const win = frame.contentWindow;
    win.document.open();win.document.write(restaurantSlipHtml(job));win.document.close();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    win.addEventListener("afterprint", () => frame.remove(), {once:true});
    win.focus();win.print();
    // Keep the document alive for browsers whose print dialog is asynchronous.
    setTimeout(() => frame.remove(), 300000);
  } catch (error) { frame.remove();throw error; }
}

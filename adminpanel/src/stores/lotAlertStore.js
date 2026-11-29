import { create } from "zustand";

const prefix = "adminpanel.lot-alerts.seen:";
const read = (scope) => {
  try { return JSON.parse(localStorage.getItem(prefix + scope) || "[]"); }
  catch { return []; }
};
export const lotAlertKey = (item) => [item.id || item.productId, item.batchNumber || "", item.status, item.expiryDate || ""].join("::");
const persist = (scope, keys) => {
  try { localStorage.setItem(prefix + scope, JSON.stringify(keys)); } catch { /* Storage unavailable. */ }
};
const useLotAlertStore = create((set, get) => ({
  scope: null, keys: [], seen: [], summary: null, open: false, viewing: false,
  reset: () => set({scope:null,keys:[],seen:[],summary:null,open:false,viewing:false}),
  receive: (scope, keys, summary) => {
    const current = get();
    const stored = current.scope === scope ? current.seen : read(scope);
    const seen = Array.isArray(stored) ? stored : [];
    const viewing = (!current.scope || current.scope === scope) && current.viewing;
    if (viewing) {
      const next = [...new Set([...seen, ...keys])].slice(-10000);
      persist(scope, next);
      set({scope, keys, summary, seen:next, open:false});
    } else set({scope, keys, summary, seen, open:keys.some((key) => !seen.includes(key))});
  },
  acknowledge: () => {
    const {scope, keys, seen} = get();
    const next = [...new Set([...seen, ...keys])].slice(-10000);
    if (scope) persist(scope, next);
    set({seen:next,open:false});
  },
  setViewing: (viewing) => {
    set({viewing});
    if (viewing) get().acknowledge();
  },
}));
export default useLotAlertStore;

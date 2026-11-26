import { create } from "zustand";
import { persist } from "zustand/middleware";

export const newTicket = (name = "Nouvelle commande") => ({
  id:
    globalThis.crypto?.randomUUID?.() ||
    `ticket-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  name,
  mode: "Sur place",tableId:null,covers:0,discountAmount:0,discountReason:"",
  items: [],
  createdAt: new Date().toISOString(),
});
export const emptyWorkspace = () => {
  const ticket = newTicket();
  return { categoryId: "", activeId: ticket.id, tickets: [ticket] };
};

const useRestaurantStore = create(
  persist(
    (set) => ({
      workspaces: {},
      ensure: (scope) =>
        set((state) =>
          state.workspaces[scope]
            ? state
            : {
                workspaces: { ...state.workspaces, [scope]: emptyWorkspace() },
              },
        ),
      update: (scope, change) =>
        set((state) => {
          const workspace = state.workspaces[scope] || emptyWorkspace();
          return {
            workspaces: { ...state.workspaces, [scope]: change(workspace) },
          };
        }),
    }),
    { name: "resto.workspaces", version: 1 },
  ),
);
export default useRestaurantStore;

import { create } from "zustand";
const useRestaurantApprovalStore = create((set) => ({
  request: null,
  ask: (request) =>
    new Promise((resolve, reject) =>
      set({ request: { ...request, resolve, reject } }),
    ),
  clear: () => set({ request: null }),
}));
export default useRestaurantApprovalStore;

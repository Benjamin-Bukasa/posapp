import { create } from "zustand";
import { persist } from "zustand/middleware";
const bridge =
  import.meta.env.VITE_LOCAL_PRINTER_URL || "http://127.0.0.1:3211";
export const defaultRestaurantPrinters = {
  kitchenUrl: import.meta.env.VITE_KITCHEN_PRINTER_URL || bridge,
  kitchenPrinter: import.meta.env.VITE_KITCHEN_PRINTER_NAME || "",
  cashUrl: import.meta.env.VITE_CASH_PRINTER_URL || bridge,
  cashPrinter: import.meta.env.VITE_CASH_PRINTER_NAME || "",
};
const useRestaurantPrinterStore = create(
  persist(
    (set) => ({
      settings: defaultRestaurantPrinters,
      configure: (settings) => set({ settings }),
    }),
    { name: "resto.printers", version: 1 },
  ),
);
export default useRestaurantPrinterStore;

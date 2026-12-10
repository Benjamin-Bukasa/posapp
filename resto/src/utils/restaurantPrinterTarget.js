import useRestaurantPrinterStore from "../stores/restaurantPrinterStore";
import useUserPreferenceStore from "../stores/userPreferenceStore";

export async function restaurantPrinterTarget(destination) {
  const preferences = await useUserPreferenceStore.getState().loadPreferences();
  const settings = useRestaurantPrinterStore.getState().settings;
  const prefix = settings.sharedPrinter || destination === "KITCHEN" ? "kitchen" : "cash";
  const hasDestination = Boolean(settings[prefix + "Printer"]?.trim());
  return {
    mode: preferences.printerMode === "browser" ? "browser" : "local_service",
    url: (hasDestination ? settings[prefix + "Url"] : preferences.printerServiceUrl) || import.meta.env.VITE_LOCAL_PRINTER_URL || "http://127.0.0.1:3210",
    printer: (hasDestination ? settings[prefix + "Printer"] : preferences.printerName)?.trim() || "",
  };
}

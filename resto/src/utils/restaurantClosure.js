import { buildClosureEscPosReceipt } from "./closureReceipt.js";
import { printerTarget } from "./restaurantService.js";
import { printBytesViaLocalService } from "./localPrintService.js";
import useRestaurantPrinterStore from "../stores/restaurantPrinterStore.js";
export async function printRestaurantClosure({
  report,
  receiptSettings,
  jobId,
  forceReprint = false,
}) {
  const target = printerTarget(
    useRestaurantPrinterStore.getState().settings,
    "CASH",
  );
  return printBytesViaLocalService({
    bytes: buildClosureEscPosReceipt({
      report,
      receiptSettings: {
        ...receiptSettings,
        showClosureSummary: true,
        showClosureSalesTable: true,
        showClosureCanceledTable: true,
      },
    }),
    printerServiceUrl: target.url,
    printerName: target.printer,
    jobId:
      jobId || `restaurant-closure-${report?.sessionId || report?.generatedAt}`,
    jobName: "Clôture de caisse détaillée",
    forceReprint,
  });
}

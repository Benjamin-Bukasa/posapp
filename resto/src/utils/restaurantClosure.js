import { buildClosureEscPosReceipt } from "./closureReceipt.js";
import { restaurantPrinterTarget } from "./restaurantPrinterTarget";
import { printBytesViaLocalService } from "./localPrintService.js";
export async function printRestaurantClosure({
  report,
  receiptSettings,
  jobId,
  forceReprint = false,
}) {
  const target = await restaurantPrinterTarget("CASH");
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

import { printClosureReceipt, buildClosureEscPosReceipt } from "./closureReceipt.js";
import { restaurantPrinterTarget } from "./restaurantPrinterTarget";
import { printBytesViaLocalService } from "./localPrintService.js";
export async function printRestaurantClosure({
  report,
  receiptSettings,
  jobId,
  forceReprint = false,
  targetWindow,
}) {
  const target = await restaurantPrinterTarget("CASH");
  if (target.mode === "browser") return printClosureReceipt({report, receiptSettings: {...receiptSettings, showClosureSummary:true, showClosureSalesTable:true, showClosureCanceledTable:true}, targetWindow});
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

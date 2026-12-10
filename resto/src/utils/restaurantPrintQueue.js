import useAuthStore from "../stores/authStore";
import { printRestaurantSlipInBrowser } from "./restaurantBrowserPrint";
import { apiGet, apiPost } from "../services/apiClient";
import { restaurantPrinterTarget } from "./restaurantPrinterTarget";
import { buildRestaurantSlip } from "./restaurantService";
import { printBytesViaLocalService } from "./localPrintService";
export async function printPendingRestaurantJobs(id, receiptSettings, forceReprint = false) {
  const jobs = await apiGet(`/api/restaurant-orders/${id}/print-jobs`);
  for (const job of jobs) {
    const target = await restaurantPrinterTarget(job.destination);
    const claimed = await apiPost(`/api/restaurant-orders/${id}/print-jobs/${job.id}/claim`, {});
    if (claimed.printed) continue;
    try {
      const user = useAuthStore.getState().user;
      const context = {storeName:user?.storeName, cashierName:[user?.firstName,user?.lastName].filter(Boolean).join(" ")};
      if (target.mode === "browser") await printRestaurantSlipInBrowser(claimed, receiptSettings, context);
      else await printBytesViaLocalService({bytes:buildRestaurantSlip(claimed,receiptSettings,context),printerServiceUrl:target.url,printerName:target.printer,jobId:claimed.id,jobName:`Resto ${claimed.payload.kind} ${claimed.id}`,forceReprint});
      await apiPost(`/api/restaurant-orders/${id}/print-jobs/${job.id}/ack`,{claimToken:claimed.claimToken});
    } catch (error) {
      await apiPost(`/api/restaurant-orders/${id}/print-jobs/${job.id}/release`,{claimToken:claimed.claimToken}).catch(()=>{});
      throw error;
    }
  }
}

import { apiGet, apiPost } from "../services/apiClient";
import useRestaurantPrinterStore from "../stores/restaurantPrinterStore";
import { printerTarget, buildRestaurantSlip } from "./restaurantService";
import { printBytesViaLocalService } from "./localPrintService";
export async function printPendingRestaurantJobs(id, receiptSettings, forceReprint = false) {
  const jobs = await apiGet(`/api/restaurant-orders/${id}/print-jobs`);
  for (const job of jobs) {
    const target = printerTarget(useRestaurantPrinterStore.getState().settings, job.destination);
    const claimed = await apiPost(`/api/restaurant-orders/${id}/print-jobs/${job.id}/claim`, {});
    if (claimed.printed) continue;
    try {
      await printBytesViaLocalService({bytes:buildRestaurantSlip(claimed,receiptSettings),printerServiceUrl:target.url,printerName:target.printer,jobId:claimed.id,jobName:`Resto ${claimed.payload.kind} ${claimed.id}`,forceReprint});
      await apiPost(`/api/restaurant-orders/${id}/print-jobs/${job.id}/ack`,{claimToken:claimed.claimToken});
    } catch (error) {
      await apiPost(`/api/restaurant-orders/${id}/print-jobs/${job.id}/release`,{claimToken:claimed.claimToken}).catch(()=>{});
      throw error;
    }
  }
}

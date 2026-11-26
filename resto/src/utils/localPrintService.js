import buildEscPosReceipt from "./escposReceipt";
const LOCAL_PRINTER_URL =
  import.meta.env.VITE_LOCAL_PRINTER_URL || "http://127.0.0.1:3210";
export const printBytesViaLocalService = async ({
  bytes,
  printerServiceUrl,
  printerName,
  jobId,
  jobName,
  forceReprint = false,
}) => {
  const payload =
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const response = await fetch(
    `${printerServiceUrl || LOCAL_PRINTER_URL}/print`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        contentBase64: btoa(String.fromCharCode(...payload)),
        printerName: printerName || undefined,
        jobId,
        jobName,
        forceReprint,
      }),
    },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      data.message || "Le service local d’impression a refusé le ticket.",
    );
    error.uncertain = Boolean(data.uncertain);
    throw error;
  }
  return data;
};
export const printReceiptViaLocalService = async ({
  order,
  amountReceived,
  cashierName,
  storeName,
  businessName,
  receiptSettings,
  printerServiceUrl,
  printerName,
}) =>
  printBytesViaLocalService({
    bytes: buildEscPosReceipt({
      order,
      amountReceived,
      cashierName,
      storeName,
      businessName,
      receiptSettings,
    }),
    printerServiceUrl,
    printerName,
  });
export default printReceiptViaLocalService;

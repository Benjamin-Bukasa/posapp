const {
  getReceiptSettings,
  upsertReceiptSettings,
} = require("../utils/receiptSettingsStore");

const prisma = require("../config/prisma");

const normalizeText = (value, maxLength = 500) => {
  if (!value) return "";
  return String(value).trim().slice(0, maxLength);
};

const getCurrentReceiptSettings = async (req, res) => {
  const settings = await getReceiptSettings({ tenantId: req.user.tenantId });
  const tenant = await prisma.tenant.findUnique({
    where: { id: req.user.tenantId },
    select: { name: true },
  });
  return res.json({ ...settings, tenantName: tenant?.name || "" });
};

const updateCurrentReceiptSettings = async (req, res) => {
  const body = req.body || {};
  if(body.restaurantBusinessName != null && (typeof body.restaurantBusinessName !== "string" || body.restaurantBusinessName.trim().length > 160)) return res.status(400).json({message:"Le nom affiché sur les tickets doit contenir au maximum 160 caractères."});
  if(body.restaurantStoreName != null && (typeof body.restaurantStoreName !== "string" || body.restaurantStoreName.trim().length > 160)) return res.status(400).json({message:"La première ligne du ticket doit contenir au maximum 160 caractères."});
  const allowedFormats = new Set(["58mm", "80mm"]);
  const settings = {
    ...(body.restaurantStoreName === undefined ? {} : {restaurantStoreName:normalizeText(body.restaurantStoreName,160)}),
    ...(body.restaurantBusinessName === undefined ? {} : {restaurantBusinessName:normalizeText(body.restaurantBusinessName,160)}),
    paperFormat: allowedFormats.has(String(body.paperFormat || "").trim())
      ? String(body.paperFormat).trim()
      : "80mm",
    logoUrl: normalizeText(body.logoUrl, 1000),
    showLogo: Boolean(body.showLogo),
    logoMonochrome: body.logoMonochrome === undefined ? true : Boolean(body.logoMonochrome),
    headerText: normalizeText(body.headerText, 300),
    footerText: normalizeText(body.footerText, 300),
    showHeaderText: body.showHeaderText === undefined ? true : Boolean(body.showHeaderText),
    showFooterText: body.showFooterText === undefined ? true : Boolean(body.showFooterText),
    showBusinessName: body.showBusinessName === undefined ? true : Boolean(body.showBusinessName),
    showStoreName: body.showStoreName === undefined ? true : Boolean(body.showStoreName),
    showTicketNumber: body.showTicketNumber === undefined ? true : Boolean(body.showTicketNumber),
    showDateTime: body.showDateTime === undefined ? true : Boolean(body.showDateTime),
    showCashier: body.showCashier === undefined ? true : Boolean(body.showCashier),
    showCustomer: body.showCustomer === undefined ? true : Boolean(body.showCustomer),
    showItems: body.showItems === undefined ? true : Boolean(body.showItems),
    showSubtotal: body.showSubtotal === undefined ? true : Boolean(body.showSubtotal),
    showTotal: body.showTotal === undefined ? true : Boolean(body.showTotal),
    showPaymentMethod:
      body.showPaymentMethod === undefined ? true : Boolean(body.showPaymentMethod),
    showAmountReceived:
      body.showAmountReceived === undefined ? true : Boolean(body.showAmountReceived),
    showOriginalAmount:
      body.showOriginalAmount === undefined ? true : Boolean(body.showOriginalAmount),
    showChange: body.showChange === undefined ? true : Boolean(body.showChange),
    showLoyaltyPoints:
      body.showLoyaltyPoints === undefined ? true : Boolean(body.showLoyaltyPoints),
    closurePaperFormat: allowedFormats.has(String(body.closurePaperFormat || "").trim())
      ? String(body.closurePaperFormat).trim()
      : "80mm",
    closureHeaderText: normalizeText(body.closureHeaderText, 300),
    closureFooterText: normalizeText(body.closureFooterText, 300),
    showClosureHeaderText:
      body.showClosureHeaderText === undefined ? true : Boolean(body.showClosureHeaderText),
    showClosureFooterText:
      body.showClosureFooterText === undefined ? true : Boolean(body.showClosureFooterText),
    showClosureBusinessName:
      body.showClosureBusinessName === undefined ? true : Boolean(body.showClosureBusinessName),
    showClosureStoreName:
      body.showClosureStoreName === undefined ? true : Boolean(body.showClosureStoreName),
    showClosureCashier:
      body.showClosureCashier === undefined ? true : Boolean(body.showClosureCashier),
    showClosureDateTime:
      body.showClosureDateTime === undefined ? true : Boolean(body.showClosureDateTime),
    showClosureSummary:
      body.showClosureSummary === undefined ? true : Boolean(body.showClosureSummary),
    showClosureSalesTable:
      body.showClosureSalesTable === undefined ? true : Boolean(body.showClosureSalesTable),
    showClosureCanceledTable:
      body.showClosureCanceledTable === undefined ? true : Boolean(body.showClosureCanceledTable),
    showClosureGrandTotal:
      body.showClosureGrandTotal === undefined ? true : Boolean(body.showClosureGrandTotal),
  };

  const updated = await upsertReceiptSettings({
    tenantId: req.user.tenantId,
    settings,
  });

  const tenant = await prisma.tenant.findUnique({
    where: { id: req.user.tenantId },
    select: { name: true },
  });
  return res.json({ ...updated, tenantName: tenant?.name || "" });
};

module.exports = {
  getCurrentReceiptSettings,
  updateCurrentReceiptSettings,
};

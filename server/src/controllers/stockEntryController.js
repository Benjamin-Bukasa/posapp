const { ensureComponentArticle } = require("../services/componentArticleService");
const prisma = require("../config/prisma");
const {
  loadTenantCurrencySettings,
  normalizeCurrencyCode,
} = require("../utils/currencySettings");
const {
  setCurrencyCodes,
} = require("../utils/moneyCurrency");
const {
  parseListParams,
  buildOrderBy,
  contains,
  buildMeta,
  buildDateRangeFilter,
} = require("../utils/listing");
const { sendExport } = require("../utils/exporter");
const { sendWorkbook, readSheetRows } = require("../utils/xlsxTemplates");
const { emitToStore } = require("../socket");
const { buildStockEntryPdf } = require("../services/stockEntryPdf");
const { notifyStockEntryApprovalStep } = require("../services/approvalNotificationService");
const {
  ensureInventoryLotTables,
  attachStockEntryLots,
  setStockEntryItemLots,
  incrementInventoryLot,
  consumeInventoryLotsFefo,
  emitLotExpiryNotifications,
} = require("../utils/inventoryLotStore");
const {
  loadApprovalFlow,
  getDocumentApprovals,
  getDocumentApprovalMap,
  prepareDocumentApprovals,
  resetDocumentApprovals,
  decideDocumentApproval,
  ensureDocumentApprovalTable,
} = require("../utils/documentApprovalStore");
const {
  expandArticleItems,
  ensureComponentItems,
} = require("../utils/expandArticleItems");
const { sendErrorResponse } = require("../utils/httpErrors");
const { hasScopedPermission } = require("../utils/documentPermissionScopes");
const { isRestrictedSeller, hasPermission } = require("../utils/permissionAccess");

const toNumber = (value) => Number(value || 0);
const STOCK_ENTRY_DOCUMENT_TYPE = "STOCK_ENTRY";
const isSeller = isRestrictedSeller;
const STOCK_ENTRY_TEMPLATE_SHEET = "StockEntries";
const STOCK_ENTRY_TEMPLATE_INFO_SHEET = "Instructions";

const normalizeImportHeader = value => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const pickFirstValue = (row, keys = []) => {
  for (const key of keys) {
    const entry = Object.entries(row || {}).find(([header]) => normalizeImportHeader(header) === normalizeImportHeader(key));
    if (!entry || entry[1] == null) continue;
    const value = String(entry[1]).trim();
    if (value) return value;
  }
  return "";
};
const parseImportNumber = value => Number(String(value ?? "").replace(/[\s\u00a0\u202f]/g, "").replace(",", "."));

const isReasonableSpreadsheetYear = (date) => {
  const year = date.getUTCFullYear();
  return year >= 1900 && year <= 2100;
};

const buildIsoDate = (date) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  if (!isReasonableSpreadsheetYear(date)) return null;
  return date.toISOString();
};

const parseExcelSerialDate = (serialValue) => {
  const serial = Number(serialValue);
  if (!Number.isFinite(serial) || serial <= 0) return null;

  // Excel stores dates as days since 1899-12-30 in the default 1900 date system.
  const excelEpochUtc = Date.UTC(1899, 11, 30);
  const wholeDays = Math.floor(serial);
  const fractionalDay = serial - wholeDays;
  const milliseconds =
    wholeDays * 24 * 60 * 60 * 1000 +
    Math.round(fractionalDay * 24 * 60 * 60 * 1000);

  return new Date(excelEpochUtc + milliseconds);
};

const parseCalendarDate = (year, month, day) => {
  const date = new Date(Date.UTC(year,month-1,day));
  return date.getUTCFullYear()===year && date.getUTCMonth()===month-1 && date.getUTCDate()===day ? buildIsoDate(date) : null;
};
const parseOptionalDate = (value) => {
  if (value === null || value === undefined || value === "") return null;

  if (value instanceof Date) {
    return buildIsoDate(value);
  }

  if (typeof value === "number") {
    return buildIsoDate(parseExcelSerialDate(value));
  }

  const normalized = String(value).trim();
  if (!normalized) return null;

  if (/^\d+(\.\d+)?$/.test(normalized)) {
    const numericValue = Number(normalized);

    if (numericValue >= 59 && numericValue <= 60000) {
      return buildIsoDate(parseExcelSerialDate(numericValue));
    }

    if (/^\d{8}$/.test(normalized)) {
      const year = Number(normalized.slice(0, 4));
      const month = Number(normalized.slice(4, 6));
      const day = Number(normalized.slice(6, 8));
      return parseCalendarDate(year,month,day);
    }

    return null;
  }

  const frenchStyleMatch = normalized.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (frenchStyleMatch) {
    const [, dayRaw, monthRaw, yearRaw] = frenchStyleMatch;
    return parseCalendarDate(Number(yearRaw),Number(monthRaw),Number(dayRaw));
  }

  const iso = normalized.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(iso) return parseCalendarDate(Number(iso[1]),Number(iso[2]),Number(iso[3]));
  return buildIsoDate(new Date(normalized));
};

const parseRequiredPositiveNumber = (value) => {
  const amount = parseImportNumber(value);
  return Number.isFinite(amount) && Number.isInteger(amount) && amount > 0 ? amount : null;
};

const resolveStockEntryFlowCodes = (sourceType, operationType = "IN") => {
  const normalizedOperationType = operationType === "OUT" ? "OUT" : "IN";
  if (sourceType === "DIRECT" && normalizedOperationType === "OUT") {
    return ["DIRECT_STOCK_EXIT", "STOCK_EXIT"];
  }
  if (sourceType === "DIRECT") {
    return ["DIRECT_STOCK_ENTRY", "STOCK_ENTRY"];
  }
  if (normalizedOperationType === "OUT") {
    return ["STOCK_EXIT"];
  }
  return ["STOCK_ENTRY"];
};

const mapStockEntryStatus = (rawStatus, approvals = []) => {
  if (!approvals.length) return rawStatus;
  if (rawStatus === "POSTED") return rawStatus;
  if (approvals.some((item) => item.status === "REJECTED")) return "REJECTED";
  if (rawStatus === "APPROVED") return rawStatus;
  return "SUBMITTED";
};

const decorateStockEntriesWithApprovals = async (records, { includeApprovals = true } = {}) => {
  const list = Array.isArray(records) ? records.filter(Boolean) : records ? [records] : [];
  if (!list.length) return Array.isArray(records) ? [] : records;

  const approvalMap = await getDocumentApprovalMap(
    list[0].tenantId,
    STOCK_ENTRY_DOCUMENT_TYPE,
    list.map((item) => item.id),
  );

  const mapped = list.map((item) => {
    const approvals = approvalMap.get(item.id) || [];
    return {
      ...item,
      rawStatus: item.status,
      status: mapStockEntryStatus(item.status, approvals),
      ...(includeApprovals ? { approvals } : {}),
    };
  });

  return Array.isArray(records) ? mapped : mapped[0];
};

const canModifyStockEntry = async (tenantId, entry) => {
  if (entry.sourceType !== "DIRECT" || entry.status !== "PENDING") return false;
  return true;
};

const resetStockEntryApprovals = async (tenantId, entryId) => {
  await resetDocumentApprovals({
    tenantId,
    documentType: STOCK_ENTRY_DOCUMENT_TYPE,
    documentId: entryId,
  });
};

const hydrateStockEntriesWithCurrencyCodes = async (records) => {
  const list = Array.isArray(records)
    ? records.filter(Boolean)
    : records
      ? [records]
      : [];

  if (!list.length) {
    return Array.isArray(records) ? [] : records;
  }

  const hydrated = list.map((entry) => ({
    ...entry,
    items: (entry.items || []).map((item) => ({
      ...item,
      currencyCode: normalizeCurrencyCode(item.currencyCode),
    })),
  }));

  const withLots = await Promise.all(
    hydrated.map(async (entry) => ({
      ...entry,
      items: await attachStockEntryLots(entry.items || []),
    })),
  );

  return Array.isArray(records) ? withLots : withLots[0];
};

const normalizeStockEntryItems = (items = [], operationType = "IN") =>
  items.map((item) => {
    const rawQuantity = Math.abs(toNumber(item.quantity));
    const quantity = operationType === "OUT" ? -rawQuantity : rawQuantity;

    return {
      productId: item.productId,
      unitId: item.unitId,
      quantity,
      unitCost: item.unitCost,
      batchNumber: item.batchNumber ? String(item.batchNumber).trim() : null,
      expiryDate: item.expiryDate || null,
      manufacturedAt: item.manufacturedAt || null,
    };
  });

const buildQuantityMap = (items = []) =>
  items.reduce((accumulator, item) => {
    const key = `${item.productId}:${item.unitId || ""}`;
    return {
      ...accumulator,
      [key]: (accumulator[key] || 0) + Math.abs(toNumber(item.quantity)),
    };
  }, {});

const hasQuantityMismatch = (expectedItems = [], actualItems = []) => {
  const expected = buildQuantityMap(expectedItems);
  const actual = buildQuantityMap(actualItems);
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);

  for (const key of keys) {
    if ((expected[key] || 0) !== (actual[key] || 0)) {
      return true;
    }
  }

  return false;
};

const getStockEntryOperationType = (entry) =>
  Array.isArray(entry?.items) && entry.items.some((item) => Number(item.quantity || 0) < 0) ? "OUT" : "IN";

const getStockEntryApprovalConfig = async (tenantId, sourceType, operationType = "IN") => {
  const flow = await loadApprovalFlow(tenantId, resolveStockEntryFlowCodes(sourceType, operationType));
  return {
    flow,
    requiresApproval: Boolean(flow?.steps?.length),
  };
};

const stockEntryInclude = {
  store: true,
  storageZone: true,
  createdBy: true,
  approvedBy: true,
  items: { include: { product: true, unit: true } },
};

const loadStockEntryById = (tenantId, id) =>
  prisma.stockEntry.findFirst({
    where: { id, tenantId },
    include: stockEntryInclude,
  });

const notifyCurrentStockEntryApprover = async (entry) => {
  try {
    const approvals = await getDocumentApprovals(
      entry.tenantId,
      STOCK_ENTRY_DOCUMENT_TYPE,
      entry.id,
    );
    const currentStep = approvals.find((item) => item.status === "PENDING");
    if (!currentStep) return;

    await notifyStockEntryApprovalStep({
      stockEntry: entry,
      approval: currentStep,
    });
  } catch (error) {
    console.error("[APPROVAL][EMAIL][STOCK_ENTRY]", {
      documentId: entry?.id || null,
      message: error.message || String(error),
    });
  }
};

const processStockEntryApprovalDecision = async ({
  tenantId,
  entryId,
  user,
  decision,
  note = null,
}) => {
  const entry = await loadStockEntryById(tenantId, entryId);
  if (!entry) {
    throw Object.assign(new Error("Stock entry not found."), { status: 404 });
  }

  const approvalConfig = await getStockEntryApprovalConfig(
    tenantId,
    entry.sourceType,
    getStockEntryOperationType(entry),
  );

  const normalizedDecision = String(decision || "").trim().toUpperCase();

  if (normalizedDecision === "APPROVED") {
    if (approvalConfig.requiresApproval) {
      const approvalDecision = await decideDocumentApproval({
        tenantId,
        documentType: STOCK_ENTRY_DOCUMENT_TYPE,
        documentId: entryId,
        user,
        decision: "APPROVED",
        note,
      });

      let updated = entry;
      if (approvalDecision.lifecycleStatus === "APPROVED" && entry.status !== "APPROVED") {
        updated = await prisma.stockEntry.update({
          where: { id: entryId },
          data: {
            status: "APPROVED",
            approvedById: user.id,
            approvedAt: new Date(),
          },
          include: stockEntryInclude,
        });

        emitToStore(entry.storeId || user.storeId, "stock:entry:approved", {
          id: updated.id,
          status: updated.status,
          storeId: entry.storeId || user.storeId,
        });
      } else {
        updated = await loadStockEntryById(tenantId, entryId);
      }

      if (approvalDecision.lifecycleStatus === "SUBMITTED") {
        await notifyCurrentStockEntryApprover(updated);
      }

      return {
        entry: await decorateStockEntriesWithApprovals(
          await hydrateStockEntriesWithCurrencyCodes(updated),
        ),
        lifecycleStatus: approvalDecision.lifecycleStatus,
      };
    }

    if (entry.sourceType !== "DIRECT") {
      throw Object.assign(
        new Error("This stock entry does not require approval."),
        { status: 400 },
      );
    }

    const updated = await prisma.stockEntry.update({
      where: { id: entryId },
      data: {
        status: "APPROVED",
        approvedById: user.id,
        approvedAt: new Date(),
      },
      include: stockEntryInclude,
    });

    emitToStore(entry.storeId || user.storeId, "stock:entry:approved", {
      id: updated.id,
      status: updated.status,
      storeId: entry.storeId || user.storeId,
    });

    return {
      entry: await decorateStockEntriesWithApprovals(
        await hydrateStockEntriesWithCurrencyCodes(updated),
      ),
      lifecycleStatus: "APPROVED",
    };
  }

  if (!approvalConfig.requiresApproval) {
    throw Object.assign(
      new Error("This stock entry does not use approval workflow."),
      { status: 400 },
    );
  }

  await decideDocumentApproval({
    tenantId,
    documentType: STOCK_ENTRY_DOCUMENT_TYPE,
    documentId: entryId,
    user,
    decision: "REJECTED",
    note,
  });

  const updated = await prisma.stockEntry.update({
    where: { id: entryId },
    data: {
      status: "PENDING",
      approvedById: null,
      approvedAt: null,
    },
    include: stockEntryInclude,
  });

  return {
    entry: await decorateStockEntriesWithApprovals(
      await hydrateStockEntriesWithCurrencyCodes(updated),
    ),
    lifecycleStatus: "REJECTED",
  };
};

const createStockEntry = async (req, res) => {
  const {
    sourceType,
    sourceId,
    storeId,
    storageZoneId,
    receiptNumber,
    operationType,
    note,
    items,
  } = req.body || {};

  if (!sourceType || !storageZoneId) {
    return res.status(400).json({ message: "sourceType and storageZoneId required." });
  }

  const normalizedOperationType = operationType === "OUT" ? "OUT" : "IN";
  let sourceItems = Array.isArray(items) ? items : [];

  if (sourceType === "DIRECT" && normalizedOperationType === "OUT" && sourceItems.length) {
    try {
      sourceItems = await expandArticleItems({
        tenantId: req.user.tenantId,
        items: sourceItems,
      });
    } catch (error) {
      return sendErrorResponse(res, error, "Invalid stock output.");
    }
  }

  if (normalizedOperationType === "IN" && sourceItems.length) {
    try {
      sourceItems = await ensureComponentItems({
        tenantId: req.user.tenantId,
        items: sourceItems,
        message:
          "Les entrees en stock doivent etre saisies sur des produits composants.",
      });
    } catch (error) {
      return sendErrorResponse(res, error, "Invalid stock entry.");
    }
  }

  let resolvedStoreId = storeId;
  let deliveryNotePayload = null;
  const currencySettings = await loadTenantCurrencySettings(
    prisma,
    req.user.tenantId,
  );

  if (isSeller(req.user) && !req.user.storeId) {
    return res.status(400).json({
      message: "Le vendeur doit etre rattache a une boutique pour creer un mouvement.",
    });
  }

  if (sourceType === "PURCHASE_ORDER") {
    if (!sourceId) {
      return res.status(400).json({
        message: "sourceId is required for purchase order stock entries.",
      });
    }

    if (!receiptNumber) {
      return res.status(400).json({
        message: "receiptNumber is required for purchase order receptions.",
      });
    }

    const purchaseOrder = await prisma.purchaseOrder.findFirst({
      where: {
        id: sourceId,
        tenantId: req.user.tenantId,
      },
      include: {
        items: true,
        supplier: true,
      },
    });

    if (!purchaseOrder) {
      return res.status(404).json({ message: "Purchase order not found." });
    }

    if (purchaseOrder.status !== "SENT") {
      return res.status(400).json({
        message: "Only validated purchase orders can be received in stock.",
      });
    }

    if (!sourceItems.length) {
      sourceItems = purchaseOrder.items.map((item) => ({
        productId: item.productId,
        unitId: item.unitId,
        quantity: item.quantity,
        unitCost: item.unitPrice,
      }));
    }

    if (!sourceItems.length) {
      return res.status(400).json({
        message: "No items available to receive from this purchase order.",
      });
    }

    const normalizedItems = normalizeStockEntryItems(sourceItems, normalizedOperationType);

    if (hasQuantityMismatch(purchaseOrder.items, normalizedItems) && !note) {
      return res.status(400).json({
        message:
          "Add a description when the reception quantities differ from the purchase order.",
      });
    }

    resolvedStoreId = resolvedStoreId || purchaseOrder.storeId;
    deliveryNotePayload = {
      supplierId: purchaseOrder.supplierId,
      purchaseOrderId: purchaseOrder.id,
      code: receiptNumber,
      note,
      items: normalizedItems.map((item) => {
        const matchingItem = purchaseOrder.items.find(
          (orderItem) =>
            orderItem.productId === item.productId &&
            String(orderItem.unitId || "") === String(item.unitId || ""),
        );

        return {
          tenantId: req.user.tenantId,
          productId: item.productId,
          unitId: item.unitId,
          orderedQty: matchingItem?.quantity ?? Math.abs(item.quantity),
          deliveredQty: Math.abs(item.quantity),
        };
      }),
    };
  }

  if (!sourceItems.length) {
    return res.status(400).json({ message: "items array required." });
  }

  if (isSeller(req.user) && resolvedStoreId && resolvedStoreId !== req.user.storeId) {
    return res.status(403).json({
      message: "Le vendeur ne peut creer des mouvements que pour sa propre boutique.",
    });
  }

  if (isSeller(req.user)) {
    resolvedStoreId = req.user.storeId;
  }

  if (isSeller(req.user)) {
    const scopedZone = await prisma.storageZone.findFirst({
      where: {
        id: storageZoneId,
        tenantId: req.user.tenantId,
        storeId: req.user.storeId,
      },
      select: { id: true },
    });

    if (!scopedZone) {
      return res.status(403).json({
        message: "Le vendeur ne peut utiliser qu'une zone de sa propre boutique.",
      });
    }
  }

  const normalizedItems = normalizeStockEntryItems(sourceItems, normalizedOperationType);
  const hasNegativeItem = normalizedItems.some((item) => item.quantity < 0);
  const hasPositiveItem = normalizedItems.some((item) => item.quantity > 0);

  if (hasNegativeItem && hasPositiveItem) {
    return res.status(400).json({
      message: "All stock entry items must move in the same direction.",
    });
  }

  if (sourceType !== "DIRECT" && hasNegativeItem) {
    return res.status(400).json({
      message: "Only direct operations can create stock outputs.",
    });
  }

  await ensureInventoryLotTables();
  const approvalConfig = await getStockEntryApprovalConfig(
    req.user.tenantId,
    sourceType,
    normalizedOperationType,
  );
  const status = sourceType === "DIRECT" || approvalConfig.requiresApproval ? "PENDING" : "APPROVED";

  const entry = await prisma.stockEntry.create({
    data: {
      tenantId: req.user.tenantId,
      sourceType,
      sourceId,
      storeId: resolvedStoreId,
      storageZoneId,
      note,
      createdById: req.user.id,
      status,
      items: Array.isArray(sourceItems)
        ? {
            create: normalizedItems.map((item) => ({
              tenantId: req.user.tenantId,
              productId: item.productId,
              unitId: item.unitId,
              quantity: item.quantity,
              unitCost: item.unitCost,
            })),
          }
        : undefined,
    },
    include: { items: true },
  });
  await setCurrencyCodes(
    prisma,
    "stockEntryItems",
    (entry.items || []).map((item) => item.id),
    currencySettings.primaryCurrencyCode,
  );
  await setStockEntryItemLots(prisma, req.user.tenantId, entry.items || [], normalizedItems);
  if (approvalConfig.requiresApproval) {
    await prepareDocumentApprovals({
      tenantId: req.user.tenantId,
      documentType: STOCK_ENTRY_DOCUMENT_TYPE,
      documentId: entry.id,
      flowCodes: resolveStockEntryFlowCodes(sourceType, normalizedOperationType),
    });
    await notifyCurrentStockEntryApprover(
      await loadStockEntryById(req.user.tenantId, entry.id),
    );
  }

  if (deliveryNotePayload?.supplierId) {
    await prisma.deliveryNote.create({
      data: {
        tenantId: req.user.tenantId,
        supplierId: deliveryNotePayload.supplierId,
        purchaseOrderId: deliveryNotePayload.purchaseOrderId,
        code: deliveryNotePayload.code,
        note: deliveryNotePayload.note,
        receivedById: req.user.id,
        status: "PENDING",
        items: {
          create: deliveryNotePayload.items,
        },
      },
    });
  }

  if (entry.storeId) {
    emitToStore(entry.storeId, "stock:entry:created", {
      id: entry.id,
      status: entry.status,
      storeId: entry.storeId,
      sourceType: entry.sourceType,
    });
  }

  return res.status(201).json(
    await decorateStockEntriesWithApprovals({
      ...entry,
      items: (entry.items || []).map((item) => ({
        ...item,
        currencyCode: currencySettings.primaryCurrencyCode,
      })),
    }),
  );
};

const downloadStockEntryTemplate = async (_req, res) =>
  sendWorkbook(res, "template-entrees-directes-stock", [
    {
      name: STOCK_ENTRY_TEMPLATE_SHEET,
      rows: [
        {"Type entrée":"DIRECT","Référence":"ENT-001","Boutique":"Boutique Gombe","Zone de stockage":"Dépôt principal","Code composant":"PROD0001","Composant":"Pain sandwich","Faire de ce composant un article":"Yes","Quantité":120,"Unité":"Pièce","Coût unitaire":0.35,"Numéro de lot":"LOT-PAIN-001","Date de fabrication":"2026-12-01","Date d’expiration":"2027-01-01","Numéro de bon de réception":"BR-001","Note":"Réception de plusieurs composants"},
        {"Type entrée":"DIRECT","Référence":"ENT-001","Boutique":"Boutique Gombe","Zone de stockage":"Dépôt principal","Code composant":"PROD0002","Composant":"Saucisse fumée","Faire de ce composant un article":"No","Quantité":60,"Unité":"Pièce","Coût unitaire":0.6,"Numéro de lot":"LOT-SAUC-001","Date de fabrication":"2026-12-01","Date d’expiration":"2027-01-01","Numéro de bon de réception":"BR-001","Note":"Réception de plusieurs composants"},
      ],
    },
    {
      name: STOCK_ENTRY_TEMPLATE_INFO_SHEET,
      rows: [
        {champ:"Une ligne par composant",obligatoire:"Oui",description:"Remplacez les exemples dans StockEntries, ajoutez autant de lignes que nécessaire. Le fichier peut contenir plusieurs composants et plusieurs entrées. Ne modifiez pas le nom de cette feuille."},
        {champ:"Type entrée",obligatoire:"Non",description:"DIRECT uniquement. Vide = DIRECT. L’import ne valide pas automatiquement les mouvements : le circuit habituel de validation reste applicable."},
        {champ:"Référence",obligatoire:"Conseillé",description:"Même référence + même boutique + même zone = une seule entrée avec plusieurs composants. Référence différente = une autre entrée. Sans référence, chaque ligne crée une entrée distincte."},
        {champ:"Boutique / Zone de stockage",obligatoire:"Oui",description:"Noms des éléments existants. Répétez ces informations sur chaque ligne. La zone doit appartenir à la boutique."},
        {champ:"Code composant / Composant",obligatoire:"Au moins un",description:"Composant existant et actif. Utilisez de préférence son code exact. Si le code et le nom sont renseignés, ils doivent désigner le même composant."},
        {champ:"Faire de ce composant un article",obligatoire:"Non",description:"Yes = créer un article de vente composé de 1 unité de ce composant (permission settings.create nécessaire). No ou vide = entrée de stock uniquement. Oui/Non sont aussi acceptés. Le composant et son stock restent conservés ; un article déjà lié n’est pas recréé."},
        {champ:"Quantité",obligatoire:"Oui",description:"Nombre entier strictement positif dans l’unité indiquée."},
        {champ:"Unité",obligatoire:"Non",description:"Nom ou symbole d’une unité existante. Si vide, l’unité de gestion du composant est utilisée."},
        {champ:"Coût unitaire",obligatoire:"Non",description:"Montant positif ou nul, dans la devise principale de l’entreprise. Les décimales avec virgule ou point sont acceptées. Vide = 0."},
        {champ:"Numéro de lot",obligatoire:"Non",description:"Numéro de lot de cette ligne. Un même composant peut avoir plusieurs lignes pour des lots différents."},
        {champ:"Date de fabrication / Date d’expiration",obligatoire:"Non",description:"Date Excel, AAAA-MM-JJ ou JJ/MM/AAAA. L’expiration ne doit pas précéder la fabrication."},
        {champ:"Numéro de bon de réception",obligatoire:"Non",description:"Identique pour toutes les lignes d’une entrée. Conservé dans la note de l’entrée directe."},
        {champ:"Note",obligatoire:"Non",description:"Commentaire commun aux lignes d’une même entrée. Répétez la même note ou laissez vide sur les autres lignes."},
      ],
    },
  ]);

const importStockEntries = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: "Fichier Excel requis." });
  }

  if (isSeller(req.user) && !req.user.storeId) {
    return res.status(400).json({
      message: "Le vendeur doit etre rattache a une boutique pour importer des mouvements.",
    });
  }

  const currencySettings = await loadTenantCurrencySettings(
    prisma,
    req.user.tenantId,
  );

  try {
    const rows = readSheetRows(req.file.buffer, STOCK_ENTRY_TEMPLATE_SHEET);
    if (!rows.length) return res.status(400).json({message:"Aucune ligne à importer. Remplissez la feuille StockEntries du modèle Excel."});
    const groupedEntries = new Map();
    const invalidGroups = new Set();
    const errors = [];

    for (const [index, row] of rows.entries()) {
      const line = index + 2;
      const entryType = pickFirstValue(row, [
        "type entree",
        "Type entree",
        "type",
        "Type",
        "sourceType",
        "SourceType",
      ]);
      const reference =
        pickFirstValue(row, ["reference", "Reference", "document", "Document"]) ||
        `IMPORT-${line}`;
      const storeName = pickFirstValue(row, ["boutique", "Boutique", "store", "Store"]);
      const zoneName = pickFirstValue(row, ["zone", "Zone", "zone stockage", "Zone stockage", "Zone de stockage"]);
      const productCode = pickFirstValue(row, [
        "Code composant",
        "code produit",
        "Code produit",
        "sku",
        "SKU",
      ]);
      const productName = pickFirstValue(row, [
        "Composant",
        "produit",
        "Produit",
        "product",
        "Product",
      ]);
      const unitName = pickFirstValue(row, ["unite", "Unite", "unit", "Unit"]);
      const rawGroupKey = [reference, storeName, zoneName].map(value=>String(value).trim().toLowerCase()).join("::");
      const reject = error => {invalidGroups.add(rawGroupKey);errors.push(error);};
      const articleChoice = pickFirstValue(row,["Faire de ce composant un article","Faire de ce produit un article","Créer un article","createArticle"]).toLowerCase();
      if(!["","yes","no","oui","non"].includes(articleChoice)) {reject({line,identifier:reference,message:"La colonne Faire de ce composant un article doit contenir Yes ou No."});continue;}
      const createArticle = ["yes","oui"].includes(articleChoice);
      if(createArticle && !hasPermission(req.user,"settings.create")) {reject({line,identifier:reference,message:"La permission settings.create est nécessaire pour créer un article depuis ce composant."});continue;}
      const quantity = parseRequiredPositiveNumber(
        pickFirstValue(row, ["qte", "Qte", "quantite", "Quantite", "quantity", "Quantity"]),
      );

      if (entryType && String(entryType).trim().toUpperCase() !== "DIRECT") {
        reject({
          line,
          identifier: reference,
          message:
            "Seules les entrees directes sont autorisees dans ce template. Utilisez DIRECT.",
        });
        continue;
      }

      if (!storeName || !zoneName || (!productCode && !productName) || quantity === null) {
        if (Object.values(row || {}).some((value) => String(value || "").trim() !== "")) {
          reject({
            line,
            identifier: productCode || productName || reference,
            message:
              "Boutique, zone, composant et quantité entière positive sont requis pour chaque ligne.",
          });
        }
        continue;
      }

      const store = await prisma.store.findFirst({
        where: {
          tenantId: req.user.tenantId,
          name: { equals: storeName, mode: "insensitive" },
        },
        select: { id: true, name: true },
      });

      if (!store) {
        reject({
          line,
          identifier: reference,
          message: `Boutique introuvable: ${storeName}.`,
        });
        continue;
      }

      if (isSeller(req.user) && store.id !== req.user.storeId) {
        reject({
          line,
          identifier: reference,
          message: "Le vendeur ne peut importer que pour sa propre boutique.",
        });
        continue;
      }

      const zone = await prisma.storageZone.findFirst({
        where: {
          tenantId: req.user.tenantId,
          storeId: store.id,
          name: { equals: zoneName, mode: "insensitive" },
        },
        select: { id: true, name: true, storeId: true },
      });

      if (!zone) {
        reject({
          line,
          identifier: reference,
          message: `Zone introuvable dans ${store.name}: ${zoneName}.`,
        });
        continue;
      }

      const product = await prisma.product.findFirst({
        where: {tenantId:req.user.tenantId,kind:"COMPONENT",isActive:true,...(productCode ? {sku:{equals:productCode,mode:"insensitive"}} : {name:{equals:productName,mode:"insensitive"}})},
        select: {id:true,name:true,sku:true,saleUnitId:true,stockUnitId:true},
      });
      if(!product) {reject({line,identifier:productCode || productName,message:"Composant actif introuvable."});continue;}
      if(productName && product.name.trim().toLowerCase() !== productName.trim().toLowerCase()) {reject({line,identifier:productCode,message:"Le code et le nom ne correspondent pas au même composant."});continue;}
      const costValue = pickFirstValue(row,["cout unitaire","unitCost"]);
      const unitCost = costValue ? parseImportNumber(costValue) : 0;
      const expiryValue = pickFirstValue(row,["date expiration","Date d’expiration","expiryDate"]);
      const manufacturedValue = pickFirstValue(row,["date fabrication","Date de fabrication","manufacturedAt"]);
      const expiryDate = parseOptionalDate(expiryValue), manufacturedAt = parseOptionalDate(manufacturedValue);
      if(!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 99999999.99) {reject({line,identifier:product.sku,message:"Coût unitaire invalide : indiquez un montant positif ou nul."});continue;}
      if((expiryValue && !expiryDate) || (manufacturedValue && !manufacturedAt) || (expiryDate && manufacturedAt && new Date(expiryDate) < new Date(manufacturedAt))) {reject({line,identifier:product.sku,message:"Dates de lot invalides : vérifiez les dates et leur ordre."});continue;}
      let unitId = product.saleUnitId || product.stockUnitId || null;
      if(unitName) {
        const unit = await prisma.unitOfMeasure.findFirst({where:{tenantId:req.user.tenantId,OR:[{name:{equals:unitName,mode:"insensitive"}},{symbol:{equals:unitName,mode:"insensitive"}}]},select:{id:true}});
        if(!unit) {reject({line,identifier:product.sku,message:"Unité introuvable : " + unitName});continue;}
        unitId = unit.id;
      }
      if(!unitId) {reject({line,identifier:product.sku,message:"Aucune unité de gestion disponible pour ce composant."});continue;}
      const note = pickFirstValue(row,["note","commentaire"]);
      const receiptNumber = pickFirstValue(row,["Numéro de bon de réception","bon reception","receiptNumber"]);
      const groupKey = reference + "::" + store.id + "::" + zone.id;
      const group = groupedEntries.get(groupKey) || {reference,rawGroupKey,storeId:store.id,storageZoneId:zone.id,note:null,receiptNumber:null,rows:[]};
      if((note && group.note && note !== group.note) || (receiptNumber && group.receiptNumber && receiptNumber !== group.receiptNumber)) {reject({line,identifier:reference,message:"Des notes ou numéros de bon différents utilisent la même référence. Corrigez les lignes ou utilisez des références distinctes."});continue;}
      group.note ||= note || null;
      group.receiptNumber ||= receiptNumber || null;
      group.rows.push({line,productId:product.id,createArticle,unitId,quantity,unitCost,batchNumber:pickFirstValue(row,["lot","Numéro de lot","batch"]) || null,expiryDate,manufacturedAt});
      groupedEntries.set(groupKey,group);
    }

    let created = 0;

    for (const [, group] of groupedEntries.entries()) {
      if(invalidGroups.has(group.rawGroupKey)) {for(const row of group.rows) errors.push({line:row.line,identifier:group.reference,message:"Entrée non importée : corrigez les autres lignes de cette référence puis réimportez-la."});continue;}
      try {
        const scopedItems = await ensureComponentItems({
          tenantId: req.user.tenantId,
          items: group.rows,
          message:
            "Les entrees en stock doivent etre saisies sur des produits composants.",
        });
        const normalizedItems = normalizeStockEntryItems(scopedItems, "IN");
        await ensureInventoryLotTables();
        const approvalConfig = await getStockEntryApprovalConfig(
          req.user.tenantId,
          "DIRECT",
          "IN",
        );
        const entry = await prisma.$transaction(async (tx) => {
          const articleComponentIds = [...new Set(group.rows.filter(row=>row.createArticle).map(row=>row.productId))].sort();
          // Lock in a consistent order before creating articles, including
          // concurrent imports of the same component into different stores.
          for(const productId of articleComponentIds) await tx.$queryRawUnsafe('SELECT "id" FROM "products" WHERE "id"=$1 AND "tenantId"=$2 FOR UPDATE',productId,req.user.tenantId);
          for(const productId of articleComponentIds) {
            const component = await tx.product.findFirst({where:{id:productId,tenantId:req.user.tenantId,kind:"COMPONENT",isActive:true}});
            if(!component) throw new Error("Le composant n’est plus disponible. Actualisez le fichier avant de réimporter.");
            await ensureComponentArticle(tx,req.user,component);
          }
          const entry = await tx.stockEntry.create({
            data: {
              tenantId: req.user.tenantId,
              sourceType: "DIRECT",
              sourceId: null,
              storeId: group.storeId,
              storageZoneId: group.storageZoneId,
              note: [group.receiptNumber ? `Bon de réception : ${group.receiptNumber}` : "", group.note || `Import Excel ${group.reference}`].filter(Boolean).join("\n"),
              createdById: req.user.id,
              status: "PENDING",
              items: {
                create: normalizedItems.map((item) => ({
                  tenantId: req.user.tenantId,
                  productId: item.productId,
                  unitId: item.unitId,
                  quantity: item.quantity,
                  unitCost: item.unitCost,
                })),
              },
            },
            include: { items: true },
          });

          await setCurrencyCodes(
            tx,
            "stockEntryItems",
            (entry.items || []).map((item) => item.id),
            currencySettings.primaryCurrencyCode,
          );
          await setStockEntryItemLots(
            tx,
            req.user.tenantId,
            entry.items || [],
            normalizedItems,
          );

          return entry;
        }, {timeout:30000});

        if (approvalConfig.requiresApproval) {
          await prepareDocumentApprovals({
            tenantId: req.user.tenantId,
            documentType: STOCK_ENTRY_DOCUMENT_TYPE,
            documentId: entry.id,
            flowCodes: resolveStockEntryFlowCodes("DIRECT", "IN"),
          });
          await notifyCurrentStockEntryApprover(await loadStockEntryById(req.user.tenantId, entry.id));
        }

        if (entry.storeId) {
          emitToStore(entry.storeId, "stock:entry:created", {
            id: entry.id,
            status: entry.status,
            storeId: entry.storeId,
            sourceType: entry.sourceType,
          });
        }

        created += 1;
      } catch (error) {
        group.rows.forEach((row) => {
          errors.push({
            line: row.line,
            identifier: group.reference,
            message: error.message || "Impossible de creer cette entree de stock.",
          });
        });
      }
    }

    return res.json({
      message: "Import des entrees en stock termine.",
      created,
      failed: errors.length,
      errors,
    });
  } catch (error) {
    return res.status(500).json({
      message: error.message || "Impossible d'importer les entrees en stock.",
    });
  }
};

const listStockEntries = async (req, res) => {
  const {
    status,
    sourceType,
    operationType,
    storeId,
    storageZoneId,
    createdById,
    approvedById,
  } = req.query || {};
  const { page, pageSize, paginate, sortBy, sortDir, search, exportType } =
    parseListParams(req.query);

  const searchFilter = search
    ? {
        OR: [
          { note: contains(search) },
          { storageZone: { name: contains(search) } },
          { store: { name: contains(search) } },
          { createdBy: { firstName: contains(search) } },
          { createdBy: { lastName: contains(search) } },
          { approvedBy: { firstName: contains(search) } },
          { approvedBy: { lastName: contains(search) } },
        ],
      }
    : {};

  const createdAtFilter = buildDateRangeFilter(req.query, "createdAt");

  const where = {
    tenantId: req.user.tenantId,
    ...(status ? { status } : {}),
    ...(sourceType ? { sourceType } : {}),
    ...(operationType === "OUT"
      ? { items: { some: { quantity: { lt: 0 } } } }
      : operationType === "IN"
        ? { items: { some: { quantity: { gt: 0 } } } }
        : {}),
    ...(isSeller(req.user)
      ? {
          createdById: req.user.id,
          ...(req.user.storeId ? { storeId: req.user.storeId } : {}),
        }
      : storeId
        ? { storeId }
        : {}),
    ...(storageZoneId ? { storageZoneId } : {}),
    ...(isSeller(req.user) ? {} : createdById ? { createdById } : {}),
    ...(approvedById ? { approvedById } : {}),
    ...createdAtFilter,
    ...searchFilter,
  };

  const orderBy =
    buildOrderBy(sortBy, sortDir, {
      createdAt: "createdAt",
      status: "status",
      sourceType: "sourceType",
      approvedAt: "approvedAt",
      postedAt: "postedAt",
    }) || { createdAt: "desc" };

  if (exportType) {
    const data = await prisma.stockEntry.findMany({
      where,
      include: {
        store: true,
        storageZone: true,
        createdBy: true,
        approvedBy: true,
        items: true,
      },
      orderBy,
    });

    const rows = data.map((entry) => ({
      id: entry.id,
      sourceType: entry.sourceType,
      status: entry.status,
      store: entry.store?.name || "",
      storageZone: entry.storageZone?.name || "",
      itemsCount: entry.items?.length || 0,
      createdBy: [entry.createdBy?.firstName, entry.createdBy?.lastName]
        .filter(Boolean)
        .join(" "),
      approvedBy: [entry.approvedBy?.firstName, entry.approvedBy?.lastName]
        .filter(Boolean)
        .join(" "),
      createdAt: entry.createdAt,
      approvedAt: entry.approvedAt,
      postedAt: entry.postedAt,
    }));

    return sendExport(res, rows, "stock-entries", exportType);
  }

  if (!paginate) {
    const entries = await prisma.stockEntry.findMany({
      where,
      include: {
        store: true,
        storageZone: true,
        createdBy: true,
        approvedBy: true,
        items: { include: { product: true, unit: true } },
      },
      orderBy,
    });

    return res.json(
      await decorateStockEntriesWithApprovals(
        await hydrateStockEntriesWithCurrencyCodes(entries),
      ),
    );
  }

  const [total, entries] = await prisma.$transaction([
    prisma.stockEntry.count({ where }),
    prisma.stockEntry.findMany({
      where,
      include: {
        store: true,
        storageZone: true,
        createdBy: true,
        approvedBy: true,
        items: { include: { product: true, unit: true } },
      },
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return res.json({
    data: await decorateStockEntriesWithApprovals(
      await hydrateStockEntriesWithCurrencyCodes(entries),
    ),
    meta: buildMeta({ page, pageSize, total, sortBy, sortDir }),
  });
};

const getStockEntry = async (req, res) => {
  const { id } = req.params;

  const entry = await prisma.stockEntry.findFirst({
    where: {
      id,
      tenantId: req.user.tenantId,
      ...(isSeller(req.user)
        ? {
            createdById: req.user.id,
            ...(req.user.storeId ? { storeId: req.user.storeId } : {}),
          }
        : {}),
    },
    include: {
      store: true,
      storageZone: true,
      createdBy: true,
      approvedBy: true,
      items: { include: { product: true, unit: true } },
    },
  });

  if (!entry) {
    return res.status(404).json({ message: "Stock entry not found." });
  }

  return res.json(
    await decorateStockEntriesWithApprovals(
      await hydrateStockEntriesWithCurrencyCodes(entry),
    ),
  );
};

const getStockEntryPdf = async (req, res) => {
  const { id } = req.params;

  const entry = await prisma.stockEntry.findFirst({
    where: {
      id,
      tenantId: req.user.tenantId,
      ...(isSeller(req.user)
        ? {
            createdById: req.user.id,
            ...(req.user.storeId ? { storeId: req.user.storeId } : {}),
          }
        : {}),
    },
    include: {
      store: true,
      storageZone: true,
      createdBy: true,
      approvedBy: true,
      items: { include: { product: true, unit: true } },
    },
  });

  if (!entry) {
    return res.status(404).json({ message: "Stock entry not found." });
  }

  const hydratedEntry = await hydrateStockEntriesWithCurrencyCodes(entry);
  const currencySettings = await loadTenantCurrencySettings(
    prisma,
    req.user.tenantId,
  );
  const pdfBuffer = await buildStockEntryPdf(
    hydratedEntry,
    currencySettings,
    req.user.tenantName,
  );

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `inline; filename="stock-entry-${id}.pdf"`,
  );

  return res.send(pdfBuffer);
};

const updateStockEntry = async (req, res) => {
  const { id } = req.params;
  const {
    sourceId,
    storeId,
    storageZoneId,
    note,
    items,
    operationType,
  } = req.body || {};

  const entry = await prisma.stockEntry.findFirst({
    where: { id, tenantId: req.user.tenantId },
  });

  if (!entry) {
    return res.status(404).json({ message: "Stock entry not found." });
  }

  const canUpdate = hasScopedPermission({
    user: req.user,
    fullPermission: "movements.update",
    ownPermission: "movements.update_own_draft",
    ownerId: entry.createdById,
    status: entry.status,
    allowedStatuses: ["PENDING"],
  });

  if (!canUpdate) {
    return res.status(403).json({
      message: "Vous n'avez pas la permission de modifier ce mouvement.",
    });
  }

  if (isSeller(req.user) && entry.createdById !== req.user.id) {
    return res.status(403).json({
      message: "Le vendeur ne peut modifier que ses propres mouvements.",
    });
  }

  if (!(await canModifyStockEntry(req.user.tenantId, entry))) {
    return res.status(400).json({
      message: "Only pending direct stock entries can be edited.",
    });
  }

  await resetStockEntryApprovals(req.user.tenantId, id);

  if (!storageZoneId) {
    return res.status(400).json({ message: "storageZoneId required." });
  }
  if (!Array.isArray(items) || !items.length) {
    return res.status(400).json({ message: "items array required." });
  }

  if (isSeller(req.user)) {
    if (storeId && storeId !== req.user.storeId) {
      return res.status(403).json({
        message: "Le vendeur ne peut modifier des mouvements que pour sa propre boutique.",
      });
    }

    const scopedZone = await prisma.storageZone.findFirst({
      where: {
        id: storageZoneId,
        tenantId: req.user.tenantId,
        storeId: req.user.storeId,
      },
      select: { id: true },
    });

    if (!scopedZone) {
      return res.status(403).json({
        message: "Le vendeur ne peut utiliser qu'une zone de sa propre boutique.",
      });
    }
  }

  let sourceItems = items;
  if (operationType === "OUT") {
    try {
      sourceItems = await expandArticleItems({
        tenantId: req.user.tenantId,
        items,
      });
    } catch (error) {
      return sendErrorResponse(res, error, "Invalid stock entry.");
    }
  }

  if (operationType !== "OUT") {
    try {
      sourceItems = await ensureComponentItems({
        tenantId: req.user.tenantId,
        items: sourceItems,
        message:
          "Les entrees en stock doivent etre saisies sur des produits composants.",
      });
    } catch (error) {
      return sendErrorResponse(res, error, "Invalid stock entry.");
    }
  }

  const normalizedItems = normalizeStockEntryItems(
    sourceItems,
    operationType === "OUT" ? "OUT" : "IN",
  );
  await ensureInventoryLotTables();
  const currencySettings = await loadTenantCurrencySettings(
    prisma,
    req.user.tenantId,
  );

  await prisma.stockEntryItem.deleteMany({
    where: { stockEntryId: id },
  });

  const updated = await prisma.stockEntry.update({
    where: { id },
    data: {
      sourceId,
      storeId: isSeller(req.user) ? req.user.storeId : storeId,
      storageZoneId,
      note,
      items: {
        create: normalizedItems.map((item) => ({
          tenantId: req.user.tenantId,
          productId: item.productId,
          unitId: item.unitId,
          quantity: item.quantity,
          unitCost: item.unitCost,
        })),
      },
    },
    include: {
      store: true,
      storageZone: true,
      createdBy: true,
      approvedBy: true,
      items: { include: { product: true, unit: true } },
    },
  });
  await setCurrencyCodes(
    prisma,
    "stockEntryItems",
    (updated.items || []).map((item) => item.id),
    currencySettings.primaryCurrencyCode,
  );
  await setStockEntryItemLots(prisma, req.user.tenantId, updated.items || [], normalizedItems);

  return res.json(
    await decorateStockEntriesWithApprovals({
      ...updated,
      items: (updated.items || []).map((item) => ({
        ...item,
        currencyCode: currencySettings.primaryCurrencyCode,
      })),
    }),
  );
};

const deleteStockEntry = async (req, res) => {
  const { id } = req.params;

  const entry = await prisma.stockEntry.findFirst({
    where: { id, tenantId: req.user.tenantId },
  });

  if (!entry) {
    return res.status(404).json({ message: "Stock entry not found." });
  }

  const canDelete = hasScopedPermission({
    user: req.user,
    fullPermission: "movements.delete",
    ownPermission: "movements.delete_own_draft",
    ownerId: entry.createdById,
    status: entry.status,
    allowedStatuses: ["PENDING"],
  });

  if (!canDelete) {
    return res.status(403).json({
      message: "Vous n'avez pas la permission de supprimer ce mouvement.",
    });
  }

  if (isSeller(req.user) && entry.createdById !== req.user.id) {
    return res.status(403).json({
      message: "Le vendeur ne peut supprimer que ses propres mouvements.",
    });
  }

  if (!(await canModifyStockEntry(req.user.tenantId, entry))) {
    return res.status(400).json({
      message: "Only pending direct stock entries can be deleted.",
    });
  }

  await prisma.stockEntry.delete({ where: { id } });
  return res.json({ message: "Stock entry deleted." });
};

const devalidateStockEntry = async (req, res) => {
  const { id } = req.params;

  const entry = await prisma.stockEntry.findFirst({
    where: { id, tenantId: req.user.tenantId },
    include: {
      store: true,
      storageZone: true,
      createdBy: true,
      approvedBy: true,
      items: { include: { product: true, unit: true } },
    },
  });

  if (!entry) {
    return res.status(404).json({ message: "Stock entry not found." });
  }

  if (entry.status === "POSTED") {
    return res.status(409).json({
      message: "A posted stock entry cannot be devalidated.",
    });
  }

  if (!["PENDING", "APPROVED"].includes(entry.status)) {
    return res.status(409).json({
      message: "This stock entry cannot be devalidated in its current state.",
    });
  }

  await resetStockEntryApprovals(req.user.tenantId, id);

  const updated = await prisma.stockEntry.update({
    where: { id },
    data: {
      status: "PENDING",
      approvedById: null,
      postedAt: null,
    },
    include: {
      store: true,
      storageZone: true,
      createdBy: true,
      approvedBy: true,
      items: { include: { product: true, unit: true } },
    },
  });

  const currencySettings = await loadTenantCurrencySettings(
    prisma,
    req.user.tenantId,
  );

  return res.json(
    await decorateStockEntriesWithApprovals({
      ...updated,
      items: (updated.items || []).map((item) => ({
        ...item,
        currencyCode: currencySettings.primaryCurrencyCode,
      })),
    }),
  );
};

const approveStockEntry = async (req, res) => {
  const { id } = req.params;
  const note = req.body?.note || null;

  if (isSeller(req.user)) {
    return res.status(403).json({
      message: "Le vendeur ne peut pas valider un mouvement de stock.",
    });
  }

  try {
    const result = await processStockEntryApprovalDecision({
      tenantId: req.user.tenantId,
      entryId: id,
      user: req.user,
      decision: "APPROVED",
      note,
    });
    return res.json(result.entry);
  } catch (error) {
    return sendErrorResponse(
      res,
      error,
      "Impossible de valider cette entree de stock.",
    );
  }
};

const rejectStockEntry = async (req, res) => {
  const { id } = req.params;
  const note = req.body?.note || null;

  if (isSeller(req.user)) {
    return res.status(403).json({
      message: "Le vendeur ne peut pas rejeter un mouvement de stock.",
    });
  }

  try {
    const result = await processStockEntryApprovalDecision({
      tenantId: req.user.tenantId,
      entryId: id,
      user: req.user,
      decision: "REJECTED",
      note,
    });
    return res.json(result.entry);
  } catch (error) {
    return sendErrorResponse(
      res,
      error,
      "Impossible de rejeter cette entree de stock.",
    );
  }
};

const postStockEntry = async (req, res) => {
  const { id } = req.params;

  if (isSeller(req.user)) {
    return res.status(403).json({
      message: "Le vendeur ne peut pas poster un mouvement de stock.",
    });
  }

  const entry = await prisma.stockEntry.findUnique({
    where: { id },
    include: { items: true },
  });

  if (!entry || entry.tenantId !== req.user.tenantId) {
    return res.status(404).json({ message: "Stock entry not found." });
  }

  if (entry.status === "POSTED") {
    return res.status(400).json({ message: "Stock entry already posted." });
  }

  if (entry.status !== "APPROVED") {
    return res.status(403).json({ message: "Stock entry must be approved first." });
  }

  const storageZone = await prisma.storageZone.findUnique({
    where: { id: entry.storageZoneId },
  });

  if (!storageZone) {
    return res.status(400).json({ message: "Invalid storageZoneId." });
  }
  if (!storageZone.storeId) {
    return res.status(400).json({ message: "Storage zone must be linked to a store." });
  }

  for (const item of entry.items) {
    const quantity = toNumber(item.quantity);
    const movementType = quantity >= 0 ? "IN" : "OUT";
    const absoluteQuantity = Math.abs(quantity);
    const [lotMeta] = await attachStockEntryLots([item]);

    const existingInventory = await prisma.inventory.findUnique({
      where: {
        storageZoneId_productId: {
          storageZoneId: entry.storageZoneId,
          productId: item.productId,
        },
      },
    });

    if (quantity < 0 && (!existingInventory || toNumber(existingInventory.quantity) < absoluteQuantity)) {
      return res.status(400).json({
        message: "Insufficient stock to post this direct output.",
      });
    }

    if (quantity >= 0) {
      await incrementInventoryLot(prisma, {
        tenantId: entry.tenantId,
        storeId: storageZone.storeId,
        storageZoneId: entry.storageZoneId,
        productId: item.productId,
        quantity: absoluteQuantity,
        batchNumber: lotMeta?.batchNumber || null,
        expiryDate: lotMeta?.expiryDate || null,
        manufacturedAt: lotMeta?.manufacturedAt || null,
        unitCost: item.unitCost,
      });
    } else {
      await consumeInventoryLotsFefo(prisma, {
        tenantId: entry.tenantId,
        storeId: storageZone.storeId,
        storageZoneId: entry.storageZoneId,
        productId: item.productId,
        quantity: absoluteQuantity,
      });
    }

    await prisma.inventoryMovement.create({
      data: {
        tenantId: entry.tenantId,
        productId: item.productId,
        storageZoneId: entry.storageZoneId,
        quantity: absoluteQuantity,
        movementType,
        sourceType: entry.sourceType,
        sourceId: entry.id,
        createdById: req.user.id,
      },
    });
  }

  const updated = await prisma.stockEntry.update({
    where: { id },
    data: { status: "POSTED", postedAt: new Date() },
  });

  if (storageZone.storeId) {
    emitToStore(storageZone.storeId, "stock:entry:posted", {
      id: updated.id,
      status: updated.status,
      storeId: storageZone.storeId,
    });
  }

  await emitLotExpiryNotifications(entry.tenantId);

  return res.json(updated);
};

module.exports = {
  downloadStockEntryTemplate,
  importStockEntries,
  listStockEntries,
  getStockEntry,
  getStockEntryPdf,
  createStockEntry,
  updateStockEntry,
  deleteStockEntry,
  approveStockEntry,
  rejectStockEntry,
  devalidateStockEntry,
  postStockEntry,
  processStockEntryApprovalDecision,
};

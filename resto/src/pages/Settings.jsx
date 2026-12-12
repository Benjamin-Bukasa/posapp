import { RestaurantPrinterModal } from "../components/ui/restaurantServicePanel";
import useRestaurantPrinterStore from "../stores/restaurantPrinterStore";
import { printRestaurantClosure } from "../utils/restaurantClosure";
import { canRestaurant } from "../utils/restaurantPermissions";
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  CircleHelp,
  Gift,
  LogOut,
  MonitorCog,
  Moon,
  Printer,
  Shield,
  Store,
  Sun,
  UserCog,
  Wallet,
  Warehouse,
} from "lucide-react";
import Button from "../components/ui/button";
import CashMovementModal from "../components/ui/cashMovementModal";
import CashSessionModal from "../components/ui/cashSessionModal";
import Input from "../components/ui/input";
import { apiGet, apiPatch, apiPost, buildQuery } from "../services/apiClient";
import useAuthStore from "../stores/authStore";
import useCurrencyStore from "../stores/currencyStore";
import useReceiptSettingsStore from "../stores/receiptSettingsStore";
import useThemeStore from "../stores/themeStore";
import useToastStore from "../stores/toastStore";
import useUserPreferenceStore from "../stores/userPreferenceStore";
import { COLOR_OPTIONS, COLOR_PRESETS } from "../utils/appearance";
import {
  buildSecondaryRateLabel,
  formatPrimaryAmount,
  formatSecondaryAmount,
  hasSecondaryCurrency,
} from "../utils/currency";
import {
  printReceiptViaLocalService,
} from "../utils/localPrintService";
import { shouldSkipPermissionToast } from "../utils/permissionErrors";
import { hasAnyPermission } from "../utils/permissions";
import printSaleReceipt from "../utils/printSaleReceipt";

const settingsCardClassName =
  "rounded-xl border border-border bg-surface p-4 shadow-sm";

const displayValue = (value, fallback = "Non renseigne") => {
  if (value === null || value === undefined || value === "") return fallback;
  return value;
};

const themeLabel = (theme) => (theme === "dark" ? "Sombre" : "Clair");

function Settings() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const changePassword = useAuthStore((state) => state.changePassword);
  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);
  const primaryColor = useThemeStore((state) => state.primaryColor);
  const secondaryColor = useThemeStore((state) => state.secondaryColor);
  const accentColor = useThemeStore((state) => state.accentColor);
  const setPalette = useThemeStore((state) => state.setPalette);
  const currencySettings = useCurrencyStore((state) => state.settings);
  const loadCurrencySettings = useCurrencyStore((state) => state.loadSettings);
  const currencyLoading = useCurrencyStore((state) => state.loading);
  const receiptSettings = useReceiptSettingsStore((state) => state.settings);
  const loadReceiptSettings = useReceiptSettingsStore((state) => state.loadSettings);
  const showToast = useToastStore((state) => state.showToast);
  const preferences = useUserPreferenceStore((state) => state.preferences);
  const loadPreferences = useUserPreferenceStore((state) => state.loadPreferences);
  const savePreferences = useUserPreferenceStore((state) => state.savePreferences);
  const preferenceLoading = useUserPreferenceStore((state) => state.loading);
  const preferenceSaving = useUserPreferenceStore((state) => state.saving);

  const [restaurantPrintersOpen, setRestaurantPrintersOpen] = useState(false);
  const [printerForm, setPrinterForm] = useState({
    printerMode: "local_service",
    printerServiceUrl: "",
    printerName: "",
    autoPrintReceipt: true,
    autoPrintClosureTicket: true,
    autoPrintGeneralClosureTicket: true,
    showSecondaryAmounts: true,
  });
  const [ticketBusinessName,setTicketBusinessName]=useState("");
  const [savingTicketName,setSavingTicketName]=useState(false);
  const [closureTicketForm, setClosureTicketForm] = useState({
    closurePaperFormat: "80mm",
    closureHeaderText: "Rapport de cloture",
    closureFooterText: "Fin de cloture",
    showClosureHeaderText: true,
    showClosureFooterText: true,
    showClosureBusinessName: true,
    showClosureStoreName: true,
    showClosureCashier: true,
    showClosureDateTime: true,
    showClosureSummary: true,
    showClosureSalesTable: true,
    showClosureCanceledTable: true,
    showClosureGrandTotal: true,
  });
  const [appearanceForm, setAppearanceForm] = useState({
    primaryColor: "green",
    secondaryColor: "green",
    accentColor: "green",
  });
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [printTesting, setPrintTesting] = useState(false);
  const [zoneName, setZoneName] = useState("");
  const [cashSession, setCashSession] = useState(null);
  const [cashSessionLoading, setCashSessionLoading] = useState(false);
  const [cashSessionSubmitting, setCashSessionSubmitting] = useState(false);
  const [isOpenCashModalOpen, setIsOpenCashModalOpen] = useState(false);
  const [isCloseCashModalOpen, setIsCloseCashModalOpen] = useState(false);
  const [cashMovementType, setCashMovementType] = useState("IN");
  const [isCashMovementModalOpen, setIsCashMovementModalOpen] = useState(false);
  const [stockAudit, setStockAudit] = useState(null);
  const [stockAuditLoading, setStockAuditLoading] = useState(false);
  const [giftHistory, setGiftHistory] = useState([]);
  const [giftHistoryLoading, setGiftHistoryLoading] = useState(false);
  const [closingStockItems, setClosingStockItems] = useState([]);
  const [closingStockLoading, setClosingStockLoading] = useState(false);
  const [lastClosedSessionReport, setLastClosedSessionReport] = useState(null);
  const [generalClosing, setGeneralClosing] = useState(false);
  const canUpdateReceiptSettings = hasAnyPermission(user, ["settings.update"]);
  const canReadCashSession = hasAnyPermission(user, ["cash_sessions.read"]);
  const canOpenCashSession = hasAnyPermission(user, ["cash_sessions.open"]);
  const canManageCashMovement = hasAnyPermission(user, ["cash_sessions.movement"]);
  const canCloseCashSession = hasAnyPermission(user, ["cash_sessions.close"]);
  const canRunGeneralClosure = hasAnyPermission(user, [
    "cash_sessions.close_general",
  ]);

  useEffect(() => {
    loadCurrencySettings();
    loadReceiptSettings();
    loadPreferences();
  }, [loadCurrencySettings, loadPreferences, loadReceiptSettings]);

  const loadCashSession = async ({ silent = false } = {}) => {
    if (!silent) {
      setCashSessionLoading(true);
    }

    try {
      const session = await apiGet("/api/cash-sessions/current");
      setCashSession(session || null);
    } catch (error) {
      if (error.status === 404) {
        setCashSession(null);
      } else if (shouldSkipPermissionToast(error)) {
        setCashSession(null);
      } else if (!silent) {
        showToast({
          title: "Caisse",
          message: error.message || "Impossible de charger l'etat de la caisse.",
          variant: "warning",
        });
      }
    } finally {
      if (!silent) {
        setCashSessionLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!canReadCashSession) {
      setCashSession(null);
      return;
    }

    loadCashSession();
  }, [canReadCashSession]);

  const loadCashierArticleSnapshot = async (storageZoneId) => {
    const query = buildQuery({ storageZoneId });
    const response = await apiGet(
      `/api/products/cashier/articles${query ? `?${query}` : ""}`,
    );
    const rows = Array.isArray(response) ? response : [];
    return rows.map((item) => ({
      productId: item.id,
      productName: item.product,
      sku: item.sku || "",
      theoreticalQuantity: Number(item.quantity || 0),
      countedQuantity: Number(item.quantity || 0),
    }));
  };

  const loadCashSessionInsights = async (sessionId, { silent = false } = {}) => {
    if (!sessionId) {
      setStockAudit(null);
      setGiftHistory([]);
      return;
    }

    if (!silent) {
      setStockAuditLoading(true);
      setGiftHistoryLoading(true);
    }

    try {
      const [audit, gifts] = await Promise.all([
        apiGet(`/api/cash-sessions/${sessionId}/stock-audit`),
        apiGet(`/api/cash-sessions/${sessionId}/gift-history`),
      ]);
      setStockAudit(audit || null);
      setGiftHistory(Array.isArray(gifts) ? gifts : []);
    } catch (error) {
      if (shouldSkipPermissionToast(error)) {
        setStockAudit(null);
        setGiftHistory([]);
      } else if (!silent) {
        showToast({
          title: "Session de caisse",
          message:
            error.message ||
            "Impossible de charger l'historique des offerts et du stock.",
          variant: "warning",
        });
      }
    } finally {
      if (!silent) {
        setStockAuditLoading(false);
        setGiftHistoryLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!canReadCashSession) {
      setStockAudit(null);
      setGiftHistory([]);
      return;
    }

    if (!cashSession?.id) {
      setStockAudit(null);
      setGiftHistory([]);
      return;
    }

    loadCashSessionInsights(cashSession.id);
  }, [canReadCashSession, cashSession?.id]);

  useEffect(() => {
    let cancelled = false;

    const loadZoneName = async () => {
      if (!user?.defaultStorageZoneId) {
        setZoneName("");
        return;
      }

      try {
        const payload = await apiGet("/api/storage-zones");
        const rows = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.data)
            ? payload.data
            : [];
        const zone = rows.find(
          (item) => String(item.id) === String(user.defaultStorageZoneId),
        );
        if (!cancelled) {
          setZoneName(zone?.name || "");
        }
      } catch (_error) {
        if (!cancelled) {
          setZoneName("");
        }
      }
    };

    loadZoneName();

    return () => {
      cancelled = true;
    };
  }, [user?.defaultStorageZoneId]);

  useEffect(() => {
    setPrinterForm({
      printerMode: preferences.printerMode || "local_service",
      printerServiceUrl: useRestaurantPrinterStore.getState().settings.cashPrinter ? useRestaurantPrinterStore.getState().settings.cashUrl : preferences.printerServiceUrl || "",
      printerName: useRestaurantPrinterStore.getState().settings.cashPrinter || preferences.printerName || "",
      autoPrintReceipt: preferences.autoPrintReceipt !== false,
      autoPrintClosureTicket: preferences.autoPrintClosureTicket !== false,
      autoPrintGeneralClosureTicket:
        preferences.autoPrintGeneralClosureTicket !== false,
      showSecondaryAmounts: preferences.showSecondaryAmounts !== false,
    });
  }, [preferences]);

  useEffect(() => {
    setTicketBusinessName(receiptSettings.restaurantBusinessName || "");
    setClosureTicketForm({
      closurePaperFormat: receiptSettings.closurePaperFormat || "80mm",
      closureHeaderText: receiptSettings.closureHeaderText || "Rapport de cloture",
      closureFooterText: receiptSettings.closureFooterText || "Fin de cloture",
      showClosureHeaderText: receiptSettings.showClosureHeaderText !== false,
      showClosureFooterText: receiptSettings.showClosureFooterText !== false,
      showClosureBusinessName: receiptSettings.showClosureBusinessName !== false,
      showClosureStoreName: receiptSettings.showClosureStoreName !== false,
      showClosureCashier: receiptSettings.showClosureCashier !== false,
      showClosureDateTime: receiptSettings.showClosureDateTime !== false,
      showClosureSummary: receiptSettings.showClosureSummary !== false,
      showClosureSalesTable: receiptSettings.showClosureSalesTable !== false,
      showClosureCanceledTable:
        receiptSettings.showClosureCanceledTable !== false,
      showClosureGrandTotal: receiptSettings.showClosureGrandTotal !== false,
    });
  }, [receiptSettings]);

  useEffect(() => {
    setAppearanceForm({
      primaryColor: preferences.primaryColor || primaryColor || "green",
      secondaryColor: preferences.secondaryColor || secondaryColor || "green",
      accentColor: preferences.accentColor || accentColor || "green",
    });
  }, [
    preferences.primaryColor,
    preferences.secondaryColor,
    preferences.accentColor,
    primaryColor,
    secondaryColor,
    accentColor,
  ]);

  const sessionItems = useMemo(
    () => [
      {
        label: "Utilisateur",
        value:
          [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
          user?.email ||
          "Utilisateur",
      },
      { label: "Role", value: displayValue(user?.role, "USER") },
      { label: "Email", value: displayValue(user?.email) },
      { label: "Telephone", value: displayValue(user?.phone) },
    ],
    [user],
  );

  const locationItems = useMemo(
    () => [
      { label: "Boutique", value: displayValue(user?.storeName) },
      {
        label: "Zone de stockage",
        value: displayValue(zoneName, "Zone non definie"),
      },
      { label: "Tenant", value: displayValue(user?.tenantName, "POSapp") },
    ],
    [user, zoneName],
  );

  const currencyItems = useMemo(() => {
    const items = [
      {
        label: "Devise principale",
        value: displayValue(currencySettings.primaryCurrencyCode, "USD"),
      },
    ];

    if (hasSecondaryCurrency(currencySettings)) {
      items.push({
        label: "Devise secondaire",
        value: currencySettings.secondaryCurrencyCode,
      });
      items.push({
        label: "Taux de conversion",
        value: buildSecondaryRateLabel(currencySettings),
      });
    } else {
      items.push({
        label: "Devise secondaire",
        value: "Aucune devise secondaire active",
      });
    }

    return items;
  }, [currencySettings]);

  const secondaryEnabled = hasSecondaryCurrency(currencySettings);

  const handleLogout = async () => {
    await logout();
    showToast({
      title: "Deconnexion",
      message: "Votre session a ete fermee.",
      variant: "success",
    });
    navigate("/login", { replace: true });
  };

  const handleSaveTheme = async (nextTheme) => {
    const appearancePatch = {
      theme: nextTheme,
      primaryColor,
      secondaryColor,
      accentColor,
    };
    setTheme(nextTheme);
    try {
      await savePreferences(appearancePatch);
      showToast({
        title: "Theme enregistre",
        message: `Le theme ${themeLabel(nextTheme).toLowerCase()} a ete sauvegarde.`,
        variant: "success",
      });
    } catch (error) {
      showToast({
        title: "Erreur",
        message: error.message || "Impossible de sauvegarder le theme.",
        variant: "danger",
      });
    }
  };

  const handleSaveColors = async () => {
    setPalette(appearanceForm);
    try {
      await savePreferences(appearanceForm);
      showToast({
        title: "Couleurs enregistrees",
        message: "Les couleurs d'affichage ont ete sauvegardees.",
        variant: "success",
      });
    } catch (error) {
      showToast({
        title: "Erreur",
        message: error.message || "Impossible de sauvegarder les couleurs.",
        variant: "danger",
      });
    }
  };

  const handleSavePrinterSettings = async () => {
    try {
      const saved = await savePreferences(printerForm);
      const store = useRestaurantPrinterStore.getState();
      const url = saved.printerServiceUrl || import.meta.env.VITE_LOCAL_PRINTER_URL || "http://127.0.0.1:3210";
      store.configure({...store.settings, cashUrl: url, cashPrinter: saved.printerName || "", ...(store.settings.sharedPrinter ? {kitchenUrl: url, kitchenPrinter: saved.printerName || ""} : {})});
      showToast({
        title: "Preferences enregistrees",
        message: "Les parametres imprimante et caisse ont ete sauvegardes.",
        variant: "success",
      });
    } catch (error) {
      showToast({
        title: "Erreur",
        message: error.message || "Impossible de sauvegarder les preferences.",
        variant: "danger",
      });
    }
  };

  const handleTestPrint = async () => {
    setPrintTesting(true);

    const testOrder = {
      id: "test-print-ticket",
      createdAt: new Date().toISOString(),
      subtotal: 12.5,
      total: 12.5,
      currencyCode: currencySettings.primaryCurrencyCode || "USD",
      customer: {
        firstName: "Client",
        lastName: "Test",
      },
      items: [
        {
          id: "test-line-1",
          name: "Article de test",
          quantity: 1,
          unitPrice: 12.5,
          total: 12.5,
          product: {
            name: "Article de test",
          },
        },
      ],
      payments: [
        {
          method: "CASH",
          amount: 20,
          currencyCode: currencySettings.primaryCurrencyCode || "USD",
        },
      ],
      loyaltyPoints: 0,
    };

    const cashierName =
      [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
      user?.email ||
      "Caissier";
    const storeName = user?.storeName || cashSession?.storeName || "Boutique";
    const businessName = user?.tenantName || storeName || "POSapp";

    try {
      if (printerForm.printerMode === "local_service") {
        await printReceiptViaLocalService({
          order: testOrder,
          amountReceived: 20,
          cashierName,
          storeName,
          businessName,
          receiptSettings,
          printerServiceUrl: printerForm.printerServiceUrl || undefined,
          printerName: printerForm.printerName || undefined,
        });
      } else {
        const printWindow = window.open("", "_blank");
        if (!printWindow) {
          throw new Error(
            "Le navigateur a bloque l'ouverture du ticket. Autorise les popups pour cette application.",
          );
        }

        printSaleReceipt({
          order: testOrder,
          amountReceived: 20,
          cashierName,
          storeName,
          businessName,
          receiptSettings,
          targetWindow: printWindow,
        });
      }

      showToast({
        title: "Impression test",
        message:
          printerForm.printerMode === "local_service"
            ? "Le ticket test a ete envoye au service local."
            : "Le ticket test a ete ouvert pour impression.",
        variant: "success",
      });
    } catch (error) {
      showToast({
        title: "Test impression impossible",
        message: error.message || "Le ticket test n'a pas pu etre imprime.",
        variant: "warning",
      });
    } finally {
      setPrintTesting(false);
    }
  };

  const printClosureReportByMode=async({report,targetWindow=null})=>{
    if(targetWindow)targetWindow.close();
    if(!canRestaurant(user,'closure_print'))throw new Error('Permission requise : restaurant.closure_print');
    if(report)await printRestaurantClosure({report,targetWindow,receiptSettings:{...receiptSettings,...closureTicketForm}});
  };

  const handleSaveTicketName = async () => {
    if(savingTicketName || !canUpdateReceiptSettings)return;
    setSavingTicketName(true);
    try {
      await apiPatch("/api/receipt-settings/current",{...receiptSettings,restaurantBusinessName:ticketBusinessName.trim()});
      await loadReceiptSettings({force:true});
      showToast({title:"Nom enregistré",message:"Le nom affiché sur les tickets restaurant a été mis à jour.",variant:"success"});
    } catch(error) {showToast({title:"Enregistrement impossible",message:error.message,variant:"danger"});}
    finally {setSavingTicketName(false);}
  };

  const handleSaveClosureSettings = async () => {
    try {
      await apiPatch("/api/receipt-settings/current", {
        ...receiptSettings,
        ...closureTicketForm,
      });
      await loadReceiptSettings({ force: true });
      showToast({
        title: "Ticket de cloture",
        message: "La configuration du ticket de cloture a ete sauvegardee.",
        variant: "success",
      });
    } catch (error) {
      showToast({
        title: "Configuration impossible",
        message:
          error.message ||
          "Impossible de sauvegarder la configuration du ticket de cloture.",
        variant: "danger",
      });
    }
  };

  const handleOpenCashSession = async ({ amount, note }) => {
    setCashSessionSubmitting(true);
    try {
      const session = await apiPost("/api/cash-sessions/open", {
        openingFloat: amount,
        note,
      });
      setCashSession(session);
      setIsOpenCashModalOpen(false);
      setLastClosedSessionReport(null);

      try {
        const openingStockItems = await loadCashierArticleSnapshot(
          session?.storageZoneId,
        );
        await apiPost(`/api/cash-sessions/${session.id}/opening-stock`, {
          stockItems: openingStockItems,
        });
        await loadCashSessionInsights(session.id, { silent: true });
      } catch (snapshotError) {
        showToast({
          title: "Stock d'ouverture",
          message:
            snapshotError.message ||
            "La caisse a ete ouverte, mais le stock d'ouverture n'a pas pu etre capture.",
          variant: "warning",
        });
      }

      showToast({
        title: "Caisse ouverte",
        message: `Fonds initial: ${formatPrimaryAmount(amount, currencySettings)}`,
        variant: "success",
      });
    } catch (error) {
      showToast({
        title: "Ouverture impossible",
        message: error.message || "Impossible d'ouvrir la caisse.",
        variant: "danger",
      });
    } finally {
      setCashSessionSubmitting(false);
    }
  };

  const handleCloseCashSession = async ({ amount, note, stockItems = [] }) => {
    if (!cashSession?.id) return;

    setCashSessionSubmitting(true);
    const shouldAutoPrintClosure = canRestaurant(user,"closure_print") && printerForm.autoPrintClosureTicket !== false;
    const printWindow =
      shouldAutoPrintClosure && printerForm.printerMode === "browser"
        ? window.open("", "_blank")
        : null;

    try {
      const closedSession = await apiPost(`/api/cash-sessions/${cashSession.id}/close`, {
        countedCash: amount,
        note,
        stockItems,
      });
      setLastClosedSessionReport({
        session: closedSession,
        stockAudit: closedSession?.stockAudit || null,
        giftHistory: Array.isArray(closedSession?.giftHistory)
          ? closedSession.giftHistory
          : [],
      });
      setCashSession(null);
      setStockAudit(null);
      setGiftHistory([]);
      setClosingStockItems([]);
      setIsCloseCashModalOpen(false);
      showToast({
        title: "Caisse cloturee",
        message: [
          closedSession?.variance != null
            ? `Ecart cash: ${formatPrimaryAmount(closedSession.variance, currencySettings)}`
            : "Caisse cloturee.",
          closedSession?.stockAudit?.closing?.summary?.nonZeroVarianceCount
            ? `Ecart stock: ${closedSession.stockAudit.closing.summary.nonZeroVarianceCount} article(s).`
            : "Aucun ecart stock detecte.",
        ].join(" "),
        variant: "success",
      });

      if (shouldAutoPrintClosure && closedSession?.closureReport) {
        await printClosureReportByMode({
          report: await apiGet(`/api/cash-sessions/${closedSession.id}/closure-report`),
          targetWindow: printWindow,
        });
        showToast({
          title: "Ticket de cloture",
          message:
            printerForm.printerMode === "local_service"
              ? "Le ticket de cloture a ete envoye au service local."
              : "Le ticket de cloture a ete ouvert pour impression.",
          variant: "success",
        });
      } else if (printWindow) {
        printWindow.close();
      }
    } catch (error) {
      if (printWindow) {
        printWindow.close();
      }
      showToast({
        title: "Cloture impossible",
        message: error.message || "Impossible de cloturer la caisse.",
        variant: "danger",
      });
    } finally {
      setCashSessionSubmitting(false);
    }
  };

  const openCloseCashModal = async () => {
    if (!cashSession?.id) return;

    setClosingStockLoading(true);
    setClosingStockItems([]);
    setIsCloseCashModalOpen(true);
    try {
      const items = await loadCashierArticleSnapshot(cashSession.storageZoneId);
      setClosingStockItems(items);
    } catch (error) {
      showToast({
        title: "Controle stock",
        message:
          error.message ||
          "Impossible de charger le stock courant pour la cloture.",
        variant: "warning",
      });
    } finally {
      setClosingStockLoading(false);
    }
  };

  const activeStockAudit = cashSession?.id
    ? stockAudit
    : lastClosedSessionReport?.stockAudit || null;
  const activeGiftHistory = cashSession?.id
    ? giftHistory
    : lastClosedSessionReport?.giftHistory || [];
  const openingStockItems = activeStockAudit?.opening?.items || [];
  const closingStockItemsSummary = activeStockAudit?.closing?.items || [];

  const handleCashMovement = async ({ type, amount, reason, note }) => {
    if (!cashSession?.id) return;

    setCashSessionSubmitting(true);
    try {
      const updatedSession = await apiPost(`/api/cash-sessions/${cashSession.id}/movements`, {
        type,
        amount,
        reason,
        note,
      });
      setCashSession(updatedSession);
      setIsCashMovementModalOpen(false);
      showToast({
        title: type === "IN" ? "Entree de caisse" : "Sortie de caisse",
        message: `${formatPrimaryAmount(amount, currencySettings)} enregistre.`,
        variant: "success",
      });
    } catch (error) {
      showToast({
        title: "Mouvement de caisse",
        message: error.message || "Impossible d'enregistrer ce mouvement de caisse.",
        variant: "danger",
      });
    } finally {
      setCashSessionSubmitting(false);
    }
  };

  const handleGeneralClosure = async () => {
    setGeneralClosing(true);
    const shouldAutoPrintGeneral =
      printerForm.autoPrintGeneralClosureTicket !== false;
    const printWindow =
      shouldAutoPrintGeneral && printerForm.printerMode === "browser"
        ? null
        : null;

    try {
      const report = await apiPost("/api/cash-sessions/general-close", {});
      showToast({
        title: "Cloture generale",
        message: `Rapport global genere pour ${report?.sessionCount || 0} caisse(s).`,
        variant: "success",
      });

      if (shouldAutoPrintGeneral) {
        await printClosureReportByMode({
          report,
          targetWindow: printWindow,
        });
        showToast({
          title: "Ticket general",
          message:
            printerForm.printerMode === "local_service"
              ? "Le ticket general a ete envoye au service local."
              : "Le ticket general a ete ouvert pour impression.",
          variant: "success",
        });
      } else if (printWindow) {
        printWindow.close();
      }
    } catch (error) {
      if (printWindow) {
        printWindow.close();
      }
      showToast({
        title: "Cloture generale impossible",
        message: error.message || "Impossible de generer la cloture generale.",
        variant: "danger",
      });
    } finally {
      setGeneralClosing(false);
    }
  };

  const handleChangePassword = async (event) => {
    event.preventDefault();
    if (!oldPassword || !newPassword || !confirmPassword) {
      showToast({
        title: "Champs requis",
        message: "Remplissez tous les champs du bloc securite.",
        variant: "warning",
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      showToast({
        title: "Erreur",
        message: "Les mots de passe ne correspondent pas.",
        variant: "danger",
      });
      return;
    }

    setPasswordSaving(true);
    try {
      const result = await changePassword({ oldPassword, newPassword });
      if (!result?.success) {
        throw new Error(result?.message || "Impossible de modifier le mot de passe.");
      }

      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showToast({
        title: "Mot de passe mis a jour",
        message: result.message || "Le mot de passe a ete modifie.",
        variant: "success",
      });
    } catch (error) {
      showToast({
        title: "Erreur",
        message: error.message || "Impossible de modifier le mot de passe.",
        variant: "danger",
      });
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <section className="w-full h-full flex flex-col gap-4 p-4">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">Parametres</h1>
        <p className="text-sm text-text-secondary">
          Preferences d'affichage, impression, caisse et securite du compte.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-primary/10 p-3 text-primary">
              <MonitorCog size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">Apparence</h2>
              <p className="mt-1 text-sm text-text-secondary">
                Theme visuel persiste sur votre compte utilisateur.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => handleSaveTheme("light")}
              disabled={preferenceSaving}
              className={[
                "rounded-xl border px-4 py-4 text-left transition disabled:opacity-60",
                theme === "light"
                  ? "border-primary bg-primary/5"
                  : "border-border bg-background hover:border-primary/40",
              ].join(" ")}
            >
              <div className="flex items-center gap-2 text-text-primary">
                <Sun size={16} />
                <span className="font-medium">Mode clair</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSaveTheme("dark")}
              disabled={preferenceSaving}
              className={[
                "rounded-xl border px-4 py-4 text-left transition disabled:opacity-60",
                theme === "dark"
                  ? "border-primary bg-primary/5"
                  : "border-border bg-background hover:border-primary/40",
              ].join(" ")}
            >
              <div className="flex items-center gap-2 text-text-primary">
                <Moon size={16} />
                <span className="font-medium">Mode sombre</span>
              </div>
            </button>
          </div>

          <div className="mt-4 rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-secondary">
            Theme actif :{" "}
            <span className="font-medium text-text-primary">{themeLabel(theme)}</span>
          </div>
        </div>

        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-secondary/15 p-3 text-secondary">
              <MonitorCog size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">Couleurs</h2>
              <p className="mt-1 text-sm text-text-secondary">
                Personnalisez les couleurs principales de l'interface.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-4">
            {[
              { key: "primaryColor", label: "Primary color" },
              { key: "secondaryColor", label: "Secondary color" },
              { key: "accentColor", label: "Accent color" },
            ].map((field) => (
              <div key={field.key} className="grid gap-2">
                <label className="text-sm font-medium text-text-primary">
                  {field.label}
                </label>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <select
                    value={appearanceForm[field.key]}
                    onChange={(event) =>
                      setAppearanceForm((current) => ({
                        ...current,
                        [field.key]: event.target.value,
                      }))
                    }
                    className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary outline-none transition focus:border-accent"
                  >
                    {COLOR_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-3">
                    <span
                      className="h-5 w-5 rounded-full border border-black/10"
                      style={{
                        backgroundColor: `rgb(${
                          field.key === "primaryColor"
                            ? COLOR_PRESETS[appearanceForm[field.key]].primary
                            : field.key === "secondaryColor"
                              ? COLOR_PRESETS[appearanceForm[field.key]].secondary
                              : COLOR_PRESETS[appearanceForm[field.key]].accent
                        })`,
                      }}
                    />
                    <span className="text-sm text-text-secondary">
                      {COLOR_OPTIONS.find((option) => option.value === appearanceForm[field.key])?.label}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 flex justify-end">
            <Button
              type="button"
              label={preferenceSaving ? "Sauvegarde..." : "Sauvegarder les couleurs"}
              variant="primary"
              size="small"
              disabled={preferenceSaving || preferenceLoading}
              onClick={handleSaveColors}
            />
          </div>
        </div>

        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-success/10 p-3 text-success">
              <Wallet size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">Devise de travail</h2>
              <p className="mt-1 text-sm text-text-secondary">
                Devise active appliquee dans la caisse et les rapports.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {currencyItems.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-4 rounded-xl border border-border bg-background px-4 py-3 text-sm"
              >
                <span className="text-text-secondary">{item.label}</span>
                <span className="text-right font-medium text-text-primary">
                  {currencyLoading ? "Chargement..." : item.value}
                </span>
              </div>
            ))}
          </div>
        </div>

        
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div
              className={[
                "rounded-xl p-3",
                cashSession ? "bg-success/10 text-success" : "bg-warning/10 text-warning",
              ].join(" ")}
            >
              <Wallet size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">
                Session de caisse
              </h2>
              <p className="mt-1 text-sm text-text-secondary">
                Ouvrez, alimentez ou cloturez la caisse depuis ce panneau.
              </p>
            </div>
          </div>

          <div
            className={[
              "mt-4 rounded-xl border px-4 py-3",
              cashSession ? "border-success/30 bg-success/10" : "border-warning/30 bg-warning/10",
            ].join(" ")}
          >
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-text-primary">
                  {!canReadCashSession
                    ? "Acces restreint"
                    : cashSessionLoading
                    ? "Chargement..."
                    : cashSession
                      ? "Caisse ouverte"
                      : "Aucune caisse ouverte"}
                </p>
                <p className="mt-1 text-xs text-text-secondary">
                  {!canReadCashSession
                    ? "La consultation de la caisse demande la permission cash_sessions.read."
                    : cashSession
                    ? `Boutique: ${cashSession.storeName || user?.storeName || "--"} - Zone: ${cashSession.storageZoneName || zoneName || "--"}`
                    : "Ouvrez une caisse avant d'encaisser des ventes."}
                </p>
              </div>
              <span
                className={[
                  "inline-flex rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide",
                  !canReadCashSession
                    ? "bg-background text-text-secondary"
                    : cashSession
                      ? "bg-success/15 text-success"
                      : "bg-warning/15 text-warning",
                ].join(" ")}
              >
                {!canReadCashSession ? "Non autorise" : cashSession ? "Ouverte" : "Fermee"}
              </span>
            </div>
          </div>

          {canReadCashSession && cashSession ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-background px-4 py-3">
                <p className="text-xs uppercase tracking-wide text-text-secondary">Fonds initial</p>
                <p className="mt-2 text-sm font-semibold text-text-primary">
                  {formatPrimaryAmount(cashSession.openingFloat || 0, currencySettings)}
                </p>
                {secondaryEnabled ? (
                  <p className="text-[11px] text-text-secondary">
                    {formatSecondaryAmount(cashSession.openingFloat || 0, currencySettings)}
                  </p>
                ) : null}
              </div>
              <div className="rounded-xl border border-border bg-background px-4 py-3">
                <p className="text-xs uppercase tracking-wide text-text-secondary">Cash theorique</p>
                <p className="mt-2 text-sm font-semibold text-text-primary">
                  {formatPrimaryAmount(cashSession.expectedCash || 0, currencySettings)}
                </p>
                {secondaryEnabled ? (
                  <p className="text-[11px] text-text-secondary">
                    {formatSecondaryAmount(cashSession.expectedCash || 0, currencySettings)}
                  </p>
                ) : null}
              </div>
              <div className="rounded-xl border border-border bg-background px-4 py-3">
                <p className="text-xs uppercase tracking-wide text-text-secondary">Ventes cash</p>
                <p className="mt-2 text-sm font-semibold text-text-primary">
                  {formatPrimaryAmount(cashSession.totalCashSales || 0, currencySettings)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background px-4 py-3">
                <p className="text-xs uppercase tracking-wide text-text-secondary">Ventes non cash</p>
                <p className="mt-2 text-sm font-semibold text-text-primary">
                  {formatPrimaryAmount(cashSession.totalNonCashSales || 0, currencySettings)}
                </p>
              </div>
            </div>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            {cashSession ? (
              <>
                {canManageCashMovement ? (
                  <Button
                    type="button"
                    label="Entree caisse"
                    variant="default"
                    size="small"
                    onClick={() => {
                      setCashMovementType("IN");
                      setIsCashMovementModalOpen(true);
                    }}
                  />
                ) : null}
                {canManageCashMovement ? (
                  <Button
                    type="button"
                    label="Sortie caisse"
                    variant="default"
                    size="small"
                    onClick={() => {
                      setCashMovementType("OUT");
                      setIsCashMovementModalOpen(true);
                    }}
                  />
                ) : null}
                {canCloseCashSession ? (
                  <Button
                  type="button"
                  label="Cloturer la caisse"
                  variant="primary"
                  size="small"
                  onClick={openCloseCashModal}
                  />
                ) : null}
              </>
            ) : (
              canOpenCashSession ? (
                <Button
                  type="button"
                  label="Ouvrir la caisse"
                  variant="primary"
                  size="small"
                  onClick={() => setIsOpenCashModalOpen(true)}
                  disabled={cashSessionLoading}
                />
              ) : null
            )}
            {canRunGeneralClosure ? (
              <Button
                type="button"
                label={generalClosing ? "Cloture generale..." : "Cloture generale boutique"}
                variant="default"
                size="small"
                onClick={handleGeneralClosure}
                disabled={generalClosing || cashSessionSubmitting}
              />
            ) : null}
          </div>
        </div>

        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-accent/20 p-3 text-primary">
              <Printer size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">
                Parametres imprimante / caisse
              </h2>
              <p className="mt-1 text-sm text-text-secondary">
                Reglages reels utilises par la caisse pour l'impression et
                l'affichage secondaire.
              </p>
            </div>
          </div>

          <RestaurantPrinterModal open={restaurantPrintersOpen} onClose={() => { setRestaurantPrintersOpen(false); const settings = useRestaurantPrinterStore.getState().settings; setPrinterForm(current => ({...current, printerName: settings.cashPrinter || "", printerServiceUrl: settings.cashUrl || ""})); }} />
          <button type="button" className="mt-4 rounded-xl border border-border px-4 py-2" onClick={() => setRestaurantPrintersOpen(true)}>Imprimantes cuisine et caisse</button>
          <p className="mt-2 text-sm text-text-secondary">Choisissez Navigateur pour afficher la fenêtre d’impression, ou Service local ESC/POS pour imprimer directement en USB.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium text-text-primary">
                Mode d'impression
              </label>
              <select
                value={printerForm.printerMode}
                onChange={(event) =>
                  setPrinterForm((current) => ({
                    ...current,
                    printerMode: event.target.value,
                  }))
                }
                className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary outline-none transition focus:border-accent"
              >
                <option value="browser">Navigateur</option>
                <option value="local_service">Service local ESC/POS</option>
              </select>
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium text-text-primary">
                Nom de l'imprimante
              </label>
              <input
                type="text"
                value={printerForm.printerName}
                onChange={(event) =>
                  setPrinterForm((current) => ({
                    ...current,
                    printerName: event.target.value,
                  }))
                }
                placeholder="POS-80C"
                className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary outline-none transition focus:border-accent"
              />
            </div>

            <div className="flex flex-col gap-2 md:col-span-2">
              <label className="text-sm font-medium text-text-primary">
                URL du service local
              </label>
              <input
                type="text"
                value={printerForm.printerServiceUrl}
                onChange={(event) =>
                  setPrinterForm((current) => ({
                    ...current,
                    printerServiceUrl: event.target.value,
                  }))
                }
                placeholder="http://127.0.0.1:3211"
                className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary outline-none transition focus:border-accent"
              />
            </div>
          </div>

          <div className="mt-4 grid gap-3">
            <label className="inline-flex items-center gap-3 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={printerForm.autoPrintReceipt}
                onChange={(event) =>
                  setPrinterForm((current) => ({
                    ...current,
                    autoPrintReceipt: event.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-border text-secondary accent-secondary"
              />
              Imprimer automatiquement le ticket apres la vente
            </label>
            <label className="inline-flex items-center gap-3 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={printerForm.autoPrintClosureTicket}
                onChange={(event) =>
                  setPrinterForm((current) => ({
                    ...current,
                    autoPrintClosureTicket: event.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-border text-secondary accent-secondary"
              />
              Imprimer automatiquement le ticket de cloture caisse
            </label>
            <label className="inline-flex items-center gap-3 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={printerForm.autoPrintGeneralClosureTicket}
                onChange={(event) =>
                  setPrinterForm((current) => ({
                    ...current,
                    autoPrintGeneralClosureTicket: event.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-border text-secondary accent-secondary"
              />
              Imprimer automatiquement le ticket de cloture generale
            </label>
            <label className="inline-flex items-center gap-3 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={printerForm.showSecondaryAmounts}
                onChange={(event) =>
                  setPrinterForm((current) => ({
                    ...current,
                    showSecondaryAmounts: event.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-border text-secondary accent-secondary"
              />
              Afficher les equivalents en devise secondaire dans la caisse
            </label>
          </div>

          <div className="mt-4 flex flex-wrap justify-end gap-3">
            <Button
              type="button"
              label={printTesting ? "Test en cours..." : "Tester l'impression"}
              variant="default"
              size="small"
              disabled={printTesting}
              onClick={handleTestPrint}
            />
            <Button
              type="button"
              label={preferenceSaving ? "Sauvegarde..." : "Sauvegarder"}
              variant="primary"
              size="small"
              disabled={preferenceSaving || preferenceLoading}
              onClick={handleSavePrinterSettings}
            />
          </div>
        </div>

        <div className={settingsCardClassName}>
          <h2 className="text-base font-semibold text-text-primary">Nom de l’entreprise sur les tickets</h2>
          <p className="mt-1 text-sm text-text-secondary">Personnalisez le nom imprimé sur les factures, additions, bons cuisine et tickets de clôture du restaurant.</p>
          <label className="mt-4 flex flex-col gap-2 text-sm text-text-primary">Nom affiché
            <input type="text" maxLength={160} value={ticketBusinessName} onChange={event=>setTicketBusinessName(event.target.value)} disabled={savingTicketName||!canUpdateReceiptSettings} placeholder={user?.tenantName||"Nom de votre entreprise"} className="rounded-xl border border-border bg-background px-4 py-3 outline-none focus:border-accent"/>
          </label>
          <p className="mt-2 text-xs text-text-secondary">Laissez vide pour utiliser le nom habituel. Le nom est partagé entre les postes de caisse de votre entreprise.</p>
          <div className="mt-4 flex justify-end"><Button type="button" label={savingTicketName?"Enregistrement…":"Enregistrer le nom"} variant="primary" size="small" disabled={savingTicketName||!canUpdateReceiptSettings} onClick={handleSaveTicketName}/></div>
          {!canUpdateReceiptSettings&&<p className="mt-2 text-xs text-text-secondary">La permission de modification des paramètres est nécessaire pour changer ce nom.</p>}
        </div>

        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-secondary/15 p-3 text-secondary">
              <Printer size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">
                Ticket de cloture
              </h2>
              <p className="mt-1 text-sm text-text-secondary">
                Configurez le format POS du rapport de cloture caisse et de la cloture generale boutique.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium text-text-primary">
                Format papier
              </label>
              <select
                value={closureTicketForm.closurePaperFormat}
                onChange={(event) =>
                  setClosureTicketForm((current) => ({
                    ...current,
                    closurePaperFormat: event.target.value,
                  }))
                }
                className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary outline-none transition focus:border-accent"
              >
                <option value="58mm">58 mm</option>
                <option value="80mm">80 mm</option>
              </select>
            </div>

            <div className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-secondary">
              Le ticket imprime deux tableaux: produits vendus et ventes annulees, avec total general en bas.
            </div>

            <div className="flex flex-col gap-2 md:col-span-2">
              <label className="text-sm font-medium text-text-primary">
                Entete du ticket
              </label>
              <textarea
                rows={3}
                value={closureTicketForm.closureHeaderText}
                onChange={(event) =>
                  setClosureTicketForm((current) => ({
                    ...current,
                    closureHeaderText: event.target.value,
                  }))
                }
                className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary outline-none transition focus:border-accent"
                placeholder="Rapport de cloture"
              />
            </div>

            <div className="flex flex-col gap-2 md:col-span-2">
              <label className="text-sm font-medium text-text-primary">
                Pied du ticket
              </label>
              <textarea
                rows={3}
                value={closureTicketForm.closureFooterText}
                onChange={(event) =>
                  setClosureTicketForm((current) => ({
                    ...current,
                    closureFooterText: event.target.value,
                  }))
                }
                className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary outline-none transition focus:border-accent"
                placeholder="Fin de cloture"
              />
            </div>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {[
              ["showClosureHeaderText", "Afficher l'entete"],
              ["showClosureFooterText", "Afficher le pied du ticket"],
              ["showClosureBusinessName", "Afficher l'entreprise"],
              ["showClosureStoreName", "Afficher la boutique"],
              ["showClosureCashier", "Afficher le vendeur"],
              ["showClosureDateTime", "Afficher la date et l'heure"],
              ["showClosureSummary", "Afficher le resume caisse"],
              ["showClosureSalesTable", "Afficher le tableau des ventes"],
              ["showClosureCanceledTable", "Afficher le tableau des annulations"],
              ["showClosureGrandTotal", "Afficher les totaux"],
            ].map(([key, label]) => (
              <label
                key={key}
                className="inline-flex items-center gap-3 text-sm text-text-primary"
              >
                <input
                  type="checkbox"
                  checked={closureTicketForm[key]}
                  onChange={(event) =>
                    setClosureTicketForm((current) => ({
                      ...current,
                      [key]: event.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded border-border text-secondary accent-secondary"
                />
                {label}
              </label>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap justify-end gap-3">
            <Button
              type="button"
              label="Sauvegarder ticket cloture"
              variant="primary"
              size="small"
              disabled={!canUpdateReceiptSettings}
              onClick={handleSaveClosureSettings}
            />
          </div>

          {!canUpdateReceiptSettings ? (
            <p className="mt-3 text-xs text-warning">
              La sauvegarde de ce ticket demande la permission `settings.update`.
            </p>
          ) : null}
        </div>

      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-primary/10 p-3 text-primary">
              <Warehouse size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">
                Controle stock vendeur
              </h2>
              <p className="mt-1 text-sm text-text-secondary">
                Stock photographie a l'ouverture, puis controle a la fermeture pour mesurer l'ecart.
              </p>
            </div>
          </div>

          {stockAuditLoading ? (
            <div className="mt-4 rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-secondary">
              Chargement du controle de stock...
            </div>
          ) : activeStockAudit ? (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-background px-4 py-3">
                  <p className="text-xs uppercase tracking-wide text-text-secondary">
                    Ouverture
                  </p>
                  <p className="mt-2 text-sm font-semibold text-text-primary">
                    {activeStockAudit.opening?.summary?.itemCount || 0} article(s)
                  </p>
                  <p className="text-xs text-text-secondary">
                    Quantite totale: {activeStockAudit.opening?.summary?.theoreticalTotalQuantity || 0}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-background px-4 py-3">
                  <p className="text-xs uppercase tracking-wide text-text-secondary">
                    Fermeture
                  </p>
                  <p className="mt-2 text-sm font-semibold text-text-primary">
                    {activeStockAudit.closing?.summary?.nonZeroVarianceCount || 0} ecart(s)
                  </p>
                  <p className="text-xs text-text-secondary">
                    Variance totale: {activeStockAudit.closing?.summary?.varianceTotalQuantity || 0}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="overflow-hidden rounded-xl border border-border bg-background">
                  <div className="flex items-center justify-between border-b border-border px-4 py-3">
                    <p className="text-sm font-medium text-text-primary">Stock d'ouverture</p>
                    <span className="text-xs text-text-secondary">
                      {openingStockItems.length} ligne(s)
                    </span>
                  </div>
                  <div className="max-h-72 overflow-y-auto">
                    {openingStockItems.length ? (
                      openingStockItems.map((item) => (
                        <div
                          key={item.productId}
                          className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3 text-sm last:border-b-0"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-text-primary">
                              {item.productName}
                            </p>
                            {item.sku ? (
                              <p className="text-xs text-text-secondary">{item.sku}</p>
                            ) : null}
                          </div>
                          <span className="font-semibold text-text-primary">
                            {item.theoreticalQuantity}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="px-4 py-3 text-sm text-text-secondary">
                        Aucun snapshot d'ouverture enregistre.
                      </div>
                    )}
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-border bg-background">
                  <div className="flex items-center justify-between border-b border-border px-4 py-3">
                    <p className="text-sm font-medium text-text-primary">Ecart de fermeture</p>
                    <span className="text-xs text-text-secondary">
                      {closingStockItemsSummary.filter(
                        (item) => Math.abs(Number(item.varianceQuantity || 0)) > 0.0001,
                      ).length} ligne(s)
                    </span>
                  </div>
                  <div className="max-h-72 overflow-y-auto">
                    {closingStockItemsSummary.some(
                      (item) => Math.abs(Number(item.varianceQuantity || 0)) > 0.0001,
                    ) ? (
                      closingStockItemsSummary
                        .filter((item) => Math.abs(Number(item.varianceQuantity || 0)) > 0.0001)
                        .map((item) => (
                          <div
                            key={item.productId}
                            className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3 text-sm last:border-b-0"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-text-primary">
                                {item.productName}
                              </p>
                              <p className="text-xs text-text-secondary">
                                Theorique: {item.theoreticalQuantity} - Compte: {item.countedQuantity}
                              </p>
                            </div>
                            <span
                              className={[
                                "font-semibold",
                                item.varianceQuantity > 0
                                  ? "text-success"
                                  : "text-danger",
                              ].join(" ")}
                            >
                              {item.varianceQuantity > 0 ? "+" : ""}
                              {item.varianceQuantity}
                            </span>
                          </div>
                        ))
                    ) : (
                      <div className="px-4 py-3 text-sm text-text-secondary">
                        {activeStockAudit?.closing?.items?.length
                          ? "Aucun ecart stock detecte."
                          : "Le controle de fermeture sera disponible a la cloture de la caisse."}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="mt-4 rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-secondary">
              Ouvrez puis cloturez une caisse pour enregistrer l'historique de stock vendeur.
            </div>
          )}
        </div>

        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-success/10 p-3 text-success">
              <Gift size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">
                Historique des offerts
              </h2>
              <p className="mt-1 text-sm text-text-secondary">
                Chaque article offert reste trace avec son motif, sa valeur et le client concerne.
              </p>
            </div>
          </div>

          {giftHistoryLoading ? (
            <div className="mt-4 rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-secondary">
              Chargement des offerts...
            </div>
          ) : activeGiftHistory.length ? (
            <div className="mt-4 overflow-hidden rounded-xl border border-border bg-background">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <p className="text-sm font-medium text-text-primary">
                  {cashSession?.id ? "Offerts de la session en cours" : "Derniere session cloturee"}
                </p>
                <span className="text-xs text-text-secondary">
                  {activeGiftHistory.length} ligne(s)
                </span>
              </div>
              <div className="max-h-96 overflow-y-auto">
                {activeGiftHistory.map((item) => (
                  <div
                    key={item.orderItemId}
                    className="border-b border-border/70 px-4 py-3 text-sm last:border-b-0"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-text-primary">
                          {item.productName}
                        </p>
                        <p className="text-xs text-text-secondary">
                          {item.quantity} x {formatPrimaryAmount(item.unitPrice || 0, currencySettings)}
                        </p>
                        <p className="mt-1 text-xs text-text-secondary">
                          {item.reasonType === "BONUS_POINTS"
                            ? `Points bonus${item.bonusPointsUsed ? ` (${item.bonusPointsUsed} pt)` : ""}`
                            : item.reasonType === "THRESHOLD_PURCHASE"
                              ? `Seuil d'achat${item.thresholdAmount ? ` (${formatPrimaryAmount(item.thresholdAmount, currencySettings)})` : ""}`
                              : "Offert manuel"}
                          {item.reasonNote ? ` - ${item.reasonNote}` : ""}
                        </p>
                        <p className="mt-1 text-[11px] text-text-secondary">
                          {item.customerName ? `Client: ${item.customerName}` : "Sans client"}{" "}
                          {item.cashierName ? `- Vendeur: ${item.cashierName}` : ""}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-success">
                          {formatPrimaryAmount(item.grossLineTotal || 0, currencySettings)}
                        </p>
                        <p className="text-[11px] text-text-secondary">
                          {new Date(item.createdAt).toLocaleString("fr-FR")}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-secondary">
              Aucun article offert enregistre pour cette session.
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-accent/20 p-3 text-primary">
              <Store size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">
                Contexte de travail
              </h2>
              <p className="mt-1 text-sm text-text-secondary">
                Boutique, zone et tenant utilises par votre session.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {locationItems.map((item, index) => (
              <div
                key={item.label}
                className="rounded-xl border border-border bg-background px-4 py-3"
              >
                <div className="flex items-center gap-2 text-text-secondary">
                  {index === 0 ? <Store size={15} /> : <Warehouse size={15} />}
                  <span className="text-xs uppercase tracking-wide">{item.label}</span>
                </div>
                <p className="mt-2 text-sm font-medium text-text-primary">{item.value}</p>
              </div>
            ))}
          </div>
        </div>

        <div className={settingsCardClassName}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-secondary/15 p-3 text-secondary">
              <UserCog size={18} />
            </div>
            <div className="flex-1">
              <h2 className="text-base font-semibold text-text-primary">Raccourcis</h2>
              <p className="mt-1 text-sm text-text-secondary">
                Accedez rapidement aux ecrans lies a votre compte.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-3">
            <Link
              to="/profile"
              className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary transition hover:border-primary/40"
            >
              <div className="flex items-center gap-3">
                <UserCog size={16} />
                <span>Gerer mon profil</span>
              </div>
              <span className="text-text-secondary">Ouvrir</span>
            </Link>

            <Link
              to="/help"
              className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary transition hover:border-primary/40"
            >
              <div className="flex items-center gap-3">
                <CircleHelp size={16} />
                <span>Aide et assistance</span>
              </div>
              <span className="text-text-secondary">Ouvrir</span>
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-3 text-sm text-text-primary transition hover:border-danger/40"
            >
              <div className="flex items-center gap-3">
                <LogOut size={16} />
                <span>Fermer la session</span>
              </div>
              <span className="text-text-secondary">Quitter</span>
            </button>
          </div>
        </div>
      </div>

      <CashSessionModal
        mode="open"
        isOpen={isOpenCashModalOpen}
        session={cashSession}
        currencySettings={currencySettings}
        submitting={cashSessionSubmitting}
        onClose={() => {
          if (cashSessionSubmitting) return;
          setIsOpenCashModalOpen(false);
        }}
        onSubmit={handleOpenCashSession}
      />
      <CashSessionModal
        mode="close"
        isOpen={isCloseCashModalOpen}
        session={cashSession}
        currencySettings={currencySettings}
        stockItems={closingStockItems}
        stockLoading={closingStockLoading}
        submitting={cashSessionSubmitting}
        onClose={() => {
          if (cashSessionSubmitting) return;
          setIsCloseCashModalOpen(false);
        }}
        onSubmit={handleCloseCashSession}
      />
      <CashMovementModal
        type={cashMovementType}
        isOpen={isCashMovementModalOpen}
        currencySettings={currencySettings}
        submitting={cashSessionSubmitting}
        onClose={() => {
          if (cashSessionSubmitting) return;
          setIsCashMovementModalOpen(false);
        }}
        onSubmit={handleCashMovement}
      />
    </section>
  );
}

export default Settings;

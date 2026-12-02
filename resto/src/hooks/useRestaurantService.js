import { connectSocket } from "../services/socket";
import { restaurantRequest } from "../utils/restaurantRequest";
import { SALES_CATEGORY, salesCategoryQuery } from "../utils/salesCategory.js";
import { useCallback, useEffect, useRef, useState } from "react";
import useAuthStore from "../stores/authStore";
import { canRestaurant } from "../utils/restaurantPermissions";
import { apiGet, apiPost } from "../services/apiClient";
import useRestaurantStore, { newTicket } from "../stores/restaurantStore";
import useRestaurantPrinterStore from "../stores/restaurantPrinterStore";
import useToastStore from "../stores/toastStore";
import {
  printerTarget,
  buildRestaurantSlip,
  ticketSignature,
  serverTicket,
} from "../utils/restaurantService";
import { printBytesViaLocalService } from "../utils/localPrintService";

export default function useRestaurantService({
  scope,
  products,
  receiptSettings,
}) {
  const user = useAuthStore((state) => state.user);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const working = useRef(false);
  const productRef = useRef(products);
  productRef.current = products;
  const showToast = useToastStore((state) => state.showToast);
  const apply = useCallback(
    (order) => {
      const mapped = serverTicket(order, productRef.current);
      useRestaurantStore.getState().update(scope, (state) => ({
        ...state,
        tickets: state.tickets.some((ticket) => ticket.id === mapped.id)
          ? state.tickets.map((ticket) =>
              ticket.id === mapped.id ? mapped : ticket,
            )
          : [...state.tickets, mapped],
      }));
      return mapped;
    },
    [scope],
  );
  const refreshOrders = useCallback(
    async ({ discard = false } = {}) => {
      try {
        const orders = await apiGet(
          "/api/restaurant-orders?" + new URLSearchParams(salesCategoryQuery()),
        );
        useRestaurantStore.getState().update(scope, (state) => {
          const drafts = state.tickets.filter(
            (ticket) =>
              !ticket.serverId &&
              !orders.some((order) => order.id === ticket.id),
          );
          const live = orders.map((order) => {
            const local = state.tickets.find(
              (ticket) => ticket.serverId === order.id,
            );
            if (
              !discard &&
              local?.savedSignature &&
              ticketSignature(local) !== local.savedSignature
            )
              return { ...local, conflict: local.revision !== order.revision };
            return serverTicket(order, productRef.current);
          });
          const tickets = [...drafts, ...live];
          if (!tickets.length) tickets.push(newTicket());
          return {
            ...state,
            tickets,
            activeId: tickets.some((ticket) => ticket.id === state.activeId)
              ? state.activeId
              : tickets[0].id,
          };
        });
        setError("");
        setOnline(true);
      } catch (err) {
        setError(
          err.message || "Impossible de charger les commandes restaurant.",
        );
      }
    },
    [scope],
  );
  useEffect(() => {
    refreshOrders();
    const socket = connectSocket();
    const changed = () => {
      if (!working.current) refreshOrders();
    };
    socket.on("restaurant:changed", changed);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !working.current)
        refreshOrders();
    }, 15000);
    return () => {
      window.clearInterval(timer);
      socket.off("restaurant:changed", changed);
    };
  }, [refreshOrders]);
  const current = () => {
    const state = useRestaurantStore.getState().workspaces[scope];
    return state?.tickets.find((ticket) => ticket.id === state.activeId);
  };
  const printPending = async (id, forceReprint = false) => {
    if (!canRestaurant(user, "print")) return;
    const jobs = await apiGet(`/api/restaurant-orders/${id}/print-jobs`);
    for (const job of jobs) {
      const target = printerTarget(
        useRestaurantPrinterStore.getState().settings,
        job.destination,
      );
      const claimed = await apiPost(
        `/api/restaurant-orders/${id}/print-jobs/${job.id}/claim`,
        {},
      );
      if (claimed.printed) continue;
      try {
        await printBytesViaLocalService({
          bytes: buildRestaurantSlip(claimed, receiptSettings),
          printerServiceUrl: target.url,
          printerName: target.printer,
          jobId: claimed.id,
          jobName: `Resto ${claimed.payload.kind} ${claimed.id}`,
          forceReprint,
        });
        await apiPost(`/api/restaurant-orders/${id}/print-jobs/${job.id}/ack`, {
          claimToken: claimed.claimToken,
        });
      } catch (err) {
        await apiPost(
          `/api/restaurant-orders/${id}/print-jobs/${job.id}/release`,
          { claimToken: claimed.claimToken },
        ).catch(() => {});
        throw err;
      }
    }
  };
  const safePrint = async (id) => {
    try {
      await printPending(id);
    } catch (err) {
      showToast({
        title: "Commande enregistrée · impression en attente",
        message: err.message,
        variant: "warning",
        duration: 7000,
      });
    }
  };
  const persistTicket = async () => {
    const ticket = current();
    if (!ticket?.items.length) throw new Error("Ajoutez au moins un article.");
    if (ticket.status && ticket.status !== "UNPAID")
      throw new Error("Cette addition est réglée ou annulée.");
    if (ticket.conflict)
      throw new Error(
        "La commande a changé sur un autre poste. Rechargez-la avant de continuer.",
      );
    if (ticket.serverId && ticket.savedSignature === ticketSignature(ticket))
      return ticket;
    const body = {
      commandId: crypto.randomUUID(),
      wasteReason: ticket.wasteReason || "",
      id: ticket.id,
      salesCategoryId: SALES_CATEGORY.id || undefined,
      salesCategoryName: SALES_CATEGORY.name || undefined,
      revision: ticket.revision,
      name: ticket.name,
      mode: ticket.mode,
      tableId: ticket.tableId,
      covers: Number(ticket.covers || 0),
      discountAmount: Number(ticket.discountAmount || 0),
      discountReason: ticket.discountReason || "",
      items: ticket.items.map((item) => ({
        lineId: item.lineId,
        productId: item.id,
        quantity: item.cartQty,
        course: item.course || "PLAT",
        serviceGroup:
          item.serviceGroup ??
          { ENTREE: 0, PLAT: 1, DESSERT: 2, BOISSON: 0 }[item.course] ??
          0,
        note: item.note || "",
        isGift: Boolean(item.isGift),
        giftReasonNote: item.giftReasonNote || "",
        optionIds:
          item.optionIds || item.options?.map((option) => option.id) || [],
      })),
    };
    const path = ticket.serverId
        ? `/api/restaurant-orders/${ticket.serverId}`
        : "/api/restaurant-orders",
      method = ticket.serverId ? "PATCH" : "POST";
    try {
      return apply(await restaurantRequest(path, body, method));
    } catch (err) {
      if (!err.status) {
        setOnline(false);
        useRestaurantStore.getState().update(scope, (state) => ({
          ...state,
          pendingOperations: [
            ...(state.pendingOperations || []).filter(
              (item) => item.ticketId !== ticket.id,
            ),
            {
              id: body.commandId,
              ticketId: ticket.id,
              path,
              method,
              body,
              createdAt: new Date().toISOString(),
            },
          ],
        }));
        showToast({
          title: "Commande conservée sur ce poste",
          message:
            "Envoi en attente. Aucun bon cuisine n’a encore été confirmé.",
          variant: "warning",
        });
        return { ...ticket, queued: true };
      }
      throw err;
    }
  };
  const syncPending = () =>
    run(async () => {
      if (!navigator.onLine)
        throw new Error("Connexion nécessaire pour synchroniser.");
      const entries =
        useRestaurantStore.getState().workspaces[scope]?.pendingOperations ||
        [];
      for (const entry of entries) {
        try {
          const result = await restaurantRequest(
            entry.path,
            entry.body,
            entry.method,
          );
          apply(result);
          useRestaurantStore.getState().update(scope, (state) => ({
            ...state,
            pendingOperations: (state.pendingOperations || []).filter(
              (item) => item.id !== entry.id,
            ),
          }));
          await safePrint(result.id);
        } catch (err) {
          useRestaurantStore.getState().update(scope, (state) => ({
            ...state,
            pendingOperations: (state.pendingOperations || []).map((item) =>
              item.id === entry.id
                ? { ...item, error: err.message, conflict: err.status === 409 }
                : item,
            ),
          }));
          throw err;
        }
      }
      setOnline(true);
      await refreshOrders();
    });
  useEffect(() => {
    const connected = () => {
        setOnline(true);
      },
      disconnected = () => setOnline(false);
    window.addEventListener("online", connected);
    window.addEventListener("offline", disconnected);
    return () => {
      window.removeEventListener("online", connected);
      window.removeEventListener("offline", disconnected);
    };
  }, []);

  const run = async (callback) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      return await callback();
    } catch (err) {
      if (err.status === 409) await refreshOrders();
      showToast({
        title: "Service restaurant",
        message: err.message,
        variant: "danger",
      });
      throw err;
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      const ticket = await persistTicket();
      if (ticket.queued) return ticket;
      await safePrint(ticket.serverId);
      await refreshOrders();
      return ticket;
    });
  const courseAction = (course, action) =>
    run(async () => {
      const ticket = current();
      if (!ticket.serverId)
        throw new Error("Envoyez d’abord la commande en cuisine.");
      if (ticket.savedSignature !== ticketSignature(ticket))
        throw new Error(
          "Enregistrez les modifications de l’addition avant de continuer le service.",
        );
      const result = await apiPost(
        `/api/restaurant-orders/${ticket.serverId}/courses/${course}/${action}`,
        { revision: ticket.revision },
      );
      apply(result);
      await safePrint(result.id);
      await refreshOrders();
    });
  const cancel = (reason) =>
    run(async () => {
      if (!reason?.trim()) throw new Error("Indiquez un motif d’annulation.");
      if (!navigator.onLine) throw new Error("Connexion requise pour annuler et conserver l’historique de la commande.");
      let ticket = current();
      if (!ticket.serverId) ticket = await persistTicket();
      if (ticket.queued) throw new Error("Synchronisez la commande avant de l’annuler.");
      apply(await restaurantRequest(
        "/api/restaurant-orders/" + ticket.serverId + "/cancel",
        {revision:ticket.revision,reason:reason.trim(),commandId:crypto.randomUUID()},
      ));
      await safePrint(ticket.serverId);
      await refreshOrders();
    });
  const bill = () =>
    run(async () => {
      if (!navigator.onLine)
        throw new Error("Connexion requise pour lancer l’addition.");
      const ticket = await persistTicket();
      if (ticket.queued)
        throw new Error("Synchronisez la commande avant l’addition.");
      const issued = apply(
        await apiPost(`/api/restaurant-orders/${ticket.serverId}/bill`, {
          revision: ticket.revision,
        }),
      );
      await safePrint(ticket.serverId);
      await refreshOrders();
      return issued;
    });
  const voidBill = (reason) =>
    run(async () => {
      const ticket = current();
      apply(
        await restaurantRequest(
          `/api/restaurant-orders/${ticket.serverId}/void-bill`,
          {
            revision: ticket.revision,
            reason,
          },
        ),
      );
      await safePrint(ticket.serverId);
      await refreshOrders();
    });
  const redistribute = (operation, body) =>
    run(async () => {
      const ticket = current();
      if (!ticket.serverId || ticket.savedSignature !== ticketSignature(ticket))
        throw new Error("Enregistrez la commande avant la repartition.");
      const result = await apiPost(
        `/api/restaurant-orders/${ticket.serverId}/${operation}`,
        { ...body, revision: ticket.revision },
      );
      apply(result.source);
      for (const target of result.targets) apply(target);
      await safePrint(result.source.id);
      for (const target of result.targets) await safePrint(target.id);
      await refreshOrders();
      return result;
    });
  const retry = () =>
    run(async () => {
      const ticket = current();
      if (ticket?.serverId) {
        try {
          await printPending(ticket.serverId);
        } catch (err) {
          if (
            err.uncertain &&
            window.confirm(
              "L impression precedente est incertaine. Avez-vous verifie qu aucun ticket n est sorti et souhaitez-vous vraiment reimprimer ?",
            )
          )
            await printPending(ticket.serverId, true);
          else throw err;
        }
      }
      await refreshOrders();
    });
  return {
    online,
    syncPending,
    apply,
    busy,
    error,
    save,
    courseAction,
    cancel,
    bill,
    voidBill,
    redistribute,
    retry,
    refreshOrders,
    printPending,
    safePrint,
    current,
  };
}

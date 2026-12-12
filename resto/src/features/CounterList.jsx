import RestaurantCreateTableModal from "../components/ui/restaurantCreateTableModal";
import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Search,
  SlidersHorizontal,
  LayoutGrid,
  UtensilsCrossed,
  Flower2,
  Plus,
  Minus,
  Trash2,
  Pencil,
  Banknote,
  CreditCard,
  QrCode,
  ShoppingBag,
  X,
  RefreshCw,
  Armchair,
  Check,
  Leaf,
  ChefHat,
} from "lucide-react";
import { connectSocket } from "../services/socket";
import { apiGet, apiPost, buildUrl } from "../services/apiClient";
import { useProductsData } from "../hooks/useProductsData";
import useAuthStore from "../stores/authStore";
import useCurrencyStore from "../stores/currencyStore";
import useReceiptSettingsStore from "../stores/receiptSettingsStore";
import useRestaurantService from "../hooks/useRestaurantService";
import RestaurantServicePanel, {
  RestaurantLineService,
  RestaurantOrderActions,
  RestaurantGroupActions,
} from "../components/ui/restaurantServicePanel";
import RestaurantCashierControls, {
  RestaurantGiftControl,
} from "../components/ui/restaurantCashierControls";
import RestaurantClosureControl from "../components/ui/restaurantClosureControl";
import RestaurantThemeControl from "../components/ui/restaurantThemeControl";
import { canRestaurant } from "../utils/restaurantPermissions";
import useToastStore from "../stores/toastStore";
import useRestaurantStore, { newTicket, openTableTicket, closeCanceledTicket, clearClosedTable, hideTicketTabs, revealTicketTab, finishPaidTicket } from "../stores/restaurantStore";
import {
  SALES_CATEGORY,
  matchesSalesCategory,
} from "../utils/salesCategory.js";
import { ticketSignature } from "../utils/restaurantService";
import { changeQuantity, filterMenu, serviceGroup } from "../utils/restaurant";
import { convertToPrimaryAmount, formatPrimaryAmount } from "../utils/currency";
import { hasAnyPermission } from "../utils/permissions";
import RestaurantPaymentModal from "../components/ui/restaurantPaymentModal";
import RestaurantApprovalModal from "../components/ui/restaurantApprovalModal";
import RestaurantFloorPlan from "../components/ui/restaurantFloorPlan";
import RestaurantOptionsModal from "../components/ui/restaurantOptionsModal";
import Modal from "../components/ui/modal";
import CashSessionModal from "../components/ui/cashSessionModal";

function ProductImage({ product }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="product-image">
      {(!product.imageUrl || failed || !loaded) && (
        <div className="menu-photo-placeholder">
          <UtensilsCrossed size={32} />
          <span>Photo à ajouter</span>
        </div>
      )}
      {product.imageUrl && !failed && (
        <img
          src={buildUrl(product.imageUrl)}
          alt={product.product}
          loading="lazy"
          className={loaded ? "loaded" : ""}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

export default function CounterList() {
  const user = useAuthStore((state) => state.user);
  const scope = `${user?.tenantId || ""}:${user?.id || ""}:${SALES_CATEGORY.id || SALES_CATEGORY.name}`;
  const workspace = useRestaurantStore((state) => state.workspaces[scope]);
  const ensure = useRestaurantStore((state) => state.ensure);
  const update = useRestaurantStore((state) => state.update);
  const settings = useCurrencyStore((state) => state.settings);
  const loadCurrency = useCurrencyStore((state) => state.loadSettings);
  const loadReceipt = useReceiptSettingsStore((state) => state.loadSettings);
  const receiptSettings = useReceiptSettingsStore((state) => state.settings);

  const showToast = useToastStore((state) => state.showToast);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [tables, setTables] = useState(workspace?.cachedTables || []);
  const [cashOpen, setCashOpen] = useState(false);
  const [openingCash, setOpeningCash] = useState(false);
  const [cashSession, setCashSession] = useState(
    workspace?.lastCashSession || null,
  );
  const [configuration, setConfiguration] = useState(
    workspace?.configuration || { options: {} },
  );
  const [optionsProduct, setOptionsProduct] = useState(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [search, setSearch] = useState("");
  const [family, setFamily] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [ticketName, setTicketName] = useState("");
  const [clearOpen, setClearOpen] = useState(false);
  const [createTableOpen,setCreateTableOpen]=useState(false);
  const [closeAllOpen,setCloseAllOpen]=useState(false);
  const { products, loading, refresh } = useProductsData({
    storageZoneId: cashSession?.storageZoneId || "__cash_session_required__",
  });
  const service = useRestaurantService({ scope, products, receiptSettings });
  const ticket = workspace?.tickets.find(
    (item) => item.id === workspace.activeId,
  );
  const items = ticket?.items || [];
  const visibleTickets=(workspace?.tickets||[]).filter(item=>!workspace?.hiddenTicketIds?.includes(item.id));
  const category = {
    id: SALES_CATEGORY.id || products[0]?.categoryId || "__category_required__",
    name:
      products[0]?.category ||
      SALES_CATEGORY.name ||
      "Activité de cette caisse",
  };
  const selectedGroup = Number(
    ticket?.nextServiceGroup ?? Math.max(0, ...items.map(serviceGroup)),
  );
  const selectedCourse = ["ENTREE", "PLAT", "DESSERT"][
    Math.min(selectedGroup, 2)
  ];
  const scopedProducts = products;
  const families = [
    ...new Set(
      scopedProducts
        .map((item) => item.family)
        .filter((value) => value && value !== "N/A"),
    ),
  ];
  const visibleProducts = filterMenu(products, category, family, search)
    .filter(
      (item) => !favoritesOnly || workspace?.favoriteIds?.includes(item.id),
    )
    .filter((item) => !availableOnly || Number(item.quantity) > 0);
  const money = (amount) => formatPrimaryAmount(amount, settings);
  const price = (item) =>
    convertToPrimaryAmount(item.price, item.currencyCode, settings);
  const subtotal =
    Math.round(
      items.reduce(
        (sum, item) => sum + (item.isGift ? 0 : price(item) * item.cartQty),
        0,
      ) * 100,
    ) / 100;
  const total = Math.max(
    0,
    Math.round((subtotal - Number(ticket?.discountAmount || 0)) * 100) / 100,
  );
  const count = items.reduce((sum, item) => sum + item.cartQty, 0);
  const canOpenCash = hasAnyPermission(user, ["cash_sessions.open"]);
  const can = (permission) => canRestaurant(user, permission);
  const editable =
    can(ticket?.serverId ? "update" : "create") &&
    (!ticket?.status || ticket.status === "UNPAID") &&
    ticket?.billState !== "ISSUED" &&
    !workspace?.pendingOperations?.some((item) => item.ticketId === ticket?.id);
  const cancellationDisabledReason = !can("cancel")
    ? "Votre compte n’a pas la permission d’annuler une commande. Contactez un responsable."
    : ticket?.paidOrderId || ticket?.status === "PAID"
      ? "Cette commande a déjà reçu un paiement. Son annulation est bloquée."
      : ticket?.status === "CANCELED"
        ? "Cette commande est déjà annulée."
        : workspace?.pendingOperations?.some((item) => item.ticketId === ticket?.id)
          ? "Synchronisez les modifications en attente avant d’annuler la commande."
          : !items.length ? "Ajoutez des articles à la commande avant de l’annuler." : "";
  const cancelable = !cancellationDisabledReason;
  const patchTicket = (change, id = ticket?.id) =>
    update(scope, (state) => ({
      ...state,
      tickets: state.tickets.map((item) =>
        item.id === id ? change(item) : item,
      ),
    }));

  const closeRestaurantTable = async (table) => {
    if (!table?.id) throw new Error("Choisissez une table à fermer.");
    if (!can("close_table")) throw new Error("Permission de fermeture de table requise.");
    const local = useRestaurantStore.getState().workspaces[scope];
    if (local?.tickets.some(item => item.tableId === table.id && item.items.length && (!item.serverId || local.pendingOperations?.some(command => command.ticketId === item.id) || (item.savedSignature && item.savedSignature !== ticketSignature(item))))) throw new Error("Enregistrez et synchronisez les commandes avant de fermer la table.");
    await apiPost("/api/restaurant-tables/" + table.id + "/close", {});
    update(scope, state => clearClosedTable(state,table.id));
    await service.refreshOrders();
    const rows = await apiGet("/api/restaurant-tables?storeId=" + encodeURIComponent(user.storeId));
    setTables(rows);update(scope,state=>({...state,cachedTables:rows}));
    showToast({title:"Table fermée",message:"La table est libérée et le bloc de commande est vide.",variant:"success"});
  };

  useEffect(() => {
    ensure(scope);
  }, [ensure, scope]);
  useEffect(() => {
    loadCurrency();
    loadReceipt();
  }, [loadCurrency, loadReceipt]);
  const loadSession = useCallback(async () => {
    setSessionLoading(true);
    setSessionError("");
    try {
      const session = await apiGet("/api/cash-sessions/current");
      setCashSession(session);
      update(scope, (state) => ({ ...state, lastCashSession: session }));
    } catch (error) {
      if (error.status) {
        setCashSession(null);
        update(scope, (state) => ({ ...state, lastCashSession: null }));
      }
      if (error.status !== 404) setSessionError(error.message);
    } finally {
      setSessionLoading(false);
    }
  }, [scope, update]);
  useEffect(() => {
    loadSession();
  }, [loadSession]);
  useEffect(() => {
    const onFocus = () => {
      loadSession();
      refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadSession, refresh]);

  useEffect(() => {
    let active = true;
    const loadTables = () => apiGet(
      "/api/restaurant-tables" +
        (user?.storeId ? "?storeId=" + encodeURIComponent(user.storeId) : ""),
    )
      .then((data) => {
        if (active) {
          const rows = Array.isArray(data) ? data : [];
          setTables(rows);
          update(scope, (state) => ({ ...state, cachedTables: rows }));
        }
      })
      .catch((error) => {
        if (active)
          showToast({
            title: "Tables",
            message: error.message,
            variant: "danger",
          });
      });
    loadTables();
    const tableSocket = connectSocket();
    tableSocket.on("restaurant:tables-changed", loadTables);
    tableSocket.on("restaurant:changed", loadTables);
    window.addEventListener("focus", loadTables);
    return () => {
      active = false;
      tableSocket.off("restaurant:tables-changed", loadTables);
      tableSocket.off("restaurant:changed", loadTables);
      window.removeEventListener("focus", loadTables);
    };
  }, [user?.storeId, scope, showToast, update]);
  useEffect(() => {
    let active = true;
    apiGet("/api/restaurant/configuration")
      .then((result) => {
        if (active) {
          setConfiguration(result);
          update(scope, (state) => ({ ...state, configuration: result }));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [scope, update]);
  const changeItem = (product, delta) => {
    if (
      delta > 0 &&
      !product.lineId &&
      !product.optionIds &&
      configuration.options?.[product.id]?.length
    ) {
      setOptionsProduct(product);
      return;
    }
    if (delta < 0 && !product.lineId) {
      const existing = items.find(
        (item) =>
          item.id === product.id && serviceGroup(item) === selectedGroup,
      );
      if (existing) product = { ...existing, quantity: product.quantity };
    }
    const consumed = items
      .filter((item) => item.id === product.id)
      .reduce((sum, item) => sum + (item.stockConsumedQuantity || 0), 0);
    product = {
      ...product,
      quantity: Number(product.quantity || 0) + consumed,
    };
    if (
      !matchesSalesCategory(product) ||
      !editable ||
      service.busy ||
      !cashSession ||
      paymentOpen
    )
      return;
    if (delta < 0 && ticket?.serverId && !can("remove_item")) return;
    if (!ticket) {
      if (delta <= 0) return;
      const next = newTicket();
      if (!can("tables") && can("takeaway")) { next.mode = "À emporter"; next.name = "À emporter"; }
      next.items = changeQuantity([], {...product, course: product.course || selectedCourse, serviceGroup: product.serviceGroup ?? selectedGroup}, delta);
      if (!next.items.length) return;
      update(scope, state => ({...state, activeId: next.id, tickets: [...state.tickets, next]}));
      return;
    }
    patchTicket((current) => ({
      ...current,
      items: changeQuantity(
        current.items,
        {
          ...product,
          course: product.course || selectedCourse,
          serviceGroup: product.serviceGroup ?? selectedGroup,
        },
        delta,
      ),
    }));
  };
  const handleScan = (event) => {
    if (event.key !== "Enter") return;
    const code = search.trim().toLowerCase();
    const product = scopedProducts.find((item) =>
      [item.sku, item.scanCode].some(
        (value) => value && String(value).toLowerCase() === code,
      ),
    );
    if (!product)
      return;
    event.preventDefault();
    changeItem(product, 1);
    setSearch("");
  };
  const addTicket = () => {
    if (service.busy || paymentOpen || !can("create")) return;
    const next = newTicket();
    if (!can("tables") && can("takeaway")) {
      next.mode = "À emporter";
      next.name = "À emporter";
    }
    update(scope, (state) => ({
      ...state,
      activeId: next.id,
      tickets: [...state.tickets, next],
    }));
  };
  const openPayment = async () => {
    if (
      !can("pay") ||
      service.busy ||
      (ticket?.status && ticket.status !== "UNPAID")
    )
      return;
    if (
      !navigator.onLine ||
      workspace?.pendingOperations?.some((item) => item.ticketId === ticket?.id)
    ) {
      showToast({
        title: "Connexion requise",
        message: "Synchronisez la commande avant le règlement.",
        variant: "warning",
      });
      return;
    }
    try {
      await service.preparePayment();
      setPaymentOpen(true);
    } catch {
      /* error shown by service */
    }
  };

  return (
    <div className="restaurant-pos">
      <section className="menu-panel">
        <header className="menu-toolbar">
          <div className="toolbar-title">
            <span className="toolbar-menu">
              <UtensilsCrossed size={19} />
            </span>
            <div>
              <h1>À la carte</h1>
              <p>Un bon service commence ici.</p>
            </div>
          </div>
          <label className="menu-search">
            <Search size={19} />
            <input
              value={search}
              onKeyDown={handleScan}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rechercher un article…"
              aria-label="Rechercher un article"
            />
            <kbd>⌕</kbd>
          </label>
          <button
            className={`icon-button ${availableOnly ? "active" : ""}`}
            onClick={() => setAvailableOnly(!availableOnly)}
            aria-label="Afficher uniquement les articles en stock"
            aria-pressed={availableOnly}
          >
            <SlidersHorizontal size={19} />
          </button>
          <button
            className="icon-button"
            onClick={() => {
              loadSession();
              refresh();
            }}
            aria-label="Actualiser le catalogue"
          >
            <RefreshCw size={18} />
          </button>
        <RestaurantThemeControl />
        <RestaurantClosureControl
          user={user}
          scope={scope}
          session={cashSession}
          currencySettings={settings}
          receiptSettings={receiptSettings}
          onClosed={loadSession}
        />
        </header>
        <div className="restaurant-sync-banner" role="status">
          {service.online
            ? "Connexion serveur"
            : "Hors connexion · catalogue en mémoire"}{" "}
          · {workspace?.pendingOperations?.length || 0} envoi(s) en attente{" "}
          <button
            disabled={service.busy || !navigator.onLine}
            onClick={() =>
              service.syncPending().catch((error) =>
                showToast({
                  title: "Synchronisation",
                  message: error.message,
                  variant: "warning",
                }),
              )
            }
          >
            Synchroniser
          </button>
          {workspace?.pendingOperations
            ?.filter((item) => item.error)
            .map((item) => (
              <p key={item.id}>
                {item.error}
                {item.conflict
                  ? " · Rechargez la version serveur pour comparer avant une correction manuelle."
                  : ""}
                {item.conflict && (
                  <button
                    onClick={() => {
                      if (
                        window.confirm(
                          "Abandonner cet envoi en conflit et recharger la commande serveur ?",
                        )
                      ) {
                        update(scope, (state) => ({
                          ...state,
                          pendingOperations: state.pendingOperations.filter(
                            (entry) => entry.id !== item.id,
                          ),
                        }));
                        service.refreshOrders({ discard: true });
                      }
                    }}
                  >
                    Abandonner cet envoi et recharger
                  </button>
                )}
              </p>
            ))}
        </div>
        <div className="activity-picker">
          <span>
            <Flower2 size={16} /> {category.name}
          </span>
          <small>Catégorie gérée dans l’administration</small>
        </div>
        <div className="menu-category-strip" aria-label="Familles de produits">
          <button
            className={`category-tile ${favoritesOnly ? "selected" : ""}`}
            onClick={() => setFavoritesOnly(!favoritesOnly)}
          >
            <span>★</span>
            <strong>Favoris</strong>
          </button>
          <button
            className={`category-tile ${!family ? "selected" : ""}`}
            onClick={() => setFamily("")}
          >
            <LayoutGrid size={24} />
            <strong>Tous</strong>
            <small>{scopedProducts.length} références</small>
          </button>
          {families.map((name, index) => {
            const Icon = [ChefHat, UtensilsCrossed, Leaf, Flower2][index % 4];
            return (
              <button
                className={`category-tile ${family === name ? "selected" : ""}`}
                key={name}
                onClick={() => setFamily(name)}
              >
                <Icon size={24} />
                <strong>{name}</strong>
                <small>
                  {scopedProducts.filter((item) => item.family === name).length}{" "}
                  références
                </small>
              </button>
            );
          })}
        </div>
        {!sessionLoading && !cashSession && (
          <div className="cash-notice">
            <Banknote size={18} />
            <span>
              {sessionError ||
                "Ouvrez une session de caisse pour commencer les ventes."}
            </span>
            {canOpenCash ? (
              <button onClick={() => setCashOpen(true)}>
                Ouvrir la caisse
              </button>
            ) : (
              <Link to="/settings">Gérer la caisse</Link>
            )}
          </div>
        )}

        <div className="menu-results-header">
          <span>
            {category?.name || "Votre menu"}{" "}
            <small>{visibleProducts.length} articles</small>
          </span>
          <span className="live-label">
            <i />
            {cashSession ? "Service ouvert" : "Caisse fermée"}
          </span>
        </div>
        <div className="menu-products">
          {loading ? (
            <div className="menu-empty">
              <RefreshCw className="spin" size={26} />
              <h3>Préparation du menu…</h3>
            </div>
          ) : !visibleProducts.length ? (
            <div className="menu-empty">
              <Search size={32} />
              <h3>
                {search
                  ? "Aucun article trouvé"
                  : "Ce menu attend ses premiers articles"}
              </h3>
              <p>
                {search
                  ? "Essayez un autre nom ou retirez le filtre de stock."
                  : `Affectez vos articles à la catégorie « ${category.name} » dans l’administration.`}
              </p>
              {search && (
                <button
                  className="quiet-button"
                  onClick={() => {
                    setSearch("");
                    setAvailableOnly(false);
                  }}
                >
                  Effacer la recherche
                </button>
              )}
            </div>
          ) : (
            visibleProducts.map((product) => {
              const inCart = items.find(
                (item) =>
                  item.id === product.id &&
                  serviceGroup(item) === selectedGroup &&
                  item.stage !== "SERVED",
              );
              const unavailable =
                !product.hasTechnicalSheet || Number(product.quantity) <= 0;
              return (
                <article
                  key={product.id}
                  className={`menu-product ${inCart ? "in-cart" : ""}`}
                >
                  <button
                    type="button"
                    className="product-photo product-photo-add"
                    aria-label={"Ajouter " + product.product + " au panier"}
                    title={"Ajouter " + product.product + " au panier"}
                    disabled={!cashSession || !editable || service.busy || paymentOpen || inCart?.cartQty >= 999}
                    onClick={() => changeItem(product, 1)}
                  >
                    <ProductImage
                      key={product.imageUrl || product.id}
                      product={product}
                    />
                    <span
                      className={`stock-chip ${unavailable ? "unavailable" : ""}`}
                    >
                      {unavailable
                        ? "Vente autorisée"
                        : `${product.quantity} disponibles`}
                    </span>
                    {inCart && (
                      <span className="product-check">
                        <Check size={14} />
                      </span>
                    )}
                  </button>
                  <div className="product-info">
                    <p className="product-family">
                      {product.family === "N/A"
                        ? category.name
                        : product.family}
                    </p>
                    <h3>{product.product}</h3>
                    <button
                      className="restaurant-favorite"
                      aria-label={"Favori " + product.product}
                      aria-pressed={Boolean(
                        workspace?.favoriteIds?.includes(product.id),
                      )}
                      onClick={() =>
                        update(scope, (state) => ({
                          ...state,
                          favoriteIds: state.favoriteIds?.includes(product.id)
                            ? state.favoriteIds.filter(
                                (id) => id !== product.id,
                              )
                            : [...(state.favoriteIds || []), product.id],
                        }))
                      }
                    >
                      {workspace?.favoriteIds?.includes(product.id) ? "★" : "☆"}
                    </button>
                    <div className="product-price">
                      <strong>{money(price(product))}</strong>
                      <span>
                        <Leaf size={12} />
                        {product.hasTechnicalSheet
                          ? "Fiche recette"
                          : "Sans fiche"}
                      </span>
                    </div>
                    {inCart ? (
                      <div className="quantity-control">
                        <button
                          onClick={() => changeItem(product, -1)}
                          aria-label={`Retirer un ${product.product}`}
                        >
                          <Minus size={15} />
                        </button>
                        <strong>{inCart.cartQty}</strong>
                        <button
                          disabled={inCart.cartQty >= 999}
                          onClick={() => changeItem(product, 1)}
                          aria-label={`Ajouter un ${product.product}`}
                        >
                          <Plus size={15} />
                        </button>
                      </div>
                    ) : (
                      <button
                        className="add-dish"
                        disabled={
                          !cashSession ||
                          !editable ||
                          service.busy
                        }
                        onClick={() => changeItem(product, 1)}
                      >
                        <Plus size={14} />
                        Ajouter au ticket
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
        <footer className="tickets-bar">
          <span className="tickets-label">
            <Armchair size={19} />
            <span>
              Tickets
              <br />
              <small>En cours</small>
            </span>
          </span>
          <div className="ticket-tabs">
            {visibleTickets.map((item, index) => (
              <div key={item.id} className="ticket-tab-container">
              <button
                className={`ticket-tab ${ticket?.id === item.id ? "selected" : ""}`}
                disabled={service.busy || paymentOpen}
                onClick={() =>
                  update(scope, (state) => ({ ...state, activeId: item.id }))
                }
              >
                <span className="table-dot">{index + 1}</span>
                <span>
                  <strong>{item.name}</strong>
                  <small>
                    {item.items.reduce((sum, line) => sum + line.cartQty, 0)}{" "}
                    articles · {item.mode}
                  </small>
                </span>
                {item.items.length > 0 && <i />}
              </button>
              <button type="button" className="ticket-tab-close" title="Fermer cet onglet sans annuler la commande" aria-label={"Fermer le ticket "+item.name} disabled={service.busy||paymentOpen} onClick={()=>update(scope,state=>hideTicketTabs(state,[item.id]))}><X size={13}/></button>
              </div>
            ))}
          </div>
          <button type="button" className="quiet-button ticket-close-all" disabled={service.busy||paymentOpen||!visibleTickets.length} onClick={()=>setCloseAllOpen(true)} title="Fermer tous les onglets sans annuler les commandes">Fermer tous</button>
          <button
            className="new-ticket icon-button"
            onClick={addTicket}
            aria-label="Nouveau ticket"
            disabled={service.busy || paymentOpen || !can("create")}
          >
            <Plus size={20} />
          </button>
        </footer>
      </section>
      <aside className={`order-panel ${mobileCartOpen ? "mobile-open" : ""}`}>
        <div className="order-heading">
          <div>
            <span className="eyebrow">COMMANDE EN COURS</span>
            <h2>{ticket?.name || "Votre ticket"}</h2>
            <p>{user?.storeName || "Bienvenue chez Lili"}</p>
          </div>
          <button
            className="icon-button"
            aria-label="Renommer le ticket"
            disabled={!ticket || !editable || service.busy}
            onClick={() => {
              setTicketName(ticket?.name || "");
              setRenameOpen(true);
            }}
          >
            <Pencil size={17} />
          </button>
        <RestaurantCashierControls
          ticket={ticket}
          tables={tables}
          tickets={workspace?.tickets || []}
          user={user}
          editable={Boolean(ticket) && editable}
          busy={service.busy || paymentOpen}
          patchTicket={patchTicket}
          onCloseTable={()=>closeRestaurantTable(tables.find(table=>table.id===ticket?.tableId) || {id:ticket?.tableId})}
          service={service}
        />
          <button
            className="mobile-close icon-button"
            onClick={() => setMobileCartOpen(false)}
            aria-label="Fermer le ticket"
          >
            <X size={20} />
          </button>
        </div>
        <div className="service-tabs">
          {["Sur place", "À emporter", "Livraison"].map((mode) => (
            <button
              key={mode}
              className={ticket?.mode === mode ? "selected" : ""}
              disabled={
                !ticket ||
                !editable ||
                service.busy ||
                !can(mode === "Sur place" ? "tables" : "takeaway")
              }
              onClick={() =>
                patchTicket((current) => ({
                  ...current,
                  mode,
                  tableId: mode === "Sur place" ? current.tableId : null,
                  covers: mode === "Sur place" ? current.covers : 0,
                  name: mode === "Sur place" ? "Nouvelle commande" : mode,
                }))
              }
            >
              {mode}
            </button>
          ))}
        </div>

        <RestaurantServicePanel
          ticket={ticket}
          service={service}
          editable={editable && !paymentOpen}
          onNextGroup={() => {
            if (
              selectedGroup >= 149 ||
              !items.some((item) => serviceGroup(item) === selectedGroup)
            )
              return;
            patchTicket((current) => ({
              ...current,
              nextServiceGroup:
                Math.max(selectedGroup, ...current.items.map(serviceGroup)) + 1,
            }));
          }}
        />
        {ticket?.items.some((item) => item.stockConsumedQuantity > 0) && (
          <label className="resto-field">
            Motif de correction / perte
            <input
              value={ticket.wasteReason || ""}
              disabled={!editable}
              onChange={(e) =>
                patchTicket((current) => ({
                  ...current,
                  wasteReason: e.target.value,
                }))
              }
              placeholder="Obligatoire si un plat préparé est retiré"
            />
          </label>
        )}
        <div className="order-section-heading">
          <span>
            Votre sélection <small>{count}</small>
          </span>
          <button
            disabled={!count || Boolean(ticket?.serverId) || !editable}
            onClick={() => setClearOpen(true)}
            aria-label="Vider le ticket"
          >
            <Trash2 size={15} />
          </button>
        </div>
        <div className="order-lines">
          {!items.length ? (
            <div className="order-empty">
              <span>
                <ShoppingBag size={32} />
              </span>
              <h3>Une envie à ajouter ?</h3>
              <p>
                Choisissez vos articles dans le menu.
                <br />
                Ils apparaîtront ici.
              </p>
            </div>
          ) : (
            [...items]
              .sort((a, b) => serviceGroup(a) - serviceGroup(b))
              .map((item, index, sorted) => (
                <div
                  className="restaurant-group-line"
                  key={item.lineId || item.id}
                >
                  {(index === 0 ||
                    serviceGroup(sorted[index - 1]) !== serviceGroup(item)) && (
                    <div className="restaurant-service-divider">
                      <span>
                        {serviceGroup(item) === 0
                          ? "Premier service"
                          : "À suivre"}
                      </span>
                      <RestaurantGroupActions
                        group={serviceGroup(item)}
                        ticket={ticket}
                        service={service}
                        allowed={can("courses")}
                      />
                    </div>
                  )}
                  <div className="order-line">
                    <div className="order-line-photo">
                      <ProductImage product={item} />
                    </div>
                    <div className="order-line-detail">
                      <h3>{item.product}</h3>
                      {item.options?.length > 0 && (
                        <small>
                          {item.options
                            .map((option) => option.label)
                            .join(", ")}
                        </small>
                      )}
                      <span className="line-unit-price">
                        {money(price(item))}
                      </span>
                      <RestaurantLineService
                        item={item}
                        editable={editable && !service.busy}
                        onChange={(change) =>
                          patchTicket((current) => ({
                            ...current,
                            items: current.items.map((line) =>
                              (line.lineId || line.id) ===
                              (item.lineId || item.id)
                                ? { ...line, ...change }
                                : line,
                            ),
                          }))
                        }
                      />
                      {can("gift") && (
                        <RestaurantGiftControl
                          item={item}
                          disabled={!editable || service.busy}
                          onChange={(change) =>
                            patchTicket((current) => ({
                              ...current,
                              items: current.items.map((line) =>
                                line.lineId === item.lineId
                                  ? { ...line, ...change }
                                  : line,
                              ),
                            }))
                          }
                        />
                      )}
                      <div className="line-quantity">
                        <button
                          onClick={() =>
                            changeItem(
                              {
                                ...(products.find(
                                  (product) => product.id === item.id,
                                ) || { ...item, quantity: item.cartQty }),
                                lineId: item.lineId,
                                course: item.course,
                                serviceGroup: serviceGroup(item),
                              },
                              -1,
                            )
                          }
                          aria-label={`Diminuer ${item.product}`}
                          disabled={
                            !editable ||
                            service.busy ||
                            (Boolean(ticket.serverId) && !can("remove_item"))
                          }
                        >
                          <Minus size={12} />
                        </button>
                        <span>{item.cartQty}</span>
                        <button
                          onClick={() =>
                            changeItem(
                              {
                                ...(products.find(
                                  (product) => product.id === item.id,
                                ) || { ...item, quantity: item.cartQty }),
                                lineId: item.lineId,
                                course: item.course,
                              },
                              1,
                            )
                          }
                          aria-label={`Augmenter ${item.product}`}
                          disabled={!editable || service.busy}
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    </div>
                    <div className="line-end">
                      <button
                        onClick={() =>
                          patchTicket((current) => ({
                            ...current,
                            items: current.items.filter(
                              (line) =>
                                (line.lineId || line.id) !==
                                (item.lineId || item.id),
                            ),
                          }))
                        }
                        aria-label={`Supprimer ${item.product}`}
                        disabled={
                          !editable ||
                          service.busy ||
                          (Boolean(ticket.serverId) && !can("remove_item"))
                        }
                      >
                        <X size={13} />
                      </button>
                      <strong>
                        {item.isGift
                          ? "Offert"
                          : money(price(item) * item.cartQty)}
                      </strong>
                    </div>
                  </div>
                </div>
              ))
          )}
        </div>
        <div className="order-bottom">
          <RestaurantOrderActions
            ticket={ticket}
            service={service}
            editable={editable}
            cancelable={cancelable}
            cancellationDisabledReason={cancellationDisabledReason}
            onCloseTicket={()=>{
              update(scope,state=>closeCanceledTicket(state,ticket.id));
              showToast({title:"Ticket fermé",message:ticket.pendingPrints?"L’annulation reste dans Caisse et vente, où vous pouvez reprendre l’impression en attente.":"L’annulation reste consultable dans Caisse et vente.",variant:"info"});
            }}
            permissions={{ bill: can("bill"), print: can("print") }}
          />
          <div className="order-summary">
            <div>
              <span>Sous-total</span>
              <span>{money(subtotal)}</span>
            </div>
            <div>
              <span>Articles</span>
              <span>{count}</span>
            </div>
            {Number(ticket?.discountAmount || 0) > 0 && (
              <div>
                <span>Réduction</span>
                <span>− {money(ticket.discountAmount)}</span>
              </div>
            )}
            <div className="grand-total">
              <strong>{ticket?.status === "CANCELED" ? "Total annulé" : "Total à payer"}</strong>
              <strong>{money(total)}</strong>
            </div>
          </div>
          <div className="payment-options">
            {[
              { id: "cash", label: "Espèces", icon: Banknote },
              { id: "card", label: "Carte bancaire", icon: CreditCard },
              { id: "mobile", label: "Mobile Money", icon: QrCode },
            ].map(({ id, label, icon }) => (
              <button
                key={id}
                className={paymentMethod === id ? "selected" : ""}
                onClick={() => setPaymentMethod(id)}
                aria-pressed={paymentMethod === id}
              >
                <span>{React.createElement(icon, { size: 20 })}</span>
                {label}
              </button>
            ))}
          </div>
          <button
            className="checkout-button"
            disabled={
              !items.length ||
              !cashSession ||
              !can("pay") ||
              (ticket?.status && ticket.status !== "UNPAID") ||
              service.busy ||
              sessionLoading
            }
            onClick={openPayment}
          >
            <span>{ticket?.status === "CANCELED" ? "Commande annulée" : "Encaisser la commande"}</span>
            <span>{money(total)}</span>
          </button>
          <p className="checkout-caption">
            Paiement sécurisé · Stock actualisé à la vente
          </p>
        </div>
      </aside>
      <button
        className="mobile-cart-trigger green-button"
        onClick={() => setMobileCartOpen(true)}
      >
        <ShoppingBag size={18} />
        Voir le ticket · {count} articles<span>{money(total)}</span>
      </button>
      <CashSessionModal
        isOpen={cashOpen}
        onClose={() => {
          if (!openingCash) setCashOpen(false);
        }}
        currencySettings={settings}
        submitting={openingCash}
        onSubmit={async ({ amount, note }) => {
          if (openingCash) return;
          setOpeningCash(true);
          try {
            const session = await apiPost("/api/cash-sessions/open", {
              openingFloat: amount,
              note,
            });
            setCashSession(session);
            setCashOpen(false);
            setSessionError("");
            showToast({
              title: "La caisse est ouverte",
              message: "Vous pouvez commencer le service.",
              variant: "success",
            });
          } catch (error) {
            showToast({
              title: "Ouverture impossible",
              message: error.message,
              variant: "danger",
            });
          } finally {
            setOpeningCash(false);
          }
        }}
      />
      <RestaurantPaymentModal
        open={paymentOpen}
        initialMethod={paymentMethod}
        ticket={ticket}
        scope={scope}
        onClose={() => setPaymentOpen(false)}
        onSettled={(result) => {
          service.apply(result.order);
          if(result.order.status === "PAID"){
            update(scope,state=>finishPaidTicket(state,result.order,result.tableClosed||Boolean(result.order.tableClosedAt)));
            setPaymentOpen(false);
            showToast({title:"Vente enregistrée",message:result.tableClosed?"Paiement confirmé. La table est libérée.":"Paiement confirmé. Le ticket est enregistré.",variant:"success"});
          }
          // Printing and refreshes run after confirmation and cannot block the sale.
          void service.safePrint(result.order.id);
          void Promise.all([service.refreshOrders(),refresh(),loadSession()]).catch(()=>{});
        }}
      />
      <RestaurantApprovalModal />
      <RestaurantOptionsModal
        key={optionsProduct?.id || "options"}
        product={optionsProduct}
        definitions={configuration.options?.[optionsProduct?.id] || []}
        onClose={() => setOptionsProduct(null)}
        onConfirm={({ optionIds, note }) => {
          const definitions = configuration.options?.[optionsProduct.id] || [],
            options = definitions.filter((option) =>
              optionIds.includes(option.id),
            );
          changeItem(
            {
              ...optionsProduct,
              optionIds,
              options,
              note,
              price:
                Number(optionsProduct.price) +
                options.reduce((sum, item) => sum + Number(item.price || 0), 0),
            },
            1,
          );
          setOptionsProduct(null);
        }}
      />
      <Modal
        isOpen={renameOpen}
        title="Nom du ticket"
        confirmLabel="Enregistrer"
        onConfirm={() => {
          if (ticketName.trim()) {
            patchTicket((current) => ({ ...current, name: ticketName.trim() }));
            setRenameOpen(false);
          }
        }}
        onCancel={() => setRenameOpen(false)}
      >
        <label className="resto-field">
          Table ou client
          <input
            autoFocus
            maxLength={60}
            value={ticketName}
            onChange={(event) => setTicketName(event.target.value)}
            placeholder="Ex. Table 4 ou commande de Marie"
          />
        </label>
      </Modal>
      <Modal isOpen={closeAllOpen} title="Fermer tous les tickets affichés ?" description="Les commandes ne seront pas annulées. Les articles, brouillons et paiements sont conservés ; vous pourrez rouvrir les commandes depuis le menu Commande ou leur table." confirmLabel="Fermer tous les tickets" onCancel={()=>setCloseAllOpen(false)} onConfirm={()=>{
        if(service.busy||paymentOpen)return;
        update(scope,state=>hideTicketTabs(state,state.tickets.filter(item=>!state.hiddenTicketIds?.includes(item.id)).map(item=>item.id)));
        setCloseAllOpen(false);
        showToast({title:"Tickets fermés",message:"Les commandes sont conservées dans le menu Commande.",variant:"success"});
      }}/>
      <Modal
        isOpen={clearOpen}
        title="Vider ce ticket ?"
        description="Les articles de ce ticket seront retirés. Aucune vente ne sera annulée."
        confirmLabel="Vider le ticket"
        onConfirm={() => {
          patchTicket((current) => ({ ...current, items: [] }));
          setClearOpen(false);
        }}
        onCancel={() => setClearOpen(false)}
      />
      {createTableOpen && <RestaurantCreateTableModal tables={tables} storeId={user?.storeId} onClose={()=>setCreateTableOpen(false)} onCreated={table=>{
        setTables(current=>[...current.filter(item=>item.id!==table.id),table].sort((a,b)=>a.number-b.number));
        update(scope,state=>({...state,cachedTables:[...(state.cachedTables||[]).filter(item=>item.id!==table.id),table]}));
        setCreateTableOpen(false);
        showToast({title:"Table créée",message:"La table "+table.number+" est disponible dans le plan de salle.",variant:"success"});
      }}/>}
      {["tables", "orders"].includes(params.get("view")) && (
        <div className="tables-view">
          <div className="tables-view-heading">
            <div>
              <span className="eyebrow">LE SERVICE EN UN COUP D’ŒIL</span>
              <h2>
                {params.get("view") === "orders"
                  ? "Commandes en cours"
                  : "Tables & tickets"}
              </h2>
              <p>
                Commandes enregistrées sur le serveur après envoi en cuisine.
              </p>
            </div>
            {params.get("view")==="tables" && can("manage_tables") && <button type="button" className="icon-button" aria-label="Créer une nouvelle table" title="Créer une nouvelle table" disabled={service.busy||paymentOpen} onClick={()=>setCreateTableOpen(true)}><Plus size={20}/></button>}
            <Link
              className="icon-button"
              to="/counter"
              aria-label="Retour au menu"
            >
              <X size={20} />
            </Link>
          </div>
          {params.get("view") === "tables" ? (
            <RestaurantFloorPlan
              tables={tables}
              canClose={can("close_table")}
              onClose={closeRestaurantTable}
              tickets={workspace?.tickets || []}
              onOpen={(table, order) => {
                update(scope, state => openTableTicket(state, table, order?.id, can("create") && can("tables")));
                navigate("/counter");
              }}
            />
          ) : (
            <div className="table-cards">
              {workspace?.tickets.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    update(scope, state => revealTicketTab(state,item.id));
                    navigate("/counter");
                  }}
                >
                  <Armchair size={30} />
                  <h3>{item.name}</h3>
                  <p>
                    {item.status === "PAID"
                      ? "Addition reglee"
                      : item.status === "CANCELED"
                        ? "Commande annulee"
                        : item.serverId
                          ? "A regler"
                          : item.items.length
                            ? "Brouillon"
                            : "Disponible"}
                  </p>
                  <small>
                    {item.mode} ·{" "}
                    {item.items.reduce((sum, line) => sum + line.cartQty, 0)}{" "}
                    articles
                  </small>
                </button>
              ))}
              <button className="new-table" onClick={addTicket}>
                <Plus size={30} />
                <h3>Nouveau ticket</h3>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

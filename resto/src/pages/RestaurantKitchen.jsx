import { connectSocket } from "../services/socket";
import { useCallback, useEffect, useState } from "react";
import { apiGet, apiPost } from "../services/apiClient";
import { salesCategoryQuery } from "../utils/salesCategory";
import { serviceGroup } from "../utils/restaurant";
export default function RestaurantKitchen() {
  const [orders, setOrders] = useState([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [filter, setFilter] = useState("ALL"),
    [now, setNow] = useState(Date.now());
  const load = useCallback(async () => {
    try {
      setOrders(
        await apiGet(
          "/api/restaurant/kitchen?" +
            new URLSearchParams(salesCategoryQuery()),
        ),
      );
      setError("");
      setNow(Date.now());
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
    const socket = connectSocket();
    socket.on("restaurant:changed", load);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 10000);
    return () => {
      clearInterval(timer);
      socket.off("restaurant:changed", load);
    };
  }, [load]);
  const groups = orders.flatMap((order) =>
    [...new Set(order.items.map(serviceGroup))].map((group) => ({
      order,
      group,
      items: order.items.filter((item) => serviceGroup(item) === group),
    })),
  );
  return (
    <section className="restaurant-workspace">
      <header>
        <div>
          <h1>Cuisine</h1>
          <p>Les suites restent en attente jusqu’au lancement par la salle.</p>
        </div>
        <button onClick={load}>Actualiser</button>
      </header>
      {error && (
        <p role="alert" className="restaurant-alert">
          {error} · Les actions nécessitent une confirmation serveur.
        </p>
      )}
      <nav className="restaurant-status-tabs">
        {[
          ["ALL", "Tout"],
          ["SENT", "Reçu"],
          ["PREPARING", "En préparation"],
          ["READY", "Prêt"],
          ["WAITING", "À suivre"],
        ].map(([value, label]) => (
          <button
            aria-pressed={filter === value}
            key={value}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="restaurant-kitchen-grid">
        {groups
          .filter((row) =>
            row.items.some(
              (item) =>
                item.stage !== "SERVED" &&
                (filter === "ALL" || item.stage === filter),
            ),
          )
          .map(({ order, group, items }) => {
            const minutes = Math.floor(
              (now - new Date(order.createdAt).getTime()) / 60000,
            );
            return (
              <article
                className={
                  "restaurant-kitchen-card " + (minutes > 15 ? "late" : "")
                }
                key={order.id + ":" + group}
              >
                <header>
                  <div>
                    <h2>{order.name}</h2>
                    <small>
                      {order.mode} · {order.covers} couverts ·{" "}
                      {order.createdByName}
                    </small>
                  </div>
                  <strong>{minutes} min</strong>
                </header>
                <h3>{group === 0 ? "Premier service" : "À suivre " + group}</h3>
                {items.map((item) => (
                  <div key={item.lineId}>
                    <strong>
                      {item.quantity} × {item.product}
                    </strong>
                    <small>
                      {item.stage === "WAITING"
                        ? "À suivre"
                        : item.stage === "READY"
                          ? "Prêt"
                          : item.stage === "PREPARING"
                            ? "En préparation"
                            : item.stage === "SERVED"
                              ? "Servi"
                              : "Reçu"}
                    </small>
                    {item.options?.length > 0 && (
                      <p>
                        {item.options.map((option) => option.label).join(", ")}
                      </p>
                    )}
                    {item.note && <p className="kitchen-note">{item.note}</p>}
                  </div>
                ))}
                <footer>
                  {[
                    ["SENT", "prepare", "Commencer la préparation"],
                    ["PREPARING", "ready", "Marquer prêt"],
                    ["READY", "serve", "Remis / servi"],
                  ].map(
                    ([stage, action, label]) =>
                      items.some((item) => item.stage === stage) && (
                        <button
                          disabled={Boolean(busy)}
                          key={action}
                          onClick={async () => {
                            setBusy(order.id);
                            try {
                              await apiPost(
                                `/api/restaurant/orders/${order.id}/kitchen`,
                                { revision: order.revision, group, action },
                              );
                              await load();
                            } catch (err) {
                              setError(err.message);
                              await load();
                            } finally {
                              setBusy("");
                            }
                          }}
                        >
                          {label}
                        </button>
                      ),
                  )}
                </footer>
              </article>
            );
          })}
      </div>
      {!groups.length && <p>Aucune préparation en attente.</p>}
    </section>
  );
}

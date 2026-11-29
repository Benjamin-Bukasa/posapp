import { useEffect, useState } from "react";
import { arrangeTables } from "../../utils/restaurantFloorLayout";
import { serviceGroup } from "../../utils/restaurant";
export default function RestaurantFloorPlan({ tables, tickets, onOpen }) {
  const [room, setRoom] = useState(""),
    [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const rooms = [...new Set(tables.map((table) => table.room || "Salle"))];
  return (
    <section className="restaurant-floor-plan">
      <header>
        <h2>Plan de salle</h2>
        <div>
          {["", ...rooms].map((value) => (
            <button
              key={value}
              className={
                !value || room !== value ? "quiet-button" : "green-button"
              }
              onClick={() => setRoom(value)}
            >
              {value || "Toutes les salles"}
            </button>
          ))}
        </div>
      </header>
      {rooms.filter(value => !room || value === room).map(roomName => (
        <section key={roomName} className="restaurant-floor-room">
        <h3>{roomName}</h3>
        <div className="restaurant-floor-grid">
        {arrangeTables(tables.filter(table => (table.room || "Salle") === roomName)).map((table) => {
            const orders = tickets.filter(
              (ticket) =>
                ticket.tableId === table.id &&
                ticket.items.length > 0 &&
                ticket.status !== "CANCELED" &&
                (ticket.status !== "PAID" ||
                  ticket.items.some((item) => item.stage !== "SERVED")),
            );
            const unpaid = orders.filter((order) => order.status !== "PAID"),
              order = unpaid[0] || orders[0];
            const status = !order
              ? "Libre"
              : !unpaid.length
                ? "Réglée · à servir"
                : unpaid.some((item) => item.billState === "ISSUED")
                  ? "Addition demandée"
                  : unpaid.some((item) =>
                        item.items.some((line) => line.stage === "READY"),
                      )
                    ? "Prêt à servir"
                    : "Occupée";
            const minutes = order
              ? Math.floor(
                  (now - new Date(order.createdAt || now).getTime()) / 60000,
                )
              : 0;
            return (
              <button
                className={
                  "restaurant-table-card " +
                  (!order
                    ? "table-free"
                    : status === "Addition demandée"
                      ? "table-bill"
                      : "table-occupied")
                }
                key={table.id}
                style={{gridColumn:table.positionX+1,gridRow:table.positionY+1}}
                onClick={() => onOpen(table, order)}
              >
                <small>{table.room || "Salle"}</small>
                <strong>Table {table.number}</strong>
                <span>{status}</span>
                <span>
                  {orders.reduce(
                    (sum, item) => sum + Number(item.covers || 0),
                    0,
                  )}{" "}
                  couverts · {unpaid.length} ticket(s)
                </span>
                {order && (
                  <small>
                    {order.createdByName || "Équipe"} · {minutes} min ·{" "}
                    {Math.max(0, ...order.items.map(serviceGroup)) + 1}{" "}
                    service(s)
                  </small>
                )}
                {table.label && <small>{table.label}</small>}
              </button>
            );
          })}
      </div>
        </section>
      ))}
      {!tables.length && (
        <p>
          Configurez les tables dans l’admin pour préparer le plan de salle.
        </p>
      )}
    </section>
  );
}

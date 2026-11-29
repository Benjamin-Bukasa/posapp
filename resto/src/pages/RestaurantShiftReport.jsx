import { useEffect, useState } from "react";
import { apiGet } from "../services/apiClient";
import { buildShiftSlip, printerTarget } from "../utils/restaurantService";
import { printBytesViaLocalService } from "../utils/localPrintService";
import usePrinterStore from "../stores/restaurantPrinterStore";
import useAuthStore from "../stores/authStore";
import { canRestaurant } from "../utils/restaurantPermissions";
export default function RestaurantShiftReport() {
  const [report, setReport] = useState(null),
    [sessionId, setSessionId] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const user = useAuthStore((state) => state.user);
  const load = async (id = "") => {
    setBusy(true);
    try {
      setReport(await apiGet("/api/restaurant/reports/" + (id || "current")));
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const money = (value) =>
    new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: report?.currencyCode || "USD",
    }).format(Number(value || 0));
  return (
    <section className="restaurant-workspace">
      <header>
        <div>
          <h1>Rapport de service</h1>
          <p>Provisoire pendant le service, définitif après clôture.</p>
        </div>
        <button disabled={busy} onClick={() => load(sessionId)}>
          Actualiser
        </button>
      </header>
      <div className="restaurant-report-toolbar">
        <input
          aria-label="Identifiant de session de caisse"
          placeholder="Session précédente (facultatif)"
          value={sessionId}
          onChange={(e) => setSessionId(e.target.value)}
        />
        <button onClick={() => load(sessionId)}>Consulter</button>
        {canRestaurant(user, "closure_print") && (
          <button
            disabled={!report || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const target = printerTarget(
                  usePrinterStore.getState().settings,
                  "CASH",
                );
                await printBytesViaLocalService({
                  bytes: buildShiftSlip(report),
                  printerServiceUrl: target.url,
                  printerName: target.printer,
                  jobId: "shift-report-" + crypto.randomUUID(),
                  jobName: "Rapport de service " + report.kind,
                });
              } catch (err) {
                setError(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Imprimer à la caisse
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="restaurant-alert">
          {error}
        </p>
      )}
      {report && (
        <>
          <h2>
            {report.kind === "FINAL"
              ? "Clôture définitive"
              : "Rapport provisoire"}{" "}
            · {new Date(report.generatedAt).toLocaleString("fr-FR")}
          </h2>
          <div className="restaurant-report-metrics">
            {[
              ["Espèces théoriques", report.expectedCash],
              ["Espèces comptées", report.session.closingCounted],
              ["Écart", report.session.variance],
              ["Réductions des notes encaissées", report.discountTotal],
            ].map(([label, value]) => (
              <article key={label}>
                <span>{label}</span>
                <strong>{value == null ? "—" : money(value)}</strong>
              </article>
            ))}
          </div>
          <h2>Encaissements par moyen</h2>
          {Object.entries(report.byMethod).map(([method, amount]) => (
            <p key={method}>
              {method} : {money(amount)}
            </p>
          ))}
          <h2>Additions ouvertes / soldes</h2>
          <div className="restaurant-report-table">
            <table>
              <thead>
                <tr>
                  <th>Table / ticket</th>
                  <th>Couverts</th>
                  <th>Total</th>
                  <th>Reçu</th>
                  <th>Reste</th>
                </tr>
              </thead>
              <tbody>
                {report.openOrders.map((order) => (
                  <tr key={order.id}>
                    <td>{order.name}</td>
                    <td>{order.covers}</td>
                    <td>{money(order.total)}</td>
                    <td>{money(order.received)}</td>
                    <td>{money(order.remaining)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2>Règlements du service</h2>
          {report.settlements.map((row) => (
            <p key={row.id}>
              {new Date(row.createdAt).toLocaleTimeString("fr-FR")} · {row.name}{" "}
              · {money(row.amount)}
            </p>
          ))}
          <h2>Offerts</h2>
          {report.giftedItems.map((item, index) => (
            <p key={index}>
              {item.table} · {item.quantity} × {item.product} · {item.reason}
            </p>
          ))}
          <h2>Pertes après préparation</h2>
          {report.losses.map((item) => (
            <p key={item.id}>
              {item.quantity} × {item.productName} · {item.reason}
            </p>
          ))}
          <h2>Annulations, corrections et validations</h2>
          <details>
            <summary>{report.events.length} opération(s)</summary>
            {report.events.map((event, index) => (
              <p key={index}>
                {new Date(event.createdAt).toLocaleString("fr-FR")} ·{" "}
                {event.name} · {event.action} ·{" "}
                {event.payload.reason || event.payload.action || ""} ·
                utilisateur {event.actorId}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}

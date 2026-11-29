import { useEffect, useRef, useState } from "react";
import Modal from "./modal";
import { apiGet, apiPost } from "../../services/apiClient";
import useRestaurantStore from "../../stores/restaurantStore";
const money = (cents, code) =>
  new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: code || "USD",
  }).format(cents / 100);
export default function RestaurantPaymentModal({
  open,
  ticket,
  scope,
  onClose,
  onSettled,
  initialMethod = "cash",
}) {
  const update = useRestaurantStore((state) => state.update),
    pending = useRestaurantStore(
      (state) => state.workspaces[scope]?.pendingPayment,
    );
  const [account, setAccount] = useState(null),
    [payments, setPayments] = useState([
      { method: "CASH", amount: "", tendered: "" },
    ]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [mode, setMode] = useState("amount"),
    [allocations, setAllocations] = useState({}),
    [people, setPeople] = useState(2),
    [person, setPerson] = useState("");
  const working = useRef(false);
  const load = async () => {
    const result = await apiGet(
      `/api/restaurant/orders/${ticket.serverId}/account`,
    );
    setAccount(result);
    return result;
  };
  useEffect(() => {
    if (!open || !ticket?.serverId) return;
    let active = true;
    setError("");
    setAllocations({});
    setMode("amount");
    apiGet(`/api/restaurant/orders/${ticket.serverId}/account`)
      .then((result) => {
        if (active) {
          setAccount(result);
          setPayments([
            {
              method:
                { cash: "CASH", card: "CARD", mobile: "MOBILE_MONEY" }[
                  initialMethod
                ] || "CASH",
              amount: (result.remaining / 100).toFixed(2),
              tendered: "",
            },
          ]);
        }
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [open, ticket?.serverId, initialMethod]);
  const allocated = {};
  for (const settlement of account?.settlements || [])
    for (const item of settlement.allocations || [])
      allocated[item.lineId] = (allocated[item.lineId] || 0) + item.quantity;
  const selectionGross = (ticket?.items || []).reduce(
    (sum, item) =>
      sum +
      (item.isGift
        ? 0
        : Math.round(
            Number(account?.prices?.[item.lineId] ?? item.price) * 100,
          ) * Number(allocations[item.lineId] || 0)),
    0,
  );
  const chosen =
    mode === "person"
      ? Math.ceil((account?.remaining || 0) / Math.max(1, Number(people)))
      : mode === "items"
        ? Math.min(
            account?.remaining || 0,
            Math.round(
              (selectionGross * (account?.total || 0)) /
                (account?.subtotal || 1),
            ),
          )
        : null;
  const changeMode = (value) => {
    setMode(value);
    if (value === "amount" && account)
      setPayments([
        {
          method: "CASH",
          amount: (account.remaining / 100).toFixed(2),
          tendered: "",
        },
      ]);
  };
  const setTarget = (amount) =>
    setPayments((current) => [
      {
        method: current[0]?.method || "CASH",
        amount: (amount / 100).toFixed(2),
        tendered: "",
      },
    ]);
  const submit = async () => {
    if (working.current || !account) return;
    if (!navigator.onLine) {
      setError(
        "Connexion serveur nécessaire. Aucun encaissement hors connexion.",
      );
      return;
    }
    working.current = true;
    setBusy(true);
    setError("");
    const existing = pending?.orderId === ticket.serverId ? pending : null;
    const body = existing?.body || {
      intentId: crypto.randomUUID(),
      revision: account.order.revision,
      payments:
        account.total === 0
          ? []
          : payments.map((item) => ({
              method: item.method,
              amount: Number(item.amount),
              ...(item.method === "CASH"
                ? { tendered: Number(item.tendered || item.amount) }
                : {}),
            })),
      person,
      allocations:
        mode === "items"
          ? Object.entries(allocations)
              .filter(([, quantity]) => Number(quantity) > 0)
              .map(([lineId, quantity]) => ({
                lineId,
                quantity: Number(quantity),
              }))
          : [],
    };
    update(scope, (state) => ({
      ...state,
      pendingPayment: { orderId: ticket.serverId, body },
    }));
    try {
      const result = await apiPost(
        `/api/restaurant/orders/${ticket.serverId}/settlements`,
        body,
      );
      update(scope, (state) => ({ ...state, pendingPayment: null }));
      setAccount(
        result.account ? { ...result.account, order: result.order } : null,
      );
      await onSettled(result);
      if (result.order.status === "PAID") onClose();
      else {
        setPayments([
          {
            method: "CASH",
            amount: (result.account.remaining / 100).toFixed(2),
            tendered: "",
          },
        ]);
        setAllocations({});
        setMode("amount");
      }
    } catch (err) {
      setError(
        err.status
          ? "Règlement refusé : " + err.message
          : "Réponse non confirmée. Vérifiez le règlement avant une nouvelle saisie.",
      );
      if (err.status && err.status < 500) {
        update(scope, (state) => ({ ...state, pendingPayment: null }));
        await load().catch(() => {});
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  return (
    <Modal
      isOpen={open}
      title="Règlement de l’addition"
      description="Chaque versement est enregistré dans votre caisse. L’addition reste ouverte jusqu’au règlement du solde."
      confirmLabel={
        busy
          ? "Confirmation…"
          : pending?.orderId === ticket?.serverId
            ? "Reprendre le même règlement"
            : "Enregistrer le règlement"
      }
      onConfirm={submit}
      onCancel={() => {
        if (!busy) onClose();
      }}
    >
      {!account ? (
        <p>Chargement du solde…</p>
      ) : (
        <>
          <div className="restaurant-payment-summary">
            <span>
              Total{" "}
              <strong>{money(account.total, account.currencyCode)}</strong>
            </span>
            <span>
              Déjà reçu{" "}
              <strong>{money(account.received, account.currencyCode)}</strong>
            </span>
            <span>
              Reste{" "}
              <strong>{money(account.remaining, account.currencyCode)}</strong>
            </span>
          </div>
          {pending?.orderId === ticket?.serverId ? (
            <div role="alert">
              <p>
                Un règlement attend confirmation. Sa saisie est conservée et son
                identifiant sera réutilisé.
              </p>
              <button
                className="quiet-button"
                disabled={busy}
                onClick={async () => {
                  try {
                    const result = await load();
                    if (
                      result.settlements.some(
                        (item) => item.id === pending.body.intentId,
                      )
                    ) {
                      update(scope, (state) => ({
                        ...state,
                        pendingPayment: null,
                      }));
                      await onSettled({ order: result.order, account: result });
                      if (result.order.status === "PAID") onClose();
                    } else
                      setError(
                        "Ce règlement n’est pas enregistré. Utilisez « Reprendre le même règlement ».",
                      );
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                Vérifier sur le serveur
              </button>
            </div>
          ) : (
            <>
              <label className="resto-field">
                Répartition
                <select
                  aria-label="Répartition du règlement"
                  value={mode}
                  onChange={(e) => changeMode(e.target.value)}
                >
                  <option value="amount">Montant libre / solde</option>
                  <option value="person">Part par personne</option>
                  <option
                    value="items"
                    disabled={account.settlements.some(
                      (row) => !row.allocations?.length,
                    )}
                  >
                    Articles choisis
                  </option>
                </select>
              </label>
              {mode === "person" && (
                <label className="resto-field">
                  Nombre de parts restantes
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={people}
                    onChange={(e) => setPeople(e.target.value)}
                  />
                </label>
              )}
              {mode === "items" &&
                (ticket.items || []).map((item) => (
                  <label key={item.lineId} className="allocation-line">
                    <span>
                      {item.product} ·{" "}
                      {Math.max(
                        0,
                        item.cartQty - (allocated[item.lineId] || 0),
                      )}{" "}
                      restant(s)
                    </span>
                    <input
                      aria-label={"Régler " + item.product}
                      type="number"
                      min="0"
                      max={Math.max(
                        0,
                        item.cartQty - (allocated[item.lineId] || 0),
                      )}
                      value={allocations[item.lineId] || 0}
                      onChange={(e) =>
                        setAllocations((current) => ({
                          ...current,
                          [item.lineId]: e.target.value,
                        }))
                      }
                    />
                  </label>
                ))}
              {chosen !== null && (
                <button
                  className="quiet-button"
                  onClick={() => setTarget(chosen)}
                >
                  Appliquer cette part : {money(chosen, account.currencyCode)}
                </button>
              )}
              <label className="resto-field">
                Nom de la personne (facultatif)
                <input
                  value={person}
                  maxLength={60}
                  onChange={(e) => setPerson(e.target.value)}
                />
              </label>
              {payments.map((payment, index) => (
                <div className="restaurant-payment-row" key={index}>
                  <select
                    aria-label={"Moyen de paiement " + (index + 1)}
                    value={payment.method}
                    onChange={(e) =>
                      setPayments((current) =>
                        current.map((row, i) =>
                          i === index
                            ? { ...row, method: e.target.value }
                            : row,
                        ),
                      )
                    }
                  >
                    <option value="CASH">Espèces</option>
                    <option value="CARD">Carte</option>
                    <option value="MOBILE_MONEY">Mobile Money</option>
                    <option value="TRANSFER">Virement</option>
                  </select>
                  <input
                    aria-label={"Montant du règlement " + (index + 1)}
                    type="number"
                    min="0"
                    step="0.01"
                    value={payment.amount}
                    onChange={(e) =>
                      setPayments((current) =>
                        current.map((row, i) =>
                          i === index
                            ? { ...row, amount: e.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                  {payment.method === "CASH" && (
                    <input
                      aria-label={"Espèces reçues " + (index + 1)}
                      placeholder="Espèces reçues"
                      type="number"
                      min="0"
                      step="0.01"
                      value={payment.tendered}
                      onChange={(e) =>
                        setPayments((current) =>
                          current.map((row, i) =>
                            i === index
                              ? { ...row, tendered: e.target.value }
                              : row,
                          ),
                        )
                      }
                    />
                  )}
                  <button
                    aria-label={"Retirer paiement " + (index + 1)}
                    onClick={() =>
                      setPayments((current) =>
                        current.filter((_, i) => i !== index),
                      )
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
              {payments.length < 6 && (
                <button
                  className="quiet-button"
                  onClick={() =>
                    setPayments((current) => [
                      ...current,
                      { method: "CARD", amount: "", tendered: "" },
                    ])
                  }
                >
                  Ajouter un moyen de paiement
                </button>
              )}
            </>
          )}
          {!!account.settlements.length && (
            <details>
              <summary>Règlements enregistrés</summary>
              {account.settlements.map((item) => (
                <p key={item.id}>
                  {new Date(item.createdAt).toLocaleString("fr-FR")} ·{" "}
                  {Number(item.amount).toFixed(2)} {account.currencyCode}
                </p>
              ))}
            </details>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
    </Modal>
  );
}

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import Modal from "./modal";
import { canRestaurant } from "../../utils/restaurantPermissions";
import { ticketSignature } from "../../utils/restaurantService";

export default function RestaurantCashierControls({
  ticket,
  tables,
  tickets,
  user,
  editable,
  busy: serviceBusy,
  onCloseTable,
  patchTicket,
  service,
}) {
  const [closing,setClosing]=useState(false);
  const busy=serviceBusy||closing;
  const [menuOpen, setMenuOpen] = useState(false);
  const [action, setAction] = useState(null),
    [reason, setReason] = useState(""),
    [error, setError] = useState("");
  const [targets, setTargets] = useState(["new"]),
    [quantities, setQuantities] = useState({});
  const can = (permission) => canRestaurant(user, permission);
  const clean =
    ticket?.serverId && ticket.savedSignature === ticketSignature(ticket);
  const open = (next) => {
    setAction(next);
    setError("");
    setReason("");
    setTargets(["new"]);
    setQuantities({});
  };
  const options = tickets.filter(
    (item) =>
      item.serverId &&
      item.id !== ticket?.id &&
      item.status === "UNPAID" &&
      item.billState !== "ISSUED" &&
      item.savedSignature === ticketSignature(item),
  );
  const submit = async () => {
    setError("");
    setClosing(true);
    try {
      if (action === "close_table") {
        await onCloseTable();
        setMenuOpen(false);
      } else if (action === "void") {
        if (!reason.trim()) throw new Error("Indiquez un motif.");
        await service.voidBill(reason);
      } else {
        const mapped = targets.map((value, index) => {
          const existing = options.find((item) => item.id === value);
          if (existing)
            return { orderId: existing.serverId, revision: existing.revision };
          return {
            mode: value === "new" ? ticket.mode : "Sur place",
            tableId: value === "new" ? ticket.tableId : value,
            ticketLabel: `Note ${index + 1}`,
          };
        });
        const allocations = [];
        for (const item of ticket.items)
          for (let index = 0; index < targets.length; index++) {
            const quantity = Number(quantities[`${item.lineId}:${index}`] || 0);
            if (quantity > 0)
              allocations.push({
                lineId: item.lineId,
                quantity,
                targetIndex: index,
              });
          }
        if (!allocations.length)
          throw new Error("Choisissez les articles à déplacer.");
        for (let index = 0; index < targets.length; index++)
          if (!allocations.some((item) => item.targetIndex === index))
            throw new Error("Chaque destination doit recevoir un article.");
        await service.redistribute(action, { targets: mapped, allocations });
      }
      setAction(null);
    } catch (err) {
      setError(err.message);
    } finally {setClosing(false);}
  };
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label="Options de la commande"
        title="Options de la commande"
        aria-haspopup="dialog"
        disabled={!ticket || busy}
        onClick={() => setMenuOpen(true)}
      >
        <SlidersHorizontal size={17} aria-hidden="true" />
      </button>
      <Modal
        isOpen={menuOpen && !action}
        title="Options de la commande"
        description="Table, couverts, réduction et répartition des articles. Les modifications sont conservées sur le ticket."
        confirmLabel="Terminer"
        cancelButtonClassName="hidden"
        onConfirm={() => setMenuOpen(false)}
        onCancel={() => setMenuOpen(false)}
        contentClassName="restaurant-cashier-controls"
      >
      {ticket?.billState === "ISSUED" && (
        <p className="restaurant-service-error">
          Addition émise : vous pouvez annuler toute la commande sans annuler l’addition au préalable, tant qu’aucun paiement n’a été reçu. Pour modifier des articles, annulez uniquement l’addition.
        </p>
      )}
      {ticket?.mode === "Sur place" && (
        <div className="cashier-fields">
          <label>
            Table prédéfinie
            <select
              aria-label="Table prédéfinie"
              value={ticket.tableId || ""}
              disabled={!editable || !can("tables")}
              onChange={(event) => {
                const table = tables.find(
                  (item) => item.id === event.target.value,
                );
                patchTicket((current) => ({
                  ...current,
                  tableId: table?.id || null,
                  name: table ? `Table ${table.number}` : "Nouvelle commande",
                }));
              }}
            >
              <option value="">Choisir une table</option>
              {tables.map((table) => (
                <option key={table.id} value={table.id}>
                  Table {table.number}
                  {table.label ? ` · ${table.label}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Couverts
            <input
              aria-label="Nombre de couverts"
              type="number"
              min="0"
              max="500"
              value={ticket.covers || 0}
              disabled={!editable || !can("covers")}
              onChange={(event) =>
                patchTicket((current) => ({
                  ...current,
                  covers: Number(event.target.value),
                }))
              }
            />
          </label>
        </div>
      )}
      {can("discount") && (
        <div className="cashier-fields">
          <label>
            Réduction (montant)
            <input
              type="number"
              aria-label="Réduction de la facture"
              min="0"
              step="0.01"
              value={ticket?.discountAmount || 0}
              disabled={!editable}
              onChange={(event) =>
                patchTicket((current) => ({
                  ...current,
                  discountAmount: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Motif de réduction
            <input
              aria-label="Motif de réduction"
              maxLength="1000"
              value={ticket?.discountReason || ""}
              disabled={!editable}
              onChange={(event) =>
                patchTicket((current) => ({
                  ...current,
                  discountReason: event.target.value,
                }))
              }
            />
          </label>
        </div>
      )}
      <div className="restaurant-command-buttons">
        {ticket?.tableId && can("close_table") && <button type="button" disabled={busy} onClick={()=>open("close_table")}>Fermer la table</button>}
        {can("void_bill") &&
          ticket?.billState === "ISSUED" &&
          ticket.status === "UNPAID" && (
            <button disabled={busy || Boolean(ticket?.paidOrderId)} title={ticket?.paidOrderId ? "Un paiement a déjà été reçu sur cette addition." : "Réouvrir la commande pour modifier ses articles"} onClick={() => open("void")}>
              Annuler l’addition
            </button>
          )}
        {can("transfer") && (
          <button
            disabled={
              !clean ||
              ticket?.billState === "ISSUED" ||
              ticket?.status !== "UNPAID" ||
              busy
            }
            onClick={() => open("transfer")}
          >
            Transférer des articles
          </button>
        )}
        {can("split") && (
          <button
            disabled={!clean || !editable || busy}
            onClick={() => open("split")}
          >
            Partager la note
          </button>
        )}
      </div>
      </Modal>
      <Modal
        isOpen={Boolean(action)}
        title={
          action === "close_table" ? "Fermer la table" : action === "void"
            ? "Annuler l’addition"
            : action === "transfer"
              ? "Transférer des articles"
              : "Partager la note"
        }
        confirmLabel={busy ? "Traitement…" : "Confirmer"}
        onConfirm={() => {
          if (!busy) submit();
        }}
        onCancel={() => {
          if (!busy) setAction(null);
        }}
      >
        {action === "close_table" ? <p>La table sera libérée et le bloc de commande sera vidé. Toutes les notes doivent être réglées ou annulées. L’historique reste conservé.</p> : action === "void" ? (
          <label className="resto-field">
            Motif
            <input
              value={reason}
              maxLength="300"
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
        ) : (
          <>
            <p>
              Répartissez les quantités par destination. Le reste demeure sur le
              ticket d’origine. Les réductions sont réparties au prorata ; les
              articles déjà envoyés ne sont pas préparés à nouveau.
            </p>
            {targets.map((value, index) => (
              <section className="allocation-destination" key={index}>
                <label className="resto-field">
                  Destination {index + 1}
                  <select
                    aria-label={`Destination ${index + 1}`}
                    value={value}
                    onChange={(event) =>
                      setTargets((current) =>
                        current.map((item, i) =>
                          i === index ? event.target.value : item,
                        ),
                      )
                    }
                  >
                    <option value="new">Nouveau ticket · {ticket?.name}</option>
                    {can("tables") &&
                      tables
                        .filter((table) => table.id !== ticket?.tableId)
                        .map((table) => (
                          <option key={table.id} value={table.id}>
                            Nouveau ticket · Table {table.number}
                          </option>
                        ))}
                    {options.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · ticket {item.id.slice(-6)}
                      </option>
                    ))}
                  </select>
                </label>
                {ticket?.items.map((item) => (
                  <label className="allocation-line" key={item.lineId}>
                    <span>
                      {item.product} ({item.cartQty})
                    </span>
                    <input
                      aria-label={`${item.product} destination ${index + 1}`}
                      type="number"
                      min="0"
                      max={item.cartQty}
                      value={quantities[`${item.lineId}:${index}`] || 0}
                      onChange={(event) =>
                        setQuantities((current) => ({
                          ...current,
                          [`${item.lineId}:${index}`]: event.target.value,
                        }))
                      }
                    />
                  </label>
                ))}
              </section>
            ))}
            {action === "split" && ticket?.tableId && can("close_table") && <div className="mt-4">{ticket?.tableId && can("close_table") && <button type="button" disabled={busy} onClick={()=>open("close_table")}>Fermer la table</button>}</div>}
            {action === "split" && targets.length < 12 && (
              <button
                className="quiet-button"
                onClick={() => setTargets((current) => [...current, "new"])}
              >
                Ajouter une destination
              </button>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
      </Modal>
    </>
  );
}

export function RestaurantGiftControl({ item, disabled, onChange }) {
  return (
    <div className="restaurant-gift-control">
      <label>
        <input
          type="checkbox"
          checked={Boolean(item.isGift)}
          disabled={disabled}
          onChange={(event) =>
            onChange({
              isGift: event.target.checked,
              giftReasonType: event.target.checked ? "MANUAL" : null,
              giftReasonNote: event.target.checked
                ? item.giftReasonNote || ""
                : "",
            })
          }
        />{" "}
        Article offert
      </label>
      {item.isGift && (
        <input
          aria-label={`Motif offert ${item.product}`}
          placeholder="Motif de l’offre obligatoire"
          value={item.giftReasonNote || ""}
          maxLength="300"
          disabled={disabled}
          onChange={(event) => onChange({ giftReasonNote: event.target.value })}
        />
      )}
    </div>
  );
}

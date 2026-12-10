import { serviceGroup } from "../../utils/restaurant.js";
import { useState } from "react";
import {
  Printer,
  Send,
  Save,
  XCircle,
  ReceiptText,
  RotateCcw,
} from "lucide-react";
import {
  STAGES,
  ticketSignature,
  printerTarget,
} from "../../utils/restaurantService";
import useRestaurantPrinterStore from "../../stores/restaurantPrinterStore";
import Modal from "./modal";

export function RestaurantLineService({ item, editable, onChange }) {
  return (
    <div className="restaurant-line-service">
      <span className={`course-state state-${item.stage || "WAITING"}`}>
        {STAGES[item.stage || "WAITING"]}
      </span>
      <input
        aria-label={`Instructions pour ${item.product}`}
        maxLength={300}
        placeholder="Instructions cuisine…"
        value={item.note || ""}
        disabled={!editable}
        onChange={(event) => onChange({ note: event.target.value })}
      />
    </div>
  );
}
export function RestaurantPrinterModal({ open, onClose }) {
  const settings = useRestaurantPrinterStore((state) => state.settings);
  const configure = useRestaurantPrinterStore((state) => state.configure);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  const values = draft || settings;
  return (
    <Modal
      isOpen={open}
      title="Imprimantes cuisine et caisse"
      description="Indiquez les noms exacts des imprimantes Windows. Choisissez une imprimante commune ou deux imprimantes distinctes. Aucun document n’utilise l’imprimante par défaut."
      confirmLabel="Enregistrer"
      onCancel={() => {
        setDraft(null);
        onClose();
      }}
      onConfirm={() => {
        try {
          printerTarget(values, "KITCHEN");
          printerTarget(values, "CASH");
        } catch (err) {
          setError(err.message);
          return;
        }
        setError("");
        configure(values.sharedPrinter ? {...values, cashUrl: values.kitchenUrl, cashPrinter: values.kitchenPrinter} : values);
        setDraft(null);
        onClose();
      }}
    >
      {error && (
        <p role="alert" className="text-red-600 text-sm">
          {error}
        </p>
      )}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={Boolean(values.sharedPrinter)} onChange={event => setDraft({...values, sharedPrinter: event.target.checked})} />
        Utiliser une seule imprimante pour la cuisine et la caisse
      </label>
      {[
        ["kitchen", values.sharedPrinter ? "Imprimante commune · cuisine et caisse" : "Cuisine · bons de commande"],
        ["cash", "Caisse · additions et factures"],
      ].filter(([key]) => !values.sharedPrinter || key === "kitchen").map(([key, label]) => (
        <fieldset className="restaurant-printer-fields" key={key}>
          <legend>{label}</legend>
          <label>
            Service d’impression
            <input
              value={values[`${key}Url`]}
              onChange={(event) =>
                setDraft({ ...values, [`${key}Url`]: event.target.value })
              }
              placeholder="http://127.0.0.1:3211"
            />
          </label>
          <label>
            Nom de l’imprimante
            <input
              value={values[`${key}Printer`]}
              onChange={(event) =>
                setDraft({ ...values, [`${key}Printer`]: event.target.value })
              }
              placeholder={key === "kitchen" ? "Cuisine" : "Caisse"}
            />
          </label>
        </fieldset>
      ))}
    </Modal>
  );
}
export default function RestaurantServicePanel({
  ticket,
  service,
  editable,
  onNextGroup,
}) {
  return (
    <div className="restaurant-follow-control">
      {service.error && (
        <p role="alert" className="restaurant-service-error">
          {service.error}{" "}
          <button onClick={() => service.refreshOrders()}>Actualiser</button>
        </p>
      )}
      {ticket?.conflict && (
        <p role="alert" className="restaurant-service-error">
          Commande modifiée sur un autre poste.{" "}
          <button
            onClick={() => {
              if (
                window.confirm(
                  "Recharger la commande et abandonner les modifications locales ?",
                )
              )
                service.refreshOrders({ discard: true });
            }}
          >
            Recharger
          </button>
        </p>
      )}
      <button
        className="quiet-button follow-button"
        disabled={!editable || !ticket?.items.length || service.busy}
        onClick={onNextGroup}
      >
        À suivre
      </button>
    </div>
  );
}
export function RestaurantOrderActions({
  ticket,
  service,
  editable,
  cancelable,
  cancellationDisabledReason = "",
  onCloseTicket,
  permissions = {},
}) {
  const [cancelOpen, setCancelOpen] = useState(false),
    [reason, setReason] = useState(""),
    [cancelError, setCancelError] = useState("");
  const dirty =
    ticket?.serverId && ticket.savedSignature !== ticketSignature(ticket);
  const invoke = (callback) => callback().catch(() => {});
  return (
    <>
      <div className="restaurant-command-buttons restaurant-order-actions">
        {ticket?.status === "CANCELED" && <button type="button" disabled={service.busy} onClick={onCloseTicket}><XCircle size={14}/>Fermer le ticket</button>}
        <button
          disabled={
            !editable ||
            !ticket?.items.length ||
            service.busy ||
            (ticket?.serverId && !dirty)
          }
          onClick={() => invoke(service.save)}
        >
          {ticket?.serverId ? <Save size={14} /> : <Send size={14} />}{" "}
          {ticket?.serverId ? "Enregistrer" : "Envoyer en cuisine"}
        </button>
        <button
          disabled={
            !permissions.bill ||
            ticket?.billState === "ISSUED" ||
            (ticket?.status && ticket.status !== "UNPAID") ||
            (!editable && (!ticket?.serverId || dirty)) ||
            !ticket?.items.length ||
            service.busy
          }
          onClick={() => invoke(service.bill)}
        >
          <ReceiptText size={14} /> Addition
        </button>
        <button
          disabled={!cancelable || service.busy}
          title={cancellationDisabledReason || (service.busy ? "Opération en cours…" : "Annuler la commande, même après impression de l’addition")}
          onClick={() => {setCancelError("");setCancelOpen(true);}}
        >
          <XCircle size={14} /> Annuler la commande
        </button>
        {ticket?.serverId && (
          <>
            <button
              disabled={service.busy || !permissions.print}
              onClick={() => invoke(service.retry)}
            >
              <Printer size={14} /> Impressions{" "}
              {ticket.pendingPrints ? "(" + ticket.pendingPrints + ")" : ""}
            </button>
            <button
              disabled={service.busy}
              onClick={() => service.refreshOrders()}
              aria-label="Actualiser la commande"
            >
              <RotateCcw size={14} />
            </button>
          </>
        )}
      </div>
      <Modal
        isOpen={cancelOpen}
        title="Annuler cette commande ?"
        description="L’annulation reste possible après impression de l’addition, tant qu’aucun règlement n’a été reçu. La commande, votre identité et le motif seront conservés dans Caisse et vente."
        confirmLabel="Annuler la commande"
        onCancel={() => {if(!service.busy)setCancelOpen(false);}}
        onConfirm={() => {
          if(service.busy)return;
          if(!reason.trim()){setCancelError("Indiquez un motif d’annulation.");return;}
          if (reason.trim())
            service
              .cancel(reason)
              .then(() => {
                setCancelOpen(false);
                setReason("");
              })
              .catch(error => setCancelError(error.message));
        }}
      >
        <label className="resto-field">
          Motif d’annulation
          <input
            value={reason}
            maxLength={300}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        {cancelError && <p role="alert" className="mt-2 text-danger">{cancelError}</p>}
      </Modal>
    </>
  );
}

export function RestaurantGroupActions({ group, ticket, service, allowed }) {
  if (!ticket?.serverId || ticket.status === "CANCELED") return null;
  const lines = ticket.items.filter((item) => serviceGroup(item) === group);
  const waiting = lines.some((item) => item.stage === "WAITING"),
    sent = lines.some((item) => item.stage === "READY");
  const disabled =
    !allowed ||
    service.busy ||
    ticket.savedSignature !== ticketSignature(ticket);
  return (
    <>
      {waiting && (
        <button
          disabled={disabled}
          onClick={() =>
            service.courseAction("GROUP:" + group, "send").catch(() => {})
          }
        >
          Lancer la suite
        </button>
      )}
      {sent && (
        <button
          disabled={disabled}
          onClick={() =>
            service.courseAction("GROUP:" + group, "serve").catch(() => {})
          }
        >
          Servi
        </button>
      )}
    </>
  );
}

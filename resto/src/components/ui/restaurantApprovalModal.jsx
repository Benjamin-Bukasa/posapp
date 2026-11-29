import useRestaurantStore from "../../stores/restaurantStore";
import { useEffect, useState } from "react";
import Modal from "./modal";
import { apiGet, apiPost } from "../../services/apiClient";
import useApprovalStore from "../../stores/restaurantApprovalStore";
export default function RestaurantApprovalModal() {
  const workspaces = useRestaurantStore((state) => state.workspaces);
  const request = useApprovalStore((state) => state.request),
    clear = useApprovalStore((state) => state.clear);
  const [managers, setManagers] = useState([]),
    [managerId, setManagerId] = useState(""),
    [pin, setPin] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!request) return;
    setPin("");
    setError("");
    setManagerId("");
    apiGet("/api/restaurant/managers")
      .then(setManagers)
      .catch((err) => setError(err.message));
  }, [request]);
  return (
    <Modal
      isOpen={Boolean(request)}
      title="Validation responsable"
      description="Cette opération nécessite l’accord d’un responsable. Le code n’est pas enregistré sur ce poste."
      confirmLabel={busy ? "Vérification…" : "Autoriser cette opération"}
      onCancel={() => {
        if (!busy) {
          request?.reject(new Error("Validation responsable annulée."));
          clear();
        }
      }}
      onConfirm={async () => {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
          const result = await apiPost("/api/restaurant/approvals", {
            managerId,
            pin,
            action: request.action,
            orderId: request.orderId,
            revision: request.revision,
            payload: request.payload,
          });
          request.resolve(result.approvalToken);
          setPin("");
          clear();
        } catch (err) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {request && (
        <section className="restaurant-alert">
          <strong>
            {{
              gift: "Article offert",
              discount: "Réduction",
              cancel: "Annulation de commande",
              remove_item: "Retrait après préparation",
              void_bill: "Annulation de l’addition",
            }[request.action] || request.action}
          </strong>
          <p>
            Commande {request.orderId} · version {request.revision}
          </p>
          {request.payload.discountAmount != null && (
            <p>Réduction demandée : {request.payload.discountAmount}</p>
          )}
          {(request.payload.reason ||
            request.payload.wasteReason ||
            request.payload.discountReason) && (
            <p>
              Motif :{" "}
              {request.payload.reason ||
                request.payload.wasteReason ||
                request.payload.discountReason}
            </p>
          )}
          {request.payload.items?.map((item) => (
            <p key={item.lineId || item.productId}>
              {item.quantity} ×{" "}
              {Object.values(workspaces)
                .flatMap((workspace) => workspace.tickets)
                .find(
                  (ticket) =>
                    ticket.id === request.orderId ||
                    ticket.serverId === request.orderId,
                )
                ?.items.find(
                  (line) =>
                    line.lineId === item.lineId || line.id === item.productId,
                )?.product || item.productId}
              {item.isGift ? " · OFFERT" : ""}
            </p>
          ))}
        </section>
      )}
      <label className="resto-field">
        Responsable
        <select
          aria-label="Responsable"
          value={managerId}
          onChange={(e) => setManagerId(e.target.value)}
        >
          <option value="">Choisir</option>
          {managers.map((manager) => (
            <option key={manager.id} value={manager.id}>
              {manager.name}
            </option>
          ))}
        </select>
      </label>
      <label className="resto-field">
        Code responsable
        <input
          aria-label="Code responsable"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={12}
          value={pin}
          onChange={(e) => setPin(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
    </Modal>
  );
}

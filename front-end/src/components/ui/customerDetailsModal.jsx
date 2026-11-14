import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { apiGet } from "../../services/apiClient";
import { formatAmount, formatDate, shortId } from "../../utils/formatters";

const fields = [
  ["firstName", "Prénom"], ["lastName", "Nom"], ["phone", "Téléphone", "tel"],
  ["email", "Email", "email"], ["addressLine", "Adresse"],
  ["commune", "Commune"], ["city", "Ville"], ["country", "Pays"],
];
const statuses = { PAID: "Payé", PARTIAL: "Paiement partiel", DRAFT: "Brouillon", CANCELED: "Annulé" };

export default function CustomerDetailsModal({ customer, editing, onClose, onSave }) {
  const [form, setForm] = useState(() => Object.fromEntries(fields.map(([key]) => [key, customer[key] || ""])));
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(!editing);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loyaltyPoints, setLoyaltyPoints] = useState(Number(customer.points || 0));

  useEffect(() => {
    if (editing) return;
    let active = true;
    apiGet(`/api/customers/${customer.id}`).then((data) => {
      if (active) { setOrders(data.orders || []); setLoyaltyPoints(Number(data.points || 0)); }
    }).catch((err) => {
      if (active) setError(err.message || "Impossible de charger l’historique.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [customer.id, editing]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKey = (event) => { if (event.key === "Escape" && !saving) onClose(); };
    document.addEventListener("keydown", handleKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", handleKey); };
  }, [onClose, saving]);

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const payload = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()]));
    if (!payload.firstName || !payload.lastName || (!payload.phone && !payload.email)) {
      setError("Le prénom, le nom et un téléphone ou email sont requis.");
      return;
    }
    setSaving(true);
    setError("");
    try { await onSave(payload); } catch (err) {
      setError(err.message || "Impossible d’enregistrer le client.");
    } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <button className="absolute inset-0 bg-black/40" aria-label="Fermer" disabled={saving} onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby="customer-dialog-title" className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-surface p-6 text-text-primary shadow-xl">
        <div className="flex items-center justify-between gap-4">
          <h2 id="customer-dialog-title" className="text-xl font-semibold">{editing ? "Modifier le client" : "Historique d’achats"}</h2>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Fermer"><X size={20} /></button>
        </div>
        <p className="my-3 text-sm text-text-secondary">{[customer.firstName, customer.lastName].filter(Boolean).join(" ")}</p>
        <p className="mb-4 rounded-lg border border-border p-3 text-sm">Points de fidélité : <strong>{loyaltyPoints}</strong></p>
        {editing ? (
          <form onSubmit={submit}>
            <div className="grid gap-4 sm:grid-cols-2">
              {fields.map(([key, label, type]) => (
                <label key={key} className="text-sm">{label}
                  <input type={type || "text"} required={key === "firstName" || key === "lastName"} value={form[key]} disabled={saving} onChange={(event) => setForm({ ...form, [key]: event.target.value })} className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2" />
                </label>
              ))}
            </div>
            {error && <p role="alert" className="mt-4 text-danger">{error}</p>}
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" disabled={saving} onClick={onClose}>Annuler</button>
              <button disabled={saving} className="rounded-lg bg-secondary px-4 py-2 text-white disabled:opacity-50">{saving ? "Enregistrement…" : "Enregistrer"}</button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <p className="text-sm">{[customer.phone, customer.email, customer.addressLine, customer.commune, customer.city, customer.country].filter(Boolean).join(" · ")}</p>
            {loading ? <p role="status">Chargement de l’historique…</p> : error ? <p role="alert" className="text-danger">{error}</p> : !orders.length ? <p>Aucun achat enregistré pour ce client.</p> : orders.map((order) => (
              <article key={order.id} className="rounded-lg border border-border p-4">
                <div className="flex flex-wrap justify-between gap-2 font-medium">
                  <span>{shortId(order.id, "VTE-")} · {formatDate(order.createdAt)}</span>
                  <span>{formatAmount(order.total, order.currencyCode)} · {statuses[order.status] || order.status}</span>
                </div>
                {Number(order.loyaltyPointsUsed || 0) > 0 && <p className="mt-2 text-sm text-text-secondary">Paiement en points : {order.loyaltyPointsUsed} points ({formatAmount(order.loyaltyAmount, order.currencyCode)}) · Complément : {formatAmount(order.total, order.currencyCode)}</p>}
                <ul className="mt-3 space-y-1 text-sm text-text-secondary">
                  {order.items.map((item) => <li key={item.id}>{item.product?.name || "Produit"} × {item.quantity} — {formatAmount(item.total, item.currencyCode || order.currencyCode)}</li>)}
                </ul>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

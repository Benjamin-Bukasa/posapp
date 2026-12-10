import { useState } from "react";
import ConfirmModal from "./ConfirmModal";
import { requestJson } from "../../api/client";
export default function LotExpiryEditor({lots, token, onClose, onSaved}) {
  const [expiryDate,setExpiryDate]=useState(lots.length===1 && lots[0].expiryDate ? new Date(lots[0].expiryDate).toISOString().slice(0,10) : "");
  const [reason,setReason]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const close=()=>{if(!busy)onClose();};
  return <ConfirmModal isOpen title={`Modifier l’expiration de ${lots.length} lot(s)`} description="La même date sera appliquée à tous les lots de cette sélection. Les quantités restent inchangées." confirmLabel="Enregistrer" confirmTone="primary" loading={busy} loadingLabel="Enregistrement…" onCancel={close} onConfirm={async()=>{
    if(busy)return;
    if(!expiryDate || !reason.trim()){setError("Renseignez la date et le motif de correction.");return;}
    setBusy(true);setError("");
    try {
      const result=await requestJson("/api/inventory/lots/expiry-dates",{token,method:"PATCH",body:{expiryDate,reason,lots:lots.map(lot=>({id:lot.id,expectedExpiryDate:lot.expiryDate || null}))}});
      onSaved(result);
    }catch(err){setError(err.message || "Impossible de modifier les dates.");}
    finally{setBusy(false);}
  }}>
    <div className="space-y-4">
      <ul className="max-h-36 overflow-y-auto text-sm">{lots.map(lot=><li key={lot.id}>{lot.product?.name || "Composant"} · {lot.batchNumber || "Sans lot"} · {lot.store?.name || "Boutique"} · {lot.storageZone?.name || "Zone"}</li>)}</ul>
      <label className="block text-sm">Nouvelle date d’expiration<input type="date" value={expiryDate} disabled={busy} onChange={e=>setExpiryDate(e.target.value)} className="mt-1 block w-full rounded-lg border border-border bg-background p-2" /></label>
      <label className="block text-sm">Motif de correction<textarea value={reason} disabled={busy} maxLength={1000} onChange={e=>setReason(e.target.value)} className="mt-1 block w-full rounded-lg border border-border bg-background p-2" /></label>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  </ConfirmModal>;
}

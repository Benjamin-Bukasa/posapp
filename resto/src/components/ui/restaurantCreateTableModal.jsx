import { useRef, useState } from "react";
import Modal from "./modal";
import { apiPost } from "../../services/apiClient";
import { initialTableValues, buildNewTableRequest } from "../../utils/restaurantTableCreation";
export default function RestaurantCreateTableModal({tables,storeId,onCreated,onClose}) {
  const [values,setValues]=useState(()=>initialTableValues(tables));
  const [error,setError]=useState(""),[saving,setSaving]=useState(false);
  const pending=useRef(false);
  const change=(name,value)=>setValues(current=>({...current,[name]:value}));
  const submit=async()=>{
    if(pending.current)return;
    setError("");
    try{
      const body=buildNewTableRequest(values,tables,storeId);
      pending.current=true;setSaving(true);
      const table=await apiPost("/api/restaurant-tables",body);
      onCreated(table);
    }catch(err){setError(err.message||"Impossible de créer cette table.");}
    finally{pending.current=false;setSaving(false);}
  };
  return <Modal isOpen title="Créer une table" description="La table sera ajoutée au plan de salle de votre boutique. Vous pourrez ensuite la sélectionner pour prendre une commande." confirmLabel={saving?"Création…":"Créer la table"} onConfirm={submit} onCancel={()=>{if(!pending.current)onClose();}}>
    <form className="grid gap-4" onSubmit={event=>{event.preventDefault();submit();}}>
      <label className="resto-field">Numéro de table<input autoFocus type="number" min="1" max="9999" step="1" required disabled={saving} value={values.number} onChange={event=>change("number",event.target.value)}/></label>
      <label className="resto-field">Nombre de places<input type="number" min="1" max="500" step="1" required disabled={saving} value={values.capacity} onChange={event=>change("capacity",event.target.value)}/></label>
      <label className="resto-field">Salle<input list="restaurant-create-table-rooms" maxLength={60} disabled={saving} value={values.room} onChange={event=>change("room",event.target.value)} placeholder="Salle principale"/></label>
      <datalist id="restaurant-create-table-rooms">{[...new Set(tables.map(table=>table.room||"Salle"))].map(room=><option key={room} value={room}/>)}</datalist>
      <label className="resto-field">Libellé (facultatif)<input maxLength={80} disabled={saving} value={values.label} onChange={event=>change("label",event.target.value)} placeholder="Ex. Près de la fenêtre"/></label>
      {error&&<p role="alert" className="text-danger text-sm">{error}</p>}
      <button type="submit" className="hidden" tabIndex={-1}>Créer</button>
    </form>
  </Modal>;
}

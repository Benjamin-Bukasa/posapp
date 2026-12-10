import { useEffect,useState } from "react";
import { apiGet } from "../../services/apiClient";
import { connectSocket } from "../../services/socket";
import useAuthStore from "../../stores/authStore";
import useReceiptSettingsStore from "../../stores/receiptSettingsStore";
import { canRestaurant } from "../../utils/restaurantPermissions";
import { printPendingRestaurantJobs } from "../../utils/restaurantPrintQueue";
import DataTable from "./datatable";
const columns=[{header:"Ticket",accessor:"name"},{header:"Service",accessor:"mode"},{header:"Statut",render:row=>row.status==='PAID'?'Réglé':'Annulé'},{header:"Tickets à imprimer",accessor:"pendingPrints"}];
export default function RestaurantPrintBacklog(){
  const [rows,setRows]=useState([]),[error,setError]=useState(""),[printing,setPrinting]=useState(null),[refresh,setRefresh]=useState(0);
  const user=useAuthStore(state=>state.user),receipt=useReceiptSettingsStore(state=>state.settings);
  useEffect(()=>{let active=true;apiGet('/api/restaurant-orders/print-backlog').then(result=>{if(active)setRows(result);}).catch(error=>{if(active)setError(error.message);});return()=>{active=false;};},[refresh]);
  useEffect(()=>{const socket=connectSocket();const reload=()=>setRefresh(value=>value+1);socket.on('restaurant:changed',reload);window.addEventListener('focus',reload);return()=>{socket.off('restaurant:changed',reload);window.removeEventListener('focus',reload);};},[]);
  if(!rows.length&&!error)return null;
  return <section className="space-y-3">
    {error&&<p role="alert" className="text-danger">{error}</p>}
    {!!rows.length&&<DataTable title="Impressions en attente" description="Les ventes sont déjà enregistrées et les tables libérées lorsque toutes leurs notes sont réglées. Vous pouvez reprendre les impressions ici." columns={columns} data={rows} enableSelection={false} renderActions={row=><button type="button" disabled={Boolean(printing)||!canRestaurant(user,'print')} className="rounded-lg border border-border px-3 py-2" onClick={async()=>{
      if(printing)return;setPrinting(row.id);setError('');
      try{
        try{await printPendingRestaurantJobs(row.id,receipt);}catch(error){if(error.uncertain&&window.confirm('Vérifiez qu’aucun ticket n’est sorti avant de confirmer la réimpression.'))await printPendingRestaurantJobs(row.id,receipt,true);else throw error;}
        setRefresh(value=>value+1);
      }catch(error){setError(error.message);}finally{setPrinting(null);}
    }}>{printing===row.id?'Impression…':'Imprimer'}</button>}/>} 
  </section>;
}

import { useEffect, useState } from "react";
import { apiGet, buildQuery } from "../../services/apiClient";
import useAuthStore from "../../stores/authStore";
import useReceiptSettingsStore from "../../stores/receiptSettingsStore";
import { canRestaurant } from "../../utils/restaurantPermissions";
import { printPendingRestaurantJobs } from "../../utils/restaurantPrintQueue";
import { connectSocket } from "../../services/socket";
import DataTable from "./datatable";
import Modal from "./modal";
import Badge from "./badge";
const columns=[
  {header:"Commande / table",accessor:"name"},
  {header:"Annulée le",render:row=>new Date(row.canceledAt||row.createdAt).toLocaleString("fr-FR")},
  {header:"Annulée par",accessor:"canceledByName"},
  {header:"Motif",render:row=><p className="max-w-xs whitespace-pre-wrap break-words">{row.reason}</p>},
  {header:"Addition",render:row=>row.wasPaid?"Réglée puis annulée":row.billWasIssued?"Émise avant annulation":"Non émise"},
  {header:"Statut",render:()=><Badge label="Annulée" variant="danger"/>},
];
export default function RestaurantCancellationHistory(){
  const [data,setData]=useState({data:[],total:0,pageSize:20});
  const [page,setPage]=useState(1),[search,setSearch]=useState("");
  const [refresh,setRefresh]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState("");
  const [detail,setDetail]=useState(null);
  const [printingId,setPrintingId]=useState(null),[printError,setPrintError]=useState("");
  const user=useAuthStore(state=>state.user);
  const receiptSettings=useReceiptSettingsStore(state=>state.settings);
  useEffect(()=>{
    const socket=connectSocket();const reload=()=>setRefresh(value=>value+1);
    socket.on("restaurant:changed",reload);window.addEventListener("focus",reload);
    return()=>{socket.off("restaurant:changed",reload);window.removeEventListener("focus",reload);};
  },[]);
  useEffect(()=>{
    let active=true;
    apiGet("/api/restaurant-orders/cancellations?"+buildQuery({page,search})).then(result=>{
      if(active){setData(result);setError("");}
    }).catch(err=>{if(active)setError(err.message||"Impossible de charger les annulations.");}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[page,search,refresh]);
  return <>
    {error&&<p role="alert" className="text-danger">{error}</p>}
    {printError&&<p role="alert" className="text-danger">{printError}</p>}
    <DataTable title="Commandes restaurant annulées" description="Historique conservé avec les articles, le motif et l’utilisateur ayant annulé la commande." columns={columns} data={data.data||[]} enableSelection={false} emptyMessage={loading?"Chargement…":"Aucune commande annulée."} renderActions={row=><div className="flex flex-wrap gap-2"><button className="rounded-lg border border-border px-3 py-2" onClick={()=>setDetail(row)}>Détail</button>
      {Number(row.pendingPrints)>0 && (canRestaurant(user,"print") ? <button disabled={Boolean(printingId)} className="rounded-lg border border-border px-3 py-2" onClick={async()=>{
        if(printingId)return;setPrintingId(row.id);setPrintError("");
        try {
          try {await printPendingRestaurantJobs(row.id,receiptSettings);}
          catch(error){
            if(error.uncertain&&window.confirm("L’envoi précédent est incertain. Vérifiez qu’aucun bon n’est sorti avant de confirmer la réimpression."))await printPendingRestaurantJobs(row.id,receiptSettings,true);
            else throw error;
          }
          setRefresh(value=>value+1);
        }catch(error){setPrintError(error.message);}finally{setPrintingId(null);}
      }}>{printingId===row.id?"Impression…":"Impressions en attente ("+row.pendingPrints+")"}</button> : <span className="text-xs text-warning">{row.pendingPrints} impression(s) en attente</span>)}
      </div>}
      searchInput={{value:search,name:"cancellationSearch",placeholder:"Rechercher une table, un motif, un utilisateur…",onChange:value=>{setSearch(value);setPage(1);setLoading(true);}}}
      pagination={{page,totalPages:Math.max(1,Math.ceil(data.total/(data.pageSize||20))),label:`${data.total} commande(s) annulée(s)`,onPageChange:value=>{setPage(value);setLoading(true);},onPrev:()=>{setPage(value=>Math.max(1,value-1));setLoading(true);},onNext:()=>{setPage(value=>value+1);setLoading(true);},disablePrev:page<=1,disableNext:page*(data.pageSize||20)>=data.total}}/>
    <Modal isOpen={Boolean(detail)} title={detail?.name||"Commande annulée"} confirmLabel="Fermer" cancelButtonClassName="hidden" onConfirm={()=>setDetail(null)} onCancel={()=>setDetail(null)}>
      <p><strong>Annulée par :</strong> {detail?.canceledByName}</p>
      <p className="whitespace-pre-wrap break-words"><strong>Motif :</strong> {detail?.reason}</p>
      <p className="mt-2 text-sm text-text-secondary">{detail?.wasPaid?"L’addition avait été réglée. Son annulation financière est conservée dans l’historique.":detail?.billWasIssued?"L’addition avait été émise avant l’annulation.":"Aucune addition émise avant l’annulation."}</p>
      <ul className="mt-4 max-h-80 space-y-2 overflow-auto">{detail?.items?.map(item=><li key={item.lineId} className="rounded-lg border border-border p-3"><strong>{item.product} × {item.quantity}</strong><p>{item.isGift?"Offert":`${item.unitPrice} ${item.currencyCode||""} par article`}</p>{item.note&&<p className="text-sm">{item.note}</p>}</li>)}</ul>
    </Modal>
  </>;
}

import useReceiptSettingsStore from "../stores/receiptSettingsStore";
import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Printer } from "lucide-react";
import DataTable from "../components/ui/datatable";
import { apiGet, apiGetBlob, buildQuery } from "../services/apiClient";
import { buildShiftSlip, printerTarget } from "../utils/restaurantService";
import { printBytesViaLocalService } from "../utils/localPrintService";
import usePrinterStore from "../stores/restaurantPrinterStore";
import useAuthStore from "../stores/authStore";
import useToastStore from "../stores/toastStore";
import { canRestaurant } from "../utils/restaurantPermissions";

const INITIAL_FILTERS = {search:"",type:"",userId:"",method:"",dateFrom:"",dateTo:""};
const TYPES = {SETTLEMENT:"Règlements",OPEN:"Additions ouvertes",GIFT:"Offerts",LOSS:"Pertes",CANCEL:"Annulations",CHANGE:"Corrections",MANAGER_APPROVAL:"Validations responsables",BILL_VOID:"Annulations d’addition"};
const dateLabel = value => value ? new Date(value).toLocaleString("fr-FR") : "—";
function filterQuery(filters) {
  const query={...filters};
  if(filters.dateFrom)query.dateFrom=new Date(filters.dateFrom+"T00:00:00").toISOString();
  if(filters.dateTo){const end=new Date(filters.dateTo+"T00:00:00");end.setDate(end.getDate()+1);query.dateTo=end.toISOString();}
  return query;
}
export default function RestaurantShiftReport() {
  const user=useAuthStore(state=>state.user);
  const showToast=useToastStore(state=>state.showToast);
  const [sessions,setSessions]=useState([]),[sessionId,setSessionId]=useState("");
  const [filters,setFilters]=useState(INITIAL_FILTERS),[payload,setPayload]=useState(null);
  const [page,setPage]=useState(1),[pageSize,setPageSize]=useState(20);
  const [loading,setLoading]=useState(true),[error,setError]=useState(""),[tick,setTick]=useState(0),[exporting,setExporting]=useState(false),[printing,setPrinting]=useState(false);
  useEffect(()=>{
    let active=true;
    apiGet("/api/restaurant/report-sessions").then(rows=>{
      if(!active)return;
      setSessions(rows);
      setSessionId(previous=>(rows.some(row=>row.id===previous)?previous:"")||rows.find(row=>row.userId===user?.id&&row.status==="OPEN")?.id||rows[0]?.id||"");
      if(!rows.length)setLoading(false);
    }).catch(err=>{if(active){setError(err.message);setLoading(false);}});
    return()=>{active=false;};
  },[user?.id,tick]);
  const query=useMemo(()=>filterQuery(filters),[filters]);
  useEffect(()=>{
    if(!sessionId)return;
    let active=true;
    const timer=setTimeout(async()=>{
      setLoading(true);
      try{
        const result=await apiGet("/api/restaurant/reports/"+encodeURIComponent(sessionId)+"/table?"+buildQuery({...query,page,pageSize}));
        if(active){setPayload(result);setError("");}
      }catch(err){if(active){setPayload(null);setError(err.message);}}
      finally{if(active)setLoading(false);}
    },200);
    return()=>{active=false;clearTimeout(timer);};
  },[sessionId,query,page,pageSize,tick]);
  const change=(key,value)=>{setFilters(current=>({...current,[key]:value}));setPage(1);};
  const report=payload?.report;
  const money=value=>value==null?"—":new Intl.NumberFormat("fr-FR",{style:"currency",currency:report?.currencyCode||"USD"}).format(Number(value));
  const exportReport=async format=>{
    if(!sessionId||exporting)return;
    setExporting(true);
    try{
      const blob=await apiGetBlob("/api/restaurant/reports/"+encodeURIComponent(sessionId)+"/table?"+buildQuery({...query,export:format}));
      const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="rapport-service-restaurant."+format;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(err){showToast({title:"Export impossible",message:err.message,variant:"danger"});}
    finally{setExporting(false);}
  };
  const print=async()=>{
    setPrinting(true);
    try{
      const full=await apiGet("/api/restaurant/reports/"+encodeURIComponent(sessionId));
      const target=printerTarget(usePrinterStore.getState().settings,"CASH");
      await printBytesViaLocalService({bytes:buildShiftSlip(full,await useReceiptSettingsStore.getState().loadSettings()),printerServiceUrl:target.url,printerName:target.printer,jobId:"shift-report-"+crypto.randomUUID(),jobName:"Rapport de service "+full.kind});
    }catch(err){showToast({title:"Impression impossible",message:err.message,variant:"danger"});}
    finally{setPrinting(false);}
  };
  const columns=[
    {header:"Date",render:row=>dateLabel(row.date)},
    {header:"Opération",accessor:"typeLabel"},
    {header:"Table / ticket",accessor:"ticket"},
    {header:"Détail / motif",accessor:"detail"},
    {header:"Qté / couverts",render:row=>row.quantity??"—"},
    {header:"Utilisateur",accessor:"userName"},
    {header:"Paiement",accessor:"methodLabel"},
    {header:"Montant",render:row=>money(row.amount)},
  ];
  const totalPages=Math.max(1,Math.ceil((payload?.total||0)/pageSize));
  return <section className="restaurant-workspace restaurant-shift-report">
    <header><div><h1>Rapport de service</h1><p>Consultez les opérations d’un service et exportez toutes les lignes correspondant à vos filtres.</p></div>
      <button type="button" onClick={()=>setTick(value=>value+1)} disabled={loading}><RefreshCw size={16}/> Actualiser</button>
    </header>
    <div className="restaurant-shift-filters">
      <label>Service<select value={sessionId} onChange={event=>{setSessionId(event.target.value);setPage(1);setPayload(null);}}><option value="">Choisir un service</option>{sessions.map(session=><option key={session.id} value={session.id}>{dateLabel(session.openedAt)} · {session.userName} · {session.status==="OPEN"?"En cours":"Clôturé"}</option>)}</select></label>
      <label>Du<input type="date" value={filters.dateFrom} onChange={event=>change("dateFrom",event.target.value)}/></label>
      <label>Au<input type="date" min={filters.dateFrom||undefined} value={filters.dateTo} onChange={event=>change("dateTo",event.target.value)}/></label>
      <label>Opération<select value={filters.type} onChange={event=>change("type",event.target.value)}><option value="">Toutes les opérations</option>{Object.entries(TYPES).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Utilisateur<select value={filters.userId} onChange={event=>change("userId",event.target.value)}><option value="">Tous les utilisateurs</option>{(payload?.users||[]).map(actor=><option key={actor.id} value={actor.id}>{actor.name}</option>)}</select></label>
      <label>Paiement<select value={filters.method} onChange={event=>change("method",event.target.value)}><option value="">Tous les moyens</option>{Object.entries({CASH:"Espèces",CARD:"Carte",MOBILE_MONEY:"Mobile Money",TRANSFER:"Virement"}).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <button type="button" onClick={()=>{setFilters(INITIAL_FILTERS);setPage(1);}}>Réinitialiser</button>
    </div>
    {error&&<p role="alert" className="restaurant-alert">{error}</p>}
    {report&&<>
      <div className="restaurant-shift-summary"><p><strong>{report.kind==="FINAL"?"Clôture définitive":"Rapport provisoire"}</strong> · {dateLabel(report.generatedAt)}</p>
        {canRestaurant(user,"closure_print")&&<button type="button" disabled={printing||loading} onClick={print}><Printer size={16}/> {printing?"Impression…":"Imprimer le service complet"}</button>}
      </div>
      <div className="restaurant-report-metrics">{[["Espèces théoriques du service",report.expectedCash],["Espèces comptées",report.session.closingCounted],["Écart",report.session.variance],["Réductions du service",report.discountTotal],["Encaissements filtrés",payload.filteredReceived]].map(([label,value])=><article key={label}><span>{label}</span><strong>{money(value)}</strong></article>)}</div>
    </>}
    <DataTable title="Opérations du service" description="Les exports Excel et PDF comprennent toutes les pages filtrées. Les montants des règlements et les soldes des additions ouvertes sont présentés séparément par type d’opération." columns={columns} data={loading?[]:payload?.data||[]} enableSelection={false} showFilters={false} showSort={false}
      emptyMessage={loading?"Chargement du rapport…":!sessions.length?"Aucun service disponible dans cette boutique.":"Aucune opération ne correspond aux filtres."}
      searchInput={{value:filters.search,name:"shiftSearch",placeholder:"Table, ticket, article, motif, utilisateur…",onChange:value=>change("search",value)}}
      exportItems={[{id:"xlsx",label:exporting?"Export en cours…":"Excel (.xlsx)",disabled:exporting||!sessionId},{id:"pdf",label:"PDF",disabled:exporting||!sessionId}]} onExportSelect={item=>exportReport(typeof item==="string"?item:item.id)}
      pageSizeSelect={{value:pageSize,options:[10,20,50,100],onChange:value=>{setPageSize(value);setPage(1);},label:"Afficher"}}
      pagination={{page,totalPages,label:(payload?.total||0)+" opération(s)",onPageChange:setPage,onPrev:()=>setPage(value=>Math.max(1,value-1)),onNext:()=>setPage(value=>Math.min(totalPages,value+1)),disablePrev:page<=1,disableNext:page>=totalPages}}/>
  </section>;
}

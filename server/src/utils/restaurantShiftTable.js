const TYPES={SETTLEMENT:'Règlement',OPEN:'Addition ouverte',GIFT:'Offert',LOSS:'Perte',CANCEL:'Annulation',CHANGE:'Correction',MANAGER_APPROVAL:'Validation responsable',BILL_VOID:'Annulation addition'};
const METHODS={CASH:'Espèces',CARD:'Carte',MOBILE_MONEY:'Mobile Money',TRANSFER:'Virement'};
function tableRows(report,actors={}){
 const rows=[],actor=id=>actors[id]||'Utilisateur non renseigné';
 const push=row=>rows.push({...row,typeLabel:TYPES[row.type]||row.type,userName:row.userName||(row.userId?actor(row.userId):'—'),methodLabel:METHODS[row.method]||row.method||'—',currencyCode:report.currencyCode});
 for(const settlement of report.settlements||[]){
  const payments=settlement.payments?.length?settlement.payments:[{amount:settlement.amount}];
  payments.forEach((payment,index)=>push({id:'payment-'+settlement.id+'-'+index,type:'SETTLEMENT',date:settlement.createdAt,ticket:settlement.name,detail:'Encaissement',quantity:null,userId:settlement.actorId,method:payment.method||'',amount:Number(payment.amount||0)}));
 }
 for(const order of report.openOrders||[])push({id:'open-'+order.id,type:'OPEN',date:order.createdAt,ticket:order.name,detail:'Total '+Number(order.total||0)+' · reçu '+Number(order.received||0)+' · reste à régler',quantity:order.covers||null,userId:'',method:'',amount:Number(order.remaining||0)});
 (report.giftedItems||[]).forEach((item,index)=>push({id:'gift-'+index,type:'GIFT',date:item.createdAt||null,ticket:item.table,detail:[item.product,item.reason].filter(Boolean).join(' · '),quantity:item.quantity,userId:item.actorId||'',method:'',amount:null}));
 for(const item of report.losses||[])push({id:'loss-'+item.id,type:'LOSS',date:item.createdAt,ticket:item.orderName||'',detail:[item.productName,item.reason].filter(Boolean).join(' · '),quantity:item.quantity,userId:item.actorId,method:'',amount:null});
 (report.events||[]).forEach((event,index)=>push({id:'event-'+index,type:event.action,date:event.createdAt,ticket:event.name,detail:event.payload?.reason||event.payload?.action||'',quantity:null,userId:event.actorId,userName:event.payload?.canceledByName,method:'',amount:null}));
 return rows.sort((a,b)=>(new Date(b.date||0)-new Date(a.date||0))||a.id.localeCompare(b.id));
}
function filterRows(rows,query={}){
 const search=String(query.search||'').trim().toLocaleLowerCase('fr');
 const from=query.dateFrom?Date.parse(query.dateFrom):null,to=query.dateTo?Date.parse(query.dateTo):null;
 if((from!==null&&!Number.isFinite(from))||(to!==null&&!Number.isFinite(to))||(from!==null&&to!==null&&from>=to))throw Object.assign(new Error('Période de filtre invalide.'),{status:400});
 return rows.filter(row=>{
  const date=row.date?Date.parse(row.date):NaN;
  return (!query.type||row.type===query.type)&&(!query.userId||row.userId===query.userId)&&(!query.method||row.method===query.method)&&
   (from===null||(Number.isFinite(date)&&date>=from))&&(to===null||(Number.isFinite(date)&&date<to))&&
   (!search||[row.ticket,row.detail,row.userName,row.typeLabel,row.methodLabel].join(' ').toLocaleLowerCase('fr').includes(search));
 });
}
module.exports={tableRows,filterRows,TYPES,METHODS};

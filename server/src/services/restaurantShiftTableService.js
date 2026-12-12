const prisma=require('../config/prisma');
const config=require('./restaurantConfigurationService');
const reports=require('./restaurantReportService');
const {ensureCashSessionTables}=require('../utils/cashSessionStore');
const {tableRows,filterRows}=require('../utils/restaurantShiftTable');
async function sessions(user){
 config.requireRight(user,'restaurant.reports');
 if(!user.storeId)return [];
 await ensureCashSessionTables();
 return prisma.$queryRawUnsafe(`SELECT session."id",session."userId",session."status",session."openedAt",session."closedAt",COALESCE(NULLIF(TRIM(CONCAT(actor."firstName",' ',actor."lastName")),''),actor."email",'Utilisateur') AS "userName" FROM "cashSessions" session LEFT JOIN "users" actor ON actor."id"=session."userId" AND actor."tenantId"=session."tenantId" WHERE session."tenantId"=$1 AND session."storeId"=$2 ORDER BY session."openedAt" DESC LIMIT 200`,user.tenantId,user.storeId);
}
async function data(user,id,query={}){
 config.requireRight(user,'restaurant.reports');
 const report=await reports.report(user,id==='current'?null:id);
 const actorIds=[...new Set([...(report.settlements||[]).map(row=>row.actorId),...(report.events||[]).map(row=>row.actorId),...(report.losses||[]).map(row=>row.actorId),...(report.giftedItems||[]).map(row=>row.actorId)].filter(Boolean))];
 const actors=actorIds.length?await prisma.user.findMany({where:{tenantId:user.tenantId,id:{in:actorIds}},select:{id:true,firstName:true,lastName:true,email:true}}):[];
 const names=Object.fromEntries(actors.map(actor=>[actor.id,[actor.firstName,actor.lastName].filter(Boolean).join(' ')||actor.email||'Utilisateur']));
 const all=tableRows(report,names),filtered=filterRows(all,query);
 const page=Math.max(1,parseInt(query.page,10)||1),pageSize=Math.min(100,Math.max(1,parseInt(query.pageSize,10)||20));
 return {rows:filtered,data:filtered.slice((page-1)*pageSize,page*pageSize),total:filtered.length,page,pageSize,users:actors.map(actor=>({id:actor.id,name:names[actor.id]})),report:{sessionId:report.sessionId,kind:report.kind,generatedAt:report.generatedAt,currencyCode:report.currencyCode,expectedCash:report.expectedCash,discountTotal:report.discountTotal,session:report.session,byMethod:report.byMethod},filteredReceived:filtered.filter(row=>row.type==='SETTLEMENT').reduce((sum,row)=>sum+row.amount,0)};
}
const exportColumns=[{key:'date',label:'Date',width:1.5,value:row=>row.date?new Date(row.date).toLocaleString('fr-FR'):''},{key:'typeLabel',label:'Opération',width:1.2},{key:'ticket',label:'Table / ticket',width:1.2},{key:'detail',label:'Détail / motif',width:2.5},{key:'quantity',label:'Qté',width:.5},{key:'userName',label:'Utilisateur',width:1.2},{key:'methodLabel',label:'Paiement',width:1},{key:'amount',label:'Montant',width:.9},{key:'currencyCode',label:'Devise',width:.6}];
module.exports={sessions,data,exportColumns};

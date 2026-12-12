const prisma = require("../config/prisma");
const { allowedCategories } = require("./restaurantConfigurationService");
async function cancellations(user,query={}) {
  if(!user.storeId)return {data:[],total:0};
  const page=Math.max(1,parseInt(query.page,10)||1),pageSize=20;
  const categories=await allowedCategories(prisma,user);
  const rows=await prisma.$queryRawUnsafe(`
    SELECT restaurant."id",restaurant."name",restaurant."mode",restaurant."items",restaurant."createdAt",restaurant."billState",
      event."createdAt" AS "canceledAt", event."actorId" AS "canceledById",
      COALESCE(NULLIF(event."payload"->>'canceledByName',''), NULLIF(TRIM(CONCAT(actor."firstName",' ',actor."lastName")),''),actor."email",'Utilisateur') AS "canceledByName",
      COALESCE(event."payload"->>'reason','Motif non renseigné') AS "reason",
      COALESCE((event."payload"->>'billWasIssued')::boolean,restaurant."billState"='ISSUED') AS "billWasIssued",
      COALESCE((event."payload"->>'wasPaid')::boolean,false) AS "wasPaid",
      (SELECT COUNT(*)::int FROM "restaurantPrintJobs" job WHERE job."orderId"=restaurant."id" AND job."printedAt" IS NULL AND job."supersededAt" IS NULL) AS "pendingPrints",
      COUNT(*) OVER() AS "totalCount"
    FROM "restaurantOrders" restaurant
    LEFT JOIN LATERAL (SELECT * FROM "restaurantOrderEvents" WHERE "orderId"=restaurant."id" AND "action"='CANCEL' ORDER BY "revision" DESC LIMIT 1) event ON TRUE
    LEFT JOIN "users" actor ON actor."id"=event."actorId" AND actor."tenantId"=restaurant."tenantId"
    WHERE restaurant."tenantId"=$1 AND restaurant."storeId"=$2 AND restaurant."status"='CANCELED'
      AND ($3::jsonb='[]'::jsonb OR restaurant."categoryId" IN (SELECT jsonb_array_elements_text($3::jsonb)))
      AND ($4::text='' OR restaurant."name" ILIKE $4 OR COALESCE(event."payload"->>'reason','') ILIKE $4 OR COALESCE(event."payload"->>'canceledByName',CONCAT(actor."firstName",' ',actor."lastName")) ILIKE $4)
    ORDER BY COALESCE(event."createdAt",restaurant."updatedAt") DESC,restaurant."id"
    LIMIT $5 OFFSET $6`,user.tenantId,user.storeId,JSON.stringify(categories),query.search?'%'+String(query.search).trim().slice(0,100)+'%':'',pageSize,(page-1)*pageSize);
  return {data:rows.map(({totalCount,...row})=>row),total:Number(rows[0]?.totalCount||0),page,pageSize};
}
async function printBacklog(user){
  if(!user.storeId)return [];
  const categories=await allowedCategories(prisma,user);
  return prisma.$queryRawUnsafe(`SELECT restaurant."id",restaurant."name",restaurant."mode",restaurant."status",COUNT(job."id")::int AS "pendingPrints"
    FROM "restaurantOrders" restaurant JOIN "restaurantPrintJobs" job ON job."orderId"=restaurant."id"
    WHERE restaurant."tenantId"=$1 AND restaurant."storeId"=$2 AND restaurant."status" IN ('PAID','CANCELED')
      AND job."printedAt" IS NULL AND job."supersededAt" IS NULL
      AND ($3::jsonb='[]'::jsonb OR restaurant."categoryId" IN (SELECT jsonb_array_elements_text($3::jsonb)))
    GROUP BY restaurant."id" ORDER BY restaurant."updatedAt" DESC`,user.tenantId,user.storeId,JSON.stringify(categories));
}
module.exports={cancellations,printBacklog};

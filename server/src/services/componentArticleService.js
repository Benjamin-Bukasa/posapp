const fail = (status, message) => Object.assign(new Error(message), {status});

// Called in the same transaction as the component update. That update locks
// the component row, serializing retries before checking its existing recipe.
async function ensureComponentArticle(tx, user, component) {
  if(component.tenantId !== user.tenantId || component.kind !== 'COMPONENT') throw fail(400,'Composant invalide.');
  const existing = await tx.product.findFirst({
    where: {tenantId:user.tenantId,kind:'ARTICLE',components:{some:{tenantId:user.tenantId,componentProductId:component.id,quantity:1},every:{tenantId:user.tenantId,componentProductId:component.id,quantity:1}}},
    select: {id:true},
  });
  if(existing) return existing;
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))','component-auto-sku');
  const [row] = await tx.$queryRawUnsafe('SELECT COALESCE(MAX(CAST(SUBSTRING("sku" FROM $1) AS BIGINT)),0) AS "lastNumber" FROM "products" WHERE "sku" ~ $2','^ART([0-9]+)$','^ART[0-9]+$');
  const barcode = component.scanCode;
  if(barcode) await tx.product.update({where:{id:component.id},data:{scanCode:null}});
  const article = await tx.product.create({data:{tenantId:user.tenantId,kind:'ARTICLE',name:component.name,sku:'ART'+String(Number(row?.lastNumber||0)+1).padStart(4,'0'),scanCode:barcode,description:component.description,unitPrice:component.unitPrice,currencyCode:component.currencyCode,categoryId:component.categoryId,familyId:component.familyId,saleUnitId:component.saleUnitId,stockUnitId:component.stockUnitId,dosageUnitId:component.dosageUnitId,isActive:component.isActive}});
  await tx.$executeRawUnsafe('UPDATE "products" AS target SET "purchaseUnitPrice"=source."purchaseUnitPrice","tvaId"=source."tvaId","subFamilyId"=source."subFamilyId","minLevel"=source."minLevel","maxLevel"=source."maxLevel","imageUrl"=source."imageUrl" FROM "products" AS source WHERE target."id"=$1 AND source."id"=$2 AND target."tenantId"=$3 AND source."tenantId"=$3',article.id,component.id,user.tenantId);
  await tx.productComponent.create({data:{tenantId:user.tenantId,productId:article.id,componentProductId:component.id,componentName:component.name,quantity:1,dosageUnitId:component.dosageUnitId}});
  await tx.auditLog.create({data:{tenantId:user.tenantId,userId:user.id,action:'COMPONENT_ARTICLE_CREATED',entity:'product',entityId:component.id,meta:{articleId:article.id}}});
  return article;
}
module.exports = {ensureComponentArticle};

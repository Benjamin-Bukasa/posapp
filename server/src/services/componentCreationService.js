const {randomUUID}=require('node:crypto');
const fail=(status,message,extra={})=>Object.assign(new Error(message),{status,...extra});
const text=(value,label,required=false)=>{
  if(value!=null&&typeof value!=='string')throw fail(400,label+' invalide.');
  const result=String(value||'').trim().replace(/\s+/g,' ');
  if((required&&!result)||result.length>160)throw fail(400,label+' obligatoire (160 caractères maximum).');
  return result;
};
const number=(value,label,required=false)=>{
  if(value==null||value===''){if(required)throw fail(400,label+' obligatoire.');return null;}
  const result=Number(value);if(!Number.isFinite(result)||result<0||result>99999999.99)throw fail(400,label+' invalide.');return result;
};
async function createComponentBundle(db,user,body,defaultCurrency='USD'){
  const name=text(body.name,'Nom du composant',true),collectionName=text(body.collectionName,'Collection'),familyName=text(body.familyName,'Famille'),subFamilyName=text(body.subFamilyName,'Sous-famille');
  if((collectionName||subFamilyName)&&!familyName)throw fail(400,'Renseignez une famille pour associer la collection ou la sous-famille.');
  if(body.createArticle!==undefined&&typeof body.createArticle!=='boolean')throw fail(400,'Option article invalide.');
  const createArticle=body.createArticle===true;
  const unitPrice=number(body.unitPrice,'Prix unitaire',true),purchaseUnitPrice=number(body.purchaseUnitPrice,'Prix d’achat'),minLevel=number(body.minLevel,'Seuil minimum'),maxLevel=number(body.maxLevel,'Seuil maximum');
  if(minLevel!=null&&maxLevel!=null&&maxLevel<minLevel)throw fail(400,'Le seuil maximum doit être supérieur au seuil minimum.');
  const currencyCode=String(body.currencyCode||defaultCurrency).trim().toUpperCase();if(!/^[A-Z]{3}$/.test(currencyCode))throw fail(400,'Devise invalide.');
  const scanCode=String(body.scanCode||'').trim()||null;
  return db.$transaction(async(tx)=>{
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))','component-create:'+user.tenantId);
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))','component-auto-sku');
    const find=async(table,value,kind)=>!value?[]:tx.$queryRawUnsafe(`SELECT * FROM "${table}" WHERE "tenantId"=$1 AND LOWER(BTRIM("name"))=LOWER($2)${kind?' AND "kind"=$3':''} ORDER BY "id"`,...[user.tenantId,value,...(kind?[kind]:[])]);
    const collections=await find('productCollections',collectionName),families=await find('productFamilies',familyName,'FAMILY'),subFamilies=await find('productFamilies',subFamilyName,'SUB_FAMILY');
    const entries=[{type:'collection',label:'Collection',name:collectionName,rows:collections},{type:'family',label:'Famille',name:familyName,rows:families},{type:'subFamily',label:'Sous-famille',name:subFamilyName,rows:subFamilies}];
    const existing=entries.filter(entry=>entry.rows.length).map(({type,label,name})=>({type,label,name}));
    if(entries.some(entry=>entry.rows.length>1))throw fail(409,'Plusieurs éléments portent ce nom. Corrigez le référentiel avant de continuer.',{code:'REFERENCE_EXISTS',existing,canReuse:false});
    let collection=collections[0],family=families[0],subFamily=subFamilies[0];
    if(family&&collectionName&&family.collectionId!==(collection?.id||null))throw fail(409,'Cette famille existe déjà dans une autre collection. Modifiez la collection ou le nom de la famille.',{code:'REFERENCE_EXISTS',existing,canReuse:false});
    if(family&&collectionName&&!collection)throw fail(409,'Cette famille existe déjà. Choisissez sa collection existante ou changez son nom.',{code:'REFERENCE_EXISTS',existing,canReuse:false});
    if(subFamily&&subFamily.parentFamilyId!==family?.id)throw fail(409,'Cette sous-famille existe déjà dans une autre famille. Modifiez la famille ou le nom de la sous-famille.',{code:'REFERENCE_EXISTS',existing,canReuse:false});
    if(existing.length&&body.reuseExistingReferences!==true)throw fail(409,'Des éléments existent déjà.',{code:'REFERENCE_EXISTS',existing,canReuse:true});
    if(body.categoryId&&!await tx.productCategory.findFirst({where:{id:body.categoryId,tenantId:user.tenantId},select:{id:true}}))throw fail(400,'Catégorie invalide.');
    const unitIds=[...new Set([body.managementUnitId,body.dosageUnitId].filter(Boolean))];
    if(unitIds.length&&(await tx.unitOfMeasure.findMany({where:{id:{in:unitIds},tenantId:user.tenantId},select:{id:true}})).length!==unitIds.length)throw fail(400,'Unité de gestion ou de dosage invalide.');
    if(body.tvaId&&!(await tx.$queryRawUnsafe('SELECT "id" FROM "taxRates" WHERE "id"=$1 AND "tenantId"=$2',body.tvaId,user.tenantId)).length)throw fail(400,'TVA invalide.');
    if(scanCode&&await tx.product.findFirst({where:{tenantId:user.tenantId,scanCode},select:{id:true}}))throw fail(409,'Ce code de scan existe déjà.');
    if(collectionName&&!collection){collection={id:randomUUID(),name:collectionName};await tx.$executeRawUnsafe('INSERT INTO "productCollections" ("id","tenantId","name","createdAt","updatedAt") VALUES ($1,$2,$3,NOW(),NOW())',collection.id,user.tenantId,collectionName);}
    const createFamily=async(value,kind,collectionId,parentFamilyId)=>{
      const id=randomUUID();await tx.$executeRawUnsafe('INSERT INTO "productFamilies" ("id","tenantId","name","kind","collectionId","parentFamilyId","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())',id,user.tenantId,value,kind,collectionId,parentFamilyId);return {id,name:value};
    };
    if(familyName&&!family)family=await createFamily(familyName,'FAMILY',collection?.id||null,null);
    if(subFamilyName&&!subFamily)subFamily=await createFamily(subFamilyName,'SUB_FAMILY',null,family.id);
    const nextSku=async(kind)=>{
      const prefix=kind==='ARTICLE'?'ART':'PROD';
      const [row]=await tx.$queryRawUnsafe('SELECT COALESCE(MAX(CAST(SUBSTRING("sku" FROM $1) AS BIGINT)),0) AS "lastNumber" FROM "products" WHERE "sku" ~ $2','^'+prefix+'([0-9]+)$','^'+prefix+'[0-9]+$');
      return prefix+String(Number(row?.lastNumber||0)+1).padStart(4,'0');
    };
    const create=async(kind,barcode)=>{
      const product=await tx.product.create({data:{tenantId:user.tenantId,kind,name,sku:await nextSku(kind),scanCode:barcode,description:body.description||null,unitPrice,currencyCode,categoryId:body.categoryId||null,familyId:family?.id||null,saleUnitId:body.managementUnitId||null,stockUnitId:body.managementUnitId||null,dosageUnitId:body.dosageUnitId||null}});
      await tx.$executeRawUnsafe('UPDATE "products" SET "purchaseUnitPrice"=$1,"tvaId"=$2,"subFamilyId"=$3,"minLevel"=$4,"maxLevel"=$5,"imageUrl"=$6 WHERE "id"=$7 AND "tenantId"=$8',purchaseUnitPrice,body.tvaId||null,subFamily?.id||null,minLevel,maxLevel,body.imageUrl||null,product.id,user.tenantId);
      return product;
    };
    const component=await create('COMPONENT',createArticle?null:scanCode);
    let article=null;
    if(createArticle){article=await create('ARTICLE',scanCode);await tx.productComponent.create({data:{tenantId:user.tenantId,productId:article.id,componentProductId:component.id,componentName:name,quantity:1,dosageUnitId:body.dosageUnitId||null}});}
    await tx.auditLog.create({data:{tenantId:user.tenantId,userId:user.id,action:'COMPONENT_CREATED',entity:'product',entityId:component.id,meta:{articleId:article?.id||null,collectionId:collection?.id||family?.collectionId||null,familyId:family?.id||null,subFamilyId:subFamily?.id||null}}});
    return {component,article};
  },{timeout:30000});
}
module.exports={createComponentBundle};

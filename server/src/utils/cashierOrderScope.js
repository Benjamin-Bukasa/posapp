const {cashierCategoryWhere}=require('./cashierCategory');
function cashierOrderScope(query,tenantId,allowedCategoryIds=[]){
  const category=cashierCategoryWhere(query,tenantId);
  if(!Object.keys(category).length&&!allowedCategoryIds.length)return {};
  const product={tenantId,...category,...(allowedCategoryIds.length?{AND:[{categoryId:{in:allowedCategoryIds}}]}:{})};
  return {items:{some:{},every:{product:{is:product}}}};
}
module.exports={cashierOrderScope};

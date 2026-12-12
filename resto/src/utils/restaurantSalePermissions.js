import { hasAnyPermission } from "./permissions.js";
export function canCancelRestaurantSale(user,sale){
 if(!user||!sale||!hasAnyPermission(user,["sales.cancel"]))return false;
 if(user.storeId&&String(sale.storeId||"")!==String(user.storeId))return false;
 return String(sale.createdById||"")===String(user.id||"")||hasAnyPermission(user,["sales.cancel_store"]);
}

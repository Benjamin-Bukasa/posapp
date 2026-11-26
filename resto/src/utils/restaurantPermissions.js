import { hasAnyPermission } from "./permissions.js";
export const canRestaurant = (user, action) =>
  hasAnyPermission(user, ["restaurant." + action]);

import { hasAnyPermission } from "./permissions";
export const restaurantLanding = (user) =>
  hasAnyPermission(user, ["restaurant.read", "restaurant.create"])
    ? "/counter?view=tables"
    : hasAnyPermission(user, ["restaurant.kitchen"])
      ? "/kitchen"
      : hasAnyPermission(user, ["restaurant.reports"])
        ? "/shift-report"
        : "/profile";

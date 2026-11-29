export const SALES_CATEGORY = Object.freeze({ id: "", name: "Restaurant" });
const normalized = (value) => String(value || "").trim().toLocaleLowerCase("fr");
export function matchesSalesCategory(product) {
  return normalized(product.category?.name || product.category) === "restaurant";
}
export function salesCategoryQuery() {
  return { salesChannel: "RESTAURANT", categoryName: "Restaurant" };
}

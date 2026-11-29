const env = import.meta.env || {};
export const SALES_CATEGORY = Object.freeze({
  id: String(env.VITE_SALES_CATEGORY_ID || "").trim(),
  name: String(env.VITE_SALES_CATEGORY_NAME || "Fleuristerie").trim(),
});
const normalized = (value) =>
  String(value || "")
    .trim()
    .toLocaleLowerCase("fr");
export function matchesSalesCategory(product, scope = SALES_CATEGORY) {
  if (scope.id) return product.categoryId === scope.id;
  return (
    Boolean(scope.name) &&
    normalized(product.category?.name || product.category) ===
      normalized(scope.name)
  );
}
export function salesCategoryQuery(scope = SALES_CATEGORY) {
  return scope.id
    ? { categoryId: scope.id }
    : scope.name
      ? { categoryName: scope.name }
      : { categoryId: "__category_required__" };
}

const cashierCategoryWhere = (query = {}, tenantId) => {
  if (query.salesChannel === "GENERAL") return {
    OR: [
      { categoryId: null },
      { category: { is: { tenantId, NOT: { name: { equals: "Restaurant", mode: "insensitive" } } } } },
    ],
  };
  if (query.salesChannel === "RESTAURANT") return {
    category: { is: { tenantId, name: { equals: "Restaurant", mode: "insensitive" } } },
  };
  const id = String(query.salesCategoryId || query.categoryId || "").trim();
  const name = String(
    query.salesCategoryName || query.categoryName || "",
  ).trim();
  return id
    ? { categoryId: id }
    : name
      ? {
          category: {
            is: { tenantId, name: { equals: name, mode: "insensitive" } },
          },
        }
      : {};
};
module.exports = { cashierCategoryWhere };

const cashierCategoryWhere = (query = {}, tenantId) => {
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

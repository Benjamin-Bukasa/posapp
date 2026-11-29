export const serviceGroup = (item) =>
  Number(
    item.serviceGroup ??
      { ENTREE: 0, PLAT: 1, DESSERT: 2, BOISSON: 0 }[item.course] ??
      0,
  );
export const filterMenu = (products, category, family = "", search = "") => {
  if (!category) return [];
  const keyword = search.trim().toLocaleLowerCase("fr");
  return products.filter((product) => {
    const matchesCategory = product.categoryId
      ? product.categoryId === category.id
      : product.category === category.name;
    return (
      matchesCategory &&
      (!family || product.family === family) &&
      (!keyword ||
        [product.product, product.sku, product.scanCode].some((value) =>
          String(value || "")
            .toLocaleLowerCase("fr")
            .includes(keyword),
        ))
    );
  });
};

export const changeQuantity = (items, product, delta) => {
  const course = product.course || "PLAT";
  const current = product.lineId
    ? items.find((item) => item.lineId === product.lineId)
    : items.find(
        (item) =>
          item.id === product.id &&
          (item.course || "PLAT") === course &&
          serviceGroup(item) === serviceGroup(product) &&
          JSON.stringify(item.optionIds || []) ===
            JSON.stringify(product.optionIds || []) &&
          item.stage !== "SERVED",
      );

  const otherQuantity = items
    .filter((item) => item.id === product.id && item !== current)
    .reduce((sum, item) => sum + item.cartQty, 0);
  const quantity = Math.max(
    0,
    Math.min(
      (current?.cartQty || 0) + delta,
      Math.max(0, Number(product.quantity || 0) - otherQuantity),
    ),
  );
  if (!quantity) return items.filter((item) => item !== current);
  const next = {
    ...current,
    ...product,
    price: current?.price ?? product.price,
    options: current?.options || product.options,
    optionIds: current?.optionIds || product.optionIds,
    cartQty: quantity,
    isGift: Boolean(current?.isGift),
    giftReasonType: current?.giftReasonType || null,
    giftReasonNote: current?.giftReasonNote || "",
    course,
    serviceGroup: serviceGroup(current || product),
    lineId:
      current?.lineId ||
      globalThis.crypto?.randomUUID?.() ||
      `line-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    stage: current?.stage || "WAITING",
    note: current?.note || product.note || "",
  };
  return current
    ? items.map((item) => (item === current ? next : item))
    : [...items, next];
};

const displayName = value => {
  const name=String(value || "").trim();
  const normalized=name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return normalized === "lilibloomgbboutique" ? "LILI BLOOM" : name;
};
export function receiptStoreName(settings = {}, name = "") {
  return String(settings.tenantName || "").trim() || displayName(settings.restaurantStoreName || name);
}
export function receiptBusinessName(settings = {}, name = "") {
  return displayName(settings.restaurantBusinessName || name);
}

export function receiptStoreName(settings = {}, name = "") {
  const custom = String(settings.restaurantStoreName || "").trim();
  if(custom)return custom;
  const normalized=String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return normalized === "lilibloomgbboutique" ? "LILI BLOOM" : name;
}

export function receiptSettingsForm(payload, defaults) {
  const settings={...defaults,...(payload || {})};
  // Keep the fallback store name dynamic; only persist an explicit override.
  return {...settings,restaurantStoreName:settings.restaurantStoreName || ""};
}

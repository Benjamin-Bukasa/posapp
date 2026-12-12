import { receiptStoreName } from "./receiptStoreName.js";
export function receiptSettingsForm(payload, defaults, fallbackName) {
  const settings={...defaults,...(payload || {})};
  return {...settings,restaurantStoreName:receiptStoreName(settings,fallbackName)};
}

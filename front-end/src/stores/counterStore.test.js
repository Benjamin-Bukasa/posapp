import test from "node:test";
import assert from "node:assert/strict";
import { matchesSalesCategory } from "../utils/salesCategory.js";
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) || null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: (key) => storage.delete(key),
};
globalThis.window={localStorage:globalThis.localStorage};
const { default: store } = await import("./counterStore.js");
test("the general cashier retains the category ID when adding and updating a cart line", () => {
  const product = {
    id: "rose",
    product: "Bouquet",
    categoryId: "flowers",
    category: "Fleuristerie",
    quantity: 10,
    price: 20,
  };
  store.getState().clearCart();
  store.getState().addToCart(product);
  assert.equal(
    matchesSalesCategory(store.getState().cartItems[0], { id: "flowers" }),
    true,
  );
  store.getState().addToCart({ ...product, category: "Renamed" });
  assert.equal(store.getState().cartItems[0].categoryId, "flowers");
  assert.equal(store.getState().cartItems[0].category, "Renamed");
  assert.equal(store.getState().cartItems[0].cartQty, 2);
  assert.equal(JSON.parse(storage.get("counter-filters")).state.cartItems[0].categoryId,"flowers");
});

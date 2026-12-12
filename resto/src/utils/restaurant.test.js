import test from "node:test";
import assert from "node:assert/strict";
import { filterMenu, changeQuantity } from "./restaurant.js";
const resto = { id: "resto", name: "Resto" };
const products = [
  {
    id: "burger",
    product: "Burger maison",
    category: "Resto",
    family: "Burgers",
    quantity: 3,
    sku: "BG-1",
  },
  {
    id: "juice",
    product: "Jus frais",
    category: "Resto",
    family: "Boissons",
    quantity: 0,
  },
  {
    id: "rose",
    product: "Rose",
    category: "Fleury",
    family: "Bouquets",
    quantity: 10,
  },
];
test("a category must be selected explicitly; flowers and food stay separated", () => {
  assert.deepEqual(filterMenu(products, null), []);
  assert.deepEqual(
    filterMenu(products, resto).map((p) => p.id),
    ["burger", "juice"],
  );
  assert.deepEqual(
    filterMenu(products, { id: "flowers", name: "Fleury" }).map((p) => p.id),
    ["rose"],
  );
});
test("family, search and barcode lookup remain within the selected category", () => {
  assert.deepEqual(
    filterMenu(products, resto, "Boissons", "jus").map((p) => p.id),
    ["juice"],
  );
  assert.deepEqual(filterMenu(products, resto, "", "rose"), []);
  assert.equal(filterMenu(products, resto, "Burgers", "bg-1").length, 1);
});
test("a stable category ID takes priority over a renamed category label", () => {
  assert.equal(
    filterMenu(
      [{ ...products[0], categoryId: "resto", category: "Ancien nom" }],
      resto,
    ).length,
    1,
  );
});
test("restaurant cart sells without stock while keeping a 999 quantity limit", () => {
 let items=changeQuantity([],products[0],1);
 items=changeQuantity(items,products[0],8);assert.equal(items[0].cartQty,9);
 assert.deepEqual(changeQuantity(items,products[0],-9),[]);
 assert.equal(changeQuantity([], {...products[1],quantity:0,hasTechnicalSheet:false},1)[0].cartQty,1);
 assert.equal(changeQuantity([],products[0],10000)[0].cartQty,999);
});

test("editing a ticket never mutates another ticket's items", () => {
  const first = changeQuantity([], products[0], 1);
  const second = changeQuantity(first, products[0], 1);
  assert.equal(first[0].cartQty, 1);
  assert.equal(second[0].cartQty, 2);
});

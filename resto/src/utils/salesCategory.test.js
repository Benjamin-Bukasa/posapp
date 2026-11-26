import test from "node:test";
import assert from "node:assert/strict";
import { matchesSalesCategory, salesCategoryQuery } from "./salesCategory.js";
import {
  matchesSalesCategory as matchesGeneral,
  salesCategoryQuery as generalQuery,
} from "../../../front-end/src/utils/salesCategory.js";
const products = [
  { id: "fries", categoryId: "resto", category: "Restaurant" },
  { id: "bouquet", categoryId: "flowers", category: "Fleuristerie" },
  { id: "hammer", categoryId: "hardware", category: "Quincaillerie" },
];
for (const matches of [matchesSalesCategory, matchesGeneral]) {
  test("each deployment shows only the configured activity, including hardware", () => {
    for (const product of products)
      assert.deepEqual(
        products
          .filter((item) => matches(item, { id: product.categoryId }))
          .map((item) => item.id),
        [product.id],
      );
    assert.deepEqual(
      products
        .filter((item) => matches(item, { name: " restaurant " }))
        .map((item) => item.id),
      ["fries"],
    );
    assert.equal(matches(products[0], { id: "resto", name: "Renamed" }), true);
    assert.equal(
      matches(products[1], { id: "resto", name: "Fleuristerie" }),
      false,
    );
    assert.equal(matches(products[0], {}), false);
  });
}
test("both cashiers send a category constraint and never fall back to all articles", () => {
  for (const query of [salesCategoryQuery, generalQuery]) {
    assert.deepEqual(query({ id: "hardware", name: "Ignored" }), {
      categoryId: "hardware",
    });
    assert.deepEqual(query({ name: "Quincaillerie" }), {
      categoryName: "Quincaillerie",
    });
    assert.deepEqual(query({}), { categoryId: "__category_required__" });
  }
});

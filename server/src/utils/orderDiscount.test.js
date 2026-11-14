const { test } = require("node:test");
const assert = require("node:assert/strict");
const { calculateOrderDiscount } = require("./orderDiscount");

test("900 USD minus 100 USD produces 800 USD and preserves the reason", () => {
  assert.deepEqual(calculateOrderDiscount(900, 100, " Geste commercial "), {
    discountAmount: 100, discountReason: "Geste commercial", total: 800,
  });
});
test("no discount preserves the total and full discounts allow a zero total", () => {
  assert.equal(calculateOrderDiscount(900).total, 900);
  assert.equal(calculateOrderDiscount(900).discountReason, null);
  assert.equal(calculateOrderDiscount(900, 900, "Offert").total, 0);
});
test("currency calculations use cents", () => {
  assert.equal(calculateOrderDiscount(0.3, 0.1, "Remise").total, 0.2);
  assert.equal(calculateOrderDiscount(12.45, "2.15", "Remise").total, 10.3);
});
test("negative, excessive, nonnumeric and overprecise amounts are rejected", () => {
  for (const amount of [-1, 901, "abc", Infinity, 0.001, true, null, []]) {
    assert.throws(() => calculateOrderDiscount(900, amount, "Remise"), { status: 400 });
  }
});
test("a positive discount requires a valid reason", () => {
  for (const reason of ["", "  ", null, 42, "x".repeat(1001)]) {
    assert.throws(() => calculateOrderDiscount(900, 100, reason), { status: 400 });
  }
});

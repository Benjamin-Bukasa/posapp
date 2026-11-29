const test = require("node:test");
const assert = require("node:assert/strict");
const {
  fingerprint,
  cents,
  totals,
  validatePayments,
  validateOptions,
} = require("./src/utils/restaurantPlatformRules");
test("mixed payments preserve exact cents and compute change only on cash", () => {
  const result = validatePayments(
    [
      { method: "CASH", amount: 7.25, tendered: 10 },
      { method: "CARD", amount: 12.75 },
    ],
    2000,
  );
  assert.equal(result.amount, 2000);
  assert.equal(result.payments[0].change, 2.75);
  assert.equal(result.payments[1].change, 0);
  for (const value of [NaN, Infinity, -1, 0.001])
    assert.throws(() => cents(value));
  assert.throws(() => validatePayments([{ method: "CASH", amount: 21 }], 2000));
  assert.throws(() =>
    validatePayments([{ method: "CASH", amount: 10, tendered: 5 }], 1000),
  );
  assert.throws(() =>
    validatePayments([{ method: "OTHER", amount: 10 }], 1000),
  );
});
test("totals include authoritative options, exclude gifts and deduct the fixed discount", () => {
  assert.deepEqual(
    totals({
      items: [
        { unitPrice: 14, quantity: 2 },
        { unitPrice: 12, quantity: 1, isGift: true },
      ],
      discountAmount: 3,
    }),
    { subtotal: 2800, total: 2500 },
  );
});
test("required and exclusive option groups reject unknown or repeated options", () => {
  const definitions = [
    {
      id: "a",
      label: "Saignant",
      group: "Cuisson",
      price: 0,
      required: true,
      exclusive: true,
    },
    { id: "b", label: "À point", group: "Cuisson", price: 0, exclusive: true },
    { id: "side", label: "Frites", price: 2 },
  ];
  assert.equal(validateOptions(["a", "side"], definitions).supplement, 2);
  for (const ids of [[], ["side"], ["a", "b"], ["a", "a"], ["a", "forged"]])
    assert.throws(() => validateOptions(ids, definitions));
  assert.throws(() =>
    validateOptions(["a"], [{ ...definitions[0], active: false }]),
  );
});
test("approval signatures are deterministic, bound to content, and exclude credential tokens", () => {
  assert.equal(fingerprint({ a: 1, b: 2 }), fingerprint({ b: 2, a: 1 }));
  assert.equal(
    fingerprint({ amount: 20, approvalTokens: { discount: "secret" } }),
    fingerprint({ amount: 20 }),
  );
  assert.notEqual(fingerprint({ amount: 20 }), fingerprint({ amount: 21 }));
});

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { calculateLoyaltyPayment, debitLoyaltyPoints } = require("./loyaltyPayment");
const calculate = (overrides = {}) => calculateLoyaltyPayment({ total: 800, points: 100, customer: { points: 200 }, pointValue: 1, ...overrides });
test("partial payment leaves the balance to pay with money", () => {
  assert.deepEqual(calculate(), { loyaltyPointsUsed: 100, loyaltyAmount: 100, total: 700 });
});
test("a sale can be fully paid with points", () => {
  assert.equal(calculate({ total: 100 }).total, 0);
});
test("zero points needs neither a customer nor an active program", () => {
  assert.equal(calculate({ points: 0, customer: null, pointValue: 0 }).total, 800);
});
test("fractional currency values are rounded to cents", () => {
  assert.equal(calculate({ points: 3, pointValue: 0.1, total: 0.5 }).total, 0.2);
});
test("invalid points, missing customers and missing rates are rejected", () => {
  for (const points of [-1, 1.5, "100", NaN, Infinity, true]) {
    assert.throws(() => calculate({ points }), { status: 400 });
  }
  assert.throws(() => calculate({ customer: null }), { status: 400 });
  assert.throws(() => calculate({ pointValue: 0 }), { status: 400 });
});
test("points reserved for gifts cannot also pay the invoice", () => {
  assert.throws(() => calculate({ reservedPoints: 150 }), { status: 400 });
  assert.throws(() => calculate({ customer: { points: 99 } }), { status: 400 });
  assert.throws(() => calculate({ total: 99 }), { status: 400 });
});
test("the debit checks tenant and balance atomically", async () => {
  let query;
  const tx = { customer: { updateMany: async (value) => { query = value; return { count: 1 }; } } };
  await debitLoyaltyPoints(tx, { id: "customer", tenantId: "tenant", points: 100 });
  assert.deepEqual(query.where, { id: "customer", tenantId: "tenant", points: { gte: 100 } });
  assert.deepEqual(query.data, { points: { decrement: 100 } });
  tx.customer.updateMany = async () => ({ count: 0 });
  await assert.rejects(debitLoyaltyPoints(tx, { id: "customer", tenantId: "tenant", points: 100 }), { status: 409 });
});

const test = require("node:test");
const assert = require("node:assert/strict");
const rules = require("./src/utils/restaurantOrderRules");
const catalog = [
  {
    id: "burger",
    name: "Burger",
    kind: "ARTICLE",
    isActive: true,
    unitPrice: 12,
    currencyCode: "USD",
  },
];
const line = {
  lineId: "line-12345",
  productId: "burger",
  quantity: 1,
  course: "ENTREE",
  note: "",
};
const order = {
  id: "order",
  status: "UNPAID",
  revision: 3,
  items: [{ ...line, product: "Burger", stage: "SENT" }],
};
test("cancellation is allowed before payment even after bill issuance", () => {
  assert.doesNotThrow(() =>
    rules.assertCancelable({
      ...order,
      billState: "OPEN",
      items: [{ ...order.items[0], stage: "SERVED" }],
    }),
  );
  assert.doesNotThrow(() =>
    rules.assertCancelable({ ...order, billState: "ISSUED" }),
  );
  assert.throws(() => rules.assertCancelable({ ...order, status: "PAID" }));
  assert.throws(() => rules.assertCancelable({ ...order, paidOrderId: "partial-sale", billState: "ISSUED" }));
  assert.throws(() => rules.assertCancelable({ ...order, status: "CANCELED" }));
});
test("items use server prices and ignore a client-forged served state", () => {
  const [item] = rules.normalizeItems(
    [{ ...line, stage: "SERVED", unitPrice: 0 }],
    catalog,
  );
  assert.equal(item.stage, "WAITING");
  assert.equal(item.unitPrice, 12);
  assert.throws(() =>
    rules.normalizeItems([{ ...line, productId: "other-tenant" }], catalog),
  );
  assert.throws(() =>
    rules.normalizeItems([{ ...line, quantity: 0 }], catalog),
  );
});
test("corrections preserve served state after an issued bill is voided", () => {
  const served = { ...order.items[0], stage: "SERVED" };
  const normalized = rules.normalizeItems([{ ...line, quantity: 2 }], catalog, [
    served,
  ]);
  assert.equal(normalized[0].quantity, 2);
  assert.equal(normalized[0].stage, "SERVED");
});
test("launching a course leaves subsequent courses waiting and serving requires a launch", () => {
  const pending = {
    ...order,
    items: [
      { ...line, stage: "SENT" },
      { ...line, lineId: "main", course: "PLAT", stage: "WAITING" },
      { ...line, lineId: "dessert", course: "DESSERT", stage: "WAITING" },
    ],
  };
  const items = rules.transitionCourse(pending, "PLAT", "send");
  assert.equal(items[1].stage, "SENT");
  assert.equal(items[2].stage, "WAITING");
  assert.throws(() => rules.transitionCourse(pending, "DESSERT", "serve"));
  assert.equal(
    rules.transitionCourse({ ...pending, items }, "PLAT", "serve")[1].stage,
    "SERVED",
  );
});
test("stale changes, changed totals of quantities and repeat payments are rejected", () => {
  rules.assertPaymentMatches(order, 3, [{ productId: "burger", quantity: 1 }]);
  assert.throws(() =>
    rules.assertPaymentMatches(order, 2, [
      { productId: "burger", quantity: 1 },
    ]),
  );
  assert.throws(() =>
    rules.assertPaymentMatches(order, 3, [
      { productId: "burger", quantity: 2 },
    ]),
  );
  assert.throws(() =>
    rules.assertPaymentMatches({ ...order, status: "PAID" }, 3, [
      { productId: "burger", quantity: 1 },
    ]),
  );
  assert.throws(() =>
    rules.assertPaymentMatches(order, 3, [
      { productId: "burger", quantity: 1, isGift: true },
    ]),
  );
});
let sql = [];
const dbPath = require.resolve("./src/config/prisma");
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {},
};
const service = require("./src/services/restaurantOrderService");
const user = {
  id: "user",
  storeId: "store",
  tenantId: "tenant",
  role: "SUPERADMIN",
};
const tx = {
  product:{findMany:async()=>[{categoryId:"resto"}]},
  $queryRawUnsafe: async (query, ...args) => {
    sql.push({ query, args });
    return [{ ...order, billState: "ISSUED", createdById: "user" }];
  },
  $executeRawUnsafe: async (query, ...args) => {
    sql.push({ query, args });
    return 1;
  },
};
test("payment validates and locks the restaurant order in the same database transaction", async () => {
  sql = [];
  await service.lockForPayment(tx, user, "order", 3, [
    { productId: "burger", quantity: 1 },
  ]);
  assert.match(sql[0].query, /FOR UPDATE/);
  assert.deepEqual(sql[0].args, ["order", "tenant", "store"]);
});
test("paid status, audit and cashier receipt are written using the caller transaction", async () => {
  sql = [];
  await service.markPaid(
    tx,
    user,
    order,
    {
      id: "sale",
      total: 12,
      createdBy: { passwordHash: "private-hash" },
      customer: { firstName: "Client", resetPasswordToken: "private-token" },
    },
    12,
  );
  assert.ok(
    sql.some(
      (item) => item.query.includes('"paidOrderId"') && item.args[0] === "sale",
    ),
  );
  const job = sql.find((item) =>
    item.query.includes('INSERT INTO "restaurantPrintJobs"'),
  );
  assert.equal(job.args[2], "CASH");
  assert.equal(JSON.parse(job.args[3]).kind, "RECEIPT");
  assert.ok(!job.args[3].includes("private-hash"));
  assert.ok(!job.args[3].includes("private-token"));
});

const test = require("node:test");
const assert = require("node:assert/strict");
const id = require.resolve("./src/config/prisma");
require.cache[id] = { id, filename: id, loaded: true, exports: {} };
const { allocateCents } = require("./src/services/restaurantCashierService");
const {
  requireRestaurantPermission,
  assertOpenBill,
  resolveMetadata,
} = require("./src/utils/restaurantOperations");
const {
  normalizeItems,
  assertPaymentMatches,
} = require("./src/utils/restaurantOrderRules");
const user = {
  id: "user",
  tenantId: "tenant",
  storeId: "store",
  role: "SELLER",
  permissions: ["sales.create", "restaurant.read"],
};
const permitted = (...permissions) => ({ ...user, permissions });
test("generic sales rights and command ownership never grant cashier overrides", () => {
  for (const code of [
    "cancel",
    "void_bill",
    "gift",
    "discount",
    "split",
    "transfer",
    "manage_tables",
    "pay",
  ])
    assert.throws(
      () => requireRestaurantPermission(user, "restaurant." + code),
      (error) => error.status === 403,
    );
  assert.doesNotThrow(() =>
    requireRestaurantPermission(
      permitted("restaurant.split"),
      "restaurant.split",
    ),
  );
});
test("issued and paid bills are frozen; voiding a bill restores edits", () => {
  assert.throws(() =>
    assertOpenBill({ status: "UNPAID", billState: "ISSUED" }),
  );
  assert.throws(() => assertOpenBill({ status: "PAID", billState: "OPEN" }));
  assert.doesNotThrow(() =>
    assertOpenBill({ status: "UNPAID", billState: "OPEN" }),
  );
});
test("largest remainder allocation preserves every cent, deterministically", () => {
  assert.deepEqual(allocateCents(1, [12, 12, 12]), [0.34, 0.33, 0.33]);
  for (let cents = 0; cents < 300; cents++) {
    const shares = allocateCents(cents / 100, [4, 8, 0, 11]);
    assert.equal(
      shares.reduce((sum, n) => sum + Math.round(n * 100), 0),
      cents,
    );
    assert.equal(shares[2], 0);
  }
});
test("dine-in only accepts active tables scoped to the connected tenant and store", async () => {
  let args;
  const tx = {
    $queryRawUnsafe: async (sql, ...values) => {
      args = values;
      return [{ id: "table", number: 4 }];
    },
  };
  const cashier = permitted("restaurant.tables", "restaurant.covers");
  const metadata = await resolveMetadata(tx, cashier, {
    mode: "Sur place",
    tableId: "table",
    covers: 3,
    name: "Table 999",
  });
  assert.deepEqual(args, ["table", "tenant", "store"]);
  assert.equal(metadata.name, "Table 4");
  assert.equal(metadata.covers, 3);
  await assert.rejects(
    resolveMetadata(tx, cashier, { mode: "Sur place" }),
    (error) => error.status === 400,
  );
  await assert.rejects(
    resolveMetadata({ $queryRawUnsafe: async () => [] }, cashier, {
      mode: "Sur place",
      tableId: "foreign",
    }),
    (error) => error.status === 400,
  );
  await assert.rejects(
    resolveMetadata(tx, cashier, {
      mode: "Sur place",
      tableId: "table",
      covers: 501,
    }),
    (error) => error.status === 400,
  );
});
test("takeaway requires its own right and never retains a table or covers", async () => {
  await assert.rejects(
    resolveMetadata({}, user, { mode: "À emporter" }),
    (error) => error.status === 403,
  );
  assert.deepEqual(
    await resolveMetadata({}, permitted("restaurant.takeaway"), {
      mode: "À emporter",
      tableId: "forged",
      covers: 50,
    }),
    { name: "À emporter", mode: "À emporter", tableId: null, covers: 0 },
  );
});
test("offered articles require a reason and cannot be introduced during payment", () => {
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
  const input = {
    lineId: "line",
    productId: "burger",
    quantity: 1,
    course: "PLAT",
    isGift: true,
    giftReasonNote: "Accueil",
  };
  assert.throws(
    () => normalizeItems([{ ...input, giftReasonNote: "" }], catalog),
    (error) => error.status === 400,
  );
  const items = normalizeItems([input], catalog);
  assert.equal(items[0].isGift, true);
  const order = { status: "UNPAID", revision: 1, items };
  assert.doesNotThrow(() => assertPaymentMatches(order, 1, [input]));
  for (const change of [
    { isGift: false },
    { giftReasonNote: "Changed" },
    { giftReasonType: "BONUS_POINTS" },
  ])
    assert.throws(() =>
      assertPaymentMatches(order, 1, [{ ...input, ...change }]),
    );
});

const { cashierCategoryWhere } = require("./src/utils/cashierCategory");
test("cashier catalog scope prioritizes category IDs and scopes names to the tenant", () => {
  assert.deepEqual(
    cashierCategoryWhere(
      { categoryId: "resto", categoryName: "Fleuristerie" },
      "tenant",
    ),
    { categoryId: "resto" },
  );
  assert.deepEqual(
    cashierCategoryWhere({ salesCategoryName: "Quincaillerie" }, "tenant"),
    {
      category: {
        is: {
          tenantId: "tenant",
          name: { equals: "Quincaillerie", mode: "insensitive" },
        },
      },
    },
  );
});
test("follow groups can exceed named courses and launch independently", () => {
  const rules = require("./src/utils/restaurantOrderRules");
  const catalog = [
    {
      id: "burger",
      name: "Burger",
      kind: "ARTICLE",
      isActive: true,
      unitPrice: 12,
    },
  ];
  const lines = [2, 3, 4].map((group) => ({
    lineId: "line-" + group,
    productId: "burger",
    quantity: 1,
    course: "DESSERT",
    serviceGroup: group,
  }));
  const items = rules.normalizeItems(lines, catalog);
  assert.deepEqual(items.map(rules.serviceGroup), [2, 3, 4]);
  const sent = rules.transitionCourse(
    { status: "UNPAID", items },
    "GROUP:3",
    "send",
  );
  assert.deepEqual(
    sent.map((item) => item.stage),
    ["WAITING", "SENT", "WAITING"],
  );
  assert.throws(() =>
    rules.normalizeItems([{ ...lines[0], serviceGroup: 150 }], catalog),
  );
  assert.throws(() =>
    rules.normalizeItems([{ ...lines[0], serviceGroup: 1.5 }], catalog),
  );
});

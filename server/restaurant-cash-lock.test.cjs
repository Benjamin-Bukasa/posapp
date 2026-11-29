const test = require("node:test");
const assert = require("node:assert/strict");
const events = [];
let session = {
  id: "cash",
  tenantId: "tenant",
  storeId: "store",
  userId: "user",
  status: "OPEN",
  openingFloat: 10,
  totalCashSales: 0,
  totalNonCashSales: 0,
  totalCashIn: 0,
  totalCashOut: 0,
};
let linked = false,
  denyClose = false,
  failSnapshot = false;
const tx = {
  $queryRawUnsafe: async (sql, ...args) => {
    events.push({ kind: "query", sql, args, tx: true });
    if (sql.includes('INSERT INTO "cashSessionPayments"')) {
      if (linked) return [];
      linked = true;
      return [{ paymentId: "payment" }];
    }
    return [{ ...session }];
  },
  $executeRawUnsafe: async (sql, ...args) => {
    events.push({ kind: "execute", sql, args, tx: true });
    if (sql.includes('"totalCashSales" = "totalCashSales" +'))
      session.totalCashSales += 5;
    if (sql.startsWith('UPDATE "cashSessions" SET "status"'))
      Object.assign(session, {
        status: "CLOSED",
        expectedCash: args[0],
        closingCounted: args[1],
        variance: args[3],
      });
    return 1;
  },
};
const prisma = {
  $executeRawUnsafe: async (sql) => {
    events.push({ sql, tx: false });
    return 1;
  },
  $queryRawUnsafe: async () => [{ ...session }],
  $transaction: async (fn) => {
    const before = { ...session },
      wasLinked = linked;
    try {
      return await fn(tx);
    } catch (error) {
      session = before;
      linked = wasLinked;
      throw error;
    }
  },
};
const cache = (file, exports) => {
  const id = require.resolve(file);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};
cache("./src/config/prisma", prisma);
cache("./src/services/restaurantReportService", {
  assertClose: async (_user, _session, _body, db) => {
    assert.equal(db, tx);
    events.push({ check: true });
    if (denyClose)
      throw Object.assign(Error("Additions ouvertes"), { status: 409 });
  },
  report: async (_user, _id, internal, db) => {
    assert.equal(db, tx);
    assert.equal(internal, true);
    events.push({ snapshot: true });
    if (failSnapshot) throw Error("Snapshot failed");
    return {};
  },
});
const store = require("./src/utils/cashSessionStore");
test("payment linking is idempotent and closure is atomic with its guard and final snapshot", async () => {
  await store.ensureCashSessionTables();
  const ddl = events.filter((event) => !event.tx).length;
  const payment = {
    tenantId: "tenant",
    cashSessionId: "cash",
    paymentId: "payment",
    amount: 5,
    method: "CASH",
  };
  await store.linkPaymentToCashSession(tx, payment);
  await store.linkPaymentToCashSession(tx, payment);
  assert.equal(session.totalCashSales, 5);
  assert.equal(events.filter((event) => !event.tx).length, ddl);
  const close = {
    tenantId: "tenant",
    sessionId: "cash",
    countedCash: 15,
    restaurantContext: {
      user: { tenantId: "tenant", storeId: "store" },
      body: {},
    },
  };
  denyClose = true;
  await assert.rejects(
    store.closeCashSession(close),
    (error) => error.status === 409,
  );
  assert.equal(session.status, "OPEN");
  denyClose = false;
  failSnapshot = true;
  await assert.rejects(store.closeCashSession(close), /Snapshot/);
  assert.equal(session.status, "OPEN");
  failSnapshot = false;
  const result = await store.closeCashSession(close);
  assert.equal(result.status, "CLOSED");
  assert.equal(result.expectedCash, 15);
  assert.equal(result.variance, 0);
  assert.ok(
    events.some((event) => event.sql?.includes("FOR UPDATE") && event.tx),
  );
  await assert.rejects(
    store.linkPaymentToCashSession(tx, { ...payment, paymentId: "other" }),
    (error) => error.status === 409,
  );
});

const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../config/prisma");
const controller = require("./customerController");
const originalFind = prisma.customer.findFirst;
const originalUpdate = prisma.customer.update;
afterEach(() => {
  prisma.customer.findFirst = originalFind;
  prisma.customer.update = originalUpdate;
});
const request = (body = {}) => ({ params: { id: "client-1" }, user: { tenantId: "tenant-1" }, body });
const response = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("history is scoped to the tenant and includes all orders with products", async () => {
  prisma.customer.findFirst = async (query) => {
    assert.deepEqual(query.where, { id: "client-1", tenantId: "tenant-1" });
    assert.deepEqual(query.include.orders.where, { tenantId: "tenant-1" });
    assert.equal(query.include.orders.take, undefined);
    assert.equal(query.include.orders.include.items.include.product.select.name, true);
    return { id: "client-1", orders: [{ createdAt: "2026-11-14", items: [] }] };
  };
  const res = response();
  await controller.getCustomer(request(), res);
  assert.equal(res.body.orders.length, 1);
  assert.equal(res.body.lastPurchaseAt, "2026-11-14");
});

test("a customer outside the tenant cannot be updated", async () => {
  prisma.customer.findFirst = async () => null;
  prisma.customer.update = async () => assert.fail("unexpected update");
  const res = response();
  await controller.updateCustomer(request({ isFavorite: true }), res);
  assert.equal(res.statusCode, 404);
});

test("favorites can be added and removed on legacy customers without contact details", async () => {
  prisma.customer.findFirst = async () => ({ id: "client-1" });
  for (const isFavorite of [true, false]) {
    prisma.customer.update = async (query) => {
      assert.equal(query.data.isFavorite, isFavorite);
      assert.equal(query.data.firstName, undefined);
      return { id: "client-1", isFavorite };
    };
    const res = response();
    await controller.updateCustomer(request({ isFavorite }), res);
    assert.equal(res.body.isFavorite, isFavorite);
  }
});

test("invalid favorite values and empty contact edits are rejected", async () => {
  prisma.customer.findFirst = async () => ({ firstName: "Anne", lastName: "Test", phone: "123" });
  prisma.customer.update = async () => assert.fail("unexpected update");
  for (const body of [{ isFavorite: "true" }, { firstName: " " }, { phone: "", email: "" }]) {
    const res = response();
    await controller.updateCustomer(request(body), res);
    assert.equal(res.statusCode, 400);
  }
});

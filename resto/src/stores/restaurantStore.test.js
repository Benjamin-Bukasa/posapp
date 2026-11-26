import test from "node:test";
import assert from "node:assert/strict";
const saved = new Map();
globalThis.localStorage = {
  getItem: (key) => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: (key) => saved.delete(key),
};
globalThis.window = { localStorage: globalThis.localStorage };
const { default: store } = await import("./restaurantStore.js");
test("drafts and selected categories are isolated by tenant and user", () => {
  store.getState().ensure("tenant-a:user-a");
  store.getState().ensure("tenant-b:user-b");
  store
    .getState()
    .update("tenant-a:user-a", (workspace) => ({
      ...workspace,
      categoryId: "resto",
      tickets: workspace.tickets.map((ticket) => ({
        ...ticket,
        items: [{ id: "burger", cartQty: 2 }],
      })),
    }));
  const scopes = store.getState().workspaces;
  assert.equal(scopes["tenant-a:user-a"].tickets[0].items[0].cartQty, 2);
  assert.equal(scopes["tenant-b:user-b"].tickets[0].items.length, 0);
  assert.equal(scopes["tenant-b:user-b"].categoryId, "");
  assert.notEqual(
    scopes["tenant-a:user-a"].activeId,
    scopes["tenant-b:user-b"].activeId,
  );
  const serialized = JSON.parse(saved.get("resto.workspaces"));
  assert.equal(
    serialized.state.workspaces["tenant-a:user-a"].categoryId,
    "resto",
  );
});

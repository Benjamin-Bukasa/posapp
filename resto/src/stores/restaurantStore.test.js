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

test("opening the same empty table repeatedly reuses its ticket", async () => {
  const {emptyWorkspace,openTableTicket}=await import("./restaurantStore.js");
  const first=openTableTicket(emptyWorkspace(),{id:"table-1",number:1});
  const reopened=openTableTicket(first,{id:"table-1",number:1});
  assert.equal(first.activeId,reopened.activeId);
  assert.equal(reopened.tickets.filter(ticket=>ticket.tableId==="table-1").length,1);
});
test("legacy empty duplicates are cleaned without deleting split notes, items or pending work", async () => {
  const {normalizeTableDrafts}=await import("./restaurantStore.js");
  const ticket=(id,extra={})=>({id,tableId:"table",items:[],...extra});
  const state={activeId:"empty-b",tickets:[ticket("empty-a"),ticket("empty-b")],pendingOperations:[]};
  const cleaned=normalizeTableDrafts(state);
  assert.deepEqual(cleaned.tickets.map(t=>t.id),["empty-b"]);
  const split={activeId:"empty",tickets:[ticket("empty"),ticket("note-1",{serverId:"saved-1",status:"UNPAID",items:[{id:"dish"}]}),ticket("note-2",{serverId:"saved-2",status:"UNPAID",items:[{id:"drink"}]})]};
  const result=normalizeTableDrafts(split);
  assert.deepEqual(result.tickets.map(t=>t.id),["note-1","note-2"]);
  assert.equal(result.activeId,"note-1");
  const pending={...state,pendingOperations:[{ticketId:"empty-a"}]};
  assert.equal(normalizeTableDrafts(pending).tickets.some(t=>t.id==="empty-a"),true);
});

test("closing a canceled takeaway ticket removes it from the cashier and remembers its dismissal", async () => {
  const {closeCanceledTicket}=await import("./restaurantStore.js");
  const canceled={id:"takeaway",serverId:"takeaway",mode:"À emporter",status:"CANCELED",pendingPrints:1,items:[{id:"dish",cartQty:2}]};
  const state={activeId:canceled.id,tickets:[canceled]};
  const result=closeCanceledTicket(state,canceled.id);
  assert.deepEqual(result.closedTicketIds,[canceled.id]);
  assert.equal(result.tickets.length,1);
  assert.notEqual(result.activeId,canceled.id);
  assert.equal(result.tickets[0].items.length,0);
  assert.equal(state.tickets[0].items.length,1);
  assert.equal(closeCanceledTicket({...state,tickets:[{...canceled,status:"UNPAID"}]},canceled.id).tickets[0].status,"UNPAID");
});

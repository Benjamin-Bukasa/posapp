import test from "node:test";
import assert from "node:assert/strict";
const saved = new Map();
globalThis.localStorage = {
  getItem: (key) => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: (key) => saved.delete(key),
};
globalThis.window = { localStorage: globalThis.localStorage };
const { default: store, newTicket, emptyWorkspace, migrateWorkspaceState } = await import("./restaurantStore.js");
test("drafts and selected categories are isolated by tenant and user", () => {
  store.getState().ensure("tenant-a:user-a");
  store.getState().ensure("tenant-b:user-b");
  store
    .getState()
    .update("tenant-a:user-a", (workspace) => ({
      ...workspace,
      categoryId: "resto",
      activeId: "draft-a",
      tickets: [{...newTicket(),id:"draft-a"}].map((ticket) => ({
        ...ticket,
        items: [{ id: "burger", cartQty: 2 }],
      })),
    }));
  const scopes = store.getState().workspaces;
  assert.equal(scopes["tenant-a:user-a"].tickets[0].items[0].cartQty, 2);
  assert.deepEqual(scopes["tenant-b:user-b"].tickets, []);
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
  assert.equal(result.tickets.length,0);
  assert.notEqual(result.activeId,canceled.id);
  assert.equal(result.activeId,null);
  assert.equal(state.tickets[0].items.length,1);
  assert.equal(closeCanceledTicket({...state,tickets:[{...canceled,status:"UNPAID"}]},canceled.id).tickets[0].status,"UNPAID");
});

test("closing a table clears its command panel and preserves unrelated tickets", async () => {
  const {clearClosedTable}=await import("./restaurantStore.js");
  const state={activeId:"paid",tickets:[
    {id:"paid",serverId:"paid",tableId:"one",status:"PAID",items:[{id:"dish"}],pendingPrints:1},
    {id:"cancel",serverId:"cancel",tableId:"one",status:"CANCELED",items:[{id:"drink"}]},
    {id:"other",serverId:"other",tableId:"two",status:"UNPAID",items:[{id:"meal"}]},
  ]};
  const result=clearClosedTable(state,"one");
  assert.equal(result.activeId,null);
  assert.deepEqual(result.closedTicketIds,["paid","cancel"]);
  assert.equal(result.tickets.some(ticket=>ticket.id==="other"),true);
  assert.equal(result.tickets.some(ticket=>ticket.tableId==="one"),false);
  assert.equal(state.tickets.length,3);
});

test("close all tabs keeps unpaid commands and drafts available to reopen", async () => {
  const {hideTicketTabs,revealTicketTab,openTableTicket}=await import("./restaurantStore.js");
  const state={activeId:"unpaid",tickets:[
    {id:"unpaid",serverId:"unpaid",tableId:"one",status:"UNPAID",items:[{id:"dish",cartQty:2}]},
    {id:"draft",tableId:null,items:[{id:"drink",cartQty:1}]},
    {id:"empty",tableId:null,items:[]},
  ]};
  const closed=hideTicketTabs(state,state.tickets.map(ticket=>ticket.id));
  assert.equal(closed.activeId,null);
  assert.deepEqual(closed.hiddenTicketIds,["unpaid","draft"]);
  assert.equal(closed.tickets.find(t=>t.id==="unpaid").status,"UNPAID");
  assert.equal(closed.tickets.find(t=>t.id==="draft").items.length,1);
  assert.equal(closed.tickets.some(t=>t.id==="empty"),false);
  const reopened=revealTicketTab(closed,"draft");
  assert.equal(reopened.activeId,"draft");assert.deepEqual(reopened.hiddenTicketIds,["unpaid"]);
  const table=openTableTicket(closed,{id:"one",number:1});
  assert.equal(table.activeId,"unpaid");assert.equal(table.hiddenTicketIds.includes("unpaid"),false);
});
test("closing an inactive tab leaves the selected command in place", async () => {
  const {hideTicketTabs}=await import("./restaurantStore.js");
  const state={activeId:"a",tickets:[{id:"a",items:[{id:"dish"}]},{id:"b",items:[{id:"drink"}]}]};
  const result=hideTicketTabs(state,["b"]);
  assert.equal(result.activeId,"a");assert.deepEqual(result.hiddenTicketIds,["b"]);
  assert.equal(result.tickets.length,2);
});

test("a completed takeaway payment returns to a blank panel without closing other commands", async () => {
  const {finishPaidTicket}=await import("./restaurantStore.js");
  const state={activeId:"paid",tickets:[{id:"paid",serverId:"paid",status:"PAID",tableId:null,items:[{id:"meal"}]},{id:"other",tableId:"table-two",items:[{id:"drink"}]}]};
  const result=finishPaidTicket(state,state.tickets[0],false);
  assert.equal(result.activeId,null);
  assert.ok(result.hiddenTicketIds.includes("paid"));
  assert.ok(result.tickets.some(item=>item.id==="other"));
});

test("empty workspace and last tab closure stay empty", async () => {
 const {hideTicketTabs}=await import("./restaurantStore.js");
 assert.deepEqual(emptyWorkspace(),{categoryId:"",activeId:null,tickets:[]});
 const ticket=newTicket();const result=hideTicketTabs({tickets:[ticket],activeId:ticket.id},[ticket.id]);
 assert.deepEqual(result.tickets,[]);assert.equal(result.activeId,null);
});
test("migration preserves pending work and table drafts while removing old placeholders", () => {
 const blank=newTicket(),pending=newTicket(),table={...newTicket(),tableId:"table"};
 const result=migrateWorkspaceState({workspaces:{scope:{tickets:[blank,pending,table],activeId:blank.id,pendingOperations:[{ticketId:pending.id}]}}}).workspaces.scope;
 assert.deepEqual(result.tickets.map(t=>t.id),[pending.id,table.id]);assert.equal(result.activeId,null);
});

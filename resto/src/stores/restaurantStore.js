import { create } from "zustand";
import { persist } from "zustand/middleware";

export const newTicket = (name = "Nouvelle commande") => ({
  id:
    globalThis.crypto?.randomUUID?.() ||
    `ticket-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  name,
  mode: "Sur place",tableId:null,covers:0,discountAmount:0,discountReason:"",
  items: [],
  createdAt: new Date().toISOString(),
});
export const emptyWorkspace = () => {
  const ticket = newTicket();
  return { categoryId: "", activeId: ticket.id, tickets: [ticket] };
};

export function finishPaidTicket(workspace, order, tableClosed) {
  if(tableClosed && order.tableId) return clearClosedTable(workspace,order.tableId);
  const state=hideTicketTabs(workspace,[order.id]);
  const tickets=[...state.tickets];
  let blank=tickets.find(ticket=>!ticket.serverId&&!ticket.tableId&&!ticket.items.length&&!state.hiddenTicketIds?.includes(ticket.id));
  if(!blank){blank=newTicket();tickets.push(blank);}
  return {...state,tickets,activeId:blank.id};
}
export function revealTicketTab(workspace, ticketId) {
  if (!workspace.tickets.some(ticket => ticket.id === ticketId)) return workspace;
  return {...workspace,activeId:ticketId,hiddenTicketIds:(workspace.hiddenTicketIds||[]).filter(id=>id!==ticketId)};
}
export function hideTicketTabs(workspace, ticketIds) {
  const close = new Set(ticketIds);
  const pending = new Set((workspace.pendingOperations||[]).map(operation=>operation.ticketId));
  const tickets = workspace.tickets.filter(ticket => !(close.has(ticket.id) && !ticket.serverId && !ticket.items.length && !Number(ticket.covers||0) && !Number(ticket.discountAmount||0) && !ticket.discountReason && !pending.has(ticket.id)));
  const hidden = new Set([...(workspace.hiddenTicketIds||[]),...ticketIds]);
  let active = tickets.find(ticket=>ticket.id===workspace.activeId&&!hidden.has(ticket.id)) || tickets.find(ticket=>!hidden.has(ticket.id));
  if (!active) {active=newTicket();tickets.push(active);}
  return {...workspace,tickets,activeId:active.id,hiddenTicketIds:[...hidden].filter(id=>tickets.some(ticket=>ticket.id===id))};
}
export function clearClosedTable(workspace, tableId) {
  const removed = workspace.tickets.filter(ticket => ticket.tableId === tableId);
  const tickets = workspace.tickets.filter(ticket => ticket.tableId !== tableId);
  let blank = tickets.find(ticket => !ticket.serverId && !ticket.tableId && !ticket.items.length);
  if (!blank) {blank = newTicket();tickets.push(blank);}
  return {...workspace,tickets,activeId:blank.id,closedTicketIds:[...new Set([...(workspace.closedTicketIds||[]),...removed.filter(ticket=>ticket.serverId).map(ticket=>ticket.serverId)])]};
}
export function closeCanceledTicket(workspace, ticketId) {
  const ticket = workspace.tickets.find(item => item.id === ticketId);
  if (!ticket || ticket.status !== "CANCELED") return workspace;
  const tickets = workspace.tickets.filter(item => item.id !== ticketId);
  if (!tickets.length) tickets.push(newTicket());
  return {...workspace,tickets,activeId:workspace.activeId===ticketId?tickets[0].id:workspace.activeId,closedTicketIds:[...new Set([...(workspace.closedTicketIds||[]),ticket.serverId||ticket.id])]};
}
export function normalizeTableDrafts(workspace) {
  const pending = new Set((workspace.pendingOperations || []).map(operation => operation.ticketId));
  const removable = ticket => ticket.tableId && !ticket.serverId && !ticket.items.length && !pending.has(ticket.id) && !Number(ticket.covers || 0) && !Number(ticket.discountAmount || 0) && !ticket.discountReason;
  const replacements = new Map();
  for (const ticket of workspace.tickets) {
    if (!removable(ticket)) continue;
    const sameTable = workspace.tickets.filter(other => other.tableId === ticket.tableId && !other.tableClosedAt && (!other.status || other.status === "UNPAID"));
    const keeper = sameTable.find(other => other.items.length > 0 || other.serverId) || sameTable.find(other => other.id === workspace.activeId) || sameTable[0];
    if (keeper && keeper.id !== ticket.id) replacements.set(ticket.id, keeper.id);
  }
  if (!replacements.size) return workspace;
  return {...workspace,tickets:workspace.tickets.filter(ticket => !replacements.has(ticket.id)),activeId:replacements.get(workspace.activeId) || workspace.activeId};
}
export function openTableTicket(workspace, table, preferredId, allowCreate = true) {
  const current = normalizeTableDrafts(workspace);
  const existing = current.tickets.find(ticket => ticket.id === preferredId && !ticket.tableClosedAt) || current.tickets.find(ticket => ticket.tableId === table.id && !ticket.tableClosedAt && (!ticket.status || ticket.status === "UNPAID"));
  if (existing) return revealTicketTab(current,existing.id);
  if (!allowCreate) return current;
  const ticket = {...newTicket("Table " + table.number),tableId:table.id};
  return {...current,tickets:[...current.tickets,ticket],activeId:ticket.id};
}

const useRestaurantStore = create(
  persist(
    (set) => ({
      workspaces: {},
      ensure: (scope) => set((state) => {
        const previous = state.workspaces[scope];
        const workspace = previous ? normalizeTableDrafts(previous) : emptyWorkspace();
        return workspace === previous ? state : {workspaces:{...state.workspaces,[scope]:workspace}};
      }),
      update: (scope, change) =>
        set((state) => {
          const workspace = state.workspaces[scope] || emptyWorkspace();
          return {
            workspaces: { ...state.workspaces, [scope]: normalizeTableDrafts(change(workspace)) },
          };
        }),
    }),
    { name: "resto.workspaces", version: 1 },
  ),
);
export default useRestaurantStore;

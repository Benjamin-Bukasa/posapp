import test from "node:test";
import assert from "node:assert/strict";
import { printerTarget, buildRestaurantSlip } from "./restaurantService.js";
import { changeQuantity } from "./restaurant.js";
const settings = {
  kitchenUrl: "http://localhost:3211",
  kitchenPrinter: "Cuisine",
  cashUrl: "http://127.0.0.1:3211",
  cashPrinter: "Caisse",
};
test("kitchen and cashier are explicit printer destinations, shared or separate", () => {
  assert.equal(printerTarget(settings, "KITCHEN").printer, "Cuisine");
  assert.equal(printerTarget(settings, "CASH").printer, "Caisse");
  assert.equal(printerTarget({...settings, cashPrinter: "Cuisine"}, "CASH").printer, "Cuisine");
  const shared = {...settings, sharedPrinter: true, cashPrinter: "", cashUrl: ""};
  assert.deepEqual(printerTarget(shared,"CASH"), printerTarget(shared,"KITCHEN"));
  assert.throws(() =>
    printerTarget({ ...settings, kitchenPrinter: "" }, "KITCHEN"),
  );
  assert.throws(() => printerTarget(settings, "DEFAULT"));
});
const payload = {
  kind: "ORDER",
  name: "Table 4",
  mode: "Sur place",
  orderId: "id",
  revision: 1,
  createdAt: "2026-11-25T12:00:00Z",
  items: [
    {
      lineId: "entry",
      product: "Salade",
      quantity: 1,
      course: "ENTREE",
      stage: "SENT",
      unitPrice: 9999,
    },
    {
      lineId: "main",
      product: "Burger",
      quantity: 2,
      course: "PLAT",
      stage: "WAITING",
      unitPrice: 9999,
    },
    {
      lineId: "dessert",
      product: "Tarte",
      quantity: 1,
      course: "DESSERT",
      stage: "WAITING",
      unitPrice: 9999,
    },
  ],
};
test("kitchen slips show coursing instructions and never invoice prices", () => {
  const text = new TextDecoder().decode(
    buildRestaurantSlip({ destination: "KITCHEN", payload }),
  );
  assert.match(text, /BON CUISINE/);
  assert.match(text, /PREMIER SERVICE/);
  assert.match(text, /A SUIVRE 1/);
  assert.match(text, /A SUIVRE/);
  assert.ok(!text.includes("9999"));
});
test("a follow-up kitchen ticket includes only the newly released lines", () => {
  const text = new TextDecoder().decode(
    buildRestaurantSlip({
      destination: "KITCHEN",
      payload: { ...payload, kind: "COURSE", releasedLineIds: ["main"] },
    }),
  );
  assert.match(text, /Burger/);
  assert.ok(!text.includes("Salade"));
  assert.ok(!text.includes("Tarte"));
});
test("same product can appear in multiple courses even when their total exceeds available stock", () => {
  const product = { id: "burger", product: "Burger", quantity: 3 };
  let items = changeQuantity([], { ...product, course: "ENTREE" }, 1);
  items = changeQuantity(items, { ...product, course: "PLAT" }, 2);
  assert.equal(items.length, 2);
  assert.equal(
    items.reduce((sum, item) => sum + item.cartQty, 0),
    3,
  );
  items = changeQuantity(items, { ...product, course: "DESSERT" }, 1);
  assert.equal(items.length, 3);
  const first = items[0];
  items = changeQuantity(
    items,
    { ...product, lineId: first.lineId, course: first.course },
    -1,
  );
  assert.equal(items.length, 2);
  assert.equal(items[0].course, "PLAT");
});

test("paid cashier receipts are explicitly labelled and never become kitchen slips", () => {
  const bytes = buildRestaurantSlip({
    destination: "CASH",
    payload: {
      ...payload,
      kind: "RECEIPT",
      sale: {
        id: "sale",
        createdAt: payload.createdAt,
        total: 20,
        subtotal: 20,
        currencyCode: "USD",
        items: [],
        payments: [{ method: "CASH", amount: 20 }],
      },
      amountReceived: 20,
    },
  });
  const text = new TextDecoder().decode(bytes);
  assert.match(text, /FACTURE REGLEE/);
  assert.ok(!text.includes("BON CUISINE"));
});

import { serverTicket, ticketSignature } from "./restaurantService.js";
import { buildClosureEscPosReceipt } from "./closureReceipt.js";
test("server hydration preserves gifts, discounts, covers and bill freeze state", () => {
  const ticket = serverTicket({
    id: "order",
    name: "Table 4",
    mode: "Sur place",
    tableId: "table",
    covers: 2,
    billState: "ISSUED",
    discountAmount: 1,
    discountReason: "Fidélité",
    items: [
      {
        lineId: "line",
        productId: "burger",
        product: "Burger",
        quantity: 2,
        unitPrice: 12,
        currencyCode: "USD",
        course: "PLAT",
        isGift: true,
        giftReasonNote: "Accueil",
      },
    ],
  });
  assert.equal(ticket.items[0].isGift, true);
  assert.equal(ticket.items[0].giftReasonNote, "Accueil");
  assert.equal(ticket.covers, 2);
  assert.equal(ticket.billState, "ISSUED");
  assert.notEqual(
    ticketSignature(ticket),
    ticketSignature({ ...ticket, covers: 3 }),
  );
  assert.notEqual(
    ticketSignature(ticket),
    ticketSignature({ ...ticket, discountAmount: 2 }),
  );
});
test("cashier bills show gifts, discounts and covers with the correct net amount", () => {
  const bytes = buildRestaurantSlip({
    destination: "CASH",
    payload: {
      ...payload,
      kind: "BILL",
      covers: 2,
      discountAmount: 2,
      discountReason: "Accueil",
      currencySettings: { primaryCurrencyCode: "USD" },
      items: [
        { product: "Burger", quantity: 2, unitPrice: 12, currencyCode: "USD" },
        {
          product: "Jus",
          quantity: 1,
          unitPrice: 3,
          currencyCode: "USD",
          isGift: true,
        },
      ],
    },
  });
  const text = new TextDecoder().decode(bytes);
  assert.match(text, /COUVERTS: 2/);
  assert.match(text, /OFFERT/);
  assert.match(text, /REDUCTION/);
  assert.match(text, /22/);
});
test("kitchen movement tickets name the exact articles and destinations without billing", () => {
  const text = new TextDecoder().decode(
    buildRestaurantSlip({
      destination: "KITCHEN",
      payload: {
        ...payload,
        kind: "SPLIT",
        moves: [
          {
            to: { name: "Table 5" },
            items: [{ product: "Burger", quantity: 1 }],
          },
        ],
      },
    }),
  );
  assert.match(text, /NE PAS REPREPARER/);
  assert.match(text, /Vers: Table 5/);
  assert.match(text, /1 x Burger/);
  assert.doesNotMatch(text, /TOTAL:/);
});
test("detailed closure contains sold articles, gifts, covers, discounts and cash reconciliation", () => {
  const text = new TextDecoder().decode(
    buildClosureEscPosReceipt({
      report: {
        currencyCode: "USD",
        soldItems: [
          { productName: "Burger", quantity: 2, unitPrice: 12, total: 24 },
        ],
        summary: { expectedCash: 50, closingCounted: 49, variance: -1 },
        restaurant: {
          covers: 4,
          discountTotal: 2,
          giftedItems: [
            {
              product: "Jus",
              quantity: 1,
              table: "Table 4",
              reason: "Accueil",
            },
          ],
        },
      },
    }),
  );
  for (const value of [
    "Burger",
    "Cash theorique",
    "Cash compte",
    "Ecart",
    "DETAIL RESTAURANT",
    "Couverts",
    "Reductions",
    "OFFERT: 1 x Jus",
    "Accueil",
  ])
    assert.ok(text.includes(value), value);
});

import { serviceGroup } from "./restaurant.js";
test("successive follow groups remain distinct even for the same product and course", () => {
  const product = {
    id: "burger",
    product: "Burger",
    quantity: 10,
    course: "DESSERT",
  };
  let items = [];
  for (let group = 0; group < 5; group++)
    items = changeQuantity(items, { ...product, serviceGroup: group }, 1);
  assert.equal(items.length, 5);
  assert.deepEqual(items.map(serviceGroup), [0, 1, 2, 3, 4]);
  items = changeQuantity(
    items,
    { ...product, lineId: items[0].lineId, serviceGroup: 4 },
    1,
  );
  assert.equal(items[0].cartQty, 2);
  assert.equal(serviceGroup(items[0]), 0);
});
test("the kitchen slip preserves the follow separator through save and hydration", () => {
  const ticket = serverTicket({
    id: "order",
    name: "Table 4",
    mode: "Sur place",
    items: [
      {
        productId: "burger",
        lineId: "first",
        product: "Burger",
        quantity: 1,
        unitPrice: 12,
        course: "ENTREE",
        serviceGroup: 0,
        stage: "SENT",
      },
      {
        productId: "burger",
        lineId: "later",
        product: "Burger",
        quantity: 1,
        unitPrice: 12,
        course: "DESSERT",
        serviceGroup: 4,
        stage: "WAITING",
      },
    ],
  });
  assert.deepEqual(ticket.items.map(serviceGroup), [0, 4]);
  const text = new TextDecoder().decode(
    buildRestaurantSlip({
      destination: "KITCHEN",
      payload: {
        ...payload,
        items: ticket.items.map((item) => ({
          ...item,
          quantity: item.cartQty,
        })),
      },
    }),
  );
  assert.match(text, /PREMIER SERVICE/);
  assert.match(text, /A SUIVRE 4/);
  assert.notEqual(
    ticketSignature(ticket),
    ticketSignature({
      ...ticket,
      items: ticket.items.map((item) => ({ ...item, serviceGroup: 2 })),
    }),
  );
});

import { buildShiftSlip } from "./restaurantService.js";
test("partial settlement tickets show the remaining balance and cash change without claiming full payment", () => {
  const text = new TextDecoder().decode(
    buildRestaurantSlip({
      destination: "CASH",
      payload: {
        ...payload,
        kind: "SETTLEMENT",
        paid: false,
        total: 14,
        received: 5,
        remaining: 9,
        amount: 5,
        intentId: "intent",
        payments: [{ method: "CASH", amount: 5, tendered: 10, change: 5 }],
        currencySettings: { primaryCurrencyCode: "USD" },
      },
    }),
  );
  assert.match(text, /ACOMPTE/);
  assert.match(text, /RESTE:/);
  assert.match(text, /Rendu 5.00/);
  assert.doesNotMatch(text, /FACTURE REGLEE/);
});
test("service reports distinguish provisional from final and include losses and open balances", () => {
  const text = new TextDecoder().decode(
    buildShiftSlip({
      kind: "PROVISIONAL",
      sessionId: "cash",
      generatedAt: "2026-11-29T12:00:00Z",
      currencyCode: "USD",
      session: {},
      expectedCash: 25,
      discountTotal: 2,
      byMethod: { CASH: 5 },
      openOrders: [{ name: "Table 4", received: 5, remaining: 9 }],
      settlements: [],
      giftedItems: [],
      losses: [{ productName: "Plat", quantity: 1, reason: "Erreur" }],
      events: [],
    }),
  );
  for (const part of [
    "PROVISOIRE - NON CLOTURE",
    "Table 4",
    "Reste 9.00",
    "PERTES",
    "Erreur",
  ])
    assert.ok(text.includes(part), part);
});

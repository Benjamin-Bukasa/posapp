const { PGlite } = require("@electric-sql/pglite");
const fs = require("fs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
require("node:test")(
  "restaurant platform: stock, approvals, settlements and closure remain consistent",
  async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE tenants(id text PRIMARY KEY);CREATE TABLE stores(id text PRIMARY KEY,"tenantId" text,name text);CREATE TABLE users(id text PRIMARY KEY,"tenantId" text,"storeId" text,"firstName" text,"lastName" text,"role" text,"isActive" boolean DEFAULT true);CREATE TABLE "productCategories"(id text PRIMARY KEY,"tenantId" text,name text);CREATE TABLE products(id text PRIMARY KEY,"tenantId" text,"categoryId" text,name text);CREATE TABLE orders(id text PRIMARY KEY,"tenantId" text,"storeId" text,"createdById" text,status text,subtotal numeric,"discountAmount" numeric,"discountReason" text,tax numeric,total numeric,"currencyCode" text);CREATE TABLE order_items(id text PRIMARY KEY,"orderId" text,"productId" text,quantity int,"unitPrice" numeric,total numeric,"currencyCode" text);CREATE TABLE payements(id text PRIMARY KEY,"tenantId" text,"orderId" text,amount numeric,method text,"currencyCode" text,status text,reference text,"paidAt" timestamptz);CREATE TABLE inventory("productId" text PRIMARY KEY,quantity int);CREATE TABLE movements(id text PRIMARY KEY,"productId" text,quantity int);
CREATE TABLE "cashSessions"(id text PRIMARY KEY,"tenantId" text,"storeId" text,"userId" text,status text,"openingFloat" numeric DEFAULT 20,"totalCashSales" numeric DEFAULT 0,"totalNonCashSales" numeric DEFAULT 0,"totalCashIn" numeric DEFAULT 0,"totalCashOut" numeric DEFAULT 0,"closingCounted" numeric,variance numeric,"openedAt" timestamptz DEFAULT NOW(),"closedAt" timestamptz);CREATE TABLE "cashSessionPayments"("paymentId" text PRIMARY KEY,"cashSessionId" text,"tenantId" text);
INSERT INTO tenants VALUES('tenant'),('other');INSERT INTO stores VALUES('store','tenant','Lili');INSERT INTO users VALUES('user','tenant','store','Alice','Caisse','SUPERADMIN',true),('manager','tenant','store','Marc','Responsable','SUPERADMIN',true);INSERT INTO "productCategories" VALUES('resto','tenant','Restaurant'),('flower','tenant','Fleuristerie');INSERT INTO products VALUES('dish','tenant','resto','Plat'),('rose','tenant','flower','Rose');INSERT INTO inventory VALUES('ingredient',100);INSERT INTO "cashSessions"(id,"tenantId","storeId","userId",status) VALUES('cash','tenant','store','user','OPEN');`);
      for (const name of [
        "20261125150000_restaurant_service",
        "20261125180000_restaurant_cashier_operations",
        "20261126190000_restaurant_platform",
        "20261202120000_restaurant_table_closure",
      ]) {
        if (name === "20261126190000_restaurant_platform") {
          await db.query(
            "INSERT INTO orders(id,\"tenantId\",\"storeId\",status,total) VALUES ('legacy-sale','tenant','store','PAID',12)",
          );
          await db.query(
            'INSERT INTO "restaurantOrders" (id,"tenantId","storeId","createdById",name,mode,items,status,"paidOrderId") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)',
            [
              "legacy-order",
              "tenant",
              "store",
              "user",
              "Ancienne table",
              "À emporter",
              JSON.stringify([
                {
                  lineId: "legacy-line",
                  productId: "dish",
                  product: "Plat",
                  quantity: 1,
                  course: "ENTREE",
                  stage: "SENT",
                  unitPrice: 12,
                  currencyCode: "USD",
                },
              ]),
              "PAID",
              "legacy-sale",
            ],
          );
        }
        await db.exec(
          fs.readFileSync(
            require("node:path").join(
              __dirname,
              "prisma/migrations",
              name,
              "migration.sql",
            ),
            "utf8",
          ),
        );
      }
      const component = {
        componentProductId: "ingredient",
        quantity: 1,
        componentProduct: {
          id: "ingredient",
          tenantId: "tenant",
          name: "Ingrédient",
          kind: "COMPONENT",
          isActive: true,
        },
      };
      const products = [
        {
          id: "dish",
          tenantId: "tenant",
          categoryId: "resto",
          name: "Plat",
          kind: "ARTICLE",
          isActive: true,
          unitPrice: 12,
          currencyCode: "USD",
          components: [component],
        },
        {
          id: "rose",
          tenantId: "tenant",
          categoryId: "flower",
          name: "Rose",
          kind: "ARTICLE",
          isActive: true,
          unitPrice: 20,
          currencyCode: "USD",
          components: [component],
        },
      ];
      const people = {
        user: {
          id: "user",
          tenantId: "tenant",
          storeId: "store",
          role: "SUPERADMIN",
          permissions: [],
        },
        manager: {
          id: "manager",
          tenantId: "tenant",
          storeId: "store",
          role: "SUPERADMIN",
          permissions: [],
        },
      };
      const insert = async (tx, table, data) => {
        const row = { id: randomUUID(), ...data };
        const keys = Object.keys(row);
        return (
          await tx.query(
            `INSERT INTO "${table}" (${keys.map((key) => '"' + key + '"').join(",")}) VALUES (${keys.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING *`,
            Object.values(row),
          )
        ).rows[0];
      };
      const adapter = (tx) => ({
        $queryRawUnsafe: async (q, ...args) => (await tx.query(q, args)).rows,
        $executeRawUnsafe: async (q, ...args) =>
          (await tx.query(q, args)).affectedRows,
        product: {
          findMany: async ({ where }) =>
            products.filter(
              (row) =>
                row.tenantId === where.tenantId &&
                (!where.id?.in || where.id.in.includes(row.id)) &&
                (!where.categoryId ||
                  (typeof where.categoryId === "string" &&
                    row.categoryId === where.categoryId) ||
                  where.categoryId.in?.includes(row.categoryId)),
            ),
        },
        productCategory: {
          findFirst: async ({ where }) =>
            (
              await tx.query(
                'SELECT * FROM "productCategories" WHERE id=$1 AND "tenantId"=$2',
                [where.id, where.tenantId],
              )
            ).rows[0],
          count: async ({ where }) =>
            (
              await tx.query(
                'SELECT COUNT(*)::int AS n FROM "productCategories" WHERE id=ANY($1::text[]) AND "tenantId"=$2',
                [where.id.in, where.tenantId],
              )
            ).rows[0].n,
        },
        user: {
          findFirst: async ({ where }) =>
            people[where.id]?.tenantId === where.tenantId
              ? people[where.id]
              : null,
        },
        store: {
          findFirst: async ({ where }) =>
            where.id === "store" && where.tenantId === "tenant"
              ? { id: "store" }
              : null,
        },
        storageZone: { findFirst: async () => ({ id: "zone" }) },
        order: {
          create: async ({ data }) => insert(tx, "orders", data),
          update: async ({ where, data }) =>
            (
              await tx.query(
                "UPDATE orders SET status=$1 WHERE id=$2 RETURNING *",
                [data.status, where.id],
              )
            ).rows[0],
        },
        orderItem: {
          create: async ({ data }) => insert(tx, "order_items", data),
        },
        payment: { create: async ({ data }) => insert(tx, "payements", data) },
        inventoryMovement: {
          create: async ({ data }) =>
            insert(tx, "movements", {
              productId: data.productId,
              quantity: data.quantity,
            }),
        },
      });
      const prisma = {
        ...adapter(db),
        $transaction: (fn) => db.transaction((tx) => fn(adapter(tx))),
      };
      const cache = (file, exports) => {
        const id = require.resolve("./src/" + file);
        require.cache[id] = { id, filename: id, loaded: true, exports };
      };
      cache("config/prisma", prisma);
      cache("utils/currencySettings", {
        loadTenantCurrencySettings: async () => ({
          primaryCurrencyCode: "USD",
        }),
        convertAmount: Number,
      });
      cache("utils/inventoryLotStore", {
        ensureInventoryLotTables: async () => {},
        consumeInventoryLotsFefo: async (tx, { productId, quantity }) => {
          const rows = await tx.$queryRawUnsafe(
            'UPDATE inventory SET quantity=quantity-$1 WHERE "productId"=$2 AND quantity>=$1 RETURNING *',
            quantity,
            productId,
          );
          if (!rows.length)
            throw Object.assign(Error("Stock insuffisant"), { status: 400 });
        },
      });
      cache("utils/cashSessionStore", {
        ensureCashSessionTables: async () => {},
        getCurrentCashSession: async () =>
          (
            await db.query(
              "SELECT * FROM \"cashSessions\" WHERE status='OPEN' LIMIT 1",
            )
          ).rows[0],
        linkPaymentToCashSession: async (
          tx,
          { tenantId, cashSessionId, paymentId, amount, method },
        ) => {
          await tx.$executeRawUnsafe(
            'INSERT INTO "cashSessionPayments" VALUES($1,$2,$3)',
            paymentId,
            cashSessionId,
            tenantId,
          );
          await tx.$executeRawUnsafe(
            'UPDATE "cashSessions" SET "totalCashSales"="totalCashSales"+$1,"totalNonCashSales"="totalNonCashSales"+$2 WHERE id=$3',
            method === "CASH" ? amount : 0,
            method === "CASH" ? 0 : amount,
            cashSessionId,
          );
        },
      });
      cache("utils/orderItemOfferStore", {
        ensureOrderItemOfferTable: async () => {},
        replaceOrderItemOffers: async () => {},
      });
      const core = require("./src/services/restaurantOrderService"),
        settlement = require("./src/services/restaurantSettlementService"),
        config = require("./src/services/restaurantConfigurationService"),
        cashier = require("./src/services/restaurantCashierService"),
        reports = require("./src/services/restaurantReportService");
      const user = people.user;
      const legacy = await settlement.kitchen(user, "legacy-order", {
        revision: 1,
        group: 0,
        action: "prepare",
      });
      assert.equal(legacy.items[0].stockConsumedQuantity, 1);
      assert.equal(
        (await db.query("SELECT quantity FROM inventory")).rows[0].quantity,
        100,
      );
      await config.saveConfiguration(user, {
        discountApprovalThreshold: 20,
        giftApproval: true,
        preparedCancelApproval: true,
        categoryId: "resto",
        options: {
          dish: [
            { id: "side", label: "Frites", group: "Accompagnement", price: 2 },
          ],
        },
      });
      const table = await require("./src/utils/restaurantOperations").saveTable(
        user,
        null,
        {
          storeId: "store",
          number: 4,
          room: "Terrasse",
          positionX: 2,
          positionY: 1,
        },
      );
      assert.equal(table.room, "Terrasse");
      assert.equal(table.positionX, 2);
      const body = {
        id: "restaurant-order-main",
        mode: "À emporter",
        salesCategoryId: "resto",
        items: [
          {
            lineId: "line-a",
            productId: "dish",
            quantity: 2,
            course: "ENTREE",
            serviceGroup: 0,
            optionIds: ["side"],
          },
          {
            lineId: "line-b",
            productId: "dish",
            quantity: 1,
            course: "PLAT",
            serviceGroup: 1,
            optionIds: [],
          },
        ],
      };
      let order = await core.create(user, body);
      assert.equal(order.items[0].unitPrice, 14);
      order = await settlement.kitchen(user, order.id, {
        revision: order.revision,
        group: 0,
        action: "prepare",
      });
      assert.equal(order.items[0].stage, "PREPARING");
      assert.equal(
        (await db.query("SELECT quantity FROM inventory")).rows[0].quantity,
        98,
      );
      await assert.rejects(
        settlement.kitchen(user, order.id, {
          revision: order.revision - 1,
          group: 0,
          action: "prepare",
        }),
        (error) => error.status === 409,
      );
      order = await settlement.kitchen(user, order.id, {
        revision: order.revision,
        group: 0,
        action: "ready",
      });
      order = await settlement.kitchen(user, order.id, {
        revision: order.revision,
        group: 0,
        action: "serve",
      });
      await config.saveAccess(user, "manager", {
        categoryIds: ["resto"],
        pin: "123456",
      });
      const restricted = {
        ...user,
        role: "SELLER",
        permissions: [
          "restaurant.read",
          "restaurant.update",
          "restaurant.remove_item",
          "restaurant.pay",
          "restaurant.bill",
          "restaurant.tables",
          "restaurant.takeaway",
          "restaurant.gift",
        ],
      };
      const correction = {
        revision: order.revision,
        commandId: "offline-correction-123",
        mode: body.mode,
        items: [{ ...body.items[0], quantity: 1 }, body.items[1]],
        wasteReason: "Erreur de commande",
      };
      await assert.rejects(
        core.mutate(restricted, order.id, correction, "update"),
        (error) => error.approvalRequired === true,
      );
      const approval = await config.approve(restricted, {
        managerId: "manager",
        pin: "123456",
        action: "remove_item",
        orderId: order.id,
        revision: order.revision,
        payload: correction,
      });
      await assert.rejects(
        core.mutate(
          restricted,
          order.id,
          {
            ...correction,
            wasteReason: "Autre opération",
            approvalTokens: { remove_item: approval.approvalToken },
          },
          "update",
        ),
        (error) => error.approvalRequired === true,
      );
      order = await core.mutate(
        restricted,
        order.id,
        {
          ...correction,
          approvalTokens: { remove_item: approval.approvalToken },
        },
        "update",
      );
      assert.equal(order.items[0].unitPrice, 14);
      assert.equal(
        (await db.query('SELECT quantity FROM "restaurantWaste"')).rows[0]
          .quantity,
        1,
      );
      assert.equal(
        (await db.query("SELECT quantity FROM inventory")).rows[0].quantity,
        98,
      );
      const replay = await core.mutate(
        restricted,
        order.id,
        {
          ...correction,
          approvalTokens: { remove_item: approval.approvalToken },
        },
        "update",
      );
      assert.equal(replay.revision, order.revision);
      order = await core.bill(user, order.id, { revision: order.revision });
      let result = await settlement.settle(user, order.id, {
        intentId: "payment-first-123",
        revision: order.revision,
        payments: [{ method: "CASH", amount: 10, tendered: 20 }],
      });
      assert.equal(result.account.remaining, 1600);
      assert.equal(result.order.status, "UNPAID");
      assert.equal(
        (await db.query("SELECT quantity FROM inventory")).rows[0].quantity,
        97,
      );
      await assert.rejects(
        cashier.voidBill(user, order.id, {
          revision: result.order.revision,
          reason: "Non",
        }),
        (error) => error.status === 409,
      );
      result = await settlement.settle(user, order.id, {
        intentId: "payment-final-456",
        revision: result.order.revision,
        payments: [
          { method: "CARD", amount: 6 },
          { method: "MOBILE_MONEY", amount: 10 },
        ],
      });
      assert.equal(result.order.status, "PAID");
      assert.equal(result.account.remaining, 0);
      assert.equal(
        (
          await db.query(
            "SELECT COUNT(*)::int AS n FROM orders WHERE id<>'legacy-sale'",
          )
        ).rows[0].n,
        1,
      );
      assert.equal(
        (await db.query("SELECT COUNT(*)::int AS n FROM payements")).rows[0].n,
        3,
      );
      assert.equal(
        (await db.query("SELECT quantity FROM inventory")).rows[0].quantity,
        97,
      );
      await settlement.settle(user, order.id, {
        intentId: "payment-first-123",
        revision: 1,
        payments: [{ method: "CASH", amount: 10, tendered: 20 }],
      });
      assert.equal(
        (await db.query("SELECT COUNT(*)::int AS n FROM payements")).rows[0].n,
        3,
      );
      const cash = (await db.query('SELECT * FROM "cashSessions"')).rows[0];
      assert.equal(Number(cash.totalCashSales), 10);
      assert.equal(Number(cash.totalNonCashSales), 16);
      await assert.rejects(
        core.create(user, {
          ...body,
          id: "foreign-category-123",
          items: [{ ...body.items[0], productId: "rose" }],
          salesCategoryId: "flower",
        }),
        (error) => error.status === 403 || error.status === 400,
      );
      const canceled = await core.create(user, {
        id: "prepared-cancel-test",
        mode: "À emporter",
        salesCategoryId: "resto",
        items: [
          {
            lineId: "prepared-line",
            productId: "dish",
            quantity: 1,
            course: "ENTREE",
            serviceGroup: 0,
            optionIds: [],
          },
        ],
      });
      const prepared = await settlement.kitchen(user, canceled.id, {
        revision: canceled.revision,
        group: 0,
        action: "prepare",
      });
      const stockBeforeCancel = (
        await db.query("SELECT quantity FROM inventory")
      ).rows[0].quantity;
      await core.mutate(
        user,
        prepared.id,
        { revision: prepared.revision, reason: "Plat préparé puis refusé" },
        "cancel",
      );
      assert.equal(
        (await db.query("SELECT quantity FROM inventory")).rows[0].quantity,
        stockBeforeCancel,
      );
      await reports.assertClose(user, cash, {});
      const open = await core.create(user, {
        id: "handover-open-123",
        mode: "À emporter",
        salesCategoryId: "resto",
        items: [
          {
            lineId: "handover-line",
            productId: "dish",
            quantity: 1,
            course: "ENTREE",
            serviceGroup: 0,
            optionIds: [],
          },
        ],
      });
      await assert.rejects(
        reports.assertClose(user, cash, {}),
        (error) => error.status === 409,
      );
      await assert.rejects(
        reports.assertClose(restricted, cash, {
          carryOpenOrders: true,
          handoverReason: "Relève",
        }),
        (error) => error.status === 403,
      );
      await reports.assertClose(user, cash, {
        carryOpenOrders: true,
        handoverReason: "Relève du soir",
      });
      assert.equal(
        (
          await db.query(
            'SELECT COUNT(*)::int AS n FROM "restaurantShiftEvents"',
          )
        ).rows[0].n,
        1,
      );
      await db.query(
        'UPDATE "cashSessions" SET status=\'CLOSED\',"closedAt"=NOW(),"closingCounted"=30,variance=0',
      );
      const final = await reports.report(user, "cash");
      assert.equal(final.kind, "FINAL");
      assert.equal(final.losses.length, 2);
      assert.equal(final.byMethod.CASH, 10);
      await core.mutate(
        user,
        open.id,
        { revision: open.revision, reason: "Fin du test" },
        "cancel",
      );
      const snap = await reports.report(user, "cash");
      assert.deepEqual(snap, JSON.parse(JSON.stringify(final)));
      console.log(
        "PASS: three migrations, authoritative options, kitchen stages, stock once, prepared loss, manager PIN and one-use approval, offline replay, partial/mixed settlements, payment replay, assignment guard and frozen closure report",
      );
    } finally {
      await db.close();
    }
  },
);

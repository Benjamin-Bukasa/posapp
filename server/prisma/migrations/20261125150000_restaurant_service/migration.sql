CREATE TABLE "restaurantOrders" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "storeId" TEXT NOT NULL REFERENCES "stores"("id"),
  "createdById" TEXT NOT NULL REFERENCES "users"("id"),
  "name" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "items" JSONB NOT NULL DEFAULT '[]',
  "status" TEXT NOT NULL DEFAULT 'UNPAID' CHECK ("status" IN ('UNPAID','PAID','CANCELED')),
  "revision" INTEGER NOT NULL DEFAULT 1,
  "paidOrderId" TEXT UNIQUE REFERENCES "orders"("id"),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "storeId", "id")
);
CREATE INDEX "restaurantOrders_active_idx" ON "restaurantOrders"("tenantId", "storeId", "status", "updatedAt");
CREATE TABLE "restaurantOrderEvents" (
  "id" TEXT PRIMARY KEY,
  "orderId" TEXT NOT NULL REFERENCES "restaurantOrders"("id") ON DELETE CASCADE,
  "actorId" TEXT NOT NULL REFERENCES "users"("id"),
  "action" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE "restaurantPrintJobs" (
  "id" TEXT PRIMARY KEY,
  "orderId" TEXT NOT NULL REFERENCES "restaurantOrders"("id") ON DELETE CASCADE,
  "destination" TEXT NOT NULL CHECK ("destination" IN ('KITCHEN','CASH')),
  "payload" JSONB NOT NULL,
  "claimToken" TEXT,
  "claimExpiresAt" TIMESTAMPTZ,
  "printedAt" TIMESTAMPTZ,
  "supersededAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX "restaurantPrintJobs_pending_idx" ON "restaurantPrintJobs"("orderId", "printedAt");

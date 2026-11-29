CREATE TABLE "restaurantTables" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "storeId" TEXT NOT NULL REFERENCES "stores"("id"),
  "number" INTEGER NOT NULL CHECK ("number" > 0 AND "number" <= 9999),
  "label" TEXT NOT NULL DEFAULT '',
  "capacity" INTEGER NOT NULL DEFAULT 4 CHECK ("capacity" > 0 AND "capacity" <= 500),
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId","storeId","number")
);
ALTER TABLE "restaurantOrders"
  ADD COLUMN "tableId" TEXT REFERENCES "restaurantTables"("id"),
  ADD COLUMN "covers" INTEGER NOT NULL DEFAULT 0 CHECK ("covers" >= 0 AND "covers" <= 500),
  ADD COLUMN "billState" TEXT NOT NULL DEFAULT 'OPEN' CHECK ("billState" IN ('OPEN','ISSUED')),
  ADD COLUMN "discountAmount" NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK ("discountAmount" >= 0),
  ADD COLUMN "discountReason" TEXT NOT NULL DEFAULT '';
-- Existing unpaid bills remain frozen until an authorized bill cancellation.
UPDATE "restaurantOrders" restaurant SET "billState"='ISSUED'
WHERE "status"='UNPAID' AND EXISTS (
  SELECT 1 FROM "restaurantPrintJobs" job
  WHERE job."orderId"=restaurant."id" AND job."payload"->>'kind'='BILL'
    AND job."supersededAt" IS NULL
);
CREATE INDEX "restaurantOrders_table_idx" ON "restaurantOrders"("tenantId","storeId","tableId","status");

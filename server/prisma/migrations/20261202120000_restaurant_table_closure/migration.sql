ALTER TABLE "restaurantOrders"
  ADD COLUMN "tableClosedAt" TIMESTAMPTZ,
  ADD COLUMN "tableClosedById" TEXT REFERENCES "users"("id");
CREATE INDEX "restaurantOrders_table_unclosed_idx" ON "restaurantOrders" ("tenantId","storeId","tableId") WHERE "tableClosedAt" IS NULL;

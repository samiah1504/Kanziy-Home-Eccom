-- ════════════════════════════════════════════════════════════════════
-- KANZIY — ADD TO CART MIGRATION
-- Run once in Supabase → SQL Editor on the existing Kanziy database,
-- BEFORE the matching website update is deployed.
--
-- Additive only: adds 3 columns and 1 index. No existing row, column or
-- value is changed or deleted, and no Meta event is sent.
-- Every existing sales page becomes "Order Form ON, Add to Cart OFF",
-- which is exactly how it works today. Existing orders are untouched
-- (their new checkout group column stays empty).
-- Safe to re-run: every statement skips what already exists.
-- The current live website keeps working with these changes in place.
-- ════════════════════════════════════════════════════════════════════

-- 1. Per-page buying options (existing pages keep the order form only)
ALTER TABLE "SalesPage" ADD COLUMN IF NOT EXISTS "orderFormEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SalesPage" ADD COLUMN IF NOT EXISTS "cartEnabled" BOOLEAN NOT NULL DEFAULT false;

-- 2. Links the orders created by one cart checkout (empty for all existing orders)
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "checkoutGroup" TEXT;
CREATE INDEX IF NOT EXISTS "Order_checkoutGroup_idx" ON "Order"("checkoutGroup");

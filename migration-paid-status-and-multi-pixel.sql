-- ════════════════════════════════════════════════════════════════════
-- KANZIY — PAID STATUS & MULTIPLE META PIXELS MIGRATION
-- Run once in Supabase → SQL Editor on the existing Kanziy database,
-- BEFORE the matching website update is deployed.
--
-- Additive only: adds 5 empty columns to "Order" and one new table.
-- No existing row, column or value is changed or deleted, and no Meta
-- event is sent. Safe to re-run: every statement skips what exists.
-- The current live website keeps working with these changes in place.
-- ════════════════════════════════════════════════════════════════════

-- 1. Payment details and Pixel attribution on orders (all start empty)
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paidAmount" INTEGER;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paidAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paidById" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "metaPixelIds" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Order_paidById_fkey') THEN
    ALTER TABLE "Order" ADD CONSTRAINT "Order_paidById_fkey"
      FOREIGN KEY ("paidById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 2. Per-Pixel Meta event delivery records (Lead and Purchase)
CREATE TABLE IF NOT EXISTS "MetaEventDelivery" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "pixelId" TEXT NOT NULL,
    "pixelName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_SENT',
    "value" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "testEventCode" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "detail" TEXT,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaEventDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MetaEventDelivery_orderId_eventName_pixelId_key"
  ON "MetaEventDelivery"("orderId", "eventName", "pixelId");
CREATE INDEX IF NOT EXISTS "MetaEventDelivery_orderId_idx"
  ON "MetaEventDelivery"("orderId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'MetaEventDelivery_orderId_fkey') THEN
    ALTER TABLE "MetaEventDelivery" ADD CONSTRAINT "MetaEventDelivery_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. Check (optional): both queries should return a row.
-- SELECT column_name FROM information_schema.columns WHERE table_name = 'Order' AND column_name = 'paidAmount';
-- SELECT table_name FROM information_schema.tables WHERE table_name = 'MetaEventDelivery';

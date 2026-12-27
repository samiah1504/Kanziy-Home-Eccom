-- ════════════════════════════════════════════════════════════════════
-- KANZIY — PREFERRED DELIVERY DATE MIGRATION
-- Run once in Supabase → SQL Editor on the existing Kanziy database,
-- BEFORE the matching website update is deployed.
--
-- Additive only: adds 1 empty column to "Order" for the customer's answer
-- to "When do you want it delivered?" ("ASAP" or a date). Existing orders
-- are untouched (the column stays empty for them). Safe to re-run.
-- The current live website keeps working with this change in place.
-- ════════════════════════════════════════════════════════════════════

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "deliveryPreference" TEXT;

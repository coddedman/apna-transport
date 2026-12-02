-- Additive upgrade: auto-drafted party invoices and per-tenant billing settings. No data is modified.
ALTER TABLE "Transporter" ADD COLUMN IF NOT EXISTS "billingCycle" TEXT NOT NULL DEFAULT 'FORTNIGHTLY';
ALTER TABLE "Transporter" ADD COLUMN IF NOT EXISTS "paymentTermsDays" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "Transporter" ADD COLUMN IF NOT EXISTS "invoicePrefix" TEXT NOT NULL DEFAULT 'INV';
ALTER TABLE "Transporter" ADD COLUMN IF NOT EXISTS "nextInvoiceNo" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "PartyBill" ADD COLUMN IF NOT EXISTS "draft" BOOLEAN NOT NULL DEFAULT false;

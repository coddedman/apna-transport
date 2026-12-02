-- Additive upgrade: self-signup trial. Existing tenants stay active; no data is modified.
ALTER TABLE "Transporter" ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Transporter" ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3);

-- Additive upgrade: WhatsApp sender phone on users and AI-extracted expense drafts. No data is modified.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "phone" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_phone_key" ON "User"("phone");
CREATE TABLE IF NOT EXISTS "ExpenseDraft" (
  "id" TEXT NOT NULL,
  "transporterId" TEXT NOT NULL,
  "userId" TEXT,
  "fromPhone" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "text" TEXT,
  "items" JSONB NOT NULL,
  "note" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "ExpenseDraft_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExpenseDraft_messageId_key" ON "ExpenseDraft"("messageId");
CREATE INDEX IF NOT EXISTS "ExpenseDraft_transporterId_status_idx" ON "ExpenseDraft"("transporterId", "status");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ExpenseDraft_transporterId_fkey') THEN
    ALTER TABLE "ExpenseDraft" ADD CONSTRAINT "ExpenseDraft_transporterId_fkey"
      FOREIGN KEY ("transporterId") REFERENCES "Transporter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

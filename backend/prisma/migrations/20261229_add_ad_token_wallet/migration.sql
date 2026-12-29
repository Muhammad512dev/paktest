ALTER TABLE "User"
ADD COLUMN "tokenBalance" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "dailyPaperDate" TIMESTAMP(3),
ADD COLUMN "dailyPaperCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "TokenTransaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "referenceId" TEXT,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TokenTransaction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TokenTransaction_userId_createdAt_idx"
ON "TokenTransaction"("userId", "createdAt");

CREATE UNIQUE INDEX "TokenTransaction_userId_idempotencyKey_key"
ON "TokenTransaction"("userId", "idempotencyKey");

ALTER TABLE "TokenTransaction"
ADD CONSTRAINT "TokenTransaction_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GuestWallet" (
    "id" TEXT NOT NULL,
    "ipHash" TEXT NOT NULL,
    "tokenBalance" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestWallet_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GuestTokenTransaction" (
    "id" TEXT NOT NULL,
    "guestWalletId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "referenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestTokenTransaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GuestPaperUsage" (
    "id" TEXT NOT NULL,
    "ipHash" TEXT NOT NULL,
    "day" TIMESTAMP(3) NOT NULL,
    "paperCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "GuestPaperUsage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GuestWallet_ipHash_idx" ON "GuestWallet"("ipHash");
CREATE INDEX "GuestWallet_expiresAt_idx" ON "GuestWallet"("expiresAt");
CREATE INDEX "GuestTokenTransaction_guestWalletId_createdAt_idx"
ON "GuestTokenTransaction"("guestWalletId", "createdAt");
CREATE UNIQUE INDEX "GuestPaperUsage_ipHash_day_key"
ON "GuestPaperUsage"("ipHash", "day");

ALTER TABLE "GuestTokenTransaction"
ADD CONSTRAINT "GuestTokenTransaction_guestWalletId_fkey"
FOREIGN KEY ("guestWalletId") REFERENCES "GuestWallet"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

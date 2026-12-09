-- AlterTable
ALTER TABLE "BankImportRoute" ADD COLUMN     "reason" TEXT;

-- CreateTable
CREATE TABLE "VendorRouteMemory" (
    "id" TEXT NOT NULL,
    "parentAccountId" TEXT NOT NULL,
    "vendorKey" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "hitCount" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorRouteMemory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnroutedBankTransaction" (
    "id" TEXT NOT NULL,
    "parentAccountId" TEXT NOT NULL,
    "integrationId" TEXT,
    "externalId" TEXT NOT NULL,
    "bankAccountId" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "vendor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UnroutedBankTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VendorRouteMemory_parentAccountId_vendorKey_key" ON "VendorRouteMemory"("parentAccountId", "vendorKey");

-- CreateIndex
CREATE INDEX "UnroutedBankTransaction_parentAccountId_idx" ON "UnroutedBankTransaction"("parentAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "UnroutedBankTransaction_parentAccountId_externalId_key" ON "UnroutedBankTransaction"("parentAccountId", "externalId");

-- AddForeignKey
ALTER TABLE "VendorRouteMemory" ADD CONSTRAINT "VendorRouteMemory_parentAccountId_fkey" FOREIGN KEY ("parentAccountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnroutedBankTransaction" ADD CONSTRAINT "UnroutedBankTransaction_parentAccountId_fkey" FOREIGN KEY ("parentAccountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;


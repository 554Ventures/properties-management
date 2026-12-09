-- CreateTable
CREATE TABLE "BankAccountRoute" (
    "id" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "bankAccountId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mask" TEXT,
    "side" TEXT NOT NULL DEFAULT 'rental',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankAccountRoute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankImportRoute" (
    "id" TEXT NOT NULL,
    "parentAccountId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "routedToAccountId" TEXT NOT NULL,
    "routedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankImportRoute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BankAccountRoute_integrationId_bankAccountId_key" ON "BankAccountRoute"("integrationId", "bankAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "BankImportRoute_parentAccountId_externalId_key" ON "BankImportRoute"("parentAccountId", "externalId");

-- AddForeignKey
ALTER TABLE "BankAccountRoute" ADD CONSTRAINT "BankAccountRoute_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankImportRoute" ADD CONSTRAINT "BankImportRoute_parentAccountId_fkey" FOREIGN KEY ("parentAccountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

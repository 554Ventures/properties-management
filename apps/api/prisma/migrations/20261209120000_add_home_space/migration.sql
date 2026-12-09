-- Home mode, step 0 (docs/PLAN-MYHOME.md §2). Additive: every existing Account
-- becomes type rental; User.supabaseUserId goes from globally unique to unique
-- per account (an owner has a User row in their rental account and its home
-- space). Runs in one transaction, so the old unique is never missing.

-- DropIndex
DROP INDEX "User_supabaseUserId_key";

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "parentAccountId" TEXT,
ADD COLUMN     "type" TEXT NOT NULL DEFAULT 'rental';

-- CreateIndex
CREATE UNIQUE INDEX "Account_parentAccountId_key" ON "Account"("parentAccountId");

-- CreateIndex
CREATE INDEX "User_supabaseUserId_idx" ON "User"("supabaseUserId");

-- CreateIndex
CREATE UNIQUE INDEX "User_supabaseUserId_accountId_key" ON "User"("supabaseUserId", "accountId");

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_parentAccountId_fkey" FOREIGN KEY ("parentAccountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;


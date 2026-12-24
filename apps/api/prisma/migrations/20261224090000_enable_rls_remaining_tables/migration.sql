-- Close Supabase's "rls_disabled_in_public" and "sensitive_columns_exposed"
-- security advisories. 20260704222841_enable_rls covered the init tables and
-- add_documents covered Document, but every table added since then was
-- created without RLS, so Supabase's data API (the anon/authenticated roles,
-- i.e. anyone holding the public anon key and the project URL) could read and
-- write them.
--
-- Same approach as the July migration: enable RLS with NO policies, which
-- denies the data API entirely. The API's Prisma connection uses the
-- privileged `postgres` role (table owner), which bypasses RLS, so app
-- behavior is unchanged; the web app only uses supabase-js for auth
-- (deployment plan §7).

ALTER TABLE "public"."OnboardingState"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Invite"                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Mortgage"                ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PropertyValuation"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."VendorCategoryMemory"    ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."RecurringTemplate"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."TransactionSplit"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."BankSyncDiscrepancy"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."RentPaymentDeposit"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Contractor"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."WorkOrder"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."BankAccountRoute"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."BankImportRoute"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."VendorRouteMemory"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."UnroutedBankTransaction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PushDevice"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Feedback"                ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."DeletionLog"             ENABLE ROW LEVEL SECURITY;

-- Defense in depth: the data API is never used, so take table and sequence
-- privileges away from its roles outright, and stop tables created by later
-- migrations from being granted to them by default, so the next new model
-- can't reopen this if its migration forgets RLS. The anon/authenticated
-- roles exist only on Supabase, not in the embedded dev/test Postgres, so
-- guard on them rather than a bare REVOKE.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated';
  END IF;
END $$;

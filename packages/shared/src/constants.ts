// Cross-app derivation constants. Shared so the API rules and the web's badge
// math can never drift apart.

/** A lease ending within this many days counts as "renew soon" everywhere
 *  (tenant status derivation, renewal_window insight, web renewal badges). */
export const RENEW_SOON_DAYS = 60;

/** Request header selecting the Rental or Home side of an account
 *  (docs/PLAN-MYHOME.md §3). Absent = 'rental'. Lower-case: Node lower-cases
 *  incoming header names. */
export const ACCOUNT_MODE_HEADER = 'x-account-mode';

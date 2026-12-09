// Which side of the account the app is on — Rental or Home
// (docs/PLAN-MYHOME.md §4). A module-level store rather than context because
// api/client.ts and api/sse.ts read it outside React. Persisted per device.
import { AccountModeSchema, ACCOUNT_MODE_HEADER, type AccountMode } from '@hearth/shared';
import { useSyncExternalStore } from 'react';

export const ACCOUNT_MODE_STORAGE_KEY = 'hearth.accountMode';

/** The myhome. alias opens on the Home side (PLAN-MYHOME §0). */
export function isHomeHost(hostname: string): boolean {
  return hostname.startsWith('myhome.');
}

function initialMode(): AccountMode {
  if (typeof window === 'undefined') return 'rental';
  if (isHomeHost(window.location.hostname)) return 'home';
  try {
    const parsed = AccountModeSchema.safeParse(
      window.localStorage.getItem(ACCOUNT_MODE_STORAGE_KEY),
    );
    return parsed.success ? parsed.data : 'rental';
  } catch {
    return 'rental'; // storage blocked (private mode) — default side
  }
}

let current: AccountMode = initialMode();
const listeners = new Set<() => void>();

export function getAccountMode(): AccountMode {
  return current;
}

export function setAccountMode(mode: AccountMode): void {
  if (mode === current) return;
  current = mode;
  try {
    window.localStorage.setItem(ACCOUNT_MODE_STORAGE_KEY, mode);
  } catch {
    // Not persisted; the in-memory mode still applies for this tab.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAccountMode(): AccountMode {
  return useSyncExternalStore(subscribe, getAccountMode, getAccountMode);
}

/** Test helper: re-read the initial mode (after changing storage/location). */
export function resetAccountModeForTests(): void {
  current = initialMode();
  for (const listener of listeners) listener();
}

/** Headers for the current mode: none on the Rental side (byte-identical to
 *  pre-Home requests), `X-Account-Mode: home` on the Home side. */
export function accountModeHeaders(mode: AccountMode = current): Record<string, string> {
  return mode === 'home' ? { [ACCOUNT_MODE_HEADER]: 'home' } : {};
}

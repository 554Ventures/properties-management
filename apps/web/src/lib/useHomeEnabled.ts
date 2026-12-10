// Whether the Home tab exists at all is an account setting
// (AccountSettings.homeEnabled, default false): when it's off the API refuses
// every request made in Home mode with 403 { code: 'home_disabled' }. On the
// Home side the settings query only succeeds while Home is on, so the answer
// there is always yes — the shell guard handles the off case.
import { ApiClientError } from '../api/client';
import { useSettings } from '../api/queries';
import { useAccountMode } from '../state/accountMode';

export function useHomeEnabled(): boolean {
  const mode = useAccountMode();
  const settings = useSettings();
  if (mode === 'home') return true;
  return settings.data?.homeEnabled === true;
}

/** True when the API refused a request because the Home tab is turned off. */
export function isHomeDisabledError(err: unknown): boolean {
  return err instanceof ApiClientError && err.code === 'home_disabled';
}

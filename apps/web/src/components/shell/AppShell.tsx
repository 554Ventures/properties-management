// App shell: skip link first in DOM, <nav aria-label="Main"> (SideNav),
// <main id="main">, mobile BottomTabBar, and the toast live region. Route
// changes get a subtle fade/slide that respects prefers-reduced-motion.
//
// The global assistant drawer (build-order task 9) mounts here as an <aside>,
// toggled via layout state / `?chat=open` (ChatProvider). At xl the open
// drawer is a docked sibling — the content column shifts left instead of
// being covered.
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { useSettings } from '../../api/queries';
import { cx } from '../../lib/cx';
import { isHomeDisabledError } from '../../lib/useHomeEnabled';
import { setAccountMode, useAccountMode } from '../../state/accountMode';
import { ChatProvider, useChat } from '../../state/chat';
import { ChatDrawer } from '../chat/ChatDrawer';
import { ChatLauncher } from '../chat/ChatLauncher';
import { FeedbackModal } from '../forms/FeedbackModal';
import { ToastViewport, useToast } from '../ui/Toast';
import { BottomTabBar } from './BottomTabBar';
import { SideNav } from './SideNav';

/** Home is an opt-in setting (AccountSettings.homeEnabled), and the API refuses
 *  every Home-mode request while it's off — so a stored mode of 'home' with a
 *  403 home_disabled has to fall back. Covers a stale stored mode, the
 *  myhome. host, and Home turned off from another device. */
export function HomeDisabledGuard() {
  const mode = useAccountMode();
  const settings = useSettings();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    if (mode === 'home' && isHomeDisabledError(settings.error)) {
      void qc.cancelQueries();
      qc.clear();
      setAccountMode('rental');
      navigate('/', { replace: true });
      toast('The Home tab is turned off. Turn it on in Settings to use it.', 'danger');
    }
  }, [mode, settings.error]);

  return null;
}

function ShellLayout() {
  const location = useLocation();
  const { open } = useChat();
  // Beta "Send feedback" modal — triggered from the SideNav pinned row and
  // the mobile More sheet, so it's reachable on every page.
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  return (
    <div className="min-h-screen bg-app">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <SideNav onFeedbackClick={() => setFeedbackOpen(true)} />
      <div
        className={cx(
          'pb-24 transition-[padding] duration-slow ease-ease md:pb-0 md:pl-60',
          open && 'xl:pr-[420px]',
        )}
      >
        <main id="main" tabIndex={-1} className="w-full px-4 py-6 outline-none md:px-8 md:py-8">
          <div key={location.pathname} className="animate-page-enter">
            <Outlet />
          </div>
        </main>
      </div>
      <BottomTabBar onFeedbackClick={() => setFeedbackOpen(true)} />
      <ChatLauncher />
      <ChatDrawer />
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <HomeDisabledGuard />
      <ToastViewport />
    </div>
  );
}

export function AppShell() {
  // Keyed by side: chat sessions belong to one account on the API, so a
  // Rental conversation must not carry over to Home (or back).
  const mode = useAccountMode();
  return (
    <ChatProvider key={mode}>
      <ShellLayout />
    </ChatProvider>
  );
}

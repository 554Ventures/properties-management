import type { ReactElement } from 'react';
import { createBrowserRouter, Navigate, useParams } from 'react-router';
import { AppShell } from './components/shell/AppShell';
import { NativeBridge } from './native/NativeBridge';
import { AddTransaction } from './pages/AddTransaction';
import { ContractorDetail } from './pages/ContractorDetail';
import { ContractorsPage } from './pages/ContractorsPage';
import { Dashboard } from './pages/Dashboard';
import { DocumentsPage } from './pages/DocumentsPage';
import { HomeDashboard } from './pages/HomeDashboard';
import { HomeProfilePage } from './pages/HomeProfilePage';
import { MaintenancePage } from './pages/MaintenancePage';
import { Money } from './pages/Money';
import { MoneyReview } from './pages/MoneyReview';
import { WhichSidePage } from './pages/WhichSidePage';
import { NotFound } from './pages/NotFound';
import { OAuthConsent } from './pages/OAuthConsent';
import { PrivacyPolicy } from './pages/PrivacyPolicy';
import { PropertiesList } from './pages/PropertiesList';
import { PropertyDetail } from './pages/PropertyDetail';
import { RentTracker } from './pages/RentTracker';
import { Reports } from './pages/Reports';
import { ReportViewer } from './pages/ReportViewer';
import { Settings } from './pages/Settings';
import { TenantDetail } from './pages/TenantDetail';
import { TermsOfService } from './pages/TermsOfService';
import { UnitDetail } from './pages/UnitDetail';
import { WorkOrderDetail } from './pages/WorkOrderDetail';
import { useAccountMode } from './state/accountMode';
import { AuthGate } from './state/auth';

// /insights/:reportId used to render the monthly review directly; report ids
// are shared, so the same review renders at /reports/:id. Exported for tests.
export function LegacyInsightRedirect() {
  const { reportId } = useParams<{ reportId: string }>();
  return <Navigate to={`/reports/${reportId}`} replace />;
}

// Rental | Home (docs/PLAN-MYHOME.md §4): rental-only pages send the Home side
// back to its dashboard; Home-only pages do the same on the Rental side.
// Exported for tests.
export function RentalOnly({ children }: { children: ReactElement }) {
  return useAccountMode() === 'home' ? <Navigate to="/" replace /> : children;
}
export function HomeOnly({ children }: { children: ReactElement }) {
  return useAccountMode() === 'home' ? children : <Navigate to="/" replace />;
}
function DashboardForMode() {
  return useAccountMode() === 'home' ? <HomeDashboard /> : <Dashboard />;
}

// Routes per ARCHITECTURE §8. The chat drawer is layout state (?chat=open),
// not a route — added in build-order task 9.
//
// /privacy and /terms are top-level siblings of the app tree, deliberately
// OUTSIDE <AuthGate> — they must render for signed-out visitors (the Google
// OAuth consent screen, app-store listings, and email footers all link here
// directly). AuthGate wraps only AppShell now, not the whole router, so the
// app's own routes are unaffected.
//
// /oauth/consent is also a top-level sibling — it's where Supabase's OAuth
// 2.1 server redirects for user consent (it doesn't host its own consent
// screen). Unlike /privacy and /terms it does need a signed-in session, so it
// gets its own <AuthGate> wrapper rather than sharing AppShell's — the
// consent screen has no app chrome (nav, breadcrumbs) of its own.
export const router = createBrowserRouter([
  { path: '/privacy', element: <PrivacyPolicy /> },
  { path: '/terms', element: <TermsOfService /> },
  {
    path: '/oauth/consent',
    element: (
      <AuthGate>
        <OAuthConsent />
      </AuthGate>
    ),
  },
  {
    path: '/',
    element: (
      <AuthGate>
        {/* Inside AuthGate so push registration runs with a session; inside
            the router so notification deep links can navigate. Renders null
            in plain browsers. */}
        <NativeBridge />
        <AppShell />
      </AuthGate>
    ),
    children: [
      { index: true, element: <DashboardForMode /> },
      {
        path: 'home/profile',
        element: (
          <HomeOnly>
            <HomeProfilePage />
          </HomeOnly>
        ),
      },
      {
        path: 'properties',
        element: (
          <RentalOnly>
            <PropertiesList />
          </RentalOnly>
        ),
      },
      {
        path: 'properties/:id',
        element: (
          <RentalOnly>
            <PropertyDetail />
          </RentalOnly>
        ),
      },
      {
        path: 'units/:id',
        element: (
          <RentalOnly>
            <UnitDetail />
          </RentalOnly>
        ),
      },
      // The standalone tenants list is gone — tenants are reached via
      // Properties → Unit (and the "Tenants without a lease" section on
      // Properties). Old bookmarks and push deep links land on Properties;
      // /tenants/:id detail pages remain.
      { path: 'tenants', element: <Navigate to="/properties" replace /> },
      {
        path: 'tenants/:id',
        element: (
          <RentalOnly>
            <TenantDetail />
          </RentalOnly>
        ),
      },
      // Maintenance: work orders (the index) and the contractor directory as
      // a sibling tab (MaintenanceTabs). Static before parameterized so
      // /maintenance/contractors doesn't fall into :id.
      { path: 'maintenance', element: <MaintenancePage /> },
      { path: 'maintenance/contractors', element: <ContractorsPage /> },
      { path: 'maintenance/contractors/:id', element: <ContractorDetail /> },
      { path: 'maintenance/:id', element: <WorkOrderDetail /> },
      { path: 'money', element: <Money /> },
      { path: 'money/new', element: <AddTransaction /> },
      { path: 'money/review', element: <MoneyReview /> },
      // No side wrapper: the shared inbox is the same list from either side,
      // and routing a row is what moves it between them.
      { path: 'which-side', element: <WhichSidePage /> },
      {
        path: 'rent',
        element: (
          <RentalOnly>
            <RentTracker />
          </RentalOnly>
        ),
      },
      { path: 'documents', element: <DocumentsPage /> },
      { path: 'reports', element: <Reports /> },
      { path: 'reports/:id', element: <ReportViewer /> },
      // The standalone AI Insights page is gone — monthly reviews live on
      // Reports & Tax now, and insight cards surface contextually per page.
      // Old bookmarks and push deep links keep working via these redirects.
      { path: 'insights', element: <Navigate to="/reports" replace /> },
      { path: 'insights/:reportId', element: <LegacyInsightRedirect /> },
      { path: 'settings', element: <Settings /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

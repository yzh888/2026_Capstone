import { lazy, Suspense } from 'react';
import './bookings.css';
import { BookingsPage } from './pages/BookingsPage';
import { NewBookingPage } from './pages/NewBookingPage';
import { BookingDetailPage } from './pages/BookingDetailPage';
import { StripePaymentPage } from './pages/StripePaymentPage';
import { RefundPage } from './pages/RefundPage';
import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "./auth/AuthContext";
import { dashboardPath, effectiveWorkspace } from "./auth/role";
import { Layout } from "./components/Layout";
import { LoadingScreen } from "./components/LoadingScreen";
import { DashboardPage } from "./pages/DashboardPage";
import { ForbiddenPage } from "./pages/ForbiddenPage";
import { LandingPage } from "./pages/LandingPage";
import { HelpCenterPage } from "./pages/HelpCenterPage";
import { LoginPage } from "./pages/LoginPage";
import { OAuthCallbackPage } from "./pages/OAuthCallbackPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ProviderAvailabilityPage } from "./pages/ProviderAvailabilityPage";
import { ProviderDashboardPage } from "./pages/ProviderDashboardPage";
import { ProviderRegistrationPage } from "./pages/ProviderRegistrationPage";
import { ProviderServiceFormPage } from "./pages/ProviderServiceFormPage";
import { ProviderDemandForecastPage } from "./pages/ProviderDemandForecastPage";
import { ProviderServicesPage } from "./pages/ProviderServicesPage";
import { PublicProviderProfilePage } from "./pages/PublicProviderProfilePage";
import { RegisterPage } from "./pages/RegisterPage";
import { SearchPage } from "./pages/SearchPage";
import { SearchResultsPage } from "./pages/SearchResultsPage";
import { ServiceComparisonPage } from "./pages/ServiceComparisonPage";
import { CustomerRequestsPage } from "./pages/CustomerRequestsPage";
import { CustomerRequestDetailPage } from "./pages/CustomerRequestDetailPage";
import { CustomerReferencesPage } from "./pages/CustomerReferencesPage";
import { ProviderRequestsPage } from "./pages/ProviderRequestsPage";
import { ProviderRequestDetailPage } from "./pages/ProviderRequestDetailPage";
import { ProtectedRoute } from "./routes/ProtectedRoute";
import { RoleGuard, WorkspaceGuard } from "./routes/RoleGuard";

import { MessagesPage } from "./pages/MessagesPage";
import { AdminAccountPage, AdminCredentialsPage, AdminCustomerDetailPage, AdminCustomersPage, AdminPaymentsPage, AdminProviderDetailPage, AdminProvidersPage, AdminServiceDetailPage, AdminServicesPage } from "./pages/AdminPages";

import { LegacyVerificationList, LegacyVerificationDetail } from "./pages/AdminVerificationPages";

function BookingNotFound() {
  const { t } = useTranslation();
  return <main className="page"><h1>{t('app.bookingNotFound')}</h1></main>;
}

const AssistantPage = lazy(() => import('./pages/AssistantPage').then(module => ({ default: module.AssistantPage })));
function AssistantRoute() {
  const { t } = useTranslation();
  return <Suspense fallback={<LoadingScreen message={t('loadingAssistant')} />}><AssistantPage /></Suspense>;
}

function HomeRedirect() {
  const auth = useAuth();
  if (auth.isLoading) return <LoadingScreen />;
  return auth.user ? <Navigate to={dashboardPath(auth.user)} replace /> : <LandingPage />;
}

function LegacyRedirect({ target }: { target?: string }) {
  const { user } = useAuth();
  const location = useLocation();
  const { conversationId } = useParams();
  const query = new URLSearchParams(location.search);
  const role = effectiveWorkspace(user) === 'provider' ? 'provider' : 'customer';
  query.delete('view');
  const destination = target || (location.pathname === '/profile' ? `/${role}/account`
    : `/${role}/messages${conversationId ? `/${conversationId}` : location.pathname.endsWith('/new') ? '/new' : ''}`);
  return <Navigate to={`${destination}${query.size ? `?${query}` : ''}`} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/help" element={<HelpCenterPage />} />
      <Route path="/faq" element={<HelpCenterPage faqOnly />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/auth/callback" element={<OAuthCallbackPage />} />
      <Route path="/providers/:id" element={<PublicProviderProfilePage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/register/provider-profile" element={<ProviderRegistrationPage />} />
        <Route path="/dashboard" element={<HomeRedirect />} />
        <Route path="/profile" element={<LegacyRedirect />} />
        <Route path="/search" element={<LegacyRedirect target="/customer/search" />} />
        <Route path="/search/results" element={<LegacyRedirect target="/customer/search/results" />} />
        <Route path="/messages" element={<LegacyRedirect />} />
        <Route path="/messages/new" element={<LegacyRedirect />} />
        <Route path="/messages/:conversationId" element={<LegacyRedirect />} />
        <Route path="/forbidden" element={<ForbiddenPage />} />
        <Route element={<RoleGuard allowed={["customer"]} />}>
          <Route element={<WorkspaceGuard workspace="customer" />}>
          <Route element={<Layout workspace="customer" />}>
            <Route path="/customer" element={<Navigate to="/customer/search" replace />} />
            <Route path="/customer/dashboard" element={<Navigate to="/customer/search" replace />} />
            <Route path="/customer/assistant" element={<AssistantRoute />} />
            <Route path="/customer/assistant/:conversationId" element={<AssistantRoute />} />
            <Route path="/customer/account" element={<ProfilePage workspace="customer" />} />
            <Route path="/customer/search" element={<SearchPage />} />
            <Route path="/customer/search/results" element={<SearchResultsPage />} />
            <Route path="/customer/search/compare" element={<ServiceComparisonPage />} />
            <Route path="/customer/bookings" element={<BookingsPage role="customer" />} />
            <Route path="/customer/bookings/new" element={<NewBookingPage />} />
            <Route path="/customer/bookings/:id/payment" element={<StripePaymentPage />} />
            <Route path="/customer/bookings/:id/refund/:step?" element={<RefundPage />} />
            <Route path="/customer/bookings/:id" element={<BookingDetailPage role="customer" />} />
            <Route path="/customer/bookings/*" element={<BookingNotFound />} />
            <Route path="/customer/messages" element={<MessagesPage />} />
            <Route path="/customer/messages/new" element={<MessagesPage />} />
            <Route path="/customer/messages/:conversationId" element={<MessagesPage />} />
            <Route path="/customer/requests" element={<CustomerRequestsPage />} />
            <Route path="/customer/requests/:id" element={<CustomerRequestDetailPage />} />
            <Route path="/customer/references" element={<CustomerReferencesPage />} />
          </Route>
          </Route>
        </Route>
        <Route element={<RoleGuard allowed={["provider"]} />}>
          <Route element={<WorkspaceGuard workspace="provider" />}><Route element={<Layout workspace="provider" />}>
            <Route path="/provider" element={<ProviderDashboardPage />} />
            <Route path="/provider/dashboard" element={<Navigate to="/provider" replace />} />
            <Route path="/provider/account" element={<ProfilePage workspace="provider" />} />
            <Route path="/provider/profile/edit" element={<Navigate to="/provider/account" replace />} />
            <Route path="/provider/bookings" element={<BookingsPage role="provider" />} />
            <Route path="/provider/bookings/:id" element={<BookingDetailPage role="provider" />} />
            <Route path="/provider/bookings/*" element={<BookingNotFound />} />
            <Route path="/provider/messages" element={<MessagesPage />} />
            <Route path="/provider/messages/:conversationId" element={<MessagesPage />} />
            <Route path="/provider/services" element={<Navigate to="/provider/account#services" replace />} />
            <Route path="/provider/services/new" element={<ProviderServiceFormPage />} />
            <Route path="/provider/services/:id/edit" element={<ProviderServiceFormPage />} />
            <Route path="/provider/availability" element={<Navigate to="/provider/account#availability" replace />} />
            <Route path="/provider/demand-forecast" element={<ProviderDemandForecastPage />} />
            <Route path="/provider/requests" element={<ProviderRequestsPage />} />
            <Route path="/provider/requests/:id" element={<ProviderRequestDetailPage />} />
          </Route>
          </Route>
        </Route>
        <Route element={<RoleGuard allowed={["admin"]} />}>
          <Route element={<Layout workspace="admin" />}>
            <Route path="/admin" element={<DashboardPage role="admin" />} />
            <Route path="/admin/customers" element={<AdminCustomersPage />} />
            <Route path="/admin/customers/:customerId" element={<AdminCustomerDetailPage />} />
            <Route path="/admin/providers" element={<AdminProvidersPage />} />
            <Route path="/admin/providers/:providerId" element={<AdminProviderDetailPage />} />
            <Route path="/admin/services" element={<AdminServicesPage />} />
            <Route path="/admin/services/:serviceId" element={<AdminServiceDetailPage />} />
            <Route path="/admin/provider-verifications" element={<LegacyVerificationList />} />
            <Route path="/admin/provider-verifications/:submissionId" element={<LegacyVerificationDetail />} />
            <Route path="/admin/credentials" element={<AdminCredentialsPage />} />
            <Route path="/admin/payments" element={<AdminPaymentsPage />} />
            <Route path="/admin/account" element={<AdminAccountPage />} />
            <Route path="/admin/*" element={<Navigate to="/admin" replace />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

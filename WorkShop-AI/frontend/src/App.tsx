import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { dashboardPath } from "./auth/role";
import { Layout } from "./components/Layout";
import { LoadingScreen } from "./components/LoadingScreen";
import { DashboardPage } from "./pages/DashboardPage";
import { ForbiddenPage } from "./pages/ForbiddenPage";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { OAuthCallbackPage } from "./pages/OAuthCallbackPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ProviderAvailabilityPage } from "./pages/ProviderAvailabilityPage";
import { ProviderDashboardPage } from "./pages/ProviderDashboardPage";
import { ProviderRegistrationPage } from "./pages/ProviderRegistrationPage";
import { ProviderServiceFormPage } from "./pages/ProviderServiceFormPage";
import { ProviderServicesPage } from "./pages/ProviderServicesPage";
import { PublicProviderProfilePage } from "./pages/PublicProviderProfilePage";
import { RegisterPage } from "./pages/RegisterPage";
import { SearchPage } from "./pages/SearchPage";
import { SearchResultsPage } from "./pages/SearchResultsPage";
import { CustomerRequestsPage } from "./pages/CustomerRequestsPage";
import { CustomerRequestDetailPage } from "./pages/CustomerRequestDetailPage";
import { ProviderRequestsPage } from "./pages/ProviderRequestsPage";
import { ProviderRequestDetailPage } from "./pages/ProviderRequestDetailPage";
import { ProtectedRoute } from "./routes/ProtectedRoute";
import { RoleGuard } from "./routes/RoleGuard";

function HomeRedirect() {
  const auth = useAuth();
  if (auth.isLoading) return <LoadingScreen />;
  return auth.user ? <Navigate to={dashboardPath(auth.user)} replace /> : <LandingPage />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/auth/callback" element={<OAuthCallbackPage />} />
      <Route path="/providers/:id" element={<PublicProviderProfilePage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/register/provider-profile" element={<ProviderRegistrationPage />} />
        <Route element={<Layout />}>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/dashboard" element={<HomeRedirect />} />
          <Route path="/forbidden" element={<ForbiddenPage />} />
          <Route element={<RoleGuard allowed={["customer"]} />}>
            <Route path="/customer/requests" element={<CustomerRequestsPage />} />
            <Route path="/customer/requests/:id" element={<CustomerRequestDetailPage />} />
            <Route path="/customer/*" element={<DashboardPage role="customer" />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/search/results" element={<SearchResultsPage />} />
          </Route>
          <Route element={<RoleGuard allowed={["provider"]} />}>
            <Route path="/provider" element={<ProviderDashboardPage />} />
            <Route path="/provider/dashboard" element={<ProviderDashboardPage />} />
            <Route path="/provider/profile/edit" element={<Navigate to="/profile" replace />} />
            <Route path="/provider/services" element={<ProviderServicesPage />} />
            <Route path="/provider/services/new" element={<ProviderServiceFormPage />} />
            <Route path="/provider/services/:id/edit" element={<ProviderServiceFormPage />} />
            <Route path="/provider/availability" element={<ProviderAvailabilityPage />} />
            <Route path="/provider/requests" element={<ProviderRequestsPage />} />
            <Route path="/provider/requests/:id" element={<ProviderRequestDetailPage />} />
          </Route>
          <Route element={<RoleGuard allowed={["admin"]} />}>
            <Route path="/admin/*" element={<DashboardPage role="admin" />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

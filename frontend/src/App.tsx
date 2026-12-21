import { PermissionOnboarding } from './pwa/PermissionOnboarding';
import { SuccessToastHost } from './components/ui/feedback';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { lazy, Suspense, useEffect } from 'react';
import LandingPage from './LandingPage';
import { PolicyPage } from './landing/Policies';

import {
  AccountLayout,
  AppEntry,
  AccountStatusPage,
  RequireAuth,
  RequireRole,
  SessionBoundary,
  UnauthorizedPage,
} from './auth/routes';
import type { Role } from './auth/contracts';
import { StartupScreen } from './auth/StartupScreen';
import { lifecycle } from './lib/lifecycle-diagnostics';

import './food/food.css';
import './volunteer/volunteer.css';
import './dashboard/dashboard.css';
import './dashboard/admin.css';

const GoogleOnboarding = lazy(() => import('./auth/GoogleOnboarding').then(module => ({ default: module.GoogleOnboarding })));
const AdminLogin = lazy(() => import('./auth/AdminLogin').then(module => ({ default: module.AdminLogin })));
const AccountSelectionPage = lazy(() => import('./auth/public-pages').then(module => ({ default: module.AccountSelectionPage })));
const LoginPage = lazy(() => import('./auth/public-pages').then(module => ({ default: module.LoginPage })));
const ForgotPasswordPage = lazy(() => import('./auth/ForgotPasswordPage').then(module => ({ default: module.ForgotPasswordPage })));
const RegistrationPage = lazy(() => import('./auth/public-pages').then(module => ({ default: module.RegistrationPage })));
const ChangePasswordPage = lazy(() => import('./auth/account-pages').then(module => ({ default: module.ChangePasswordPage })));
const EditProfilePage = lazy(() => import('./auth/account-pages').then(module => ({ default: module.EditProfilePage })));
const ProfilePage = lazy(() => import('./auth/account-pages').then(module => ({ default: module.ProfilePage })));
const PlaceholderPage = lazy(() => import('./dashboard/Pages').then(module => ({ default: module.PlaceholderPage })));
const AdminDashboard = lazy(() => import('./dashboard/AdminDashboard').then(module => ({ default: module.AdminDashboard })));
const AdminRecords = lazy(() => import('./dashboard/AdminRecords').then(module => ({ default: module.AdminRecords })));
const AdminRecordDetail = lazy(() => import('./dashboard/AdminRecords').then(module => ({ default: module.AdminRecordDetail })));
const AdminNotifications = lazy(() => import('./dashboard/AdminRecords').then(module => ({ default: module.AdminNotifications })));
const AdminUsers = lazy(() => import('./dashboard/AdminUsers').then(module => ({ default: module.AdminUsers })));
const DonationEditor = lazy(() => import('./food/DonationForm').then(module => ({ default: module.DonationEditor })));
const LotList = lazy(() => import('./food/Lists').then(module => ({ default: module.LotList })));
const Requests = lazy(() => import('./food/Lists').then(module => ({ default: module.Requests })));
const Requirements = lazy(() => import('./food/Requirements').then(module => ({ default: module.Requirements })));
const DonationDetails = lazy(() => import('./food/Details').then(module => ({ default: module.DonationDetails })));
const RequestDetails = lazy(() => import('./food/Details').then(module => ({ default: module.RequestDetails })));
const FoodDashboard = lazy(() => import('./food/Dashboard').then(module => ({ default: module.FoodDashboard })));
const History = lazy(() => import('./volunteer/Board').then(module => ({ default: module.History })));
const Tasks = lazy(() => import('./volunteer/Board').then(module => ({ default: module.Tasks })));
const VolunteerDashboard = lazy(() => import('./volunteer/Board').then(module => ({ default: module.VolunteerDashboard })));
const ActivePage = lazy(() => import('./volunteer/Delivery').then(module => ({ default: module.ActivePage })));
const HistoryPage = lazy(() => import('./volunteer/Delivery').then(module => ({ default: module.HistoryPage })));
const ParticipantDeliveries = lazy(() => import('./deliveries/Participant').then(module => ({ default: module.ParticipantDeliveries })));
const ParticipantDetail = lazy(() => import('./deliveries/Participant').then(module => ({ default: module.ParticipantDetail })));
const Registry = lazy(() => import('./deliveries/Registry').then(module => ({ default: module.Registry })));
const DeviceDetail = lazy(() => import('./deliveries/Registry').then(module => ({ default: module.DeviceDetail })));

function RouteFocus() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = `${pathname.split('/').filter(Boolean).join(' \u00b7 ') || 'Welcome'} | FoodGuard`;
    const heading = document.querySelector('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [pathname]);
  return null;
}
export default function App() {
  useEffect(() => {
    lifecycle('app-mounted');
    return () => lifecycle('app-unmounted');
  }, []);
  return (
    <SessionBoundary>
      <RouteFocus />
      <SuccessToastHost />
      <PermissionOnboarding />
      <Suspense fallback={<StartupScreen diagnosticReason="route-suspense" message="Opening FoodGuard..." />}>
      <Routes>
        <Route path="/app" element={<AppEntry />} />
        <Route path="/" element={<LandingPage />} />
        <Route path="/privacy" element={<PolicyPage kind="privacy" />} />
        <Route path="/terms" element={<PolicyPage kind="terms" />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/register" element={<AccountSelectionPage />} />
        <Route path="/register/:role" element={<RegistrationPage />} />
        <Route path="/register/google" element={<GoogleOnboarding />} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AccountLayout />}>
            <Route path="/account/status" element={<AccountStatusPage />} />
            <Route path="/account/profile" element={<ProfilePage />} />
            <Route path="/account/profile/edit" element={<EditProfilePage />} />
            <Route path="/account/password" element={<ChangePasswordPage />} />
            {(['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER'] as const).map(
              (role: Role) => (
                <Route key={role} element={<RequireRole role={role} />}>
                  <Route
                    path={`/${role.toLowerCase()}/dashboard`}
                    element={
                      role === 'DONOR' || role === 'ORPHANAGE' ? (
                        <FoodDashboard
                          role={role === 'DONOR' ? 'donor' : 'orphanage'}
                        />
                      ) : role === 'VOLUNTEER' ? (
                        <VolunteerDashboard />
                      ) : (
                        <AdminDashboard />
                      )
                    }
                  />
                  {role === 'DONOR' && (
                    <>
                      <Route
                        path="/donor/deliveries"
                        element={<ParticipantDeliveries role="donor" />}
                      />
                      <Route
                        path="/donor/deliveries/:id"
                        element={<ParticipantDetail role="donor" />}
                      />
                      <Route
                        path="/donor/create-donation"
                        element={<DonationEditor />}
                      />
                      <Route
                        path="/donor/donations"
                        element={<LotList role="donor" />}
                      />
                      <Route
                        path="/donor/history"
                        element={<LotList role="donor" history />}
                      />
                      <Route
                        path="/donor/donations/:id"
                        element={<DonationDetails role="donor" />}
                      />
                      <Route
                        path="/donor/donations/:id/edit"
                        element={<DonationEditor />}
                      />
                      <Route
                        path="/donor/requests"
                        element={import.meta.env.VITE_FOOD_REQUIREMENTS_ENABLED === 'true' ? <Requirements role="donor" /> : <Requests role="donor" />}
                      />
                      <Route
                        path="/donor/requests/:id"
                        element={<RequestDetails role="donor" />}
                      />
                      <Route
                        path="/donor/settings"
                        element={<ProfilePage />}
                      />
                    </>
                  )}
                  {role === 'VOLUNTEER' && (
                    <>
                      <Route path="/volunteer/tasks" element={<Tasks />} />
                      <Route
                        path="/volunteer/delivery"
                        element={<ActivePage />}
                      />
                      <Route
                        path="/volunteer/monitoring"
                        element={<ActivePage device />}
                      />
                      <Route path="/volunteer/history" element={<History />} />
                      <Route
                        path="/volunteer/history/:id"
                        element={<HistoryPage />}
                      />
                    </>
                  )}
                  {role === 'ORPHANAGE' && (
                    <>
                      <Route
                        path="/orphanage/deliveries"
                        element={<ParticipantDeliveries role="orphanage" />}
                      />
                      <Route
                        path="/orphanage/deliveries/:id"
                        element={<ParticipantDetail role="orphanage" />}
                      />
                      <Route
                        path="/orphanage/nearby"
                        element={<LotList role="orphanage" />}
                      />
                      <Route
                        path="/orphanage/donations/:id"
                        element={<DonationDetails role="orphanage" />}
                      />
                      <Route
                        path="/orphanage/requests"
                        element={import.meta.env.VITE_FOOD_REQUIREMENTS_ENABLED === 'true' ? <Requirements role="orphanage" /> : <Requests role="orphanage" />}
                      />
                      <Route
                        path="/orphanage/requests/:id"
                        element={<RequestDetails role="orphanage" />}
                      />
                      <Route
                        path="/orphanage/allocated"
                        element={<Requests role="orphanage" mode="allocated" />}
                      />
                      <Route
                        path="/orphanage/received"
                        element={<Navigate to="/orphanage/history" replace />}
                      />
                      <Route
                        path="/orphanage/history"
                        element={<Requests role="orphanage" mode="history" />}
                      />
                    </>
                  )}
                  {role === 'ADMIN' && (
                    <>
                      <Route path="/admin/donations" element={<AdminRecords kind="donations" />} />
                      <Route path="/admin/donations/:id" element={<AdminRecordDetail kind="donations" />} />
                      <Route path="/admin/requests" element={<AdminRecords kind="requests" />} />
                      <Route path="/admin/deliveries" element={<AdminRecords kind="deliveries" />} />
                      <Route path="/admin/deliveries/:id" element={<AdminRecordDetail kind="deliveries" />} />
                      <Route path="/admin/users/:id" element={<AdminRecordDetail kind="users" />} />
                      <Route path="/admin/volunteers" element={<AdminUsers volunteers />} />
                      <Route path="/admin/notifications" element={<AdminNotifications />} />
                      <Route path="/admin/settings" element={<ProfilePage />} />
                      <Route path="/admin/devices" element={<Registry />} />
                      <Route
                        path="/admin/devices/:id"
                        element={<DeviceDetail />}
                      />
                    </>
                  )}
                  <Route
                    path={`/${role.toLowerCase()}/:section`}
                    element={<PlaceholderPage role={role} />}
                  />
                </Route>
              ),
            )}
          </Route>
        </Route>
        <Route
          path="*"
          element={
            <main className="session-screen">
              <h1>Page not found</h1>
              <Link to="/">Return to FoodGuard</Link>
            </main>
          }
        />
      </Routes>
      </Suspense>
    </SessionBoundary>
  );
}


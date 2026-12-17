import { PermissionOnboarding } from './pwa/PermissionOnboarding';
import { SuccessToastHost } from './components/ui/feedback';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import LandingPage from './LandingPage';
import { PolicyPage } from './landing/Policies';
import { GoogleOnboarding } from './auth/GoogleOnboarding';
import { AdminLogin } from './auth/AdminLogin';
import {
  AccountSelectionPage,
  LoginPage,
  RegistrationPage,
} from './auth/public-pages';
import {
  ChangePasswordPage,
  EditProfilePage,
  ProfilePage,
} from './auth/account-pages';
import {
  AccountLayout,
  AccountStatusPage,
  RequireAuth,
  RequireRole,
  SessionBoundary,
  UnauthorizedPage,
} from './auth/routes';
import type { Role } from './auth/contracts';
import { PlaceholderPage } from './dashboard/Pages';
import { AdminDashboard } from './dashboard/AdminDashboard';
import { AdminRecords, AdminRecordDetail, AdminNotifications } from './dashboard/AdminRecords';
import { AdminUsers } from './dashboard/AdminUsers';
import { DonationEditor } from './food/DonationForm';
import { LotList, Requests } from './food/Lists';
import { DonationDetails, RequestDetails } from './food/Details';
import { FoodDashboard } from './food/Dashboard';
import { History, Tasks, VolunteerDashboard } from './volunteer/Board';
import { ActivePage, HistoryPage } from './volunteer/Delivery';
import {
  ParticipantDeliveries,
  ParticipantDetail,
} from './deliveries/Participant';
import { Registry, DeviceDetail } from './deliveries/Registry';
import './food/food.css';
import './volunteer/volunteer.css';
import './dashboard/dashboard.css';
import './dashboard/admin.css';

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
  return (
    <SessionBoundary>
      <RouteFocus />
      <SuccessToastHost />
      <PermissionOnboarding />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/privacy" element={<PolicyPage kind="privacy" />} />
        <Route path="/terms" element={<PolicyPage kind="terms" />} />
        <Route path="/login" element={<LoginPage />} />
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
                        element={<Requests role="donor" />}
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
                        element={<Requests role="orphanage" />}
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
                        element={
                          <ParticipantDeliveries role="orphanage" received />
                        }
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
    </SessionBoundary>
  );
}


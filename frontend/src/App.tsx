import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import LandingPage from './LandingPage';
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
import { DashboardPage, PlaceholderPage } from './dashboard/Pages';

function RouteFocus() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = `${pathname.split('/').filter(Boolean).join(' · ') || 'Welcome'} | FoodGuard`;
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
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<AccountSelectionPage />} />
        <Route path="/register/:role" element={<RegistrationPage />} />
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
                    element={<DashboardPage role={role} />}
                  />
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

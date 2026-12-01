import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { ROLES } from '@shared/roles.js';
import { AuthProvider, RequireAuth, useAuth } from './auth.jsx';
import HomeRedirect from './pages/HomeRedirect.jsx';
import InboxPage from './pages/InboxPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NewTripPage from './pages/NewTripPage.jsx';
import RatesPage from './pages/RatesPage.jsx';
import ReportPage from './pages/ReportPage.jsx';
import TripsPage from './pages/TripsPage.jsx';

function RequireRole({ role, children }) {
  const { user } = useAuth();
  if (user.role !== role) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function Shell() {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-6 py-4">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <Link to="/" className="text-xl font-semibold tracking-tight">
            Трекер командировочных расходов
          </Link>
          {user ? (
            <div className="flex flex-wrap items-center gap-4 text-sm">
              {user.role === ROLES.ACCOUNTANT ? (
                <>
                  <Link to="/inbox" className="text-slate-700 hover:text-slate-900">
                    Отчёты
                  </Link>
                  <Link to="/rates" className="text-slate-700 hover:text-slate-900">
                    Курсы
                  </Link>
                </>
              ) : (
                <Link to="/trips" className="text-slate-700 hover:text-slate-900">
                  Командировки
                </Link>
              )}
              <span className="text-slate-600">
                {user.fullName} ({user.role === ROLES.ACCOUNTANT ? 'бухгалтер' : 'сотрудник'})
              </span>
              <button
                type="button"
                onClick={() => logout()}
                className="rounded border border-slate-300 px-3 py-1.5 hover:bg-slate-50"
              >
                Выйти
              </button>
            </div>
          ) : null}
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-10">
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <HomeRedirect />
              </RequireAuth>
            }
          />
          <Route
            path="/trips"
            element={
              <RequireAuth>
                <RequireRole role={ROLES.EMPLOYEE}>
                  <TripsPage />
                </RequireRole>
              </RequireAuth>
            }
          />
          <Route
            path="/trips/new"
            element={
              <RequireAuth>
                <RequireRole role={ROLES.EMPLOYEE}>
                  <NewTripPage />
                </RequireRole>
              </RequireAuth>
            }
          />
          <Route
            path="/inbox"
            element={
              <RequireAuth>
                <RequireRole role={ROLES.ACCOUNTANT}>
                  <InboxPage />
                </RequireRole>
              </RequireAuth>
            }
          />
          <Route
            path="/rates"
            element={
              <RequireAuth>
                <RequireRole role={ROLES.ACCOUNTANT}>
                  <RatesPage />
                </RequireRole>
              </RequireAuth>
            }
          />
          <Route
            path="/reports/:reportId"
            element={
              <RequireAuth>
                <ReportPage />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}

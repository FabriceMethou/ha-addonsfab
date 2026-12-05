// Main App Component with Routing
import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastContextProvider } from './contexts/ToastContext';
import { AppearanceProvider, useAppearance } from './contexts/AppearanceContext';

// Eager imports — needed immediately
import LoginPage from './pages/LoginPage';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import NotFoundPage from './pages/NotFoundPage';

// Lazy-loaded pages — each becomes its own chunk
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const DashboardNewPage = lazy(() => import('./pages/DashboardNewPage'));
const TransactionsPage = lazy(() => import('./pages/TransactionsPage'));
const AccountsPage = lazy(() => import('./pages/AccountsPage'));
const CategoriesPage = lazy(() => import('./pages/CategoriesPage'));
const RecipientsPage = lazy(() => import('./pages/RecipientsPage'));
const DebtsPage = lazy(() => import('./pages/DebtsPage'));
const InvestmentsPage = lazy(() => import('./pages/InvestmentsPage'));
const PlanningPage = lazy(() => import('./pages/PlanningPage'));
const WorkHoursPage = lazy(() => import('./pages/WorkHoursPage'));
const BackupPage = lazy(() => import('./pages/BackupPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const SecurityPage = lazy(() => import('./pages/SecurityPage'));
const ReconcilePage = lazy(() => import('./pages/ReconcilePage'));
const PhonePaymentsPage = lazy(() => import('./pages/PhonePaymentsPage'));

// Page loading fallback
const PageLoader = () => (
  <div className="flex items-center justify-center h-full min-h-[200px]">
    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
  </div>
);

// Create React Query client
const queryClient: QueryClient = new QueryClient({
  // After any change (a line added, edited, imported...), the bell asks again,
  // which runs the budget check: an alert shows up straight away.
  mutationCache: new MutationCache({
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 2 * 60 * 1000,  // 2 min — data considered fresh, prevents refetch on navigation
      gcTime: 10 * 60 * 1000,    // 10 min — unused cache kept in memory
    },
  },
});

// Protected Route Component
const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAuthenticated, loading, mustChangePassword } = useAuth();
  const location = useLocation();

  if (loading) {
    return <div>Loading...</div>;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // The backend flags accounts that still owe a password change — a fresh
  // install's admin, or anyone an admin has just reset. Security is the only
  // page reachable until it is done.
  if (mustChangePassword && location.pathname !== '/security') {
    return <Navigate to="/security" replace />;
  }

  return <>{children}</>;
};

/** The new look's version of a page for someone who chose it, else the classic one. */
const ByLook = ({ classic, fresh }: { classic: React.ReactNode; fresh: React.ReactNode }) => {
  const { isNew } = useAppearance();
  return <>{isNew ? fresh : classic}</>;
};

function AppRoutes() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>
        <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route index element={<ByLook classic={<DashboardPage />} fresh={<DashboardNewPage />} />} />
          <Route path="transactions" element={<TransactionsPage />} />
          <Route path="accounts" element={<AccountsPage />} />
          <Route path="categories" element={<CategoriesPage />} />
          <Route path="recipients" element={<RecipientsPage />} />
          <Route path="envelopes" element={<PlanningPage />} />
          <Route path="debts" element={<DebtsPage />} />
          <Route path="investments" element={<InvestmentsPage />} />
          <Route path="budgets" element={<PlanningPage />} />
          <Route path="work-hours" element={<WorkHoursPage />} />
          <Route path="backup" element={<BackupPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="reconcile" element={<ReconcilePage />} />
          <Route path="phone-payments" element={<PhonePaymentsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="security" element={<SecurityPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Router>
        <AuthProvider>
          <AppearanceProvider>
            <ToastContextProvider>
              <AppRoutes />
            </ToastContextProvider>
          </AppearanceProvider>
        </AuthProvider>
      </Router>
    </QueryClientProvider>
  );
}

export default App;

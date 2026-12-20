import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SplashOverlay } from './components/auth/SplashOverlay';
import { AppShell } from './components/layout/AppShell';
import { ToastProvider } from './components/ui/ToastProvider';
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from './pages/AuthPages';
import { HomePage } from './pages/HomePage';
import { connectWebSocket, disconnectWebSocket } from './lib/socket';
import { useAuthStore } from './store/authStore';

const DiscoverPage = lazy(() =>
  import('./pages/DiscoverPage').then((m) => ({ default: m.DiscoverPage })),
);
const FriendsPage = lazy(() =>
  import('./pages/FriendsPage').then((m) => ({ default: m.FriendsPage })),
);
const HistoryPage = lazy(() =>
  import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })),
);
const LibraryPage = lazy(() =>
  import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })),
);
const MessagesPage = lazy(() =>
  import('./pages/MessagesPage').then((m) => ({ default: m.MessagesPage })),
);
const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const RoomsPage = lazy(() =>
  import('./pages/RoomsPage').then((m) => ({ default: m.RoomsPage })),
);
const SectionPlaceholderPage = lazy(() =>
  import('./pages/SectionPlaceholderPage').then((m) => ({ default: m.SectionPlaceholderPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const WatchPage = lazy(() =>
  import('./pages/WatchPage').then((m) => ({ default: m.WatchPage })),
);

function RouteSkeletonFallback() {
  return (
    <div className="space-y-4 p-6">
      <div className="h-8 w-48 animate-pulse rounded-xl bg-[#1C2033]" />
      <div className="h-44 w-full animate-pulse rounded-2xl bg-[#131625]" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-36 animate-pulse rounded-2xl bg-[#131625]" />
        <div className="h-36 animate-pulse rounded-2xl bg-[#131625]" />
        <div className="h-36 animate-pulse rounded-2xl bg-[#131625]" />
      </div>
    </div>
  );
}

const queryClient = new QueryClient();

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteSkeletonFallback />}>
      <Routes>
      <Route path="/onboarding" element={<OnboardingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      <Route
        path="/"
        element={
          <AppShell>
            <HomePage />
          </AppShell>
        }
      />
      <Route
        path="/discover"
        element={
          <AppShell>
            <DiscoverPage />
          </AppShell>
        }
      />
      <Route
        path="/library"
        element={
          <AppShell>
            <LibraryPage />
          </AppShell>
        }
      />
      <Route
        path="/watch/:id"
        element={
          <AppShell>
            <WatchPage />
          </AppShell>
        }
      />
      <Route
        path="/rooms"
        element={
          <AppShell>
            <RoomsPage />
          </AppShell>
        }
      />
      <Route
        path="/rooms/:roomId"
        element={
          <AppShell>
            <RoomsPage />
          </AppShell>
        }
      />
      <Route
        path="/friends"
        element={
          <AppShell>
            <FriendsPage />
          </AppShell>
        }
      />
      <Route
        path="/messages"
        element={
          <AppShell>
            <MessagesPage />
          </AppShell>
        }
      />
      <Route
        path="/history"
        element={
          <AppShell>
            <HistoryPage />
          </AppShell>
        }
      />
      <Route
        path="/downloads"
        element={
          <AppShell>
            <SectionPlaceholderPage section="downloads" />
          </AppShell>
        }
      />
      <Route
        path="/profile"
        element={
          <AppShell>
            <ProfilePage />
          </AppShell>
        }
      />
      <Route
        path="/settings"
        element={
          <AppShell>
            <SettingsPage />
          </AppShell>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export function App() {
  const bootstrap = useAuthStore((s) => s.bootstrap);
  const user = useAuthStore((s) => s.user);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (user) {
      void connectWebSocket();
    } else {
      disconnectWebSocket();
    }
  }, [user]);

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <SplashOverlay />
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

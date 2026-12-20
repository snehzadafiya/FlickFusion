import { create } from 'zustand';
import type { AuthUserDto, HealthStatusDto, PresenceStatus } from '@flickfusion/shared-types';
import { apiClient, registerSessionExpiredHandler } from '../lib/api';

interface AuthState {
  user: AuthUserDto | null;
  sessionId: string | null;
  isBootstrapping: boolean;
  health: HealthStatusDto | null;
  bootstrap: () => Promise<void>;
  setAuthUser: (user: AuthUserDto, sessionId?: string | null) => void;
  updatePresenceLocal: (status: PresenceStatus) => void;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  clearAuth: () => void;
  refreshHealth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => {
  registerSessionExpiredHandler(() => {
    set({ user: null, sessionId: null });
  });

  return {
    user: null,
    sessionId: null,
    isBootstrapping: true,
    health: null,

    bootstrap: async () => {
      set({ isBootstrapping: true });
      try {
        const healthPromise = apiClient.health.check().catch(() => null);
        const token = await apiClient.refreshAccessToken();
        if (token) {
          const me = await apiClient.auth.me();
          const health = await healthPromise;
          set({
            user: me.user,
            sessionId: me.sessionId,
            health,
            isBootstrapping: false,
          });
          return;
        }
        const health = await healthPromise;
        set({ user: null, sessionId: null, health, isBootstrapping: false });
      } catch {
        set({ user: null, sessionId: null, isBootstrapping: false });
      }
    },

    setAuthUser: (user, sessionId = null) => {
      set((prev) => ({
        user,
        sessionId: sessionId ?? prev.sessionId,
      }));
    },

    updatePresenceLocal: (presenceStatus) => {
      set((prev) =>
        prev.user
          ? {
              user: {
                ...prev.user,
                profile: {
                  ...prev.user.profile,
                  presenceStatus,
                },
              },
            }
          : prev,
      );
    },

    logout: async () => {
      await apiClient.auth.logout();
      set({ user: null, sessionId: null });
    },

    logoutAll: async () => {
      await apiClient.auth.logoutAll();
      set({ user: null, sessionId: null });
    },

    clearAuth: () => {
      set({ user: null, sessionId: null });
    },

    refreshHealth: async () => {
      try {
        const health = await apiClient.health.check();
        set({ health });
      } catch {
        // Keep current state when offline
      }
    },
  };
});

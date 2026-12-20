import { create } from 'zustand';
import type { AuthUserDto, PresenceStatus } from '@flickfusion/shared-types';
import { mobileApiClient, registerMobileSessionExpired } from '../lib/api';

interface MobileAuthState {
  user: AuthUserDto | null;
  sessionId: string | null;
  isBootstrapping: boolean;
  bootstrap: () => Promise<void>;
  setAuthUser: (user: AuthUserDto, sessionId?: string | null) => void;
  updatePresenceLocal: (status: PresenceStatus) => void;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

export const useMobileAuthStore = create<MobileAuthState>((set) => {
  registerMobileSessionExpired(() => {
    set({ user: null, sessionId: null });
  });

  return {
    user: null,
    sessionId: null,
    isBootstrapping: true,

    bootstrap: async () => {
      set({ isBootstrapping: true });
      try {
        const refreshed = await mobileApiClient.refreshAccessToken();
        if (refreshed) {
          const me = await mobileApiClient.auth.me();
          set({ user: me.user, sessionId: me.sessionId, isBootstrapping: false });
          return;
        }
        set({ user: null, sessionId: null, isBootstrapping: false });
      } catch {
        set({ user: null, sessionId: null, isBootstrapping: false });
      }
    },

    setAuthUser: (user, sessionId = null) =>
      set((prev) => ({ user, sessionId: sessionId ?? prev.sessionId })),

    updatePresenceLocal: (presenceStatus) =>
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
      ),

    logout: async () => {
      await mobileApiClient.auth.logout();
      set({ user: null, sessionId: null });
    },

    logoutAll: async () => {
      await mobileApiClient.auth.logoutAll();
      set({ user: null, sessionId: null });
    },
  };
});

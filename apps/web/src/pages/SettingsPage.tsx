import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Download,
  Laptop,
  LogOut,
  Shield,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import type { ProfileVisibility, SessionDeviceDto, UserPreferenceDto } from '@flickfusion/shared-types';
import { ModerationAppealsSection } from '../components/settings/ModerationAppealsSection';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/toastContext';
import { apiClient } from '../lib/api';
import { useAuthStore } from '../store/authStore';

export function SettingsPage() {
  const { user, setAuthUser, logoutAll, clearAuth } = useAuthStore();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [prefs, setPrefs] = useState<UserPreferenceDto | null>(user?.preferences ?? null);
  const [sessions, setSessions] = useState<SessionDeviceDto[]>([]);
  const [loading, setLoading] = useState(Boolean(user));
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([apiClient.settings.get(), apiClient.devices.list()])
      .then(([settingsRes, devicesRes]) => {
        if (!active) return;
        setPrefs(settingsRes.preferences);
        setSessions(devicesRes.sessions);
      })
      .catch(() => {
        if (active) {
          showToast({ title: 'Could not load settings', variant: 'error' });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, showToast]);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl p-6 md:p-10">
        <div className="ff-glass rounded-2xl p-8 text-center">
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">Account & Privacy Settings</h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Sign in to manage privacy visibility, active device sessions, and personal data export.
          </p>
          <Link
            to="/login"
            className="mt-5 inline-block rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  const updatePref = async (patch: Partial<UserPreferenceDto>) => {
    try {
      const res = await apiClient.settings.update(patch);
      setPrefs(res.preferences);
      setAuthUser({ ...user, preferences: res.preferences });
      showToast({ title: 'Preference updated', variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Update failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Unable to save setting',
        variant: 'error',
      });
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await apiClient.devices.revoke(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      showToast({ title: 'Device session revoked', variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Revoke failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Could not revoke session',
        variant: 'error',
      });
    }
  };

  const handleLogoutAll = async () => {
    await logoutAll();
    showToast({ title: 'All sessions signed out', variant: 'info' });
    navigate('/login');
  };

  const handleExportData = async () => {
    try {
      const payload = await apiClient.users.exportMyData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `flickfusion-data-${user.username}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      showToast({ title: 'Personal data exported', variant: 'success' });
    } catch {
      showToast({ title: 'Export failed', variant: 'error' });
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleteConfirm !== 'DELETE') {
      showToast({ title: 'Type DELETE to confirm', variant: 'error' });
      return;
    }

    setDeleting(true);
    try {
      await apiClient.users.deleteAccount({
        confirmationText: 'DELETE',
        ...(user.hasPassword ? { password: deletePassword } : {}),
      });
      clearAuth();
      showToast({ title: 'Account permanently deleted', variant: 'info' });
      navigate('/onboarding');
    } catch (err) {
      showToast({
        title: 'Deletion failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Verify your password',
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">Settings & Security</h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Control privacy visibility, connected device sessions, and account data.
        </p>
      </div>

      {/* Privacy & Preferences */}
      <section className="ff-glass space-y-5 rounded-3xl p-6">
        <div className="flex items-center gap-2.5">
          <Shield className="h-5 w-5 text-[#8B5CF6]" />
          <h2 className="font-display text-lg font-bold text-[#F8FAFC]">Privacy & Playback</h2>
        </div>

        {loading || !prefs ? (
          <Skeleton className="h-36 w-full" />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#1C2033] p-4">
              <div>
                <p className="text-sm font-semibold text-[#F8FAFC]">Profile Visibility</p>
                <p className="text-xs text-[#94A3B8]">Choose who can view your bio and status</p>
              </div>
              <select
                value={prefs.profileVisibility}
                onChange={(e) =>
                  void updatePref({ profileVisibility: e.target.value as ProfileVisibility })
                }
                className="rounded-xl bg-[#131625] px-3 py-2 text-xs font-medium text-[#F8FAFC] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
              >
                <option value="PUBLIC">Public</option>
                <option value="FRIENDS_ONLY">Friends Only</option>
                <option value="PRIVATE">Private</option>
              </select>
            </div>

            {(
              [
                ['showOnlineStatus', 'Show Online Status', 'Let friends see when you are active'],
                ['showWatchHistory', 'Share Watch History', 'Allow friends to see your recent watches'],
                ['allowFriendRequests', 'Allow Friend Requests', 'Receive friend requests from search'],
                ['pushNotifications', 'Push Notifications', 'Receive watch party and message alerts'],
                ['autoplayNext', 'Autoplay Next Video', 'Continue automatically in playlists'],
              ] as const
            ).map(([key, label, desc]) => (
              <label
                key={key}
                className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl bg-[#1C2033] p-4"
              >
                <div>
                  <p className="text-sm font-semibold text-[#F8FAFC]">{label}</p>
                  <p className="text-xs text-[#94A3B8]">{desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs[key]}
                  onChange={(e) => void updatePref({ [key]: e.target.checked })}
                  className="h-4 w-4 accent-[#8B5CF6]"
                />
              </label>
            ))}
          </div>
        )}
      </section>

      {/* Active Sessions & Devices */}
      <section className="ff-glass space-y-4 rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#F8FAFC]">
              Active Sessions & Devices
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Revoking a session invalidates both its refresh and access tokens immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogoutAll()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#EF4444]/15 px-3.5 py-2 text-xs font-semibold text-[#FCA5A5] ring-1 ring-[#EF4444]/30 hover:bg-[#EF4444]/25"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out All Devices</span>
          </button>
        </div>

        {loading ? (
          <Skeleton className="h-28 w-full" />
        ) : sessions.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">No active sessions found.</p>
        ) : (
          <div className="space-y-3">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#1C2033] p-4"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#131625] text-[#A855F7]">
                    {session.platform === 'ANDROID' || session.platform === 'IOS' ? (
                      <Smartphone className="h-5 w-5" />
                    ) : (
                      <Laptop className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-[#F8FAFC]">{session.deviceName}</p>
                      {session.isCurrent && (
                        <span className="rounded-full bg-[#22C55E]/15 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]">
                          Current Session
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#94A3B8]">
                      {session.platform} · Last active{' '}
                      {new Date(session.lastActiveAt).toLocaleString()}
                    </p>
                  </div>
                </div>

                {!session.isCurrent && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSession(session.id)}
                    className="rounded-xl bg-[#131625] px-3 py-1.5 text-xs font-semibold text-[#FCA5A5] ring-1 ring-white/10 hover:ring-[#EF4444]"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Safety Reports & Appeals */}
      <ModerationAppealsSection />

      {/* Personal Data Export & Danger Zone */}
      <section className="ff-glass space-y-5 rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-[#F8FAFC]">Personal Data Export</h2>
            <p className="text-xs text-[#94A3B8]">
              Download a JSON copy of your profile, settings, sessions, and history.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleExportData()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1C2033] px-4 py-2 text-xs font-semibold text-[#F8FAFC] ring-1 ring-white/10 hover:ring-[#8B5CF6]"
          >
            <Download className="h-4 w-4" />
            <span>Export JSON</span>
          </button>
        </div>

        <form onSubmit={handleDeleteAccount} className="space-y-3">
          <div className="flex items-center gap-2 text-[#EF4444]">
            <Trash2 className="h-4 w-4" />
            <h3 className="text-sm font-bold">Danger Zone — Delete Account</h3>
          </div>
          <p className="text-xs text-[#94A3B8]">
            This permanently removes your account, sessions, and profile. Type{' '}
            <code className="text-[#F8FAFC]">DELETE</code> to confirm.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {user.hasPassword && (
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Confirm password"
                className="rounded-xl bg-[#1C2033] px-3.5 py-2 text-xs text-[#F8FAFC] outline-none ring-1 ring-white/10"
                required
              />
            )}
            <input
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="Type DELETE"
              className="rounded-xl bg-[#1C2033] px-3.5 py-2 text-xs text-[#F8FAFC] outline-none ring-1 ring-white/10"
              required
            />
          </div>
          <button
            type="submit"
            disabled={deleting}
            className="rounded-xl bg-[#EF4444] px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-600 disabled:opacity-60"
          >
            {deleting ? 'Deleting Account...' : 'Delete My Account'}
          </button>
        </form>
      </section>
    </div>
  );
}

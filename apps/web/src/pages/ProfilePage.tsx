import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Check, Shield, UserCheck } from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import type { PresenceStatus } from '@flickfusion/shared-types';
import { updateProfileSchema } from '@flickfusion/validation';
import { PresenceBadge } from '../components/ui/PresenceBadge';
import { useToast } from '../components/ui/toastContext';
import { apiClient, resolveAvatarUrl } from '../lib/api';
import { useAuthStore } from '../store/authStore';

export function ProfilePage() {
  const { user, setAuthUser, updatePresenceLocal } = useAuthStore();
  const { showToast } = useToast();

  const [displayName, setDisplayName] = useState(user?.profile.displayName ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [bio, setBio] = useState(user?.profile.bio ?? '');
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl p-6 md:p-10">
        <div className="ff-glass rounded-2xl p-8 text-center">
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">Your FlickFusion Profile</h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Sign in to customize your username, biography, avatar, and online status.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              to="/login"
              className="rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2.5 text-sm font-semibold text-white"
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className="rounded-xl bg-[#1C2033] px-5 py-2.5 text-sm font-semibold text-[#F8FAFC] ring-1 ring-white/10"
            >
              Create Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const avatarSrc = resolveAvatarUrl(user.profile.avatarUrl);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = updateProfileSchema.safeParse({
      displayName,
      username,
      bio: bio.trim() ? bio.trim() : null,
    });
    if (!parsed.success) {
      showToast({
        title: 'Validation error',
        description: parsed.error.issues[0]?.message,
        variant: 'error',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await apiClient.users.updateMyProfile(parsed.data);
      setAuthUser(res.user);
      showToast({ title: 'Profile saved', variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Failed to update profile',
        description: err instanceof FlickFusionApiError ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('avatar', file);

    setUploadingAvatar(true);
    try {
      const res = await apiClient.users.uploadAvatar(formData);
      setAuthUser({
        ...user,
        profile: res.profile,
      });
      showToast({ title: 'Profile picture updated', variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Avatar upload failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Use JPEG, PNG, or WebP under 5 MB',
        variant: 'error',
      });
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleStatusChange = async (status: PresenceStatus) => {
    try {
      const res = await apiClient.users.updateStatus({ presenceStatus: status });
      updatePresenceLocal(res.profile.presenceStatus);
      showToast({ title: 'Presence updated', variant: 'success' });
    } catch {
      showToast({ title: 'Could not update presence', variant: 'error' });
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
      <div className="ff-glass rounded-3xl p-6 sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="relative h-24 w-24 shrink-0">
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={user.profile.displayName}
                className="h-24 w-24 rounded-full object-cover ring-2 ring-[#8B5CF6]/60"
              />
            ) : (
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] font-display text-3xl font-bold text-white">
                {user.profile.displayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <label
              htmlFor="avatar-upload"
              className="absolute bottom-0 right-0 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#1C2033] text-[#F8FAFC] ring-2 ring-[#0B0D17] transition hover:bg-[#8B5CF6]"
              title="Upload profile picture"
            >
              <Camera className="h-4 w-4" />
              <input
                id="avatar-upload"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handleAvatarChange(e)}
                disabled={uploadingAvatar}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">
                {user.profile.displayName}
              </h1>
              <span className="rounded-full bg-[#1C2033] px-2.5 py-0.5 text-xs font-medium text-[#94A3B8]">
                @{user.username}
              </span>
              {user.emailVerified && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#22C55E]/15 px-2.5 py-0.5 text-xs font-semibold text-[#22C55E]">
                  <UserCheck className="h-3 w-3" />
                  Verified
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-[#94A3B8]">{user.email}</p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <PresenceBadge status={user.profile.presenceStatus} />
              <select
                aria-label="Change presence status"
                value={user.profile.presenceStatus}
                onChange={(e) => void handleStatusChange(e.target.value as PresenceStatus)}
                className="rounded-xl bg-[#1C2033] px-3 py-1.5 text-xs text-[#F8FAFC] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
              >
                <option value="ONLINE">Online</option>
                <option value="AWAY">Away</option>
                <option value="DO_NOT_DISTURB">Do Not Disturb</option>
                <option value="OFFLINE">Appear Offline</option>
              </select>
              <Link
                to="/settings"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A855F7] hover:underline"
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Privacy & Devices</span>
              </Link>
            </div>
          </div>
        </div>
      </div>

      <form onSubmit={handleSaveProfile} className="ff-glass space-y-5 rounded-3xl p-6 sm:p-8">
        <h2 className="font-display text-lg font-bold text-[#F8FAFC]">Edit Profile Details</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prof-display" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
              Display Name
            </label>
            <input
              id="prof-display"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 text-sm text-[#F8FAFC] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
              required
            />
          </div>

          <div>
            <label htmlFor="prof-username" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
              Username
            </label>
            <input
              id="prof-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 text-sm text-[#F8FAFC] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
              required
            />
          </div>
        </div>

        <div>
          <label htmlFor="prof-bio" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
            Biography ({bio.length}/300)
          </label>
          <textarea
            id="prof-bio"
            rows={3}
            maxLength={300}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Share your favorite genres or watch party schedule..."
            className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95 disabled:opacity-60"
          >
            <Check className="h-4 w-4" />
            <span>{saving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

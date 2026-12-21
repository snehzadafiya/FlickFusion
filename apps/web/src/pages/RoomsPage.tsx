import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Copy,
  Crown,
  Film,
  Globe,
  Lock,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Shield,
  Smile,
  Tv,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import {
  SOCKET_EVENTS,
  type FriendSummaryDto,
  type MediaItemDto,
  type MessageDto,
  type RoomInvitationDto,
  type RoomSocketSyncPayload,
  type StreamAccessDto,
  type WatchRoomDto,
} from '@flickfusion/shared-types';
import type { Socket } from 'socket.io-client';
import { VideoPlayer, type PlayerSyncTarget } from '../components/player/VideoPlayer';
import { MediaAiStudioPanel } from '../components/ai/MediaAiStudioPanel';
import { PresenceBadge } from '../components/ui/PresenceBadge';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/toastContext';
import { useWebRtcVoice } from '../hooks/useWebRtcVoice';
import { apiClient, resolveMediaAssetUrl } from '../lib/api';
import {
  connectWebSocket,
  getServerClockOffsetMs,
  syncServerClock,
} from '../lib/socket';
import { useAuthStore } from '../store/authStore';

const QUICK_REACTIONS = ['🔥', '😂', '❤️', '😮', '👏'] as const;

interface FloatingReaction {
  id: string;
  emoji: string;
  username: string;
}

export function RoomsPage() {
  const { roomId } = useParams<{ roomId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { showToast } = useToast();
  const handleLeaveToLobby = useCallback(() => {
    navigate('/rooms');
  }, [navigate]);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl p-6 text-center md:p-10">
        <div className="ff-glass rounded-3xl p-8">
          <Tv className="mx-auto h-10 w-10 text-[#8B5CF6]" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">
            Watch Parties
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Sign in to host private or public watch party rooms, invite friends, and keep playback
            synchronized across devices.
          </p>
          <Link
            to="/login"
            className="mt-5 inline-block rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign In to Continue
          </Link>
        </div>
      </div>
    );
  }

  return roomId ? (
    <RoomTheaterView
      roomId={roomId}
      inviteCodeHint={searchParams.get('code') ?? ''}
      onLeaveToLobby={handleLeaveToLobby}
      showToast={showToast}
      currentUserId={user.id}
    />
  ) : (
    <RoomLobbyView
      initialCreateOpen={searchParams.get('create') === '1'}
      initialJoinCode={searchParams.get('code') ?? ''}
      onEnterRoom={(id) => navigate(`/rooms/${id}`)}
      showToast={showToast}
      currentUserId={user.id}
    />
  );
}

function RoomLobbyView({
  initialCreateOpen,
  initialJoinCode,
  onEnterRoom,
  showToast,
  currentUserId,
}: {
  initialCreateOpen: boolean;
  initialJoinCode: string;
  onEnterRoom: (id: string) => void;
  showToast: ReturnType<typeof useToast>['showToast'];
  currentUserId: string;
}) {
  const [rooms, setRooms] = useState<WatchRoomDto[]>([]);
  const [publicRooms, setPublicRooms] = useState<WatchRoomDto[]>([]);
  const [upcomingRooms, setUpcomingRooms] = useState<WatchRoomDto[]>([]);
  const [invitations, setInvitations] = useState<RoomInvitationDto[]>([]);
  const [mediaList, setMediaList] = useState<MediaItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(initialCreateOpen);

  const [roomName, setRoomName] = useState('');
  const [roomDesc, setRoomDesc] = useState('');
  const [visibility, setVisibility] = useState<'PRIVATE' | 'PUBLIC'>('PRIVATE');
  const [selectedMediaId, setSelectedMediaId] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [maxParticipants, setMaxParticipants] = useState(12);
  const [scheduledFor, setScheduledFor] = useState('');
  const [creating, setCreating] = useState(false);

  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [joinPassword, setJoinPassword] = useState('');

  const fetchLobbySnapshot = useCallback(async () => {
    const [roomsRes, publicRes, upcomingRes, invRes, libRes] = await Promise.all([
      apiClient.rooms.list(),
      apiClient.rooms.listPublic(),
      apiClient.rooms.listUpcoming(),
      apiClient.rooms.listInvitations(),
      apiClient.media.list({ includeSamples: true, pageSize: 50 }),
    ]);
    return {
      rooms: roomsRes.rooms,
      publicRooms: publicRes.rooms,
      upcomingRooms: upcomingRes.rooms,
      invitations: invRes.invitations,
      mediaList: libRes.items,
    };
  }, []);

  const loadLobby = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await fetchLobbySnapshot();
      setRooms(snap.rooms);
      setPublicRooms(snap.publicRooms);
      setUpcomingRooms(snap.upcomingRooms);
      setInvitations(snap.invitations);
      setMediaList(snap.mediaList);
      if (!selectedMediaId && snap.mediaList[0]) {
        const uploaded = snap.mediaList.find((m) => !m.isSampleDemo) ?? snap.mediaList[0];
        setSelectedMediaId(uploaded.id);
      }
    } catch {
      showToast({ title: 'Could not load watch party rooms', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [selectedMediaId, fetchLobbySnapshot, showToast]);

  useEffect(() => {
    let active = true;
    fetchLobbySnapshot()
      .then((snap) => {
        if (!active) return;
        setRooms(snap.rooms);
        setPublicRooms(snap.publicRooms);
        setUpcomingRooms(snap.upcomingRooms);
        setInvitations(snap.invitations);
        setMediaList(snap.mediaList);
        const preferred = snap.mediaList.find((m) => !m.isSampleDemo) ?? snap.mediaList[0];
        if (preferred) {
          setSelectedMediaId((prev) => prev || preferred.id);
        }
      })
      .catch(() => {
        if (active) showToast({ title: 'Could not load watch party rooms', variant: 'error' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchLobbySnapshot, showToast]);

  useEffect(() => {
    let active = true;
    let socket: Socket | null = null;
    void connectWebSocket().then((s) => {
      if (!active || !s) return;
      socket = s;
      const onInvite = () => void loadLobby();
      s.on('room:invitation', onInvite);
    });
    return () => {
      active = false;
      socket?.off('room:invitation');
    };
  }, [loadLobby]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim()) return;
    setCreating(true);
    try {
      const res = await apiClient.rooms.create({
        name: roomName.trim(),
        description: roomDesc.trim() || undefined,
        visibility,
        mediaId: selectedMediaId || undefined,
        password: roomPassword.trim() || undefined,
        maxParticipants,
        scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
      });
      if (res.room.status === 'SCHEDULED') {
        showToast({
          title: `Watch party scheduled (${res.room.inviteCode})`,
          variant: 'success',
        });
        setShowCreate(false);
        setRoomName('');
        setRoomDesc('');
        setScheduledFor('');
        await loadLobby();
      } else {
        showToast({ title: `Room created (${res.room.inviteCode})`, variant: 'success' });
        onEnterRoom(res.room.id);
      }
    } catch (err) {
      showToast({
        title: 'Could not create room',
        description: err instanceof FlickFusionApiError ? err.message : 'Check room details',
        variant: 'error',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    try {
      const res = await apiClient.rooms.joinByCode(
        joinCode.trim(),
        joinPassword.trim() || undefined,
      );
      onEnterRoom(res.room.id);
    } catch (err) {
      showToast({
        title: 'Unable to join room',
        description: err instanceof FlickFusionApiError ? err.message : 'Check invite code or password',
        variant: 'error',
      });
    }
  };

  const handleRespondInvite = async (invId: string, accept: boolean) => {
    try {
      const res = await apiClient.rooms.respondInvitation(invId, accept);
      if (accept && res.room) {
        onEnterRoom(res.room.id);
      } else {
        await loadLobby();
      }
    } catch (err) {
      showToast({
        title: 'Invitation response failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Try again',
        variant: 'error',
      });
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">Watch Parties</h1>
          <p className="text-xs text-[#94A3B8]">
            Create private or public synchronized cinema rooms and watch together with friends.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-4 py-2.5 text-xs font-semibold text-white shadow-glow"
        >
          <Plus className="h-4 w-4" />
          <span>{showCreate ? 'Close Form' : 'Create Watch Party'}</span>
        </button>
      </div>

      {/* Join by Invite Code */}
      <form
        onSubmit={(e) => void handleJoinByCode(e)}
        className="ff-glass flex flex-wrap items-center gap-3 rounded-2xl p-4"
      >
        <input
          type="text"
          value={joinCode}
          onChange={(e) => setJoinCode(e.target.value)}
          placeholder="Enter invite code (e.g. FFP-A1B2C3)"
          className="min-w-[200px] flex-1 rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
        />
        <input
          type="password"
          value={joinPassword}
          onChange={(e) => setJoinPassword(e.target.value)}
          placeholder="Room password (if required)"
          className="min-w-[180px] rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
        />
        <button
          type="submit"
          className="rounded-xl bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#A855F7]"
        >
          Join Room
        </button>
      </form>

      {/* Create Room Drawer */}
      {showCreate && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="ff-glass space-y-4 rounded-2xl p-5"
        >
          <h2 className="font-display text-lg font-bold text-[#F8FAFC]">New Watch Party</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Room Name</label>
              <input
                type="text"
                required
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Friday Movie Night"
                className="w-full rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Select Video From Library</label>
              <select
                value={selectedMediaId}
                onChange={(e) => setSelectedMediaId(e.target.value)}
                className="w-full rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
              >
                <option value="">Choose later inside room</option>
                {mediaList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} {m.isSampleDemo ? '(Sample)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Description</label>
              <input
                type="text"
                value={roomDesc}
                onChange={(e) => setRoomDesc(e.target.value)}
                placeholder="Grab popcorn — starting shortly"
                className="w-full rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Visibility</label>
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as 'PRIVATE' | 'PUBLIC')}
                  className="w-full rounded-xl bg-[#131625] px-2.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                >
                  <option value="PRIVATE">Private</option>
                  <option value="PUBLIC">Public</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Max Viewers</label>
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(Number(e.target.value))}
                  className="w-full rounded-xl bg-[#131625] px-2.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Password</label>
                <input
                  type="password"
                  value={roomPassword}
                  onChange={(e) => setRoomPassword(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl bg-[#131625] px-2.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">
                Schedule Date & Time (Optional — leave blank to start immediately)
              </label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="w-full rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2 text-xs font-semibold text-white"
            >
              {creating ? 'Creating...' : 'Launch Watch Party'}
            </button>
          </div>
        </form>
      )}

      {/* Pending Invitations */}
      {invitations.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-display text-sm font-bold uppercase tracking-wide text-[#EC4899]">
            Pending Watch Party Invitations ({invitations.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {invitations.map((inv) => (
              <div
                key={inv.id}
                className="ff-glass flex items-center justify-between gap-3 rounded-2xl p-4"
              >
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-bold text-[#F8FAFC]">
                    {inv.roomName}
                  </p>
                  <p className="text-xs text-[#94A3B8]">
                    Invited by @{inv.inviter.username} · Code {inv.inviteCode}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRespondInvite(inv.id, true)}
                    className="rounded-xl bg-[#22C55E] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Accept & Join
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRespondInvite(inv.id, false)}
                    className="rounded-xl bg-[#1C2033] px-3 py-1.5 text-xs font-semibold text-[#94A3B8]"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Upcoming Scheduled Watch Parties */}
      {upcomingRooms.length > 0 && (
        <div className="space-y-3">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#F8FAFC]">
            <Calendar className="h-5 w-5 text-[#EC4899]" />
            Upcoming Scheduled Watch Parties
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {upcomingRooms.map((room) => {
              const hostParticipant = room.participants.find((p) => p.userId === room.hostId);
              return (
                <div key={room.id} className="ff-glass space-y-3 rounded-2xl p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-base font-bold text-[#F8FAFC]">{room.name}</p>
                      <p className="text-xs text-[#94A3B8]">
                        {hostParticipant ? `Host @${hostParticipant.username}` : 'Scheduled Host'} ·{' '}
                        {room.inviteCode}
                      </p>
                    </div>
                    <span className="rounded-full bg-[#EC4899]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#EC4899]">
                      Scheduled
                    </span>
                  </div>
                  {room.scheduledFor && (
                    <p className="text-xs text-[#A855F7]">
                      Starts {new Date(room.scheduledFor).toLocaleString()}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {room.hostId === currentUserId ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void apiClient.rooms
                              .startScheduled(room.id)
                              .then((res) => onEnterRoom(res.room.id))
                              .catch(() =>
                                showToast({ title: 'Could not start room', variant: 'error' }),
                              )
                          }
                          className="rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Start Now
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void apiClient.rooms
                              .sendReminder(room.id)
                              .then((res) =>
                                showToast({
                                  title: `Reminder sent to ${res.notifiedCount} user(s)`,
                                  variant: 'success',
                                }),
                              )
                              .catch(() =>
                                showToast({ title: 'Could not send reminder', variant: 'error' }),
                              )
                          }
                          className="rounded-xl bg-[#1C2033] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:text-white"
                        >
                          Send Reminder
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onEnterRoom(room.id)}
                        className="rounded-xl bg-[#8B5CF6] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Open Waiting Room
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Rooms List */}
      <div className="space-y-3">
        <h2 className="font-display text-lg font-bold text-[#F8FAFC]">Active & Invited Rooms</h2>
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
        ) : rooms.length === 0 ? (
          <div className="ff-glass rounded-2xl p-8 text-center">
            <Tv className="mx-auto h-9 w-9 text-[#8B5CF6]" />
            <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">No active rooms right now</p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Create a private room for friends or enter an invite code above.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => (
              <div
                key={room.id}
                className="ff-card-hover flex flex-col justify-between rounded-2xl border border-white/10 bg-[#1C2033] p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        room.visibility === 'PRIVATE'
                          ? 'bg-[#8B5CF6]/20 text-[#A855F7]'
                          : 'bg-[#22C55E]/20 text-[#22C55E]'
                      }`}
                    >
                      {room.visibility}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-[#94A3B8]">
                      {room.hasPassword && <Lock className="h-3 w-3 text-[#EC4899]" />}
                      <Users className="h-3.5 w-3.5" />
                      {room.participants.length}/{room.maxParticipants}
                    </span>
                  </div>
                  <h3 className="mt-3 truncate font-display text-base font-bold text-[#F8FAFC]">
                    {room.name}
                  </h3>
                  {room.description && (
                    <p className="mt-1 line-clamp-2 text-xs text-[#94A3B8]">{room.description}</p>
                  )}
                  <p className="mt-2 truncate text-xs text-[#A855F7]">
                    {room.media ? `Playing: ${room.media.title}` : 'No video selected yet'}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-white/5 pt-3">
                  <code className="text-[11px] text-[#94A3B8]">{room.inviteCode}</code>
                  <button
                    type="button"
                    onClick={() => onEnterRoom(room.id)}
                    className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Enter</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Public Watch Party Discovery */}
      {publicRooms.length > 0 && (
        <div className="space-y-3">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#F8FAFC]">
            <Globe className="h-5 w-5 text-[#8B5CF6]" />
            Public Watch Parties
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {publicRooms.map((room) => {
              const hostParticipant = room.participants.find((p) => p.userId === room.hostId);
              return (
                <div key={room.id} className="ff-glass flex flex-col justify-between gap-3 rounded-2xl p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate font-display text-base font-bold text-[#F8FAFC]">
                        {room.name}
                      </p>
                      <span className="rounded-full bg-[#22C55E]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#22C55E]">
                        Public
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      {hostParticipant ? `Host @${hostParticipant.username} · ` : ''}
                      {room.participants.length}/{room.maxParticipants} watching
                    </p>
                    {room.media && (
                      <p className="mt-1 truncate text-xs text-[#A855F7]">Playing: {room.media.title}</p>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-[11px] font-mono text-[#94A3B8]">{room.inviteCode}</span>
                    <button
                      type="button"
                      onClick={() => onEnterRoom(room.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#8B5CF6] px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Join Public</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function RoomTheaterView({
  roomId,
  inviteCodeHint,
  onLeaveToLobby,
  showToast,
  currentUserId,
}: {
  roomId: string;
  inviteCodeHint: string;
  onLeaveToLobby: () => void;
  showToast: ReturnType<typeof useToast>['showToast'];
  currentUserId: string;
}) {
  const [room, setRoom] = useState<WatchRoomDto | null>(null);
  const [stream, setStream] = useState<StreamAccessDto | null>(null);
  const [useRelayStream, setUseRelayStream] = useState(false);
  const [streamNote, setStreamNote] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [friends, setFriends] = useState<FriendSummaryDto[]>([]);
  const [myLibrary, setMyLibrary] = useState<MediaItemDto[]>([]);
  const [rightTab, setRightTab] = useState<'chat' | 'participants'>('chat');
  const [chatText, setChatText] = useState('');
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [syncTarget, setSyncTarget] = useState<PlayerSyncTarget | null>(null);
  const [livePositionSec, setLivePositionSec] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{ seq: number; sec: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [joinPasswordPrompt, setJoinPasswordPrompt] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');

  const {
    iceConfig,
    voiceActive,
    isMuted,
    isSpeaking,
    voiceStatus,
    voiceError,
    roomParticipants: voiceParticipants,
    peerVolumes,
    joinRoomVoice,
    leaveRoomVoice,
    toggleMute,
    setParticipantVolume,
  } = useWebRtcVoice({
    currentUserId,
    roomId,
  });

  const activeStreamUrl = stream
    ? useRelayStream && stream.remoteRelayUrl
      ? (resolveMediaAssetUrl(stream.remoteRelayUrl) ?? stream.remoteRelayUrl)
      : (resolveMediaAssetUrl(stream.streamUrl) ?? stream.streamUrl)
    : null;
  const activeStreamType =
    useRelayStream && stream?.remoteRelayUrl ? 'range' : (stream?.streamType ?? 'range');

  const socketRef = useRef<Socket | null>(null);

  const isHost = room?.hostId === currentUserId;
  const meParticipant = room?.participants.find((p) => p.userId === currentUserId);

  const loadRoomStream = useCallback(async () => {
    try {
      const access = await apiClient.rooms.getStreamAccess(roomId);
      setStream(access);
      setStreamNote(null);
    } catch (err) {
      setStream(null);
      setStreamNote(
        err instanceof FlickFusionApiError ? err.message : 'Host has not picked a streamable video yet',
      );
    }
  }, [roomId]);

  const fetchRoomData = useCallback(
    async (pwd?: string) => {
      const existing = await apiClient.rooms.get(roomId).then((r) => r.room).catch(() => null);
      const alreadyIn = Boolean(existing?.participants.some((p) => p.userId === currentUserId));
      const fetched =
        existing && alreadyIn
          ? existing
          : await apiClient.rooms
              .join(roomId, {
                ...(inviteCodeHint ? { inviteCode: inviteCodeHint } : {}),
                ...(pwd ? { password: pwd } : {}),
              })
              .then((r) => r.room);

      const [msgRes, frRes, libRes, streamAccess] = await Promise.all([
        fetched.conversationId
          ? apiClient.messages.list(fetched.conversationId, { limit: 60 })
          : Promise.resolve({ messages: [], hasMore: false }),
        apiClient.friends.list().catch(() => ({ friends: [] })),
        apiClient.media.list({ includeSamples: true, pageSize: 40 }).catch(() => ({ items: [] })),
        fetched.mediaId
          ? apiClient.rooms.getStreamAccess(roomId).catch((err) => ({
              errorMsg:
                err instanceof FlickFusionApiError
                  ? err.message
                  : 'Host has not picked a streamable video yet',
            }))
          : Promise.resolve(null),
      ]);

      return { fetched, msgRes, frRes, libRes, streamAccess };
    },
    [roomId, currentUserId, inviteCodeHint],
  );

  const bootstrapRoom = useCallback(
    async (pwd?: string) => {
      setLoading(true);
      try {
        const res = await fetchRoomData(pwd);
        setRoom(res.fetched);
        setJoinPasswordPrompt(false);
        if (res.fetched.playbackState) {
          setSyncTarget({
            ...res.fetched.playbackState,
            clockOffsetMs: getServerClockOffsetMs(),
          });
        }
        setMessages(res.msgRes.messages);
        setFriends(res.frRes.friends);
        setMyLibrary(res.libRes.items);
        if (res.streamAccess && 'streamUrl' in res.streamAccess) {
          setStream(res.streamAccess);
          setStreamNote(null);
        } else if (res.streamAccess && 'errorMsg' in res.streamAccess) {
          setStream(null);
          setStreamNote(res.streamAccess.errorMsg);
        }
      } catch (err) {
        if (err instanceof FlickFusionApiError && err.code === 'ROOM_PASSWORD_REQUIRED') {
          setJoinPasswordPrompt(true);
        } else {
          showToast({
            title: 'Cannot open watch room',
            description: err instanceof FlickFusionApiError ? err.message : 'Access denied',
            variant: 'error',
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [fetchRoomData, showToast],
  );

  useEffect(() => {
    let active = true;
    fetchRoomData()
      .then((res) => {
        if (!active) return;
        setRoom(res.fetched);
        setJoinPasswordPrompt(false);
        if (res.fetched.playbackState) {
          setSyncTarget({
            ...res.fetched.playbackState,
            clockOffsetMs: getServerClockOffsetMs(),
          });
        }
        setMessages(res.msgRes.messages);
        setFriends(res.frRes.friends);
        setMyLibrary(res.libRes.items);
        if (res.streamAccess && 'streamUrl' in res.streamAccess) {
          setStream(res.streamAccess);
          setStreamNote(null);
        } else if (res.streamAccess && 'errorMsg' in res.streamAccess) {
          setStream(null);
          setStreamNote(res.streamAccess.errorMsg);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof FlickFusionApiError && err.code === 'ROOM_PASSWORD_REQUIRED') {
          setJoinPasswordPrompt(true);
        } else {
          showToast({
            title: 'Cannot open watch room',
            description: err instanceof FlickFusionApiError ? err.message : 'Access denied',
            variant: 'error',
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchRoomData, showToast]);

  const activeRoomId = room?.id;
  const activeConversationId = room?.conversationId;

  useEffect(() => {
    if (!activeRoomId) return;
    let mounted = true;
    let activeSocket: Socket | null = null;

    void connectWebSocket().then(async (socket) => {
      if (!mounted || !socket) return;
      activeSocket = socket;
      socketRef.current = socket;

      await syncServerClock(socket);
      socket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomId: activeRoomId });

      const onRoomState = (payload: {
        room: WatchRoomDto;
        playbackState: WatchRoomDto['playbackState'];
      }) => {
        if (payload.room?.id !== roomId) return;
        setRoom(payload.room);
        if (payload.playbackState) {
          setSyncTarget({
            ...payload.playbackState,
            clockOffsetMs: getServerClockOffsetMs(),
          });
        }
      };

      const onVideoSync = (payload: RoomSocketSyncPayload) => {
        if (payload.roomId !== roomId) return;
        setSyncTarget({
          isPlaying: payload.isPlaying,
          positionSec: payload.positionSec,
          playbackRate: payload.playbackRate,
          serverTimeMs: payload.serverTimeMs,
          sequence: payload.sequence,
          clockOffsetMs: getServerClockOffsetMs(),
        });
      };

      const onVideoChange = (payload: { roomId: string } & RoomSocketSyncPayload) => {
        if (payload.roomId !== roomId) return;
        void loadRoomStream();
        setSyncTarget({
          isPlaying: payload.isPlaying,
          positionSec: payload.positionSec,
          playbackRate: payload.playbackRate,
          serverTimeMs: payload.serverTimeMs,
          sequence: payload.sequence,
          clockOffsetMs: getServerClockOffsetMs(),
        });
      };

      const onRoomUpdated = (payload: { room: WatchRoomDto }) => {
        if (payload.room?.id === roomId) {
          setRoom(payload.room);
        }
      };

      const onRoomClosed = (payload: { roomId: string }) => {
        if (payload.roomId === roomId) {
          showToast({ title: 'Host closed this watch party', variant: 'info' });
          onLeaveToLobby();
        }
      };

      const onRoomKicked = (payload: { roomId: string }) => {
        if (payload.roomId === roomId) {
          showToast({ title: 'You were removed from the watch party', variant: 'error' });
          onLeaveToLobby();
        }
      };

      const onChatMessage = (msg: MessageDto) => {
        if (msg.conversationId === activeConversationId) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        }
      };

      const onChatEdited = (msg: MessageDto) => {
        if (msg.conversationId === activeConversationId) {
          setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
        }
      };

      const onChatDeleted = (payload: { conversationId: string; message: MessageDto }) => {
        if (payload.conversationId === activeConversationId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === payload.message.id ? payload.message : m)),
          );
        }
      };

      const onTyping = (payload: {
        conversationId: string;
        username: string;
        isTyping: boolean;
      }) => {
        if (payload.conversationId !== activeConversationId) return;
        setTypingUsers((prev) =>
          payload.isTyping
            ? prev.includes(payload.username)
              ? prev
              : [...prev, payload.username]
            : prev.filter((u) => u !== payload.username),
        );
      };

      const onReaction = (payload: { roomId: string; id: string; emoji: string; username: string }) => {
        if (payload.roomId !== roomId) return;
        setReactions((prev) => [...prev.slice(-10), payload]);
        window.setTimeout(() => {
          setReactions((prev) => prev.filter((r) => r.id !== payload.id));
        }, 2500);
      };

      socket.on(SOCKET_EVENTS.ROOM_STATE, onRoomState);
      socket.on(SOCKET_EVENTS.VIDEO_SYNC, onVideoSync);
      socket.on(SOCKET_EVENTS.VIDEO_CHANGE, onVideoChange);
      socket.on(SOCKET_EVENTS.ROOM_UPDATED, onRoomUpdated);
      socket.on(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
      socket.on(SOCKET_EVENTS.ROOM_KICKED, onRoomKicked);
      socket.on(SOCKET_EVENTS.CHAT_MESSAGE, onChatMessage);
      socket.on(SOCKET_EVENTS.CHAT_EDITED, onChatEdited);
      socket.on(SOCKET_EVENTS.CHAT_DELETED, onChatDeleted);
      socket.on(SOCKET_EVENTS.CHAT_TYPING, onTyping);
      socket.on(SOCKET_EVENTS.ROOM_REACTION, onReaction);
    });

    return () => {
      mounted = false;
      if (activeSocket) {
        activeSocket.emit(SOCKET_EVENTS.ROOM_LEAVE, { roomId });
        activeSocket.off(SOCKET_EVENTS.ROOM_STATE);
        activeSocket.off(SOCKET_EVENTS.VIDEO_SYNC);
        activeSocket.off(SOCKET_EVENTS.VIDEO_CHANGE);
        activeSocket.off(SOCKET_EVENTS.ROOM_UPDATED);
        activeSocket.off(SOCKET_EVENTS.ROOM_CLOSED);
        activeSocket.off(SOCKET_EVENTS.ROOM_KICKED);
        activeSocket.off(SOCKET_EVENTS.CHAT_MESSAGE);
        activeSocket.off(SOCKET_EVENTS.CHAT_EDITED);
        activeSocket.off(SOCKET_EVENTS.CHAT_DELETED);
        activeSocket.off(SOCKET_EVENTS.CHAT_TYPING);
        activeSocket.off(SOCKET_EVENTS.ROOM_REACTION);
      }
    };
  }, [activeRoomId, activeConversationId, roomId, loadRoomStream, onLeaveToLobby, showToast]);

  const emitControl = (event: string, data: Record<string, unknown>) => {
    const eventId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    socketRef.current?.emit(event, { roomId, eventId, ...data });
  };

  const handleSendRoomChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim() || !room?.conversationId) return;
    try {
      await apiClient.messages.send(room.conversationId, {
        type: 'TEXT',
        content: chatText.trim(),
      });
      setChatText('');
      socketRef.current?.emit(SOCKET_EVENTS.CHAT_TYPING, {
        conversationId: room.conversationId,
        isTyping: false,
      });
    } catch (err) {
      showToast({
        title: 'Message failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Unable to send chat',
        variant: 'error',
      });
    }
  };

  const handleCopyInvite = () => {
    if (!room) return;
    const link = `${window.location.origin}/rooms/${room.id}?code=${room.inviteCode}`;
    void navigator.clipboard?.writeText(link).catch(() => undefined);
    showToast({ title: `Invite copied (${room.inviteCode})`, variant: 'success' });
  };

  if (joinPasswordPrompt) {
    return (
      <div className="mx-auto max-w-md p-6 md:p-10">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void bootstrapRoom(passwordInput);
          }}
          className="ff-glass space-y-4 rounded-2xl p-6"
        >
          <Lock className="h-8 w-8 text-[#EC4899]" />
          <h1 className="font-display text-xl font-bold text-[#F8FAFC]">Password Protected Room</h1>
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="Enter room password..."
            className="w-full rounded-xl bg-[#131625] px-3.5 py-2.5 text-sm text-[#F8FAFC] ring-1 ring-white/10"
            required
          />
          <button
            type="submit"
            className="w-full rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] py-2.5 text-sm font-semibold text-white"
          >
            Join Watch Party
          </button>
        </form>
      </div>
    );
  }

  if (loading || !room) {
    return (
      <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-8">
        <Skeleton className="aspect-video w-full rounded-2xl" />
      </div>
    );
  }

  const inviteableFriends = friends.filter(
    (f) => !room.participants.some((p) => p.userId === f.id),
  );

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
      {/* Room Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-xl font-bold text-[#F8FAFC] sm:text-2xl">
              {room.name}
            </h1>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1 rounded-full bg-[#1C2033] px-3 py-1 text-xs font-medium text-[#A855F7] ring-1 ring-white/10 hover:ring-[#8B5CF6]"
            >
              <Copy className="h-3 w-3" />
              <span>{room.inviteCode}</span>
            </button>
          </div>
          {room.description && <p className="text-xs text-[#94A3B8]">{room.description}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const sock = socketRef.current;
              if (!sock) return;
              void syncServerClock(sock).then(() => {
                if (isHost) {
                  emitControl(SOCKET_EVENTS.VIDEO_SEEK, { positionSec: livePositionSec });
                } else {
                  sock.emit(SOCKET_EVENTS.VIDEO_SYNC, { roomId });
                }
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C2033] px-3 py-2 text-xs font-semibold text-[#F8FAFC] ring-1 ring-white/10 hover:ring-[#8B5CF6]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Re-Sync</span>
          </button>
          <button
            type="button"
            onClick={() => void apiClient.rooms.leave(room.id).then(() => onLeaveToLobby())}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C2033] px-3 py-2 text-xs font-semibold text-[#94A3B8] ring-1 ring-white/10 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Leave</span>
          </button>
          {isHost && (
            <button
              type="button"
              onClick={() => void apiClient.rooms.close(room.id).then(() => onLeaveToLobby())}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#EF4444]/20 px-3 py-2 text-xs font-semibold text-[#FCA5A5] ring-1 ring-[#EF4444]/40"
            >
              <X className="h-3.5 w-3.5" />
              <span>Close Room</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split Theater: Video Left, Chat/Participants Right */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Left: Synchronized Player + Reactions + Host Video Switcher */}
        <div className="space-y-3 lg:col-span-2">
          <div className="relative">
            {stream && activeStreamUrl ? (
              <VideoPlayer
                src={activeStreamUrl}
                streamType={activeStreamType}
                poster={resolveMediaAssetUrl(stream.thumbnailUrl)}
                subtitles={stream.subtitles}
                title={room.media?.title ?? room.name}
                readOnlyTransport={!isHost}
                syncTarget={syncTarget}
                seekRequest={seekRequest}
                onTimeUpdate={(sec) => setLivePositionSec(sec)}
                onHostPlay={(pos) => emitControl(SOCKET_EVENTS.VIDEO_PLAY, { positionSec: pos })}
                onHostPause={(pos) => emitControl(SOCKET_EVENTS.VIDEO_PAUSE, { positionSec: pos })}
                onHostSeek={(pos) => emitControl(SOCKET_EVENTS.VIDEO_SEEK, { positionSec: pos })}
                onHostRateChange={(rate) =>
                  emitControl(SOCKET_EVENTS.VIDEO_RATE, { playbackRate: rate })
                }
              />
            ) : (
              <div className="ff-glass flex aspect-video flex-col items-center justify-center rounded-2xl p-6 text-center">
                <Film className="h-10 w-10 text-[#8B5CF6]" />
                <p className="mt-3 font-display text-base font-bold text-[#F8FAFC]">
                  {streamNote || 'Waiting for Host Video Selection'}
                </p>
                <p className="mt-1 max-w-md text-xs text-[#94A3B8]">
                  {isHost
                    ? 'Pick one of your uploaded or Windows Media Host videos below to start synchronized playback.'
                    : 'Once the host selects an authorized video, playback sync starts automatically.'}
                </p>
              </div>
            )}

            {/* Floating Emoji Reactions */}
            {reactions.length > 0 && (
              <div className="pointer-events-none absolute bottom-20 right-4 flex flex-col items-end gap-1.5">
                {reactions.map((r) => (
                  <span
                    key={r.id}
                    className="rounded-full bg-black/75 px-3 py-1 text-sm text-white ring-1 ring-white/15"
                  >
                    {r.emoji} <span className="text-[11px] text-[#94A3B8]">@{r.username}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Quick Reactions + Participant Avatars + Host Media Picker */}
          <div className="ff-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() =>
                    socketRef.current?.emit(SOCKET_EVENTS.ROOM_REACTION, { roomId, emoji })
                  }
                  className="rounded-xl bg-[#1C2033] px-2.5 py-1.5 text-base hover:bg-[#8B5CF6]/30"
                  aria-label={`React ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {stream?.remoteRelayUrl && (
                <button
                  type="button"
                  onClick={() => setUseRelayStream((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    useRelayStream
                      ? 'bg-[#8B5CF6] text-white'
                      : 'bg-[#1C2033] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" />
                  <span>{useRelayStream ? 'Remote Relay Active' : 'Switch to Remote Relay'}</span>
                </button>
              )}

              {isHost && myLibrary.length > 0 && (
                <select
                  aria-label="Change watch party video"
                  value={room.mediaId ?? ''}
                  onChange={(e) => {
                    const mId = e.target.value;
                    if (!mId) return;
                    void apiClient.rooms
                      .updateMedia(room.id, { mediaId: mId })
                      .then(() => loadRoomStream());
                  }}
                  className="max-w-[220px] rounded-xl bg-[#1C2033] px-3 py-1.5 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                >
                  <option value="">Switch Room Video...</option>
                  {myLibrary.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Watch Party WebRTC Voice Channel */}
          <div className="ff-glass space-y-3 rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-2 font-display text-sm font-bold text-[#F8FAFC]">
                  {voiceActive && !isMuted ? (
                    <Mic className="h-4 w-4 text-[#22C55E]" />
                  ) : (
                    <MicOff className="h-4 w-4 text-[#A855F7]" />
                  )}
                  <span>Watch Party Voice Channel</span>
                  {voiceActive && isSpeaking && !isMuted && (
                    <span className="rounded-full bg-[#22C55E]/20 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]">
                      Speaking
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                  {iceConfig?.turnConfigured ? 'STUN + TURN Relay Ready' : 'WebRTC P2P STUN'} ·
                  SFU-ready ({iceConfig?.recommendedSfu ?? 'livekit-or-mediasoup'} for{' '}
                  {iceConfig?.sfuRecommendedThreshold ?? 6}+ peers) · {voiceParticipants.length} in
                  voice
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!voiceActive ? (
                  <button
                    type="button"
                    onClick={() => void joinRoomVoice()}
                    disabled={voiceStatus === 'connecting'}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    <span>{voiceStatus === 'connecting' ? 'Connecting...' : 'Join Voice'}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={toggleMute}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${
                        isMuted
                          ? 'bg-[#EF4444]/20 text-[#FCA5A5]'
                          : 'bg-[#1C2033] text-[#F8FAFC]'
                      }`}
                    >
                      {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      <span>{isMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void leaveRoomVoice()}
                      className="rounded-xl bg-[#EF4444]/20 px-3 py-2 text-xs font-semibold text-[#FCA5A5]"
                    >
                      Leave Voice
                    </button>
                  </>
                )}
              </div>
            </div>

            {voiceError && (
              <p className="rounded-xl bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
                {voiceError}
              </p>
            )}

            {voiceParticipants.length > 0 && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {voiceParticipants.map((vp) => {
                  const isMe = vp.userId === currentUserId;
                  const vol = peerVolumes[vp.userId] ?? 1;
                  return (
                    <div
                      key={vp.userId}
                      className={`flex items-center justify-between gap-2 rounded-xl bg-[#131625] px-3 py-2 ring-1 ${
                        vp.isSpeaking && !vp.isMuted ? 'ring-[#22C55E]' : 'ring-white/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#F8FAFC]">
                          {vp.displayName} {isMe ? '(You)' : ''}
                        </p>
                        <p className="text-[10px] text-[#94A3B8]">
                          {vp.isMuted
                            ? 'Muted'
                            : vp.isSpeaking
                              ? 'Speaking now'
                              : 'Connected'}
                        </p>
                      </div>
                      {!isMe && (
                        <label className="flex items-center gap-1.5 text-[10px] text-[#94A3B8]">
                          <Volume2 className="h-3.5 w-3.5 text-[#8B5CF6]" />
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={vol}
                            onChange={(e) =>
                              setParticipantVolume(vp.userId, Number(e.target.value))
                            }
                            aria-label={`Volume for ${vp.displayName}`}
                            className="w-16 accent-[#8B5CF6]"
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {room.media && (
            <MediaAiStudioPanel
              mediaId={room.media.id}
              mediaTitle={room.media.title}
              isOwner={room.media.ownerId === currentUserId}
              subtitles={stream?.subtitles ?? room.media.subtitles}
              currentPositionSec={livePositionSec}
              onSeekToSec={(sec) => {
                if (isHost) {
                  setSeekRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, sec }));
                  emitControl(SOCKET_EVENTS.VIDEO_SEEK, { positionSec: sec });
                } else {
                  showToast({
                    title: `Scene at ${Math.floor(sec)}s`,
                    description: 'Ask the room host to seek during synchronized watch parties.',
                    variant: 'info',
                  });
                }
              }}
              onSubtitlesUpdated={() => loadRoomStream()}
            />
          )}
        </div>

        {/* Right Panel: Live Chat & Participants */}
        <div className="ff-glass flex h-[540px] flex-col rounded-2xl p-4">
          <div className="mb-3 grid grid-cols-2 gap-2 border-b border-white/10 pb-2.5">
            <button
              type="button"
              onClick={() => setRightTab('chat')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${
                rightTab === 'chat' ? 'bg-[#8B5CF6] text-white' : 'bg-[#1C2033] text-[#94A3B8]'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Live Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('participants')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${
                rightTab === 'participants'
                  ? 'bg-[#8B5CF6] text-white'
                  : 'bg-[#1C2033] text-[#94A3B8]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Viewers ({room.participants.length})</span>
            </button>
          </div>

          {rightTab === 'chat' ? (
            <>
              <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
                {messages.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#64748B]">
                    No messages yet — say hello to your watch party!
                  </p>
                ) : (
                  messages.map((msg) => (
                    <div key={msg.id} className="rounded-xl bg-[#131625] p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#A855F7]">
                          {msg.sender.displayName}
                        </span>
                        <span className="text-[10px] text-[#64748B]">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="mt-1 text-[#F8FAFC]">{msg.content}</p>
                    </div>
                  ))
                )}
              </div>

              {typingUsers.length > 0 && (
                <p className="py-1 text-[11px] text-[#94A3B8]">
                  {typingUsers.join(', ')} typing...
                </p>
              )}

              {meParticipant?.isMuted ? (
                <div className="mt-2 rounded-xl bg-[#EF4444]/15 p-2.5 text-center text-xs text-[#FCA5A5]">
                  You were muted by the room host.
                </div>
              ) : (
                <form onSubmit={(e) => void handleSendRoomChat(e)} className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={chatText}
                    onChange={(e) => {
                      setChatText(e.target.value);
                      if (room.conversationId) {
                        socketRef.current?.emit(SOCKET_EVENTS.CHAT_TYPING, {
                          conversationId: room.conversationId,
                          isTyping: Boolean(e.target.value.trim()),
                        });
                      }
                    }}
                    placeholder="Send room message..."
                    className="flex-1 rounded-xl bg-[#131625] px-3 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                  />
                  <button
                    type="button"
                    onClick={() => setChatText((prev) => `${prev} 🍿`)}
                    className="rounded-xl bg-[#1C2033] px-2.5 text-[#94A3B8] hover:text-white"
                    aria-label="Insert popcorn emoji"
                  >
                    <Smile className="h-4 w-4" />
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#8B5CF6] px-3 text-white hover:bg-[#A855F7]"
                    aria-label="Send chat message"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 space-y-4 overflow-y-auto pr-1">
              <div className="space-y-2">
                {room.participants.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#131625] p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {p.role === 'HOST' && <Crown className="h-3.5 w-3.5 text-amber-400" />}
                        <span className="truncate text-xs font-semibold text-[#F8FAFC]">
                          {p.displayName}
                        </span>
                      </div>
                      <PresenceBadge status={p.presenceStatus} />
                    </div>

                    {isHost && p.userId !== currentUserId && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            void apiClient.rooms.muteParticipant(room.id, p.userId, {
                              isMuted: !p.isMuted,
                            })
                          }
                          className="rounded-lg bg-[#1C2033] p-1.5 text-[#94A3B8] hover:text-white"
                          title={p.isMuted ? 'Unmute chat' : 'Mute chat'}
                        >
                          <VolumeX className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void apiClient.rooms.transferHost(room.id, { newHostUserId: p.userId })
                          }
                          className="rounded-lg bg-[#1C2033] p-1.5 text-amber-400 hover:bg-amber-400/20"
                          title="Transfer Host"
                        >
                          <Shield className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void apiClient.rooms.removeParticipant(room.id, p.userId)
                          }
                          className="rounded-lg bg-[#EF4444]/15 p-1.5 text-[#FCA5A5]"
                          title="Remove from room"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {inviteableFriends.length > 0 && (
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <p className="text-xs font-semibold text-[#94A3B8]">Invite Friends</p>
                  {inviteableFriends.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between rounded-xl bg-[#131625] px-3 py-2"
                    >
                      <span className="truncate text-xs text-[#F8FAFC]">
                        {f.displayName} (@{f.username})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void apiClient.rooms
                            .invite(room.id, { friendUserId: f.id })
                            .then(() =>
                              showToast({ title: `Invited @${f.username}`, variant: 'success' }),
                            )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#8B5CF6]/20 px-2.5 py-1 text-[11px] font-semibold text-[#A855F7]"
                      >
                        <UserPlus className="h-3 w-3" />
                        Invite
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

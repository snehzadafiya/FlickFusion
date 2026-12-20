import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  Clock,
  Compass,
  Download,
  Film,
  Home,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Plus,
  Search,
  Settings,
  Trash2,
  Tv,
  User as UserIcon,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  SOCKET_EVENTS,
  type CallSessionDto,
  type NotificationDto,
  type PresenceStatus,
} from '@flickfusion/shared-types';
import { useWebRtcVoice } from '../../hooks/useWebRtcVoice';
import { apiClient, resolveAvatarUrl } from '../../lib/api';
import { subscribeStartVoiceCall } from '../../lib/callEvents';
import { connectWebSocket, disconnectWebSocket } from '../../lib/socket';
import { useAuthStore } from '../../store/authStore';
import { FlickFusionLogo } from '../brand/FlickFusionLogo';
import { PresenceBadge } from '../ui/PresenceBadge';
import { useToast } from '../ui/toastContext';

const DESKTOP_NAV = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/discover', label: 'Discover', icon: Compass },
  { to: '/library', label: 'Media Library', icon: Film },
  { to: '/rooms', label: 'Watch Parties', icon: Tv },
  { to: '/friends', label: 'Friends', icon: Users },
  { to: '/messages', label: 'Messages', icon: MessageSquare },
  { to: '/history', label: 'Watch History', icon: Clock },
  { to: '/downloads', label: 'Downloads', icon: Download },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

const MOBILE_BOTTOM_NAV = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/library', label: 'Library', icon: Film },
  { to: '/rooms', label: 'Rooms', icon: Tv },
  { to: '/messages', label: 'Chats', icon: MessageSquare },
  { to: '/profile', label: 'Profile', icon: UserIcon },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { user, health, logout, updatePresenceLocal } = useAuthStore();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [incomingCall, setIncomingCall] = useState<CallSessionDto | null>(null);
  const [activeCall, setActiveCall] = useState<CallSessionDto | null>(null);
  const [activeCallTitle, setActiveCallTitle] = useState<string>('Voice Call');

  const voice = useWebRtcVoice({ currentUserId: user?.id ?? null });
  const startVoiceCallRef = useRef(voice.startDirectOrGroupCall);
  useEffect(() => {
    startVoiceCallRef.current = voice.startDirectOrGroupCall;
  }, [voice.startDirectOrGroupCall]);

  const loadNotifications = useCallback(() => {
    if (!user) return;
    apiClient.notifications
      .list({ limit: 25 })
      .then((res) => {
        setNotifications(res.notifications);
        setUnreadNotifications(res.unreadCount);
      })
      .catch(() => undefined);
  }, [user]);

  useEffect(() => {
    if (!user) {
      return;
    }

    let mounted = true;
    apiClient.notifications
      .list({ limit: 25 })
      .then((res) => {
        if (!mounted) return;
        setNotifications(res.notifications);
        setUnreadNotifications(res.unreadCount);
      })
      .catch(() => undefined);

    let cleanupSocket: (() => void) | null = null;
    void connectWebSocket().then((socket) => {
      if (!mounted || !socket) return;
      const onNotif = (notif: NotificationDto) => {
        setNotifications((prev) => [notif, ...prev.filter((n) => n.id !== notif.id)].slice(0, 30));
        setUnreadNotifications((c) => c + 1);
        showToast({ title: notif.title, description: notif.body, variant: 'info' });
      };
      const onReminder = (payload: { roomName: string; inviteCode: string }) => {
        showToast({
          title: `Upcoming Watch Party: ${payload.roomName}`,
          description: `Invite code ${payload.inviteCode}`,
          variant: 'info',
        });
        loadNotifications();
      };
      const onCallInvite = (call: CallSessionDto) => {
        if (call.initiatorId !== user.id) {
          setIncomingCall(call);
        }
      };
      const onCallState = (call: CallSessionDto) => {
        if (call.status === 'ENDED' || call.status === 'DECLINED' || call.status === 'MISSED') {
          setIncomingCall((prev) => (prev?.id === call.id ? null : prev));
          setActiveCall((prev) => (prev?.id === call.id ? null : prev));
        } else if (call.status === 'ACTIVE') {
          setActiveCall((prev) => (prev?.id === call.id ? call : prev));
        }
      };
      const onCallEnd = (payload: { callId?: string }) => {
        if (payload?.callId) {
          setIncomingCall((prev) => (prev?.id === payload.callId ? null : prev));
          setActiveCall((prev) => (prev?.id === payload.callId ? null : prev));
        }
      };

      socket.on(SOCKET_EVENTS.NOTIFICATION_NEW, onNotif);
      socket.on(SOCKET_EVENTS.ROOM_REMINDER, onReminder);
      socket.on(SOCKET_EVENTS.CALL_INVITE, onCallInvite);
      socket.on(SOCKET_EVENTS.CALL_STATE, onCallState);
      socket.on(SOCKET_EVENTS.CALL_END, onCallEnd);

      cleanupSocket = () => {
        socket.off(SOCKET_EVENTS.NOTIFICATION_NEW, onNotif);
        socket.off(SOCKET_EVENTS.ROOM_REMINDER, onReminder);
        socket.off(SOCKET_EVENTS.CALL_INVITE, onCallInvite);
        socket.off(SOCKET_EVENTS.CALL_STATE, onCallState);
        socket.off(SOCKET_EVENTS.CALL_END, onCallEnd);
      };
    });

    const unsubStartCall = subscribeStartVoiceCall((req) => {
      void startVoiceCallRef
        .current(req.conversationId, req.callType)
        .then((call) => {
          setActiveCall(call);
          setActiveCallTitle(req.title);
          showToast({ title: `Calling ${req.title}...`, variant: 'info' });
        })
        .catch((err) => {
          showToast({
            title: 'Voice call unavailable',
            description: err instanceof Error ? err.message : 'Check microphone access',
            variant: 'error',
          });
        });
    });

    return () => {
      mounted = false;
      unsubStartCall();
      cleanupSocket?.();
    };
  }, [user, loadNotifications, showToast]);

  const avatarSrc = resolveAvatarUrl(user?.profile.avatarUrl);

  const handleStatusChange = async (nextStatus: PresenceStatus) => {
    if (!user) return;
    try {
      await apiClient.users.updateStatus({ presenceStatus: nextStatus });
      updatePresenceLocal(nextStatus);
      showToast({
        title: 'Status updated',
        description: `Presence is now set to ${nextStatus.replace(/_/g, ' ').toLowerCase()}.`,
        variant: 'success',
      });
    } catch {
      showToast({
        title: 'Could not update status',
        description: 'Verify your connection to the FlickFusion API.',
        variant: 'error',
      });
    }
  };

  const handleLogout = async () => {
    disconnectWebSocket();
    await logout();
    showToast({
      title: 'Signed out safely',
      description: 'Your current session has been revoked.',
      variant: 'info',
    });
    navigate('/login');
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    navigate(`/discover?q=${encodeURIComponent(searchQuery.trim())}`);
  };

  return (
    <div className="flex min-h-screen bg-[#0B0D17] text-[#F8FAFC]">
      {/* Desktop / Tablet Sidebar */}
      <aside
        className={`hidden border-r border-white/10 bg-[#131625] transition-all duration-200 md:flex md:flex-col ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
          <Link to="/" className="overflow-hidden">
            <FlickFusionLogo size={34} showWordmark={!sidebarCollapsed} />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="rounded-lg p-2 text-[#94A3B8] transition hover:bg-white/5 hover:text-[#F8FAFC]"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary sidebar navigation">
          {DESKTOP_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-gradient-to-r from-[#8B5CF6]/20 to-[#EC4899]/10 text-[#F8FAFC] ring-1 ring-[#8B5CF6]/40'
                      : 'text-[#94A3B8] hover:bg-white/5 hover:text-[#F8FAFC]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span>{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          {user ? (
            <div className="rounded-xl bg-[#1C2033] p-2.5">
              <Link to="/profile" className="flex items-center gap-2.5">
                {avatarSrc ? (
                  <img
                    src={avatarSrc}
                    alt={user.profile.displayName}
                    className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-[#8B5CF6]/50"
                  />
                ) : (
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] text-sm font-bold text-white">
                    {user.profile.displayName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                {!sidebarCollapsed && (
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                      {user.profile.displayName}
                    </p>
                    <PresenceBadge status={user.profile.presenceStatus} />
                  </div>
                )}
              </Link>
              {!sidebarCollapsed && (
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/5 pt-2">
                  <select
                    aria-label="Set presence status"
                    value={user.profile.presenceStatus}
                    onChange={(e) => void handleStatusChange(e.target.value as PresenceStatus)}
                    className="w-full rounded-lg bg-[#131625] px-2 py-1 text-xs text-[#94A3B8] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
                  >
                    <option value="ONLINE">Online</option>
                    <option value="AWAY">Away</option>
                    <option value="DO_NOT_DISTURB">Do Not Disturb</option>
                    <option value="OFFLINE">Appear Offline</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="rounded-lg p-1.5 text-[#94A3B8] transition hover:bg-red-500/15 hover:text-[#EF4444]"
                    title="Sign out"
                    aria-label="Sign out"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link
              to="/login"
              className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-3 py-2.5 text-sm font-semibold text-white transition hover:opacity-95"
            >
              <LogIn className="h-4 w-4" />
              {!sidebarCollapsed && <span>Sign In</span>}
            </Link>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-white/10 bg-[#0B0D17]/85 px-3 backdrop-blur-md md:gap-3 md:px-6">
          <div className="flex shrink-0 items-center md:hidden">
            <Link to="/">
              <FlickFusionLogo size={28} showWordmark />
            </Link>
          </div>

          <form onSubmit={handleSearchSubmit} className="relative hidden max-w-md flex-1 sm:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search titles, rooms, or friends..."
              className="w-full rounded-xl bg-[#131625] py-2 pl-9 pr-4 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 transition focus:ring-[#8B5CF6]"
            />
          </form>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {health && (
              <span
                className="hidden items-center gap-1.5 rounded-full bg-[#131625] px-2.5 py-1 text-[11px] font-medium text-[#94A3B8] ring-1 ring-white/10 lg:inline-flex"
                title={`Database: ${health.dependencies.database}, Redis: ${health.dependencies.redis}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    health.dependencies.database === 'connected' ? 'bg-[#22C55E]' : 'bg-amber-400'
                  }`}
                />
                API {health.dependencies.database === 'connected' ? 'Online' : 'Degraded'}
              </span>
            )}

            <button
              type="button"
              onClick={() => navigate('/rooms?create=1')}
              aria-label="Quick Create Room"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-2.5 py-1.5 text-xs font-semibold text-white shadow-glow transition hover:opacity-95 sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-sm"
            >
              <Plus className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
              <span className="sm:hidden">Room</span>
              <span className="hidden sm:inline">Quick Create Room</span>
            </button>

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next = !showNotifications;
                  setShowNotifications(next);
                  if (next) loadNotifications();
                }}
                className="relative rounded-xl bg-[#131625] p-2 text-[#94A3B8] ring-1 ring-white/10 transition hover:text-[#F8FAFC] sm:p-2.5"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {user && (unreadNotifications > 0 || !user.emailVerified) && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#EC4899] px-1 text-[10px] font-bold text-white">
                    {unreadNotifications > 0 ? unreadNotifications : '!'}
                  </span>
                )}
              </button>

              {showNotifications && user && (
                <div className="ff-glass absolute right-0 mt-2 w-80 rounded-2xl p-4 shadow-card">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#F8FAFC]">
                      Notifications ({unreadNotifications})
                    </h3>
                    <div className="flex items-center gap-2">
                      {unreadNotifications > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void apiClient.notifications.markAllRead().then(() => {
                              setUnreadNotifications(0);
                              setNotifications((prev) =>
                                prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })),
                              );
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A855F7] hover:underline"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          Mark read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowNotifications(false)}
                        className="text-[#94A3B8] hover:text-[#F8FAFC]"
                        aria-label="Close notifications"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1 text-xs">
                    {user && !user.emailVerified && (
                      <Link
                        to="/verify-email"
                        onClick={() => setShowNotifications(false)}
                        className="block rounded-xl bg-[#1C2033] p-3 text-[#F8FAFC] ring-1 ring-[#8B5CF6]/40"
                      >
                        <p className="font-semibold text-[#A855F7]">Verify your email</p>
                        <p className="mt-0.5 text-[#94A3B8]">
                          Complete verification to unlock full account recovery & alerts.
                        </p>
                      </Link>
                    )}

                    {notifications.length === 0 ? (
                      <p className="rounded-xl bg-[#1C2033]/60 p-3 text-[#94A3B8]">
                        No notifications yet. Friend requests, room reminders, and calls will appear here.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`rounded-xl p-3 ring-1 transition ${
                            n.readAt
                              ? 'bg-[#131625]/70 ring-white/5'
                              : 'bg-[#1C2033] ring-[#8B5CF6]/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (!n.readAt) {
                                  void apiClient.notifications.markRead(n.id).then(() => {
                                    setUnreadNotifications((c) => Math.max(0, c - 1));
                                    setNotifications((prev) =>
                                      prev.map((item) =>
                                        item.id === n.id
                                          ? { ...item, readAt: new Date().toISOString() }
                                          : item,
                                      ),
                                    );
                                  });
                                }
                                const p = n.payload ?? {};
                                if (typeof p.roomId === 'string') {
                                  navigate(`/rooms/${p.roomId}`);
                                } else if (typeof p.conversationId === 'string') {
                                  navigate(`/messages?c=${p.conversationId}`);
                                } else if (typeof p.mediaId === 'string') {
                                  navigate(`/watch/${p.mediaId}`);
                                } else if (n.type === 'FRIEND_REQUEST' || n.type === 'FRIEND_ACCEPTED') {
                                  navigate('/friends');
                                }
                                setShowNotifications(false);
                              }}
                              className="flex-1 text-left"
                            >
                              <p className="font-semibold text-[#F8FAFC]">{n.title}</p>
                              <p className="mt-0.5 line-clamp-2 text-[11px] text-[#94A3B8]">{n.body}</p>
                            </button>
                            <button
                              type="button"
                              aria-label="Delete notification"
                              onClick={() =>
                                void apiClient.notifications.remove(n.id).then(() => {
                                  setNotifications((prev) => prev.filter((item) => item.id !== n.id));
                                  if (!n.readAt) setUnreadNotifications((c) => Math.max(0, c - 1));
                                })
                              }
                              className="text-[#64748B] hover:text-[#EF4444]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {!user ? (
              <Link
                to="/login"
                className="shrink-0 whitespace-nowrap rounded-xl bg-[#1C2033] px-2.5 py-1.5 text-xs font-semibold text-[#F8FAFC] ring-1 ring-white/10 transition hover:ring-[#8B5CF6] md:hidden"
              >
                Sign In
              </Link>
            ) : (
              <Link to="/profile" className="md:hidden">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white">
                  {user.profile.displayName.slice(0, 1).toUpperCase()}
                </div>
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1">
          {user && incomingCall && (
            <div className="border-b border-[#22C55E]/30 bg-[#131625] px-4 py-3">
              <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#22C55E]/20 text-[#22C55E]">
                    <Phone className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#F8FAFC]">
                      Incoming {incomingCall.callType === 'GROUP_VOICE' ? 'Group ' : ''}Voice Call from{' '}
                      {incomingCall.initiator.displayName}
                    </p>
                    <p className="text-[11px] text-[#94A3B8]">
                      @{incomingCall.initiator.username} · WebRTC Audio
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const c = incomingCall;
                      setIncomingCall(null);
                      void voice
                        .acceptIncomingCall(c.id)
                        .then((accepted) => {
                          setActiveCall(accepted);
                          setActiveCallTitle(c.initiator.displayName);
                        })
                        .catch((err) => {
                          showToast({
                            title: 'Unable to answer call',
                            description: err instanceof Error ? err.message : 'Check microphone',
                            variant: 'error',
                          });
                        });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#22C55E] px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const c = incomingCall;
                      setIncomingCall(null);
                      void apiClient.calls.decline(c.id).catch(() => undefined);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#EF4444]/20 px-3.5 py-1.5 text-xs font-semibold text-[#FCA5A5]"
                  >
                    <PhoneOff className="h-3.5 w-3.5" />
                    Decline
                  </button>
                </div>
              </div>
            </div>
          )}

          {user && activeCall && voice.voiceActive && (
            <div className="border-b border-[#8B5CF6]/30 bg-[#1C2033] px-4 py-2.5">
              <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      voice.isSpeaking ? 'bg-[#22C55E]' : 'bg-[#8B5CF6]'
                    }`}
                  />
                  <div>
                    <p className="text-xs font-bold text-[#F8FAFC]">
                      Voice Call · {activeCallTitle}
                    </p>
                    <p className="text-[11px] text-[#94A3B8]">
                      Status: {voice.voiceStatus}
                      {voice.iceConfig?.turnConfigured ? ' (STUN/TURN)' : ' (STUN P2P)'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeCall.participantIds
                    .filter((pid) => pid !== user?.id)
                    .map((pid) => (
                      <label key={pid} className="inline-flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
                        <Volume2 className="h-3.5 w-3.5 text-[#A855F7]" />
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round((voice.peerVolumes[pid] ?? 1) * 100)}
                          onChange={(e) =>
                            voice.setParticipantVolume(pid, Number(e.target.value) / 100)
                          }
                          className="w-16 accent-[#8B5CF6]"
                          aria-label="Participant volume"
                        />
                      </label>
                    ))}
                  <button
                    type="button"
                    onClick={voice.toggleMute}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                      voice.isMuted ? 'bg-amber-500/20 text-amber-300' : 'bg-[#131625] text-white'
                    }`}
                  >
                    {voice.isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    <span>{voice.isMuted ? 'Unmute' : 'Mute'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCall(null);
                      void voice.endActiveCall();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <PhoneOff className="h-3.5 w-3.5" />
                    <span>End Call</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-white/10 bg-[#131625]/95 backdrop-blur-md md:hidden"
      >
        {MOBILE_BOTTOM_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition ${
                  isActive ? 'text-[#A855F7]' : 'text-[#94A3B8]'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}

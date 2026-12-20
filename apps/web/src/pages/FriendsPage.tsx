import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Ban,
  Check,
  Film,
  Flag,
  MessageSquare,
  Search,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import type {
  BlockedUserDto,
  FriendActivityItemDto,
  FriendRequestDto,
  FriendSummaryDto,
  UserSearchResultDto,
} from '@flickfusion/shared-types';
import { formatDuration } from '@flickfusion/config';
import { PresenceBadge } from '../components/ui/PresenceBadge';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/toastContext';
import { apiClient, resolveMediaAssetUrl } from '../lib/api';
import { useAuthStore } from '../store/authStore';

export function FriendsPage() {
  const { user } = useAuthStore();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UserSearchResultDto[]>([]);
  const [friends, setFriends] = useState<FriendSummaryDto[]>([]);
  const [incoming, setIncoming] = useState<FriendRequestDto[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequestDto[]>([]);
  const [blocked, setBlocked] = useState<BlockedUserDto[]>([]);
  const [activity, setActivity] = useState<FriendActivityItemDto[]>([]);
  const [loading, setLoading] = useState(Boolean(user));

  const fetchSocialSnapshot = useCallback(async () => {
    const [frRes, reqRes, blkRes, actRes] = await Promise.all([
      apiClient.friends.list(),
      apiClient.friends.listRequests(),
      apiClient.friends.listBlocked(),
      apiClient.friends.activity(),
    ]);
    return {
      friends: frRes.friends,
      incoming: reqRes.incoming,
      outgoing: reqRes.outgoing,
      blocked: blkRes.blocked,
      activity: actRes.activity,
    };
  }, []);

  const loadSocial = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const snap = await fetchSocialSnapshot();
      setFriends(snap.friends);
      setIncoming(snap.incoming);
      setOutgoing(snap.outgoing);
      setBlocked(snap.blocked);
      setActivity(snap.activity);
    } catch {
      showToast({ title: 'Could not load friends list', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [user, fetchSocialSnapshot, showToast]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetchSocialSnapshot()
      .then((snap) => {
        if (!active) return;
        setFriends(snap.friends);
        setIncoming(snap.incoming);
        setOutgoing(snap.outgoing);
        setBlocked(snap.blocked);
        setActivity(snap.activity);
      })
      .catch(() => {
        if (active) showToast({ title: 'Could not load friends list', variant: 'error' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, fetchSocialSnapshot, showToast]);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl p-6 text-center md:p-10">
        <div className="ff-glass rounded-3xl p-8">
          <Users className="mx-auto h-10 w-10 text-[#8B5CF6]" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">Friends</h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Sign in to add friends, view online activity, and start watch parties or direct chats.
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

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await apiClient.friends.searchUsers(query.trim());
      setSearchResults(res.users);
    } catch {
      showToast({ title: 'Search failed', variant: 'error' });
    }
  };

  const handleStartChat = async (friendId: string) => {
    try {
      const res = await apiClient.conversations.createDirect({ recipientUserId: friendId });
      navigate(`/messages?c=${encodeURIComponent(res.conversation.id)}`);
    } catch (err) {
      showToast({
        title: 'Cannot open chat',
        description: err instanceof FlickFusionApiError ? err.message : 'Try again',
        variant: 'error',
      });
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">Friends & Activity</h1>
        <p className="text-xs text-[#94A3B8]">
          Connect with friends, manage requests, message directly, and control privacy blocks.
        </p>
      </div>

      {/* User Search */}
      <div className="ff-glass space-y-4 rounded-2xl p-5">
        <form onSubmit={(e) => void handleSearch(e)} className="flex flex-wrap gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people by username or display name (e.g. alex_cinema)..."
              className="w-full rounded-xl bg-[#131625] py-2.5 pl-9 pr-3 text-xs text-[#F8FAFC] ring-1 ring-white/10"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2.5 text-xs font-semibold text-white"
          >
            Find Friends
          </button>
        </form>

        {searchResults.length > 0 && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {searchResults.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[#131625] p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#F8FAFC]">{u.displayName}</p>
                  <p className="text-xs text-[#94A3B8]">@{u.username}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {u.isBlocked ? (
                    <span className="text-xs text-[#EF4444]">Blocked</span>
                  ) : u.isFriend ? (
                    <button
                      type="button"
                      onClick={() => void handleStartChat(u.id)}
                      className="rounded-lg bg-[#1C2033] px-3 py-1.5 text-xs font-semibold text-[#A855F7]"
                    >
                      Message
                    </button>
                  ) : u.outgoingRequestId ? (
                    <span className="text-xs text-[#94A3B8]">Pending</span>
                  ) : u.incomingRequestId ? (
                    <button
                      type="button"
                      onClick={() =>
                        void apiClient.friends
                          .acceptRequest(u.incomingRequestId!)
                          .then(() => {
                            showToast({ title: 'Friend request accepted', variant: 'success' });
                            setSearchResults([]);
                            void loadSocial();
                          })
                      }
                      className="rounded-lg bg-[#22C55E] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Accept
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        void apiClient.friends
                          .sendRequest({ targetUserId: u.id })
                          .then(() => {
                            showToast({ title: `Request sent to @${u.username}`, variant: 'success' });
                            void handleSearch({ preventDefault: () => undefined } as React.FormEvent);
                            void loadSocial();
                          })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Add Friend
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Friend Requests */}
      {(incoming.length > 0 || outgoing.length > 0) && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="ff-glass space-y-3 rounded-2xl p-5">
            <h2 className="font-display text-sm font-bold text-[#F8FAFC]">
              Incoming Requests ({incoming.length})
            </h2>
            {incoming.length === 0 ? (
              <p className="text-xs text-[#64748B]">No incoming requests.</p>
            ) : (
              incoming.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[#131625] p-3"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#F8FAFC]">{req.sender.displayName}</p>
                    <p className="text-[11px] text-[#94A3B8]">@{req.sender.username}</p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void apiClient.friends.acceptRequest(req.id).then(loadSocial)}
                      className="rounded-lg bg-[#22C55E] p-1.5 text-white"
                      aria-label="Accept request"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void apiClient.friends.rejectRequest(req.id).then(loadSocial)}
                      className="rounded-lg bg-[#1C2033] p-1.5 text-[#94A3B8]"
                      aria-label="Reject request"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="ff-glass space-y-3 rounded-2xl p-5">
            <h2 className="font-display text-sm font-bold text-[#F8FAFC]">
              Sent Requests ({outgoing.length})
            </h2>
            {outgoing.length === 0 ? (
              <p className="text-xs text-[#64748B]">No pending outgoing requests.</p>
            ) : (
              outgoing.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[#131625] p-3"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#F8FAFC]">
                      {req.receiver.displayName}
                    </p>
                    <p className="text-[11px] text-[#94A3B8]">@{req.receiver.username}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void apiClient.friends.rejectRequest(req.id).then(loadSocial)}
                    className="rounded-lg bg-[#1C2033] px-2.5 py-1 text-xs text-[#94A3B8]"
                  >
                    Cancel
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Friends Grid */}
      <div className="space-y-3">
        <h2 className="font-display text-lg font-bold text-[#F8FAFC]">
          Your Friends ({friends.length})
        </h2>
        {loading ? (
          <Skeleton className="h-40 w-full" />
        ) : friends.length === 0 ? (
          <div className="ff-glass rounded-2xl p-8 text-center">
            <p className="text-sm font-semibold text-[#F8FAFC]">No friends yet</p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Search for <code>alex_cinema</code> or your friends’ usernames above to connect.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {friends.map((f) => (
              <div
                key={f.id}
                className="ff-card-hover flex flex-col justify-between rounded-2xl border border-white/10 bg-[#1C2033] p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-sm font-bold text-[#F8FAFC]">
                        {f.displayName}
                      </p>
                      <p className="text-xs text-[#94A3B8]">@{f.username}</p>
                    </div>
                    <PresenceBadge status={f.presenceStatus} />
                  </div>
                  {f.bio && <p className="mt-2 line-clamp-2 text-xs text-[#94A3B8]">{f.bio}</p>}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-3">
                  <button
                    type="button"
                    onClick={() => void handleStartChat(f.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#8B5CF6]/20 px-3 py-1.5 text-xs font-semibold text-[#A855F7]"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Message
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        void apiClient.friends
                          .report({
                            targetUserId: f.id,
                            targetType: 'USER',
                            targetId: f.id,
                            reason: 'User reported from friends list',
                          })
                          .then(() => showToast({ title: 'Report submitted', variant: 'info' }))
                      }
                      className="rounded-lg p-1.5 text-[#64748B] hover:text-amber-400"
                      title="Report user"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void apiClient.friends.block({ targetUserId: f.id }).then(() => {
                          showToast({ title: `Blocked @${f.username}`, variant: 'info' });
                          void loadSocial();
                        })
                      }
                      className="rounded-lg p-1.5 text-[#64748B] hover:text-[#EF4444]"
                      title="Block user"
                    >
                      <Ban className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void apiClient.friends.removeFriend(f.id).then(() => {
                          showToast({ title: `Removed @${f.username}`, variant: 'info' });
                          void loadSocial();
                        })
                      }
                      className="rounded-lg p-1.5 text-[#64748B] hover:text-[#EF4444]"
                      title="Remove friend"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Friend Activity */}
      {activity.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-display text-lg font-bold text-[#F8FAFC]">Friend Activity</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {activity.map((item, idx) => (
              <div
                key={`${item.friend.id}-${item.media.id}-${idx}`}
                className="ff-glass flex items-center gap-3 rounded-2xl p-3.5"
              >
                {item.media.thumbnailUrl ? (
                  <img
                    src={resolveMediaAssetUrl(item.media.thumbnailUrl) ?? undefined}
                    alt={item.media.title}
                    className="h-14 w-24 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-24 shrink-0 items-center justify-center rounded-lg bg-[#131625] text-[#64748B]">
                    <Film className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#A855F7]">
                    {item.friend.displayName} watched
                  </p>
                  <p className="truncate text-sm font-bold text-[#F8FAFC]">{item.media.title}</p>
                  <p className="text-[11px] text-[#94A3B8]">
                    Paused at {formatDuration(item.positionSec)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Blocked Users */}
      {blocked.length > 0 && (
        <div className="ff-glass space-y-3 rounded-2xl p-5">
          <h2 className="font-display text-sm font-bold text-[#F8FAFC]">
            Blocked Users ({blocked.length})
          </h2>
          {blocked.map((b) => (
            <div
              key={b.id}
              className="flex items-center justify-between rounded-xl bg-[#131625] px-3.5 py-2.5 text-xs"
            >
              <span className="text-[#F8FAFC]">
                {b.displayName} (@{b.username})
              </span>
              <button
                type="button"
                onClick={() => void apiClient.friends.unblock(b.blockedUserId).then(loadSocial)}
                className="rounded-lg bg-[#1C2033] px-3 py-1 text-xs font-semibold text-[#22C55E]"
              >
                Unblock
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

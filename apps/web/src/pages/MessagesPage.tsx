import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCheck,
  Edit3,
  Flag,
  Image as ImageIcon,
  MessageSquare,
  Phone,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import {
  SOCKET_EVENTS,
  type ConversationDto,
  type FriendSummaryDto,
  type MessageDto,
} from '@flickfusion/shared-types';
import type { Socket } from 'socket.io-client';
import { PresenceBadge } from '../components/ui/PresenceBadge';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/toastContext';
import { apiClient, resolveMediaAssetUrl } from '../lib/api';
import { triggerStartVoiceCall } from '../lib/callEvents';
import { connectWebSocket } from '../lib/socket';
import { useAuthStore } from '../store/authStore';

const REACTION_EMOJIS = ['👍', '❤️', '😂', '🔥', '😮'] as const;

export function MessagesPage() {
  const { user } = useAuthStore();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const [conversations, setConversations] = useState<ConversationDto[]>([]);
  const [friends, setFriends] = useState<FriendSummaryDto[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(searchParams.get('c'));
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingList, setLoadingList] = useState(Boolean(user));
  const [msgText, setMsgText] = useState('');
  const [searchMsgQuery, setSearchMsgQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MessageDto[] | null>(null);
  const [replyTo, setReplyTo] = useState<MessageDto | null>(null);
  const [editingMsg, setEditingMsg] = useState<MessageDto | null>(null);
  const [typingLabel, setTypingLabel] = useState<string | null>(null);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupMemberIds, setGroupMemberIds] = useState<string[]>([]);

  const socketRef = useRef<Socket | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) ?? null,
    [conversations, activeConvId],
  );

  const fetchConversationsSnapshot = useCallback(async () => {
    const [convRes, frRes] = await Promise.all([
      apiClient.conversations.list(),
      apiClient.friends.list(),
    ]);
    return {
      conversations: convRes.conversations,
      friends: frRes.friends,
    };
  }, []);

  const loadConversations = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);
    try {
      const snap = await fetchConversationsSnapshot();
      setConversations(snap.conversations);
      setFriends(snap.friends);
      if (!activeConvId && snap.conversations[0]) {
        setActiveConvId(snap.conversations[0].id);
      }
    } catch {
      showToast({ title: 'Could not load conversations', variant: 'error' });
    } finally {
      setLoadingList(false);
    }
  }, [user, activeConvId, fetchConversationsSnapshot, showToast]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetchConversationsSnapshot()
      .then((snap) => {
        if (!active) return;
        setConversations(snap.conversations);
        setFriends(snap.friends);
        setActiveConvId((prev) => prev ?? snap.conversations[0]?.id ?? null);
      })
      .catch(() => {
        if (active) showToast({ title: 'Could not load conversations', variant: 'error' });
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });
    return () => {
      active = false;
    };
  }, [user, fetchConversationsSnapshot, showToast]);

  useEffect(() => {
    if (!activeConvId) return;
    let active = true;
    apiClient.messages
      .list(activeConvId, { limit: 50 })
      .then((res) => {
        if (!active) return;
        setMessages(res.messages);
        setHasMore(res.hasMore);
        setSearchResults(null);
        void apiClient.messages.markRead(activeConvId).catch(() => undefined);
        setConversations((prev) =>
          prev.map((c) => (c.id === activeConvId ? { ...c, unreadCount: 0 } : c)),
        );
      })
      .catch(() => {
        if (active) showToast({ title: 'Could not load messages', variant: 'error' });
      });
    return () => {
      active = false;
    };
  }, [activeConvId, showToast]);

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    let cleanupHandlers: (() => void) | null = null;

    void connectWebSocket().then((socket) => {
      if (!mounted || !socket) return;
      socketRef.current = socket;

      const syncActiveThread = () => {
        if (!activeConvId) return;
        socket.emit('chat:join', { conversationId: activeConvId });
        void apiClient.messages
          .list(activeConvId, { limit: 50 })
          .then((res) => {
            if (!mounted) return;
            setMessages(res.messages);
            setHasMore(res.hasMore);
          })
          .catch(() => undefined);
      };
      if (activeConvId && socket.connected) {
        socket.emit('chat:join', { conversationId: activeConvId });
      }
      const onConnect = () => {
        syncActiveThread();
      };

      const onMsg = (msg: MessageDto) => {
        if (msg.conversationId === activeConvId) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (msg.senderId !== user.id) {
            void apiClient.messages.markRead(msg.conversationId).catch(() => undefined);
          }
        }
        void apiClient.conversations
          .list()
          .then((res) => setConversations(res.conversations))
          .catch(() => undefined);
      };

      const onEdited = (msg: MessageDto) => {
        if (msg.conversationId === activeConvId) {
          setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
        }
      };

      const onDeleted = (payload: { conversationId: string; message: MessageDto }) => {
        if (payload.conversationId === activeConvId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === payload.message.id ? payload.message : m)),
          );
        }
      };

      const onReaction = (msg: MessageDto) => {
        if (msg.conversationId === activeConvId) {
          setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
        }
      };

      const onRead = (payload: { conversationId: string; userId: string; readAt: string }) => {
        if (payload.conversationId === activeConvId) {
          setMessages((prev) =>
            prev.map((m) => ({
              ...m,
              receipts: m.receipts.map((r) =>
                r.userId === payload.userId ? { ...r, readAt: payload.readAt } : r,
              ),
            })),
          );
        }
      };

      const onTyping = (payload: {
        conversationId: string;
        displayName: string;
        isTyping: boolean;
      }) => {
        if (payload.conversationId === activeConvId) {
          setTypingLabel(payload.isTyping ? `${payload.displayName} is typing...` : null);
        }
      };

      socket.on('connect', onConnect);
      socket.on(SOCKET_EVENTS.CHAT_MESSAGE, onMsg);
      socket.on(SOCKET_EVENTS.CHAT_EDITED, onEdited);
      socket.on(SOCKET_EVENTS.CHAT_DELETED, onDeleted);
      socket.on(SOCKET_EVENTS.CHAT_REACTION, onReaction);
      socket.on(SOCKET_EVENTS.CHAT_READ, onRead);
      socket.on(SOCKET_EVENTS.CHAT_TYPING, onTyping);

      cleanupHandlers = () => {
        socket.off('connect', onConnect);
        socket.off(SOCKET_EVENTS.CHAT_MESSAGE, onMsg);
        socket.off(SOCKET_EVENTS.CHAT_EDITED, onEdited);
        socket.off(SOCKET_EVENTS.CHAT_DELETED, onDeleted);
        socket.off(SOCKET_EVENTS.CHAT_REACTION, onReaction);
        socket.off(SOCKET_EVENTS.CHAT_READ, onRead);
        socket.off(SOCKET_EVENTS.CHAT_TYPING, onTyping);
      };
    });

    return () => {
      mounted = false;
      cleanupHandlers?.();
    };
  }, [user, activeConvId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages.length]);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl p-6 text-center md:p-10">
        <div className="ff-glass rounded-3xl p-8">
          <MessageSquare className="mx-auto h-10 w-10 text-[#8B5CF6]" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">Messages</h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Sign in to chat one-to-one or in groups with real-time read receipts and reactions.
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

  const getConversationTitle = (conv: ConversationDto) => {
    if (conv.title) return conv.title;
    const other = conv.members.find((m) => (m.userId ?? m.id) !== user.id);
    return other ? other.displayName : 'Conversation';
  };

  const handleLoadOlder = async () => {
    if (!activeConvId || !messages[0]) return;
    const res = await apiClient.messages.list(activeConvId, {
      before: messages[0].createdAt,
      limit: 50,
    });
    setMessages((prev) => [...res.messages, ...prev]);
    setHasMore(res.hasMore);
  };

  const handleSendOrEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !msgText.trim()) return;
    try {
      if (editingMsg) {
        const res = await apiClient.messages.edit(editingMsg.id, { content: msgText.trim() });
        setMessages((prev) => prev.map((m) => (m.id === res.message.id ? res.message : m)));
        setEditingMsg(null);
      } else {
        const mod = await apiClient.ai
          .moderateMessage({ content: msgText.trim() })
          .catch(() => null);
        if (mod?.flagged) {
          showToast({
            title: 'AI Moderation Advisory',
            description: mod.explanation,
            variant: 'info',
          });
        }
        const res = await apiClient.messages.send(activeConvId, {
          type: 'TEXT',
          content: msgText.trim(),
          ...(replyTo ? { replyToId: replyTo.id } : {}),
        });
        setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
        void apiClient.conversations
          .list()
          .then((convRes) => setConversations(convRes.conversations))
          .catch(() => undefined);
        setReplyTo(null);
      }
      setMsgText('');
      socketRef.current?.emit(SOCKET_EVENTS.CHAT_TYPING, {
        conversationId: activeConvId,
        isTyping: false,
      });
    } catch (err) {
      showToast({
        title: 'Message failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Try again',
        variant: 'error',
      });
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId) return;
    const form = new FormData();
    form.append('attachment', file);
    if (replyTo) form.append('replyToId', replyTo.id);
    try {
      const res = await apiClient.messages.uploadAttachment(activeConvId, form);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setReplyTo(null);
    } catch (err) {
      showToast({
        title: 'Image attachment failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Use JPEG, PNG or WebP',
        variant: 'error',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleSearchMessages = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId) return;
    if (!searchMsgQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const res = await apiClient.messages.search(activeConvId, searchMsgQuery.trim());
    setSearchResults(res.messages);
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupTitle.trim() || groupMemberIds.length === 0) return;
    try {
      const res = await apiClient.conversations.createGroup({
        title: groupTitle.trim(),
        memberIds: groupMemberIds,
      });
      setShowGroupModal(false);
      setGroupTitle('');
      setGroupMemberIds([]);
      await loadConversations();
      setActiveConvId(res.conversation.id);
    } catch (err) {
      showToast({
        title: 'Group creation failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Check members',
        variant: 'error',
      });
    }
  };

  const visibleMessages = searchResults ?? messages;

  return (
    <div className="mx-auto max-w-7xl p-4 md:p-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Conversation List */}
        <div className="ff-glass flex h-[620px] flex-col rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h1 className="font-display text-lg font-bold text-[#F8FAFC]">Messages</h1>
            <button
              type="button"
              onClick={() => setShowGroupModal(true)}
              className="inline-flex items-center gap-1 rounded-xl bg-[#8B5CF6]/20 px-2.5 py-1.5 text-xs font-semibold text-[#A855F7]"
            >
              <Plus className="h-3.5 w-3.5" />
              Group
            </button>
          </div>

          {friends.length > 0 && (
            <div className="mb-3">
              <select
                aria-label="Start chat with friend"
                defaultValue=""
                onChange={(e) => {
                  const friendId = e.target.value;
                  if (!friendId) return;
                  void apiClient.conversations
                    .createDirect({ recipientUserId: friendId })
                    .then((res) => {
                      setActiveConvId(res.conversation.id);
                      void loadConversations();
                    });
                  e.target.value = '';
                }}
                className="w-full rounded-xl bg-[#131625] px-3 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
              >
                <option value="">Start 1-on-1 chat with friend...</option>
                {friends.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.displayName} (@{f.username})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex-1 space-y-2 overflow-y-auto pr-1">
            {loadingList ? (
              <Skeleton className="h-36 w-full" />
            ) : conversations.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#64748B]">
                No conversations yet. Pick a friend above or add friends first.
              </p>
            ) : (
              conversations.map((conv) => {
                const peer = conv.members.find((m) => (m.userId ?? m.id) !== user.id);
                const active = conv.id === activeConvId;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setActiveConvId(conv.id)}
                    className={`w-full rounded-xl p-3 text-left transition ${
                      active
                        ? 'bg-[#8B5CF6]/20 ring-1 ring-[#8B5CF6]'
                        : 'bg-[#131625] hover:bg-[#1C2033]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-display text-sm font-bold text-[#F8FAFC]">
                        {getConversationTitle(conv)}
                      </span>
                      {conv.unreadCount > 0 && (
                        <span className="rounded-full bg-[#EC4899] px-2 py-0.5 text-[10px] font-bold text-white">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                    {peer && conv.type === 'DIRECT' && (
                      <div className="mt-0.5">
                        <PresenceBadge status={peer.presenceStatus} />
                      </div>
                    )}
                    <p className="mt-1 truncate text-xs text-[#94A3B8]">
                      {conv.lastMessage ? conv.lastMessage.content : 'Start chatting...'}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Conversation Thread */}
        <div className="ff-glass flex h-[620px] flex-col rounded-2xl p-4 lg:col-span-2">
          {!activeConversation ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <Users className="h-10 w-10 text-[#8B5CF6]" />
              <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">Select a Conversation</p>
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <h2 className="font-display text-base font-bold text-[#F8FAFC]">
                    {getConversationTitle(activeConversation)}
                  </h2>
                  <p className="text-[11px] text-[#94A3B8]">
                    {activeConversation.members.length} participant(s)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      triggerStartVoiceCall({
                        conversationId: activeConversation.id,
                        callType:
                          activeConversation.type === 'GROUP' ? 'GROUP_VOICE' : 'DIRECT_VOICE',
                        title: getConversationTitle(activeConversation),
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B5CF6]/20 px-3 py-1.5 text-xs font-semibold text-[#A855F7] ring-1 ring-[#8B5CF6]/30 hover:bg-[#8B5CF6]/30 hover:text-white"
                  >
                    <Phone className="h-3.5 w-3.5" /> Voice Call
                  </button>

                  <form onSubmit={(e) => void handleSearchMessages(e)} className="flex gap-1.5">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                      <input
                        type="search"
                        value={searchMsgQuery}
                        onChange={(e) => {
                          setSearchMsgQuery(e.target.value);
                          if (!e.target.value.trim()) setSearchResults(null);
                        }}
                        placeholder="Search messages..."
                        className="rounded-xl bg-[#131625] py-1.5 pl-8 pr-2.5 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                      />
                    </div>
                    <button
                      type="submit"
                      className="rounded-xl bg-[#1C2033] px-2.5 py-1.5 text-xs text-[#94A3B8] hover:text-white"
                    >
                      Find
                    </button>
                  </form>
                </div>
              </div>

              {hasMore && !searchResults && (
                <button
                  type="button"
                  onClick={() => void handleLoadOlder()}
                  className="mb-2 self-center rounded-full bg-[#1C2033] px-3 py-1 text-[11px] text-[#A855F7]"
                >
                  Load Older Messages
                </button>
              )}

              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {visibleMessages.map((msg) => {
                  const mine = msg.senderId === user.id;
                  const seenByOther = msg.receipts.some((r) => r.userId !== user.id && r.readAt);
                  return (
                    <div
                      key={msg.id}
                      className={`group flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs ${
                          mine
                            ? 'bg-gradient-to-r from-[#8B5CF6]/90 to-[#A855F7]/90 text-white'
                            : 'bg-[#131625] text-[#F8FAFC] ring-1 ring-white/10'
                        }`}
                      >
                        {!mine && (
                          <p className="mb-0.5 text-[11px] font-semibold text-[#A855F7]">
                            {msg.sender.displayName}
                          </p>
                        )}
                        {msg.replyTo && (
                          <div className="mb-1.5 rounded-lg bg-black/25 px-2 py-1 text-[11px] text-white/80">
                            Replying to @{msg.replyTo.senderUsername}: {msg.replyTo.content}
                          </div>
                        )}
                        {msg.attachmentUrl && (
                          <img
                            src={resolveMediaAssetUrl(msg.attachmentUrl) ?? undefined}
                            alt="Chat attachment"
                            className="mb-1.5 max-h-52 rounded-xl object-cover"
                          />
                        )}
                        <p className={msg.deletedAt ? 'italic opacity-70' : ''}>{msg.content}</p>

                        <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] opacity-75">
                          {msg.editedAt && <span>(edited)</span>}
                          <span>
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {mine && (
                            <CheckCheck
                              className={`h-3 w-3 ${seenByOther ? 'text-[#22C55E]' : 'text-white/60'}`}
                            />
                          )}
                        </div>
                      </div>

                      {/* Reactions + Quick Message Actions */}
                      {!msg.deletedAt && (
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {msg.reactions.map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() =>
                                void apiClient.messages.react(msg.id, { emoji: r.emoji })
                              }
                              className="rounded-full bg-[#1C2033] px-2 py-0.5 text-[11px]"
                            >
                              {r.emoji}
                            </button>
                          ))}
                          <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                            {REACTION_EMOJIS.slice(0, 3).map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void apiClient.messages.react(msg.id, { emoji: em })}
                                className="rounded px-1 text-[11px] hover:bg-[#1C2033]"
                              >
                                {em}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setReplyTo(msg)}
                              className="rounded p-1 text-[#94A3B8] hover:text-white"
                              aria-label="Reply"
                            >
                              <Reply className="h-3 w-3" />
                            </button>
                            {mine && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsg(msg);
                                  setMsgText(msg.content);
                                }}
                                className="rounded p-1 text-[#94A3B8] hover:text-white"
                                aria-label="Edit message"
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                            )}
                            {mine && (
                              <button
                                type="button"
                                onClick={() => void apiClient.messages.remove(msg.id)}
                                className="rounded p-1 text-[#94A3B8] hover:text-[#EF4444]"
                                aria-label="Delete message"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                            {!mine && (
                              <button
                                type="button"
                                onClick={() =>
                                  void apiClient.friends
                                    .report({
                                      targetUserId: msg.senderId,
                                      targetType: 'MESSAGE',
                                      targetId: msg.id,
                                      reason: 'Inappropriate message reported',
                                    })
                                    .then(() =>
                                      showToast({ title: 'Message reported', variant: 'info' }),
                                    )
                                }
                                className="rounded p-1 text-[#94A3B8] hover:text-amber-400"
                                aria-label="Report message"
                              >
                                <Flag className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {typingLabel && <p className="py-1 text-[11px] text-[#94A3B8]">{typingLabel}</p>}

              {(replyTo || editingMsg) && (
                <div className="mt-2 flex items-center justify-between rounded-xl bg-[#131625] px-3 py-1.5 text-xs text-[#A855F7]">
                  <span className="truncate">
                    {editingMsg
                      ? `Editing: ${editingMsg.content}`
                      : `Replying to @${replyTo?.sender.username}: ${replyTo?.content}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTo(null);
                      setEditingMsg(null);
                      setMsgText('');
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <form onSubmit={(e) => void handleSendOrEdit(e)} className="mt-2 flex items-center gap-2">
                <label className="cursor-pointer rounded-xl bg-[#1C2033] p-2.5 text-[#94A3B8] hover:text-white">
                  <ImageIcon className="h-4 w-4" />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleImageUpload(e)}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setMsgText((prev) => `${prev} 🎬`)}
                  className="rounded-xl bg-[#1C2033] p-2.5 text-[#94A3B8] hover:text-white"
                  aria-label="Insert emoji"
                >
                  <Smile className="h-4 w-4" />
                </button>
                <input
                  type="text"
                  value={msgText}
                  onChange={(e) => {
                    setMsgText(e.target.value);
                    socketRef.current?.emit(SOCKET_EVENTS.CHAT_TYPING, {
                      conversationId: activeConversation.id,
                      isTyping: Boolean(e.target.value.trim()),
                    });
                  }}
                  placeholder="Write a message..."
                  className="flex-1 rounded-xl bg-[#131625] px-3.5 py-2.5 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-4 py-2.5 text-xs font-semibold text-white"
                  aria-label="Send message"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {/* Create Group Modal */}
      {showGroupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleCreateGroup(e)}
            className="ff-glass w-full max-w-md space-y-4 rounded-2xl p-6"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#F8FAFC]">New Group Chat</h2>
              <button type="button" onClick={() => setShowGroupModal(false)}>
                <X className="h-5 w-5 text-[#94A3B8]" />
              </button>
            </div>
            <input
              type="text"
              value={groupTitle}
              onChange={(e) => setGroupTitle(e.target.value)}
              placeholder="Group name (e.g. Weekend Cinema Crew)"
              required
              className="w-full rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
            />
            <div className="max-h-48 space-y-2 overflow-y-auto">
              {friends.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">Add friends first to start a group chat.</p>
              ) : (
                friends.map((f) => {
                  const checked = groupMemberIds.includes(f.id);
                  return (
                    <label
                      key={f.id}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-[#131625] p-2.5 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setGroupMemberIds((prev) =>
                            e.target.checked ? [...prev, f.id] : prev.filter((id) => id !== f.id),
                          )
                        }
                        className="accent-[#8B5CF6]"
                      />
                      <span className="text-[#F8FAFC]">
                        {f.displayName} (@{f.username})
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] py-2.5 text-xs font-semibold text-white"
            >
              Create Group
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlickFusionApiError } from '@flickfusion/api-client';
import {
  SOCKET_EVENTS,
  type ConversationDto,
  type FriendRequestDto,
  type FriendSummaryDto,
  type MessageDto,
  type UserSearchResultDto,
} from '@flickfusion/shared-types';
import type { Socket } from 'socket.io-client';
import { mobileApiClient, resolveMobileAssetUrl } from '../../src/lib/api';
import { connectMobileSocket } from '../../src/lib/socket';
import { useMobileVoice } from '../../src/lib/voiceEngine';
import { useMobileAuthStore } from '../../src/store/authStore';

export default function MobileChatsScreen() {
  const router = useRouter();
  const user = useMobileAuthStore((s) => s.user);
  const messageListRef = useRef<FlatList<MessageDto> | null>(null);
  const activeConvIdRef = useRef<string | null>(null);

  const [tab, setTab] = useState<'messages' | 'friends'>('messages');
  const [conversations, setConversations] = useState<ConversationDto[]>([]);
  const [activeConv, setActiveConv] = useState<ConversationDto | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [sending, setSending] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [msgText, setMsgText] = useState('');
  const [replyTo, setReplyTo] = useState<MessageDto | null>(null);

  const [friends, setFriends] = useState<FriendSummaryDto[]>([]);
  const [incoming, setIncoming] = useState<FriendRequestDto[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UserSearchResultDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const {
    voiceError: callNotice,
    startConversationCall,
  } = useMobileVoice({
    currentUserId: user?.id ?? null,
  });

  const loadData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!user) return;
      if (!options?.silent) setLoading(true);
      try {
        const [convRes, frRes, reqRes] = await Promise.all([
          mobileApiClient.conversations.list(),
          mobileApiClient.friends.list(),
          mobileApiClient.friends.listRequests(),
        ]);
        setConversations(convRes.conversations);
        setFriends(frRes.friends);
        setIncoming(reqRes.incoming);
      } catch (err) {
        if (!options?.silent) {
          setStatusMsg(
            err instanceof FlickFusionApiError ? err.message : 'Could not load chats and friends.',
          );
        }
      } finally {
        if (!options?.silent) setLoading(false);
      }
    },
    [user],
  );

  const loadThreadMessages = useCallback(
    async (conversationId: string, options?: { showSpinner?: boolean }) => {
      if (!user) return;
      if (options?.showSpinner) setLoadingThread(true);
      try {
        const res = await mobileApiClient.messages.list(conversationId, { limit: 50 });
        if (activeConvIdRef.current !== conversationId) return;
        setMessages(res.messages);
        setStatusMsg(null);
        await mobileApiClient.messages.markRead(conversationId).catch(() => undefined);
      } catch (err) {
        if (activeConvIdRef.current !== conversationId) return;
        setStatusMsg(
          err instanceof FlickFusionApiError
            ? err.message
            : 'Could not load conversation messages.',
        );
      } finally {
        if (options?.showSpinner && activeConvIdRef.current === conversationId) {
          setLoadingThread(false);
        }
      }
    },
    [user],
  );

  useEffect(() => {
    activeConvIdRef.current = activeConv?.id ?? null;
  }, [activeConv?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      void loadData({ silent: true });
      if (activeConvIdRef.current) {
        void loadThreadMessages(activeConvIdRef.current);
      }
    }, [user, loadData, loadThreadMessages]),
  );

  const openConversation = useCallback(
    async (conv: ConversationDto) => {
      activeConvIdRef.current = conv.id;
      setActiveConv(conv);
      setMessages([]);
      setReplyTo(null);
      setStatusMsg(null);
      await loadThreadMessages(conv.id, { showSpinner: true });
    },
    [loadThreadMessages],
  );

  const handleSend = useCallback(async () => {
    const trimmed = msgText.trim();
    if (!activeConv || !trimmed || sending) return;
    setSending(true);
    setStatusMsg(null);
    try {
      const res = await mobileApiClient.messages.send(activeConv.id, {
        type: 'TEXT',
        content: trimmed,
        ...(replyTo ? { replyToId: replyTo.id } : {}),
      });
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message],
      );
      setMsgText('');
      setReplyTo(null);
      void loadData({ silent: true });
    } catch (err) {
      setStatusMsg(err instanceof FlickFusionApiError ? err.message : 'Message send failed.');
    } finally {
      setSending(false);
    }
  }, [activeConv, msgText, replyTo, sending, loadData]);

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    const currentConvId = activeConv?.id ?? null;
    let cleanupSocket: (() => void) | null = null;
    let fallbackPollTimer: ReturnType<typeof setInterval> | null = null;

    void connectMobileSocket().then((socket: Socket | null) => {
      if (!mounted || !socket) return;
      setSocketConnected(socket.connected);

      const joinAndSync = () => {
        if (!mounted) return;
        setSocketConnected(true);
        if (currentConvId) {
          socket.emit('chat:join', { conversationId: currentConvId });
          void loadThreadMessages(currentConvId);
        }
      };

      const onDisconnect = () => {
        if (mounted) setSocketConnected(false);
      };

      const onMsg = (msg: MessageDto) => {
        if (!mounted) return;
        if (msg.conversationId === currentConvId) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (msg.senderId !== user.id) {
            void mobileApiClient.messages.markRead(msg.conversationId).catch(() => undefined);
          }
        }
        void loadData({ silent: true });
      };

      const onEdited = (msg: MessageDto) => {
        if (mounted && msg.conversationId === currentConvId) {
          setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
        }
      };

      const onDeleted = (payload: { conversationId: string; message: MessageDto }) => {
        if (mounted && payload.conversationId === currentConvId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === payload.message.id ? payload.message : m)),
          );
        }
      };

      const onReact = (msg: MessageDto) => {
        if (mounted && msg.conversationId === currentConvId) {
          setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
        }
      };

      socket.on('connect', joinAndSync);
      socket.on('disconnect', onDisconnect);
      socket.on(SOCKET_EVENTS.CHAT_MESSAGE, onMsg);
      socket.on(SOCKET_EVENTS.CHAT_EDITED, onEdited);
      socket.on(SOCKET_EVENTS.CHAT_DELETED, onDeleted);
      socket.on(SOCKET_EVENTS.CHAT_REACTION, onReact);

      if (currentConvId && socket.connected) {
        socket.emit('chat:join', { conversationId: currentConvId });
      }

      if (currentConvId) {
        fallbackPollTimer = setInterval(() => {
          if (!socket.connected) {
            void loadThreadMessages(currentConvId);
          }
        }, 3500);
      }

      cleanupSocket = () => {
        socket.off('connect', joinAndSync);
        socket.off('disconnect', onDisconnect);
        socket.off(SOCKET_EVENTS.CHAT_MESSAGE, onMsg);
        socket.off(SOCKET_EVENTS.CHAT_EDITED, onEdited);
        socket.off(SOCKET_EVENTS.CHAT_DELETED, onDeleted);
        socket.off(SOCKET_EVENTS.CHAT_REACTION, onReact);
      };
    });

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void connectMobileSocket();
        void loadData({ silent: true });
        if (currentConvId) {
          void loadThreadMessages(currentConvId);
        }
      }
    });

    return () => {
      mounted = false;
      if (fallbackPollTimer) clearInterval(fallbackPollTimer);
      appSub.remove();
      cleanupSocket?.();
    };
  }, [user, activeConv?.id, loadData, loadThreadMessages]);

  if (!user) {
    return (
      <SafeAreaView
        edges={['top']}
        className="flex-1 bg-[#0B0D17] px-5 py-6"
        style={{ flex: 1, backgroundColor: '#0B0D17', paddingHorizontal: 20, paddingVertical: 24 }}
      >
        <Text className="text-2xl font-bold text-[#F8FAFC]">Chats</Text>
        <View className="mt-4 gap-3 rounded-3xl border border-white/15 bg-[#131625] p-5">
          <Text className="text-base font-semibold text-[#F8FAFC]">Direct & Group Messaging</Text>
          <Text className="text-xs text-[#CBD5E1]">
            Sign in to add friends, send real-time messages, and coordinate watch parties.
          </Text>
          <Pressable
            onPress={() => router.push('/(auth)/login')}
            className="items-center rounded-xl bg-[#8B5CF6] py-3"
          >
            <Text className="text-xs font-semibold text-white">Sign In</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const getConvTitle = (conv: ConversationDto) => {
    if (conv.title) return conv.title;
    const peer = conv.members.find((m) => (m.userId ?? m.id) !== user.id);
    return peer ? peer.displayName : 'Direct Chat';
  };

  if (activeConv) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: '#0B0D17' }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottomWidth: 1,
              borderBottomColor: 'rgba(255,255,255,0.1)',
              paddingHorizontal: 16,
              paddingVertical: 12,
            }}
          >
            <Pressable
              onPress={() => {
                activeConvIdRef.current = null;
                setActiveConv(null);
                setMessages([]);
                setReplyTo(null);
                setStatusMsg(null);
                void loadData({ silent: true });
              }}
              className="rounded-full bg-[#1C2033] px-3 py-1.5"
            >
              <Text className="text-xs font-semibold text-[#F8FAFC]">← Back</Text>
            </Pressable>
            <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: 8 }}>
              <Text
                numberOfLines={1}
                style={{ fontSize: 14, fontWeight: '700', color: '#F8FAFC' }}
              >
                {getConvTitle(activeConv)}
              </Text>
              <Text style={{ fontSize: 10, color: socketConnected ? '#22C55E' : '#94A3B8' }}>
                {socketConnected ? '● Live sync' : '● Auto-syncing'}
              </Text>
            </View>
            <View className="flex-row items-center gap-1.5">
              <Pressable
                onPress={() =>
                  void startConversationCall(
                    activeConv.id,
                    activeConv.type === 'GROUP' ? 'GROUP_VOICE' : 'DIRECT_VOICE',
                  )
                    .then(() => {
                      if (callNotice) setStatusMsg(callNotice);
                    })
                    .catch((err) =>
                      setStatusMsg(
                        err instanceof FlickFusionApiError
                          ? err.message
                          : 'Could not start voice call.',
                      ),
                    )
                }
                className="rounded-full bg-[#8B5CF6]/25 px-3 py-1.5"
              >
                <Text className="text-[11px] font-semibold text-[#C084FC]">Call</Text>
              </Pressable>
              <Pressable
                onPress={() => void loadThreadMessages(activeConv.id, { showSpinner: true })}
                className="rounded-full bg-[#1C2033] px-2.5 py-1.5"
              >
                <Text className="text-[11px] font-semibold text-[#94A3B8]">↻</Text>
              </Pressable>
            </View>
          </View>

          {statusMsg && (
            <Pressable
              onPress={() => setStatusMsg(null)}
              style={{
                marginHorizontal: 16,
                marginTop: 10,
                borderRadius: 12,
                backgroundColor: 'rgba(239,68,68,0.18)',
                borderWidth: 1,
                borderColor: 'rgba(239,68,68,0.35)',
                paddingHorizontal: 12,
                paddingVertical: 8,
              }}
            >
              <Text style={{ fontSize: 12, color: '#F8FAFC' }}>{statusMsg}</Text>
            </Pressable>
          )}

          <View style={{ flex: 1 }}>
            {loadingThread && messages.length === 0 ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                <ActivityIndicator color="#8B5CF6" />
                <Text style={{ fontSize: 12, color: '#94A3B8' }}>Loading messages...</Text>
              </View>
            ) : messages.length === 0 ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
                <View
                  style={{
                    borderRadius: 16,
                    backgroundColor: '#131625',
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.1)',
                    padding: 18,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: '#F8FAFC' }}>
                    No messages yet
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      color: '#94A3B8',
                      marginTop: 4,
                      textAlign: 'center',
                    }}
                  >
                    Say hello below to start chatting in real time across devices.
                  </Text>
                </View>
              </View>
            ) : (
              <FlatList
                ref={messageListRef}
                data={messages}
                keyExtractor={(msg) => msg.id}
                style={{ flex: 1 }}
                contentContainerStyle={{
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  flexGrow: 1,
                }}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={18}
                maxToRenderPerBatch={12}
                windowSize={9}
                removeClippedSubviews
                onContentSizeChange={() =>
                  messageListRef.current?.scrollToEnd({ animated: messages.length > 0 })
                }
                renderItem={({ item: msg }) => {
                  const mine = msg.senderId === user.id;
                  const attachmentUri = resolveMobileAssetUrl(msg.attachmentUrl);
                  return (
                    <View
                      style={{
                        width: '100%',
                        alignItems: mine ? 'flex-end' : 'flex-start',
                        marginBottom: 10,
                      }}
                    >
                      <Pressable
                        onLongPress={() => setReplyTo(msg)}
                        style={{
                          maxWidth: '82%',
                          borderRadius: 16,
                          paddingHorizontal: 14,
                          paddingVertical: 10,
                          backgroundColor: mine ? '#8B5CF6' : '#1C2033',
                          borderWidth: mine ? 0 : 1,
                          borderColor: 'rgba(255,255,255,0.08)',
                        }}
                      >
                        {!mine && (
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '700',
                              color: '#C084FC',
                              marginBottom: 2,
                            }}
                          >
                            {msg.sender.displayName}
                          </Text>
                        )}
                        {msg.replyTo && (
                          <View
                            style={{
                              marginBottom: 6,
                              borderRadius: 8,
                              backgroundColor: 'rgba(0,0,0,0.28)',
                              paddingHorizontal: 8,
                              paddingVertical: 4,
                            }}
                          >
                            <Text style={{ fontSize: 10, color: 'rgba(255,255,255,0.8)' }}>
                              Reply to @{msg.replyTo.senderUsername}: {msg.replyTo.content}
                            </Text>
                          </View>
                        )}
                        {attachmentUri && (
                          <Image
                            source={{ uri: attachmentUri }}
                            style={{
                              width: 190,
                              height: 140,
                              borderRadius: 10,
                              marginBottom: 6,
                            }}
                            resizeMode="cover"
                          />
                        )}
                        <Text
                          style={{
                            fontSize: 13,
                            lineHeight: 18,
                            color: '#FFFFFF',
                            fontStyle: msg.deletedAt ? 'italic' : 'normal',
                            opacity: msg.deletedAt ? 0.7 : 1,
                          }}
                        >
                          {msg.content}
                        </Text>
                        <Text
                          style={{
                            fontSize: 10,
                            color: 'rgba(255,255,255,0.68)',
                            marginTop: 4,
                            textAlign: 'right',
                          }}
                        >
                          {msg.editedAt ? '(edited) · ' : ''}
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </Text>
                      </Pressable>
                    </View>
                  );
                }}
              />
            )}
          </View>

          {replyTo && (
            <View className="flex-row items-center justify-between bg-[#131625] px-4 py-1.5">
              <Text className="flex-1 text-[11px] text-[#A855F7]" numberOfLines={1}>
                Replying to @{replyTo.sender.username}: {replyTo.content}
              </Text>
              <Pressable onPress={() => setReplyTo(null)}>
                <Text className="text-xs text-[#94A3B8]">Cancel</Text>
              </Pressable>
            </View>
          )}

          <View
            style={{
              flexDirection: 'row',
              gap: 8,
              borderTopWidth: 1,
              borderTopColor: 'rgba(255,255,255,0.1)',
              padding: 12,
              backgroundColor: '#0B0D17',
            }}
          >
            <TextInput
              value={msgText}
              onChangeText={setMsgText}
              placeholder="Write a message..."
              placeholderTextColor="#64748B"
              returnKeyType="send"
              onSubmitEditing={() => void handleSend()}
              style={{
                flex: 1,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.12)',
                backgroundColor: '#131625',
                paddingHorizontal: 12,
                paddingVertical: 9,
                fontSize: 13,
                color: '#F8FAFC',
              }}
            />
            <Pressable
              disabled={sending}
              onPress={() => void handleSend()}
              style={{
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 12,
                backgroundColor: sending ? '#9D174D' : '#EC4899',
                paddingHorizontal: 16,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>
                {sending ? '...' : 'Send'}
              </Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={['top']}
      className="flex-1 bg-[#0B0D17]"
      style={{ flex: 1, backgroundColor: '#0B0D17' }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-4 px-4 py-5 pb-10"
      >
        <Text className="text-2xl font-bold text-[#F8FAFC]">Chats & Friends</Text>

        {statusMsg && (
          <View className="rounded-xl bg-[#8B5CF6]/20 p-3">
            <Text className="text-xs text-[#F8FAFC]">{statusMsg}</Text>
          </View>
        )}

        <View className="flex-row gap-2">
          {(['messages', 'friends'] as const).map((t) => (
            <Pressable
              key={t}
              onPress={() => setTab(t)}
              className={`flex-1 items-center rounded-xl py-2.5 ${
                tab === t ? 'bg-[#8B5CF6]' : 'bg-[#131625]'
              }`}
            >
              <Text className="text-xs font-semibold capitalize text-white">
                {t === 'friends' ? `Friends (${friends.length})` : 'Messages'}
              </Text>
            </Pressable>
          ))}
        </View>

        {loading ? (
          <ActivityIndicator color="#8B5CF6" />
        ) : tab === 'messages' ? (
          <View className="gap-2.5">
            {conversations.length === 0 ? (
              <View className="rounded-2xl border border-white/10 bg-[#131625] p-5">
                <Text className="text-xs text-[#94A3B8]">
                  No conversations yet. Switch to Friends tab to add friends and start chatting.
                </Text>
              </View>
            ) : (
              conversations.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => void openConversation(c)}
                  className="rounded-2xl border border-white/10 bg-[#1C2033] p-4"
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-sm font-bold text-[#F8FAFC]">{getConvTitle(c)}</Text>
                    {c.unreadCount > 0 && (
                      <View className="rounded-full bg-[#EC4899] px-2 py-0.5">
                        <Text className="text-[10px] font-bold text-white">{c.unreadCount}</Text>
                      </View>
                    )}
                  </View>
                  <Text className="mt-1 text-xs text-[#94A3B8]" numberOfLines={1}>
                    {c.lastMessage ? c.lastMessage.content : 'Tap to message'}
                  </Text>
                </Pressable>
              ))
            )}
          </View>
        ) : (
          <View className="gap-3">
            <View className="flex-row gap-2">
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search username (e.g. alex_cinema)"
                placeholderTextColor="#64748B"
                className="flex-1 rounded-xl border border-white/10 bg-[#131625] px-3 py-2 text-xs text-[#F8FAFC]"
              />
              <Pressable
                onPress={() => {
                  if (!searchQuery.trim()) return;
                  void mobileApiClient.friends
                    .searchUsers(searchQuery.trim())
                    .then((res) => setSearchResults(res.users));
                }}
                className="items-center justify-center rounded-xl bg-[#EC4899] px-4"
              >
                <Text className="text-xs font-semibold text-white">Find</Text>
              </Pressable>
            </View>

            {searchResults.map((u) => (
              <View
                key={u.id}
                className="flex-row items-center justify-between rounded-xl bg-[#131625] p-3"
              >
                <View>
                  <Text className="text-xs font-bold text-[#F8FAFC]">{u.displayName}</Text>
                  <Text className="text-[11px] text-[#94A3B8]">@{u.username}</Text>
                </View>
                {!u.isFriend && !u.outgoingRequestId && (
                  <Pressable
                    onPress={() =>
                      void mobileApiClient.friends
                        .sendRequest({ targetUserId: u.id })
                        .then(() => {
                          setStatusMsg(`Friend request sent to @${u.username}`);
                          setSearchResults([]);
                          void loadData();
                        })
                    }
                    className="rounded-lg bg-[#8B5CF6] px-3 py-1.5"
                  >
                    <Text className="text-xs font-semibold text-white">Add</Text>
                  </Pressable>
                )}
              </View>
            ))}

            {incoming.map((req) => (
              <View
                key={req.id}
                className="flex-row items-center justify-between rounded-xl border border-[#8B5CF6]/40 bg-[#1C2033] p-3"
              >
                <Text className="text-xs text-[#F8FAFC]">
                  Request from @{req.sender.username}
                </Text>
                <Pressable
                  onPress={() =>
                    void mobileApiClient.friends.acceptRequest(req.id).then(() => loadData())
                  }
                  className="rounded-lg bg-[#22C55E] px-3 py-1"
                >
                  <Text className="text-xs font-semibold text-white">Accept</Text>
                </Pressable>
              </View>
            ))}

            {friends.map((f) => (
              <View
                key={f.id}
                className="flex-row items-center justify-between rounded-2xl border border-white/10 bg-[#1C2033] p-4"
              >
                <View>
                  <Text className="text-sm font-bold text-[#F8FAFC]">{f.displayName}</Text>
                  <Text className="text-xs text-[#94A3B8]">
                    @{f.username} · {f.presenceStatus}
                  </Text>
                </View>
                <Pressable
                  onPress={() =>
                    void mobileApiClient.conversations
                      .createDirect({ recipientUserId: f.id })
                      .then((res) => openConversation(res.conversation))
                  }
                  className="rounded-xl bg-[#8B5CF6] px-3.5 py-2"
                >
                  <Text className="text-xs font-semibold text-white">Message</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

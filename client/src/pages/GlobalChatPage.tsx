import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowDown,
  Clock,
  Edit2,
  Gamepad2,
  Hash,
  Menu,
  MessagesSquare,
  Reply,
  Send,
  Share2,
  ShieldAlert,
  SmilePlus,
  Trash2,
  Users,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { PixelAvatarBadge } from "../auth/PixelAvatarBadge";
import { HelixLoader } from "../components/HelixLoader";
import { useSocket } from "../context/SocketContext";

export interface GlobalChatChannel {
  id: string;
  name: string;
  category: string;
  description: string;
  onlineCount: number;
  slowmodeSec?: number;
}

export interface GlobalChatReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

export interface GlobalChatMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderPlayerId: string;
  senderDisplayName: string;
  senderAvatarKey: string;
  content: string;
  replyTo: {
    id: string;
    senderId: string;
    senderDisplayName: string;
    content: string;
    deleted: boolean;
  } | null;
  reactions: GlobalChatReaction[];
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export interface GlobalChatMember {
  userId: string;
  playerId: string;
  displayName: string;
  avatarKey: string;
}

const DEFAULT_CHANNELS: GlobalChatChannel[] = [
  {
    id: "general",
    name: "general",
    category: "Community",
    description: "Main hangout for all RAGNAROK players",
    onlineCount: 0,
  },
  {
    id: "introductions",
    name: "introductions",
    category: "Community",
    description: "Introduce yourself and meet new rivals",
    onlineCount: 0,
  },
  {
    id: "gaming",
    name: "gaming",
    category: "Gaming & Squads",
    description: "Discuss strategies, game updates, and high scores",
    onlineCount: 0,
  },
  {
    id: "looking-for-players",
    name: "looking-for-players",
    category: "Gaming & Squads",
    description: "Find teammates, share room codes, and squad up",
    onlineCount: 0,
  },
  {
    id: "memes",
    name: "memes",
    category: "Lounge",
    description: "Share funny moments and gaming memes",
    onlineCount: 0,
  },
  {
    id: "off-topic",
    name: "off-topic",
    category: "Lounge",
    description: "Chat about anything outside games",
    onlineCount: 0,
  },
];

const QUICK_EMOJIS = ["👍", "🔥", "😂", "❤️", "🎮", "👑"];

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateDivider(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function renderFormattedText(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-[var(--text)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic opacity-90">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-violet-500/10 dark:bg-violet-950/70 border border-violet-500/30 px-1.5 py-0.5 font-mono text-[12px] text-violet-800 dark:text-violet-200"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function extractRoomInvite(text: string): { code: string; gameId?: string } | null {
  const tagMatch = text.match(/\[ROOM:([A-Za-z0-9]{4,8})(?::([a-z0-9-]+))?\]/i);
  if (tagMatch) {
    return { code: tagMatch[1]!.toUpperCase(), gameId: tagMatch[2] };
  }
  const urlMatch = text.match(/\/r\/([A-Za-z0-9]{4,8})\b/i);
  if (urlMatch) {
    return { code: urlMatch[1]!.toUpperCase() };
  }
  return null;
}

export function GlobalChatPage() {
  const { channelId: routeChannelId } = useParams<{ channelId?: string }>();
  const navigate = useNavigate();
  const { user, apiFetch } = useAuth();
  const { connected, room, subscribeGlobalChat, subscribeGlobalChatLobby, emitGlobalChatTyping } = useSocket();

  const [channels, setChannels] = useState<GlobalChatChannel[]>(DEFAULT_CHANNELS);
  const [isAdmin, setIsAdmin] = useState(false);
  const activeChannelId = useMemo(() => {
    if (routeChannelId && DEFAULT_CHANNELS.some((c) => c.id === routeChannelId)) {
      return routeChannelId;
    }
    return "general";
  }, [routeChannelId]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) ?? DEFAULT_CHANNELS[0],
    [channels, activeChannelId]
  );

  // Per-channel message cache so switching channels preserves loaded history instantly
  const channelCacheRef = useRef<
    Record<string, { messages: GlobalChatMessage[]; hasMore: boolean; loaded: boolean }>
  >({});

  const [messages, setMessages] = useState<GlobalChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [onlineMembers, setOnlineMembers] = useState<GlobalChatMember[]>([]);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [typingUsers, setTypingUsers] = useState<Record<string, { displayName: string; until: number }>>({});

  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<GlobalChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<GlobalChatMessage | null>(null);
  const [editText, setEditText] = useState("");
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [slowmodeSec, setSlowmodeSec] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const [membersOpen, setMembersOpen] = useState(true);
  const [mobileChannelsOpen, setMobileChannelsOpen] = useState(false);
  const [mobileMembersOpen, setMobileMembersOpen] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [pendingNewCount, setPendingNewCount] = useState(0);

  const listRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const typingTimeoutRef = useRef<number | null>(null);
  const isTypingSentRef = useRef(false);

  // Fetch initial channel list + online counts
  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/global-chat/channels")
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data?.ok && Array.isArray(data.channels)) {
          setChannels(data.channels);
          setIsAdmin(Boolean(data.isAdmin));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiFetch]);

  // Lobby subscription for unread activity & channel online counts
  useEffect(() => {
    return subscribeGlobalChatLobby({
      onActivity: ({ channelId, senderId }) => {
        if (channelId === activeChannelId) return;
        if (user && senderId === user.id) return;
        setUnreadCounts((prev) => ({
          ...prev,
          [channelId]: (prev[channelId] ?? 0) + 1,
        }));
      },
      onChannelCounts: ({ channelId, onlineCount }) => {
        setChannels((prev) =>
          prev.map((c) => (c.id === channelId ? { ...c, onlineCount } : c))
        );
      },
    });
  }, [subscribeGlobalChatLobby, activeChannelId, user]);

  // Prune expired typing indicators
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setTypingUsers((prev) => {
        let changed = false;
        const next: Record<string, { displayName: string; until: number }> = {};
        for (const [uid, info] of Object.entries(prev)) {
          if (info.until > now) next[uid] = info;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
    atBottomRef.current = true;
    setShowScrollBottom(false);
    setPendingNewCount(0);
  }, []);

  // Load messages when switching channel (preserving cached history if already loaded)
  const loadChannelMessages = useCallback(
    async (channelId: string, forceRefresh = false) => {
      const cached = channelCacheRef.current[channelId];
      if (cached?.loaded && !forceRefresh) {
        setMessages(cached.messages);
        setHasMore(cached.hasMore);
        setLoading(false);
        setError(null);
        window.requestAnimationFrame(() => scrollToBottom(false));
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch(
          `/api/global-chat/channels/${encodeURIComponent(channelId)}/messages?limit=40`
        );
        const data = await res.json();
        if (!res.ok) {
          setError(data?.error || "Failed to load channel messages.");
          return;
        }
        const msgs: GlobalChatMessage[] = Array.isArray(data.messages) ? data.messages : [];
        const more = Boolean(data.hasMore);
        channelCacheRef.current[channelId] = {
          messages: msgs,
          hasMore: more,
          loaded: true,
        };
        setMessages(msgs);
        setHasMore(more);
        if (Array.isArray(data.onlineMembers)) {
          setOnlineMembers(data.onlineMembers);
        }
        if (typeof data.slowmodeSec === "number") {
          setSlowmodeSec(data.slowmodeSec);
        }
        window.requestAnimationFrame(() => scrollToBottom(false));
      } catch {
        setError("Network error while loading messages.");
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, scrollToBottom]
  );

  useEffect(() => {
    setUnreadCounts((prev) => {
      if (!prev[activeChannelId]) return prev;
      const next = { ...prev };
      delete next[activeChannelId];
      return next;
    });
    setTypingUsers({});
    setReplyTo(null);
    setEditingMsg(null);
    setConfirmDeleteId(null);
    setReactionPickerId(null);
    void loadChannelMessages(activeChannelId);
  }, [activeChannelId, loadChannelMessages]);

  // Real-time Socket.IO subscription for active channel
  useEffect(() => {
    return subscribeGlobalChat(activeChannelId, {
      onMessage: (raw) => {
        const msg = raw as GlobalChatMessage;
        if (!msg || msg.channelId !== activeChannelId) return;
        const wasAtBottom = atBottomRef.current;
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          const next = [...prev, msg];
          const prevCache = channelCacheRef.current[activeChannelId];
          channelCacheRef.current[activeChannelId] = {
            messages: next,
            hasMore: prevCache?.hasMore ?? false,
            loaded: true,
          };
          return next;
        });
        setTypingUsers((prev) => {
          if (!prev[msg.senderId]) return prev;
          const next = { ...prev };
          delete next[msg.senderId];
          return next;
        });
        if (wasAtBottom || (user && msg.senderId === user.id)) {
          window.requestAnimationFrame(() => scrollToBottom(true));
        } else {
          setPendingNewCount((c) => c + 1);
        }
      },
      onUpdated: (raw) => {
        const msg = raw as GlobalChatMessage;
        if (!msg || msg.channelId !== activeChannelId) return;
        setMessages((prev) => {
          const next = prev.map((m) => (m.id === msg.id ? { ...msg, reactions: m.reactions } : m));
          if (channelCacheRef.current[activeChannelId]) {
            channelCacheRef.current[activeChannelId].messages = next;
          }
          return next;
        });
      },
      onDeleted: ({ channelId, messageId }) => {
        if (channelId !== activeChannelId) return;
        setMessages((prev) => {
          const next = prev.filter((m) => m.id !== messageId);
          if (channelCacheRef.current[activeChannelId]) {
            channelCacheRef.current[activeChannelId].messages = next;
          }
          return next;
        });
      },
      onReaction: ({ channelId, messageId, actorUserId, reactions }) => {
        if (channelId !== activeChannelId) return;
        setMessages((prev) => {
          const next = prev.map((m) => {
            if (m.id !== messageId) return m;
            if (user && actorUserId === user.id) return m;
            const prevByEmoji = new Map(m.reactions.map((r) => [r.emoji, r.reactedByMe]));
            return {
              ...m,
              reactions: reactions.map((r) => ({
                emoji: r.emoji,
                count: r.count,
                reactedByMe: prevByEmoji.get(r.emoji) ?? false,
              })),
            };
          });
          if (channelCacheRef.current[activeChannelId]) {
            channelCacheRef.current[activeChannelId].messages = next;
          }
          return next;
        });
      },
      onMembers: ({ channelId, members }) => {
        if (channelId !== activeChannelId) return;
        setOnlineMembers(members);
        setChannels((prev) =>
          prev.map((c) => (c.id === channelId ? { ...c, onlineCount: members.length } : c))
        );
      },
      onTyping: ({ channelId, userId: typingUid, displayName, isTyping }) => {
        if (channelId !== activeChannelId) return;
        if (user && typingUid === user.id) return;
        setTypingUsers((prev) => {
          const next = { ...prev };
          if (isTyping) {
            next[typingUid] = { displayName, until: Date.now() + 4500 };
          } else {
            delete next[typingUid];
          }
          return next;
        });
      },
      onSlowmode: ({ channelId, slowmodeSec: nextSec }) => {
        if (channelId !== activeChannelId) return;
        setSlowmodeSec(nextSec);
      },
      onReconnectSync: () => {
        void loadChannelMessages(activeChannelId, true);
      },
    });
  }, [activeChannelId, subscribeGlobalChat, user, scrollToBottom, loadChannelMessages]);

  const loadOlder = useCallback(async () => {
    if (loadingOlder || !hasMore || messages.length === 0) return;
    const el = listRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    const oldest = messages[0].createdAt;
    setLoadingOlder(true);
    try {
      const res = await apiFetch(
        `/api/global-chat/channels/${encodeURIComponent(activeChannelId)}/messages?limit=40&before=${encodeURIComponent(oldest)}`
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.messages)) {
        const older: GlobalChatMessage[] = data.messages;
        const more = Boolean(data.hasMore);
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const merged = [...older.filter((m) => !seen.has(m.id)), ...prev];
          channelCacheRef.current[activeChannelId] = {
            messages: merged,
            hasMore: more,
            loaded: true,
          };
          return merged;
        });
        setHasMore(more);
        window.requestAnimationFrame(() => {
          if (el) {
            el.scrollTop = el.scrollHeight - prevScrollHeight;
          }
        });
      }
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, hasMore, messages, apiFetch, activeChannelId]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isAtBottom = distanceFromBottom < 60;
    atBottomRef.current = isAtBottom;
    setShowScrollBottom(!isAtBottom);
    if (isAtBottom && pendingNewCount > 0) {
      setPendingNewCount(0);
    }
    if (el.scrollTop < 64 && hasMore && !loadingOlder) {
      void loadOlder();
    }
  };

  const stopTypingSignal = useCallback(() => {
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (isTypingSentRef.current) {
      isTypingSentRef.current = false;
      emitGlobalChatTyping(activeChannelId, false);
    }
  }, [activeChannelId, emitGlobalChatTyping]);

  const handleInputChange = (val: string) => {
    setInput(val);
    if (!user) return;
    if (val.trim().length === 0) {
      stopTypingSignal();
      return;
    }
    if (!isTypingSentRef.current) {
      isTypingSentRef.current = true;
      emitGlobalChatTyping(activeChannelId, true);
    }
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      stopTypingSignal();
    }, 3000);
  };

  const sendMessage = async (overrideText?: string) => {
    const trimmed = (overrideText ?? input).trim();
    if (!trimmed || !user) return;
    const targetChannel = activeChannelId;
    const currentReply = replyTo;
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimisticMsg: GlobalChatMessage = {
      id: tempId,
      channelId: targetChannel,
      senderId: user.id,
      senderPlayerId: user.playerId,
      senderDisplayName: user.displayName,
      senderAvatarKey: user.avatarKey,
      content: trimmed,
      replyTo: currentReply
        ? {
            id: currentReply.id,
            senderId: currentReply.senderId,
            senderDisplayName: currentReply.senderDisplayName,
            content: currentReply.content,
            deleted: Boolean(currentReply.deletedAt),
          }
        : null,
      reactions: [],
      editedAt: null,
      deletedAt: null,
      createdAt: new Date().toISOString(),
    };

    setError(null);
    if (!overrideText) setInput("");
    setReplyTo(null);
    stopTypingSignal();
    setMessages((prev) => {
      const next = [...prev, optimisticMsg];
      channelCacheRef.current[targetChannel] = {
        messages: next,
        hasMore: channelCacheRef.current[targetChannel]?.hasMore ?? hasMore,
        loaded: true,
      };
      return next;
    });
    window.requestAnimationFrame(() => scrollToBottom(true));

    try {
      const res = await apiFetch(
        `/api/global-chat/channels/${encodeURIComponent(targetChannel)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content: trimmed,
            replyToId: currentReply?.id ?? null,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        if (!overrideText) setInput(trimmed);
        setError(data?.error || "Could not send message.");
        return;
      }
      if (data.message) {
        const sent = data.message as GlobalChatMessage;
        setMessages((prev) => {
          const alreadyHasReal = prev.some((m) => m.id === sent.id);
          const next = alreadyHasReal
            ? prev.filter((m) => m.id !== tempId)
            : prev.map((m) => (m.id === tempId ? sent : m));
          channelCacheRef.current[targetChannel] = {
            messages: next,
            hasMore: channelCacheRef.current[targetChannel]?.hasMore ?? hasMore,
            loaded: true,
          };
          return next;
        });
      }
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      if (!overrideText) setInput(trimmed);
      setError("Failed to send message. Check your connection.");
    }
  };

  const handleSendSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionMatches.length > 0 && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
      e.preventDefault();
      insertMention(mentionMatches[0]!);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const mentionMatch = useMemo(() => {
    const m = input.match(/(?:^|\s)@([a-zA-Z0-9_]*)$/);
    return m ? m[1]!.toLowerCase() : null;
  }, [input]);

  const mentionMatches = useMemo(() => {
    if (mentionMatch === null) return [];
    return onlineMembers
      .filter((m) => !user || m.userId !== user.id)
      .filter(
        (m) =>
          m.displayName.toLowerCase().includes(mentionMatch) ||
          m.playerId.toLowerCase().includes(mentionMatch)
      )
      .slice(0, 6);
  }, [mentionMatch, onlineMembers, user]);

  const insertMention = (member: GlobalChatMember) => {
    setInput((prev) => prev.replace(/(^|\s)@[a-zA-Z0-9_]*$/, `$1@${member.displayName} `));
  };

  const handleSlowmodeChange = async (seconds: number) => {
    try {
      const res = await apiFetch(
        `/api/global-chat/channels/${encodeURIComponent(activeChannelId)}/slowmode`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ seconds }),
        }
      );
      if (res.ok) {
        setSlowmodeSec(seconds);
      }
    } catch {
      setError("Failed to update slowmode.");
    }
  };

  const handleMuteUser = async (targetUserId: string, displayName: string, minutes: number) => {
    try {
      const res = await apiFetch("/api/global-chat/mute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: targetUserId, minutes }),
      });
      if (res.ok) {
        setNotice(`Muted ${displayName} for ${minutes} minutes.`);
        window.setTimeout(() => setNotice(null), 3500);
      }
    } catch {
      setError("Failed to mute user.");
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingMsg) return;
    const trimmed = editText.trim();
    if (!trimmed) return;
    try {
      const res = await apiFetch(
        `/api/global-chat/channels/${encodeURIComponent(activeChannelId)}/messages/${encodeURIComponent(editingMsg.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: trimmed }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Failed to edit message.");
        return;
      }
      if (data.message) {
        setMessages((prev) =>
          prev.map((m) => (m.id === editingMsg.id ? (data.message as GlobalChatMessage) : m))
        );
      }
      setEditingMsg(null);
      setEditText("");
    } catch {
      setError("Failed to edit message.");
    }
  };

  const handleDelete = async (messageId: string) => {
    try {
      const res = await apiFetch(
        `/api/global-chat/channels/${encodeURIComponent(activeChannelId)}/messages/${encodeURIComponent(messageId)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
        setConfirmDeleteId(null);
      }
    } catch {
      setError("Failed to delete message.");
    }
  };

  const handleReaction = async (messageId: string, emoji: string) => {
    if (!user) return;
    setReactionPickerId(null);
    try {
      const res = await apiFetch(
        `/api/global-chat/channels/${encodeURIComponent(activeChannelId)}/messages/${encodeURIComponent(messageId)}/reactions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ emoji }),
        }
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.reactions)) {
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, reactions: data.reactions } : m))
        );
      }
    } catch {
      // silent
    }
  };

  const switchChannel = (channelId: string) => {
    setMobileChannelsOpen(false);
    if (channelId === activeChannelId) return;
    navigate(`/global-chat/${encodeURIComponent(channelId)}`);
  };

  const groupedChannels = useMemo(() => {
    const groups: Array<{ category: string; items: GlobalChatChannel[] }> = [];
    for (const ch of channels) {
      let grp = groups.find((g) => g.category === ch.category);
      if (!grp) {
        grp = { category: ch.category, items: [] };
        groups.push(grp);
      }
      grp.items.push(ch);
    }
    return groups;
  }, [channels]);

  const typingNames = Object.values(typingUsers).map((t) => t.displayName);

  const renderChannelList = () => (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3.5 border-b border-[var(--border)] flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-violet-500/15 border border-violet-500/40 flex items-center justify-center text-violet-600 dark:text-violet-300">
          <MessagesSquare className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm font-extrabold tracking-tight truncate">Global Chat</h1>
          <p className="text-[11px] text-[var(--muted)] truncate">Public RAGNAROK Channels</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {groupedChannels.map((group) => (
          <div key={group.category} className="space-y-1">
            <div className="px-2 text-[10px] font-extrabold uppercase tracking-widest text-[var(--muted)]">
              {group.category}
            </div>
            <div className="space-y-0.5">
              {group.items.map((ch) => {
                const isActive = ch.id === activeChannelId;
                const unread = unreadCounts[ch.id] ?? 0;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => switchChannel(ch.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-sm transition-colors ${
                      isActive
                        ? "bg-violet-600/15 dark:bg-violet-600/25 text-violet-950 dark:text-white border border-violet-500/40 font-semibold shadow-sm"
                        : "text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--surface)]"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Hash className={`w-4 h-4 shrink-0 ${isActive ? "text-violet-600 dark:text-violet-300" : "opacity-60"}`} />
                      <span className="truncate">{ch.name}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {unread > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-violet-600 text-white text-[10px] font-bold flex items-center justify-center">
                          {unread > 99 ? "99+" : unread}
                        </span>
                      )}
                      {ch.onlineCount > 0 && (
                        <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                          {ch.onlineCount}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const renderMembersList = () => (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
        <span className="text-xs font-extrabold uppercase tracking-wider text-[var(--muted)]">
          Online — {onlineMembers.length}
        </span>
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        {onlineMembers.length === 0 ? (
          <div className="text-xs text-[var(--muted)] py-6 text-center px-2">
            Sign in and join #{activeChannel.name} to appear in the online list.
          </div>
        ) : (
          onlineMembers.map((member) => (
            <Link
              key={member.userId}
              to={`/profile/${encodeURIComponent(member.userId)}`}
              className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[var(--surface)] transition-colors"
            >
              <div className="relative shrink-0">
                <PixelAvatarBadge avatarKey={member.avatarKey} size={30} animated={false} />
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[var(--bg)]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-[var(--text)] truncate">
                  {member.displayName}
                </div>
                <div className="text-[10px] font-mono text-[var(--muted)] truncate">
                  #{member.playerId}
                </div>
              </div>
            </Link>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="ctp-container py-4 sm:py-6">
      <div className="relative flex h-[calc(100vh-8.5rem)] min-h-[540px] rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] overflow-hidden shadow-xl">
        {/* Desktop Left Channels Panel */}
        <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)]/70">
          {renderChannelList()}
        </aside>

        {/* Mobile Channels Drawer */}
        {mobileChannelsOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setMobileChannelsOpen(false)}
            />
            <div className="relative z-10 w-64 max-w-[80vw] h-full bg-[var(--card-bg)] border-r border-[var(--border)] flex flex-col">
              <button
                type="button"
                onClick={() => setMobileChannelsOpen(false)}
                className="absolute top-3 right-3 p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--text)]"
                aria-label="Close channels drawer"
              >
                <X className="w-4 h-4" />
              </button>
              {renderChannelList()}
            </div>
          </div>
        )}

        {/* Center Active Conversation Panel */}
        <section className="flex-1 min-w-0 flex flex-col bg-[var(--bg)]/40 relative">
          {/* Channel Header */}
          <header className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-3 bg-[var(--surface)]/60">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileChannelsOpen(true)}
                className="md:hidden p-1.5 rounded-lg border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                aria-label="Open channels list"
              >
                <Menu className="w-4 h-4" />
              </button>
              <Hash className="w-5 h-5 text-violet-400 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold truncate">{activeChannel.name}</h2>
                <p className="text-[11px] text-[var(--muted)] truncate">{activeChannel.description}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {slowmodeSec > 0 && !isAdmin && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-bold border border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-300">
                  <Clock className="w-3 h-3" />
                  {slowmodeSec}s
                </span>
              )}
              {isAdmin && (
                <select
                  aria-label="Channel slowmode"
                  value={slowmodeSec}
                  onChange={(e) => void handleSlowmodeChange(Number(e.target.value))}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] font-bold text-[var(--text)]"
                >
                  <option value={0}>Slowmode: Off</option>
                  <option value={5}>Slowmode: 5s</option>
                  <option value={10}>Slowmode: 10s</option>
                  <option value={30}>Slowmode: 30s</option>
                  <option value={60}>Slowmode: 60s</option>
                </select>
              )}
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  connected
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                    : "border-amber-500/35 bg-amber-500/10 text-amber-300"
                }`}
              >
                {connected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                {connected ? "Live" : "Reconnecting"}
              </span>

              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth < 1024) setMobileMembersOpen((v) => !v);
                  else setMembersOpen((v) => !v);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  membersOpen
                    ? "border-violet-500/50 bg-violet-600/15 dark:bg-violet-600/20 text-violet-900 dark:text-violet-200"
                    : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                }`}
                aria-label="Toggle online members"
              >
                <Users className="w-3.5 h-3.5" />
                <span>{onlineMembers.length}</span>
              </button>
            </div>
          </header>

          {/* Messages Scroll Area */}
          <div
            ref={listRef}
            onScroll={handleScroll}
            className="flex-1 overflow-y-auto px-4 py-4 space-y-3"
          >
            {hasMore && (
              <div className="flex justify-center pb-2">
                <button
                  type="button"
                  onClick={() => void loadOlder()}
                  disabled={loadingOlder}
                  className="text-xs font-semibold px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-50"
                >
                  {loadingOlder ? "Loading older messages…" : "Load older messages"}
                </button>
              </div>
            )}

            {loading ? (
              <div className="h-full flex flex-col items-center justify-center gap-3 text-xs text-[var(--muted)]">
                <HelixLoader />
                <span>Loading #{activeChannel.name}…</span>
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10 space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-violet-600/20 border border-violet-500/40 flex items-center justify-center text-violet-300">
                  <Hash className="w-6 h-6" />
                </div>
                <h3 className="text-base font-extrabold">Welcome to #{activeChannel.name}!</h3>
                <p className="text-xs text-[var(--muted)] max-w-sm">
                  {activeChannel.description}. Start the conversation below!
                </p>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const prev = idx > 0 ? messages[idx - 1] : null;
                const prevDay = prev ? new Date(prev.createdAt).toDateString() : null;
                const curDay = new Date(msg.createdAt).toDateString();
                const showDateDivider = prevDay !== curDay;
                const isOwn = Boolean(user && msg.senderId === user.id);
                const canDelete = isOwn || isAdmin;
                const isMentioned = Boolean(
                  user &&
                    (msg.content.toLowerCase().includes(`@${user.displayName.toLowerCase()}`) ||
                      msg.content.includes(`@${user.playerId}`))
                );
                const roomInvite = extractRoomInvite(msg.content);

                return (
                  <div key={msg.id} className="space-y-2">
                    {showDateDivider && (
                      <div className="flex items-center gap-3 py-1">
                        <div className="flex-1 h-px bg-[var(--border)]" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                          {formatDateDivider(msg.createdAt)}
                        </span>
                        <div className="flex-1 h-px bg-[var(--border)]" />
                      </div>
                    )}

                    <div
                      className={`group relative flex items-start gap-3 rounded-xl px-2.5 py-2 transition-colors ${
                        isMentioned
                          ? "bg-violet-500/12 border border-violet-500/35"
                          : "hover:bg-[var(--surface)]/65"
                      }`}
                    >
                      <Link to={`/profile/${encodeURIComponent(msg.senderId)}`} className="shrink-0 mt-0.5">
                        <PixelAvatarBadge avatarKey={msg.senderAvatarKey} size={36} animated={false} />
                      </Link>

                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <Link
                            to={`/profile/${encodeURIComponent(msg.senderId)}`}
                            className="text-sm font-bold hover:underline text-[var(--text)]"
                          >
                            {msg.senderDisplayName}
                          </Link>
                          <span className="text-[10px] font-mono text-[var(--muted)]">
                            #{msg.senderPlayerId}
                          </span>
                          <span className="text-[10px] text-[var(--muted)]">
                            {formatTime(msg.createdAt)}
                          </span>
                          {msg.editedAt && (
                            <span className="text-[10px] text-[var(--muted)] italic">(edited)</span>
                          )}
                        </div>

                        {msg.replyTo && (
                          <div className="mt-1 mb-1.5 flex items-center gap-1.5 rounded-lg border-l-2 border-violet-500 bg-violet-500/10 px-2.5 py-1 text-xs text-[var(--muted)]">
                            <Reply className="w-3 h-3 text-violet-500 dark:text-violet-400 shrink-0" />
                            <span className="font-semibold text-violet-700 dark:text-violet-300 shrink-0">
                              {msg.replyTo.senderDisplayName}:
                            </span>
                            <span className="truncate">{msg.replyTo.content}</span>
                          </div>
                        )}

                        {editingMsg?.id === msg.id ? (
                          <form onSubmit={handleSaveEdit} className="mt-1.5 flex items-center gap-2">
                            <input
                              type="text"
                              value={editText}
                              onChange={(e) => setEditText(e.target.value)}
                              className="flex-1 rounded-lg border border-violet-500/50 bg-[var(--bg)] px-2.5 py-1.5 text-sm outline-none"
                              autoFocus
                            />
                            <button
                              type="submit"
                              className="px-2.5 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-bold"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMsg(null)}
                              className="px-2 py-1.5 rounded-lg border border-[var(--border)] text-xs"
                            >
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <>
                            <p className="mt-0.5 text-sm leading-relaxed whitespace-pre-wrap break-words text-[var(--text)]/95">
                              {renderFormattedText(msg.content)}
                            </p>
                            {roomInvite && (
                              <div className="mt-2 inline-flex items-center gap-3 rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-2">
                                <Gamepad2 className="w-4 h-4 text-violet-500 dark:text-violet-300 shrink-0" />
                                <div className="text-xs">
                                  <div className="font-bold text-[var(--text)]">
                                    Game Room Invite {roomInvite.gameId ? `• ${roomInvite.gameId}` : ""}
                                  </div>
                                  <div className="font-mono text-[11px] text-[var(--muted)]">
                                    Code: {roomInvite.code}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => navigate(`/r/${encodeURIComponent(roomInvite.code)}`)}
                                  className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold shrink-0"
                                >
                                  Join Room
                                </button>
                              </div>
                            )}
                          </>
                        )}

                        {msg.reactions.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {msg.reactions.map((r) => (
                              <button
                                key={r.emoji}
                                type="button"
                                onClick={() => void handleReaction(msg.id, r.emoji)}
                                disabled={!user}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs border transition-colors ${
                                  r.reactedByMe
                                    ? "border-violet-500 bg-violet-600/15 dark:bg-violet-600/25 text-violet-900 dark:text-violet-200"
                                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                                }`}
                              >
                                <span>{r.emoji}</span>
                                <span className="font-mono text-[11px]">{r.count}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Hover Action Toolbar */}
                      {(user || isAdmin) && editingMsg?.id !== msg.id && (
                        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-1 bg-[var(--card-bg)] border border-[var(--border)] rounded-lg px-1 py-0.5 shadow-md">
                          {user && (
                            <>
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReactionPickerId((cur) => (cur === msg.id ? null : msg.id))
                                  }
                                  className="p-1 rounded hover:bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                                  title="Add reaction"
                                >
                                  <SmilePlus className="w-3.5 h-3.5" />
                                </button>
                                {reactionPickerId === msg.id && (
                                  <div className="absolute right-0 bottom-full mb-1 z-20 flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] p-1.5 shadow-xl">
                                    {QUICK_EMOJIS.map((em) => (
                                      <button
                                        key={em}
                                        type="button"
                                        onClick={() => void handleReaction(msg.id, em)}
                                        className="p-1 rounded hover:bg-violet-600/20 text-sm"
                                      >
                                        {em}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => setReplyTo(msg)}
                                className="p-1 rounded hover:bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                                title="Reply"
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}

                          {isOwn && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(msg);
                                setEditText(msg.content);
                              }}
                              className="p-1 rounded hover:bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                              title="Edit message"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canDelete && (
                            confirmDeleteId === msg.id ? (
                              <button
                                type="button"
                                onClick={() => void handleDelete(msg.id)}
                                className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(msg.id)}
                                className="p-1 rounded hover:bg-rose-500/20 text-[var(--muted)] hover:text-rose-500"
                                title={isAdmin && !isOwn ? "Admin delete message" : "Delete message"}
                              >
                                {isAdmin && !isOwn ? <ShieldAlert className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                              </button>
                            )
                          )}
                          {isAdmin && !isOwn && (
                            <button
                              type="button"
                              onClick={() => void handleMuteUser(msg.senderId, msg.senderDisplayName, 10)}
                              className="p-1 rounded hover:bg-amber-500/20 text-[var(--muted)] hover:text-amber-500"
                              title="Mute user for 10m"
                            >
                              <VolumeX className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Scroll to latest button */}
          {showScrollBottom && (
            <button
              type="button"
              onClick={() => scrollToBottom(true)}
              className="absolute bottom-24 right-5 z-20 inline-flex items-center gap-1.5 rounded-full bg-violet-600 hover:bg-violet-500 text-white px-3 py-1.5 text-xs font-bold shadow-lg"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              {pendingNewCount > 0 ? `${pendingNewCount} new` : "Latest"}
            </button>
          )}

          {/* Error, Notice & Typing Banner */}
          <div className="px-4">
            {notice && (
              <div className="mb-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-600 dark:text-emerald-300 flex items-center justify-between">
                <span>{notice}</span>
                <button type="button" onClick={() => setNotice(null)}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {error && (
              <div className="mb-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-600 dark:text-rose-300 flex items-center justify-between">
                <span>{error}</span>
                <button type="button" onClick={() => setError(null)}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {typingNames.length > 0 && (
              <div className="pb-1 text-[11px] text-violet-600 dark:text-violet-300 font-medium">
                {typingNames.slice(0, 3).join(", ")} {typingNames.length === 1 ? "is" : "are"} typing…
              </div>
            )}
          </div>

          {/* Composer */}
          <form onSubmit={handleSendSubmit} className="relative p-3 border-t border-[var(--border)] bg-[var(--surface)]/50">
            {mentionMatches.length > 0 && (
              <div className="absolute left-3 right-3 bottom-full mb-2 z-30 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] shadow-xl p-1.5 space-y-0.5 max-w-sm">
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  Mention online player (Tab to insert)
                </div>
                {mentionMatches.map((m) => (
                  <button
                    key={m.userId}
                    type="button"
                    onClick={() => insertMention(m)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-violet-500/15 text-left text-xs"
                  >
                    <PixelAvatarBadge avatarKey={m.avatarKey} size={22} animated={false} />
                    <span className="font-bold text-[var(--text)] truncate">{m.displayName}</span>
                    <span className="font-mono text-[10px] text-[var(--muted)] ml-auto">#{m.playerId}</span>
                  </button>
                ))}
              </div>
            )}
            {replyTo && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-violet-500/35 bg-violet-500/10 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Reply className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  <span className="text-[var(--muted)]">Replying to</span>
                  <span className="font-bold text-violet-600 dark:text-violet-300">{replyTo.senderDisplayName}</span>
                  <span className="truncate text-[var(--muted)]">{replyTo.content}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {user ? (
              <div className="flex items-end gap-2">
                {room?.code && (
                  <button
                    type="button"
                    onClick={() =>
                      void sendMessage(
                        `Join my RAGNAROK room! [ROOM:${room.code}:${room.selectedGameId}]`
                      )
                    }
                    disabled={sending}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-700 dark:text-violet-300 px-3 py-2.5 text-xs font-bold shrink-0"
                    title={`Share room ${room.code}`}
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Share Room</span>
                  </button>
                )}
                <textarea
                  rows={1}
                  value={input}
                  onChange={(e) => handleInputChange(e.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  maxLength={2000}
                  placeholder={`Message #${activeChannel.name} (Enter to send, Shift+Enter for new line)`}
                  className="flex-1 resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm outline-none focus:border-violet-500 max-h-32"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || sending}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white px-4 py-2.5 text-sm font-bold transition-colors shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-xs text-[var(--muted)]">
                <span>Sign in to send messages, react, and chat in #{activeChannel.name}.</span>
                <Link
                  to="/profile"
                  className="px-3 py-1.5 rounded-lg bg-violet-600 text-white font-bold shrink-0"
                >
                  Sign In
                </Link>
              </div>
            )}
          </form>
        </section>

        {/* Desktop Right Online Members Panel */}
        {membersOpen && (
          <aside className="hidden lg:flex w-60 shrink-0 flex-col border-l border-[var(--border)] bg-[var(--surface)]/70">
            {renderMembersList()}
          </aside>
        )}

        {/* Mobile Online Members Drawer */}
        {mobileMembersOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex justify-end">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setMobileMembersOpen(false)}
            />
            <div className="relative z-10 w-64 max-w-[80vw] h-full bg-[var(--card-bg)] border-l border-[var(--border)] flex flex-col">
              <button
                type="button"
                onClick={() => setMobileMembersOpen(false)}
                className="absolute top-3 right-3 p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--text)]"
                aria-label="Close members drawer"
              >
                <X className="w-4 h-4" />
              </button>
              {renderMembersList()}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

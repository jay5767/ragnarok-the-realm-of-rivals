import { useEffect, useRef, useState, type FormEvent } from "react";
import { ConnectionState } from "livekit-client";
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Flag,
  HeadphoneOff,
  Headphones,
  MessageSquare,
  Mic,
  MicOff,
  Radio,
  Send,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ALLOWED_REACTIONS, type ReactionBurst, type RoomSnapshot } from "@ctp/shared";
import { useSocket } from "../../context/SocketContext";
import { useSound } from "../../context/SoundContext";
import { useVoice } from "../../context/VoiceContext";
import { useToast } from "../../components/Toast";
import { DefaultCommentIcon } from "../../components/ReactionStageOverlay";
import { getCommentTheme, matchDefaultComment } from "../../utils/defaultComments";

const WORLD_ATLAS_CHIPS = [
  "Sus",
  "Agree",
  "Same",
  "Not me",
  "Nice",
  "GG",
  "LUL",
  "Loser",
  "Clutch",
  "Cap",
  "GOAT",
  "Cooked",
  "W",
  "L",
  "hahahha",
  "looserr",
  "cmon bruh",
  "stupid",
  "FAAAH",
  "Vine Boom",
  "Fart",
  "Anime Wow",
  "Aayein",
  "Alag Level",
  "Rizz",
  "RIP",
] as const;

interface WorldAtlasChatBoxProps {
  room: RoomSnapshot;
  mutedIds: Set<string>;
  onToggleMutePlayer: (playerId: string) => void;
  reactionsOff: boolean;
  onToggleReactionsOff: () => void;
}

export function WorldAtlasChatBox({
  room,
  mutedIds,
  onToggleMutePlayer,
  reactionsOff,
  onToggleReactionsOff,
}: WorldAtlasChatBoxProps) {
  const { sendChat, sendReaction, reactions } = useSocket();
  const { playSound } = useSound();
  const { showToast } = useToast();
  const {
    activeChannel,
    connState,
    muted,
    deafened,
    joiningId,
    joinChannel,
    toggleMute,
    toggleDeafen,
    setMicrophoneEnabled,
    shortcuts,
    updateShortcuts,
    setSettingsOpen,
  } = useVoice();

  const roomVoiceId = `room:${room.code.toUpperCase()}`;
  const isInRoomVoice = activeChannel?.id === roomVoiceId && connState !== ConnectionState.Disconnected;
  const isConnectingVoice = joiningId === roomVoiceId || connState === ConnectionState.Connecting;

  const handleMicToggle = () => {
    playSound("tap");
    if (isInRoomVoice) {
      void toggleMute();
      return;
    }
    void joinChannel({
      id: roomVoiceId,
      name: `Room ${room.code} Voice`,
      description: "Squad voice for World Atlas",
      maxParticipants: 24,
    });
  };

  // Collapsed by default as a clean "Comments" capsule; clicking opens Quick Comments + Type Input
  const [collapsed, setCollapsed] = useState<boolean>(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [reportingMsgId, setReportingMsgId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("Inappropriate message");
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const seenBurstIdsRef = useRef<Set<string>>(new Set());

  const latestByPlayer = new Map<string, ReactionBurst>();
  if (!reactionsOff) {
    for (const r of reactions) {
      if (mutedIds.has(r.playerId)) continue;
      latestByPlayer.set(r.playerId, r);
    }
  }

  useEffect(() => {
    if (reactionsOff) return;
    for (const r of reactions) {
      if (seenBurstIdsRef.current.has(r.id)) continue;
      seenBurstIdsRef.current.add(r.id);
      if (mutedIds.has(r.playerId)) continue;
      if (r.playerId !== room.selfId) {
        playSound(getCommentTheme(r.emoji).sound);
      }
    }
  }, [reactions, reactionsOff, mutedIds, room.selfId, playSound]);

  useEffect(() => {
    const el = scrollBoxRef.current;
    if (el && !collapsed) {
      el.scrollTop = el.scrollHeight;
    }
  }, [room.chat.length, collapsed]);

  const handleChipClick = (label: (typeof ALLOWED_REACTIONS)[number]) => {
    const theme = getCommentTheme(label);
    sendReaction(label, (res) => {
      if (!res.ok) {
        showToast(res.error, "error");
        return;
      }
      playSound(theme.sound);
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || sending) return;
    setSending(true);
    const res = await sendChat(cleaned);
    setSending(false);
    if (!res.ok) {
      showToast(res.error, "error");
      return;
    }
    const matched = matchDefaultComment(cleaned);
    if (matched) {
      sendReaction(matched, (r) => {
        if (r.ok) playSound(getCommentTheme(matched).sound);
      });
    }
    setText("");
  };

  const handleReportSubmit = async (msgId: string, playerId: string) => {
    try {
      const res = await fetch("/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room_id: room.code,
          user_id: playerId,
          message_id: msgId,
          reason: reportReason.trim() || "Inappropriate message",
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(err.error || "Could not submit report", "error");
        return;
      }
      showToast("Report submitted to moderators", "success");
      setReportingMsgId(null);
    } catch {
      showToast("Could not submit report", "error");
    }
  };

  if (collapsed) {
    return (
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed bottom-8 left-3 z-[1100] flex items-center gap-2"
      >
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          data-testid="atlas-chat-collapse-btn"
          aria-expanded="false"
          className="btn fx-50 kn-btn-squish !min-h-[38px] !px-3.5 !py-1.5 !rounded-full !border-[#4ade80]/55 !bg-[#0a180e]/92 !text-white shadow-xl backdrop-blur-md [--bink:#228b3b] [--bsurf:#0a180e]"
        >
          <span className="btn-label text-xs font-extrabold">
            <MessageSquare className="w-3.5 h-3.5 text-[#4ade80]" />
            <span>Comments</span>
            {room.chat.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-white/15 text-[10px] font-mono-tabular">
                {room.chat.length}
              </span>
            )}
            <ChevronUp className="w-3.5 h-3.5" />
          </span>
        </button>

        {isInRoomVoice && shortcuts.pttEnabled ? (
          <button
            type="button"
            onPointerDown={() => void setMicrophoneEnabled(true)}
            onPointerUp={() => void setMicrophoneEnabled(false)}
            onPointerLeave={() => void setMicrophoneEnabled(false)}
            onPointerCancel={() => void setMicrophoneEnabled(false)}
            data-testid="atlas-mic-btn"
            title={`Hold to Talk (${shortcuts.pushToTalk})`}
            aria-label="Hold to Talk"
            className={`talk kn-btn-squish inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-full border text-xs font-extrabold shadow-xl backdrop-blur-md transition-colors cursor-pointer select-none touch-none ${
              !muted
                ? "live bg-[#144119]/95 border-[#4ade80] text-[#4ade80] shadow-[0_0_16px_rgba(74,222,128,0.3)]"
                : "bg-amber-950/90 border-amber-400/60 text-amber-200 hover:border-amber-300"
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${!muted ? "animate-pulse" : ""}`} />
            <span className="talk-wave" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span className="hidden sm:inline">
              {!muted ? "Talking..." : `Hold PTT (${shortcuts.pushToTalk})`}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleMicToggle}
            disabled={isConnectingVoice}
            data-testid="atlas-mic-btn"
            title={
              isConnectingVoice
                ? "Connecting voice..."
                : isInRoomVoice
                  ? muted
                    ? "Unmute microphone"
                    : "Mute microphone"
                  : "Open mic (Join Room Voice)"
            }
            aria-label="Toggle microphone"
            className={`kn-btn-squish inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-full border text-xs font-extrabold shadow-xl backdrop-blur-md transition-colors cursor-pointer ${
              isInRoomVoice && !muted
                ? "bg-[#144119]/95 border-[#4ade80] text-[#4ade80] shadow-[0_0_16px_rgba(74,222,128,0.3)]"
                : isInRoomVoice && muted
                  ? "bg-rose-950/90 border-rose-400/60 text-rose-200"
                  : "bg-[#0a180e]/92 border-white/25 text-white hover:border-[#4ade80]"
            }`}
          >
            {isInRoomVoice && !muted ? (
              <Mic className="w-3.5 h-3.5 animate-pulse" />
            ) : (
              <MicOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {isConnectingVoice
                ? "Joining..."
                : isInRoomVoice
                  ? muted
                    ? "Muted"
                    : "Mic On"
                  : "Open Mic"}
            </span>
          </button>
        )}

        {isInRoomVoice && (
          <>
            <button
              type="button"
              onClick={() => updateShortcuts({ pttEnabled: !shortcuts.pttEnabled })}
              title={
                shortcuts.pttEnabled
                  ? "Switch to Open Mic (Voice Activity)"
                  : `Enable Push-to-Talk (${shortcuts.pushToTalk})`
              }
              aria-label="Toggle Push-to-Talk"
              className={`kn-btn-squish inline-flex items-center gap-1 min-h-[38px] px-2.5 py-1.5 rounded-full border text-[11px] font-bold shadow-xl backdrop-blur-md transition-colors cursor-pointer ${
                shortcuts.pttEnabled
                  ? "bg-amber-500/20 border-amber-400/60 text-amber-200"
                  : "bg-[#0a180e]/92 border-white/25 text-white/85 hover:text-white"
              }`}
            >
              <span>{shortcuts.pttEnabled ? "PTT On" : "PTT"}</span>
            </button>

            <button
              type="button"
              onClick={() => void toggleDeafen()}
              title={deafened ? "Undeafen audio" : "Deafen audio"}
              aria-label={deafened ? "Undeafen" : "Deafen"}
              className={`kn-btn-squish inline-flex items-center justify-center min-h-[38px] min-w-[38px] p-1.5 rounded-full border shadow-xl backdrop-blur-md transition-colors cursor-pointer ${
                deafened
                  ? "bg-rose-950/90 border-rose-400/60 text-rose-200"
                  : "bg-[#0a180e]/92 border-white/25 text-white/85 hover:text-white"
              }`}
            >
              {deafened ? <HeadphoneOff className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title="Mic & Audio Settings (Push-to-Talk, Devices, Volume)"
          aria-label="Voice & Audio Settings"
          className="kn-btn-squish inline-flex items-center justify-center min-h-[38px] min-w-[38px] p-1.5 rounded-full border border-white/25 bg-[#0a180e]/92 text-white/85 hover:text-white hover:border-[#4ade80] shadow-xl backdrop-blur-md transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="kn-stagger-in fixed z-[1100] flex flex-col rounded-xl border border-[#245734] bg-[#0a130d]/95 backdrop-blur-xl text-white shadow-2xl max-sm:bottom-[182px] max-sm:left-3 max-sm:right-3 max-sm:max-h-[40dvh] sm:bottom-8 sm:left-3 sm:w-[320px] sm:h-[260px]"
    >
      {/* Title Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <MessageSquare className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
          <span className="text-xs font-bold truncate">Live Table Chat</span>
          {room.chat.length > 0 && (
            <span className="text-[10px] font-mono-tabular px-1.5 rounded-full bg-white/10 text-white/80">
              {room.chat.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleMicToggle}
            disabled={isConnectingVoice}
            data-testid="atlas-mic-btn"
            title={isInRoomVoice ? (muted ? "Unmute mic" : "Mute mic") : "Open mic (Join Room Voice)"}
            aria-label="Toggle microphone"
            className={`px-1.5 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
              isInRoomVoice && !muted
                ? "bg-[#1d5e2a] text-[#4ade80] border border-[#4ade80]/50"
                : isInRoomVoice && muted
                  ? "bg-rose-500/25 text-rose-200"
                  : "bg-white/10 text-white/80 hover:text-white"
            }`}
          >
            {isInRoomVoice && !muted ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
            <span className="hidden sm:inline">{isInRoomVoice ? (muted ? "Muted" : "Live") : "Mic"}</span>
          </button>

          {isInRoomVoice && (
            <>
              <button
                type="button"
                onClick={() => updateShortcuts({ pttEnabled: !shortcuts.pttEnabled })}
                title={shortcuts.pttEnabled ? "Disable Push-to-Talk" : `Enable Push-to-Talk (${shortcuts.pushToTalk})`}
                aria-label="Toggle Push-to-Talk"
                className={`px-1.5 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                  shortcuts.pttEnabled
                    ? "bg-amber-500/25 text-amber-200 border border-amber-400/50"
                    : "bg-white/10 text-white/80 hover:text-white"
                }`}
              >
                PTT
              </button>
              <button
                type="button"
                onClick={() => void toggleDeafen()}
                title={deafened ? "Undeafen" : "Deafen"}
                aria-label={deafened ? "Undeafen" : "Deafen"}
                className={`p-1 rounded-md transition-colors cursor-pointer ${
                  deafened ? "bg-rose-500/25 text-rose-200" : "bg-white/10 text-white/80 hover:text-white"
                }`}
              >
                {deafened ? <HeadphoneOff className="w-3 h-3" /> : <Headphones className="w-3 h-3" />}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Mic & Audio Settings"
            aria-label="Voice & Audio Settings"
            className="p-1 rounded-md bg-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={onToggleReactionsOff}
            title={reactionsOff ? "Turn reactions on" : "Turn reactions off"}
            aria-label={reactionsOff ? "Turn reactions on" : "Turn reactions off"}
            className={`p-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
              reactionsOff
                ? "bg-rose-500/25 text-rose-200"
                : "bg-white/10 text-white/80 hover:text-white"
            }`}
          >
            {reactionsOff ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            <span className="hidden sm:inline">{reactionsOff ? "Off" : "React"}</span>
          </button>

          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse Live Table Chat"
            aria-expanded="true"
            data-testid="atlas-chat-collapse-btn"
            className="p-1 rounded-md bg-white/10 hover:bg-white/20 text-white/85 cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Comments (wrap on desktop, horizontal scroll on mobile) */}
      <div className="px-2 py-1.5 border-b border-white/10 flex flex-nowrap sm:flex-wrap gap-1 overflow-x-auto sm:overflow-y-auto max-h-[68px] shrink-0">
        {WORLD_ATLAS_CHIPS.map((label) => {
          const theme = getCommentTheme(label);
          return (
            <button
              key={label}
              type="button"
              onClick={() => handleChipClick(label)}
              className={`kn-btn-squish shrink-0 px-2 py-0.5 rounded-lg border bg-black/55 text-[10px] font-semibold inline-flex items-center gap-1 hover:brightness-125 cursor-pointer ${theme.pillClasses}`}
            >
              <DefaultCommentIcon label={label} className={`w-2.5 h-2.5 ${theme.iconColorClass}`} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Messages Feed */}
      <div
        ref={scrollBoxRef}
        data-testid="atlas-live-chat-list"
        className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 space-y-2 text-[11px]"
      >
        {room.chat.length === 0 ? (
          <p className="text-[11px] text-white/50">
            Pick a quick comment above or type a message below.
          </p>
        ) : (
          room.chat.map((msg) => {
            const isMuted = mutedIds.has(msg.playerId);
            const burst = latestByPlayer.get(msg.playerId);
            const burstTheme = burst ? getCommentTheme(burst.emoji) : null;
            return (
              <div key={msg.id} className="space-y-1">
                {burst && burstTheme && (
                  <div
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${burstTheme.pillClasses}`}
                  >
                    <DefaultCommentIcon label={burst.emoji} className="w-2.5 h-2.5" />
                    <span>{burst.emoji}</span>
                  </div>
                )}
                <div className="flex items-start justify-between gap-1.5 leading-snug">
                  <div className="min-w-0 flex-1 break-words">
                    <span className="font-bold text-[#4ade80] mr-1">{msg.nickname}:</span>
                    <span className="text-white/90">{msg.text}</span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleMutePlayer(msg.playerId)}
                      title={isMuted ? "Unmute reactions" : "Mute reactions for this session"}
                      aria-label={isMuted ? `Unmute ${msg.nickname}` : `Mute ${msg.nickname}`}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold border transition-colors cursor-pointer ${
                        isMuted
                          ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
                          : "border-white/15 bg-white/5 text-white/65 hover:text-white"
                      }`}
                    >
                      {isMuted ? (
                        <span className="inline-flex items-center gap-0.5">
                          <VolumeX className="w-2.5 h-2.5" /> Muted
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5">
                          <Volume2 className="w-2.5 h-2.5" /> Mute
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setReportingMsgId((prev) => (prev === msg.id ? null : msg.id))
                      }
                      title="Report message"
                      aria-label={`Report message from ${msg.nickname}`}
                      className="px-1.5 py-0.5 rounded text-[9px] font-bold border border-white/15 bg-white/5 text-white/65 hover:text-rose-300 hover:border-rose-400/40 cursor-pointer"
                    >
                      <Flag className="w-2.5 h-2.5 inline mr-0.5" />
                      Report
                    </button>
                  </div>
                </div>

                {reportingMsgId === msg.id && (
                  <div className="flex items-center gap-1 pt-0.5">
                    <input
                      type="text"
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      placeholder="Reason..."
                      className="flex-1 rounded bg-black/60 border border-white/20 px-2 py-0.5 text-[10px] text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void handleReportSubmit(msg.id, msg.playerId)}
                      className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                    >
                      Send
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Type-in Comment Form */}
      <form onSubmit={handleSubmit} className="p-2 border-t border-white/10 flex gap-1.5 shrink-0">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={200}
          placeholder="Message table..."
          className="flex-1 rounded-lg bg-black/50 border border-white/15 px-2.5 py-1 text-[11px] text-white placeholder:text-white/40 focus:outline-none focus:border-[#4ade80]"
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          aria-label="Send message"
          className="kn-btn-squish rounded-lg bg-[#228b3b] hover:bg-[#2aa547] disabled:opacity-45 text-white px-2.5 py-1 text-xs font-bold inline-flex items-center justify-center cursor-pointer"
        >
          <Send className="w-3 h-3" />
        </button>
      </form>
    </div>
  );
}

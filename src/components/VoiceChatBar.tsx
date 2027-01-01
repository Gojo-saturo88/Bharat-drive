import { useState } from 'react';
import {
  Check,
  Copy,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ChatMessage, PlayerState } from '../shared/types.ts';

interface VoiceChatBarProps {
  roomCode: string;
  players: PlayerState[];
  localPlayerId: string;
  chatMessages: ChatMessage[];
  onSendChat: (text: string) => void;
  voiceEnabled: boolean;
  pttMode: boolean;
  setPttMode: (v: boolean) => void;
  pttHeld: boolean;
  setPttHeld: (v: boolean) => void;
  selfMuted: boolean;
  setSelfMuted: (v: boolean) => void;
  muteAll: boolean;
  setMuteAll: (v: boolean) => void;
  mutedPeers: Set<string>;
  toggleMutePeer: (peerId: string) => void;
  transmitting: boolean;
  voiceError: string | null;
  toggleVoice: () => void;
  reconnecting?: boolean;
}

export function VoiceChatBar({
  roomCode,
  players,
  localPlayerId,
  chatMessages,
  onSendChat,
  voiceEnabled,
  pttMode,
  setPttMode,
  pttHeld,
  setPttHeld,
  selfMuted,
  setSelfMuted,
  muteAll,
  setMuteAll,
  mutedPeers,
  toggleMutePeer,
  transmitting,
  voiceError,
  toggleVoice,
  reconnecting,
}: VoiceChatBarProps) {
  const [chatOpen, setChatOpen] = useState(false);
  const [peersOpen, setPeersOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);

  const remotePlayers = players.filter((p) => p.id !== localPlayerId);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard blocked
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendChat(draft);
    setDraft('');
  };

  return (
    <div className="flex flex-col items-end gap-2 pointer-events-auto">
      {/* Compact Room + Voice + Chat Strip */}
      <div className="flex flex-wrap items-center gap-1.5 bg-[#0B0E14]/90 border border-white/14 rounded-xl px-2.5 py-1.5 text-xs text-white">
        <button
          type="button"
          onClick={() => void copyCode()}
          className="flex items-center gap-1.5 font-mono font-bold tracking-widest text-[#FACC15] hover:text-yellow-200 cursor-pointer"
          title="Copy room code"
        >
          <span>{roomCode}</span>
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 opacity-80" />}
        </button>

        <span className="h-3.5 w-px bg-white/15" />

        <button
          type="button"
          onClick={() => setPeersOpen((o) => !o)}
          className="flex items-center gap-1 text-[#CBD5E1] hover:text-white cursor-pointer"
          title="Players in room"
        >
          <Users className="w-3.5 h-3.5" />
          <span>
            {players.filter((p) => p.connected).length}/8
          </span>
        </button>

        {reconnecting && (
          <span className="text-[10px] font-semibold text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded">
            Reconnecting…
          </span>
        )}

        <span className="h-3.5 w-px bg-white/15" />

        {/* Opt-in Voice Toggle */}
        <button
          type="button"
          onClick={toggleVoice}
          className={`flex items-center gap-1 px-2 py-1 rounded-lg font-medium border cursor-pointer ${
            voiceEnabled
              ? transmitting
                ? 'bg-emerald-600 border-emerald-400 text-white'
                : 'bg-emerald-900/60 border-emerald-500/50 text-emerald-200'
              : 'bg-white/6 border-white/12 text-[#CBD5E1] hover:text-white'
          }`}
          title={voiceEnabled ? 'Turn voice chat off' : 'Turn voice chat on (asks for microphone permission)'}
        >
          {voiceEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{voiceEnabled ? 'Voice On' : 'Voice'}</span>
        </button>

        {voiceEnabled && (
          <>
            <button
              type="button"
              onClick={() => setPttMode(!pttMode)}
              className={`px-1.5 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                pttMode ? 'bg-amber-600/30 border-amber-400/50 text-amber-200' : 'bg-white/6 border-white/12 text-[#CBD5E1]'
              }`}
              title="Toggle Push-to-Talk (V) vs Open Mic"
            >
              {pttMode ? 'PTT (V)' : 'Open'}
            </button>

            {pttMode && (
              <button
                type="button"
                onPointerDown={() => setPttHeld(true)}
                onPointerUp={() => setPttHeld(false)}
                onPointerLeave={() => setPttHeld(false)}
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer select-none ${
                  pttHeld ? 'bg-emerald-500 border-emerald-300 text-[#07100A]' : 'bg-white/10 border-white/15 text-white'
                }`}
                title="Hold to talk"
              >
                {pttHeld ? 'TALKING' : 'HOLD TALK'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelfMuted(!selfMuted)}
              className={`p-1 rounded-lg border cursor-pointer ${
                selfMuted ? 'bg-red-600/35 border-red-400/60 text-red-200' : 'bg-white/6 border-white/12 text-[#CBD5E1] hover:text-white'
              }`}
              title={selfMuted ? 'Unmute self' : 'Mute self'}
              aria-label={selfMuted ? 'Unmute self' : 'Mute self'}
            >
              {selfMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setMuteAll(!muteAll)}
          className={`p-1 rounded-lg border cursor-pointer ${
            muteAll ? 'bg-red-600/35 border-red-400/60 text-red-200' : 'bg-white/6 border-white/12 text-[#CBD5E1] hover:text-white'
          }`}
          title={muteAll ? 'Unmute others' : 'Mute others'}
          aria-label={muteAll ? 'Unmute others' : 'Mute others'}
        >
          {muteAll ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => setChatOpen((o) => !o)}
          className={`flex items-center gap-1 px-2 py-1 rounded-lg border cursor-pointer ${
            chatOpen ? 'bg-sky-600/40 border-sky-400/60 text-white' : 'bg-white/6 border-white/12 text-[#CBD5E1] hover:text-white'
          }`}
          title="Toggle text chat"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Chat</span>
        </button>
      </div>

      {voiceError && (
        <div className="max-w-[280px] text-[11px] bg-red-950/95 border border-red-500/40 text-red-100 rounded-lg px-2.5 py-1.5">
          {voiceError}
        </div>
      )}

      {/* Peer list & per-player mute */}
      {peersOpen && (
        <div className="w-60 bg-[#0B0E14]/94 border border-white/14 rounded-xl p-2.5 text-xs text-white shadow-xl">
          <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-white/10">
            <span className="font-semibold text-[#E2E8F0]">Room Players ({players.length}/8)</span>
            <button
              type="button"
              onClick={() => setPeersOpen(false)}
              className="text-[#94A3B8] hover:text-white cursor-pointer"
              aria-label="Close player list"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {players.map((p) => {
              const isMe = p.id === localPlayerId;
              const isMuted = mutedPeers.has(p.id);
              return (
                <div key={p.id} className="flex items-center justify-between gap-2 py-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.vehicle.color }} />
                    <span className="truncate">{p.name}</span>
                    {isMe && <span className="text-[10px] text-[#94A3B8]">(you)</span>}
                    {!p.connected && <span className="text-[10px] text-amber-400">offline</span>}
                  </div>
                  {!isMe && (
                    <button
                      type="button"
                      onClick={() => toggleMutePeer(p.id)}
                      className={`p-1 rounded border cursor-pointer ${
                        isMuted || muteAll
                          ? 'bg-red-600/25 border-red-400/40 text-red-200'
                          : 'bg-white/6 border-white/10 text-[#CBD5E1]'
                      }`}
                      title={isMuted ? `Unmute ${p.name}` : `Mute ${p.name}`}
                    >
                      {isMuted || muteAll ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                  )}
                </div>
              );
            })}
            {remotePlayers.length === 0 && (
              <p className="text-[11px] text-[#94A3B8] py-1">Share code {roomCode} with up to 7 friends.</p>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Text Chat Drawer */}
      {chatOpen && (
        <div className="w-72 sm:w-80 bg-[#0B0E14]/94 border border-white/14 rounded-xl p-2.5 flex flex-col gap-2 text-xs text-white shadow-xl">
          <div className="flex items-center justify-between border-b border-white/10 pb-1">
            <span className="font-semibold text-[#E2E8F0]">Room Chat</span>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="text-[#94A3B8] hover:text-white cursor-pointer"
              aria-label="Close chat"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
            {chatMessages.length === 0 && (
              <p className="text-[11px] text-[#94A3B8]">No messages yet. Say hello!</p>
            )}
            {chatMessages.map((m) => (
              <div key={m.id} className={m.system ? 'text-[#94A3B8] italic text-[11px]' : 'text-[12px] leading-snug'}>
                {!m.system && <span className="font-semibold text-[#FACC15] mr-1.5">{m.senderName}:</span>}
                <span className="break-words">{m.text}</span>
              </div>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={200}
              placeholder="Message room…"
              className="flex-1 min-w-0 bg-[#141A24] border border-white/12 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-[#64748B] focus:outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              className="p-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
              aria-label="Send message"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

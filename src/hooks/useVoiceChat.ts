import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerState, RtcSignalData } from '../shared/types.ts';
import type { RtcSignalHandler } from './useMultiplayer.ts';

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
};

interface UseVoiceChatOptions {
  localPlayerId: string;
  roomCode: string | null;
  players: PlayerState[];
  sendRtcSignal: (targetId: string, data: RtcSignalData) => void;
  registerRtcHandler: (handler: RtcSignalHandler | null) => void;
}

export function useVoiceChat({
  localPlayerId,
  roomCode,
  players,
  sendRtcSignal,
  registerRtcHandler,
}: UseVoiceChatOptions) {
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [pttMode, setPttMode] = useState(true);
  const [pttHeld, setPttHeld] = useState(false);
  const [selfMuted, setSelfMuted] = useState(false);
  const [muteAll, setMuteAll] = useState(false);
  const [mutedPeers, setMutedPeers] = useState<Set<string>>(() => new Set());
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [connectedPeers, setConnectedPeers] = useState<string[]>([]);

  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const makingOfferRef = useRef<Set<string>>(new Set());
  const voiceEnabledRef = useRef(false);
  voiceEnabledRef.current = voiceEnabled;

  const muteAllRef = useRef(false);
  muteAllRef.current = muteAll;
  const mutedPeersRef = useRef<Set<string>>(mutedPeers);
  mutedPeersRef.current = mutedPeers;

  const applyAudioMuteStates = useCallback(() => {
    for (const [peerId, el] of audioElsRef.current.entries()) {
      el.muted = muteAllRef.current || mutedPeersRef.current.has(peerId);
    }
  }, []);

  const syncTrackEnabled = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const allowTx = voiceEnabled && !selfMuted && (!pttMode || pttHeld);
    stream.getAudioTracks().forEach((t) => {
      t.enabled = allowTx;
    });
  }, [voiceEnabled, selfMuted, pttMode, pttHeld]);

  useEffect(() => {
    syncTrackEnabled();
  }, [syncTrackEnabled]);

  useEffect(() => {
    applyAudioMuteStates();
  }, [muteAll, mutedPeers, applyAudioMuteStates]);

  const refreshConnectedPeers = useCallback(() => {
    const list: string[] = [];
    for (const [id, pc] of peersRef.current.entries()) {
      if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected') {
        list.push(id);
      }
    }
    setConnectedPeers(list);
  }, []);

  const cleanupPeer = useCallback((peerId: string) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      peersRef.current.delete(peerId);
    }
    const el = audioElsRef.current.get(peerId);
    if (el) {
      el.srcObject = null;
      el.remove();
      audioElsRef.current.delete(peerId);
    }
    makingOfferRef.current.delete(peerId);
    refreshConnectedPeers();
  }, [refreshConnectedPeers]);

  const ensurePeer = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(ICE_CONFIG);
      peersRef.current.set(peerId, pc);

      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendRtcSignal(peerId, {
            kind: 'ice',
            candidate: {
              candidate: ev.candidate.candidate,
              sdpMid: ev.candidate.sdpMid,
              sdpMLineIndex: ev.candidate.sdpMLineIndex,
            },
          });
        }
      };

      pc.ontrack = (ev) => {
        let audio = audioElsRef.current.get(peerId);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          audio.setAttribute('playsinline', 'true');
          audio.style.display = 'none';
          document.body.appendChild(audio);
          audioElsRef.current.set(peerId, audio);
        }
        audio.srcObject = ev.streams[0] ?? new MediaStream([ev.track]);
        audio.muted = muteAllRef.current || mutedPeersRef.current.has(peerId);
        void audio.play().catch(() => {
          // autoplay might await user gesture
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupPeer(peerId);
        } else {
          refreshConnectedPeers();
        }
      };

      return pc;
    },
    [sendRtcSignal, cleanupPeer, refreshConnectedPeers],
  );

  const stopVoice = useCallback(() => {
    setVoiceEnabled(false);
    setPttHeld(false);
    for (const id of Array.from(peersRef.current.keys())) {
      cleanupPeer(id);
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setConnectedPeers([]);
  }, [cleanupPeer]);

  // Ask for mic permission ONLY when player explicitly turns voice on
  const startVoice = useCallback(async () => {
    setVoiceError(null);
    if (!roomCode) {
      setVoiceError('Join a room first to use voice chat.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Microphone is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localStreamRef.current = stream;
      setVoiceEnabled(true);
      // Initiate offers only to peers with larger ID (polite/impolite tie-breaker)
      for (const p of players) {
        if (p.id === localPlayerId || !p.connected) continue;
        const pc = ensurePeer(p.id);
        if (localPlayerId < p.id) {
          makingOfferRef.current.add(p.id);
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            if (offer.sdp) sendRtcSignal(p.id, { kind: 'offer', sdp: offer.sdp });
          } finally {
            makingOfferRef.current.delete(p.id);
          }
        }
      }
    } catch {
      setVoiceError('Microphone access denied. Check browser permissions or use text chat.');
      setVoiceEnabled(false);
    }
  }, [roomCode, players, localPlayerId, ensurePeer, sendRtcSignal]);

  const toggleVoice = useCallback(() => {
    if (voiceEnabled) {
      stopVoice();
    } else {
      void startVoice();
    }
  }, [voiceEnabled, startVoice, stopVoice]);

  const toggleMutePeer = useCallback((peerId: string) => {
    setMutedPeers((prev) => {
      const next = new Set(prev);
      if (next.has(peerId)) next.delete(peerId);
      else next.add(peerId);
      return next;
    });
  }, []);

  // Register signaling handler while inside a room
  useEffect(() => {
    if (!roomCode) {
      registerRtcHandler(null);
      stopVoice();
      return;
    }

    const handler: RtcSignalHandler = async (fromId, data) => {
      try {
        const pc = ensurePeer(fromId);
        const polite = localPlayerId < fromId;

        if (data.kind === 'offer') {
          const offerCollision = makingOfferRef.current.has(fromId) || pc.signalingState !== 'stable';
          if (offerCollision && !polite) return;
          await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
          // Attach local mic tracks if voice was enabled
          if (localStreamRef.current) {
            const senders = pc.getSenders();
            for (const track of localStreamRef.current.getTracks()) {
              if (!senders.some((s) => s.track === track)) {
                pc.addTrack(track, localStreamRef.current);
              }
            }
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (answer.sdp) sendRtcSignal(fromId, { kind: 'answer', sdp: answer.sdp });
        } else if (data.kind === 'answer') {
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
          }
        } else if (data.kind === 'ice') {
          try {
            await pc.addIceCandidate(data.candidate);
          } catch {
            // ignore stale candidate
          }
        }
      } catch {
        // silent signaling error recovery
      }
    };

    registerRtcHandler(handler);
    return () => registerRtcHandler(null);
  }, [roomCode, localPlayerId, ensurePeer, sendRtcSignal, registerRtcHandler, stopVoice]);

  // Clean up peers that left the room & offer to newly joined peers when voice is active
  useEffect(() => {
    if (!roomCode) return;
    const liveIds = new Set(players.filter((p) => p.connected && p.id !== localPlayerId).map((p) => p.id));
    for (const id of Array.from(peersRef.current.keys())) {
      if (!liveIds.has(id)) cleanupPeer(id);
    }
    if (!voiceEnabledRef.current || !localStreamRef.current) return;
    for (const id of liveIds) {
      if (!peersRef.current.has(id) && localPlayerId < id) {
        const pc = ensurePeer(id);
        makingOfferRef.current.add(id);
        void pc
          .createOffer()
          .then(async (offer) => {
            await pc.setLocalDescription(offer);
            if (offer.sdp) sendRtcSignal(id, { kind: 'offer', sdp: offer.sdp });
          })
          .catch(() => {})
          .finally(() => {
            makingOfferRef.current.delete(id);
          });
      }
    }
  }, [roomCode, players, localPlayerId, ensurePeer, cleanupPeer, sendRtcSignal]);

  // Push-to-talk keyboard binding (KeyV)
  useEffect(() => {
    if (!voiceEnabled || !pttMode) return;
    const onDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (e.code === 'KeyV') setPttHeld(true);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyV') setPttHeld(false);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [voiceEnabled, pttMode]);

  // Cleanup on unmount
  useEffect(() => () => stopVoice(), [stopVoice]);

  const transmitting = voiceEnabled && !selfMuted && (!pttMode || pttHeld);

  return {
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
    connectedPeers,
    voiceError,
    toggleVoice,
    stopVoice,
  };
}

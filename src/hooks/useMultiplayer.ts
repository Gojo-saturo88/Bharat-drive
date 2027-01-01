import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChatMessage,
  ClientMessage,
  RoomSnapshot,
  RoomSummary,
  RtcSignalData,
  ServerMessage,
  VehicleConfig,
} from '../shared/types.ts';

function getSessionToken(): string {
  try {
    const existing = sessionStorage.getItem('apex_ow_session_token');
    if (existing && existing.length >= 12) return existing;
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    const token = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem('apex_ow_session_token', token);
    return token;
  } catch {
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 12)}`;
  }
}

export type RtcSignalHandler = (fromId: string, data: RtcSignalData) => void;

export function useMultiplayer() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const sessionTokenRef = useRef<string>(getSessionToken());
  const rtcHandlerRef = useRef<RtcSignalHandler | null>(null);
  const activeRoomRef = useRef<string | null>(null);
  const lastProfileRef = useRef<{ name: string; vehicle: VehicleConfig } | null>(null);

  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState('');
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const connect = useCallback(() => {
    if (!mountedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      if (!mountedRef.current) return;
      setConnected(true);
      setError(null);
      // Automatically attempt seamless reconnect if player was inside a room
      const prevCode = activeRoomRef.current;
      const profile = lastProfileRef.current;
      if (prevCode && profile) {
        setReconnecting(true);
        ws.send(
          JSON.stringify({
            type: 'room:reconnect',
            code: prevCode,
            sessionToken: sessionTokenRef.current,
            name: profile.name,
            vehicle: profile.vehicle,
          } satisfies ClientMessage),
        );
      }
    };

    ws.onmessage = (ev) => {
      if (!mountedRef.current) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'connected':
          setPlayerId(msg.playerId);
          break;
        case 'room:joined':
          activeRoomRef.current = msg.room.code;
          setPlayerId(msg.playerId);
          setRoom(msg.room);
          setChatMessages(msg.chatHistory ?? []);
          setError(null);
          setReconnecting(false);
          break;
        case 'room:state':
          setRoom(msg.room);
          break;
        case 'room:left':
          activeRoomRef.current = null;
          setRoom(null);
          setChatMessages([]);
          setReconnecting(false);
          break;
        case 'chat:msg':
          setChatMessages((prev) => [...prev.slice(-79), msg.message]);
          break;
        case 'rtc:signal':
          rtcHandlerRef.current?.(msg.fromId, msg.data);
          break;
        case 'rooms:list':
          setPublicRooms(msg.rooms);
          break;
        case 'error':
          setReconnecting(false);
          if (msg.code === 'not_found') {
            activeRoomRef.current = null;
          }
          setError(msg.message);
          break;
      }
    };

    ws.onclose = () => {
      if (!mountedRef.current) return;
      setConnected(false);
      wsRef.current = null;
      if (activeRoomRef.current) setReconnecting(true);
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      reconnectTimer.current = window.setTimeout(connect, 1800);
    };

    ws.onerror = () => {
      // handled in onclose
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    connect();
    return () => {
      mountedRef.current = false;
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const refreshRooms = useCallback(async () => {
    try {
      const res = await fetch('/api/rooms');
      if (!res.ok) return;
      const data = (await res.json()) as { rooms: RoomSummary[] };
      if (mountedRef.current) setPublicRooms(data.rooms ?? []);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    if (room) return;
    void refreshRooms();
    const id = window.setInterval(() => void refreshRooms(), 4000);
    return () => window.clearInterval(id);
  }, [room, refreshRooms]);

  const clearError = useCallback(() => setError(null), []);

  const createRoom = useCallback(
    (name: string, vehicle: VehicleConfig, isPublic: boolean) => {
      lastProfileRef.current = { name, vehicle };
      send({
        type: 'room:create',
        name,
        vehicle,
        isPublic,
        sessionToken: sessionTokenRef.current,
      });
    },
    [send],
  );

  const joinRoom = useCallback(
    (code: string, name: string, vehicle: VehicleConfig) => {
      const clean = code.trim().toUpperCase().slice(0, 6);
      lastProfileRef.current = { name, vehicle };
      send({
        type: 'room:join',
        code: clean,
        name,
        vehicle,
        sessionToken: sessionTokenRef.current,
      });
    },
    [send],
  );

  const leaveRoom = useCallback(() => {
    activeRoomRef.current = null;
    send({ type: 'room:leave' });
    setRoom(null);
    setChatMessages([]);
  }, [send]);

  const updateVehicle = useCallback(
    (vehicle: VehicleConfig) => {
      if (lastProfileRef.current) lastProfileRef.current.vehicle = vehicle;
      send({ type: 'player:update_vehicle', vehicle });
    },
    [send],
  );

  const updateName = useCallback(
    (name: string) => {
      if (lastProfileRef.current) lastProfileRef.current.name = name;
      send({ type: 'player:update_name', name });
    },
    [send],
  );

  const sendState = useCallback(
    (payload: Omit<Extract<ClientMessage, { type: 'player:state' }>, 'type'>) => {
      send({ type: 'player:state', ...payload });
    },
    [send],
  );

  const sendChat = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      send({ type: 'chat:send', text: trimmed.slice(0, 200) });
    },
    [send],
  );

  const sendRtcSignal = useCallback(
    (targetId: string, data: RtcSignalData) => {
      send({ type: 'rtc:signal', targetId, data });
    },
    [send],
  );

  const registerRtcHandler = useCallback((handler: RtcSignalHandler | null) => {
    rtcHandlerRef.current = handler;
  }, []);

  return {
    connected,
    reconnecting,
    playerId,
    room,
    publicRooms,
    chatMessages,
    error,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    updateVehicle,
    updateName,
    sendState,
    sendChat,
    sendRtcSignal,
    registerRtcHandler,
    refreshRooms,
  };
}

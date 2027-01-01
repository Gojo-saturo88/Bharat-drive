import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  ChatMessage,
  ClientMessage,
  PlayerState,
  RoomSnapshot,
  RoomSummary,
  RtcSignalData,
  ServerMessage,
} from './src/shared/types.ts';
import { sanitizeVehicleConfig } from './src/shared/vehicles.ts';
import { getGridTransform, getTrack } from './src/shared/tracks.ts';
import { registerAdminModelRoutes } from './server/adminModels.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS = 8;
const TICK_MS = 66; // ~15 Hz smooth open-world position sync
const RECONNECT_GRACE_MS = 30_000;
const MAX_CHAT_HISTORY = 40;
const MIN_CHAT_GAP_MS = 280;
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface InternalPlayer extends PlayerState {
  ws: WebSocket | null;
  sessionToken: string;
  disconnectedAtMs: number | null;
  lastChatMs: number;
}

interface Room {
  code: string;
  isPublic: boolean;
  hostId: string;
  players: Map<string, InternalPlayer>;
  chatHistory: ChatMessage[];
  dirty: boolean;
}

const rooms = new Map<string, Room>();
const socketToMeta = new Map<WebSocket, { playerId: string; roomCode: string | null }>();

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Driver';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 18);
  return cleaned || 'Driver';
}

function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function sanitizeToken(raw: unknown): string {
  if (typeof raw !== 'string') return randomUUID();
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64);
  return cleaned.length >= 8 ? cleaned : randomUUID();
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 200);
}

function isValidRtcSignal(data: unknown): data is RtcSignalData {
  if (!data || typeof data !== 'object') return false;
  const d = data as Record<string, unknown>;
  if (d.kind === 'offer' || d.kind === 'answer') {
    return typeof d.sdp === 'string' && d.sdp.length > 0 && d.sdp.length < 32_000;
  }
  if (d.kind === 'ice') {
    const c = d.candidate as Record<string, unknown> | undefined;
    return Boolean(c && typeof c === 'object' && typeof c.candidate === 'string' && c.candidate.length < 2048);
  }
  return false;
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 150; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
}

function sendJson(ws: WebSocket | null, payload: ServerMessage): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // ignore broken socket
  }
}

function toPublicPlayer(p: InternalPlayer): PlayerState {
  return {
    id: p.id,
    name: p.name,
    isHost: p.isHost,
    vehicle: p.vehicle,
    x: Number(p.x.toFixed(2)),
    y: Number(p.y.toFixed(2)),
    z: Number(p.z.toFixed(2)),
    heading: Number(p.heading.toFixed(4)),
    speed: Number(p.speed.toFixed(2)),
    steer: Number(p.steer.toFixed(3)),
    drifting: p.drifting,
    boosting: p.boosting,
    offTrack: p.offTrack,
    onFoot: p.onFoot,
    ridingWithId: p.ridingWithId,
    connected: p.connected,
    lastSeenMs: p.lastSeenMs,
  };
}

function buildSnapshot(room: Room): RoomSnapshot {
  return {
    code: room.code,
    hostId: room.hostId,
    isPublic: room.isPublic,
    players: Array.from(room.players.values()).map(toPublicPlayer),
  };
}

function broadcastRoom(room: Room, msg: ServerMessage, excludePlayerId?: string): void {
  const encoded = JSON.stringify(msg);
  for (const p of room.players.values()) {
    if (excludePlayerId && p.id === excludePlayerId) continue;
    if (p.ws && p.ws.readyState === WebSocket.OPEN) {
      try {
        p.ws.send(encoded);
      } catch {
        // skip broken pipe
      }
    }
  }
}

function pushSystemChat(room: Room, text: string): void {
  const msg: ChatMessage = {
    id: `sys_${randomUUID().slice(0, 8)}`,
    senderId: 'system',
    senderName: 'System',
    text,
    timestamp: Date.now(),
    system: true,
  };
  room.chatHistory.push(msg);
  if (room.chatHistory.length > MAX_CHAT_HISTORY) {
    room.chatHistory.splice(0, room.chatHistory.length - MAX_CHAT_HISTORY);
  }
  broadcastRoom(room, { type: 'chat:msg', message: msg });
}

function getRoomSummaries(): RoomSummary[] {
  const list: RoomSummary[] = [];
  for (const room of rooms.values()) {
    if (!room.isPublic) continue;
    const activeCount = Array.from(room.players.values()).filter((p) => p.connected).length;
    if (activeCount === 0) continue;
    const host = room.players.get(room.hostId);
    list.push({
      code: room.code,
      playerCount: room.players.size,
      maxPlayers: MAX_PLAYERS,
      hostName: host?.name ?? 'Host',
    });
  }
  return list;
}

function removePlayerFromRoom(room: Room, playerId: string, reasonText?: string): void {
  const target = room.players.get(playerId);
  if (!target) return;
  room.players.delete(playerId);

  // Drop passengers if driver left
  for (const other of room.players.values()) {
    if (other.ridingWithId === playerId) {
      other.ridingWithId = null;
      other.onFoot = true;
    }
  }

  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === playerId) {
    const connected = Array.from(room.players.values()).find((p) => p.connected) ?? Array.from(room.players.values())[0];
    if (connected) {
      room.hostId = connected.id;
      connected.isHost = true;
    }
  }
  if (reasonText) pushSystemChat(room, reasonText);
  room.dirty = true;
  broadcastRoom(room, { type: 'room:state', room: buildSnapshot(room) });
}

function leaveCurrentRoom(ws: WebSocket, notify: boolean, permanent = true): void {
  const meta = socketToMeta.get(ws);
  if (!meta || !meta.roomCode) return;
  const room = rooms.get(meta.roomCode);
  const pid = meta.playerId;
  meta.roomCode = null;
  if (!room) {
    if (notify) sendJson(ws, { type: 'room:left' });
    return;
  }

  const p = room.players.get(pid);
  if (!p) {
    if (notify) sendJson(ws, { type: 'room:left' });
    return;
  }

  if (permanent) {
    removePlayerFromRoom(room, pid, `${p.name} left the room.`);
  } else {
    // Allow 30s grace window to reconnect without losing vehicle/position/host
    p.connected = false;
    p.ws = null;
    p.speed = 0;
    p.disconnectedAtMs = Date.now();
    room.dirty = true;
    pushSystemChat(room, `${p.name} disconnected (waiting to reconnect...).`);
    broadcastRoom(room, { type: 'room:state', room: buildSnapshot(room) });
  }

  if (notify) {
    sendJson(ws, { type: 'room:left' });
  }
}

function createSpawnTransform(slotIndex: number) {
  const track = getTrack('grand_loop');
  return getGridTransform(track, slotIndex % 8);
}

function createRoom(
  ws: WebSocket,
  playerId: string,
  name: string,
  vehicleRaw: unknown,
  isPublic: boolean,
  sessionTokenRaw: unknown,
): Room {
  leaveCurrentRoom(ws, false, true);
  const code = generateRoomCode();
  const spawn = createSpawnTransform(0);
  const now = Date.now();

  const room: Room = {
    code,
    isPublic: Boolean(isPublic),
    hostId: playerId,
    players: new Map(),
    chatHistory: [],
    dirty: false,
  };

  const player: InternalPlayer = {
    id: playerId,
    name: sanitizeName(name),
    isHost: true,
    vehicle: sanitizeVehicleConfig(vehicleRaw),
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    heading: spawn.heading,
    speed: 0,
    steer: 0,
    drifting: false,
    boosting: false,
    offTrack: false,
    onFoot: false,
    ridingWithId: null,
    connected: true,
    lastSeenMs: now,
    ws,
    sessionToken: sanitizeToken(sessionTokenRaw),
    disconnectedAtMs: null,
    lastChatMs: 0,
  };

  room.players.set(playerId, player);
  rooms.set(code, room);

  const meta = socketToMeta.get(ws);
  if (meta) meta.roomCode = code;

  pushSystemChat(room, `Room ${code} created. Share the code for up to ${MAX_PLAYERS} friends!`);
  sendJson(ws, {
    type: 'room:joined',
    playerId,
    room: buildSnapshot(room),
    chatHistory: room.chatHistory,
  });
  return room;
}

function joinRoom(
  ws: WebSocket,
  playerId: string,
  room: Room,
  name: string,
  vehicleRaw: unknown,
  sessionTokenRaw: unknown,
): void {
  const token = sanitizeToken(sessionTokenRaw);

  // Check if this player is reconnecting with their previous session token
  const existingByToken = Array.from(room.players.values()).find((p) => p.sessionToken === token);
  if (existingByToken) {
    reconnectPlayer(ws, room, existingByToken, name, vehicleRaw);
    return;
  }

  if (room.players.size >= MAX_PLAYERS) {
    sendJson(ws, { type: 'error', code: 'full', message: `Room "${room.code}" is full (max ${MAX_PLAYERS} players).` });
    return;
  }

  leaveCurrentRoom(ws, false, true);

  const spawn = createSpawnTransform(room.players.size);
  const now = Date.now();
  const player: InternalPlayer = {
    id: playerId,
    name: sanitizeName(name),
    isHost: false,
    vehicle: sanitizeVehicleConfig(vehicleRaw),
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    heading: spawn.heading,
    speed: 0,
    steer: 0,
    drifting: false,
    boosting: false,
    offTrack: false,
    onFoot: false,
    ridingWithId: null,
    connected: true,
    lastSeenMs: now,
    ws,
    sessionToken: token,
    disconnectedAtMs: null,
    lastChatMs: 0,
  };

  room.players.set(playerId, player);
  const meta = socketToMeta.get(ws);
  if (meta) meta.roomCode = room.code;

  pushSystemChat(room, `${player.name} joined the room.`);
  const snap = buildSnapshot(room);
  sendJson(ws, {
    type: 'room:joined',
    playerId,
    room: snap,
    chatHistory: room.chatHistory,
  });
  broadcastRoom(room, { type: 'room:state', room: snap }, playerId);
}

function reconnectPlayer(
  ws: WebSocket,
  room: Room,
  existing: InternalPlayer,
  name: string,
  vehicleRaw: unknown,
): void {
  leaveCurrentRoom(ws, false, true);

  // Close stale socket if still open
  if (existing.ws && existing.ws !== ws && existing.ws.readyState === WebSocket.OPEN) {
    try {
      existing.ws.close();
    } catch {
      // ignore
    }
  }

  existing.ws = ws;
  existing.connected = true;
  existing.disconnectedAtMs = null;
  existing.lastSeenMs = Date.now();
  if (name) existing.name = sanitizeName(name);
  if (vehicleRaw) existing.vehicle = sanitizeVehicleConfig(vehicleRaw);

  const meta = socketToMeta.get(ws);
  if (meta) {
    meta.playerId = existing.id;
    meta.roomCode = room.code;
  }

  pushSystemChat(room, `${existing.name} reconnected.`);
  const snap = buildSnapshot(room);
  sendJson(ws, {
    type: 'room:joined',
    playerId: existing.id,
    room: snap,
    chatHistory: room.chatHistory,
  });
  broadcastRoom(room, { type: 'room:state', room: snap }, existing.id);
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  // Discover optional CC0 .glb models from public/models/ AND enabled /admin uploads
  app.get('/api/world-models', (_req, res) => {
    const modelsDir = path.resolve(__dirname, 'public', 'models');
    const npcs: string[] = [];
    const vehicles: Record<string, string> = {};
    const transforms: Record<string, { scale: number; rotationX: number; rotationY: number; rotationZ: number; heightOffset: number }> = {};
    try {
      if (fs.existsSync(modelsDir)) {
        const files = fs
          .readdirSync(modelsDir)
          .filter((f) => f.toLowerCase().endsWith('.glb') && !f.includes('..') && !f.includes('/'))
          .sort();
        for (const f of files) {
          const lower = f.toLowerCase();
          const url = `/models/${encodeURIComponent(f)}`;
          if (lower.startsWith('npc_') || lower.startsWith('character_')) {
            npcs.push(url);
          } else if (lower === 'car.glb') {
            vehicles.car = url;
          } else if (lower === 'bus.glb') {
            vehicles.bus = url;
          } else if (lower === 'truck.glb') {
            vehicles.truck = url;
          } else if (lower === 'bike.glb' || lower === 'motorcycle.glb') {
            vehicles.bike = url;
          }
        }
      }
      // Also include enabled .glb models uploaded via /admin so users don't hit chat upload limits
      const adminJson = path.resolve(__dirname, 'data', 'models.json');
      if (fs.existsSync(adminJson)) {
        const raw = JSON.parse(fs.readFileSync(adminJson, 'utf8'));
        if (Array.isArray(raw)) {
          for (const m of raw) {
            if (!m || !m.enabled || typeof m.id !== 'string') continue;
            if (!/^[a-f0-9-]{8,64}$/i.test(m.id)) continue;
            const url = `/api/models/${encodeURIComponent(m.id)}/file`;
            const cat = String(m.category || '').toLowerCase();
            transforms[url] = {
              scale: Number.isFinite(Number(m.scale)) ? Number(m.scale) : 1,
              rotationX: Number.isFinite(Number(m.rotationX)) ? Number(m.rotationX) : 0,
              rotationY: Number.isFinite(Number(m.rotationY)) ? Number(m.rotationY) : 0,
              rotationZ: Number.isFinite(Number(m.rotationZ)) ? Number(m.rotationZ) : 0,
              heightOffset: Number.isFinite(Number(m.heightOffset)) ? Number(m.heightOffset) : 0,
            };
            if (cat === 'human') {
              npcs.push(url);
            } else if (cat === 'car' && !vehicles.car) {
              vehicles.car = url;
            } else if (cat === 'bus' && !vehicles.bus) {
              vehicles.bus = url;
            } else if (cat === 'truck' && !vehicles.truck) {
              vehicles.truck = url;
            } else if (cat === 'bike' && !vehicles.bike) {
              vehicles.bike = url;
            }
          }
        }
      }
    } catch {
      // Return partial/empty manifest cleanly if unreadable
    }
    res.json({ npcs, vehicles, transforms });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: getRoomSummaries() });
  });

  // Backwards-safe empty leaderboard endpoint so older cached clients never 404
  app.get('/api/leaderboard', (_req, res) => {
    res.json({ entries: [] });
  });

  // Admin panel & custom 3D model storage API
  registerAdminModelRoutes(app, __dirname);

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 48 * 1024 });

  wss.on('connection', (ws) => {
    const playerId = `p_${randomUUID().slice(0, 8)}`;
    socketToMeta.set(ws, { playerId, roomCode: null });
    sendJson(ws, { type: 'connected', playerId });
    sendJson(ws, { type: 'rooms:list', rooms: getRoomSummaries() });

    ws.on('message', (rawBuf) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(rawBuf.toString()) as ClientMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      const meta = socketToMeta.get(ws);
      if (!meta) return;
      const room = meta.roomCode ? rooms.get(meta.roomCode) : undefined;
      const me = room?.players.get(meta.playerId);

      switch (msg.type) {
        case 'room:create': {
          createRoom(ws, meta.playerId, msg.name, msg.vehicle, msg.isPublic, msg.sessionToken);
          break;
        }
        case 'room:join': {
          const code = sanitizeRoomCode(msg.code);
          if (code.length !== 6) {
            sendJson(ws, { type: 'error', code: 'invalid', message: 'Enter a valid 6-character room code.' });
            return;
          }
          const target = rooms.get(code);
          if (!target) {
            sendJson(ws, { type: 'error', code: 'not_found', message: `Room "${code}" was not found.` });
            return;
          }
          joinRoom(ws, meta.playerId, target, msg.name, msg.vehicle, msg.sessionToken);
          break;
        }
        case 'room:reconnect': {
          const code = sanitizeRoomCode(msg.code);
          const token = sanitizeToken(msg.sessionToken);
          const target = rooms.get(code);
          if (!target) {
            sendJson(ws, { type: 'error', code: 'not_found', message: `Room "${code}" has expired.` });
            return;
          }
          const existing = Array.from(target.players.values()).find((p) => p.sessionToken === token);
          if (existing) {
            reconnectPlayer(ws, target, existing, msg.name, msg.vehicle);
          } else {
            joinRoom(ws, meta.playerId, target, msg.name, msg.vehicle, token);
          }
          break;
        }
        case 'room:leave': {
          leaveCurrentRoom(ws, true, true);
          break;
        }
        case 'player:update_vehicle': {
          if (!room || !me) return;
          me.vehicle = sanitizeVehicleConfig(msg.vehicle);
          room.dirty = true;
          broadcastRoom(room, { type: 'room:state', room: buildSnapshot(room) });
          break;
        }
        case 'player:update_name': {
          if (!room || !me) return;
          me.name = sanitizeName(msg.name);
          room.dirty = true;
          broadcastRoom(room, { type: 'room:state', room: buildSnapshot(room) });
          break;
        }
        case 'player:state': {
          if (!room || !me) return;
          const x = Number(msg.x);
          const y = Number(msg.y);
          const z = Number(msg.z);
          const heading = Number(msg.heading);
          const speed = Number(msg.speed);
          if (![x, y, z, heading, speed].every(Number.isFinite)) return;
          if (Math.abs(x) > 1200 || Math.abs(z) > 1200 || y < -15 || y > 120) return;

          me.x = x;
          me.y = y;
          me.z = z;
          me.heading = heading;
          me.speed = Math.max(-50, Math.min(130, speed));
          me.steer = Math.max(-1, Math.min(1, Number(msg.steer) || 0));
          me.drifting = Boolean(msg.drifting);
          me.boosting = Boolean(msg.boosting);
          me.offTrack = Boolean(msg.offTrack);
          me.onFoot = Boolean(msg.onFoot);

          if (msg.ridingWithId && msg.ridingWithId !== me.id && room.players.has(msg.ridingWithId)) {
            me.ridingWithId = msg.ridingWithId;
          } else {
            me.ridingWithId = null;
          }
          me.lastSeenMs = Date.now();
          room.dirty = true;
          break;
        }
        case 'chat:send': {
          if (!room || !me) return;
          const now = Date.now();
          if (now - me.lastChatMs < MIN_CHAT_GAP_MS) return;
          const text = sanitizeChatText(msg.text);
          if (!text) return;
          me.lastChatMs = now;
          const chatMsg: ChatMessage = {
            id: `c_${randomUUID().slice(0, 8)}`,
            senderId: me.id,
            senderName: me.name,
            text,
            timestamp: now,
          };
          room.chatHistory.push(chatMsg);
          if (room.chatHistory.length > MAX_CHAT_HISTORY) {
            room.chatHistory.splice(0, room.chatHistory.length - MAX_CHAT_HISTORY);
          }
          broadcastRoom(room, { type: 'chat:msg', message: chatMsg });
          break;
        }
        case 'rtc:signal': {
          // Strict room-scoped WebRTC peer signaling relay
          if (!room || !me) return;
          if (typeof msg.targetId !== 'string' || msg.targetId === me.id) return;
          if (!isValidRtcSignal(msg.data)) return;
          const target = room.players.get(msg.targetId);
          if (!target || !target.ws || target.ws.readyState !== WebSocket.OPEN) return;
          sendJson(target.ws, {
            type: 'rtc:signal',
            fromId: me.id,
            data: msg.data,
          });
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws, false, false);
      socketToMeta.delete(ws);
    });
  });

  // ~15 Hz broadcast loop + disconnected player grace-window reaper
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      for (const p of room.players.values()) {
        if (!p.connected && p.disconnectedAtMs !== null && now - p.disconnectedAtMs > RECONNECT_GRACE_MS) {
          removePlayerFromRoom(room, p.id, `${p.name} timed out.`);
        }
      }
      if (!rooms.has(room.code)) continue;
      if (room.dirty) {
        room.dirty = false;
        broadcastRoom(room, { type: 'room:state', room: buildSnapshot(room) });
      }
    }
  }, TICK_MS);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const distSrcAssets = path.join(distPath, 'src/assets');
    if (fs.existsSync(distSrcAssets)) {
      app.use('/src/assets', express.static(distSrcAssets));
    }
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Open-world India server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

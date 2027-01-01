export type BodyStyle =
  | 'coupe'
  | 'supra_mk5'
  | 'bmw_m4_csl'
  | 'muscle'
  | 'suv'
  | 'formula'
  | 'auto'
  | 'motorcycle'
  | 'scooter'
  | 'bus'
  | 'truck'
  | 'tractor';

export type PaintFinish = 'metallic' | 'matte' | 'gloss' | 'pearl';
export type LiveryStyle = 'none' | 'center' | 'dual' | 'side' | 'chevron' | 'number';
export type SpoilerStyle = 'none' | 'lip' | 'gt' | 'swan' | 'wing';
export type RimStyle = 'spoke5' | 'mesh' | 'turbofan' | 'deepdish';
export type LightTint = 'amber' | 'ice' | 'emerald' | 'crimson' | 'violet';
export type TrackId = 'grand_loop';
export type CameraMode = 'chase' | 'hood' | 'cockpit' | 'orbit';
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type TrackZoneId = 'city' | 'bridge' | 'highway' | 'mountain' | 'tunnel';
export type WeatherMode = 'auto' | 'clear' | 'rain';
export type AreaId = 'city' | 'bazaar' | 'riverside' | 'village' | 'highway' | 'mountains';

export interface VehicleTuning {
  engine: number; // 1..5
  tires: number; // 1..5
  aero: number; // 1..5
  nitro: number; // 1..5
}

export interface VehicleConfig {
  body: BodyStyle;
  color: string;
  accentColor: string;
  finish: PaintFinish;
  livery: LiveryStyle;
  spoiler: SpoilerStyle;
  rimStyle: RimStyle;
  rimColor: string;
  lightTint: LightTint;
  carNumber: number;
  tuning: VehicleTuning;
  customModelId?: string;
}

export interface SavedBuild {
  id: string;
  name: string;
  config: VehicleConfig;
}

export interface DerivedStats {
  topSpeed: number;
  accel: number;
  grip: number;
  driftTurn: number;
  nitroPower: number;
  nitroCapacity: number;
  nitroRecharge: number;
  statBars: {
    speed: number;
    acceleration: number;
    handling: number;
    boost: number;
  };
}

export interface PlayerState {
  id: string;
  name: string;
  isHost: boolean;
  vehicle: VehicleConfig;
  x: number;
  y: number;
  z: number;
  heading: number; // radians, 0 = +Z
  speed: number;
  steer: number;
  drifting: boolean;
  boosting: boolean;
  offTrack: boolean;
  onFoot: boolean;
  ridingWithId: string | null;
  connected: boolean;
  lastSeenMs: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export interface RoomSummary {
  code: string;
  playerCount: number;
  maxPlayers: number;
  hostName: string;
}

export interface RoomSnapshot {
  code: string;
  hostId: string;
  players: PlayerState[];
  isPublic: boolean;
}

export type MissionKind = 'auto_ride' | 'food_delivery' | 'truck_cargo';

export interface MissionDef {
  id: string;
  kind: MissionKind;
  title: string;
  description: string;
  recommendedBody: BodyStyle;
  rewardInr: number;
  pickupLabel: string;
  pickupX: number;
  pickupZ: number;
  dropLabel: string;
  dropX: number;
  dropZ: number;
}

export interface ParkedVehicleDef {
  id: string;
  body: BodyStyle;
  color: string;
  accentColor: string;
  x: number;
  z: number;
  heading: number;
  areaLabel: string;
}

// WebRTC Peer-to-Peer signaling payload (relayed through /ws server)
export type RtcSignalData =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | { kind: 'ice'; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } };

// Client -> Server messages
export type ClientMessage =
  | { type: 'room:create'; name: string; vehicle: VehicleConfig; isPublic: boolean; sessionToken: string }
  | { type: 'room:join'; code: string; name: string; vehicle: VehicleConfig; sessionToken: string }
  | { type: 'room:reconnect'; code: string; sessionToken: string; name: string; vehicle: VehicleConfig }
  | { type: 'room:leave' }
  | { type: 'player:update_vehicle'; vehicle: VehicleConfig }
  | { type: 'player:update_name'; name: string }
  | {
      type: 'player:state';
      x: number;
      y: number;
      z: number;
      heading: number;
      speed: number;
      steer: number;
      drifting: boolean;
      boosting: boolean;
      offTrack: boolean;
      onFoot: boolean;
      ridingWithId: string | null;
    }
  | { type: 'chat:send'; text: string }
  | { type: 'rtc:signal'; targetId: string; data: RtcSignalData };

// Server -> Client messages
export type ServerMessage =
  | { type: 'connected'; playerId: string }
  | { type: 'room:joined'; playerId: string; room: RoomSnapshot; chatHistory: ChatMessage[] }
  | { type: 'room:state'; room: RoomSnapshot }
  | { type: 'room:left' }
  | { type: 'chat:msg'; message: ChatMessage }
  | { type: 'rtc:signal'; fromId: string; data: RtcSignalData }
  | { type: 'error'; message: string; code?: 'not_found' | 'full' | 'invalid' }
  | { type: 'rooms:list'; rooms: RoomSummary[] };

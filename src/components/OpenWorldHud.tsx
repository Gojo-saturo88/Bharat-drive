import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Boxes,
  Camera,
  CloudRain,
  Coins,
  Compass,
  DoorOpen,
  Footprints,
  Hammer,
  Home,
  Megaphone,
  RotateCcw,
  RotateCw,
  Sun,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { BUILDER_PROPS, type BuilderPropKind } from '../shared/worldFeatures.ts';
import type {
  CameraMode,
  ChatMessage,
  GraphicsQuality,
  MissionDef,
  PlayerState,
  RoomSnapshot,
  WeatherMode,
} from '../shared/types.ts';
import type {
  HudTelemetry,
  OnFootTouchInput,
  ProjectedLabel,
  TimeOfDayMode,
  TouchInput,
} from '../game/RacingEngine.ts';
import type { NearbyNpcPrompt } from '../game/indianLife.ts';
import type { NpcDialogueInfo } from '../game/npcAi.ts';
import { TrackMinimap } from './TrackMinimap.tsx';
import { VoiceChatBar } from './VoiceChatBar.tsx';

interface OpenWorldHudProps {
  telemetry: HudTelemetry;
  labels: ProjectedLabel[];
  room: RoomSnapshot | null;
  localPlayerId: string;
  fps: number;
  money: number;
  quality: GraphicsQuality;
  onQualityChange: (q: GraphicsQuality) => void;
  timeOfDay: TimeOfDayMode;
  onCycleTimeOfDay: () => void;
  weather: WeatherMode;
  onCycleWeather: () => void;
  cameraMode: CameraMode;
  onCycleCamera: () => void;
  muted: boolean;
  onToggleMute: () => void;
  showColliders: boolean;
  onToggleColliders: () => void;
  onHorn: () => void;
  onInteract: () => void;
  onReset: () => void;
  onOpenMap: () => void;
  onOpenGarage: () => void;
  onOpenMissions: () => void;
  onLeave: () => void;
  activeMission: MissionDef | null;
  missionStage: 'pickup' | 'drop' | null;
  onCancelMission: () => void;
  collectedCoinIds: string[];
  totalCoins: number;
  builderActive: boolean;
  builderKind: BuilderPropKind;
  placedPropCount: number;
  onToggleBuilder: () => void;
  onSelectBuilderKind: (kind: BuilderPropKind) => void;
  onRotateBuilder: () => void;
  onPlaceProp: () => void;
  onUndoProp: () => void;
  onClearProps: () => void;
  dialogue: { speaker: string; text: string } | null;
  onDismissDialogue: () => void;
  nearbyNpc?: NearbyNpcPrompt | null;
  npcDialogue?: NpcDialogueInfo | null;
  onInteractNpc?: () => void;
  onAdvanceNpcDialogue?: () => void;
  onCloseNpcDialogue?: () => void;
  onTouchChange: (partial: Partial<TouchInput>) => void;
  onOnFootTouchChange: (partial: Partial<OnFootTouchInput>) => void;
  chatMessages: ChatMessage[];
  onSendChat: (text: string) => void;
  voice: {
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
  };
  reconnecting?: boolean;
}

function HoldTouchButton({
  className,
  label,
  onPress,
  onRelease,
  children,
}: {
  className: string;
  label: string;
  onPress: () => void;
  onRelease: () => void;
  children: ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      className={`${className} ${pressed ? 'scale-95 brightness-125 ring-2 ring-amber-300/70' : ''}`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore browsers without capture support
        }
        setPressed(true);
        onPress();
      }}
      onPointerUp={() => {
        setPressed(false);
        onRelease();
      }}
      onPointerCancel={() => {
        setPressed(false);
        onRelease();
      }}
      onLostPointerCapture={() => {
        setPressed(false);
        onRelease();
      }}
    >
      {children}
    </button>
  );
}

/** 360-degree multi-touch-safe virtual thumbstick strictly for on-foot camera-relative movement */
function VirtualThumbstick({
  onChange,
}: {
  onChange: (moveX: number, moveZ: number) => void;
}) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });
  const maxRadius = 38;

  const updateFromClient = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnob({ x: dx, y: dy, active: true });
    // Right is +moveX, pushing stick UP (-dy) is forward (+moveZ)
    onChange(dx / maxRadius, -dy / maxRadius);
  };

  const release = (pid?: number) => {
    if (pid !== undefined && pointerIdRef.current !== null && pid !== pointerIdRef.current) return;
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onChange(0, 0);
  };

  return (
    <div
      ref={padRef}
      role="application"
      aria-label="Movement joystick"
      className="relative w-28 h-28 rounded-full bg-[#0B0E14]/75 border border-white/22 shadow-xl touch-none select-none flex items-center justify-center"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (pointerIdRef.current !== null) return;
        pointerIdRef.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore browsers without capture support
        }
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => release(e.pointerId)}
      onPointerCancel={(e) => release(e.pointerId)}
      onLostPointerCapture={(e) => release(e.pointerId)}
    >
      <div className="w-10 h-10 rounded-full border border-white/15 pointer-events-none" />
      <div
        className={`absolute w-11 h-11 rounded-full border-2 pointer-events-none transition-colors ${
          knob.active
            ? 'bg-emerald-400/90 border-white shadow-[0_0_16px_rgba(52,211,153,0.55)]'
            : 'bg-white/25 border-white/45'
        }`}
        style={{
          transform: `translate(${knob.x}px, ${knob.y}px)`,
        }}
      />
    </div>
  );
}

export function OpenWorldHud({
  telemetry,
  labels,
  room,
  localPlayerId,
  fps,
  money,
  quality,
  onQualityChange,
  timeOfDay,
  onCycleTimeOfDay,
  weather,
  onCycleWeather,
  cameraMode,
  onCycleCamera,
  muted,
  onToggleMute,
  showColliders,
  onToggleColliders,
  onHorn,
  onInteract,
  onReset,
  onOpenMap,
  onOpenGarage,
  onOpenMissions,
  onLeave,
  activeMission,
  missionStage,
  onCancelMission,
  collectedCoinIds,
  totalCoins,
  builderActive,
  builderKind,
  placedPropCount,
  onToggleBuilder,
  onSelectBuilderKind,
  onRotateBuilder,
  onPlaceProp,
  onUndoProp,
  onClearProps,
  dialogue,
  onDismissDialogue,
  nearbyNpc,
  npcDialogue,
  onInteractNpc,
  onAdvanceNpcDialogue,
  onCloseNpcDialogue,
  onTouchChange,
  onOnFootTouchChange,
  chatMessages,
  onSendChat,
  voice,
  reconnecting,
}: OpenWorldHudProps) {
  const players: PlayerState[] = room?.players ?? [];
  const [isTouchLayout, setIsTouchLayout] = useState(false);
  const [minimapSize, setMinimapSize] = useState(92);
  const [runToggled, setRunToggled] = useState(false);

  // Reset mobile sprint toggle cleanly whenever switching between driving and on-foot
  useEffect(() => {
    if (!telemetry.onFoot) {
      setRunToggled(false);
      onOnFootTouchChange({ moveX: 0, moveZ: 0, run: false, jump: false });
    }
  }, [telemetry.onFoot, onOnFootTouchChange]);

  useEffect(() => {
    const updateViewport = () => {
      const coarse =
        window.matchMedia?.('(pointer: coarse)').matches ||
        (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
      setIsTouchLayout(coarse || window.innerWidth < 900);
      setMinimapSize(window.innerHeight < 460 ? 64 : window.innerWidth < 640 ? 74 : 96);
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  const touchBtn =
    'select-none touch-none transition-transform rounded-xl border border-white/22 bg-[#0B0E14]/82 text-white font-bold flex items-center justify-center shadow-lg';

  return (
    <div className="safe-hud-pad fixed inset-0 z-20 pointer-events-none flex flex-col justify-between">
      {/* Projected 3D player name tags */}
      {labels.map(
        (l) =>
          l.visible && (
            <div
              key={l.id}
              className="fixed -translate-x-1/2 -translate-y-full pointer-events-none"
              style={{ left: l.x, top: l.y }}
            >
              <div className="bg-[#0B0E14]/88 border border-white/16 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap">
                {l.name}
                {l.onFoot && <span className="ml-1 text-[9px] text-amber-300">on foot</span>}
              </div>
            </div>
          ),
      )}

      {/* Top Row: Compact wallet/area/quality left, Compact buttons + Minimap right */}
      <div className="flex items-start justify-between gap-1.5 sm:gap-2">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 pointer-events-auto">
            <div className="bg-[#0B0E14]/88 border border-white/14 rounded-md sm:rounded-lg px-1.5 py-0.5 sm:px-2 sm:py-1 flex items-center gap-1 sm:gap-1.5 text-[9px] sm:text-xs">
              <span className="font-semibold text-[#FACC15]">₹{money.toLocaleString('en-IN')}</span>
              <span className="h-2.5 sm:h-3 w-px bg-white/15" />
              <span className="flex items-center gap-0.5 text-amber-300 font-mono" title="Heritage coins collected">
                <Coins className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                {collectedCoinIds.length}/{totalCoins}
              </span>
              <span className="h-2.5 sm:h-3 w-px bg-white/15" />
              <span className="text-white font-medium truncate max-w-[68px] sm:max-w-none">{telemetry.areaLabel}</span>
              <span className="h-2.5 sm:h-3 w-px bg-white/15" />
              <span className="text-[#94A3B8] font-mono">{fps}</span>
            </div>

            <div className="flex items-center gap-0.5 bg-[#0B0E14]/88 border border-white/14 rounded-md sm:rounded-lg p-0.5">
              {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onQualityChange(q)}
                  className={`px-1 py-0.5 sm:px-1.5 rounded text-[8px] sm:text-[9px] font-semibold uppercase cursor-pointer ${
                    quality === q ? 'bg-amber-500 text-[#0B0E14]' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {q === 'medium' ? 'Med' : q}
                </button>
              ))}
            </div>
          </div>

          {/* Active Mission Compact Card */}
          {activeMission && missionStage && (
            <div className="pointer-events-auto bg-[#0B0E14]/90 border border-amber-400/40 rounded-lg px-2.5 py-1.5 max-w-[230px] text-[10px] text-white flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1 font-semibold text-amber-300">
                  <Compass className="w-3 h-3" />
                  <span className="truncate">{activeMission.title}</span>
                </div>
                <p className="text-[#CBD5E1] mt-0.5">
                  {missionStage === 'pickup' ? activeMission.pickupLabel : activeMission.dropLabel}
                  {telemetry.missionDistM !== null ? ` · ${telemetry.missionDistM}m` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onCancelMission}
                className="text-[#94A3B8] hover:text-white cursor-pointer"
                title="Cancel mission"
                aria-label="Cancel mission"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {/* Right Top: Compact buttons + Minimap directly underneath */}
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          {room && (
            <VoiceChatBar
              roomCode={room.code}
              players={players}
              localPlayerId={localPlayerId}
              chatMessages={chatMessages}
              onSendChat={onSendChat}
              voiceEnabled={voice.voiceEnabled}
              pttMode={voice.pttMode}
              setPttMode={voice.setPttMode}
              pttHeld={voice.pttHeld}
              setPttHeld={voice.setPttHeld}
              selfMuted={voice.selfMuted}
              setSelfMuted={voice.setSelfMuted}
              muteAll={voice.muteAll}
              setMuteAll={voice.setMuteAll}
              mutedPeers={voice.mutedPeers}
              toggleMutePeer={voice.toggleMutePeer}
              transmitting={voice.transmitting}
              voiceError={voice.voiceError}
              toggleVoice={voice.toggleVoice}
              reconnecting={reconnecting}
            />
          )}

          <div className="flex flex-wrap items-center justify-end gap-0.5 sm:gap-1 pointer-events-auto">
            <button
              type="button"
              onClick={onOpenMissions}
              className="flex items-center gap-0.5 sm:gap-1 px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-md sm:rounded-lg bg-amber-600/90 hover:bg-amber-500 text-white text-[9px] sm:text-[10px] font-semibold cursor-pointer"
              title="Missions"
            >
              <Compass className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              <span className="hidden sm:inline">Missions</span>
            </button>
            <button
              type="button"
              onClick={onOpenGarage}
              className="flex items-center gap-0.5 sm:gap-1 px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-md sm:rounded-lg bg-[#0B0E14]/90 border border-white/14 hover:bg-white/10 text-white text-[9px] sm:text-[10px] font-semibold cursor-pointer"
              title="Customize"
            >
              <Wrench className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              <span className="hidden sm:inline">Customize</span>
            </button>
            <button
              type="button"
              onClick={onToggleBuilder}
              className={`flex items-center gap-0.5 sm:gap-1 px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-md sm:rounded-lg border text-[9px] sm:text-[10px] font-semibold cursor-pointer ${
                builderActive
                  ? 'bg-sky-600/95 border-sky-300/60 text-white'
                  : 'bg-[#0B0E14]/90 border-white/14 hover:bg-white/10 text-sky-200'
              }`}
              title="World & Prop Builder (V)"
            >
              <Hammer className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              <span className="hidden sm:inline">Build</span>
            </button>
            <button
              type="button"
              onClick={onCycleTimeOfDay}
              className="flex items-center gap-0.5 sm:gap-1 px-1 py-0.5 sm:px-1.5 sm:py-1 rounded-md sm:rounded-lg bg-[#0B0E14]/90 border border-white/14 hover:bg-white/10 text-[#E2E8F0] text-[9px] sm:text-[10px] cursor-pointer"
              title={`Time: ${telemetry.dayPhaseLabel} (${timeOfDay})`}
            >
              <Sun className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-amber-300" />
              <span className="font-mono font-semibold text-[8px] sm:text-[9px]">{telemetry.dayPhaseShort}</span>
            </button>
            <button
              type="button"
              onClick={onCycleWeather}
              className={`flex items-center gap-0.5 sm:gap-1 px-1 py-0.5 sm:px-1.5 sm:py-1 rounded-md sm:rounded-lg border text-[9px] sm:text-[10px] cursor-pointer capitalize ${
                weather === 'rain' || telemetry.raining
                  ? 'bg-sky-900/85 border-sky-400/50 text-sky-100'
                  : 'bg-[#0B0E14]/90 border-white/14 text-[#E2E8F0] hover:bg-white/10'
              }`}
              title={`Weather: ${weather}`}
            >
              <CloudRain className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              <span className="hidden sm:inline">{weather}</span>
            </button>
            <button
              type="button"
              onClick={onCycleCamera}
              className="p-0.5 sm:p-1 rounded-md sm:rounded-lg bg-[#0B0E14]/90 border border-white/14 hover:bg-white/10 text-[#E2E8F0] cursor-pointer"
              title={`Camera: ${cameraMode === 'cockpit' ? 'Cockpit' : cameraMode === 'hood' ? 'Hood' : cameraMode === 'orbit' ? 'Orbit' : 'Chase'} (C)`}
            >
              <Camera className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            </button>
            <button
              type="button"
              onClick={onReset}
              className="p-0.5 sm:p-1 rounded-md sm:rounded-lg bg-[#0B0E14]/90 border border-white/14 hover:bg-white/10 text-[#E2E8F0] cursor-pointer"
              title="Reset to road (R)"
            >
              <RotateCcw className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="p-0.5 sm:p-1 rounded-md sm:rounded-lg bg-[#0B0E14]/90 border border-white/14 hover:bg-white/10 text-[#E2E8F0] cursor-pointer"
              title={muted ? 'Unmute audio' : 'Mute audio'}
            >
              {muted ? <VolumeX className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> : <Volume2 className="w-2.5 h-2.5 sm:w-3 sm:h-3" />}
            </button>
            <button
              type="button"
              onClick={onToggleColliders}
              className={`hidden md:flex p-1 rounded-lg border cursor-pointer ${
                showColliders
                  ? 'bg-emerald-600/85 border-emerald-400/60 text-white'
                  : 'bg-[#0B0E14]/90 border-white/14 hover:bg-white/10 text-[#E2E8F0]'
              }`}
              title={showColliders ? 'Hide collider boxes (B)' : 'Show collider boxes (B)'}
              aria-label="Toggle collider debug boxes"
            >
              <Boxes className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onLeave}
              className="flex items-center gap-0.5 sm:gap-1 px-1.5 py-1 rounded-md sm:rounded-lg bg-[#0B0E14]/90 border border-white/14 hover:bg-red-900/60 text-[#E2E8F0] text-[10px] font-medium cursor-pointer"
              title={room ? 'Leave room' : 'Back to menu'}
            >
              <Home className="w-3 h-3" />
              <span className="hidden sm:inline">{room ? 'Leave' : 'Menu'}</span>
            </button>
          </div>

          {/* Minimap cleanly positioned top-right directly beneath the compact buttons */}
          <TrackMinimap
            trackId="grand_loop"
            players={players}
            localPlayerId={localPlayerId}
            localX={telemetry.x}
            localZ={telemetry.z}
            localHeading={telemetry.heading}
            activeMission={activeMission}
            missionStage={missionStage}
            collectedCoinIds={collectedCoinIds}
            size={minimapSize}
            onExpand={onOpenMap}
          />
        </div>
      </div>

      {/* Bottom Row: Desktop hints / Mobile Steering bottom-left, Interact center, Speed/Gear/Pedals right */}
      <div className="flex items-end justify-between gap-2">
        {/* Left Bottom: Steering + Drift/Jump on touch/landscape phones, keyboard hints on desktop */}
        <div className="flex items-end gap-2">
          {isTouchLayout && (
            telemetry.onFoot ? (
              <div className="flex flex-col items-start gap-1.5 pointer-events-auto">
                <button
                  type="button"
                  className={`${touchBtn} px-2.5 h-8 text-[10px] gap-1`}
                  onClick={onInteract}
                  aria-label="Enter vehicle"
                >
                  <DoorOpen className="w-3.5 h-3.5 text-amber-300" />
                  <span>{telemetry.nearbyPrompt?.kind === 'enter' || telemetry.nearbyPrompt?.kind === 'ride' ? 'ENTER' : 'CAR'}</span>
                </button>
                <VirtualThumbstick
                  onChange={(moveX, moveZ) => onOnFootTouchChange({ moveX, moveZ })}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 pointer-events-auto">
                <div className="flex gap-1.5">
                  <HoldTouchButton
                    className={`${touchBtn} px-3.5 h-9 text-[10px] bg-sky-700/82`}
                    label="Drift handbrake"
                    onPress={() => onTouchChange({ drift: true })}
                    onRelease={() => onTouchChange({ drift: false })}
                  >
                    DRIFT
                  </HoldTouchButton>
                  <button
                    type="button"
                    className={`${touchBtn} w-10 h-9 text-xs`}
                    onClick={onInteract}
                    aria-label="Exit vehicle"
                  >
                    <DoorOpen className="w-4 h-4 text-amber-300" />
                  </button>
                </div>
                <div className="flex gap-2">
                  <HoldTouchButton
                    className={`${touchBtn} w-14 h-14 text-xl`}
                    label="Steer left"
                    onPress={() => onTouchChange({ left: true })}
                    onRelease={() => onTouchChange({ left: false })}
                  >
                    ◀
                  </HoldTouchButton>
                  <HoldTouchButton
                    className={`${touchBtn} w-14 h-14 text-xl`}
                    label="Steer right"
                    onPress={() => onTouchChange({ right: true })}
                    onRelease={() => onTouchChange({ right: false })}
                  >
                    ▶
                  </HoldTouchButton>
                </div>
              </div>
            )
          )}

          {!isTouchLayout && (
            <div className="hidden md:flex flex-col gap-0.5 text-[10px] text-[#94A3B8] bg-[#0B0E14]/82 border border-white/10 rounded-xl px-2.5 py-1.5">
              {telemetry.onFoot ? (
                <>
                  <span>WASD / Arrows · Move · Shift · Run · Space · Jump</span>
                  <span>Drag Mouse · Look · E · Enter Vehicle · T · Talk</span>
                  <span>M · Map · V · Build · R · Respawn</span>
                </>
              ) : (
                <>
                  <span>WASD / Arrows · Drive · Space · Drift · Shift · NOS</span>
                  <span>E · Exit Vehicle / Talk · H · Horn · V · Build</span>
                  <span>C · Camera · M · Map · R · Reset</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Center: World/Prop Builder Dock OR Interact Prompt */}
        {builderActive ? (
          <div className="pointer-events-auto flex flex-col items-center gap-1 bg-[#0B0E14]/94 border border-sky-400/45 rounded-xl p-1.5 sm:p-2 max-w-[92vw] sm:max-w-[540px] shadow-2xl">
            <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5">
              {BUILDER_PROPS.map((p) => {
                const active = builderKind === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectBuilderKind(p.id)}
                    className={`px-2 py-1 rounded-md text-[9px] sm:text-[10px] font-semibold whitespace-nowrap border cursor-pointer ${
                      active
                        ? 'bg-sky-600/90 border-sky-300 text-white'
                        : 'bg-white/[0.04] border-white/10 text-[#CBD5E1] hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle"
                      style={{ backgroundColor: p.accent }}
                    />
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 text-[9px] sm:text-[10px]">
              <button
                type="button"
                onClick={onRotateBuilder}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.07] hover:bg-white/14 text-white cursor-pointer"
                title="Rotate (Q)"
              >
                <RotateCw className="w-3 h-3" />
                Rotate
              </button>
              <button
                type="button"
                onClick={onPlaceProp}
                className="px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E14] font-bold cursor-pointer"
                title="Place prop (E / Enter)"
              >
                Place
              </button>
              <button
                type="button"
                onClick={onUndoProp}
                disabled={placedPropCount === 0}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.07] hover:bg-white/14 text-white disabled:opacity-35 cursor-pointer"
                title="Undo last (Backspace)"
              >
                <Undo2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onClearProps}
                disabled={placedPropCount === 0}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-red-900/60 hover:bg-red-800/80 text-red-100 disabled:opacity-35 cursor-pointer"
                title="Clear all placed props"
              >
                <Trash2 className="w-3 h-3" />
              </button>
              <span className="text-[#94A3B8] font-mono px-1">{placedPropCount}</span>
              <button
                type="button"
                onClick={onToggleBuilder}
                className="p-1 rounded-md text-[#94A3B8] hover:text-white cursor-pointer"
                aria-label="Close builder"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        ) : dialogue ? (
          <button
            type="button"
            onClick={onDismissDialogue}
            className="pointer-events-auto mb-1 text-left max-w-[320px] px-3.5 py-2 rounded-xl bg-[#0B0E14]/94 border border-amber-400/65 text-white shadow-2xl cursor-pointer"
          >
            <div className="text-[10px] font-bold uppercase tracking-wide text-amber-300">{dialogue.speaker}</div>
            <p className="text-xs text-[#E2E8F0] mt-0.5 leading-snug">{dialogue.text}</p>
          </button>
        ) : npcDialogue ? (
          <div className="pointer-events-auto mb-1 text-left w-[min(92vw,360px)] px-3.5 py-2.5 rounded-xl bg-[#0B0E14]/94 border border-amber-400/70 text-white shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold tracking-wide text-amber-300 truncate">
                  {npcDialogue.name}
                </div>
                <div className="text-[9px] uppercase tracking-wider text-[#94A3B8]">
                  {npcDialogue.roleLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseNpcDialogue}
                className="p-1 rounded-md text-[#94A3B8] hover:text-white cursor-pointer"
                aria-label="Close dialogue"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs text-[#E2E8F0] mt-1.5 leading-snug">{npcDialogue.text}</p>
            <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-white/10">
              <span className="text-[10px] font-mono text-[#94A3B8]">
                {npcDialogue.lineIndex + 1} / {npcDialogue.totalLines}
              </span>
              <div className="flex items-center gap-1.5">
                {npcDialogue.totalLines > 1 && (
                  <button
                    type="button"
                    onClick={onAdvanceNpcDialogue}
                    className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#0B0E14] text-[10px] font-bold cursor-pointer"
                  >
                    Next (T)
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCloseNpcDialogue}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10px] font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        ) : (
          (telemetry.nearbyPrompt || nearbyNpc) && (
            <div className="flex flex-col items-center gap-1.5 mb-1">
              {nearbyNpc && (
                <button
                  type="button"
                  onClick={onInteractNpc}
                  className="pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B0E14]/92 border border-amber-400/60 hover:bg-[#151C28] text-white text-xs font-semibold shadow-lg cursor-pointer"
                >
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-[#0B0E14] font-mono font-bold text-[10px]">
                    T
                  </span>
                  <span>Talk to {nearbyNpc.name}</span>
                  <span className="text-[10px] text-[#94A3B8] font-normal hidden sm:inline">
                    · {nearbyNpc.roleLabel}
                  </span>
                </button>
              )}
              {telemetry.nearbyPrompt && (
                <button
                  type="button"
                  onClick={onInteract}
                  className="pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B0E14]/92 border border-amber-400/60 hover:bg-[#151C28] text-white text-xs font-semibold shadow-lg cursor-pointer"
                >
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-[#0B0E14] font-mono font-bold text-[10px]">
                    E
                  </span>
                  <span>{telemetry.nearbyPrompt.label}</span>
                </button>
              )}
            </div>
          )
        )}

        {/* Right Bottom: Speedometer + Mobile pedals cleanly stacked without overlap */}
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-end gap-2">
            {!telemetry.onFoot && (
              <button
                type="button"
                onClick={onHorn}
                className="pointer-events-auto hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B0E14]/90 border border-white/14 hover:bg-amber-500/25 text-amber-300 text-xs font-bold cursor-pointer"
                title="Horn (H)"
              >
                <Megaphone className="w-3.5 h-3.5" />
                Horn
              </button>
            )}

            <div className="bg-[#0B0E14]/88 border border-white/14 rounded-xl px-3 py-1.5 min-w-[104px] sm:min-w-[128px] text-right">
              {telemetry.ridingWithName ? (
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-amber-300 font-semibold">Passenger</div>
                  <div className="text-xs font-bold text-white truncate max-w-[110px]">{telemetry.ridingWithName}</div>
                  <div className="text-sm font-mono font-bold text-[#E2E8F0]">{telemetry.speedKmh} km/h</div>
                </div>
              ) : telemetry.onFoot ? (
                <div className="flex items-center justify-end gap-1.5">
                  <Footprints className="w-4 h-4 text-emerald-300" />
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-emerald-300 font-semibold">On Foot</div>
                    <div className="text-base font-mono font-bold text-white">{telemetry.speedKmh} km/h</div>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex items-baseline justify-end gap-1">
                    <span className="font-mono text-2xl sm:text-3xl font-bold text-white leading-none">{telemetry.speedKmh}</span>
                    <span className="text-[9px] text-[#94A3B8] font-semibold">KM/H</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1 text-[9px]">
                    <span className="font-mono font-bold text-amber-300">G{telemetry.gear}</span>
                    <div className="flex-1 h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-400 rounded-full transition-all"
                        style={{ width: `${Math.round(telemetry.nitro * 100)}%` }}
                      />
                    </div>
                    <span className="text-[#94A3B8]">NOS</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {isTouchLayout && (
            telemetry.onFoot ? (
              <div className="flex flex-col items-end gap-2 pointer-events-auto">
                <button
                  type="button"
                  className={`${touchBtn} px-4 h-10 text-xs ${
                    runToggled
                      ? 'bg-amber-400 text-[#0B0E14] border-white'
                      : 'bg-[#0B0E14]/85 text-amber-300 border-amber-300/45'
                  }`}
                  aria-pressed={runToggled}
                  aria-label="Toggle sprint"
                  onClick={() => {
                    const next = !runToggled;
                    setRunToggled(next);
                    onOnFootTouchChange({ run: next });
                  }}
                >
                  {runToggled ? 'RUN ON' : 'WALK'}
                </button>
                <HoldTouchButton
                  className={`${touchBtn} w-16 h-16 rounded-full text-xs bg-sky-600/90 border-sky-300/70`}
                  label="Jump"
                  onPress={() => onOnFootTouchChange({ jump: true })}
                  onRelease={() => onOnFootTouchChange({ jump: false })}
                >
                  JUMP
                </HoldTouchButton>
              </div>
            ) : (
              <div className="flex flex-col items-end gap-1.5 pointer-events-auto">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className={`${touchBtn} w-10 h-9 text-xs`}
                    onClick={onHorn}
                    aria-label="Honk horn"
                  >
                    <Megaphone className="w-4 h-4 text-amber-300" />
                  </button>
                  <HoldTouchButton
                    className={`${touchBtn} px-3.5 h-9 text-[10px] bg-amber-600/90 border-amber-300/60`}
                    label="Nitro boost"
                    onPress={() => onTouchChange({ nitro: true })}
                    onRelease={() => onTouchChange({ nitro: false })}
                  >
                    NOS
                  </HoldTouchButton>
                </div>
                <div className="flex gap-2">
                  <HoldTouchButton
                    className={`${touchBtn} w-14 h-14 text-xs bg-red-900/82`}
                    label="Brake or reverse"
                    onPress={() => onTouchChange({ brake: true })}
                    onRelease={() => onTouchChange({ brake: false })}
                  >
                    BRK
                  </HoldTouchButton>
                  <HoldTouchButton
                    className={`${touchBtn} w-16 h-14 text-xs bg-emerald-700/90`}
                    label="Accelerate"
                    onPress={() => onTouchChange({ throttle: true })}
                    onRelease={() => onTouchChange({ throttle: false })}
                  >
                    GAS
                  </HoldTouchButton>
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Compass, Play, Users, Wrench, X } from 'lucide-react';
import { RacingEngine, type HudTelemetry, type ProjectedLabel, type TimeOfDayMode } from './game/RacingEngine.ts';
import type { NearbyNpcPrompt } from './game/indianLife.ts';
import type { NpcDialogueInfo } from './game/npcAi.ts';
import { useMultiplayer } from './hooks/useMultiplayer.ts';
import { useVoiceChat } from './hooks/useVoiceChat.ts';
import { GarageDock } from './components/GarageDock.tsx';
import { OpenWorldHud } from './components/OpenWorldHud.tsx';
import { RotateToLandscapeOverlay, tryLockLandscape } from './components/RotateToLandscapeOverlay.tsx';
import { FullMapModal } from './components/TrackMinimap.tsx';
import type { BodyStyle, CameraMode, GraphicsQuality, MissionDef, SavedBuild, VehicleConfig, WeatherMode } from './shared/types.ts';
import {
  ALL_BODY_IDS,
  BODY_OPTIONS,
  computeVehicleStats,
  DEFAULT_OWNED_VEHICLES,
  DEFAULT_VEHICLE,
  sanitizeVehicleConfig,
} from './shared/vehicles.ts';
import { MISSIONS, STORY_MISSION_1, STORY_NPCS } from './shared/missions.ts';
import type { CustomModelMeta } from './shared/customModels.ts';
import { setCustomModelsRegistry } from './game/glbLoader.ts';
import {
  getWorldCollectibles,
  type BuilderPropKind,
  type PlacedWorldProp,
} from './shared/worldFeatures.ts';

type ScreenView = 'menu' | 'garage' | 'world';

const STORAGE_NAME_KEY = 'apex_ow_name';
const STORAGE_VEHICLE_KEY = 'apex_ow_vehicle';
const STORAGE_BUILDS_KEY = 'apex_ow_builds';
const STORAGE_QUALITY_KEY = 'apex_ow_quality';
const STORAGE_MONEY_KEY = 'apex_ow_money';
const STORAGE_OWNED_KEY = 'apex_ow_owned';
const STORAGE_COINS_KEY = 'bharat_drive_coins';
const STORAGE_PROPS_KEY = 'bharat_drive_props';
const TOTAL_WORLD_COINS = getWorldCollectibles().length;

function loadCollectedCoins(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_COINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function loadSavedProps(): PlacedWorldProp[] {
  try {
    const raw = localStorage.getItem(STORAGE_PROPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is PlacedWorldProp =>
        Boolean(p && typeof p.id === 'string' && typeof p.kind === 'string' && Number.isFinite(p.x) && Number.isFinite(p.z)),
    );
  } catch {
    return [];
  }
}

function loadDriverName(): string {
  try {
    return localStorage.getItem(STORAGE_NAME_KEY) || 'Driver';
  } catch {
    return 'Driver';
  }
}

function loadQuality(): GraphicsQuality {
  try {
    const raw = localStorage.getItem(STORAGE_QUALITY_KEY);
    if (raw === 'low' || raw === 'medium' || raw === 'high' || raw === 'ultra') return raw;
  } catch {
    // ignore
  }
  return 'medium';
}

function loadMoney(): number {
  try {
    const raw = Number(localStorage.getItem(STORAGE_MONEY_KEY));
    if (Number.isFinite(raw) && raw >= 0) return Math.round(raw);
  } catch {
    // ignore
  }
  return 500;
}

function loadOwned(): BodyStyle[] {
  try {
    const raw = localStorage.getItem(STORAGE_OWNED_KEY);
    if (!raw) return [...DEFAULT_OWNED_VEHICLES];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_OWNED_VEHICLES];
    const clean = parsed.filter((id): id is BodyStyle => ALL_BODY_IDS.includes(id as BodyStyle));
    return clean.length > 0 ? Array.from(new Set([...DEFAULT_OWNED_VEHICLES, ...clean])) : [...DEFAULT_OWNED_VEHICLES];
  } catch {
    return [...DEFAULT_OWNED_VEHICLES];
  }
}

function loadVehicle(): VehicleConfig {
  try {
    const raw = localStorage.getItem(STORAGE_VEHICLE_KEY);
    if (!raw) return structuredClone(DEFAULT_VEHICLE);
    return sanitizeVehicleConfig(JSON.parse(raw));
  } catch {
    return structuredClone(DEFAULT_VEHICLE);
  }
}

function loadSavedBuilds(): SavedBuild[] {
  try {
    const raw = localStorage.getItem(STORAGE_BUILDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedBuild[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((b) => ({
      id: String(b.id),
      name: String(b.name).slice(0, 24),
      config: sanitizeVehicleConfig(b.config),
    }));
  } catch {
    return [];
  }
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);

  const [view, setView] = useState<ScreenView>('menu');
  const [garageOverlayInWorld, setGarageOverlayInWorld] = useState(false);
  const [showMissions, setShowMissions] = useState(false);
  const [showFullMap, setShowFullMap] = useState(false);

  const [driverName, setDriverName] = useState<string>(() => loadDriverName());
  const [vehicle, setVehicle] = useState<VehicleConfig>(() => loadVehicle());
  const [ownedVehicles, setOwnedVehicles] = useState<BodyStyle[]>(() => loadOwned());
  const [money, setMoney] = useState<number>(() => loadMoney());
  const [savedBuilds, setSavedBuilds] = useState<SavedBuild[]>(() => loadSavedBuilds());
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(() => loadQuality());
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDayMode>('auto');
  const [weather, setWeather] = useState<WeatherMode>('auto');
  const [joinCode, setJoinCode] = useState('');
  const [isPublicRoom, setIsPublicRoom] = useState(true);
  const [customModels, setCustomModels] = useState<CustomModelMeta[]>([]);

  const [activeMission, setActiveMission] = useState<MissionDef | null>(null);
  const [missionStage, setMissionStage] = useState<'pickup' | 'drop' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [collectedCoinIds, setCollectedCoinIds] = useState<string[]>(() => loadCollectedCoins());
  const [placedProps, setPlacedProps] = useState<PlacedWorldProp[]>(() => loadSavedProps());
  const [builderActive, setBuilderActive] = useState(false);
  const [builderKind, setBuilderKind] = useState<BuilderPropKind>('chai_stall');
  const [dialogue, setDialogue] = useState<{ speaker: string; text: string } | null>(null);
  const [nearbyNpc, setNearbyNpc] = useState<NearbyNpcPrompt | null>(null);
  const [npcDialogue, setNpcDialogue] = useState<NpcDialogueInfo | null>(null);

  const [muted, setMuted] = useState(false);
  const [showColliders, setShowColliders] = useState(false);
  const [loadingWorld, setLoadingWorld] = useState(true);
  const [fps, setFps] = useState(60);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [telemetry, setTelemetry] = useState<HudTelemetry>({
    speedKmh: 0,
    gear: 1,
    rpm: 0,
    nitro: 1,
    drifting: false,
    boosting: false,
    offTrack: false,
    onFoot: false,
    ridingWithName: null,
    x: 0,
    y: 0,
    z: 0,
    heading: 0,
    zone: 'city',
    areaId: 'city',
    areaLabel: 'City & Downtown',
    raining: false,
    nearbyPrompt: null,
    missionDistM: null,
    dayPhaseId: 'day',
    dayPhaseLabel: 'Daylight',
    dayPhaseShort: 'DAY',
  });

  const mp = useMultiplayer();
  const voice = useVoiceChat({
    localPlayerId: mp.playerId,
    roomCode: mp.room?.code ?? null,
    players: mp.room?.players ?? [],
    sendRtcSignal: mp.sendRtcSignal,
    registerRtcHandler: mp.registerRtcHandler,
  });

  const mpSendStateRef = useRef(mp.sendState);
  mpSendStateRef.current = mp.sendState;

  const activeMissionRef = useRef(activeMission);
  activeMissionRef.current = activeMission;
  const missionStageRef = useRef(missionStage);
  missionStageRef.current = missionStage;

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  };

  // Mount Three.js engine strictly once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const engine = new RacingEngine(
      mount,
      {
        onTelemetry: (t) => setTelemetry(t),
        onSendState: (payload) => mpSendStateRef.current(payload),
        onLabels: (nextLabels) => setLabels(nextLabels),
        onFps: (nextFps) => setFps(nextFps),
        onCameraChange: (nextMode) => setCameraMode(nextMode),
        onToggleMap: () => setShowFullMap((prev) => !prev),
        onToggleColliders: (enabled) => setShowColliders(enabled),
        onVehicleSwapped: (cfg) => {
          setVehicle(cfg);
          const meta = BODY_OPTIONS.find((b) => b.id === cfg.body);
          showToast(`Entered ${meta?.label ?? cfg.body}`);
        },
        onCollectiblePicked: (coin) => {
          setCollectedCoinIds((prev) => {
            if (prev.includes(coin.id)) return prev;
            const next = [...prev, coin.id];
            showToast(`${coin.label} · +₹${coin.rewardInr} (${next.length}/${TOTAL_WORLD_COINS})`);
            return next;
          });
          setMoney((prev) => prev + coin.rewardInr);
        },
        onToggleBuilder: (active) => setBuilderActive(active),
        onPlacedPropsChange: (nextProps) => setPlacedProps(nextProps),
        onStartStoryMission: (npcId) => {
          if (npcId === STORY_NPCS.vikram.id) {
            setActiveMission(STORY_MISSION_1);
            setMissionStage('drop');
            const msg = { speaker: STORY_NPCS.vikram.name, text: STORY_NPCS.vikram.line };
            setDialogue(msg);
            window.setTimeout(() => setDialogue((curr) => (curr?.speaker === msg.speaker ? null : curr)), 6500);
          }
        },
        onNearbyNpcChange: (npc) => setNearbyNpc(npc),
        onNpcDialogueChange: (info) => setNpcDialogue(info),
        onMissionEvent: (event) => {
          const m = activeMissionRef.current;
          if (!m) return;
          if (event === 'picked_up' && missionStageRef.current === 'pickup') {
            setMissionStage('drop');
            showToast(`Picked up! Head to ${m.dropLabel}`);
          } else if (event === 'completed' && missionStageRef.current === 'drop') {
            setMoney((prev) => prev + m.rewardInr);
            setActiveMission(null);
            setMissionStage(null);
            showToast(`Mission complete! +₹${m.rewardInr}`);
          }
        },
      },
      graphicsQuality,
    );
    engineRef.current = engine;
    engine.syncCollectedCoins(collectedCoinIds);
    engine.loadPlacedProps(placedProps);
    engine.enterGarageMode(vehicle);
    const loadTimer = window.setTimeout(() => setLoadingWorld(false), 320);
    return () => {
      window.clearTimeout(loadTimer);
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch enabled custom 3D models from server and register for lazy loading
  useEffect(() => {
    let active = true;
    fetch('/api/models')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { models?: CustomModelMeta[] } | null) => {
        if (!active || !data?.models) return;
        setCustomModelsRegistry(data.models);
        setCustomModels(data.models);
        // Re-apply current vehicle so a saved customModelId refreshes once metadata arrives
        if (vehicle.customModelId) {
          engineRef.current?.setPlayerVehicle({ ...vehicle }, true);
        }
      })
      .catch(() => {
        // Silently fall back to built-in models if unavailable
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist user progress in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_QUALITY_KEY, graphicsQuality);
    } catch {}
    engineRef.current?.setGraphicsQuality(graphicsQuality);
  }, [graphicsQuality]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_NAME_KEY, driverName);
    } catch {}
  }, [driverName]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_VEHICLE_KEY, JSON.stringify(vehicle));
    } catch {}
  }, [vehicle]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_BUILDS_KEY, JSON.stringify(savedBuilds));
    } catch {}
  }, [savedBuilds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MONEY_KEY, String(money));
    } catch {}
  }, [money]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OWNED_KEY, JSON.stringify(ownedVehicles));
    } catch {}
  }, [ownedVehicles]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_COINS_KEY, JSON.stringify(collectedCoinIds));
    } catch {}
  }, [collectedCoinIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROPS_KEY, JSON.stringify(placedProps));
    } catch {}
  }, [placedProps]);

  useEffect(() => {
    engineRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    engineRef.current?.setDebugColliders(showColliders);
  }, [showColliders]);

  useEffect(() => {
    engineRef.current?.setActiveMission(activeMission, missionStage);
  }, [activeMission, missionStage]);

  useEffect(() => {
    engineRef.current?.setTimeOfDay(timeOfDay);
  }, [timeOfDay]);

  useEffect(() => {
    engineRef.current?.setWeather(weather);
  }, [weather]);

  // Close overlays on Escape
  useEffect(() => {
    if (!showFullMap && !showMissions && !garageOverlayInWorld) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setShowFullMap(false);
        setShowMissions(false);
        setGarageOverlayInWorld(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [showFullMap, showMissions, garageOverlayInWorld]);

  // Automatically enter world view when joining or creating a room
  useEffect(() => {
    if (mp.room) {
      setView('world');
      engineRef.current?.syncRoom(mp.playerId, mp.room);
    }
  }, [mp.room, mp.playerId]);

  // Keep engine synced to current screen view
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (view === 'menu' || view === 'garage' || garageOverlayInWorld) {
      engine.enterGarageMode(vehicle);
    } else if (view === 'world') {
      if (mp.room) engine.syncRoom(mp.playerId, mp.room);
      else engine.enterSoloMode(vehicle);
    }
  }, [view, garageOverlayInWorld, mp.room, mp.playerId, vehicle]);

  const handleVehicleChange = (next: VehicleConfig) => {
    setVehicle(next);
    engineRef.current?.setPlayerVehicle(next);
    if (mp.room) mp.updateVehicle(next);
  };

  const handleBuyVehicle = (body: BodyStyle, price: number) => {
    if (ownedVehicles.includes(body) || money < price) return;
    setMoney((m) => m - price);
    setOwnedVehicles((prev) => Array.from(new Set([...prev, body])));
    const next = { ...vehicle, body };
    handleVehicleChange(next);
    const meta = BODY_OPTIONS.find((b) => b.id === body);
    showToast(`Purchased ${meta?.label ?? body}!`);
  };

  const handleSaveBuild = (name: string) => {
    setSavedBuilds((prev) => [{ id: `b_${Date.now()}`, name, config: structuredClone(vehicle) }, ...prev.slice(0, 11)]);
  };

  const handleDeleteBuild = (id: string) => {
    setSavedBuilds((prev) => prev.filter((b) => b.id !== id));
  };

  const handlePlaySolo = () => {
    engineRef.current?.unlockAudio();
    void tryLockLandscape();
    setGarageOverlayInWorld(false);
    setView('world');
    engineRef.current?.enterSoloMode(vehicle);
  };

  const handleCreateRoom = () => {
    engineRef.current?.unlockAudio();
    void tryLockLandscape();
    setGarageOverlayInWorld(false);
    mp.createRoom(driverName.trim() || 'Driver', vehicle, isPublicRoom);
  };

  const handleJoinRoom = (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    engineRef.current?.unlockAudio();
    void tryLockLandscape();
    setGarageOverlayInWorld(false);
    mp.joinRoom(clean, driverName.trim() || 'Driver', vehicle);
  };

  const handleLeave = () => {
    setShowFullMap(false);
    setShowMissions(false);
    setGarageOverlayInWorld(false);
    voice.stopVoice();
    if (mp.room) mp.leaveRoom();
    setView('menu');
  };

  const handleCycleCamera = () => {
    const order: CameraMode[] = ['chase', 'hood', 'cockpit', 'orbit'];
    const next = order[(order.indexOf(cameraMode) + 1) % order.length];
    setCameraMode(next);
    engineRef.current?.setCameraMode(next);
  };

  const handleCycleTimeOfDay = () => {
    const order: TimeOfDayMode[] = ['auto', 'day', 'dusk', 'night'];
    setTimeOfDay((t) => order[(order.indexOf(t) + 1) % order.length]);
  };

  const handleCycleWeather = () => {
    const order: WeatherMode[] = ['auto', 'clear', 'rain'];
    setWeather((w) => order[(order.indexOf(w) + 1) % order.length]);
  };

  const showGarageDock = view === 'garage' || garageOverlayInWorld;
  const showMenu = view === 'menu' && !garageOverlayInWorld;
  const showWorldHud = view === 'world' && !garageOverlayInWorld;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0B0E14]">
      {/* Isolated Full-Viewport WebGL Canvas */}
      <div
        ref={canvasMountRef}
        className={`fixed inset-0 z-0 touch-none ${showGarageDock || showMenu ? 'cursor-grab active:cursor-grabbing' : ''}`}
      />

      {/* Menu / Customize Floating Top Bar over Live Sunset City */}
      {!showWorldHud && (
        <header className="fixed top-0 inset-x-0 z-30 flex items-center justify-between gap-4 px-5 py-3.5 bg-gradient-to-b from-[#0B0E14]/78 via-[#0B0E14]/38 to-transparent">
          <button
            type="button"
            onClick={() => {
              if (garageOverlayInWorld) setGarageOverlayInWorld(false);
              else setView('menu');
            }}
            className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Bharat Drive
          </button>

          <nav className="flex items-center gap-5 text-sm font-medium text-[#D5DCE8]">
            <button
              type="button"
              onClick={() => {
                if (garageOverlayInWorld) setGarageOverlayInWorld(false);
                else setView('menu');
              }}
              className={`cursor-pointer ${showMenu ? 'text-white underline underline-offset-8 decoration-amber-400 decoration-2' : 'hover:text-white'}`}
            >
              Free Roam
            </button>
            <button
              type="button"
              onClick={() => {
                if (view === 'world') setGarageOverlayInWorld(true);
                else setView('garage');
              }}
              className={`cursor-pointer ${showGarageDock ? 'text-white underline underline-offset-8 decoration-amber-400 decoration-2' : 'hover:text-white'}`}
            >
              Customize
            </button>
            <a
              href="/admin"
              className="hover:text-white text-[#B8C2D2] text-xs"
            >
              Admin
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-xs font-mono font-semibold text-amber-300">
              ₹{money.toLocaleString('en-IN')}
            </span>
            <span className="hidden md:inline-block font-mono text-[11px] font-semibold px-2 py-1 rounded-md bg-white/[0.06] border border-white/10 text-[#C8D0DC]">
              {fps} FPS
            </span>
            <div className="hidden sm:flex items-center bg-white/[0.06] border border-white/10 rounded-lg p-0.5 text-[11px]">
              {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setGraphicsQuality(q)}
                  className={`px-2 py-1 rounded-md capitalize cursor-pointer ${
                    graphicsQuality === q ? 'bg-amber-500 text-[#0B0E14] font-semibold' : 'text-[#9AA4B4] hover:text-white'
                  }`}
                >
                  {q === 'medium' ? 'Med' : q}
                </button>
              ))}
            </div>
          </div>
        </header>
      )}

      {/* Floating Headline on Menu */}
      {showMenu && (
        <div className="landscape-menu-title fixed top-16 sm:top-20 left-5 sm:left-6 z-10 pointer-events-none max-w-md">
          <h1 className="font-display text-[clamp(1.5rem,3.4vw,3.1rem)] font-bold leading-[1.06] text-white drop-shadow-[0_4px_18px_rgba(11,14,20,0.85)]">
            Bharat Drive
          </h1>
          <p className="landscape-hide-sub text-xs sm:text-sm text-[#EEF2F7] mt-1.5 drop-shadow-[0_2px_10px_rgba(11,14,20,0.9)]">
            Open-world India multiplayer driving · City · Bazaar · Riverside · Highway · Village · Mountains
          </p>
        </div>
      )}

      {/* Branded Loading Screen Overlay */}
      {loadingWorld && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0B0E14] text-center px-6">
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
            Bharat Drive
          </h1>
          <p className="text-xs sm:text-sm text-[#9AA4B4] mt-2 max-w-sm">
            Loading open-world India multiplayer driving roads, bazaar lanes, and vehicles…
          </p>
          <div className="mt-5 w-44 h-1 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full w-2/3 bg-amber-400 rounded-full animate-pulse" />
          </div>
        </div>
      )}

      {/* Toasts & Errors */}
      {mp.error && (
        <div className="fixed top-20 right-6 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#7F1D1D]/95 border border-[#EF4444]/40 text-xs text-white shadow-xl">
          <span>{mp.error}</span>
          <button type="button" onClick={mp.clearError} aria-label="Dismiss error" className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-[#0B0E14]/94 border border-amber-400/50 text-xs font-semibold text-amber-200 shadow-xl pointer-events-none">
          {toast}
        </div>
      )}

      {/* Menu Bottom Dock: Solo + Create/Join 6-char Room + Open Rooms */}
      {showMenu && (
        <div className="landscape-menu-dock fixed bottom-3 sm:bottom-5 left-1/2 -translate-x-1/2 z-20 w-[min(960px,95vw)] space-y-2">
          {mp.publicRooms.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-4 py-2 bg-[#0E131B]/90 border border-white/10 rounded-xl text-xs">
              <span className="flex items-center gap-1.5 text-[#8E98A8] mr-1">
                <Users className="w-3.5 h-3.5" />
                <span>Open rooms</span>
              </span>
              {mp.publicRooms.slice(0, 5).map((r) => (
                <button
                  key={r.code}
                  type="button"
                  onClick={() => handleJoinRoom(r.code)}
                  className="px-2.5 py-1 rounded-md bg-white/[0.06] border border-white/10 text-white hover:border-amber-400 font-mono cursor-pointer"
                >
                  {r.code} · {r.playerCount}/{r.maxPlayers} ({r.hostName})
                </button>
              ))}
            </div>
          )}

          {/* Owned Vehicle Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2 max-h-[24vh] overflow-y-auto pr-0.5">
            {BODY_OPTIONS.filter((b) => ownedVehicles.includes(b.id) || b.priceInr === 0).map((b) => {
              const active = vehicle.body === b.id;
              const st = computeVehicleStats({ ...vehicle, body: b.id });
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => handleVehicleChange({ ...vehicle, body: b.id })}
                  className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0E131B]/95 border-amber-400 text-white'
                      : 'bg-[#0E131B]/82 border-white/10 text-[#C8D0DC] hover:bg-[#0E131B]/94'
                  }`}
                >
                  <div className="font-display text-xs font-semibold truncate">{b.label}</div>
                  <div className="flex items-center gap-2 mt-1 text-[10px] text-[#8E98A8] font-mono">
                    <span>SPD {st.statBars.speed}</span>
                    <span>GRP {st.statBars.handling}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="bg-[#0E131B]/94 border border-white/12 rounded-2xl p-4 shadow-2xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-[180px] flex-1">
              <label htmlFor="driver-name" className="text-xs text-[#8E98A8] whitespace-nowrap">
                Name
              </label>
              <input
                id="driver-name"
                type="text"
                maxLength={18}
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="Your name"
                className="w-full max-w-[170px] px-3 py-2 text-xs font-medium bg-white/5 border border-white/15 rounded-lg text-white placeholder:text-[#6E788A]"
              />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleJoinRoom(joinCode);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="6-CHAR"
                aria-label="Room code"
                className="w-24 px-2.5 py-2 text-xs font-mono uppercase tracking-widest bg-white/5 border border-white/15 rounded-lg text-white placeholder:text-[#6E788A]"
              />
              <button
                type="submit"
                disabled={joinCode.trim().length < 6}
                className="px-3 py-2 text-xs font-semibold rounded-lg border border-white/15 text-white hover:bg-white/10 disabled:opacity-40 cursor-pointer"
              >
                Join Room
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label className="flex items-center gap-1.5 text-[11px] text-[#A0AABC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublicRoom}
                  onChange={(e) => setIsPublicRoom(e.target.checked)}
                  className="accent-amber-400"
                />
                Public
              </label>
              <button
                type="button"
                onClick={handleCreateRoom}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-sky-400/50 bg-sky-600/25 text-sky-100 hover:bg-sky-600/40 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                Create Room
              </button>
              <button
                type="button"
                onClick={() => setView('garage')}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white/10 text-white hover:bg-white/16 cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" />
                Customize
              </button>
              <button
                type="button"
                onClick={handlePlaySolo}
                className="flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-[#0B0E14] hover:bg-amber-400 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Play Solo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Garage Customizer & Buy Shop */}
      {showGarageDock && (
        <GarageDock
          vehicle={vehicle}
          money={money}
          ownedVehicles={ownedVehicles}
          onBuyVehicle={handleBuyVehicle}
          onChange={handleVehicleChange}
          savedBuilds={savedBuilds}
          onSaveBuild={handleSaveBuild}
          onDeleteBuild={handleDeleteBuild}
          customModels={customModels}
          primaryActionLabel={garageOverlayInWorld ? 'Back to Road' : 'Drive Solo'}
          onRaceNow={() => {
            if (garageOverlayInWorld) {
              setGarageOverlayInWorld(false);
            } else {
              handlePlaySolo();
            }
          }}
        />
      )}

      {/* Active Open-World HUD */}
      {showWorldHud && (
        <OpenWorldHud
          telemetry={telemetry}
          labels={labels}
          room={mp.room}
          localPlayerId={mp.playerId}
          fps={fps}
          money={money}
          quality={graphicsQuality}
          onQualityChange={setGraphicsQuality}
          timeOfDay={timeOfDay}
          onCycleTimeOfDay={handleCycleTimeOfDay}
          weather={weather}
          onCycleWeather={handleCycleWeather}
          cameraMode={cameraMode}
          onCycleCamera={handleCycleCamera}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          showColliders={showColliders}
          onToggleColliders={() => setShowColliders((v) => !v)}
          onHorn={() => engineRef.current?.honkHorn()}
          onInteract={() => engineRef.current?.triggerInteract()}
          onReset={() => engineRef.current?.resetLocalToTrack()}
          onOpenMap={() => setShowFullMap(true)}
          onOpenGarage={() => setGarageOverlayInWorld(true)}
          onOpenMissions={() => setShowMissions(true)}
          onLeave={handleLeave}
          activeMission={activeMission}
          missionStage={missionStage}
          onCancelMission={() => {
            setActiveMission(null);
            setMissionStage(null);
          }}
          collectedCoinIds={collectedCoinIds}
          totalCoins={TOTAL_WORLD_COINS}
          builderActive={builderActive}
          builderKind={builderKind}
          placedPropCount={placedProps.length}
          onToggleBuilder={() => {
            setBuilderActive((prev) => {
              const next = !prev;
              engineRef.current?.setBuilderActive(next);
              return next;
            });
          }}
          onSelectBuilderKind={(kind) => {
            setBuilderKind(kind);
            engineRef.current?.setBuilderKind(kind);
          }}
          onRotateBuilder={() => engineRef.current?.rotateBuilderProp(-Math.PI / 8)}
          onPlaceProp={() => engineRef.current?.placeBuilderProp()}
          onUndoProp={() => engineRef.current?.undoBuilderProp()}
          onClearProps={() => engineRef.current?.clearBuilderProps()}
          dialogue={dialogue}
          onDismissDialogue={() => setDialogue(null)}
          nearbyNpc={nearbyNpc}
          npcDialogue={npcDialogue}
          onInteractNpc={() => engineRef.current?.interactWithNearbyNpc(false)}
          onAdvanceNpcDialogue={() => engineRef.current?.interactWithNearbyNpc(true)}
          onCloseNpcDialogue={() => engineRef.current?.closeNpcDialogue()}
          onTouchChange={(p) => engineRef.current?.setTouchInput(p)}
          onOnFootTouchChange={(p) => engineRef.current?.setOnFootTouchInput(p)}
          chatMessages={mp.chatMessages}
          onSendChat={mp.sendChat}
          voice={voice}
          reconnecting={mp.reconnecting}
        />
      )}

      {/* Missions Picker Modal */}
      {showMissions && showWorldHud && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/68 p-4"
          onClick={() => setShowMissions(false)}
        >
          <div
            className="w-[min(560px,100%)] bg-[#0E131B] border border-white/14 rounded-2xl p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                  <Compass className="w-5 h-5 text-amber-400" />
                  Optional Jobs &amp; Missions
                </h2>
                <p className="text-xs text-[#9AA4B2] mt-0.5">Earn rupees (₹) to buy and repaint vehicles in Customize.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowMissions(false)}
                className="p-1.5 rounded-lg border border-white/12 text-[#C8D0DC] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-[55vh] overflow-y-auto">
              {MISSIONS.map((m) => {
                const isActive = activeMission?.id === m.id;
                return (
                  <div
                    key={m.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      isActive ? 'bg-amber-500/12 border-amber-400/50' : 'bg-white/[0.03] border-white/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white">{m.title}</div>
                      <p className="text-xs text-[#9AA4B2] mt-0.5">{m.description}</p>
                      <div className="text-[11px] text-[#CBD5E1] mt-1">
                        {m.pickupLabel} → {m.dropLabel} · <span className="text-emerald-300 font-semibold">₹{m.rewardInr}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveMission(m);
                        setMissionStage('pickup');
                        setShowMissions(false);
                        showToast(`Head to ${m.pickupLabel} (amber marker)`);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-xs font-bold shrink-0 cursor-pointer"
                    >
                      {isActive ? 'Restart' : 'Start'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Full Interactive Open-World Map */}
      {showFullMap && showWorldHud && (
        <FullMapModal
          trackId="grand_loop"
          players={mp.room?.players ?? []}
          localPlayerId={mp.playerId}
          localX={telemetry.x}
          localZ={telemetry.z}
          localHeading={telemetry.heading}
          activeMission={activeMission}
          missionStage={missionStage}
          collectedCoinIds={collectedCoinIds}
          onClose={() => setShowFullMap(false)}
        />
      )}
      {/* Mobile portrait-mode rotate prompt */}
      <RotateToLandscapeOverlay />
    </div>
  );
}

import { useMemo } from 'react';
import { Maximize2, X } from 'lucide-react';
import type { MissionDef, PlayerState, TrackId } from '../shared/types.ts';
import { getTrack } from '../shared/tracks.ts';
import { OPEN_WORLD_AREAS, PARKED_VEHICLES } from '../shared/missions.ts';
import { getWorldCollectibles } from '../shared/worldFeatures.ts';

interface TrackMinimapProps {
  trackId: TrackId;
  players: PlayerState[];
  localPlayerId: string;
  localX: number;
  localZ: number;
  localHeading: number;
  activeMission?: MissionDef | null;
  missionStage?: 'pickup' | 'drop' | null;
  collectedCoinIds?: string[];
  size?: number;
  onExpand?: () => void;
}

function useMapProjection(trackId: TrackId, size: number, pad = 42) {
  return useMemo(() => {
    const track = getTrack(trackId);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of track.samples) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }
    const spanX = Math.max(1, maxX - minX + pad * 2);
    const spanZ = Math.max(1, maxZ - minZ + pad * 2);
    const scale = (size - 20) / Math.max(spanX, spanZ);
    const offsetX = (size - spanX * scale) * 0.5;
    const offsetY = (size - spanZ * scale) * 0.5;

    const proj = (x: number, z: number) => ({
      px: offsetX + (x - minX + pad) * scale,
      py: offsetY + (z - minZ + pad) * scale,
    });

    const loopPts: string[] = [];
    for (let i = 0; i < track.samples.length; i += 3) {
      const s = track.samples[i];
      const { px, py } = proj(s.x, s.z);
      loopPts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    loopPts.push('Z');

    // Secondary connected open-world road network (city grid, bazaar lanes, riverside promenade, village & highway connectors)
    const mkPath = (pts: [number, number][]) =>
      pts.map(([x, z], idx) => {
        const { px, py } = proj(x, z);
        return `${idx === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
      }).join(' ');

    const secondaryRoads: { d: string; major?: boolean }[] = [
      // City Downtown east-west avenues & north-south grid
      { d: mkPath([[-20, 40], [185, 40], [340, 65], [535, 95]]), major: true },
      { d: mkPath([[-22, 120], [175, 120], [360, 155], [560, 155]]), major: true },
      { d: mkPath([[68, -60], [72, 145], [88, 295]]), major: true },
      { d: mkPath([[138, -45], [142, 165], [150, 275]]) },
      // Bazaar narrow lanes
      { d: mkPath([[-38, 175], [96, 175]]) },
      { d: mkPath([[-28, 232], [115, 222]]) },
      { d: mkPath([[25, 118], [18, 268]]) },
      // Riverside ghat promenade & bridge approach
      { d: mkPath([[100, 325], [220, 338], [390, 342], [495, 315]]), major: true },
      // Highway to Village & Mustard Fields spur roads
      { d: mkPath([[430, -35], [545, -30], [630, -18]]) },
      { d: mkPath([[525, -95], [540, 35], [585, 140]]) },
      // Mountain ridge lookout cross-link
      { d: mkPath([[185, -265], [295, -325], [425, -285]]) },
      { d: mkPath([[265, -355], [292, -230], [340, -110]]) },
    ];

    const polyPath = (pts: [number, number][]) =>
      pts.map(([x, z], idx) => {
        const { px, py } = proj(x, z);
        return `${idx === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
      }).join(' ') + ' Z';

    const waterD = polyPath([[115, 285], [495, 285], [510, 480], [110, 480]]);
    const cityZoneD = polyPath([[-35, -35], [175, -35], [175, 265], [-35, 265]]);
    const bazaarZoneD = polyPath([[-45, 110], [45, 110], [45, 285], [-45, 285]]);
    const villageZoneD = polyPath([[460, -110], [655, -110], [655, 75], [460, 75]]);
    const mountainZoneD = polyPath([[145, -420], [465, -420], [465, -210], [145, -210]]);

    const areaLabels = OPEN_WORLD_AREAS.map((a) => ({ ...a, ...proj(a.x, a.z) }));
    const parkedDots = PARKED_VEHICLES.map((v) => ({ id: v.id, body: v.body, ...proj(v.x, v.z) }));
    const coinDots = getWorldCollectibles().map((c) => ({ id: c.id, ...proj(c.x, c.z) }));

    return {
      track,
      loopD: loopPts.join(' '),
      secondaryRoads,
      waterD,
      cityZoneD,
      bazaarZoneD,
      villageZoneD,
      mountainZoneD,
      areaLabels,
      parkedDots,
      coinDots,
      proj,
    };
  }, [trackId, size, pad]);
}

function PlayerArrow({ x, y, heading, scale = 1 }: { x: number; y: number; heading: number; scale?: number }) {
  const deg = (Math.atan2(Math.sin(heading), Math.cos(heading)) * 180) / Math.PI;
  const rot = -deg;
  return (
    <g transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${scale})`}>
      <polygon points="0,7 -5.5,-5.5 0,-2.8 5.5,-5.5" fill="#EF4444" stroke="#F4F6F9" strokeWidth="1.4" />
    </g>
  );
}

export function TrackMinimap({
  trackId,
  players,
  localPlayerId,
  localX,
  localZ,
  localHeading,
  activeMission,
  missionStage,
  collectedCoinIds = [],
  size = 102,
  onExpand,
}: TrackMinimapProps) {
  const {
    loopD,
    secondaryRoads,
    waterD,
    cityZoneD,
    bazaarZoneD,
    villageZoneD,
    mountainZoneD,
    areaLabels,
    coinDots,
    proj,
  } = useMapProjection(trackId, size, 42);
  const collectedSet = useMemo(() => new Set(collectedCoinIds), [collectedCoinIds]);
  const me = proj(localX, localZ);
  const missionTarget =
    activeMission && missionStage
      ? proj(
          missionStage === 'pickup' ? activeMission.pickupX : activeMission.dropX,
          missionStage === 'pickup' ? activeMission.pickupZ : activeMission.dropZ,
        )
      : null;

  return (
    <button
      type="button"
      onClick={onExpand}
      className="group relative bg-[#0B0E14]/88 hover:bg-[#0E131B]/95 border border-white/15 rounded-xl p-1.5 transition-colors cursor-pointer pointer-events-auto overflow-hidden"
      style={{ width: size + 12, height: size + 12 }}
      title="Open full map (M)"
      aria-label="Open full map"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-hidden rounded-lg bg-[#0D131B]">
        {/* District terrain & river bay */}
        <path d={mountainZoneD} fill="rgba(168,122,94,0.2)" />
        <path d={villageZoneD} fill="rgba(132,204,22,0.16)" />
        <path d={cityZoneD} fill="rgba(56,189,248,0.12)" />
        <path d={bazaarZoneD} fill="rgba(245,158,11,0.16)" />
        <path d={waterD} fill="rgba(14,116,168,0.34)" />

        {/* Secondary connected streets & lanes (with subtle casing for clarity on mobile) */}
        {secondaryRoads.map((rd, idx) => (
          <path
            key={`c-${idx}`}
            d={rd.d}
            fill="none"
            stroke="rgba(15,23,42,0.78)"
            strokeWidth={rd.major ? '3.4' : '2.2'}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {secondaryRoads.map((rd, idx) => (
          <path
            key={idx}
            d={rd.d}
            fill="none"
            stroke={rd.major ? '#CBD5E1' : '#94A3B8'}
            strokeWidth={rd.major ? '2.1' : '1.3'}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}

        {/* Primary arterial open-world road */}
        <path d={loopD} fill="none" stroke="rgba(15,23,42,0.85)" strokeWidth="4.2" strokeLinejoin="round" />
        <path d={loopD} fill="none" stroke="#E2E8F0" strokeWidth="2.2" strokeLinejoin="round" />

        {/* Subtle district dots */}
        {areaLabels.map((a) => (
          <circle key={a.id} cx={a.px} cy={a.py} r="1.8" fill={a.color} opacity="0.85" />
        ))}

        {/* Uncollected golden Heritage Coins */}
        {coinDots.map(
          (c) =>
            !collectedSet.has(c.id) && (
              <circle key={c.id} cx={c.px} cy={c.py} r="1.4" fill="#FACC15" opacity="0.92" />
            ),
        )}

        {missionTarget && (
          <g>
            {missionStage === 'pickup' ? (
              <polygon
                points={`${missionTarget.px},${missionTarget.py - 5} ${missionTarget.px + 5},${missionTarget.py} ${missionTarget.px},${missionTarget.py + 5} ${missionTarget.px - 5},${missionTarget.py}`}
                fill="#F59E0B"
                stroke="#0B0E14"
                strokeWidth="1"
              />
            ) : (
              <circle
                cx={missionTarget.px}
                cy={missionTarget.py}
                r="4.5"
                fill="#22C55E"
                stroke="#0B0E14"
                strokeWidth="1.2"
              />
            )}
          </g>
        )}

        {players
          .filter((p) => p.id !== localPlayerId && p.connected)
          .map((p) => {
            const pt = proj(p.x, p.z);
            return (
              <circle key={p.id} cx={pt.px} cy={pt.py} r="3" fill={p.vehicle.color} stroke="#F4F6F9" strokeWidth="0.9" />
            );
          })}

        <PlayerArrow x={me.px} y={me.py} heading={localHeading} scale={0.86} />
      </svg>
      <span className="absolute bottom-1 right-1 flex items-center gap-0.5 text-[8px] text-[#CBD5E1] bg-[#0B0E14]/92 px-1 py-0.5 rounded border border-white/10 group-hover:text-white">
        <Maximize2 className="w-2 h-2" />
        M
      </span>
    </button>
  );
}

interface FullMapModalProps {
  trackId: TrackId;
  players: PlayerState[];
  localPlayerId: string;
  localX: number;
  localZ: number;
  localHeading: number;
  activeMission?: MissionDef | null;
  missionStage?: 'pickup' | 'drop' | null;
  collectedCoinIds?: string[];
  onClose: () => void;
}

export function FullMapModal({
  trackId,
  players,
  localPlayerId,
  localX,
  localZ,
  localHeading,
  activeMission,
  missionStage,
  collectedCoinIds = [],
  onClose,
}: FullMapModalProps) {
  const size = 460;
  const {
    loopD,
    secondaryRoads,
    waterD,
    cityZoneD,
    bazaarZoneD,
    villageZoneD,
    mountainZoneD,
    areaLabels,
    parkedDots,
    coinDots,
    proj,
  } = useMapProjection(trackId, size, 64);
  const collectedSet = useMemo(() => new Set(collectedCoinIds), [collectedCoinIds]);
  const me = proj(localX, localZ);
  const missionTarget =
    activeMission && missionStage
      ? proj(
          missionStage === 'pickup' ? activeMission.pickupX : activeMission.dropX,
          missionStage === 'pickup' ? activeMission.pickupZ : activeMission.dropZ,
        )
      : null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/68 p-4 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-[min(680px,100%)] bg-[#0E131B] border border-white/14 rounded-2xl p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-3">
          <div>
            <h2 className="font-display text-xl font-bold text-white leading-tight">Open-World Map</h2>
            <p className="text-xs text-[#9AA4B2] mt-0.5">
              Connected city, bazaar, riverside, highway, village &amp; mountains
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-white/12 text-[#C8D0DC] hover:text-white hover:bg-white/5 cursor-pointer"
            aria-label="Close map"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-[#080B10] border border-white/10 rounded-xl p-2 flex items-center justify-center">
          <svg width="100%" viewBox={`0 0 ${size} ${size}`} className="max-h-[56vh] overflow-hidden rounded-lg">
            <path d={mountainZoneD} fill="rgba(168,122,94,0.22)" />
            <path d={villageZoneD} fill="rgba(132,204,22,0.18)" />
            <path d={cityZoneD} fill="rgba(56,189,248,0.12)" />
            <path d={bazaarZoneD} fill="rgba(245,158,11,0.16)" />
            <path d={waterD} fill="rgba(14,116,168,0.34)" />

            {secondaryRoads.map((rd, idx) => (
              <path
                key={`fc-${idx}`}
                d={rd.d}
                fill="none"
                stroke="rgba(15,23,42,0.8)"
                strokeWidth={rd.major ? '8.5' : '5'}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
            {secondaryRoads.map((rd, idx) => (
              <path
                key={idx}
                d={rd.d}
                fill="none"
                stroke={rd.major ? '#CBD5E1' : '#94A3B8'}
                strokeWidth={rd.major ? '5.5' : '3'}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}

            <path d={loopD} fill="none" stroke="rgba(15,23,42,0.82)" strokeWidth="11" strokeLinejoin="round" />
            <path d={loopD} fill="none" stroke="#E2E8F0" strokeWidth="6" strokeLinejoin="round" />

            {/* Parked vehicles */}
            {parkedDots.map((pv) => (
              <rect
                key={pv.id}
                x={pv.px - 2.6}
                y={pv.py - 2.6}
                width="5.2"
                height="5.2"
                rx="1"
                fill="#38BDF8"
                opacity="0.75"
              />
            ))}

            {/* Uncollected Heritage Coins */}
            {coinDots.map(
              (c) =>
                !collectedSet.has(c.id) && (
                  <circle
                    key={c.id}
                    cx={c.px}
                    cy={c.py}
                    r="3.2"
                    fill="#FACC15"
                    stroke="#713F12"
                    strokeWidth="0.9"
                  />
                ),
            )}

            {/* Mission marker */}
            {missionTarget && (
              <g>
                {missionStage === 'pickup' ? (
                  <polygon
                    points={`${missionTarget.px},${missionTarget.py - 9} ${missionTarget.px + 9},${missionTarget.py} ${missionTarget.px},${missionTarget.py + 9} ${missionTarget.px - 9},${missionTarget.py}`}
                    fill="#F59E0B"
                    stroke="#0B0E14"
                    strokeWidth="2"
                  />
                ) : (
                  <circle
                    cx={missionTarget.px}
                    cy={missionTarget.py}
                    r="8"
                    fill="#22C55E"
                    stroke="#0B0E14"
                    strokeWidth="2"
                  />
                )}
                <text
                  x={missionTarget.px}
                  y={missionTarget.py + 21}
                  textAnchor="middle"
                  fill={missionStage === 'pickup' ? '#FCD34D' : '#86EFAC'}
                  fontSize="10"
                  fontWeight="700"
                >
                  {missionStage === 'pickup' ? 'Pickup' : 'Dropoff'}
                </text>
              </g>
            )}

            {/* Area labels */}
            {areaLabels.map((a) => (
              <g key={a.id}>
                <rect
                  x={a.px - 46}
                  y={a.py - 26}
                  width="92"
                  height="18"
                  rx="5"
                  fill="#0B0E14"
                  fillOpacity="0.9"
                  stroke={a.color}
                  strokeWidth="1"
                />
                <text
                  x={a.px}
                  y={a.py - 14}
                  textAnchor="middle"
                  fill="#F4F6F9"
                  fontSize="9.5"
                  fontWeight="600"
                >
                  {a.label}
                </text>
              </g>
            ))}

            {/* Remote players with name tags */}
            {players
              .filter((p) => p.id !== localPlayerId && p.connected)
              .map((p) => {
                const pt = proj(p.x, p.z);
                return (
                  <g key={p.id}>
                    <circle cx={pt.px} cy={pt.py} r="6.5" fill={p.vehicle.color} stroke="#F4F6F9" strokeWidth="1.6" />
                    <text x={pt.px} y={pt.py - 10} textAnchor="middle" fill="#F8FAFC" fontSize="9.5" fontWeight="600">
                      {p.name}
                    </text>
                  </g>
                );
              })}

            <PlayerArrow x={me.px} y={me.py} heading={localHeading} scale={1.65} />
          </svg>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-[11px] text-[#CBD5E1]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#38BDF8]" />
              Parked vehicle
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rotate-45 bg-[#F59E0B] inline-block" />
              Mission pickup
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E]" />
              Mission dropoff
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FACC15]" />
              Heritage coin
            </span>
          </div>
          <span className="text-[#8E98A8]">Press M or Esc to close</span>
        </div>
      </div>
    </div>
  );
}

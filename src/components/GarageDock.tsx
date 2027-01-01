import { useState } from 'react';
import { Box, ChevronDown, ChevronUp, Lock, RotateCcw, Save, ShoppingBag, Trash2 } from 'lucide-react';
import type { BodyStyle, SavedBuild, VehicleConfig, VehicleTuning } from '../shared/types.ts';
import {
  CATEGORY_LABELS,
  categoryToFallbackBody,
  isVehicleCategory,
  type CustomModelMeta,
} from '../shared/customModels.ts';
import {
  ACCENT_SWATCHES,
  BODY_OPTIONS,
  computeVehicleStats,
  DEFAULT_VEHICLE,
  FINISH_OPTIONS,
  LIGHT_TINTS,
  LIVERY_OPTIONS,
  MAX_TUNING_POINTS,
  PAINT_SWATCHES,
  RIM_COLORS,
  RIM_OPTIONS,
  SPOILER_OPTIONS,
} from '../shared/vehicles.ts';

type DockTab = 'chassis' | 'paint' | 'aero' | 'tuning' | 'saved';

interface GarageDockProps {
  vehicle: VehicleConfig;
  money: number;
  ownedVehicles: BodyStyle[];
  onBuyVehicle: (body: BodyStyle, price: number) => void;
  onChange: (next: VehicleConfig) => void;
  savedBuilds: SavedBuild[];
  onSaveBuild: (name: string) => void;
  onDeleteBuild: (id: string) => void;
  onRaceNow: () => void;
  primaryActionLabel?: string;
  customModels?: CustomModelMeta[];
}

export function GarageDock({
  vehicle,
  money,
  ownedVehicles,
  onBuyVehicle,
  onChange,
  savedBuilds,
  onSaveBuild,
  onDeleteBuild,
  onRaceNow,
  primaryActionLabel = 'Drive Now',
  customModels = [],
}: GarageDockProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState<DockTab>('chassis');
  const [buildName, setBuildName] = useState('');

  const stats = computeVehicleStats(vehicle);
  const usedPoints =
    vehicle.tuning.engine + vehicle.tuning.tires + vehicle.tuning.aero + vehicle.tuning.nitro;
  const remainingPoints = MAX_TUNING_POINTS - usedPoints;

  const setTuning = (key: keyof VehicleTuning, val: number) => {
    const nextVal = Math.max(1, Math.min(5, val));
    const current = vehicle.tuning[key];
    if (nextVal > current && remainingPoints < nextVal - current) {
      const allowed = current + remainingPoints;
      if (allowed <= current) return;
      onChange({ ...vehicle, tuning: { ...vehicle.tuning, [key]: allowed } });
      return;
    }
    onChange({ ...vehicle, tuning: { ...vehicle.tuning, [key]: nextVal } });
  };

  const tabs: { id: DockTab; label: string }[] = [
    { id: 'chassis', label: 'Chassis' },
    { id: 'paint', label: 'Paint' },
    { id: 'aero', label: 'Aero & Rims' },
    { id: 'tuning', label: 'Tuning' },
    { id: 'saved', label: `Saved (${savedBuilds.length})` },
  ];

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(960px,95vw)] flex flex-col items-center pointer-events-none">
      {/* Collapse toggle handle */}
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        className="pointer-events-auto mb-1.5 flex items-center gap-1.5 px-3 py-1 rounded-t-lg rounded-b-sm bg-[#0E131B]/90 border border-white/12 text-xs font-medium text-[#C8D0DC] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        <span>{collapsed ? 'Show Customizer' : 'Hide Controls'}</span>
      </button>

      {!collapsed && (
        <div className="pointer-events-auto w-full bg-[#0E131B]/92 border border-white/12 rounded-2xl p-4 shadow-2xl">
          {/* Top row: Tab selector + live stat readout strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-white/10">
            <div className="flex items-center gap-1 p-1 bg-white/5 rounded-lg overflow-x-auto">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === t.id
                      ? 'bg-[#EF4444] text-white'
                      : 'text-[#A0AABC] hover:text-white hover:bg-white/5'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="hidden md:flex items-center gap-4 text-xs text-[#A0AABC]">
              <StatMini label="Speed" value={stats.statBars.speed} />
              <StatMini label="Accel" value={stats.statBars.acceleration} />
              <StatMini label="Grip" value={stats.statBars.handling} />
              <StatMini label="Boost" value={stats.statBars.boost} />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-xs font-semibold text-amber-300 font-mono">
                ₹{money.toLocaleString('en-IN')}
              </span>
              <button
                type="button"
                onClick={() => onChange(structuredClone(DEFAULT_VEHICLE))}
                title="Reset vehicle to default"
                className="p-2 rounded-lg border border-white/10 text-[#A0AABC] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onRaceNow}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#F4F6F9] text-[#0B0E14] hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {primaryActionLabel}
              </button>
            </div>
          </div>

          {/* Active tab body */}
          {tab === 'chassis' && (
            <div className="max-h-[36vh] overflow-y-auto pr-0.5 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                {BODY_OPTIONS.map((b) => {
                  const active = vehicle.body === b.id && !vehicle.customModelId;
                  const owned = ownedVehicles.includes(b.id) || b.priceInr === 0;
                  const canAfford = money >= b.priceInr;
                  return (
                    <div
                      key={b.id}
                      className={`text-left p-2.5 rounded-xl border transition-colors flex flex-col justify-between gap-2 ${
                        active
                          ? 'bg-white/10 border-[#EF4444] text-white'
                          : 'bg-white/[0.03] border-white/8 text-[#C8D0DC] hover:bg-white/[0.07]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (owned) onChange({ ...vehicle, body: b.id, customModelId: undefined });
                        }}
                        className={`text-left w-full ${owned ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-display font-semibold text-xs truncate">{b.label}</span>
                          {!owned && <Lock className="w-3 h-3 text-amber-300 shrink-0" />}
                        </div>
                        <div className="text-[10px] text-[#8E98A8] mt-0.5">{b.tagline}</div>
                      </button>

                      {owned ? (
                        <button
                          type="button"
                          onClick={() => onChange({ ...vehicle, body: b.id, customModelId: undefined })}
                          className={`w-full py-1 rounded-md text-[10px] font-semibold cursor-pointer ${
                            active ? 'bg-emerald-600 text-white' : 'bg-white/10 text-[#E2E8F0] hover:bg-white/15'
                          }`}
                        >
                          {active ? 'Equipped' : 'Owned · Equip'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => onBuyVehicle(b.id, b.priceInr)}
                          className={`w-full py-1 rounded-md text-[10px] font-semibold flex items-center justify-center gap-1 ${
                            canAfford
                              ? 'bg-amber-500 hover:bg-amber-400 text-[#0B0E14] cursor-pointer'
                              : 'bg-white/5 text-[#64748B] cursor-not-allowed'
                          }`}
                        >
                          <ShoppingBag className="w-3 h-3" />
                          Buy ₹{b.priceInr.toLocaleString('en-IN')}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {customModels.filter((m) => m.enabled && isVehicleCategory(m.category)).length > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                    <Box className="w-3.5 h-3.5" />
                    <span>Custom Vehicles</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                    {customModels
                      .filter((m) => m.enabled && isVehicleCategory(m.category))
                      .map((m) => {
                        const active = vehicle.customModelId === m.id;
                        const fallbackBody = categoryToFallbackBody(m.category);
                        return (
                          <div
                            key={m.id}
                            className={`text-left p-2.5 rounded-xl border transition-colors flex flex-col justify-between gap-2 ${
                              active
                                ? 'bg-amber-500/15 border-amber-400 text-white'
                                : 'bg-white/[0.03] border-white/8 text-[#C8D0DC] hover:bg-white/[0.07]'
                            }`}
                          >
                            <div>
                              <div className="font-display font-semibold text-xs truncate">{m.name}</div>
                              <div className="text-[10px] text-[#8E98A8] mt-0.5 font-mono">
                                {CATEGORY_LABELS[m.category]} · {m.speed.toFixed(1)}× SPD
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onChange({ ...vehicle, body: fallbackBody, customModelId: m.id })}
                              className={`w-full py-1 rounded-md text-[10px] font-semibold cursor-pointer ${
                                active ? 'bg-emerald-600 text-white' : 'bg-white/10 text-[#E2E8F0] hover:bg-white/15'
                              }`}
                            >
                              {active ? 'Equipped' : 'Custom · Equip'}
                            </button>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'paint' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-[#8E98A8] mb-2">Primary Paint</div>
                <div className="flex flex-wrap gap-2">
                  {PAINT_SWATCHES.map((s) => (
                    <button
                      key={s.hex}
                      type="button"
                      title={s.name}
                      aria-label={`Primary color ${s.name}`}
                      onClick={() => onChange({ ...vehicle, color: s.hex })}
                      className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                        vehicle.color.toLowerCase() === s.hex.toLowerCase()
                          ? 'border-white scale-110'
                          : 'border-white/20 hover:scale-105'
                      }`}
                      style={{ backgroundColor: s.hex }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1.5 mt-3">
                  {FINISH_OPTIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onChange({ ...vehicle, finish: f.id })}
                      className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        vehicle.finish === f.id
                          ? 'bg-white/12 border-[#EF4444] text-white'
                          : 'border-white/10 text-[#9AA4B4] hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs text-[#8E98A8] mb-2">Accent Color</div>
                <div className="flex flex-wrap gap-2">
                  {ACCENT_SWATCHES.map((s) => (
                    <button
                      key={s.hex}
                      type="button"
                      title={s.name}
                      aria-label={`Accent color ${s.name}`}
                      onClick={() => onChange({ ...vehicle, accentColor: s.hex })}
                      className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                        vehicle.accentColor.toLowerCase() === s.hex.toLowerCase()
                          ? 'border-white scale-110'
                          : 'border-white/20 hover:scale-105'
                      }`}
                      style={{ backgroundColor: s.hex }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-3 mt-3">
                  <label htmlFor="car-number" className="text-xs text-[#8E98A8] whitespace-nowrap">
                    Plate No.
                  </label>
                  <input
                    id="car-number"
                    type="number"
                    min={0}
                    max={99}
                    value={vehicle.carNumber}
                    onChange={(e) => {
                      const n = Math.max(0, Math.min(99, Number(e.target.value) || 0));
                      onChange({ ...vehicle, carNumber: n });
                    }}
                    className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-white/5 border border-white/15 rounded-md text-white"
                  />
                </div>
              </div>

              <div>
                <div className="text-xs text-[#8E98A8] mb-2">Livery Pattern</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {LIVERY_OPTIONS.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => onChange({ ...vehicle, livery: l.id })}
                      className={`px-2 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap truncate cursor-pointer ${
                        vehicle.livery === l.id
                          ? 'bg-white/12 border-[#EF4444] text-white'
                          : 'border-white/10 text-[#9AA4B4] hover:text-white'
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'aero' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-[#8E98A8] mb-2">Rear Wing</div>
                <div className="flex flex-wrap gap-1.5">
                  {SPOILER_OPTIONS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onChange({ ...vehicle, spoiler: s.id })}
                      className={`px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        vehicle.spoiler === s.id
                          ? 'bg-white/12 border-[#EF4444] text-white'
                          : 'border-white/10 text-[#9AA4B4] hover:text-white'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs text-[#8E98A8] mb-2">Wheel Style & Finish</div>
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {RIM_OPTIONS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => onChange({ ...vehicle, rimStyle: r.id })}
                      className={`px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        vehicle.rimStyle === r.id
                          ? 'bg-white/12 border-[#EF4444] text-white'
                          : 'border-white/10 text-[#9AA4B4] hover:text-white'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  {RIM_COLORS.map((rc) => (
                    <button
                      key={rc.hex}
                      type="button"
                      title={rc.name}
                      aria-label={`Rim color ${rc.name}`}
                      onClick={() => onChange({ ...vehicle, rimColor: rc.hex })}
                      className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                        vehicle.rimColor.toLowerCase() === rc.hex.toLowerCase()
                          ? 'border-white scale-110'
                          : 'border-white/20'
                      }`}
                      style={{ backgroundColor: rc.hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs text-[#8E98A8] mb-2">Lights & Exhaust Flame</div>
                <div className="flex flex-wrap gap-2">
                  {LIGHT_TINTS.map((lt) => (
                    <button
                      key={lt.id}
                      type="button"
                      onClick={() => onChange({ ...vehicle, lightTint: lt.id })}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        vehicle.lightTint === lt.id
                          ? 'bg-white/12 border-white text-white'
                          : 'border-white/10 text-[#9AA4B4] hover:text-white'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: lt.hex }} />
                      <span>{lt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'tuning' && (
            <div>
              <div className="flex items-center justify-between text-xs text-[#8E98A8] mb-3">
                <span>Allocate performance points across your setup</span>
                <span className="font-mono tabular-nums text-[#F4F6F9]">
                  {remainingPoints} {remainingPoints === 1 ? 'point' : 'points'} remaining
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {(
                  [
                    { key: 'engine', label: 'Engine Output', hint: 'Top speed & pull' },
                    { key: 'tires', label: 'Tire Compound', hint: 'Drift & corner grip' },
                    { key: 'aero', label: 'Aero Balance', hint: 'High-speed stability' },
                    { key: 'nitro', label: 'Nitro System', hint: 'Boost power & charge' },
                  ] as const
                ).map((item) => (
                  <div key={item.key} className="bg-white/[0.03] border border-white/8 rounded-xl p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-white">{item.label}</span>
                      <span className="font-mono tabular-nums text-xs text-[#EF4444]">
                        {vehicle.tuning[item.key]} / 5
                      </span>
                    </div>
                    <div className="text-[11px] text-[#8E98A8] mb-2">{item.hint}</div>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={vehicle.tuning[item.key]}
                      onChange={(e) => setTuning(item.key, Number(e.target.value))}
                      className="race-slider w-full"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'saved' && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = buildName.trim();
                  if (!trimmed) return;
                  onSaveBuild(trimmed);
                  setBuildName('');
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  maxLength={24}
                  placeholder="Name current build (e.g. Monza Spec)"
                  value={buildName}
                  onChange={(e) => setBuildName(e.target.value)}
                  className="flex-1 px-3 py-2 text-xs bg-white/5 border border-white/15 rounded-lg text-white placeholder:text-[#6E788A]"
                />
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#EF4444] text-white hover:bg-[#DC2626] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Build</span>
                </button>
              </form>

              {savedBuilds.length === 0 ? (
                <div className="text-xs text-[#8E98A8] py-2">
                  No saved builds yet. Save your custom paint, aero, and tuning setup above.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {savedBuilds.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => onChange(structuredClone(b.config))}
                        className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <span
                          className="w-4 h-4 rounded-full shrink-0 border border-white/25"
                          style={{ backgroundColor: b.config.color }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">{b.name}</div>
                          <div className="text-[11px] text-[#8E98A8] capitalize">
                            {b.config.body} · #{b.config.carNumber}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${b.name}`}
                        onClick={() => onDeleteBuild(b.id)}
                        className="p-1.5 text-[#8E98A8] hover:text-[#EF4444] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatMini({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-[#8E98A8]">{label}</span>
      <div className="w-12 h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div className="h-full bg-[#EF4444] rounded-full transition-all duration-150" style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

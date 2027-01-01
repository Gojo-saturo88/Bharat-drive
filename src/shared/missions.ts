import type { AreaId, MissionDef, ParkedVehicleDef } from './types.ts';
import { GRAND_TRACK } from './tracks.ts';

export interface OpenWorldAreaMeta {
  id: AreaId;
  label: string;
  color: string;
  x: number;
  z: number;
}

function sampleAtT(t: number, lat = 0) {
  const n = GRAND_TRACK.samples.length;
  const s = GRAND_TRACK.samples[Math.floor((((t % 1) + 1) % 1) * n) % n];
  return {
    x: s.x + s.nx * lat,
    y: s.y,
    z: s.z + s.nz * lat,
    heading: Math.atan2(s.tx, s.tz),
  };
}

export const OPEN_WORLD_AREAS: OpenWorldAreaMeta[] = [
  { id: 'city', label: 'City & Downtown', color: '#38BDF8', x: 76, z: 75 },
  { id: 'bazaar', label: 'Bazaar', color: '#F59E0B', x: -8, z: 165 },
  { id: 'riverside', label: 'Riverside', color: '#0EA5E9', x: 295, z: 405 },
  { id: 'highway', label: 'Highway', color: '#EAB308', x: 585, z: 120 },
  { id: 'village', label: 'Village & Fields', color: '#84CC16', x: 550, z: -30 },
  { id: 'mountains', label: 'Mountains', color: '#FB7185', x: 315, z: -345 },
];

export function getAreaForPosition(x: number, z: number): OpenWorldAreaMeta {
  if (z > 325 && x > 105 && x < 485) return OPEN_WORLD_AREAS[2]; // Riverside
  if (z < -200) return OPEN_WORLD_AREAS[5]; // Mountains
  if (x > 460 && z < 80) return OPEN_WORLD_AREAS[4]; // Village & Fields
  if (x > 410) return OPEN_WORLD_AREAS[3]; // Highway
  if (x < 28 && z > 85 && z < 355) return OPEN_WORLD_AREAS[1]; // Bazaar
  return OPEN_WORLD_AREAS[0]; // City & Downtown
}

export const PARKED_VEHICLES: ParkedVehicleDef[] = (() => {
  const p0 = sampleAtT(0.015, 7.2);
  const p1 = sampleAtT(0.045, -7.2);
  const p2 = sampleAtT(0.095, 7.4);
  const p3 = sampleAtT(0.145, -7.0);
  const p4 = sampleAtT(0.39, 7.5);
  const p5 = sampleAtT(0.46, -7.2);
  const p6 = sampleAtT(0.51, 7.4);
  const p7 = sampleAtT(0.65, 7.2);
  const p8 = sampleAtT(0.955, -7.2);

  return [
    { id: 'pv_auto_1', body: 'auto', color: '#15803D', accentColor: '#FACC15', x: p0.x, z: p0.z, heading: p0.heading, areaLabel: 'Bazaar' },
    { id: 'pv_scooter_1', body: 'scooter', color: '#1D63B8', accentColor: '#F4F6F9', x: p1.x, z: p1.z, heading: p1.heading, areaLabel: 'City' },
    { id: 'pv_moto_1', body: 'motorcycle', color: '#D62828', accentColor: '#111419', x: p2.x, z: p2.z, heading: p2.heading, areaLabel: 'Bazaar' },
    { id: 'pv_bus_1', body: 'bus', color: '#EA580C', accentColor: '#FDE047', x: p3.x, z: p3.z, heading: p3.heading, areaLabel: 'Riverside' },
    { id: 'pv_truck_1', body: 'truck', color: '#0284C7', accentColor: '#F59E0B', x: p4.x, z: p4.z, heading: p4.heading, areaLabel: 'Highway' },
    { id: 'pv_tractor_1', body: 'tractor', color: '#DC2626', accentColor: '#F4F6F9', x: p5.x, z: p5.z, heading: p5.heading, areaLabel: 'Village' },
    { id: 'pv_car_1', body: 'coupe', color: '#E8ECF2', accentColor: '#D62828', x: p6.x, z: p6.z, heading: p6.heading, areaLabel: 'Highway' },
    { id: 'pv_suv_1', body: 'suv', color: '#14532D', accentColor: '#D9A441', x: p7.x, z: p7.z, heading: p7.heading, areaLabel: 'Mountains' },
    { id: 'pv_muscle_1', body: 'muscle', color: '#EAB308', accentColor: '#111419', x: p8.x, z: p8.z, heading: p8.heading, areaLabel: 'City' },
  ];
})();

export const STORY_NPCS = (() => {
  const vikramPos = sampleAtT(0.028, 7.6);
  return {
    vikram: {
      id: 'npc_vikram',
      name: 'Vikram Shetty',
      role: 'Old Bazaar Spice Merchant',
      shirtColor: '#D97706',
      x: vikramPos.x,
      y: vikramPos.y,
      z: vikramPos.z,
      heading: vikramPos.heading + Math.PI * 0.5,
      line: 'Rohan! Rush these saffron crates across the river to Riverside Plaza before the market closes.',
    },
  };
})();

export const STORY_MISSION_1: MissionDef = (() => {
  const start = sampleAtT(0.028, 6.2);
  const drop = sampleAtT(0.32, 6.2);
  return {
    id: 'story_1_spice_delivery',
    kind: 'food_delivery',
    title: 'Spice Run for Vikram',
    description: 'Vikram Shetty needs saffron crates delivered fast from Old Bazaar to Riverside Plaza.',
    recommendedBody: 'auto',
    rewardInr: 650,
    pickupLabel: 'Vikram Shetty (Old Bazaar)',
    pickupX: start.x,
    pickupZ: start.z,
    dropLabel: 'Riverside Plaza',
    dropX: drop.x,
    dropZ: drop.z,
  };
})();

export const MISSIONS: MissionDef[] = (() => {
  const b1 = sampleAtT(0.06, 6.2);
  const b2 = sampleAtT(0.15, -6.2);
  const rv = sampleAtT(0.32, 6.2);
  const hw = sampleAtT(0.42, 6.2);
  const vg = sampleAtT(0.50, -6.2);
  const mt = sampleAtT(0.68, 6.2);
  const ct = sampleAtT(0.97, -6.2);

  return [
    STORY_MISSION_1,
    {
      id: 'm_auto_ride',
      kind: 'auto_ride',
      title: 'Auto Passenger Ride',
      description: 'Pick up a passenger near the Bazaar and drop them by the Riverside Ghats.',
      recommendedBody: 'auto',
      rewardInr: 450,
      pickupLabel: 'Bazaar Chai Stand',
      pickupX: b1.x,
      pickupZ: b1.z,
      dropLabel: 'Riverside Ghats',
      dropX: rv.x,
      dropZ: rv.z,
    },
    {
      id: 'm_food_delivery',
      kind: 'food_delivery',
      title: 'Hot Tiffin Delivery',
      description: 'Deliver fresh highway dhaba meals to the City Downtown office plaza.',
      recommendedBody: 'scooter',
      rewardInr: 550,
      pickupLabel: 'Highway Dhaba',
      pickupX: hw.x,
      pickupZ: hw.z,
      dropLabel: 'Downtown Plaza',
      dropX: ct.x,
      dropZ: ct.z,
    },
    {
      id: 'm_truck_cargo',
      kind: 'truck_cargo',
      title: 'Cargo Haul to Hills',
      description: 'Transport mustard harvest sacks from the Village fields up the Mountain pass.',
      recommendedBody: 'truck',
      rewardInr: 950,
      pickupLabel: 'Village Fields',
      pickupX: vg.x,
      pickupZ: vg.z,
      dropLabel: 'Hill Pass Depot',
      dropX: mt.x,
      dropZ: mt.z,
    },
    {
      id: 'm_bazaar_drop',
      kind: 'auto_ride',
      title: 'Old Quarter Express',
      description: 'Take a shopper from the Riverside bridge back to the Bazaar entrance.',
      recommendedBody: 'auto',
      rewardInr: 400,
      pickupLabel: 'Riverside Approach',
      pickupX: b2.x,
      pickupZ: b2.z,
      dropLabel: 'City Gate',
      dropX: ct.x,
      dropZ: ct.z,
    },
  ];
})();

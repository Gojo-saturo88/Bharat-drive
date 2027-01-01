import * as THREE from 'three';
import { Pathfinding } from 'three-pathfinding';
import { sampleBankedRoadY, type TrackDef } from '../shared/tracks.ts';

const NAV_ZONE = 'bharat_city';

export interface CrosswalkSpan {
  sampleDist: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  hw: number;
}

/**
 * Builds a real triangulated sidewalk + crosswalk NavMesh directly from the banked city spline
 * using Don McCurdy's `three-pathfinding` (MIT, pure JS, zero WASM overhead).
 * Connects left and right sidewalks via crosswalk bridge quads into a single navigable zone.
 */
export class CityNavMesh {
  private pathfinding = new Pathfinding();
  private groupId = 0;
  private ready = false;
  public readonly crosswalks: CrosswalkSpan[] = [];
  private _startTmp = new THREE.Vector3();
  private _endTmp = new THREE.Vector3();
  private _probeTmp = new THREE.Vector3();

  constructor(track: TrackDef) {
    const n = track.samples.length;
    const len = track.length;
    const hw = track.roadWidth * 0.5;
    const cityMin = 0.012 * len;
    const cityMax = 0.228 * len;
    const innerLat = hw + 1.55;
    const outerLat = hw + 3.55;
    const step = 10; // meters per nav quad along city corridor

    const positions: number[] = [];
    const pushQuad = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      d: [number, number, number],
    ) => {
      // Two CCW upward-facing triangles
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    };

    const sampleAt = (dist: number) => {
      const u = ((dist / len) % 1 + 1) % 1;
      return track.samples[Math.floor(u * n) % n];
    };

    const pt = (s: TrackDef['samples'][number], lat: number): [number, number, number] => {
      const y = sampleBankedRoadY(s, Math.sign(lat) * hw) + 0.16;
      return [s.x + s.nx * lat, y, s.z + s.nz * lat];
    };

    let idx = 0;
    let prevDist = cityMin;
    for (let d = cityMin + step; d <= cityMax; d += step) {
      const s0 = sampleAt(prevDist);
      const s1 = sampleAt(d);

      // Right sidewalk quad
      pushQuad(pt(s0, innerLat), pt(s1, innerLat), pt(s1, outerLat), pt(s0, outerLat));
      // Left sidewalk quad
      pushQuad(pt(s0, -outerLat), pt(s1, -outerLat), pt(s1, -innerLat), pt(s0, -innerLat));

      // Crosswalk bridge every 7 segments (~70m) sharing exact edge vertices with both sidewalks
      if (idx % 7 === 3) {
        const cwA = pt(s0, -innerLat);
        const cwB = pt(s1, -innerLat);
        const cwC = pt(s1, innerLat);
        const cwD = pt(s0, innerLat);
        pushQuad(cwA, cwB, cwC, cwD);

        const midD = (prevDist + d) * 0.5;
        const sm = sampleAt(midD);
        this.crosswalks.push({
          sampleDist: midD,
          x: sm.x,
          y: sampleBankedRoadY(sm, 0) + 0.08,
          z: sm.z,
          nx: sm.nx,
          nz: sm.nz,
          hw,
        });
      }

      prevDist = d;
      idx++;
    }

    if (positions.length >= 9) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      try {
        const zone = Pathfinding.createZone(geo, 0.35);
        this.pathfinding.setZoneData(NAV_ZONE, zone);
        const mid = sampleAt((cityMin + cityMax) * 0.5);
        this._probeTmp.set(mid.x + mid.nx * (innerLat + 0.5), sampleBankedRoadY(mid, hw) + 0.16, mid.z + mid.nz * (innerLat + 0.5));
        const g = this.pathfinding.getGroup(NAV_ZONE, this._probeTmp);
        this.groupId = Number.isFinite(g) && g >= 0 ? g : 0;
        this.ready = true;
      } catch {
        this.ready = false;
      } finally {
        geo.dispose();
      }
    }
  }

  public isReady(): boolean {
    return this.ready;
  }

  /** Find a real A* + funnel path across the sidewalk/crosswalk NavMesh */
  public findPath(
    sx: number,
    sy: number,
    sz: number,
    tx: number,
    ty: number,
    tz: number,
  ): THREE.Vector3[] {
    if (!this.ready) return [];
    this._startTmp.set(sx, sy, sz);
    this._endTmp.set(tx, ty, tz);
    try {
      const gStart = this.pathfinding.getGroup(NAV_ZONE, this._startTmp);
      const useGroup = Number.isFinite(gStart) && gStart >= 0 ? gStart : this.groupId;
      const raw = this.pathfinding.findPath(this._startTmp, this._endTmp, NAV_ZONE, useGroup);
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  /** Pick a random reachable sidewalk/crosswalk node within `range` meters */
  public pickRandomPoint(fx: number, fy: number, fz: number, range = 55): THREE.Vector3 | null {
    if (!this.ready) return null;
    this._probeTmp.set(fx, fy, fz);
    try {
      const g = this.pathfinding.getGroup(NAV_ZONE, this._probeTmp);
      const useGroup = Number.isFinite(g) && g >= 0 ? g : this.groupId;
      const raw = this.pathfinding.getRandomNode(NAV_ZONE, useGroup, this._probeTmp, range) as unknown;
      if (raw instanceof THREE.Vector3) {
        return raw.lengthSq() > 1e-6 ? raw.clone() : null;
      }
      const centroid = (raw as { centroid?: THREE.Vector3 } | null)?.centroid;
      return centroid instanceof THREE.Vector3 ? centroid.clone() : null;
    } catch {
      return null;
    }
  }

  /** Check whether a world position sits on or immediately adjacent to a road crosswalk */
  public findNearestCrosswalk(x: number, z: number, maxDist = 7.5): CrosswalkSpan | null {
    let best: CrosswalkSpan | null = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < this.crosswalks.length; i++) {
      const cw = this.crosswalks[i];
      const dx = x - cw.x;
      const dz = z - cw.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = cw;
      }
    }
    return best;
  }
}

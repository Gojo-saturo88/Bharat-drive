import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import type { HumanRigFamily, NpcAiState } from './npcAi.ts';

export type CharacterAnimState =
  | 'idle'
  | 'look_around'
  | 'walk_start'
  | 'walk'
  | 'stroll'
  | 'walk_stop'
  | 'run'
  | 'turn_left'
  | 'turn_right'
  | 'sit_enter'
  | 'sit_idle'
  | 'sit_exit'
  | 'talk'
  | 'listen'
  | 'phone_talk'
  | 'phone_text'
  | 'wave'
  | 'vehicle_enter'
  | 'vehicle_exit';

/** Exact calibrated ground speeds from Rocketbox index.json (m/s) to prevent foot sliding */
export const GAIT_BASE_SPEEDS = {
  rocketbox: {
    male: { walk: 1.012, stroll: 0.693, walk_start: 0.628, walk_stop: 0.696, run: 2.25 },
    female: { walk: 1.214, stroll: 0.926, walk_start: 0.823, walk_stop: 0.381, run: 2.45 },
  },
  mixamo: {
    male: { walk: 1.42, stroll: 0.95, walk_start: 0.9, walk_stop: 0.7, run: 3.4 },
    female: { walk: 1.38, stroll: 0.92, walk_start: 0.88, walk_stop: 0.68, run: 3.25 },
  },
  vrm: {
    male: { walk: 1.4, stroll: 0.95, walk_start: 0.9, walk_stop: 0.7, run: 3.3 },
    female: { walk: 1.35, stroll: 0.92, walk_start: 0.85, walk_stop: 0.68, run: 3.2 },
  },
} as const;

export function stripRigBonePrefix(name: string): string {
  return name.replace(/^mixamorig[:_]?/i, '').replace(/^armature[:_|/]?/i, '');
}

export function collectRigBoneMap(root: THREE.Object3D): Map<string, THREE.Bone> {
  const map = new Map<string, THREE.Bone>();
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone || obj.type === 'Bone') {
      map.set(obj.name, obj as THREE.Bone);
      map.set(stripRigBonePrefix(obj.name), obj as THREE.Bone);
    }
  });
  return map;
}

export function collectBoneRestQuats(root: THREE.Object3D): Map<string, THREE.Quaternion> {
  const map = new Map<string, THREE.Quaternion>();
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone || obj.type === 'Bone') {
      map.set(stripRigBonePrefix(obj.name), obj.quaternion.clone());
    }
  });
  return map;
}

/**
 * Sanitize a Rocketbox clip for in-place playback:
 * - Removes `.scale` tracks (prevents telescoping limbs)
 * - Locks horizontal root motion (`x, z`) on `Bip01 Pelvis.position` while retaining natural vertical bob (`y`)
 * - Damps pelvis yaw rotation on turn clips so AI heading smoothly drives world rotation without snap-back
 * - Enforces quaternion hemisphere continuity (`prev.dot(curr) < 0 => negate`) to eliminate 360° flips
 */
export function sanitizeRocketboxClip(
  src: THREE.AnimationClip,
  lockHorizontal: boolean,
  isTurnClip = false,
): THREE.AnimationClip {
  const outTracks: THREE.KeyframeTrack[] = [];

  for (const track of src.tracks) {
    if (track.name.endsWith('.scale')) continue;

    if (/Bip01 Pelvis\.position$/i.test(track.name) && lockHorizontal && track instanceof THREE.VectorKeyframeTrack) {
      const vals = track.values;
      const baseX = vals.length >= 3 ? vals[0] : 0;
      const baseZ = vals.length >= 3 ? vals[2] : 0;
      const outVals = new Float32Array(vals.length);
      for (let i = 0; i < vals.length; i += 3) {
        outVals[i] = baseX;
        outVals[i + 1] = vals[i + 1];
        outVals[i + 2] = baseZ;
      }
      outTracks.push(new THREE.VectorKeyframeTrack(track.name, track.times.slice(), outVals));
      continue;
    }

    if (track instanceof THREE.QuaternionKeyframeTrack) {
      const vals = track.values;
      const outVals = new Float32Array(vals.length);
      const isPelvisTurn = isTurnClip && /Bip01 Pelvis\.quaternion$/i.test(track.name);
      const q0 = new THREE.Quaternion(vals[0], vals[1], vals[2], vals[3]).normalize();
      const qCur = new THREE.Quaternion();
      let prevX = 0;
      let prevY = 0;
      let prevZ = 0;
      let prevW = 1;

      for (let i = 0; i < vals.length; i += 4) {
        qCur.set(vals[i], vals[i + 1], vals[i + 2], vals[i + 3]).normalize();
        if (isPelvisTurn) {
          // Retain subtle 30% hip anticipation while world yaw completes the turn
          qCur.slerp(q0, 0.7).normalize();
        }
        // Hemisphere continuity check prevents slerp flipping the long way around
        if (i > 0 && prevX * qCur.x + prevY * qCur.y + prevZ * qCur.z + prevW * qCur.w < 0) {
          qCur.set(-qCur.x, -qCur.y, -qCur.z, -qCur.w);
        }
        outVals[i] = prevX = qCur.x;
        outVals[i + 1] = prevY = qCur.y;
        outVals[i + 2] = prevZ = qCur.z;
        outVals[i + 3] = prevW = qCur.w;
      }
      outTracks.push(new THREE.QuaternionKeyframeTrack(track.name, track.times.slice(), outVals));
      continue;
    }

    outTracks.push(track.clone());
  }

  return new THREE.AnimationClip(src.name, src.duration, outTracks);
}

/**
 * Retarget a Mixamo donor clip onto RPM (unprefixed meters), Michelle (Blender +90/-90),
 * or VRM normalized humanoid bone map using local-space quaternion deltas:
 *   qOut = qTgtBind * (qSrcBind^-1 * qSrcFrame)
 * Enforces quaternion hemisphere continuity to prevent flipping/snapping.
 */
export function retargetAnimationClip(
  srcClip: THREE.AnimationClip,
  srcRest: Map<string, THREE.Quaternion>,
  targetBoneMap: Map<string, THREE.Bone>,
  scaleHipVertical: number,
  clipName: string,
): THREE.AnimationClip | null {
  const outTracks: THREE.KeyframeTrack[] = [];
  const qSrcRestInv = new THREE.Quaternion();
  const qFrame = new THREE.Quaternion();
  const qDelta = new THREE.Quaternion();
  const qOut = new THREE.Quaternion();

  for (const track of srcClip.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx === -1) continue;
    const rawBoneName = track.name.slice(0, dotIdx);
    const prop = track.name.slice(dotIdx + 1);
    const key = stripRigBonePrefix(rawBoneName);
    const tgtBone = targetBoneMap.get(key);
    if (!tgtBone) continue;

    if (prop === 'quaternion' && track instanceof THREE.QuaternionKeyframeTrack) {
      const srcQ = srcRest.get(key);
      if (!srcQ) continue;
      qSrcRestInv.copy(srcQ).invert();
      const tgtRest = tgtBone.quaternion;
      const srcVals = track.values;
      const outVals = new Float32Array(srcVals.length);

      let prevX = 0;
      let prevY = 0;
      let prevZ = 0;
      let prevW = 1;

      for (let i = 0; i < srcVals.length; i += 4) {
        qFrame.set(srcVals[i], srcVals[i + 1], srcVals[i + 2], srcVals[i + 3]).normalize();
        qDelta.multiplyQuaternions(qSrcRestInv, qFrame);
        qOut.multiplyQuaternions(tgtRest, qDelta).normalize();

        if (i > 0 && prevX * qOut.x + prevY * qOut.y + prevZ * qOut.z + prevW * qOut.w < 0) {
          qOut.set(-qOut.x, -qOut.y, -qOut.z, -qOut.w);
        }
        outVals[i] = prevX = qOut.x;
        outVals[i + 1] = prevY = qOut.y;
        outVals[i + 2] = prevZ = qOut.z;
        outVals[i + 3] = prevW = qOut.w;
      }
      outTracks.push(new THREE.QuaternionKeyframeTrack(`${tgtBone.name}.quaternion`, track.times.slice(), outVals));
    } else if (prop === 'position' && key === 'Hips' && scaleHipVertical > 0 && track instanceof THREE.VectorKeyframeTrack) {
      const vals = track.values;
      const baseY = vals.length >= 2 ? vals[1] : 0;
      const tgtBase = tgtBone.position;
      const outVals = new Float32Array(vals.length);
      for (let i = 0; i < vals.length; i += 3) {
        outVals[i] = tgtBase.x;
        outVals[i + 1] = tgtBase.y + (vals[i + 1] - baseY) * scaleHipVertical;
        outVals[i + 2] = tgtBase.z;
      }
      outTracks.push(new THREE.VectorKeyframeTrack(`${tgtBone.name}.position`, track.times.slice(), outVals));
    }
  }

  if (outTracks.length === 0) return null;
  return new THREE.AnimationClip(clipName, srcClip.duration, outTracks);
}

export interface CharacterControllerOptions {
  root: THREE.Object3D;
  outerGroup: THREE.Group;
  rigFamily: HumanRigFamily;
  gender: 'male' | 'female';
  baseModelY: number;
  vrmRef: VRM | null;
  seed: number;
  clips: Partial<Record<CharacterAnimState, THREE.AnimationClip | null>>;
  phoneMesh: THREE.Mesh | null;
}

const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpWorld = new THREE.Vector3();
const _tmpLocal = new THREE.Vector3();

function damp(curr: number, target: number, lambda: number, dt: number): number {
  return curr + (target - curr) * (1 - Math.exp(-lambda * dt));
}

/**
 * Unified non-snapping AnimationMixer controller:
 * - Calibrated foot-slide-free playback `timeScale` matched to movement speed
 * - Smooth `sit_enter -> sit_idle -> sit_exit` and `walk_start -> walk -> walk_stop` transition chains
 * - Dedicated `vehicle_enter` / `vehicle_exit` crouch-and-step sequences
 * - Rig-family-aware bone overlays (`Bip01` local X yaw vs Mixamo/VRM local Y yaw)
 */
export class CharacterAnimationController {
  private mixer: THREE.AnimationMixer;
  private actions: Partial<Record<CharacterAnimState, THREE.AnimationAction>> = {};
  private root: THREE.Object3D;
  private outerGroup: THREE.Group;
  private rigFamily: HumanRigFamily;
  private gender: 'male' | 'female';
  private baseModelY: number;
  private vrmRef: VRM | null;
  private seed: number;
  private phoneMesh: THREE.Mesh | null;

  private boneHead: THREE.Object3D | null;
  private boneNeck: THREE.Object3D | null;
  private boneSpine: THREE.Object3D | null;
  private boneRightArm: THREE.Object3D | null;
  private boneRightForeArm: THREE.Object3D | null;
  private boneLeftArm: THREE.Object3D | null;
  private boneLeftUpLeg: THREE.Object3D | null;
  private boneRightUpLeg: THREE.Object3D | null;
  private boneLeftLeg: THREE.Object3D | null;
  private boneRightLeg: THREE.Object3D | null;

  private currentState: CharacterAnimState = 'idle';
  private desiredState: CharacterAnimState = 'idle';
  private oneShotTimer = 0;
  private smoothTimeScale = 1;
  private smoothSitDrop = 0;
  private smoothLean = 0;
  private smoothLookYaw = 0;
  private smoothMoveSpeed = 0;
  private lookTarget: THREE.Vector3 | null = null;
  private lookWeight = 0;
  private wasMoving = false;
  private wasSitting = false;
  private vehicleSeq: 'enter' | 'exit' | null = null;
  private vehicleSeqTimer = 0;
  private vehicleSeqDur = 0.7;

  constructor(opts: CharacterControllerOptions) {
    this.root = opts.root;
    this.outerGroup = opts.outerGroup;
    this.rigFamily = opts.rigFamily;
    this.gender = opts.gender;
    this.baseModelY = opts.baseModelY;
    this.vrmRef = opts.vrmRef;
    this.seed = opts.seed;
    this.phoneMesh = opts.phoneMesh;

    const bones = collectRigBoneMap(opts.root);
    this.boneHead =
      opts.vrmRef?.humanoid?.getNormalizedBoneNode('head') ?? bones.get('Bip01 Head') ?? bones.get('Head') ?? null;
    this.boneNeck =
      opts.vrmRef?.humanoid?.getNormalizedBoneNode('neck') ?? bones.get('Bip01 Neck') ?? bones.get('Neck') ?? null;
    this.boneSpine =
      opts.vrmRef?.humanoid?.getNormalizedBoneNode('spine') ??
      bones.get('Bip01 Spine1') ??
      bones.get('Spine1') ??
      bones.get('Spine') ??
      null;
    this.boneRightArm =
      opts.vrmRef?.humanoid?.getNormalizedBoneNode('rightUpperArm') ??
      bones.get('Bip01 R UpperArm') ??
      bones.get('RightArm') ??
      null;
    this.boneRightForeArm =
      opts.vrmRef?.humanoid?.getNormalizedBoneNode('rightLowerArm') ??
      bones.get('Bip01 R Forearm') ??
      bones.get('RightForeArm') ??
      null;
    this.boneLeftArm =
      opts.vrmRef?.humanoid?.getNormalizedBoneNode('leftUpperArm') ??
      bones.get('Bip01 L UpperArm') ??
      bones.get('LeftArm') ??
      null;
    this.boneLeftUpLeg = bones.get('LeftUpLeg') ?? null;
    this.boneRightUpLeg = bones.get('RightUpLeg') ?? null;
    this.boneLeftLeg = bones.get('LeftLeg') ?? null;
    this.boneRightLeg = bones.get('RightLeg') ?? null;

    this.mixer = new THREE.AnimationMixer(opts.root);

    const loopFlags: Partial<Record<CharacterAnimState, boolean>> = {
      walk_start: false,
      walk_stop: false,
      sit_enter: false,
      sit_exit: false,
      wave: false,
      turn_left: false,
      turn_right: false,
      vehicle_enter: false,
      vehicle_exit: false,
    };

    for (const [k, clip] of Object.entries(opts.clips) as Array<[CharacterAnimState, THREE.AnimationClip | null | undefined]>) {
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      const isLoop = loopFlags[k] ?? true;
      action.enabled = true;
      action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
      if (!isLoop) action.clampWhenFinished = true;
      action.setEffectiveWeight(0);
      action.play();
      this.actions[k] = action;
    }

    const startState: CharacterAnimState = this.actions.idle ? 'idle' : this.actions.walk ? 'walk' : 'idle';
    this.currentState = startState;
    if (this.actions[startState]) {
      this.actions[startState]!.setEffectiveWeight(1);
    }
  }

  public getState(): CharacterAnimState {
    return this.currentState;
  }

  public triggerVehicleTransition(mode: 'enter' | 'exit', durationSec = 0.72): void {
    this.vehicleSeq = mode;
    this.vehicleSeqDur = Math.max(0.35, durationSec);
    this.vehicleSeqTimer = this.vehicleSeqDur;
    const target: CharacterAnimState =
      mode === 'enter'
        ? this.actions.sit_enter
          ? 'sit_enter'
          : 'vehicle_enter'
        : this.actions.sit_exit
          ? 'sit_exit'
          : 'vehicle_exit';
    this.crossfadeTo(target, 0.14);
  }

  public setLookTarget(worldPos: THREE.Vector3 | null, amount: number): void {
    this.lookTarget = worldPos;
    this.lookWeight = amount;
  }

  public setAiState(aiState: NpcAiState, moveSpeed: number, turnRateRad = 0): void {
    this.smoothMoveSpeed = moveSpeed;

    if (this.phoneMesh) {
      this.phoneMesh.visible = aiState === 'PHONE';
    }

    if (this.vehicleSeq) return;

    const isMoving = moveSpeed > 0.2;
    let next: CharacterAnimState = 'idle';

    if (
      aiState === 'AVOID_OBSTACLE' ||
      aiState === 'AVOIDING' ||
      aiState === 'RUN' ||
      aiState === 'RUNNING' ||
      moveSpeed > 2.35
    ) {
      next = this.actions.run ? 'run' : 'walk';
    } else if (aiState === 'REACTING') {
      next = this.actions.look_around ? 'look_around' : this.actions.wave ? 'wave' : 'idle';
    } else if ((aiState === 'TURN' || (Math.abs(turnRateRad) > 0.65 && moveSpeed < 1.0)) && (this.actions.turn_left || this.actions.turn_right)) {
      next = turnRateRad >= 0 ? (this.actions.turn_left ? 'turn_left' : 'walk') : (this.actions.turn_right ? 'turn_right' : 'walk');
    } else if (aiState === 'WALK' || aiState === 'WALKING' || aiState === 'CROSSING' || aiState === 'GO_HOME' || isMoving) {
      if (!this.wasMoving && this.actions.walk_start && moveSpeed < 1.6) {
        next = 'walk_start';
        this.oneShotTimer = 0.55;
      } else {
        next = moveSpeed < 1.0 && this.actions.stroll ? 'stroll' : 'walk';
      }
    } else if (aiState === 'SIT' || aiState === 'SITTING') {
      if (!this.wasSitting && this.actions.sit_enter) {
        next = 'sit_enter';
        this.oneShotTimer = 0.95;
      } else {
        next = this.actions.sit_idle ? 'sit_idle' : 'idle';
      }
    } else if (this.wasSitting && this.actions.sit_exit) {
      next = 'sit_exit';
      this.oneShotTimer = 0.85;
    } else if (this.wasMoving && this.actions.walk_stop) {
      next = 'walk_stop';
      this.oneShotTimer = 0.55;
    } else if (aiState === 'PHONE') {
      next = this.seed % 2 === 0 && this.actions.phone_text ? 'phone_text' : this.actions.phone_talk ? 'phone_talk' : 'idle';
    } else if (aiState === 'TALK' || aiState === 'TALKING') {
      next = this.actions.talk ? 'talk' : 'idle';
    } else if (aiState === 'SHOP') {
      next = this.actions.listen ? 'listen' : this.actions.talk ? 'talk' : 'idle';
    } else if (aiState === 'WAIT' || aiState === 'WAITING') {
      next = this.actions.look_around ? 'look_around' : 'idle';
    } else {
      next = 'idle';
    }

    this.wasMoving = isMoving;
    this.wasSitting = aiState === 'SIT' || aiState === 'SITTING';
    this.desiredState = next;
  }

  private crossfadeTo(nextSlot: CharacterAnimState, fadeDur = 0.28): void {
    const resolved = this.actions[nextSlot]
      ? nextSlot
      : nextSlot === 'sit_idle' || nextSlot === 'sit_enter' || nextSlot === 'sit_exit' || nextSlot === 'vehicle_enter' || nextSlot === 'vehicle_exit'
        ? 'idle'
        : nextSlot === 'run'
          ? 'walk'
          : 'idle';

    const nextAct = this.actions[resolved];
    if (!nextAct || resolved === this.currentState) return;

    const prevAct = this.actions[this.currentState];
    nextAct.reset().setEffectiveWeight(1).play();
    if (prevAct && prevAct !== nextAct) {
      // warp=false avoids sudden speed warping/snapping between clips of very different durations
      prevAct.crossFadeTo(nextAct, fadeDur, false);
    }
    this.currentState = resolved;
  }

  private applyOverlayQuat(obj: THREE.Object3D | null, rx: number, ry: number, rz: number, amount = 1): void {
    if (!obj || amount <= 0.001) return;
    _euler.set(rx * amount, ry * amount, rz * amount);
    _q1.setFromEuler(_euler);
    _q2.copy(obj.quaternion).multiply(_q1);
    obj.quaternion.copy(_q2);
  }

  public update(dt: number, timeSec: number, animateBones = true): void {
    if (!animateBones) return;
    const clampedDt = Math.min(0.08, Math.max(0.001, dt));

    // Handle active timed vehicle enter / exit choreography
    if (this.vehicleSeq) {
      this.vehicleSeqTimer = Math.max(0, this.vehicleSeqTimer - clampedDt);
      if (this.vehicleSeqTimer <= 0) {
        this.vehicleSeq = null;
        this.desiredState = 'idle';
      }
    } else if (this.oneShotTimer > 0) {
      this.oneShotTimer = Math.max(0, this.oneShotTimer - clampedDt);
      if (this.oneShotTimer <= 0) {
        if (this.currentState === 'walk_start') {
          this.desiredState = this.smoothMoveSpeed > 0.2 ? 'walk' : 'idle';
        } else if (this.currentState === 'sit_enter') {
          this.desiredState = 'sit_idle';
        } else if (this.currentState === 'walk_stop' || this.currentState === 'sit_exit') {
          this.desiredState = 'idle';
        }
      }
    }

    // Choose smooth crossfade duration based on transition urgency
    const urgent = this.desiredState === 'run' || this.desiredState === 'turn_left' || this.desiredState === 'turn_right';
    const fadeDur = urgent ? 0.17 : this.desiredState === 'sit_idle' ? 0.34 : 0.26;
    if (this.desiredState !== this.currentState) {
      this.crossfadeTo(this.desiredState, fadeDur);
    }

    // Calibrated foot-slide-free playback timeScale with exponential damping
    const speeds = GAIT_BASE_SPEEDS[this.rigFamily][this.gender];
    let targetTimeScale = 1.0;
    if (this.currentState === 'run') {
      targetTimeScale = THREE.MathUtils.clamp(this.smoothMoveSpeed / speeds.run, 0.78, 1.55);
    } else if (this.currentState === 'walk') {
      targetTimeScale = THREE.MathUtils.clamp(this.smoothMoveSpeed / speeds.walk, 0.65, 2.2);
    } else if (this.currentState === 'stroll') {
      targetTimeScale = THREE.MathUtils.clamp(this.smoothMoveSpeed / speeds.stroll, 0.68, 1.48);
    } else if (this.currentState === 'turn_left' || this.currentState === 'turn_right') {
      targetTimeScale = 1.25;
    } else if (this.currentState === 'sit_enter' || this.currentState === 'sit_exit') {
      targetTimeScale = this.vehicleSeq ? 2.4 : 1.15;
    } else if (this.currentState === 'idle') {
      targetTimeScale = 0.92 + (this.seed % 11) * 0.015;
    }

    this.smoothTimeScale = damp(this.smoothTimeScale, targetTimeScale, 9.5, clampedDt);
    const activeAct = this.actions[this.currentState];
    if (activeAct) activeAct.timeScale = this.smoothTimeScale;

    this.mixer.update(clampedDt);
    if (this.vrmRef) this.vrmRef.update(clampedDt);

    const isRocketbox = this.rigFamily === 'rocketbox';

    // Smooth vertical hip drop for seated states & vehicle entry/exit crouch
    let targetSitDrop = 0;
    if (this.vehicleSeq === 'enter') {
      const prog = 1 - this.vehicleSeqTimer / this.vehicleSeqDur;
      targetSitDrop = -0.36 * prog;
    } else if (this.vehicleSeq === 'exit') {
      const prog = this.vehicleSeqTimer / this.vehicleSeqDur;
      targetSitDrop = -0.36 * prog;
    } else if (this.currentState === 'sit_idle' || this.currentState === 'sit_enter') {
      targetSitDrop = isRocketbox ? -0.18 : -0.34;
    }
    this.smoothSitDrop = damp(this.smoothSitDrop, targetSitDrop, 6.5, clampedDt);
    this.root.position.y = this.baseModelY + this.smoothSitDrop;

    // Smooth forward spine lean during fast running/dodging on Rocketbox rigs
    const targetLean = isRocketbox && this.smoothMoveSpeed > 2.35 ? 1.0 : 0.0;
    this.smoothLean = damp(this.smoothLean, targetLean, 7.0, clampedDt);
    if (this.smoothLean > 0.01) {
      this.applyOverlayQuat(this.boneSpine, 0, 0, -0.18, this.smoothLean);
    }

    // Procedural fallback poses ONLY when rig lacks native clips (Mixamo/VRM)
    if (!isRocketbox) {
      if (this.currentState === 'sit_idle' || this.vehicleSeq) {
        const amt = this.vehicleSeq ? 0.65 : 1.0;
        this.applyOverlayQuat(this.boneLeftUpLeg, -1.22, 0, 0, amt);
        this.applyOverlayQuat(this.boneRightUpLeg, -1.22, 0, 0, amt);
        this.applyOverlayQuat(this.boneLeftLeg, 1.28, 0, 0, amt);
        this.applyOverlayQuat(this.boneRightLeg, 1.28, 0, 0, amt);
      } else if (this.currentState === 'phone_talk' || this.currentState === 'phone_text') {
        this.applyOverlayQuat(this.boneRightArm, -0.82, -0.25, -0.1, 1);
        this.applyOverlayQuat(this.boneRightForeArm, -1.05, 0.2, 0, 1);
        this.applyOverlayQuat(this.boneNeck, 0.26, 0, 0, 1);
      } else if (this.currentState === 'listen') {
        const sway = Math.sin(timeSec * 1.9 + this.seed) * 0.12;
        this.applyOverlayQuat(this.boneRightArm, -0.58 + sway, -0.15, -0.1, 0.75);
      } else if (this.currentState === 'talk') {
        const g = Math.sin(timeSec * 3.2 + this.seed * 0.7) * 0.19;
        this.applyOverlayQuat(this.boneRightArm, -0.45 + g * 0.5, 0, -0.12, 0.7);
        this.applyOverlayQuat(this.boneLeftArm, -0.35 - g * 0.4, 0, 0.12, 0.6);
      } else if (this.currentState === 'look_around') {
        const yaw = Math.sin(timeSec * 1.1 + this.seed) * 0.34;
        this.applyOverlayQuat(this.boneHead, 0, yaw, 0, 0.7);
      }
    }

    // Rig-aware smooth Neck/Head look-at toward nearby player
    if (this.lookTarget && this.lookWeight > 0.01 && this.boneHead) {
      this.outerGroup.getWorldPosition(_tmpWorld);
      _tmpLocal.copy(this.lookTarget).sub(_tmpWorld);
      const worldAngle = Math.atan2(_tmpLocal.x, _tmpLocal.z);
      let relYaw = worldAngle - this.outerGroup.rotation.y;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      relYaw = THREE.MathUtils.clamp(relYaw, -0.78, 0.78) * this.lookWeight;
      this.smoothLookYaw = damp(this.smoothLookYaw, relYaw, 6.2, clampedDt);
    } else {
      this.smoothLookYaw = damp(this.smoothLookYaw, 0, 5.2, clampedDt);
    }

    if (Math.abs(this.smoothLookYaw) > 0.006) {
      if (isRocketbox) {
        // 3ds Max Biped head axis rotates around local X for horizontal yaw
        this.applyOverlayQuat(this.boneNeck, this.smoothLookYaw * 0.35, 0, 0, 1);
        this.applyOverlayQuat(this.boneHead, this.smoothLookYaw * 0.55, 0, 0, 1);
      } else {
        this.applyOverlayQuat(this.boneNeck, 0, this.smoothLookYaw * 0.4, 0, 1);
        this.applyOverlayQuat(this.boneHead, 0, this.smoothLookYaw * 0.6, 0, 1);
      }
    }
  }

  public dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}

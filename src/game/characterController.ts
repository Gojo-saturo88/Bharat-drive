import * as THREE from 'three';

/** Separate input contract strictly for third-person on-foot control (never shared with vehicle controls). */
export interface OnFootInput {
  /** Camera-relative strafe input: -1 (left) to +1 (right). */
  moveX: number;
  /** Camera-relative forward/back input: -1 (back) to +1 (forward). */
  moveZ: number;
  /** Sprint modifier (Shift on desktop, Run toggle on mobile). */
  run: boolean;
  /** Jump held/pressed state (Space on desktop, JUMP button on mobile). */
  jump: boolean;
}

export interface OnFootTouchInput {
  moveX: number;
  moveZ: number;
  run: boolean;
  jump: boolean;
}

export interface CharacterControllerConfig {
  walkSpeed: number;
  runSpeed: number;
  groundAccel: number;
  groundDecel: number;
  airAccel: number;
  airDecel: number;
  turnRate: number;
  gravity: number;
  jumpSpeed: number;
  coyoteTimeSec: number;
  jumpBufferSec: number;
  camDistWalk: number;
  camDistRun: number;
  camTargetHeight: number;
  camMinPitch: number;
  camMaxPitch: number;
  camDefaultPitch: number;
  camFovWalk: number;
  camFovRun: number;
  camFollowDamping: number;
  camAutoAlignRate: number;
}

export const DEFAULT_CHARACTER_CONFIG: CharacterControllerConfig = {
  walkSpeed: 5.2,
  runSpeed: 10.2,
  groundAccel: 14.0,
  groundDecel: 16.0,
  airAccel: 5.5,
  airDecel: 2.2,
  turnRate: 12.0,
  gravity: 22.0,
  jumpSpeed: 8.4,
  coyoteTimeSec: 0.12,
  jumpBufferSec: 0.12,
  camDistWalk: 5.6,
  camDistRun: 6.3,
  camTargetHeight: 1.48,
  camMinPitch: 0.12,
  camMaxPitch: 0.92,
  camDefaultPitch: 0.30,
  camFovWalk: 54,
  camFovRun: 60,
  camFollowDamping: 10.5,
  camAutoAlignRate: 1.65,
};

export function wrapAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export interface CharacterStepResult {
  vx: number;
  vz: number;
  heading: number;
  speed: number;
  moveMag: number;
  triggerJump: boolean;
}

/**
 * Pure Three.js third-person on-foot character & spring-arm camera controller.
 * Adopts floating-capsule movement feel, coyote-time/jump-buffer responsiveness,
 * camera-relative directional steering, and damped orbit-with-auto-align follow camera
 * without depending on React Three Fiber or Rapier.
 */
export class ThirdPersonCharacterController {
  public readonly cfg: CharacterControllerConfig;

  public vx = 0;
  public vz = 0;
  public vy = 0;
  public heading = 0;
  public speed = 0;
  public grounded = true;

  public camYaw = 0;
  public camPitch: number;
  public userLookTimer = 0;

  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private prevJumpHeld = false;
  private camInitialized = false;
  private lastCamFov = 54;

  // Reusable scratch vectors to guarantee zero per-frame heap allocations
  private readonly _camGoal = new THREE.Vector3();
  private readonly _camLook = new THREE.Vector3();

  constructor(config: Partial<CharacterControllerConfig> = {}) {
    this.cfg = { ...DEFAULT_CHARACTER_CONFIG, ...config };
    this.camPitch = this.cfg.camDefaultPitch;
    this.lastCamFov = this.cfg.camFovWalk;
  }

  /** Reset movement, jump timers, and camera alignment (e.g. stepping out of a vehicle). */
  public reset(heading: number, alignCamera = true): void {
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.speed = 0;
    this.heading = wrapAngleRad(heading);
    this.grounded = true;
    this.coyoteTimer = this.cfg.coyoteTimeSec;
    this.jumpBufferTimer = 0;
    this.prevJumpHeld = false;
    if (alignCamera) {
      this.camYaw = this.heading;
      this.camPitch = this.cfg.camDefaultPitch;
      this.userLookTimer = 0;
      this.camInitialized = false;
    }
  }

  /** Add mouse or touch drag look delta in pixels. */
  public addLookDelta(dxPx: number, dyPx: number): void {
    this.camYaw = wrapAngleRad(this.camYaw - dxPx * 0.0075);
    this.camPitch = THREE.MathUtils.clamp(
      this.camPitch + dyPx * 0.0058,
      this.cfg.camMinPitch,
      this.cfg.camMaxPitch,
    );
    this.userLookTimer = 2.6;
  }

  /**
   * Compute smooth camera-relative horizontal velocity, shortest-angle character yaw,
   * coyote-time + jump-buffer trigger, and optional gentle auto-align behind motion.
   */
  public stepMovement(input: OnFootInput, dt: number): CharacterStepResult {
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));

    // Clamp diagonal analog/keyboard input to unit circle so diagonal isn't faster
    let inX = Number.isFinite(input.moveX) ? input.moveX : 0;
    let inZ = Number.isFinite(input.moveZ) ? input.moveZ : 0;
    const rawMag = Math.hypot(inX, inZ);
    if (rawMag > 1) {
      inX /= rawMag;
      inZ /= rawMag;
    }
    const moveMag = Math.min(1, rawMag);

    // Camera-relative basis matching Three.js camera looking along (+sin(yaw), 0, +cos(yaw))
    const sinYaw = Math.sin(this.camYaw);
    const cosYaw = Math.cos(this.camYaw);
    // Screen-right = cross(camFwd, up) = (-cosYaw, 0, +sinYaw)
    const wishDirX = sinYaw * inZ + -cosYaw * inX;
    const wishDirZ = cosYaw * inZ + sinYaw * inX;

    const targetMaxSpeed = (input.run ? this.cfg.runSpeed : this.cfg.walkSpeed) * moveMag;
    const targetVx = wishDirX * targetMaxSpeed;
    const targetVz = wishDirZ * targetMaxSpeed;

    // Smooth acceleration / deceleration (distinct feel on ground vs airborne)
    const accelerating = moveMag > 0.04;
    const rate = this.grounded
      ? accelerating ? this.cfg.groundAccel : this.cfg.groundDecel
      : accelerating ? this.cfg.airAccel : this.cfg.airDecel;
    const alpha = 1 - Math.exp(-rate * safeDt);
    this.vx += (targetVx - this.vx) * alpha;
    this.vz += (targetVz - this.vz) * alpha;

    // Snap tiny residual drift to clean zero
    if (!accelerating && Math.hypot(this.vx, this.vz) < 0.03) {
      this.vx = 0;
      this.vz = 0;
    }

    this.speed = Math.hypot(this.vx, this.vz);

    // Shortest-angle character rotation toward active movement direction
    if (moveMag > 0.08) {
      const targetHeading = Math.atan2(wishDirX, wishDirZ);
      const diff = wrapAngleRad(targetHeading - this.heading);
      const turnAlpha = 1 - Math.exp(-this.cfg.turnRate * safeDt);
      this.heading = wrapAngleRad(this.heading + diff * turnAlpha);
    }

    // Gentle camera auto-align behind horizontal travel when user isn't orbiting manually
    if (this.userLookTimer > 0) {
      this.userLookTimer = Math.max(0, this.userLookTimer - safeDt);
    } else if (moveMag > 0.2 && Math.abs(inX) > 0.15 && inZ > 0.25) {
      const diff = wrapAngleRad(this.heading - this.camYaw);
      const alignAlpha = 1 - Math.exp(-this.cfg.camAutoAlignRate * Math.abs(inX) * safeDt);
      this.camYaw = wrapAngleRad(this.camYaw + diff * alignAlpha);
    }

    // Coyote time & jump input buffering (supports tap or held jump smoothly)
    if (this.grounded) {
      this.coyoteTimer = this.cfg.coyoteTimeSec;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - safeDt);
    }

    const jumpJustPressed = input.jump && !this.prevJumpHeld;
    this.prevJumpHeld = input.jump;
    if (jumpJustPressed) {
      this.jumpBufferTimer = this.cfg.jumpBufferSec;
    } else if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - safeDt);
    }

    let triggerJump = false;
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      triggerJump = true;
      this.jumpBufferTimer = 0;
      this.coyoteTimer = 0;
    }

    return {
      vx: this.vx,
      vz: this.vz,
      heading: this.heading,
      speed: this.speed,
      moveMag,
      triggerJump,
    };
  }

  /**
   * Integrate fallback vertical gravity, jumping, and ground landing when Jolt CharacterVirtual
   * is not yet active (e.g. during initial WASM compile).
   */
  public stepVerticalFallback(currentY: number, groundY: number, triggerJump: boolean, dt: number): number {
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));
    if (triggerJump) {
      this.vy = this.cfg.jumpSpeed;
      this.grounded = false;
      return currentY + this.vy * safeDt;
    }

    if (!this.grounded || currentY > groundY + 0.06) {
      this.vy -= this.cfg.gravity * safeDt;
      const nextY = currentY + this.vy * safeDt;
      if (nextY <= groundY) {
        this.vy = 0;
        this.grounded = true;
        return groundY;
      }
      this.grounded = false;
      return nextY;
    }

    // Smoothly step onto/off sidewalks & mild slopes while grounded
    this.vy = 0;
    this.grounded = true;
    return THREE.MathUtils.damp(currentY, groundY, 20, safeDt);
  }

  /** Sync grounded state from an authoritative physics backend (e.g. Jolt CharacterVirtual). */
  public syncExternalGrounded(grounded: boolean): void {
    this.grounded = grounded;
    if (grounded && this.vy < 0) {
      this.vy = 0;
    }
  }

  /**
   * Update third-person damped spring-arm camera with pitch clamping, subtle sprint widen & FOV,
   * and zero allocations.
   */
  public updateCamera(
    camera: THREE.PerspectiveCamera,
    px: number,
    py: number,
    pz: number,
    dt: number,
    shakeX = 0,
    shakeY = 0,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));
    const speedRatio = THREE.MathUtils.clamp((this.speed - this.cfg.walkSpeed * 0.85) / Math.max(0.1, this.cfg.runSpeed - this.cfg.walkSpeed * 0.85), 0, 1);
    const dist = THREE.MathUtils.lerp(this.cfg.camDistWalk, this.cfg.camDistRun, speedRatio);

    const cosP = Math.cos(this.camPitch);
    const sinP = Math.sin(this.camPitch);
    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);

    const targetY = py + this.cfg.camTargetHeight;
    this._camGoal.set(
      px - sinY * cosP * dist + shakeX,
      Math.max(py + 0.55, targetY + sinP * dist + shakeY),
      pz - cosY * cosP * dist,
    );
    // Look slightly ahead of the character along camera yaw for clear forward sightline
    this._camLook.set(
      px + sinY * 1.45,
      targetY,
      pz + cosY * 1.45,
    );

    if (!this.camInitialized) {
      camera.position.copy(this._camGoal);
      this.camInitialized = true;
    } else {
      const k = 1 - Math.exp(-this.cfg.camFollowDamping * safeDt);
      camera.position.lerp(this._camGoal, k);
    }
    camera.lookAt(this._camLook);

    const targetFov = THREE.MathUtils.lerp(this.cfg.camFovWalk, this.cfg.camFovRun, speedRatio);
    const nextFov = THREE.MathUtils.damp(camera.fov, targetFov, 7, safeDt);
    if (Math.abs(nextFov - this.lastCamFov) > 0.05) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
      this.lastCamFov = nextFov;
    }
  }
}

import * as THREE from 'three';
import { EYE_HEIGHT, PLAYER_RADIUS, type Collider, type Vec2 } from './hospital-layout';

export type MoveKey = 'forward' | 'back' | 'left' | 'right';
export type AutoWalkMode = 'off' | 'walk' | 'fast';

const KEY_BINDINGS: Record<string, MoveKey> = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};

const WALK_SPEED = 3.1;
const CROUCH_SPEED = 1.9;
const RUN_SPEED = 5.2;
/** Lowers the camera from EYE_HEIGHT (1.65m) down to waist level (~0.96m) when crouched. */
const CROUCH_DROP = 0.69;
/** Crisp FPS-style jump for laptops/computers (peaks at ~0.78m, well under the 3.4m ceiling). */
const JUMP_SPEED = 4.6;
const GRAVITY = 13.5;
const LOOK_SENSITIVITY = 0.0022;
const MAX_PITCH = 1.15;
const CENTER_NDC = new THREE.Vector2(0, 0);

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]') !== null;
}

/** Yaw and pitch that point a camera at `from` towards `target`. */
export function lookAngles(from: THREE.Vector3, target: THREE.Vector3): { yaw: number; pitch: number } {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(target.y - from.y, Math.hypot(dx, dz)) };
}

/** Pushes a circle out of any boxes it overlaps, which makes the player slide along walls. */
export function resolveCollisions(p: Vec2, colliders: readonly Collider[], radius = PLAYER_RADIUS): void {
  for (const c of colliders) {
    const nearestX = Math.min(Math.max(p.x, c.minX), c.maxX);
    const nearestZ = Math.min(Math.max(p.z, c.minZ), c.maxZ);
    const dx = p.x - nearestX;
    const dz = p.z - nearestZ;
    const distance = Math.hypot(dx, dz);
    if (distance >= radius) continue;
    if (distance > 1e-6) {
      p.x = nearestX + (dx / distance) * radius;
      p.z = nearestZ + (dz / distance) * radius;
      continue;
    }
    // Centre is inside the box: leave through the closest face.
    const exits = [p.x - c.minX, c.maxX - p.x, p.z - c.minZ, c.maxZ - p.z];
    const nearest = exits.indexOf(Math.min(...exits));
    if (nearest === 0) p.x = c.minX - radius;
    else if (nearest === 1) p.x = c.maxX + radius;
    else if (nearest === 2) p.z = c.minZ - radius;
    else p.z = c.maxZ + radius;
  }
}

interface FirstPersonOptions {
  /** Called on right-click (under crosshair when locked, or under cursor when unlocked). */
  onSelect: (ndc: THREE.Vector2) => void;
  /** Returns true when clicking the exterior glass entrance should trigger entering instead of look-lock. */
  onPrimaryClick?: (ndc: THREE.Vector2) => boolean;
  /** Fires whenever Valorant-style free-look mode toggles on/off. */
  onLookModeChange?: (active: boolean) => void;
}

/**
 * WASD/arrow movement + Valorant-style mouse look toggle:
 * - Left-click toggles FPS mouse-look ON (pointer hides, moving mouse turns camera) / OFF (cursor reappears).
 * - Right-click selects doctors, receptionist, or doors under the crosshair / cursor in real time.
 */
export class FirstPersonControls {
  readonly position: Vec2 = { x: 0, z: 0 };
  /** Current floor elevation in world meters (0 = Ground, smooth ramp on stairs, FIRST_FLOOR_Y = First). */
  floorY = 0;
  /** Hover/aim position in NDC: (0,0) center crosshair in look mode, cursor NDC when unlocked. */
  pointer: THREE.Vector2 | null = null;
  yaw = 0;
  pitch = 0;

  private enabled = true;
  private lookActive = false;
  private virtualLook = false;
  private lastClient: { x: number; y: number } | null = null;
  private touchLook: { id: number; x: number; y: number; travelled: number } | null = null;
  private joystick = { strafe: 0, forward: 0 };
  private autoWalk: AutoWalkMode = 'off';
  private lastRTapMs = 0;
  private readonly pressed = new Set<MoveKey>();
  private running = false;
  private crouching = false;
  private crouchBlend = 0;
  private readonly velocity = { x: 0, z: 0 };
  private jumpOffset = 0;
  private jumpVelocity = 0;
  private bob = 0;
  private readonly abort = new AbortController();

  constructor(private readonly element: HTMLElement, private readonly options: FirstPersonOptions) {
    const { signal } = this.abort;
    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('keyup', this.onKeyUp, { signal });
    window.addEventListener('blur', this.handleBlur, { signal });
    document.addEventListener('pointerlockchange', this.onPointerLockChange, { signal });
    document.addEventListener('pointerlockerror', this.onPointerLockError, { signal });
    window.addEventListener('mousemove', this.onMouseMove, { signal });
    element.addEventListener('mousedown', this.onMouseDown, { signal });
    element.addEventListener('touchstart', this.onTouchStart, { signal, passive: false });
    element.addEventListener('touchmove', this.onTouchMove, { signal, passive: false });
    element.addEventListener('touchend', this.onTouchEnd, { signal });
    element.addEventListener('touchcancel', this.onTouchEnd, { signal });
    element.addEventListener('contextmenu', this.onContextMenu, { signal });
    element.addEventListener('pointerleave', () => {
      if (!this.lookActive) this.pointer = null;
    }, { signal });
  }

  /** Analog virtual joystick input for phone screens (-1..1 strafe right, -1..1 forward). */
  setJoystick(strafe: number, forward: number): void {
    if (!this.canMove) {
      this.joystick.strafe = 0;
      this.joystick.forward = 0;
      return;
    }
    this.joystick.strafe = THREE.MathUtils.clamp(strafe, -1, 1);
    this.joystick.forward = THREE.MathUtils.clamp(forward, -1, 1);
    if (Math.abs(this.joystick.strafe) > 0.04 || Math.abs(this.joystick.forward) > 0.04) {
      this.autoWalk = 'off';
    }
  }

  /** Phone-only walk button: 'walk' moves forward at normal speed; 'fast' boosts speed to sprint. */
  setAutoWalk(mode: AutoWalkMode): void {
    if (!this.canMove) {
      this.autoWalk = 'off';
      return;
    }
    this.autoWalk = mode;
  }

  get isLookActive(): boolean {
    return this.lookActive;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.releaseAll();
      this.exitLookMode();
    }
  }

  exitLookMode(): void {
    this.virtualLook = false;
    this.lastClient = null;
    if (document.pointerLockElement === this.element) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore browser exit errors
      }
    }
    this.setLookActive(false);
  }

  /** True on touch/phone screens where mouse pointer-lock look mode must stay disabled. */
  private isPhoneLike(): boolean {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768 || window.matchMedia('(pointer: coarse)').matches;
  }

  enterLookMode(): void {
    if (!this.enabled || this.isPhoneLike()) return;
    if (typeof this.element.requestPointerLock === 'function') {
      try {
        const result = this.element.requestPointerLock() as unknown as Promise<void> | undefined;
        if (result && typeof result.catch === 'function') {
          result.catch(() => {
            this.enableVirtualLook();
          });
        }
        return;
      } catch {
        this.enableVirtualLook();
        return;
      }
    }
    this.enableVirtualLook();
  }

  private enableVirtualLook(): void {
    this.virtualLook = true;
    this.lastClient = null;
    this.setLookActive(true);
  }

  private setLookActive(active: boolean): void {
    if (this.lookActive === active) return;
    this.lookActive = active;
    this.pointer = active ? CENTER_NDC.clone() : null;
    this.options.onLookModeChange?.(active);
  }

  /** Movement is off while disabled, and whenever any form field on the page has focus. */
  private get canMove(): boolean {
    return this.enabled && !isTyping(document.activeElement);
  }

  /** Current camera height, including crouch drop, walking bob, current floor elevation, and jump arc. */
  get eyeY(): number {
    const bobOffset = this.jumpOffset > 0.001 ? 0 : Math.sin(this.bob * 4.4) * 0.014 * (1 - 0.45 * this.crouchBlend);
    return this.floorY + EYE_HEIGHT - CROUCH_DROP * this.crouchBlend + this.jumpOffset + bobOffset;
  }

  press(key: MoveKey, down: boolean): void {
    if (down && this.canMove) this.pressed.add(key);
    else this.pressed.delete(key);
  }

  lookAt(from: THREE.Vector3, target: THREE.Vector3): void {
    const { yaw, pitch } = lookAngles(from, target);
    this.yaw = yaw;
    this.pitch = pitch;
  }

  update(dt: number, colliders: readonly Collider[]): void {
    if ((this.pressed.size > 0 || this.joystick.strafe !== 0 || this.joystick.forward !== 0) && !this.canMove) {
      this.releaseAll();
    }
    const axis = (plus: MoveKey, minus: MoveKey) => Number(this.pressed.has(plus)) - Number(this.pressed.has(minus));
    const keyForward = axis('forward', 'back');
    const keyStrafe = axis('right', 'left');
    const hasJoystick = Math.abs(this.joystick.strafe) > 0.04 || Math.abs(this.joystick.forward) > 0.04;
    const hasKeys = keyForward !== 0 || keyStrafe !== 0;
    const autoForward = !hasJoystick && !hasKeys && this.autoWalk !== 'off' ? 1 : 0;
    const forward = hasJoystick ? this.joystick.forward : hasKeys ? keyForward : autoForward;
    const strafe = hasJoystick ? this.joystick.strafe : keyStrafe;
    const mag = Math.hypot(forward, strafe);
    const norm = mag > 1 ? mag : 1;
    const speed = this.crouching ? CROUCH_SPEED : this.running || this.autoWalk === 'fast' ? RUN_SPEED : WALK_SPEED;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const targetX = ((-sin * forward + cos * strafe) / norm) * speed;
    const targetZ = ((-cos * forward - sin * strafe) / norm) * speed;
    const blend = 1 - Math.exp(-dt * 11);
    this.velocity.x += (targetX - this.velocity.x) * blend;
    this.velocity.z += (targetZ - this.velocity.z) * blend;

    const beforeX = this.position.x;
    const beforeZ = this.position.z;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    // Second pass settles corners where one push lands inside a neighbouring box.
    resolveCollisions(this.position, colliders);
    resolveCollisions(this.position, colliders);
    if (this.jumpOffset > 0 || this.jumpVelocity > 0) {
      this.jumpOffset += this.jumpVelocity * dt;
      this.jumpVelocity -= GRAVITY * dt;
      if (this.jumpOffset <= 0) {
        this.jumpOffset = 0;
        this.jumpVelocity = 0;
      }
    } else {
      this.bob += Math.hypot(this.position.x - beforeX, this.position.z - beforeZ);
    }
    const targetCrouch = this.crouching && this.jumpOffset <= 0.001 ? 1 : 0;
    this.crouchBlend += (targetCrouch - this.crouchBlend) * (1 - Math.exp(-dt * 10.5));
  }

  applyTo(camera: THREE.PerspectiveCamera): void {
    camera.position.set(this.position.x, this.eyeY, this.position.z);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  dispose(): void {
    this.exitLookMode();
    this.abort.abort();
    this.releaseAll();
  }

  private readonly handleBlur = () => {
    this.releaseAll();
    this.exitLookMode();
  };

  private readonly releaseAll = () => {
    this.pressed.clear();
    this.running = false;
    this.crouching = false;
    this.crouchBlend = 0;
    this.joystick.strafe = 0;
    this.joystick.forward = 0;
    this.autoWalk = 'off';
    this.touchLook = null;
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.jumpOffset = 0;
    this.jumpVelocity = 0;
  };

  private readonly onKeyDown = (event: KeyboardEvent) => {
    this.running = event.shiftKey;
    // Ctrl toggles crouch / stoop down to waist height (~0.96m), like Free Fire / PUBG / Valorant toggle crouch.
    if (
      (event.code === 'ControlLeft' || event.code === 'ControlRight') &&
      !event.repeat &&
      !this.isPhoneLike() &&
      this.canMove &&
      !isTyping(event.target) &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      this.crouching = !this.crouching;
      return;
    }
    // Spacebar jump on laptops/computers only (ignored on phone/touch devices, inputs, and repeated holds)
    if (
      event.code === 'Space' &&
      !event.repeat &&
      !this.isPhoneLike() &&
      this.canMove &&
      !isTyping(event.target) &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      this.crouching = false;
      if (this.jumpOffset <= 0.001 && this.jumpVelocity === 0) {
        this.jumpVelocity = JUMP_SPEED;
      }
      return;
    }
    // R toggles continuous forward auto-walk on laptop/desktop (double-tap R for faster sprint walk).
    if (
      event.code === 'KeyR' &&
      !event.repeat &&
      this.canMove &&
      !isTyping(event.target) &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      const now = performance.now();
      const isDoubleTap = now - this.lastRTapMs <= 400;
      this.lastRTapMs = now;
      this.autoWalk = isDoubleTap && this.autoWalk === 'walk'
        ? 'fast'
        : this.autoWalk === 'off'
          ? 'walk'
          : 'off';
      return;
    }
    const key = KEY_BINDINGS[event.code];
    if (!key || !this.canMove || isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    this.autoWalk = 'off';
    this.pressed.add(key);
  };

  private readonly onKeyUp = (event: KeyboardEvent) => {
    this.running = event.shiftKey;
    const key = KEY_BINDINGS[event.code];
    if (key) this.pressed.delete(key);
  };

  private toNdc(event: MouseEvent): THREE.Vector2 {
    const box = this.element.getBoundingClientRect();
    return new THREE.Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      -((event.clientY - box.top) / box.height) * 2 + 1,
    );
  }

  private readonly onPointerLockChange = () => {
    const lockedHere = document.pointerLockElement === this.element;
    if (lockedHere) {
      this.virtualLook = false;
      this.setLookActive(true);
    } else if (!this.virtualLook) {
      this.setLookActive(false);
    }
  };

  private readonly onPointerLockError = () => {
    if (this.enabled) this.enableVirtualLook();
  };

  private readonly onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
  };

  private readonly onMouseDown = (event: MouseEvent) => {
    if (!this.enabled) return;

    // Right-click selects doctors, receptionist, or doors under crosshair / cursor
    if (event.button === 2) {
      event.preventDefault();
      const targetNdc = this.lookActive ? CENTER_NDC.clone() : this.toNdc(event);
      this.options.onSelect(targetNdc);
      return;
    }

    if (event.button !== 0) return;

    // Phone/touch screens do NOT use desktop mouse-look toggle mode
    if (this.isPhoneLike()) {
      const ndc = this.toNdc(event);
      if (!this.options.onPrimaryClick?.(ndc)) {
        this.options.onSelect(ndc);
      }
      return;
    }

    // Left-click toggles Valorant-style mouse-look mode ON <-> OFF (shows pointer)
    if (this.lookActive) {
      event.preventDefault();
      this.exitLookMode();
      return;
    }

    const ndc = this.toNdc(event);
    // Exterior glass entrance still opens smoothly when left-clicked from outside
    if (this.options.onPrimaryClick?.(ndc)) {
      return;
    }

    this.enterLookMode();
  };

  private readonly onTouchStart = (event: TouchEvent) => {
    if (!this.enabled || this.touchLook) return;
    // Allow true multi-touch alongside the bottom-right movement pad: pick the first touch on the canvas look area.
    for (let i = 0; i < event.changedTouches.length; i += 1) {
      const t = event.changedTouches[i];
      if (t.target !== this.element) continue;
      this.touchLook = { id: t.identifier, x: t.clientX, y: t.clientY, travelled: 0 };
      break;
    }
  };

  private readonly onTouchMove = (event: TouchEvent) => {
    if (!this.enabled || !this.touchLook) return;
    for (let i = 0; i < event.changedTouches.length; i++) {
      const t = event.changedTouches[i];
      if (t.identifier !== this.touchLook.id) continue;
      event.preventDefault();
      const dx = t.clientX - this.touchLook.x;
      const dy = t.clientY - this.touchLook.y;
      this.touchLook.x = t.clientX;
      this.touchLook.y = t.clientY;
      this.touchLook.travelled += Math.abs(dx) + Math.abs(dy);
      // Touch drag matches natural phone scrolling/panning: dragging right moves view right (+yaw)
      this.yaw += dx * LOOK_SENSITIVITY * 1.45;
      this.pitch = THREE.MathUtils.clamp(this.pitch + dy * LOOK_SENSITIVITY * 1.45, -MAX_PITCH, MAX_PITCH);
      break;
    }
  };

  private readonly onTouchEnd = (event: TouchEvent) => {
    if (!this.touchLook) return;
    for (let i = 0; i < event.changedTouches.length; i++) {
      const t = event.changedTouches[i];
      if (t.identifier !== this.touchLook.id) continue;
      const wasTap = this.touchLook.travelled < 10;
      this.touchLook = null;
      if (wasTap && this.enabled) {
        const box = this.element.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((t.clientX - box.left) / box.width) * 2 - 1,
          -((t.clientY - box.top) / box.height) * 2 + 1,
        );
        if (!this.options.onPrimaryClick?.(ndc)) {
          this.options.onSelect(ndc);
        }
      }
      break;
    }
  };

  private readonly onMouseMove = (event: MouseEvent) => {
    if (!this.enabled || this.isPhoneLike()) return;

    if (document.pointerLockElement === this.element) {
      // Valorant FPS look: moving mouse right turns right (-yaw), moving up tilts up (-pitch)
      this.yaw -= event.movementX * LOOK_SENSITIVITY;
      this.pitch = THREE.MathUtils.clamp(this.pitch - event.movementY * LOOK_SENSITIVITY, -MAX_PITCH, MAX_PITCH);
      this.pointer = CENTER_NDC.clone();
      return;
    }

    if (this.virtualLook) {
      if (this.lastClient) {
        const dx = event.clientX - this.lastClient.x;
        const dy = event.clientY - this.lastClient.y;
        this.yaw -= dx * LOOK_SENSITIVITY;
        this.pitch = THREE.MathUtils.clamp(this.pitch - dy * LOOK_SENSITIVITY, -MAX_PITCH, MAX_PITCH);
      }
      this.lastClient = { x: event.clientX, y: event.clientY };
      this.pointer = CENTER_NDC.clone();
      return;
    }

    // Unlocked cursor mode: track pointer for hover highlights without turning the view
    if (event.target === this.element) {
      this.pointer = this.toNdc(event);
    }
  };
}

import * as THREE from 'three';
import { EYE_HEIGHT, PLAYER_RADIUS, type Collider, type Vec2 } from './hospital-layout';

export type MoveKey = 'forward' | 'back' | 'left' | 'right';

const KEY_BINDINGS: Record<string, MoveKey> = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};

const WALK_SPEED = 3.1;
const RUN_SPEED = 5.2;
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
  /** Hover/aim position in NDC: (0,0) center crosshair in look mode, cursor NDC when unlocked. */
  pointer: THREE.Vector2 | null = null;
  yaw = 0;
  pitch = 0;

  private enabled = true;
  private lookActive = false;
  private virtualLook = false;
  private lastClient: { x: number; y: number } | null = null;
  private readonly pressed = new Set<MoveKey>();
  private running = false;
  private readonly velocity = { x: 0, z: 0 };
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
    element.addEventListener('contextmenu', this.onContextMenu, { signal });
    element.addEventListener('pointerleave', () => {
      if (!this.lookActive) this.pointer = null;
    }, { signal });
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

  enterLookMode(): void {
    if (!this.enabled) return;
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

  /** Current camera height, including the walking bob. */
  get eyeY(): number {
    return EYE_HEIGHT + Math.sin(this.bob * 4.4) * 0.014;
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
    if (this.pressed.size > 0 && !this.canMove) this.releaseAll();
    const axis = (plus: MoveKey, minus: MoveKey) => Number(this.pressed.has(plus)) - Number(this.pressed.has(minus));
    const forward = axis('forward', 'back');
    const strafe = axis('right', 'left');
    const length = Math.hypot(forward, strafe) || 1;
    const speed = this.running ? RUN_SPEED : WALK_SPEED;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const targetX = ((-sin * forward + cos * strafe) / length) * speed;
    const targetZ = ((-cos * forward - sin * strafe) / length) * speed;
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
    this.bob += Math.hypot(this.position.x - beforeX, this.position.z - beforeZ);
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
    this.velocity.x = 0;
    this.velocity.z = 0;
  };

  private readonly onKeyDown = (event: KeyboardEvent) => {
    this.running = event.shiftKey;
    const key = KEY_BINDINGS[event.code];
    if (!key || !this.canMove || isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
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

  private readonly onMouseMove = (event: MouseEvent) => {
    if (!this.enabled) return;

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

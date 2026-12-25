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
const LOOK_SENSITIVITY = 0.0032;
const MAX_PITCH = 1.15;
const CLICK_SLOP = 6;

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
  /** A press and release without dragging. Coordinates are normalised device coordinates. */
  onClick: (ndc: THREE.Vector2) => void;
}

/** WASD/arrow movement plus drag-to-look. The cursor stays free so doors and HUD remain clickable. */
export class FirstPersonControls {
  readonly position: Vec2 = { x: 0, z: 0 };
  /** Last hover position in NDC, or null when the pointer is off the canvas. */
  pointer: THREE.Vector2 | null = null;
  yaw = 0;
  pitch = 0;

  private enabled = true;
  private readonly pressed = new Set<MoveKey>();
  private running = false;
  private readonly velocity = { x: 0, z: 0 };
  private drag: { id: number; x: number; y: number; travelled: number } | null = null;
  private bob = 0;
  private readonly abort = new AbortController();

  constructor(private readonly element: HTMLElement, private readonly options: FirstPersonOptions) {
    const { signal } = this.abort;
    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('keyup', this.onKeyUp, { signal });
    window.addEventListener('blur', this.releaseAll, { signal });
    element.addEventListener('pointerdown', this.onPointerDown, { signal });
    element.addEventListener('pointermove', this.onPointerMove, { signal });
    element.addEventListener('pointerup', this.onPointerUp, { signal });
    element.addEventListener('pointercancel', this.onPointerCancel, { signal });
    element.addEventListener('pointerleave', () => { this.pointer = null; }, { signal });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.releaseAll();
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
    this.abort.abort();
    this.releaseAll();
  }

  private readonly releaseAll = () => {
    this.pressed.clear();
    this.running = false;
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.drag = null;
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

  private toNdc(event: PointerEvent): THREE.Vector2 {
    const box = this.element.getBoundingClientRect();
    return new THREE.Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      -((event.clientY - box.top) / box.height) * 2 + 1,
    );
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    if (!this.enabled || event.button !== 0 || this.drag) return;
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, travelled: 0 };
    this.element.setPointerCapture(event.pointerId);
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    this.pointer = this.toNdc(event);
    if (!this.drag || event.pointerId !== this.drag.id) return;
    const dx = event.clientX - this.drag.x;
    const dy = event.clientY - this.drag.y;
    this.drag.x = event.clientX;
    this.drag.y = event.clientY;
    this.drag.travelled += Math.abs(dx) + Math.abs(dy);
    if (this.drag.travelled < CLICK_SLOP) return;
    this.yaw += dx * LOOK_SENSITIVITY;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * LOOK_SENSITIVITY, -MAX_PITCH, MAX_PITCH);
  };

  private readonly onPointerUp = (event: PointerEvent) => {
    if (!this.drag || event.pointerId !== this.drag.id) return;
    const clicked = this.drag.travelled < CLICK_SLOP;
    this.drag = null;
    if (clicked) this.options.onClick(this.toNdc(event));
  };

  private readonly onPointerCancel = () => {
    this.drag = null;
  };
}

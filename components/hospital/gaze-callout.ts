/**
 * Detects sustained gazing by a male patient (default) at a female doctor's or
 * receptionist's chest or lower torso/back and triggers a firm, in-character
 * boundary callout with cooldown. Disabled when patient gender is 'female'.
 */
import type * as THREE from 'three';

export type GazeZone = 'chest' | 'lower';

export interface GazeTarget {
  id: string;
  name: string;
  gender: 'male' | 'female';
  kind: 'doctor' | 'reception' | 'nurse';
  roomCode?: string;
}

export const RECEPTIONIST_GAZE_TARGET: GazeTarget = {
  id: 'receptionist',
  name: 'Receptionist',
  gender: 'female',
  kind: 'reception',
};

const MIN_DISTANCE = 0.45;
const MAX_DISTANCE = 4.6;
/** Tight radial radius around the torso axis so casual room scanning never triggers false positives. */
const TORSO_RADIUS = 0.23;
const DWELL_SECONDS = 1.2;
const DECAY_RATE = 1.4;
const COOLDOWN_SECONDS = 16;

const DOCTOR_CHEST_LINES: readonly string[] = [
  "Excuse me — eyes up here! Stop staring at my chest, that's creepy. Tell me what health issue you're facing.",
  "Hey, my face is up here! Stop staring like a creep and tell me what symptoms brought you in.",
];

const DOCTOR_LOWER_LINES: readonly string[] = [
  "Seriously? Stop staring behind me like a creep! Eyes up here and tell me what issue you're facing.",
  "Excuse me, that's really inappropriate. Keep your eyes up and tell me what's bothering you today.",
];

const RECEPTION_CHEST_LINES: readonly string[] = [
  "Excuse me — eyes up here! Stop staring at my chest, that's creepy. Tell me your name, age, and which doctor you need.",
  "Hey, my face is up here! Stop staring like a creep and tell me what brings you in today.",
];

const RECEPTION_LOWER_LINES: readonly string[] = [
  "Seriously? Stop staring behind me like a creep! Eyes up here and tell me how I can check you in.",
  "Excuse me, that's really inappropriate. Keep your eyes up and tell me which department you need.",
];

const NURSE_CHEST_LINES: readonly string[] = [
  "Stop touching me right now — keep your hands to yourself or I will ask security to escort you out!",
  "Hey! Back off and stop clicking on my chest, that is completely unacceptable.",
];

const NURSE_LOWER_LINES: readonly string[] = [
  "Excuse me — stop touching me! Keep your hands off or you will have to leave this clinic.",
  "Back off right now! Don't touch hospital staff like that.",
];

const DOCTOR_TOUCH_CHEST_LINES: readonly string[] = [
  "Stop touching me right now! Keep your hands off my chest or I will not see you today.",
  "Excuse me — that is completely inappropriate. Stop clicking on me or I will end this consultation.",
];

const DOCTOR_TOUCH_LOWER_LINES: readonly string[] = [
  "Stop touching me right now! Back off immediately or I will refuse to see you.",
  "Hey! Keep your hands off me — behave respectfully or leave my office.",
];

export function pickTouchCalloutLine(
  zone: GazeZone,
  kind: 'doctor' | 'reception' | 'nurse',
): string {
  const pool =
    kind === 'nurse'
      ? zone === 'chest'
        ? NURSE_CHEST_LINES
        : NURSE_LOWER_LINES
      : zone === 'chest'
        ? DOCTOR_TOUCH_CHEST_LINES
        : DOCTOR_TOUCH_LOWER_LINES;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function pickGazeCalloutLine(
  zone: GazeZone,
  kind: 'doctor' | 'reception' | 'nurse' = 'doctor',
): string {
  const pool =
    kind === 'nurse'
      ? zone === 'chest'
        ? NURSE_CHEST_LINES
        : NURSE_LOWER_LINES
      : kind === 'reception'
        ? zone === 'chest'
          ? RECEPTION_CHEST_LINES
          : RECEPTION_LOWER_LINES
        : zone === 'chest'
          ? DOCTOR_CHEST_LINES
          : DOCTOR_LOWER_LINES;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Checks whether the player's camera forward ray is pointed squarely at a female
 * staff member's chest (front) or lower torso/hips (side or behind) in sculpt space.
 */
export function detectFemaleDoctorGaze(
  cameraPos: Readonly<THREE.Vector3>,
  cameraDir: Readonly<THREE.Vector3>,
  staffPos: Readonly<THREE.Vector3>,
  staffYaw: number,
  scale: number,
): GazeZone | null {
  const ox = staffPos.x - cameraPos.x;
  const oz = staffPos.z - cameraPos.z;
  const dirLenSq = cameraDir.x * cameraDir.x + cameraDir.z * cameraDir.z;
  if (dirLenSq < 1e-4) return null;

  // Closest horizontal approach along the camera ray to the character's vertical center axis
  const t = (ox * cameraDir.x + oz * cameraDir.z) / dirLenSq;
  if (t < MIN_DISTANCE || t > MAX_DISTANCE) return null;

  const hitX = cameraPos.x + cameraDir.x * t;
  const hitY = cameraPos.y + cameraDir.y * t;
  const hitZ = cameraPos.z + cameraDir.z * t;
  const radial = Math.hypot(hitX - staffPos.x, hitZ - staffPos.z);
  if (radial > TORSO_RADIUS) return null;

  const sculptY = (hitY - staffPos.y) / scale;
  const toPlayerX = cameraPos.x - staffPos.x;
  const toPlayerZ = cameraPos.z - staffPos.z;
  const dist = Math.hypot(toPlayerX, toPlayerZ);
  if (dist < 1e-4) return null;
  const frontDot = (toPlayerX * Math.sin(staffYaw) + toPlayerZ * Math.cos(staffYaw)) / dist;

  if (sculptY >= 1.15 && sculptY <= 1.38 && frontDot > -0.15) return 'chest';
  if (sculptY >= 0.72 && sculptY <= 0.99 && frontDot <= 0.55) return 'lower';
  return null;
}

export class GazeCalloutTracker {
  private activeKey: string | null = null;
  private dwell = 0;
  private readonly cooldowns = new Map<string, number>();

  update(
    dt: number,
    target: GazeTarget | null,
    cameraPos: Readonly<THREE.Vector3>,
    cameraDir: Readonly<THREE.Vector3>,
    staffPos?: Readonly<THREE.Vector3>,
    staffYaw = 0,
    scale = 1,
    enabled = true,
  ): { target: GazeTarget; zone: GazeZone } | null {
    for (const [id, remaining] of this.cooldowns) {
      const next = remaining - dt;
      if (next <= 0) this.cooldowns.delete(id);
      else this.cooldowns.set(id, next);
    }

    if (!enabled || !target || target.gender !== 'female' || !staffPos || this.cooldowns.has(target.id)) {
      this.dwell = Math.max(0, this.dwell - dt * DECAY_RATE);
      if (this.dwell === 0) this.activeKey = null;
      return null;
    }

    const zone = detectFemaleDoctorGaze(cameraPos, cameraDir, staffPos, staffYaw, scale);
    if (!zone) {
      this.dwell = Math.max(0, this.dwell - dt * DECAY_RATE);
      if (this.dwell === 0) this.activeKey = null;
      return null;
    }

    const key = `${target.id}:${zone}`;
    if (this.activeKey === key) {
      this.dwell += dt;
    } else {
      this.activeKey = key;
      this.dwell = dt;
    }

    if (this.dwell < DWELL_SECONDS) return null;

    this.dwell = 0;
    this.activeKey = null;
    this.cooldowns.set(target.id, COOLDOWN_SECONDS);
    return { target, zone };
  }
}

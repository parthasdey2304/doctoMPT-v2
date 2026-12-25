/**
 * Detects sustained player gazing at a female doctor's chest or lower torso/back
 * and triggers a firm, witty in-character boundary callout (with cooldown).
 */
import type * as THREE from 'three';
import type { HospitalDoctor } from './doctors-config';

export type GazeZone = 'chest' | 'lower';

const MIN_DISTANCE = 0.45;
const MAX_DISTANCE = 4.6;
/** Tight radial radius around the torso axis so casual room scanning never triggers false positives. */
const TORSO_RADIUS = 0.23;
const DWELL_SECONDS = 1.2;
const DECAY_RATE = 1.4;
const COOLDOWN_SECONDS = 16;

const CHEST_LINES: readonly string[] = [
  "Excuse me — eyes up here! Stop staring at my chest, that's creepy. Tell me what health issue you're facing.",
  "Hey, my face is up here! Stop staring like a creep and tell me what symptoms brought you in.",
];

const LOWER_LINES: readonly string[] = [
  "Seriously? Stop staring behind me like a creep! Eyes up here and tell me what issue you're facing.",
  "Excuse me, that's really inappropriate. Keep your eyes up and tell me what's bothering you today.",
];

export function pickGazeCalloutLine(zone: GazeZone): string {
  const pool = zone === 'chest' ? CHEST_LINES : LOWER_LINES;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Checks whether the player's camera forward ray is pointed squarely at a female
 * doctor's chest (front) or lower torso/hips (side or behind) in sculpt space.
 */
export function detectFemaleDoctorGaze(
  cameraPos: Readonly<THREE.Vector3>,
  cameraDir: Readonly<THREE.Vector3>,
  doctorPos: Readonly<THREE.Vector3>,
  doctorYaw: number,
  scale: number,
): GazeZone | null {
  const ox = doctorPos.x - cameraPos.x;
  const oz = doctorPos.z - cameraPos.z;
  const dirLenSq = cameraDir.x * cameraDir.x + cameraDir.z * cameraDir.z;
  if (dirLenSq < 1e-4) return null;

  // Closest horizontal approach along the camera ray to the doctor's vertical center axis
  const t = (ox * cameraDir.x + oz * cameraDir.z) / dirLenSq;
  if (t < MIN_DISTANCE || t > MAX_DISTANCE) return null;

  const hitX = cameraPos.x + cameraDir.x * t;
  const hitY = cameraPos.y + cameraDir.y * t;
  const hitZ = cameraPos.z + cameraDir.z * t;
  const radial = Math.hypot(hitX - doctorPos.x, hitZ - doctorPos.z);
  if (radial > TORSO_RADIUS) return null;

  const sculptY = (hitY - doctorPos.y) / scale;
  const toPlayerX = cameraPos.x - doctorPos.x;
  const toPlayerZ = cameraPos.z - doctorPos.z;
  const dist = Math.hypot(toPlayerX, toPlayerZ);
  if (dist < 1e-4) return null;
  const frontDot = (toPlayerX * Math.sin(doctorYaw) + toPlayerZ * Math.cos(doctorYaw)) / dist;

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
    doctor: HospitalDoctor | null,
    cameraPos: Readonly<THREE.Vector3>,
    cameraDir: Readonly<THREE.Vector3>,
    doctorPos?: Readonly<THREE.Vector3>,
    doctorYaw = 0,
    scale = 1,
  ): { doctor: HospitalDoctor; zone: GazeZone } | null {
    for (const [id, remaining] of this.cooldowns) {
      const next = remaining - dt;
      if (next <= 0) this.cooldowns.delete(id);
      else this.cooldowns.set(id, next);
    }

    if (!doctor || doctor.gender !== 'female' || !doctorPos || this.cooldowns.has(doctor.id)) {
      this.dwell = Math.max(0, this.dwell - dt * DECAY_RATE);
      if (this.dwell === 0) this.activeKey = null;
      return null;
    }

    const zone = detectFemaleDoctorGaze(cameraPos, cameraDir, doctorPos, doctorYaw, scale);
    if (!zone) {
      this.dwell = Math.max(0, this.dwell - dt * DECAY_RATE);
      if (this.dwell === 0) this.activeKey = null;
      return null;
    }

    const key = `${doctor.id}:${zone}`;
    if (this.activeKey === key) {
      this.dwell += dt;
    } else {
      this.activeKey = key;
      this.dwell = dt;
    }

    if (this.dwell < DWELL_SECONDS) return null;

    this.dwell = 0;
    this.activeKey = null;
    this.cooldowns.set(doctor.id, COOLDOWN_SECONDS);
    return { doctor, zone };
  }
}

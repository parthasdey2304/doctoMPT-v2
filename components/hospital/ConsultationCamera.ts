import * as THREE from 'three';
import { lookAngles, type FirstPersonControls } from './FirstPersonControls';
import { EYE_HEIGHT, contains, type HospitalRoom, type Vec2 } from './hospital-layout';

export const SEAT_SECONDS = 0.8;
export const STAND_SECONDS = 0.6;
const SEATED_EYE_HEIGHT = 1.32;

/** Doctor's face, which the camera settles on. */
export function doctorFace({ doctorSpot, floorY }: HospitalRoom): THREE.Vector3 {
  return new THREE.Vector3(doctorSpot.x, floorY + 1.3, doctorSpot.z);
}

/** Path from the player to the patient's side of the desk, using the doorway and walking round the desk. */
export function seatPath(room: HospitalRoom, from: Vec2, eyeY: number): THREE.Vector3[] {
  const { desk, door, facing, bounds, floorY } = room;
  const points = [new THREE.Vector3(from.x, eyeY, from.z)];
  if (!contains(bounds, from)) {
    if (Math.abs(from.z - door.z) > 0.45) points.push(new THREE.Vector3(door.x + facing * 0.4, eyeY, door.z));
    points.push(new THREE.Vector3(door.x - facing * 0.3, eyeY, door.z));
  } else if ((from.x - desk.x) * facing < 0.6) {
    const around = from.z < desk.z ? -1.5 : 1.5;
    points.push(new THREE.Vector3(desk.x + facing * 0.5, eyeY, desk.z + around));
  }
  points.push(new THREE.Vector3(desk.x + facing * 1.05, floorY + SEATED_EYE_HEIGHT, desk.z));
  return points;
}

/** From the seat back to a clear spot behind the visitor chairs. */
export function standPath(room: HospitalRoom, seat: THREE.Vector3, eyeY: number): THREE.Vector3[] {
  return [seat.clone(), new THREE.Vector3(room.desk.x + room.facing * 1.9, eyeY, room.desk.z)];
}

/** Eased camera move that ends looking at `target`, keeping the controls in sync for a seamless hand-back. */
export class CameraGlide {
  private readonly path: THREE.CatmullRomCurve3;
  private readonly from: { yaw: number; pitch: number };
  private readonly turn: number;
  private readonly endPitch: number;
  private readonly seconds: number;
  private elapsed = 0;

  constructor(
    private readonly controls: FirstPersonControls,
    points: THREE.Vector3[],
    target: THREE.Vector3,
    seconds: number,
    readonly onDone: () => void,
  ) {
    this.path = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    this.from = { yaw: controls.yaw, pitch: controls.pitch };
    const end = lookAngles(points[points.length - 1], target);
    this.turn = Math.atan2(Math.sin(end.yaw - controls.yaw), Math.cos(end.yaw - controls.yaw));
    this.endPitch = end.pitch;
    this.seconds = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : seconds;
  }

  /** Moves the camera one frame along; returns true on the final frame. */
  advance(dt: number, camera: THREE.PerspectiveCamera): boolean {
    this.elapsed += dt;
    const t = this.seconds === 0 ? 1 : Math.min(1, this.elapsed / this.seconds);
    const eased = THREE.MathUtils.smoothstep(t, 0, 1);
    const position = this.path.getPointAt(eased);
    this.controls.position.x = position.x;
    this.controls.position.z = position.z;
    this.controls.yaw = this.from.yaw + this.turn * eased;
    this.controls.pitch = THREE.MathUtils.lerp(this.from.pitch, this.endPitch, eased);
    this.controls.applyTo(camera);
    camera.position.y = Math.min(position.y, this.controls.floorY + EYE_HEIGHT + 0.02);
    return t >= 1;
  }
}

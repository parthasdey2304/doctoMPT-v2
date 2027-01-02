/**
 * Dynamic hospital privacy curtain hanging on an overhead track inside each
 * doctor chamber's glass front:
 * - Gathered neatly open to one side when no exam is on the bed (chatting is visible).
 * - Smoothly glides completely shut across the entire glass wall + door whenever
 *   a patient (visitor or player) lies on the examination bed behind the doctor.
 */
import * as THREE from 'three';
import type { HospitalRoom } from './hospital-layout';
import { StaticBatch, canvasTexture, fitText, signMesh, type HospitalMaterials } from './scene-kit';

const CURTAIN_HEIGHT = 2.74;
const OPEN_SHARE = 0.1;

function createPleatedFabricMaterial(accent: string): THREE.MeshStandardMaterial {
  const map = canvasTexture(256, 256, (ctx, w, h) => {
    // Soft clinical privacy teal-slate fabric with vertical pleat shading folds
    ctx.fillStyle = '#dce8ea';
    ctx.fillRect(0, 0, w, h);
    const pleats = 16;
    const pw = w / pleats;
    for (let i = 0; i < pleats; i += 1) {
      const grad = ctx.createLinearGradient(i * pw, 0, (i + 1) * pw, 0);
      grad.addColorStop(0, 'rgba(15, 23, 42, 0.18)');
      grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.22)');
      grad.addColorStop(1, 'rgba(15, 23, 42, 0.16)');
      ctx.fillStyle = grad;
      ctx.fillRect(i * pw, 0, pw, h);
    }
    // Subtle mesh top strip & accent bottom band matching real hospital curtains
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fillRect(0, 0, w, h * 0.12);
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.24;
    ctx.fillRect(0, h * 0.86, w, h * 0.14);
    ctx.globalAlpha = 1;
  });
  map.wrapS = THREE.RepeatWrapping;
  map.repeat.set(3, 1);
  return new THREE.MeshStandardMaterial({
    map,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
}

export class RoomCurtain {
  readonly roomCode: HospitalRoom['code'];
  private readonly cloth: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private readonly badge: THREE.Mesh;
  private readonly anchorZ: number;
  private readonly fullLen: number;
  private readonly pullDir: number;
  private progress = 0;

  constructor(parent: THREE.Object3D, m: HospitalMaterials, room: HospitalRoom, initialClosed = false) {
    this.roomCode = room.code;
    const { bounds, door, facing, floorY, side } = room;
    this.fullLen = bounds.maxZ - bounds.minZ - 0.1;
    // Gather open neatly on the far edge side (away from the central corridor sightline).
    this.anchorZ = side === -1 ? bounds.minZ + 0.05 : bounds.maxZ - 0.05;
    this.pullDir = side === -1 ? 1 : -1;
    // Hang rail 0.24m inside the room so the sliding glass door & handles (at 0.09–0.135m) NEVER pass through the curtain!
    const trackX = door.x - facing * 0.24;

    // Overhead brushed-aluminum ceiling curtain rail spanning the full glass front
    const rail = new StaticBatch();
    rail.box(m.aluminium, 0.045, 0.04, this.fullLen + 0.06, trackX, floorY + CURTAIN_HEIGHT + 0.04, door.z, {
      cast: false, receive: false,
    });
    rail.flush(parent);

    // Plane centered on its own geometry so scaling Z smoothly expands from `anchorZ` across the wall.
    const geom = new THREE.PlaneGeometry(this.fullLen, CURTAIN_HEIGHT, 1, 1);
    geom.rotateY(Math.PI / 2);
    this.cloth = new THREE.Mesh(geom, createPleatedFabricMaterial(room.doctor.accent));
    this.cloth.position.set(trackX, floorY + CURTAIN_HEIGHT / 2 + 0.04, this.anchorZ);
    parent.add(this.cloth);

    // Crisp exterior status placard fading in only when the privacy curtain is fully drawn shut
    this.badge = signMesh(1.42, 0.34, (ctx, w, h) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = room.doctor.accent;
      ctx.fillRect(0, 0, w * 0.035, h);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      fitText(ctx, 'EXAM IN PROGRESS', w * 0.52, h * 0.44, w * 0.86, h * 0.34, 700);
      ctx.fillStyle = '#99f6e4';
      fitText(ctx, 'Privacy curtain closed — please wait', w * 0.52, h * 0.8, w * 0.86, h * 0.24, 500);
    }, { transparent: false });
    // Clear above the sliding door nameplate (y = 1.29..1.81) and beneath the door header (y = 2.40).
    this.badge.position.set(door.x + facing * 0.14, floorY + 2.08, door.z);
    this.badge.rotation.y = (facing * Math.PI) / 2;
    this.badge.visible = false;
    parent.add(this.badge);

    this.progress = initialClosed ? 1 : 0;
    this.applyPose();
  }

  get isClosed(): boolean {
    return this.progress > 0.72;
  }

  get currentProgress(): number {
    return this.progress;
  }

  /** Changing must start in privacy even if the nurse is across the room. */
  closeForChanging(): void {
    if (this.progress === 1) return;
    this.progress = 1;
    this.applyPose();
  }

  /** World Z coordinate of the curtain's leading edge where the nurse grabs and slides it. */
  get leadingEdgeZ(): number {
    const eased = THREE.MathUtils.smootherstep(this.progress, 0, 1);
    const len = this.fullLen * (OPEN_SHARE + (1 - OPEN_SHARE) * eased);
    return this.anchorZ + this.pullDir * len;
  }

  /** Smoothly advances the curtain toward `target` (0 = open, 1 = closed) while the nurse pulls it. */
  stepToward(dt: number, target: 0 | 1, speed = 0.52): void {
    const next = THREE.MathUtils.clamp(
      this.progress + Math.sign(target - this.progress) * Math.min(Math.abs(target - this.progress), dt * speed),
      0,
      1,
    );
    if (next === this.progress) return;
    this.progress = next;
    this.applyPose();
  }

  update(dt: number, shouldClose: boolean): void {
    this.stepToward(dt, shouldClose ? 1 : 0, shouldClose ? 1.15 : 0.9);
  }

  private applyPose(): void {
    const eased = THREE.MathUtils.smootherstep(this.progress, 0, 1);
    const scaleZ = OPEN_SHARE + (1 - OPEN_SHARE) * eased;
    this.cloth.scale.set(1, 1, scaleZ);
    this.cloth.position.z = this.anchorZ + this.pullDir * (this.fullLen * scaleZ) / 2;
    this.badge.visible = this.progress > 0.72;
  }
}

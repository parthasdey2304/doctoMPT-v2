import * as THREE from 'three';
import { FACADE_Z, RECEPTION_ZONE, ROOMS, contains, type HospitalRoom, type Vec2 } from './hospital-layout';
import { canvasTexture } from './scene-kit';

export type StaffTarget = { kind: 'reception' } | { kind: 'doctor'; room: HospitalRoom };

interface StaffMember {
  target: StaffTarget;
  mesh: THREE.Mesh;
  aura: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  baseYaw: number;
  height: number;
  /** Offsets the breathing cycle so the staff don't move in unison. */
  phase: number;
}

/** Room doors open at 1.9 m, so anyone in reach outside the room already has an open doorway. */
const DOORWAY_REACH = 1.8;
const RECEPTION_CLICK_RANGE = 9;
/** Cutouts only pivot this far from their desk, or their flat edge would show. */
const MAX_TURN = 0.95;
const AURA_SIZE = 1.7;

function auraTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const glow = ctx.createRadialGradient(w / 2, h / 2, w * 0.12, w / 2, h / 2, w * 0.5);
    glow.addColorStop(0, 'rgba(255,255,255,0.75)');
    glow.addColorStop(0.6, 'rgba(255,255,255,0.4)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.36, 0, Math.PI * 2);
    ctx.stroke();
  });
}

/** The receptionist and six doctors: idle breathing, turning to the player, and hover/proximity targeting. */
export class StaffCast {
  /** Staff member close enough for the E key. */
  nearby: StaffTarget | null = null;
  hovered: StaffTarget | null = null;

  private readonly members: StaffMember[];
  private readonly reception: StaffMember;

  constructor(parent: THREE.Object3D, receptionist: THREE.Mesh, doctors: readonly THREE.Mesh[]) {
    const texture = auraTexture();
    const geometry = new THREE.PlaneGeometry(AURA_SIZE, AURA_SIZE);
    const member = (mesh: THREE.Mesh, target: StaffTarget, accent: string, index: number): StaffMember => {
      const material = new THREE.MeshBasicMaterial({
        map: texture, color: accent, transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
      });
      const aura = new THREE.Mesh(geometry, material);
      aura.visible = false;
      // Drawn before the cutouts and room glass, whatever the camera angle does to transparent sorting.
      aura.renderOrder = -1;
      parent.add(aura);
      return { target, mesh, aura, baseYaw: mesh.rotation.y, height: mesh.scale.y, phase: index * 1.7 };
    };
    this.reception = member(receptionist, { kind: 'reception' }, RECEPTION_ZONE.accent, 0);
    this.members = [
      this.reception,
      ...ROOMS.map((room, i) => member(doctors[i], { kind: 'doctor', room }, room.doctor.accent, i + 1)),
    ];
  }

  /** Refreshes `nearby` and `hovered`. Pass `idle: false` while a modal or camera move is running. */
  aim(player: Vec2, raycaster: THREE.Raycaster | null, idle: boolean): void {
    this.nearby = idle ? this.findNearby(player)?.target ?? null : null;
    this.hovered = idle && raycaster ? this.pick(player, raycaster) : null;
  }

  /** Staff member under the ray, if the player is close enough to talk to them. */
  pick(player: Vec2, raycaster: THREE.Raycaster): StaffTarget | null {
    const candidate = this.findNearby(player) ?? (this.canSeeReception(player) ? this.reception : null);
    if (!candidate) return null;
    raycaster.far = 12;
    return raycaster.intersectObject(candidate.mesh, false).length > 0 ? candidate.target : null;
  }

  update(dt: number, seconds: number, player: Vec2): void {
    const turn = 1 - Math.exp(-dt * 7);
    const fade = 1 - Math.exp(-dt * 10);
    for (const { target, mesh, aura, baseYaw, height, phase } of this.members) {
      const { x, y, z } = mesh.position;
      const bearing = Math.atan2(player.x - x, player.z - z) - baseYaw;
      const offset = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      const yaw = baseYaw + THREE.MathUtils.clamp(offset, -MAX_TURN, MAX_TURN);
      mesh.rotation.y += (yaw - mesh.rotation.y) * turn;
      // Cutouts are anchored at their bottom edge, so this lifts the shoulders and leaves the base still.
      mesh.scale.y = height * (1 + Math.sin(seconds * 1.4 + phase) * 0.007);

      const strength = target === this.hovered ? 0.95 : target === this.nearby ? 0.45 : 0;
      const { material } = aura;
      material.opacity += (strength * (0.88 + Math.sin(seconds * 3) * 0.12) - material.opacity) * fade;
      aura.visible = material.opacity > 0.01;
      aura.rotation.y = mesh.rotation.y;
      aura.position.set(x - Math.sin(mesh.rotation.y) * 0.05, y + height * 0.56, z - Math.cos(mesh.rotation.y) * 0.05);
    }
  }

  private findNearby(player: Vec2): StaffMember | null {
    if (contains(RECEPTION_ZONE, player)) return this.reception;
    return this.members.find(({ target }) => {
      if (target.kind !== 'doctor') return false;
      const { bounds, door } = target.room;
      return contains(bounds, player) || Math.hypot(player.x - door.x, player.z - door.z) < DOORWAY_REACH;
    }) ?? null;
  }

  private canSeeReception(player: Vec2): boolean {
    const { x, z } = this.reception.mesh.position;
    const inFront = player.z > RECEPTION_ZONE.minZ && player.z < FACADE_Z;
    return inFront && Math.hypot(player.x - x, player.z - z) < RECEPTION_CLICK_RANGE;
  }
}

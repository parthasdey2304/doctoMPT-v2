import * as THREE from 'three';
import type { MouthPose } from '@/lib/lip-sync';
import type { DoctorRig3D } from './DoctorRig3D';
import type { RoomCode } from './doctors-config';
import type { GazeTarget } from './gaze-callout';
import { GYN_STATION } from './gynecology-chair';
import { FACADE_Z, RECEPTION_ZONE, ROOMS, contains, type HospitalRoom, type Vec2 } from './hospital-layout';

export type StaffTarget = { kind: 'reception' } | { kind: 'doctor'; room: HospitalRoom };

interface StaffMember {
  target: StaffTarget;
  rig: DoctorRig3D;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  restYaw: number;
  faceTimer: number;
}

/** Room doors open at 1.9 m, so anyone in reach outside the room already has an open doorway. */
const DOORWAY_REACH = 1.8;
const RECEPTION_CLICK_RANGE = 9;
/** Just above the consultation rugs, so the ring never z-fights with them. */
const RING_Y = 0.025;

/** The receptionist and six doctors: idle motion, eye contact, lip-sync, and hover/proximity targeting. */
export class StaffCast {
  /** Staff member close enough for the E key. */
  nearby: StaffTarget | null = null;
  hovered: StaffTarget | null = null;

  private readonly members: StaffMember[];
  private readonly doctorByCode = new Map<RoomCode, DoctorRig3D>();
  private readonly reception: StaffMember;

  constructor(parent: THREE.Object3D, receptionist: DoctorRig3D, doctors: readonly DoctorRig3D[]) {
    const geometry = new THREE.RingGeometry(0.36, 0.42, 56).rotateX(-Math.PI / 2);
    const member = (rig: DoctorRig3D, target: StaffTarget, accent: string): StaffMember => {
      const ring = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        color: accent, transparent: true, opacity: 0, depthWrite: false,
      }));
      ring.position.set(rig.object.position.x, rig.object.position.y + RING_Y, rig.object.position.z);
      ring.visible = false;
      parent.add(ring);
      return { target, rig, ring, restYaw: rig.object.rotation.y, faceTimer: 0 };
    };
    this.reception = member(receptionist, { kind: 'reception' }, RECEPTION_ZONE.accent);
    this.members = [
      this.reception,
      ...ROOMS.map((room, i) => {
        this.doctorByCode.set(room.code, doctors[i]);
        return member(doctors[i], { kind: 'doctor', room }, room.doctor.accent);
      }),
    ];
  }

  setDoctorMouthPose(roomCode: RoomCode, pose: MouthPose): void {
    this.doctorRig(roomCode)?.setMouthPose(pose);
  }

  setReceptionistMouthPose(pose: MouthPose): void {
    this.reception.rig.setMouthPose(pose);
  }

  get receptionistRig(): DoctorRig3D {
    return this.reception.rig;
  }

  doctorRig(roomCode: RoomCode): DoctorRig3D | undefined {
    return this.doctorByCode.get(roomCode);
  }

  /** Refreshes `nearby` and `hovered`. Pass `idle: false` while a modal or camera move is running. */
  aim(player: Vec2, playerFloorY: number, raycaster: THREE.Raycaster | null, idle: boolean): void {
    this.nearby = idle ? this.findNearby(player, playerFloorY)?.target ?? null : null;
    this.hovered = idle && raycaster ? this.pick(player, playerFloorY, raycaster) : null;
  }

  /** Staff member under the ray, if the player is close enough to talk to them. */
  pick(player: Vec2, playerFloorY: number, raycaster: THREE.Raycaster): StaffTarget | null {
    const candidate =
      this.findNearby(player, playerFloorY) ??
      (playerFloorY < 1.8 && this.canSeeReception(player) ? this.reception : null);
    if (!candidate) return null;
    raycaster.far = 12;
    return raycaster.intersectObject(candidate.rig.hitTarget, false).length > 0 ? candidate.target : null;
  }

  /** Smoothly turns the given staff member around to face the player for `duration` seconds. */
  facePlayer(gazeTarget: GazeTarget, duration = 5.5): void {
    const member =
      gazeTarget.kind === 'reception'
        ? this.reception
        : this.members.find(
            ({ target }) => target.kind === 'doctor' && target.room.code === gazeTarget.roomCode,
          );
    if (member) member.faceTimer = duration;
  }

  /** Switches a doctor between their desk posture and examining a patient on the room's exam bed. */
  setRoomExamining(roomCode: RoomCode, examining: boolean, bedPos: Vec2, facing: -1 | 1): void {
    // Room 103 (Gynecology): sit on the clinician stool at the foot end (-Z) facing +Z toward the chair.
    if (roomCode === '103') {
      this.doctorRig(roomCode)?.setExamining(examining, GYN_STATION.chair, 0, GYN_STATION.stool);
      return;
    }
    // `+facing` steps toward the interior of the room (in front of the bed), never into the back wall!
    this.doctorRig(roomCode)?.setExamining(examining, bedPos, facing * (roomCode === '302' ? 0.56 : 0.78));
  }

  /** `viewer` is the player camera; `busyTargets` redirects busy doctors to look & talk toward their dummy patient. */
  update(
    dt: number,
    seconds: number,
    viewer: THREE.Vector3,
    busyTargets?: ReadonlyMap<RoomCode, THREE.Vector3>,
  ): void {
    const fade = 1 - Math.exp(-dt * 10);
    for (let i = 0; i < this.members.length; i += 1) {
      const member = this.members[i];
      const { target, rig, ring } = member;
      const patientTarget = target.kind === 'doctor' ? busyTargets?.get(target.room.code) : undefined;
      let lookTarget: THREE.Vector3 = viewer;
      if (member.faceTimer > 0) {
        member.faceTimer = Math.max(0, member.faceTimer - dt);
        const goalYaw = Math.atan2(viewer.x - rig.object.position.x, viewer.z - rig.object.position.z);
        const diff = Math.atan2(Math.sin(goalYaw - rig.object.rotation.y), Math.cos(goalYaw - rig.object.rotation.y));
        rig.object.rotation.y += diff * (1 - Math.exp(-dt * 9));
      } else if (rig.isExamining) {
        // Keep the doctor focused on the patient on the bed/exam chair instead of twisting back to restYaw.
        if (patientTarget) lookTarget = patientTarget;
      } else if (patientTarget) {
        // Turn and speak naturally toward the seated dummy patient instead of staring at the player.
        lookTarget = patientTarget;
        const goalYaw = Math.atan2(patientTarget.x - rig.object.position.x, patientTarget.z - rig.object.position.z);
        const diff = Math.atan2(Math.sin(goalYaw - rig.object.rotation.y), Math.cos(goalYaw - rig.object.rotation.y));
        rig.object.rotation.y += diff * (1 - Math.exp(-dt * 4.5));
        // Alternating speaking phrases & listening pauses so the doctor looks genuinely engaged with the patient.
        const cycle = (seconds + i * 2.1) % 6.2;
        if (cycle < 3.6) {
          const syllable = Math.max(0, Math.sin(seconds * 12.2 + i * 1.7) * 0.52 + Math.sin(seconds * 6.8 + i) * 0.3);
          rig.setMouthPose({
            open: Math.min(0.82, syllable * 0.78),
            round: Math.sin(seconds * 4.4 + i) * 0.3,
            energy: Math.min(0.85, 0.28 + syllable * 0.52),
          });
        }
      } else {
        const diff = Math.atan2(
          Math.sin(member.restYaw - rig.object.rotation.y),
          Math.cos(member.restYaw - rig.object.rotation.y),
        );
        if (Math.abs(diff) > 0.002) {
          rig.object.rotation.y += diff * (1 - Math.exp(-dt * 3.5));
        }
      }
      const holdYaw = member.faceTimer > 0 || Boolean(patientTarget);
      rig.update(dt, seconds, lookTarget, holdYaw);
      const strength = target === this.hovered ? 0.7 : target === this.nearby ? 0.35 : 0;
      ring.material.opacity += (strength - ring.material.opacity) * fade;
      ring.visible = ring.material.opacity > 0.01;
    }
  }

  dispose(): void {
    for (const { rig, ring } of this.members) {
      rig.dispose();
      ring.removeFromParent();
      ring.geometry.dispose();
      ring.material.dispose();
    }
  }

  private findNearby(player: Vec2, playerFloorY: number): StaffMember | null {
    if (playerFloorY < 1.8 && contains(RECEPTION_ZONE, player)) return this.reception;
    return this.members.find(({ target }) => {
      if (target.kind !== 'doctor') return false;
      const { bounds, door, floorY } = target.room;
      if (Math.abs(playerFloorY - floorY) > 1.8) return false;
      return contains(bounds, player) || Math.hypot(player.x - door.x, player.z - door.z) < DOORWAY_REACH;
    }) ?? null;
  }

  private canSeeReception(player: Vec2): boolean {
    const { x, z } = this.reception.rig.object.position;
    const inFront = player.z > RECEPTION_ZONE.minZ && player.z < FACADE_Z;
    return inFront && Math.hypot(player.x - x, player.z - z) < RECEPTION_CLICK_RANGE;
  }
}

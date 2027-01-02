/**
 * Female nurse assigned to every doctor chamber (exact sculpted female doctor body
 * dressed in a pink T-shirt and pink pants). Stands close to the doctor at rest and
 * physically walks over to grasp and pull the privacy curtain closed when a bed exam
 * begins, then pulls it open again as soon as the doctor finishes checking the patient.
 */
import * as THREE from 'three';
import { BODY_SHAPES, SCULPT_HEIGHT, makeNurseLook } from './DoctorBodyProfiles';
import { DoctorRig3D } from './DoctorRig3D';
import type { RoomCode } from './doctors-config';
import type { GazeZone } from './gaze-callout';
import { ROOMS, type HospitalRoom } from './hospital-layout';
import type { RoomCurtain } from './RoomCurtain';
import { urologyNursePath, type UrologyNurseStop } from './UrologySpecimenDelivery';

type NurseState = 'idle' | 'to-curtain' | 'pulling' | 'blocking' | 'returning';

const RUG_TOP = 0.022;
/** Calm, unhurried clinical walking pace and slow deliberate curtain pull (~5.2s across the full glass wall). */
const WALK_SPEED = 0.96;
const PULL_SPEED = 0.19;

interface ChamberNurse {
  room: HospitalRoom;
  curtain: RoomCurtain;
  rig: DoctorRig3D;
  homeX: number;
  homeZ: number;
  homeYaw: number;
  trackX: number;
  state: NurseState;
  pullTarget: 0 | 1;
  speakTimer: number;
  blockTimer: number;
}

export class NurseCast {
  private readonly nurses: ChamberNurse[] = [];
  chairAssistant?: DoctorRig3D;
  supplyRoom: '302' | '103' = '302';
  urologyAssistant?: DoctorRig3D;
  private urologyStop?: UrologyNurseStop;
  private urologyWaypoint = 0;
  private urologyArrived = false;

  setUrologySupplyStop(stop?: UrologyNurseStop): void {
    if (stop === this.urologyStop) return;
    this.urologyStop = stop;
    this.urologyWaypoint = 0;
    this.urologyArrived = false;
  }

  get urologySupplyStopReached(): boolean {
    return this.urologyArrived;
  }

  constructor(parent: THREE.Object3D, curtains: readonly RoomCurtain[]) {
    ROOMS.forEach((room, i) => {
      const curtain = curtains.find((c) => c.roomCode === room.code);
      if (!curtain) return;
      const rig = new DoctorRig3D(room.code, 20 + i, {
        lookOverride: makeNurseLook(i),
      });
      // Stand close beside the doctor on the open north side of the desk (south side in Room 302 to keep the extra patient chair clear).
      const homeX = room.desk.x - room.facing * 1.05;
      const homeZ = room.code === '302' ? room.center.z + 1.32 : room.center.z - 1.32;
      const homeYaw = (room.facing * Math.PI) / 2;
      rig.object.position.set(homeX, room.floorY + RUG_TOP, homeZ);
      rig.object.rotation.y = homeYaw;
      parent.add(rig.object);
      if (room.code === '103') this.chairAssistant = rig;
      if (room.code === '302') this.urologyAssistant = rig;

      this.nurses.push({
        room,
        curtain,
        rig,
        homeX,
        homeZ,
        homeYaw,
        trackX: room.door.x - room.facing * 0.52,
        state: 'idle',
        pullTarget: curtain.currentProgress > 0.5 ? 1 : 0,
        speakTimer: 0,
        blockTimer: 0,
      });
    });
  }

  /** Turns the room's nurse toward the player with lip-sync speaking animation while advising them to wait outside. */
  speak(roomCode: RoomCode, duration = 4.2): void {
    const nurse = this.nurses.find((n) => n.room.code === roomCode);
    if (nurse) nurse.speakTimer = duration;
  }

  /** Walks the room's nurse right inside the glass doorway to politely stop an unregistered player. */
  blockPlayerAtDoor(roomCode: RoomCode, duration = 4.6): void {
    const nurse = this.nurses.find((n) => n.room.code === roomCode);
    if (!nurse) return;
    nurse.speakTimer = duration;
    nurse.blockTimer = duration;
    if (nurse.state === 'idle' || nurse.state === 'returning') {
      nurse.state = 'blocking';
    }
  }

  stopSpeaking(roomCode: RoomCode): void {
    const nurse = this.nurses.find((n) => n.room.code === roomCode);
    if (!nurse) return;
    nurse.speakTimer = 0;
    nurse.blockTimer = 0;
    nurse.rig.setMouthPose({ open: 0, round: 0, energy: 0 });
  }

  /** Checks if a right-click ray strikes a chamber nurse's chest or lower torso/back along her spine axis. */
  pickTouchZone(raycaster: THREE.Raycaster, maxDistance = 8): { roomCode: RoomCode; zone: GazeZone } | null {
    const scale = BODY_SHAPES.female.height / SCULPT_HEIGHT;
    const { origin, direction } = raycaster.ray;
    const dirLenSq = direction.x * direction.x + direction.z * direction.z;
    if (dirLenSq < 1e-4) return null;

    let bestDist = maxDistance;
    let best: { roomCode: RoomCode; zone: GazeZone } | null = null;
    for (const nurse of this.nurses) {
      const pos = nurse.rig.object.position;
      const t = ((pos.x - origin.x) * direction.x + (pos.z - origin.z) * direction.z) / dirLenSq;
      if (t < 0.25 || t > bestDist) continue;
      const hitX = origin.x + direction.x * t;
      const hitY = origin.y + direction.y * t;
      const hitZ = origin.z + direction.z * t;
      const radial = Math.hypot(hitX - pos.x, hitZ - pos.z);
      if (radial > 0.34) continue;
      const sculptY = (hitY - pos.y) / scale;
      let zone: GazeZone | null = null;
      if (sculptY >= 1.06 && sculptY <= 1.44) zone = 'chest';
      else if (sculptY >= 0.64 && sculptY < 1.06) zone = 'lower';
      if (!zone) continue;
      bestDist = t;
      best = { roomCode: nurse.room.code, zone };
    }
    return best;
  }

  update(
    dt: number,
    elapsed: number,
    examRooms: ReadonlySet<RoomCode>,
    viewer: THREE.Vector3,
    busyTargets?: ReadonlyMap<RoomCode, THREE.Vector3>,
  ): void {
    for (const nurse of this.nurses) {
      const wantClosed: 0 | 1 = examRooms.has(nurse.room.code) ? 1 : 0;
      const needsPull = Math.abs(nurse.curtain.currentProgress - wantClosed) > 0.01;

      if (!needsPull && (nurse.state === 'pulling' || nurse.state === 'to-curtain')) {
        // A patient can close the screen while the nurse is en route or opening it.
        nurse.pullTarget = wantClosed;
        nurse.rig.setCurtainPulling(false);
        nurse.state = 'returning';
      } else if (needsPull && nurse.pullTarget !== wantClosed) {
        nurse.pullTarget = wantClosed;
        if (nurse.state === 'idle' || nurse.state === 'returning') {
          nurse.state = 'to-curtain';
        }
      } else if (needsPull && nurse.state === 'idle') {
        nurse.pullTarget = wantClosed;
        nurse.state = 'to-curtain';
      }

      if (nurse.blockTimer > 0) {
        nurse.blockTimer = Math.max(0, nurse.blockTimer - dt);
      }

      const pos = nurse.rig.object.position;
      if (nurse.room.code === this.supplyRoom && this.urologyStop && !needsPull &&
          (nurse.state === 'idle' || nurse.state === 'returning')) {
        const path = urologyNursePath(nurse.room, this.urologyStop, this.supplyRoom === '103' ? pos.x : Math.max(nurse.trackX, Math.min(pos.x, nurse.room.desk.x + 0.96)));
        const waypoint = path[this.urologyWaypoint];
        if (waypoint && this.stepToward(nurse, waypoint.x, waypoint.z, dt, 1.65, 0.035)) {
          this.urologyWaypoint++;
        }
        this.urologyArrived = this.urologyWaypoint >= path.length;
        nurse.state = 'returning';
        nurse.rig.setCurtainPulling(false);
        nurse.rig.setWalking(!this.urologyArrived, 1);
        if (this.urologyArrived) {
          const room = nurse.room;
          const focus = this.urologyStop === 'desk' || this.urologyStop === 'store' ? room.desk
            : room.code === '103' ? { x: -13.45, z: -10.91 }
            : this.urologyStop === 'sink' ? { x: 12.2, z: room.bounds.minZ }
            : this.urologyStop === 'tray' ? { x: room.couch.x - 0.79, z: room.couch.z + 0.43 }
            : this.urologyStop === 'handoff' ? { x: room.couch.x + room.facing * 0.56, z: room.couch.z }
              : room.couch;
          this.turnToward(nurse, Math.atan2(focus.x - pos.x, focus.z - pos.z), dt, 8);
        }
        nurse.rig.update(dt, elapsed, this.urologyArrived ? viewer : undefined);
        continue;
      }
      if (nurse.room.code === this.supplyRoom) this.urologyArrived = false;
      if (nurse.state === 'blocking') {
        const blockX = nurse.trackX;
        const blockZ = nurse.room.door.z;
        const needClearX = Math.abs(pos.x - blockX) > 0.35 && pos.z < nurse.homeZ + 0.2;
        const reached = this.stepToward(nurse, blockX, needClearX ? nurse.homeZ : blockZ, dt, WALK_SPEED * 1.18);
        nurse.rig.setWalking(!reached || needClearX, 1.05);
        nurse.rig.setCurtainPulling(false);
        if (reached && !needClearX) {
          this.turnToward(nurse, Math.atan2(viewer.x - pos.x, viewer.z - pos.z), dt, 9);
        }
        if (nurse.speakTimer > 0) {
          nurse.speakTimer = Math.max(0, nurse.speakTimer - dt);
          const syllable = Math.max(0, Math.sin(elapsed * 13 + nurse.homeX) * 0.55 + Math.sin(elapsed * 7.5) * 0.3);
          nurse.rig.setMouthPose({
            open: Math.min(1, syllable * 0.85),
            round: Math.sin(elapsed * 5.2) * 0.35,
            energy: Math.min(1, 0.35 + syllable * 0.55),
          });
        }
        if (nurse.blockTimer <= 0) {
          nurse.rig.setMouthPose({ open: 0, round: 0, energy: 0 });
          nurse.state = needsPull ? 'to-curtain' : 'returning';
        }
      } else if (nurse.state === 'to-curtain') {
        const edgeZ = nurse.curtain.leadingEdgeZ;
        // Walk clear north of the desk to the front rail first, then straight along the glass wall to `edgeZ`.
        const needClearX = Math.abs(pos.x - nurse.trackX) > 0.35 && Math.abs(edgeZ - nurse.homeZ) > 0.45;
        const targetX = nurse.trackX;
        const targetZ = needClearX ? nurse.homeZ : edgeZ;
        const reached = this.stepToward(nurse, targetX, targetZ, dt, WALK_SPEED);
        const arrived = reached && !needClearX;
        nurse.rig.setWalking(!arrived, 1.0);
        nurse.rig.setCurtainPulling(false);
        if (arrived) {
          nurse.state = 'pulling';
        }
      } else if (nurse.state === 'pulling') {
        const prevZ = pos.z;
        nurse.curtain.stepToward(dt, nurse.pullTarget, PULL_SPEED);
        const edgeZ = nurse.curtain.leadingEdgeZ;
        const dzMove = Math.abs(edgeZ - pos.z);
        pos.x += (nurse.trackX - pos.x) * Math.min(1, dt * 6);
        pos.z += (edgeZ - pos.z) * Math.min(1, dt * 7);
        // Face diagonally in the walking direction toward the curtain edge so legs step naturally forward!
        const dirZ = edgeZ >= prevZ ? 1 : -1;
        const pullYaw = Math.atan2(nurse.room.facing * 0.55, dirZ * 0.85);
        this.turnToward(nurse, pullYaw, dt, 6);
        // Keep legs actively walking step-by-step while sliding the curtain!
        nurse.rig.setWalking(dzMove > 0.015 || Math.abs(nurse.curtain.currentProgress - nurse.pullTarget) > 0.02, 0.78);
        nurse.rig.setCurtainPulling(true);
        if (Math.abs(nurse.curtain.currentProgress - nurse.pullTarget) <= 0.01) {
          nurse.rig.setCurtainPulling(false);
          nurse.rig.setWalking(false);
          nurse.state = 'returning';
        }
      } else if (nurse.state === 'returning') {
        // Slide back along the front glass rail to `homeZ` first so the return never clips through the desk.
        const needAlignZ = Math.abs(pos.z - nurse.homeZ) > 0.35 && Math.abs(pos.x - nurse.homeX) > 0.8;
        const targetX = needAlignZ ? nurse.trackX : nurse.homeX;
        const targetZ = nurse.homeZ;
        const reached = this.stepToward(nurse, targetX, targetZ, dt, WALK_SPEED * 0.94);
        const arrived = reached && !needAlignZ;
        nurse.rig.setWalking(!arrived, 0.95);
        nurse.rig.setCurtainPulling(false);
        if (arrived) {
          nurse.state = 'idle';
        }
      } else {
        nurse.rig.setWalking(false);
        nurse.rig.setCurtainPulling(false);
        if (nurse.speakTimer > 0) {
          nurse.speakTimer = Math.max(0, nurse.speakTimer - dt);
          const posNow = nurse.rig.object.position;
          this.turnToward(nurse, Math.atan2(viewer.x - posNow.x, viewer.z - posNow.z), dt, 7);
          const syllable = Math.max(0, Math.sin(elapsed * 13 + nurse.homeX) * 0.55 + Math.sin(elapsed * 7.5) * 0.3);
          nurse.rig.setMouthPose({
            open: Math.min(1, syllable * 0.85),
            round: Math.sin(elapsed * 5.2) * 0.35,
            energy: Math.min(1, 0.35 + syllable * 0.55),
          });
        } else {
          this.turnToward(nurse, nurse.homeYaw, dt, 4);
        }
      }

      const lookAt =
        nurse.state !== 'idle'
          ? undefined
          : nurse.speakTimer > 0
            ? viewer
            : (busyTargets?.get(nurse.room.code) ?? viewer);
      nurse.rig.update(dt, elapsed, lookAt);
    }
  }

  dispose(): void {
    for (const nurse of this.nurses) {
      nurse.rig.dispose();
    }
  }

  private stepToward(nurse: ChamberNurse, tx: number, tz: number, dt: number, speed: number, tolerance = 0.14): boolean {
    const pos = nurse.rig.object.position;
    const dx = tx - pos.x;
    const dz = tz - pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= tolerance) {
      pos.x = tx;
      pos.z = tz;
      return true;
    }
    const step = Math.min(dist, speed * dt);
    pos.x += (dx / dist) * step;
    pos.z += (dz / dist) * step;
    this.turnToward(nurse, Math.atan2(dx, dz), dt, 9);
    return dist - step <= tolerance;
  }

  private turnToward(nurse: ChamberNurse, yaw: number, dt: number, rate: number): void {
    const rot = nurse.rig.object.rotation;
    const diff = Math.atan2(Math.sin(yaw - rot.y), Math.cos(yaw - rot.y));
    rot.y += diff * (1 - Math.exp(-dt * rate));
  }
}

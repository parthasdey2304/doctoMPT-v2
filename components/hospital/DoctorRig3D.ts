/**
 * Articulated 3D staff member. Local +Z is the front and the feet stand on y = 0.
 * Pose changes only touch transforms and morph weights, so animating costs no geometry work.
 */
import * as THREE from 'three';
import type { MouthPose } from '@/lib/lip-sync';
import {
  BODY_SHAPES, CHARACTER_LOOKS, HEAD_PIVOT_Y, REST_POSES, SCULPT_HEIGHT,
  type CharacterLook, type StaffId,
} from './DoctorBodyProfiles';
import { JAW_DROP, LID_OPEN, LID_SHUT, MOUTH_Y, buildHead, type HeadParts } from './rig-head';
import { addLegs, buildArm, type ArmParts } from './rig-limbs';
import { createRigMaterials, type RigMaterials } from './rig-materials';
import { addTorso } from './rig-outfit';
import { SculptBatch, smoothstep } from './rig-sculpt';
import { footwear, stocking, trousers } from './visitor-builds';
import type { Vec2 } from './hospital-layout';

export interface DoctorRigOptions {
  /** Start seated at the desk chair; stands up automatically during exams. */
  startSeated?: boolean;
  /** Carry a slim medical clipboard/tablet when standing at the desk. */
  hasClipboard?: boolean;
  /** Custom look override (e.g. female nurse in pink T-shirt and pants sharing the doctor body). */
  lookOverride?: CharacterLook;
}

const { clamp, degToRad } = THREE.MathUtils;

const MAX_HEAD_YAW = degToRad(28);
const MAX_HEAD_PITCH = degToRad(12);
const MAX_EYE_YAW = degToRad(16);
const MAX_EYE_PITCH = degToRad(10);
/** Past this bearing the player is behind the shoulder, so the head returns to rest. */
const LOOK_BEARING = degToRad(105);
const LOOK_RANGE = 10;
const BLINK_SECONDS = 0.17;
/** Without a fresh pose for this long the mouth closes, so a dropped audio stream never leaves it hanging open. */
const POSE_TIMEOUT = 0.4;
/** Face centre, between mouth and eyes, above the head pivot. */
const FACE_Y = MOUTH_Y + 0.045;

const damp = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

export class DoctorRig3D {
  readonly object = new THREE.Group();
  /** Invisible capsule for hover and click picking. */
  readonly hitTarget: THREE.Mesh;

  private readonly materials: RigMaterials = createRigMaterials();
  private readonly scale: number;
  private readonly upperBody = new THREE.Group();
  private readonly standingLegs = new THREE.Group();
  private readonly seatedLegs = new THREE.Group();
  private readonly walkLegs: {
    pelvis: THREE.Bone;
    hips: [THREE.Bone, THREE.Bone];
    knees: [THREE.Bone, THREE.Bone];
    feet: [THREE.Bone, THREE.Bone];
  } | null = null;
  private readonly chest = new THREE.Group();
  private readonly head: HeadParts;
  private readonly arms: ArmParts[];
  private readonly clipboard: THREE.Group | null;
  private readonly sitDrop: number;
  private readonly startSeated: boolean;
  private restPos: { x: number; z: number } | null = null;
  private restYaw = 0;
  private examTarget: { x: number; z: number; standX: number; standZ: number } | null = null;
  private examining = false;
  private walking = false;
  private walkSpeedScale = 1;
  private walkPhase = 0;
  private walkBlend = 0;
  private curtainPulling = false;
  private sitBlend = 0;
  /** Offsets breathing, blinking and gestures so the staff never move in unison. */
  private readonly phase: number;
  private readonly target: MouthPose = { open: 0, round: 0, energy: 0 };
  private readonly mouth: MouthPose = { open: 0, round: 0, energy: 0 };
  private poseAge = Infinity;
  /** Slow envelope of `energy`, which drives the body rather than the lips. */
  private emphasis = 0;
  private headYaw = 0;
  private headPitch = 0;
  private blinkIn: number;
  private blinkTime = BLINK_SECONDS;

  constructor(id: StaffId, index: number, options: DoctorRigOptions = {}) {
    const look = options.lookOverride ?? CHARACTER_LOOKS[id];
    const body = BODY_SHAPES[look.gender];
    const m = this.materials;
    this.scale = body.height / SCULPT_HEIGHT;
    this.phase = index * 1.7;
    this.blinkIn = 1 + index * 0.55;
    this.startSeated = Boolean(options.startSeated);
    this.sitBlend = this.startSeated ? 1 : 0;
    this.sitDrop = look.gender === 'female' ? 0.29 : 0.32;

    const figure = new THREE.Group();
    figure.scale.setScalar(this.scale);

    // Sculpted trouser/shoe materials for seated doctors and walking nurses.
    const clothMat = new THREE.MeshStandardMaterial({ color: look.trousers, roughness: 0.88 });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: look.gender === 'male' ? '#271c19' : '#191d24',
      roughness: 0.38,
    });
    const soleMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.9 });

    if (look.role === 'nurse') {
      // Exact same one-piece sculpted female trousers, hips, glutes, stockings & shoes as female doctors,
      // skinned onto a 7-bone leg skeleton so the nurse walks smoothly with zero seams or mini-skirt look!
      const PELVIS = 0;
      const THIGH = 1;
      const SHIN = 3;
      const FOOT = 5;
      const HIP_Y = 0.9;
      const KNEE_Y = 0.49;
      const ANKLE_Y = 0.08;
      const HIP_BEND: readonly [number, number] = [0.69, 0.945];
      const legX = body.legX;

      const pelvisBone = new THREE.Bone();
      pelvisBone.position.set(0, 0.96, 0);
      const hips: THREE.Bone[] = [];
      const knees: THREE.Bone[] = [];
      const feet: THREE.Bone[] = [];
      for (const side of [-1, 1] as const) {
        const hip = new THREE.Bone();
        hip.position.set(side * legX, HIP_Y - 0.96, 0);
        const knee = new THREE.Bone();
        knee.position.set(0, KNEE_Y - HIP_Y, 0);
        const foot = new THREE.Bone();
        foot.position.set(0, ANKLE_Y - KNEE_Y, 0);
        knee.add(foot);
        hip.add(knee);
        pelvisBone.add(hip);
        hips.push(hip);
        knees.push(knee);
        feet.push(foot);
      }
      const bones = [pelvisBone, hips[0], hips[1], knees[0], knees[1], feet[0], feet[1]];
      this.standingLegs.add(pelvisBone);
      pelvisBone.updateMatrixWorld(true);
      const skeleton = new THREE.Skeleton(bones);

      const skinGeom = (
        geom: THREE.BufferGeometry,
        weigh: (x: number, y: number, z: number) => readonly [number, number, number, number?, number?],
      ) => {
        geom.deleteAttribute('uv');
        const pos = geom.getAttribute('position');
        const si: number[] = [];
        const sw: number[] = [];
        for (let i = 0; i < pos.count; i += 1) {
          const [a, b, share, c = 0, extra = 0] = weigh(pos.getX(i), pos.getY(i), pos.getZ(i));
          si.push(a, b, c, 0);
          sw.push(1 - (share + extra), share, extra, 0);
        }
        geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
        geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
        return geom;
      };

      const pantsMesh = new THREE.SkinnedMesh(
        skinGeom(trousers(look.gender, 1.02), (x, y, z) => {
          const idx = x < 0 ? 0 : 1;
          if (y < 0.58) return [SHIN + idx, THIGH + idx, smoothstep(y, KNEE_Y - 0.065, KNEE_Y + 0.065)];
          const front = smoothstep(z, -0.08, 0.09);
          const share = 1 - smoothstep(y, HIP_BEND[0] + 0.11 * front, HIP_BEND[1] - 0.02 * front);
          const right = smoothstep(x, -legX * 0.8, legX * 0.8);
          return [PELVIS, THIGH, share * (1 - right), THIGH + 1, share * right];
        }),
        clothMat,
      );
      pantsMesh.bind(skeleton, new THREE.Matrix4());
      pantsMesh.frustumCulled = false;
      this.standingLegs.add(pantsMesh);

      const sockMat = new THREE.MeshStandardMaterial({ color: '#24272e', roughness: 0.9 });
      ([-1, 1] as const).forEach((side, idx) => {
        const sockMesh = new THREE.SkinnedMesh(
          skinGeom(stocking(look.gender, side), (_x, y) => [FOOT + idx, SHIN + idx, smoothstep(y, 0.067, 0.126)]),
          sockMat,
        );
        sockMesh.bind(skeleton, new THREE.Matrix4());
        sockMesh.frustumCulled = false;
        const shoeMesh = new THREE.SkinnedMesh(
          skinGeom(footwear(look.gender, side, false), () => [FOOT + idx, FOOT + idx, 0]),
          shoeMat,
        );
        shoeMesh.bind(skeleton, new THREE.Matrix4());
        shoeMesh.frustumCulled = false;
        this.standingLegs.add(sockMesh, shoeMesh);
      });

      this.walkLegs = {
        pelvis: pelvisBone,
        hips: [hips[0], hips[1]],
        knees: [knees[0], knees[1]],
        feet: [feet[0], feet[1]],
      };
    } else {
      const legs = new SculptBatch();
      addLegs(legs, m, look, body);
      legs.flush(this.standingLegs);
    }
    figure.add(this.standingLegs);
    const thighY = 0.86 - this.sitDrop;
    const shinH = Math.max(0.32, thighY - 0.055);
    const legR = look.gender === 'female' ? 0.068 : 0.074;
    for (const side of [-1, 1]) {
      const lx = side * body.legX;
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(legR, 0.32, 4, 12), clothMat);
      thigh.rotation.x = Math.PI / 2;
      thigh.position.set(lx, thighY, 0.21);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(legR * 0.86, legR * 0.68, shinH, 12), clothMat);
      shin.position.set(lx, 0.055 + shinH / 2, 0.39);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.055, 0.21), shoeMat);
      shoe.position.set(lx, 0.032, 0.45);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.016, 0.22), soleMat);
      sole.position.set(lx, 0.008, 0.45);
      this.seatedLegs.add(thigh, shin, shoe, sole);
    }
    this.seatedLegs.visible = this.startSeated;
    figure.add(this.seatedLegs);

    const torso = new SculptBatch();
    addTorso(torso, m, look, body);
    torso.flush(this.chest);
    this.upperBody.add(this.chest);
    this.upperBody.position.y = this.startSeated ? -this.sitDrop : 0;

    const pose = REST_POSES[look.pose];
    this.arms = [
      buildArm(this.upperBody, m, look, body, 1, pose.left),
      buildArm(this.upperBody, m, look, body, -1, pose.right),
    ];

    if (options.hasClipboard) {
      this.clipboard = new THREE.Group();
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.26, 0.014),
        new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.55 }),
      );
      const paper = new THREE.Mesh(
        new THREE.BoxGeometry(0.175, 0.22, 0.004),
        new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.9 }),
      );
      paper.position.z = 0.009;
      const clip = new THREE.Mesh(
        new THREE.BoxGeometry(0.068, 0.022, 0.018),
        new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.65, roughness: 0.3 }),
      );
      clip.position.set(0, 0.115, 0.008);
      this.clipboard.add(board, paper, clip);
      this.clipboard.position.set(-0.02, -0.055, 0.085);
      this.clipboard.rotation.set(-0.55, 0.18, 0.05);
      this.arms[0].hand.add(this.clipboard);
    } else {
      this.clipboard = null;
    }

    this.head = buildHead(look, m);
    this.head.group.position.set(0, HEAD_PIVOT_Y, 0.004);
    this.head.group.rotation.order = 'YXZ';
    this.upperBody.add(this.head.group);
    figure.add(this.upperBody);

    const radius = 0.3;
    this.hitTarget = new THREE.Mesh(
      new THREE.CapsuleGeometry(radius, body.height - radius * 2, 4, 12), new THREE.MeshBasicMaterial(),
    );
    this.hitTarget.position.y = body.height / 2;
    // Raycasts ignore `visible`, so the capsule is pickable without ever being drawn.
    this.hitTarget.visible = false;
    this.object.add(figure, this.hitTarget);
    this.applyArms(0, 0);
  }

  /** Live mouth shape from the lip-sync engine; call every frame while the character speaks. */
  setMouthPose(pose: MouthPose): void {
    this.target.open = clamp(pose.open, 0, 1);
    this.target.round = clamp(pose.round, -1, 1);
    this.target.energy = clamp(pose.energy, 0, 1);
    this.poseAge = 0;
  }

  /** World position of the face, for framing the consultation camera. */
  facePosition(out = new THREE.Vector3()): THREE.Vector3 {
    const { position, rotation } = this.object;
    const forward = 0.08 * this.scale;
    return out.set(
      position.x + Math.sin(rotation.y) * forward,
      position.y + (HEAD_PIVOT_Y + FACE_Y) * this.scale,
      position.z + Math.cos(rotation.y) * forward,
    );
  }

  /** Records the doctor's resting desk position & yaw so returning after an exam lands cleanly. */
  captureRestPose(): void {
    this.restPos = { x: this.object.position.x, z: this.object.position.z };
    this.restYaw = this.object.rotation.y;
  }

  /** Switches between desk mode (sitting or standing with tablet) and examining a patient on the bed. */
  setExamining(examining: boolean, bedPos?: Vec2, standOffsetX = 0): void {
    this.examining = examining;
    if (examining && bedPos) {
      if (!this.restPos) this.captureRestPose();
      this.examTarget = {
        x: bedPos.x,
        z: bedPos.z,
        standX: bedPos.x + standOffsetX,
        standZ: bedPos.z,
      };
    } else if (!examining) {
      this.examTarget = null;
    }
  }

  get isExamining(): boolean {
    return this.examining;
  }

  /** Used by room nurses while walking across the chamber (`speedScale` slows steps while pulling curtains). */
  setWalking(walking: boolean, speedScale = 1): void {
    this.walking = walking;
    this.walkSpeedScale = speedScale;
  }

  /** Raises the arm toward the curtain track while physically pulling the privacy curtain. */
  setCurtainPulling(pulling: boolean): void {
    this.curtainPulling = pulling;
  }

  /** `elapsed` is the running clock in seconds; the character looks at `lookAt` when it is in view. */
  update(dt: number, elapsed: number, lookAt?: Readonly<THREE.Vector3>): void {
    this.updateActivity(dt);
    this.updateMouth(dt);
    // While examining a patient on the bed or pulling the curtain, keep head focused on the task.
    this.updateHead(dt, elapsed, this.examining || this.curtainPulling ? undefined : lookAt);
    this.updateBlink(dt);

    const walkTarget = this.walking ? 1 : 0;
    this.walkBlend += (walkTarget - this.walkBlend) * damp(dt, 7.5);
    if (this.walkBlend > 0.01) {
      this.walkPhase += dt * 4.8 * this.walkSpeedScale;
    }

    const breath = Math.sin(elapsed * 1.45 + this.phase);
    const walkBob = Math.abs(Math.sin(this.walkPhase)) * 0.022 * this.walkBlend;
    this.upperBody.position.y = -this.sitDrop * this.sitBlend + walkBob;
    this.chest.scale.set(1 + breath * 0.003, 1 + breath * 0.0012, 1 + breath * 0.012);
    this.upperBody.rotation.z =
      Math.sin(this.walkPhase) * 0.02 * this.walkBlend +
      Math.sin(elapsed * 0.42 + this.phase) * 0.004 * (1 - this.walkBlend);
    this.upperBody.rotation.x = 0.03 * this.walkBlend;

    if (this.walkLegs) {
      this.walkLegs.pelvis.rotation.y = Math.sin(this.walkPhase) * 0.045 * this.walkBlend;
      for (const i of [0, 1] as const) {
        const cycle = this.walkPhase + i * Math.PI;
        const swing = Math.sin(cycle);
        const lift = Math.max(0, Math.cos(cycle + 0.35)) ** 2;
        const hip = -(0.03 + 0.34 * swing + 0.11 * lift) * this.walkBlend;
        const knee = (0.05 + 0.76 * lift) * this.walkBlend;
        const foot = -(hip + knee) * 0.8;
        this.walkLegs.hips[i].rotation.x = hip;
        this.walkLegs.knees[i].rotation.x = knee;
        this.walkLegs.feet[i].rotation.x = foot;
      }
    }

    this.applyArms(elapsed, breath);
  }

  private updateActivity(dt: number): void {
    const targetSit = this.startSeated && !this.examining ? 1 : 0;
    this.sitBlend += (targetSit - this.sitBlend) * damp(dt, 6);
    const seatedNow = this.sitBlend > 0.45;
    this.upperBody.position.y = -this.sitDrop * this.sitBlend;
    this.seatedLegs.visible = seatedNow;
    this.standingLegs.visible = !seatedNow;
    if (this.clipboard) this.clipboard.visible = !this.examining;

    if (this.examining && this.examTarget) {
      const move = damp(dt, 2.4);
      this.object.position.x += (this.examTarget.standX - this.object.position.x) * move;
      this.object.position.z += (this.examTarget.standZ - this.object.position.z) * move;
      const goalYaw = Math.atan2(
        this.examTarget.x - this.object.position.x,
        this.examTarget.z - this.object.position.z,
      );
      const diff = Math.atan2(Math.sin(goalYaw - this.object.rotation.y), Math.cos(goalYaw - this.object.rotation.y));
      this.object.rotation.y += diff * damp(dt, 5);
    } else if (this.restPos) {
      const dist = Math.hypot(this.restPos.x - this.object.position.x, this.restPos.z - this.object.position.z);
      if (dist > 0.01) {
        const move = damp(dt, 2.6);
        this.object.position.x += (this.restPos.x - this.object.position.x) * move;
        this.object.position.z += (this.restPos.z - this.object.position.z) * move;
      }
      const diff = Math.atan2(Math.sin(this.restYaw - this.object.rotation.y), Math.cos(this.restYaw - this.object.rotation.y));
      if (Math.abs(diff) > 0.01 && !this.examining) {
        this.object.rotation.y += diff * damp(dt, 3.2);
      }
    }
  }

  dispose(): void {
    this.object.removeFromParent();
    const shared = new Set<THREE.Material>(Object.values(this.materials));
    const extras = new Set<THREE.Material>();
    this.object.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose();
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) if (!shared.has(mat)) extras.add(mat);
      }
    });
    for (const material of shared) material.dispose();
    for (const material of extras) material.dispose();
  }

  private updateMouth(dt: number): void {
    const { target, mouth } = this;
    this.poseAge += dt;
    const live = this.poseAge < POSE_TIMEOUT;
    // Quick enough to keep up with syllables; closing on silence is gentler.
    const follow = damp(dt, live ? 26 : 9);
    mouth.open += ((live ? target.open : 0) - mouth.open) * follow;
    mouth.round += ((live ? target.round : 0) - mouth.round) * follow;
    mouth.energy += ((live ? target.energy : 0) - mouth.energy) * follow;
    this.emphasis += (mouth.energy - this.emphasis) * damp(dt, mouth.energy > this.emphasis ? 5 : 1.8);

    const { face, jaw } = this.head;
    const weights = face.morphTargetInfluences;
    if (weights) {
      weights[0] = mouth.open;
      weights[1] = Math.max(0, mouth.round);
      weights[2] = Math.max(0, -mouth.round);
    }
    jaw.rotation.x = mouth.open * JAW_DROP;
  }

  private updateBlink(dt: number): void {
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      this.blinkIn = 3.5 + Math.random() * 2;
      this.blinkTime = 0;
    }
    this.blinkTime = Math.min(BLINK_SECONDS, this.blinkTime + dt);
    const t = this.blinkTime / BLINK_SECONDS;
    const shut = t < 0.4 ? THREE.MathUtils.smoothstep(t, 0, 0.4) : 1 - THREE.MathUtils.smoothstep(t, 0.4, 1);
    // Lids follow the gaze slightly, as real ones do.
    const open = LID_OPEN + this.head.gazes[0].rotation.x * 0.5;
    for (const lid of this.head.upperLids) lid.rotation.x = open + (LID_SHUT - open) * shut;
  }

  private updateHead(dt: number, elapsed: number, lookAt?: Readonly<THREE.Vector3>): void {
    let yaw = 0;
    let pitch = 0;
    if (lookAt) {
      const { position, rotation } = this.object;
      const dx = lookAt.x - position.x;
      const dz = lookAt.z - position.z;
      const distance = Math.hypot(dx, dz);
      const bearing = Math.atan2(dx, dz) - rotation.y;
      const wrapped = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      if (distance < LOOK_RANGE && distance > 0.2 && Math.abs(wrapped) < LOOK_BEARING) {
        const eyeY = position.y + (HEAD_PIVOT_Y + 0.127) * this.scale;
        yaw = wrapped;
        // Positive rotation about X tips the face down.
        pitch = Math.atan2(eyeY - lookAt.y, distance);
      }
    }
    const turn = damp(dt, 4.5);
    this.headYaw += (clamp(yaw, -MAX_HEAD_YAW, MAX_HEAD_YAW) - this.headYaw) * turn;
    this.headPitch += (clamp(pitch, -MAX_HEAD_PITCH, MAX_HEAD_PITCH) - this.headPitch) * turn;

    const { emphasis, phase } = this;
    const nod = emphasis * (0.028 * Math.sin(elapsed * 5.1 + phase) + 0.018 * Math.sin(elapsed * 2.3));
    const { group, gazes } = this.head;
    group.rotation.set(
      clamp(this.headPitch + nod, -MAX_HEAD_PITCH, MAX_HEAD_PITCH),
      clamp(this.headYaw + Math.sin(elapsed * 0.5 + phase) * 0.015, -MAX_HEAD_YAW, MAX_HEAD_YAW),
      emphasis * 0.022 * Math.sin(elapsed * 1.7 + phase),
    );
    // The eyes cover whatever the neck has not, so eye contact lands before the head does.
    const eyeTurn = damp(dt, 14);
    const eyeYaw = clamp(yaw - this.headYaw, -MAX_EYE_YAW, MAX_EYE_YAW);
    const eyePitch = clamp(pitch - this.headPitch, -MAX_EYE_PITCH, MAX_EYE_PITCH);
    for (const gaze of gazes) {
      gaze.rotation.y += (eyeYaw - gaze.rotation.y) * eyeTurn;
      gaze.rotation.x += (eyePitch - gaze.rotation.x) * eyeTurn;
    }
  }

  private applyArms(elapsed: number, breath: number): void {
    const { emphasis, phase, sitBlend, examining, clipboard, walking, curtainPulling } = this;
    for (const { side, shoulder, elbow, hand, rest } of this.arms) {
      const [pitch, tilt, bend, inward] = rest;
      if (curtainPulling && side === -1) {
        // Right arm reaches up and forward to physically grip and slide the privacy curtain along its rail.
        const tug = Math.sin(elapsed * 5.2 + phase) * 0.08;
        shoulder.rotation.set(-1.38 + tug, 0, side * 0.14);
        elbow.rotation.set(-0.34, -side * 0.12, 0);
        hand.rotation.set(-0.2, 0, 0);
        continue;
      }
      if (walking && !curtainPulling) {
        const swing = Math.sin(this.walkPhase) * side * 0.28 * this.walkBlend;
        shoulder.rotation.set(swing, 0, side * (0.14 + breath * 0.004));
        elbow.rotation.set(-(0.26 + Math.max(0, -swing) * 0.28), -side * 0.12, 0);
        hand.rotation.set(0, 0, 0);
        continue;
      }
      if (examining) {
        // Gentle clinical bedside examination gesture facing the patient on the bed
        const examWave = Math.sin(elapsed * 2.1 + phase + side) * 0.12;
        shoulder.rotation.set(-0.36 + examWave * 0.6, 0, side * (0.16 + breath * 0.004));
        elbow.rotation.set(-(0.92 + examWave * 0.5), -side * 0.28, 0);
        hand.rotation.set(-0.14, side * 0.12, 0);
        continue;
      }
      if (clipboard && side === 1) {
        // Left hand holds medical clipboard/tablet steadily in front while glancing at it
        shoulder.rotation.set(-0.24, 0, side * 0.17);
        elbow.rotation.set(-(1.34 + Math.sin(elapsed * 0.9 + phase) * 0.04), -side * 0.36, 0);
        hand.rotation.set(-0.18, 0.22, 0);
        continue;
      }
      if (clipboard && side === -1) {
        // Right hand gently taps/notes on the tablet periodically
        const tap = Math.max(0, Math.sin(elapsed * 2.8 + phase)) * 0.16;
        shoulder.rotation.set(-0.2 + tap * 0.25, 0, side * 0.19);
        elbow.rotation.set(-(1.22 + tap * 0.5), -side * 0.52, 0);
        hand.rotation.set(-0.12 + tap * 0.2, -0.18, 0);
        continue;
      }
      const deskLean = sitBlend * 0.22;
      // The left hand leads; the right follows out of step at half strength.
      const lift = emphasis * (side === 1 ? 1 : 0.5) * (0.65 + 0.35 * Math.sin(elapsed * 2.7 + phase + side));
      shoulder.rotation.set(pitch - deskLean - lift * 0.16, 0, side * (tilt + breath * 0.004));
      elbow.rotation.set(-(bend - sitBlend * 0.18 + lift * 0.34), -side * (inward - lift * 0.32), 0);
      hand.rotation.set(-lift * 0.18, side * lift * 0.5, 0);
    }
  }
}

/**
 * Articulated 3D staff member. Local +Z is the front and the feet stand on y = 0.
 * Pose changes only touch transforms and morph weights, so animating costs no geometry work.
 */
import * as THREE from 'three';
import type { MouthPose } from '@/lib/lip-sync';
import {
  BODY_SHAPES, CHARACTER_LOOKS, HEAD_PIVOT_Y, REST_POSES, SCULPT_HEIGHT, type StaffId,
} from './DoctorBodyProfiles';
import { JAW_DROP, LID_OPEN, LID_SHUT, MOUTH_Y, buildHead, type HeadParts } from './rig-head';
import { addLegs, buildArm, type ArmParts } from './rig-limbs';
import { createRigMaterials, type RigMaterials } from './rig-materials';
import { addTorso } from './rig-outfit';
import { SculptBatch } from './rig-sculpt';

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
  private readonly chest = new THREE.Group();
  private readonly head: HeadParts;
  private readonly arms: ArmParts[];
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

  constructor(id: StaffId, index: number) {
    const look = CHARACTER_LOOKS[id];
    const body = BODY_SHAPES[look.gender];
    const m = this.materials;
    this.scale = body.height / SCULPT_HEIGHT;
    this.phase = index * 1.7;
    this.blinkIn = 1 + index * 0.55;

    const figure = new THREE.Group();
    figure.scale.setScalar(this.scale);
    const legs = new SculptBatch();
    addLegs(legs, m, look, body);
    legs.flush(figure);

    const torso = new SculptBatch();
    addTorso(torso, m, look, body);
    torso.flush(this.chest);
    this.upperBody.add(this.chest);

    const pose = REST_POSES[look.pose];
    this.arms = [
      buildArm(this.upperBody, m, look, body, 1, pose.left),
      buildArm(this.upperBody, m, look, body, -1, pose.right),
    ];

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

  /** `elapsed` is the running clock in seconds; the character looks at `lookAt` when it is in view. */
  update(dt: number, elapsed: number, lookAt?: Readonly<THREE.Vector3>): void {
    this.updateMouth(dt);
    this.updateHead(dt, elapsed, lookAt);
    this.updateBlink(dt);

    const breath = Math.sin(elapsed * 1.45 + this.phase);
    this.chest.scale.set(1 + breath * 0.003, 1 + breath * 0.0012, 1 + breath * 0.012);
    this.upperBody.rotation.z = Math.sin(elapsed * 0.42 + this.phase) * 0.004;
    this.applyArms(elapsed, breath);
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose();
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    for (const material of Object.values(this.materials)) material.dispose();
    const { material } = this.hitTarget;
    for (const entry of Array.isArray(material) ? material : [material]) entry.dispose();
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
    const { emphasis, phase } = this;
    for (const { side, shoulder, elbow, hand, rest } of this.arms) {
      const [pitch, tilt, bend, inward] = rest;
      // The left hand leads; the right follows out of step at half strength.
      const lift = emphasis * (side === 1 ? 1 : 0.5) * (0.65 + 0.35 * Math.sin(elapsed * 2.7 + phase + side));
      shoulder.rotation.set(pitch - lift * 0.16, 0, side * (tilt + breath * 0.004));
      elbow.rotation.set(-(bend + lift * 0.34), -side * (inward - lift * 0.32), 0);
      hand.rotation.set(-lift * 0.18, side * lift * 0.5, 0);
    }
  }
}

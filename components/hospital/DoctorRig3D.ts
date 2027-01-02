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
import { JAW_DROP, LID_OPEN, LID_SHUT, MOUTH_Y, STAFF_HEAD_OFFSET_Z, buildHead, type HeadParts } from './rig-head';
import { addLegs, buildArm, type ArmParts } from './rig-limbs';
import { createRigMaterials, type RigMaterials } from './rig-materials';
import { NURSE_HEM_Y, NURSE_WAIST_Y, addTorso } from './rig-outfit';
import { Profile, SculptBatch, loftProfile, smoothstep } from './rig-sculpt';
import { footwear, stocking, trousers } from './visitor-builds';
import { GynExam } from './GynExam';
import { reachExamArm } from './urology-exam';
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
const STOOL_LEAN = 0.2;
const SEATED_HIP_Y = 0.86;
/** Face centre, between mouth and eyes, above the head pivot. */
const FACE_Y = MOUTH_Y + 0.045;

const damp = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

/** Shared nurse leg/sock/shoe skinned geometries built once across all 8 nurses. */
interface SharedNurseLegs {
  pants: THREE.BufferGeometry;
  socks: [THREE.BufferGeometry, THREE.BufferGeometry];
  shoes: [THREE.BufferGeometry, THREE.BufferGeometry];
}
let cachedNurseLegs: SharedNurseLegs | null = null;
const SHARED_GEOMS = new Set<THREE.BufferGeometry>();

function getSharedNurseLegs(gender: 'male' | 'female', legX: number): SharedNurseLegs {
  if (cachedNurseLegs) return cachedNurseLegs;
  const PELVIS = 0;
  const THIGH = 1;
  const SHIN = 3;
  const FOOT = 5;
  const KNEE_Y = 0.49;
  const HIP_BEND: readonly [number, number] = [0.69, NURSE_HEM_Y - 0.015];
  const WAIST = 7;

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
      const base = 1 - (share + extra);
      const waist = a === PELVIS ? base * smoothstep(pos.getY(i), 0.85, HIP_BEND[1]) : 0;
      si.push(a, b, c, WAIST);
      sw.push(base - waist, share, extra, waist);
    }
    geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    SHARED_GEOMS.add(geom);
    return geom;
  };

  const pants = skinGeom(trousers(gender, NURSE_WAIST_Y), (x, y, z) => {
    const idx = x < 0 ? 0 : 1;
    if (y < 0.58) return [SHIN + idx, THIGH + idx, smoothstep(y, KNEE_Y - 0.065, KNEE_Y + 0.065)];
    const front = smoothstep(z, -0.08, 0.09);
    const share = 1 - smoothstep(y, HIP_BEND[0] + 0.11 * front, HIP_BEND[1] - 0.02 * front);
    const right = smoothstep(x, -legX * 0.8, legX * 0.8);
    return [PELVIS, THIGH, share * (1 - right), THIGH + 1, share * right];
  });
  const socks: [THREE.BufferGeometry, THREE.BufferGeometry] = [
    skinGeom(stocking(gender, -1), (_x, y) => [FOOT, SHIN, smoothstep(y, 0.067, 0.126)]),
    skinGeom(stocking(gender, 1), (_x, y) => [FOOT + 1, SHIN + 1, smoothstep(y, 0.067, 0.126)]),
  ];
  const shoes: [THREE.BufferGeometry, THREE.BufferGeometry] = [
    skinGeom(footwear(gender, -1, false), () => [FOOT, FOOT, 0]),
    skinGeom(footwear(gender, 1, false), () => [FOOT + 1, FOOT + 1, 0]),
  ];
  cachedNurseLegs = { pants, socks, shoes };
  return cachedNurseLegs;
}

export class DoctorRig3D {
  readonly object = new THREE.Group();
  /** Invisible capsule for hover and click picking. */
  readonly hitTarget: THREE.Mesh;

  private readonly materials: RigMaterials = createRigMaterials();
  private readonly figure = new THREE.Group();
  private readonly scale: number;
  private readonly upperBody = new THREE.Group();
  private readonly standingLegs = new THREE.Group();
  private readonly seatedLegs = new THREE.Group();
  private readonly seatedLegGroups: { side: -1 | 1; group: THREE.Group }[] = [];
  private readonly seatedThighs: THREE.Mesh<THREE.CapsuleGeometry>[] = [];
  private readonly stoolWaist: THREE.Mesh | null;
  private readonly stoolOutfit: { original: THREE.Mesh; exam: THREE.Mesh }[] = [];
  readonly gynExam?: GynExam;
  private onStool = false;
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
  private readonly torch: THREE.Group;
  private readonly sitDrop: number;
  private readonly startSeated: boolean;
  private restPos: { x: number; z: number } | null = null;
  private restYaw = 0;
  private externalControl = false;
  private examTarget: { x: number; z: number; standX: number; standZ: number; seated?: boolean } | null = null;
  private examining = false;
  private walking = false;
  private walkSpeedScale = 1;
  private walkPhase = 0;
  private walkBlend = 0;
  private curtainPulling = false;
  private sitBlend = 0;
  /** Smooth 0->1 blend that raises arms into bedside exam pose only after arriving & facing the patient. */
  private examArmBlend = 0;
  private readonly approachSpeed: number;
  /** Bedside focus follows the player's pose once the clinician has arrived. */
  bedsideFocus: THREE.Object3D | null = null;
  urologyContactTarget?: THREE.Object3D;
  urologyInspectionTarget?: THREE.Object3D;
  urologyContact = false;
  mouthPosition() {
    return this.head.group.localToWorld(new THREE.Vector3(0, MOUTH_Y - 0.01, 0.076));
  }

  assistPoint?: THREE.Vector3;
  assistBlend = 0;
  specimenExam = false;
  gripTravel = 0;
  washing = false;
  urologyJarReach?: THREE.Vector3;
  urologyJarCarry = false;
  urologyOtherSupplyReach?: THREE.Vector3;
  urologyOtherSupplyCarry = false;
  urologyJarPoseBlend = 1;
  private urologyReachTime = 0;
  private urologyInspectionBlend = 0;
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
    this.approachSpeed = id === '302' ? 1.8 : 1.25;
    const look = options.lookOverride ?? CHARACTER_LOOKS[id];
    const body = BODY_SHAPES[look.gender];
    const m = this.materials;
    this.scale = body.height / SCULPT_HEIGHT;
    this.phase = index * 1.7;
    this.blinkIn = 1 + index * 0.55;
    this.startSeated = Boolean(options.startSeated);
    this.sitBlend = this.startSeated ? 1 : 0;
    this.sitDrop = look.gender === 'female' ? 0.24 : 0.27;

    const figure = this.figure;
    figure.scale.setScalar(this.scale);

    // Sculpted trouser/shoe materials for seated doctors and walking nurses.
    const clothMat = new THREE.MeshStandardMaterial({ color: look.trousers, roughness: 0.88 });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: look.gender === 'male' ? '#271c19' : '#191d24',
      roughness: 0.38,
    });
    const sockMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.9 });
    const soleMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.9 });

    if (look.role === 'nurse') {
      // The covered waistband follows the scrub top, including its breathing scale.
      const PELVIS = 0;
      const THIGH = 1;
      const SHIN = 3;
      const FOOT = 5;
      const HIP_Y = 0.9;
      const KNEE_Y = 0.49;
      const ANKLE_Y = 0.08;
      const HIP_BEND: readonly [number, number] = [0.69, NURSE_HEM_Y - 0.015];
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
      const waistBone = new THREE.Bone();
      this.chest.add(waistBone);
      const bones = [pelvisBone, hips[0], hips[1], knees[0], knees[1], feet[0], feet[1], waistBone];
      this.standingLegs.add(pelvisBone);
      pelvisBone.updateMatrixWorld(true);
      const skeleton = new THREE.Skeleton(bones);
      const sharedLegs = getSharedNurseLegs(look.gender, legX);
      const legBounds = new THREE.Sphere(new THREE.Vector3(0, 0.55, 0), 0.9);

      const pantsMesh = new THREE.SkinnedMesh(sharedLegs.pants, clothMat);
      pantsMesh.bind(skeleton, new THREE.Matrix4());
      pantsMesh.boundingSphere = legBounds;
      this.standingLegs.add(pantsMesh);

      ([0, 1] as const).forEach((idx) => {
        const sockMesh = new THREE.SkinnedMesh(sharedLegs.socks[idx], sockMat);
        sockMesh.bind(skeleton, new THREE.Matrix4());
        sockMesh.boundingSphere = legBounds;
        const shoeMesh = new THREE.SkinnedMesh(sharedLegs.shoes[idx], shoeMat);
        shoeMesh.bind(skeleton, new THREE.Matrix4());
        shoeMesh.boundingSphere = legBounds;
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
    const thighY = SEATED_HIP_Y - this.sitDrop;
    const isFemale = look.gender === 'female';
    const thighTopR = isFemale ? 0.09 : 0.082;
    const kneeR = isFemale ? 0.065 : 0.066;
    const calfR = isFemale ? 0.058 : 0.058;
    const ankleR = isFemale ? 0.044 : 0.048;
    const legPivotZ = 0.02;
    // Extend knee past the front edge of the 0.46m office chair cushion (z ≈ 0.24) before curving down.
    const kneeLocalZ = 0.34;

    // Seamless clothed seated trouser pelvis & waistband that rises inside the shirt/blouse hem
    // (1.008 - sitDrop) so there is never an empty gap between the top and the seated thighs.
    const waistBottomY = thighY - 0.072;
    const waistTopY = 1.035 - this.sitDrop;
    const hipW = isFemale ? 0.168 : 0.152;
    const waistW = isFemale ? 0.146 : 0.142;
    const seatedPelvisProfile = new Profile([
      [waistBottomY, hipW * 0.9, -0.108, 0.086],
      [thighY, hipW, -0.116, 0.104],
      [thighY + 0.055, hipW * 0.97, -0.11, 0.098],
      [waistTopY - 0.035, waistW * 1.02, -0.092, 0.086],
      [waistTopY, waistW, -0.084, 0.08],
    ], 2.3);
    const seatedPelvis = new THREE.Mesh(
      loftProfile(seatedPelvisProfile, waistBottomY, waistTopY, 32, 14),
      clothMat,
    );
    this.seatedLegs.add(seatedPelvis);

    // Single continuous organic trouser leg loft (hip -> thick thigh -> smooth knee bend -> calf -> ankle).
    // Zero separate cylinder ends or protruding knee-cap seams!
    const buildSeatedLegGeo = (): THREE.BufferGeometry => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, thighY, -0.02),
        new THREE.Vector3(0, thighY, kneeLocalZ * 0.5),
        new THREE.Vector3(0, thighY - 0.008, kneeLocalZ - 0.015),
        new THREE.Vector3(0, thighY - 0.06, kneeLocalZ + 0.032),
        new THREE.Vector3(0, thighY - 0.19, kneeLocalZ + 0.036),
        new THREE.Vector3(0, 0.048, kneeLocalZ + 0.028),
      ]);
      const radiusAt = (t: number): { rx: number; rz: number } => {
        if (t < 0.42) {
          const k = t / 0.42;
          const r = THREE.MathUtils.lerp(thighTopR, kneeR, smoothstep(k, 0, 1));
          return { rx: r * (isFemale ? 1.04 : 1.0), rz: r * 0.96 };
        }
        if (t < 0.62) {
          const k = (t - 0.42) / 0.2;
          const r = THREE.MathUtils.lerp(kneeR, calfR, smoothstep(k, 0, 1));
          return { rx: r * 0.98, rz: r * 1.02 };
        }
        const k = (t - 0.62) / 0.38;
        const r = THREE.MathUtils.lerp(calfR, ankleR, smoothstep(k, 0, 1));
        return { rx: r * 0.96, rz: r };
      };
      const segs = 28;
      const radial = 18;
      const frames = curve.computeFrenetFrames(segs, false);
      const positions: number[] = [];
      const indices: number[] = [];
      const sideAxis = new THREE.Vector3(1, 0, 0);
      const upAxis = new THREE.Vector3();
      for (let i = 0; i <= segs; i += 1) {
        const t = i / segs;
        const pt = curve.getPointAt(t);
        const tangent = frames.tangents[i];
        upAxis.crossVectors(tangent, sideAxis).normalize();
        const { rx, rz } = radiusAt(t);
        for (let j = 0; j <= radial; j += 1) {
          const theta = (j / radial) * Math.PI * 2;
          const cx = Math.cos(theta) * rx;
          const cy = Math.sin(theta) * rz;
          positions.push(
            pt.x + sideAxis.x * cx + upAxis.x * cy,
            pt.y + sideAxis.y * cx + upAxis.y * cy,
            pt.z + sideAxis.z * cx + upAxis.z * cy,
          );
        }
      }
      const stride = radial + 1;
      for (let i = 0; i < segs; i += 1) {
        for (let j = 0; j < radial; j += 1) {
          const a = i * stride + j;
          const b = a + stride;
          const c = b + 1;
          const d = a + 1;
          indices.push(a, b, d, b, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    };

    const sharedLegGeo = buildSeatedLegGeo();
    for (const side of [-1, 1] as const) {
      const lx = side * (isFemale ? body.legX * 1.04 : body.legX);
      const legGroup = new THREE.Group();
      legGroup.position.set(lx, 0, legPivotZ);

      const legMesh = new THREE.Mesh(sharedLegGeo, clothMat);

      // Reuse the exact sculpted realistic shoe geometry used by nurses and visitors (one clean shoe, no blocky bricks or duplicate mesh).
      const sock = new THREE.Mesh(stocking(look.gender, side), sockMat);
      sock.position.set(-side * body.legX, 0, kneeLocalZ + 0.028);
      const shoe = new THREE.Mesh(footwear(look.gender, side, false), shoeMat);
      shoe.position.set(-side * body.legX, 0, kneeLocalZ + 0.028);

      legGroup.add(legMesh, sock, shoe);
      this.seatedLegGroups.push({ side, group: legGroup });
      this.seatedLegs.add(legGroup);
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
      buildArm(this.upperBody, m, look, body, 1, pose.left, (id === '302' || id === '103') ? 'grip' : undefined),
      buildArm(this.upperBody, m, look, body, -1, pose.right,
        (id === '302' || id === '103') ? 'grip' : undefined),
    ];
    this.stoolWaist = null;
    if (id === '103' && look.role === 'doctor') {
      // Close the gap between the seated thighs and the blouse inside the open coat.
      this.stoolWaist = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), clothMat);
      this.stoolWaist.scale.set(0.132, 0.14, 0.092);
      this.stoolWaist.position.set(0, thighY + 0.092, 0.022);
      this.stoolWaist.visible = false;
      this.seatedLegs.add(this.stoolWaist);
      for (const mesh of [...this.chest.children]) {
        if (!(mesh instanceof THREE.Mesh)) continue;
        const original = mesh.geometry;
        original.computeBoundingBox();
        if (original.boundingBox.min.y >= 0.8) continue;
        // Gather the coat skirt under the hips. Compensate for the lean so
        // the folded hem meets the horizontal top of the stool all around.
        const tucked = original.clone();
        const p = tucked.getAttribute('position');
        const hem = original.boundingBox.min.y;
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i);
          if (y >= 1) continue;
          const fold = 1 - smoothstep(y, hem, 0.85);
          const z = p.getZ(i) * (1 - 0.25 * fold) + 0.02 * fold;
          const rise = 0.816 + Math.tan(STOOL_LEAN) * z - hem;
          p.setXYZ(i, p.getX(i) * (1 - 0.22 * fold), y + rise * ((1 - y) / (1 - hem)) ** 1.55, z);
        }
        tucked.computeVertexNormals();
        const coat = new THREE.Mesh(tucked, mesh.material);
        coat.visible = false;
        this.chest.add(coat);
        this.stoolOutfit.push({ original: mesh, exam: coat });
      }
      // Reuse the finger sculpt without its skin and nail vertex colours.
      const nitrile = new THREE.MeshStandardMaterial({ color: 0x85c9ef, roughness: 0.54 });
      for (const arm of this.arms) {
        const { hand, side } = arm;
        const setGrip = arm.setExamGrip;
        arm.setExamGrip = active => {
          setGrip?.(active);
          if (!this.onStool) return;
          for (const { original, exam } of this.stoolOutfit) {
            if (original.parent === hand) {
              original.visible = false;
              exam.visible = !active;
            }
          }
        };
        for (const mesh of [...hand.children]) {
          if (!(mesh instanceof THREE.Mesh)) continue;
          const glove = new THREE.Mesh(mesh.geometry.clone(), nitrile);
          const p = glove.geometry.getAttribute('position');
          for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            // Tuck the wrist inside the cuff and curl the right fingers under the barrel.
            const taper = 1 - 0.35 * smoothstep(y, 0, 0.04);
            const curl = side === -1 ? smoothstep(-y, 0.085, 0.145) * (1 - smoothstep(z, 0.004, 0.024)) : 0;
            p.setXYZ(i, x * taper + 0.021 * curl, y > 0 ? y * 0.45 : y + 0.009 * curl, z * taper + 0.006 * curl);
          }
          if (side === 1) {
            // Close the fingers around the forceps only while carrying them.
            const pinch = p.clone();
            for (let i = 0; i < p.count; i++) {
              const curl = smoothstep(-p.getY(i), 0.075, 0.14);
              pinch.setXYZ(i, p.getX(i) - 0.011 * curl, p.getY(i) + 0.013 * curl,
                p.getZ(i) + (0.016 - p.getZ(i)) * curl * 0.42);
            }
            glove.geometry.morphAttributes.position = [pinch];
            glove.updateMorphTargets();
          }
          glove.geometry.computeVertexNormals();
          glove.visible = false;
          hand.add(glove);
          this.stoolOutfit.push({ original: mesh, exam: glove });
        }
      }
    }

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

    // Sleek handheld clinical exam penlight / torch held in the right hand during seated exams (Room 103).
    this.torch = new THREE.Group();
    const torchBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.011, 0.14, 12),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.4 }),
    );
    torchBody.rotation.x = Math.PI / 2;
    const torchHead = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019, 0.014, 0.036, 12),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.25, metalness: 0.85 }),
    );
    torchHead.rotation.x = Math.PI / 2;
    torchHead.position.z = 0.072;
    const torchLens = new THREE.Mesh(
      new THREE.CircleGeometry(0.015, 12),
      new THREE.MeshStandardMaterial({
        color: '#fefce8',
        emissive: '#fef08a',
        emissiveIntensity: 2.2,
        roughness: 0.2,
      }),
    );
    torchLens.position.z = 0.091;
    this.torch.add(torchBody, torchHead, torchLens);
    // The grip runs along hand-local -Y, between the right thumb and curled index finger.
    this.torch.position.set(0.034, -0.102, 0.028);
    this.torch.rotation.x = Math.PI / 2;
    if (this.stoolWaist) this.gynExam = new GynExam(this.torch);
    this.torch.visible = false;
    this.arms[1].hand.add(this.torch);

    this.head = buildHead(look, m, body.neck);
    this.head.group.position.set(0, HEAD_PIVOT_Y, STAFF_HEAD_OFFSET_Z);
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

  /** Attaches a handheld prop (e.g. plastic medicine carry bag) directly to the right hand grip. */
  attachRightHandProp(prop: THREE.Object3D): void {
    this.arms[1].hand.add(prop);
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
  setExamining(examining: boolean, bedPos?: Vec2, standOffsetX = 0, stoolPos?: Vec2): void {
    this.examining = examining;
    if (examining && bedPos) {
      if (!this.restPos) this.captureRestPose();
      this.examTarget = stoolPos
        ? { x: bedPos.x, z: bedPos.z, standX: stoolPos.x, standZ: stoolPos.z, seated: true }
        : { x: bedPos.x, z: bedPos.z, standX: bedPos.x + standOffsetX, standZ: bedPos.z };
    } else if (!examining) {
      this.examTarget = null;
    }
  }

  faceSink(sink: THREE.Vector3) {
    this.examining = true;
    this.examTarget = { x: sink.x, z: sink.z, standX: sink.x, standZ: sink.z + 0.47 };
  }

  get isExamining(): boolean {
    return this.examining;
  }

  get isAtExamPosition(): boolean {
    return this.examining && !!this.examTarget && Math.hypot(
      this.examTarget.standX - this.object.position.x,
      this.examTarget.standZ - this.object.position.z,
    ) < 0.08;
  }

  urologyJarCarryPoint(index = 0): THREE.Vector3 {
    return this.object.localToWorld(new THREE.Vector3(index === 0 ? 0.18 : -0.18, 1.06, 0.26));
  }

  urologyJarHandPoint(index = 0): THREE.Vector3 {
    const arm = this.arms[index];
    return arm.hand.localToWorld(new THREE.Vector3(-arm.side * 0.031, -0.072, 0.006));
  }

  /** True when the doctor is actually seated at her desk chair (not walking back from the bed). */
  get isSeatedAtDesk(): boolean {
    return this.startSeated && !this.examining && this.sitBlend > 0.45 && this.distanceToRest() < 0.12;
  }

  private distanceToRest(): number {
    if (!this.restPos) return 0;
    return Math.hypot(this.restPos.x - this.object.position.x, this.restPos.z - this.object.position.z);
  }

  /** Used by room nurses and patrolling pharmacists while walking (`speedScale` scales gait frequency to match ground speed). */
  setWalking(walking: boolean, speedScale = 1): void {
    this.walking = walking;
    this.walkSpeedScale = speedScale;
  }

  /** When true, external controllers drive position/yaw/walking directly without `restPos` pulling the rig back. */
  setExternalControl(active: boolean): void {
    this.externalControl = active;
  }

  /** Raises the arm toward the curtain track while physically pulling the privacy curtain. */
  setCurtainPulling(pulling: boolean): void {
    this.curtainPulling = pulling;
  }

  /** `elapsed` is the running clock in seconds; the character looks at `lookAt` when it is in view. */
  update(dt: number, elapsed: number, lookAt?: Readonly<THREE.Vector3>, holdYaw = false): void {
    this.updateActivity(dt, holdYaw);
    if (this.assistBlend > 0) this.setMouthPose({ open: this.assistBlend, round: this.assistBlend, energy: 0 });
    this.updateMouth(dt);

    const walkTarget = this.walking ? 1 : 0;
    this.walkBlend += (walkTarget - this.walkBlend) * damp(dt, 7.5);
    if (this.walkBlend > 0.01) {
      this.walkPhase += dt * 4.4 * this.walkSpeedScale;
    }

    const breath = Math.sin(elapsed * 1.45 + this.phase);
    const twist = Math.sin(this.walkPhase) * this.walkBlend;
    const sway = Math.cos(this.walkPhase) * this.walkBlend;
    // Bounce the entire figure together during walking so the upper torso never detaches from the pants waistband.
    const walkBob = Math.abs(Math.sin(this.walkPhase)) * 0.014 * this.walkBlend;
    this.figure.position.y = walkBob;
    this.upperBody.position.y = -this.sitDrop * this.sitBlend;
    this.chest.scale.set(1 + breath * 0.003, 1 + breath * 0.0012, 1 + breath * 0.012);
    this.upperBody.rotation.z =
      -0.022 * sway +
      Math.sin(elapsed * 0.42 + this.phase) * 0.004 * (1 - this.walkBlend);
    this.upperBody.rotation.y = this.onStool && this.gynExam
      ? this.gynExam.trayReach * 0.42
      : this.walkLegs ? -0.14 * twist : 0;
    const examBend = this.onStool ? 0 : (this.urologyContactTarget ? 0.42 : 0.16) * this.examArmBlend;
    this.upperBody.rotation.x = this.onStool ? STOOL_LEAN : 0.025 * this.walkBlend + examBend;
    this.upperBody.position.z = 0;
    if (this.onStool) {
      // Lean around the seated hips, keeping the coat over the stool and thighs.
      this.upperBody.position.set(0, -SEATED_HIP_Y, 0).applyQuaternion(this.upperBody.quaternion);
      this.upperBody.position.y += SEATED_HIP_Y - this.sitDrop * this.sitBlend;
    } else if (this.walkLegs) {
      // Pivot the lean at the waist and match the dummy-patient (VisitorCrowd) gait cycle.
      this.upperBody.position.set(0, -NURSE_WAIST_Y, 0).applyQuaternion(this.upperBody.quaternion);
      this.upperBody.position.y += NURSE_WAIST_Y - this.sitDrop * this.sitBlend;
      this.walkLegs.pelvis.rotation.y = 0.05 * twist;
      this.walkLegs.pelvis.position.x = 0.01 * sway;
      for (const i of [0, 1] as const) {
        const cycle = this.walkPhase + i * Math.PI;
        const swing = Math.sin(cycle);
        const lift = Math.max(0, Math.cos(cycle + 0.35)) ** 2;
        const hip = -(0.04 + 0.36 * swing + 0.14 * lift) * this.walkBlend;
        const knee = (0.08 + 0.92 * lift) * this.walkBlend;
        const foot = (0.42 * Math.max(0, -Math.sin(cycle - 0.25)) ** 4 - 0.2 * Math.max(0, swing) ** 4) * this.walkBlend - hip - knee;
        this.walkLegs.hips[i].rotation.x = hip;
        this.walkLegs.knees[i].rotation.x = knee;
        this.walkLegs.feet[i].rotation.x = foot;
      }
    } else if (this.walkBlend > 0.001 || this.examArmBlend > 0.001) {
      // Pivot doctor's walking lean and bedside exam bend around the waist (y = 0.98)
      // so the coat skirt stays behind the glutes and never clips.
      const waistY = 0.98;
      this.upperBody.position.set(0, -waistY, 0).applyQuaternion(this.upperBody.quaternion);
      this.upperBody.position.y += waistY - this.sitDrop * this.sitBlend;
    }

    if (this.assistPoint && this.assistBlend > 0) {
      const point = this.object.worldToLocal(this.assistPoint.clone());
      this.object.rotation.y += Math.atan2(point.x, point.z) * this.assistBlend;
      const waist = NURSE_WAIST_Y;
      const angle = Math.atan2(Math.hypot(point.x, point.z), point.y - waist * this.scale);
      this.upperBody.rotation.set((angle - 0.16) * this.assistBlend, 0, 0);
      this.upperBody.position.set(0, -waist, 0).applyQuaternion(this.upperBody.quaternion);
      this.upperBody.position.y += waist;
    }
    this.applyArms(elapsed, breath);
    this.urologyContact = false;
    const arm = this.arms[0];
    const examTarget = this.urologyContactTarget;
    const canReach = examTarget && this.examining && this.examArmBlend > 0.75;
    this.urologyReachTime = canReach ? this.urologyReachTime + dt : 0;
    const hasJarPose = this.urologyJarCarry || !!this.urologyJarReach;
    arm.setExamGrip?.((!this.washing && hasJarPose) || this.urologyReachTime > 0.22);
    const inspectionTarget = canReach ? this.urologyInspectionTarget : undefined;
    this.urologyInspectionBlend = inspectionTarget
      ? Math.min(1, this.urologyInspectionBlend + dt / 1.2) : 0;
    if (hasJarPose) {
      this.positionUrologyJarHand(arm, 0, this.urologyJarReach);
    } else if (examTarget && canReach) {
      const target = examTarget.getWorldPosition(new THREE.Vector3());
      const shaft = new THREE.Vector3(0, 1, 0).transformDirection(examTarget.matrixWorld);
      const towardShoulder = arm.shoulder.getWorldPosition(new THREE.Vector3()).sub(target);
      const wristAxis = towardShoulder.projectOnPlane(shaft).normalize();
      const palmAxis = new THREE.Vector3().crossVectors(wristAxis, shaft).normalize();
      const orientation = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(palmAxis, wristAxis, shaft)
      );
      const scale = this.upperBody.getWorldScale(new THREE.Vector3()).y;
      const palmOffset = new THREE.Vector3(-arm.side * 0.046, -0.075, 0.006);
      target.addScaledVector(shaft, this.gripTravel);
      const contactBlend = THREE.MathUtils.smoothstep(this.urologyReachTime, 0.1, 0.42);
      const wrist = target.clone()
        .addScaledVector(wristAxis, (1 - contactBlend) * 0.065)
        .sub(palmOffset.clone().multiplyScalar(scale * arm.hand.scale.x).applyQuaternion(orientation));
      const previous = arm.hand.getWorldPosition(new THREE.Vector3());
      const reachBlend = THREE.MathUtils.smoothstep(this.urologyReachTime, 0, 0.32);
      const rotation = arm.hand.getWorldQuaternion(new THREE.Quaternion()).slerp(orientation, reachBlend);
      reachExamArm(arm, previous.lerp(wrist, reachBlend), rotation, scale);
      this.urologyContact = contactBlend > 0.98
        && arm.hand.localToWorld(palmOffset).distanceToSquared(target) < 0.035 ** 2;
    }
    if (examTarget && this.examining && this.examArmBlend > 0.1) {
      const contact = examTarget.getWorldPosition(new THREE.Vector3());
      const scale = this.upperBody.getWorldScale(new THREE.Vector3()).y;
      const reach = THREE.MathUtils.smoothstep(this.examArmBlend, 0.1, 0.56);
      this.positionUrologyInspectionHand(contact, scale, reach, inspectionTarget);
    }
    const hasOtherSupply = !!this.urologyOtherSupplyReach || this.urologyOtherSupplyCarry;
    this.arms[1].setExamGrip?.(hasOtherSupply && !this.washing);
    if (hasOtherSupply) {
      this.positionUrologyJarHand(this.arms[1], 1, this.urologyOtherSupplyReach);
    }
    const focus = this.onStool && !this.specimenExam && this.gynExam
      ? this.gynExam.update(dt, this.arms, this.upperBody, this.object.position.y)
      : this.examining && this.examArmBlend > 0.5 && this.bedsideFocus
        ? (inspectionTarget ?? this.bedsideFocus).getWorldPosition(new THREE.Vector3())
        : null;
    this.updateHead(dt, elapsed, this.examining || this.curtainPulling ? undefined : lookAt, focus);
    if (this.assistPoint && this.assistBlend > 0) {
      const head = this.head.group;
      head.rotation.x = THREE.MathUtils.lerp(head.rotation.x, 0.06, this.assistBlend);
      head.rotation.y *= 1 - this.assistBlend;
      const anchor = this.mouthPosition();
      const correction = this.figure.worldToLocal(this.assistPoint.clone()).sub(this.figure.worldToLocal(anchor));
      this.upperBody.position.addScaledVector(correction.clampLength(0, 0.09), this.assistBlend);
    }
    this.updateBlink(dt);
  }

  private positionUrologyJarHand(arm: ArmParts, index: number, reach?: THREE.Vector3): void {
    const target = reach ?? this.urologyJarCarryPoint(index);
    const scale = this.upperBody.getWorldScale(new THREE.Vector3()).y;
    const blend = reach ? this.urologyJarPoseBlend : 1;
    const orientation = this.object.getWorldQuaternion(new THREE.Quaternion())
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0.13)));
    const grip = new THREE.Vector3(-arm.side * 0.031, -0.072, 0.006)
      .multiplyScalar(scale * arm.hand.scale.x).applyQuaternion(orientation);
    const wrist = arm.hand.getWorldPosition(new THREE.Vector3()).lerp(target.clone().sub(grip), blend);
    const rotation = arm.hand.getWorldQuaternion(new THREE.Quaternion()).slerp(orientation, blend);
    const pole = new THREE.Vector3(arm.side * 0.75, -1, 0.1).transformDirection(this.upperBody.matrixWorld);
    reachExamArm(arm, wrist, rotation, scale, pole);
  }

  private positionUrologyInspectionHand(
    contact: THREE.Vector3,
    scale: number,
    reachBlend: number,
    inspectionTarget?: THREE.Object3D,
  ): void {
    const arm = this.arms[1];
    const outward = this.object.getWorldPosition(new THREE.Vector3()).sub(contact);
    outward.y = 0;
    outward.normalize();

    // Keep the free wrist on the clinician's side and above the patient until the tip is raised.
    const parkedWrist = contact.clone().addScaledVector(outward, 0.29);
    parkedWrist.y += 0.22;
    parkedWrist.z += 0.14;
    const parkedOrientation = this.object.getWorldQuaternion(new THREE.Quaternion())
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.55, 0, 0.22)));
    const wrist = parkedWrist.clone();
    const orientation = parkedOrientation.clone();

    if (inspectionTarget) {
      const fingertip = inspectionTarget.getWorldPosition(new THREE.Vector3())
        .addScaledVector(outward, 0.025);
      fingertip.y += 0.021;
      const up = new THREE.Vector3(0, 1, 0);
      const wristAxis = outward.clone().multiplyScalar(0.64).addScaledVector(up, 0.77).normalize();
      const palmAxis = new THREE.Vector3().crossVectors(wristAxis, up).normalize();
      const fingerAxis = new THREE.Vector3().crossVectors(palmAxis, wristAxis).normalize();
      const inspecting = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(palmAxis, wristAxis, fingerAxis)
      );
      const indexOffset = new THREE.Vector3(0.018, -0.134, 0.025)
        .multiplyScalar(scale * arm.hand.scale.x).applyQuaternion(inspecting);
      const approach = THREE.MathUtils.smoothstep(this.urologyInspectionBlend, 0, 1);
      wrist.lerp(fingertip.sub(indexOffset), approach);
      wrist.y += 0.055 * Math.sin(Math.PI * approach);
      orientation.slerp(inspecting, approach);
    }

    const start = arm.hand.getWorldPosition(new THREE.Vector3());
    const startingOrientation = arm.hand.getWorldQuaternion(new THREE.Quaternion());
    // Bend the free elbow down and out from its own shoulder. A raised world-space
    // pole makes the upper sleeve cross the chin as the doctor leans over the bed.
    const elbowPole = new THREE.Vector3(arm.side * 0.9, -0.85, 0.12)
      .transformDirection(this.upperBody.matrixWorld);
    reachExamArm(arm, start.lerp(wrist, reachBlend),
      startingOrientation.slerp(orientation, reachBlend), scale, elbowPole);
  }

  private updateActivity(dt: number, holdYaw = false): void {
    const restDist = this.distanceToRest();
    const walkingToExam = Boolean(
      this.examining &&
        this.examTarget &&
        Math.hypot(this.examTarget.standX - this.object.position.x, this.examTarget.standZ - this.object.position.z) > 0.08,
    );
    const returningToChair = Boolean(!this.examining && this.restPos && restDist > 0.08);
    const yawToRest = Math.atan2(
      Math.sin(this.restYaw - this.object.rotation.y),
      Math.cos(this.restYaw - this.object.rotation.y),
    );
    const wasAlreadySeated = this.sitBlend > 0.45 && !returningToChair;
    const alignedForSeat = !returningToChair && (wasAlreadySeated || Math.abs(yawToRest) < 0.32);

    // Never sit mid-air while walking to/from the bed! Only sit once standing at the chair
    // with hips rotated back toward the chair seat.
    const targetSit =
      this.examining && this.examTarget?.seated && !walkingToExam
        ? 1
        : this.startSeated && !this.examining && alignedForSeat
          ? 1
          : 0;
    this.sitBlend += (targetSit - this.sitBlend) * damp(dt, targetSit === 0 ? 8 : 5.2);
    const seatedNow = this.sitBlend > 0.45;
    this.upperBody.position.y = -this.sitDrop * this.sitBlend;
    this.seatedLegs.visible = seatedNow;
    this.standingLegs.visible = !seatedNow;
    if (this.clipboard) this.clipboard.visible = !this.examining && (!this.externalControl || this.walkBlend < 0.25);

    if (this.externalControl) {
      this.examArmBlend += (0 - this.examArmBlend) * damp(dt, 7.0);
      return;
    }

    let targetExamArm = 0;
    if (this.examining && this.examTarget) {
      const dx = this.examTarget.standX - this.object.position.x;
      const dz = this.examTarget.standZ - this.object.position.z;
      const examDist = Math.hypot(dx, dz);
      // Finish standing upright from the desk chair before walking to the exam bed.
      if (examDist > 0.08 && this.sitBlend < 0.2) {
        const step = Math.min(examDist, dt * this.approachSpeed);
        this.object.position.x += (dx / examDist) * step;
        this.object.position.z += (dz / examDist) * step;
        this.walking = true;
        const walkYaw = Math.atan2(dx, dz);
        const wDiff = Math.atan2(Math.sin(walkYaw - this.object.rotation.y), Math.cos(walkYaw - this.object.rotation.y));
        this.object.rotation.y += wDiff * damp(dt, 6);
      } else if (examDist <= 0.08) {
        this.object.position.x = this.examTarget.standX;
        this.object.position.z = this.examTarget.standZ;
        this.walking = false;
        // The stool faces the chair's centreline (+Z), independent of the room's bed marker.
        const goalYaw = this.examTarget.seated ? 0 : Math.atan2(
          this.examTarget.x - this.object.position.x,
          this.examTarget.z - this.object.position.z,
        );
        const diff = Math.atan2(Math.sin(goalYaw - this.object.rotation.y), Math.cos(goalYaw - this.object.rotation.y));
        this.object.rotation.y += diff * damp(dt, 5);
        // Raise hands smoothly only after arriving upright and turning to face the patient.
        if ((this.examTarget.seated ? this.specimenExam && seatedNow : this.sitBlend < 0.15) && Math.abs(diff) < 0.35) {
          targetExamArm = 1;
        }
      } else {
        this.walking = false;
      }
    } else if (this.restPos) {
      if (restDist > 0.08) {
        // Phase 1 & 2: Stand upright, turn toward the desk chair, and walk across the floor (no flying!).
        const dx = this.restPos.x - this.object.position.x;
        const dz = this.restPos.z - this.object.position.z;
        if (this.sitBlend < 0.2) {
          const step = Math.min(restDist, dt * 1.15);
          this.object.position.x += (dx / restDist) * step;
          this.object.position.z += (dz / restDist) * step;
          this.walking = true;
          const walkYaw = Math.atan2(dx, dz);
          const wDiff = Math.atan2(Math.sin(walkYaw - this.object.rotation.y), Math.cos(walkYaw - this.object.rotation.y));
          this.object.rotation.y += wDiff * damp(dt, 6);
        } else {
          this.walking = false;
        }
      } else {
        // Phase 3 & 4: Arrived in front of the chair -> snap cleanly onto chair spot, stop walking,
        // turn back/hips toward the chair seat (`restYaw`), and then smoothly sit down.
        this.object.position.x = this.restPos.x;
        this.object.position.z = this.restPos.z;
        this.walking = false;
        if (Math.abs(yawToRest) > 0.01 && !holdYaw) {
          this.object.rotation.y += yawToRest * damp(dt, 4.8);
        }
      }
    }
    this.examArmBlend += (targetExamArm - this.examArmBlend) * damp(dt, targetExamArm > this.examArmBlend ? 3.8 : 7.0);

    const onStool = Boolean(this.stoolWaist && this.examining && this.examTarget?.seated && seatedNow &&
      Math.hypot(this.examTarget.standX - this.object.position.x, this.examTarget.standZ - this.object.position.z) < 0.08);
    this.torch.visible = onStool && !this.specimenExam;
    if (this.onStool !== onStool) {
      this.onStool = onStool;

      if (!onStool) this.gynExam?.reset();
      if (this.stoolWaist) this.stoolWaist.visible = onStool;
      for (const { original, exam } of this.stoolOutfit) {
        original.visible = !onStool;
        exam.visible = onStool;
      }
      for (const thigh of this.seatedThighs) {
        // Shorten from the rear only, leaving the front of the thigh aligned at the knee.
        const params = thigh.geometry.parameters as unknown as {
          height?: number;
          radius?: number;
          radiusTop?: number;
        };
        const halfLen = (params.height ?? 0.34) / 2 + (params.radius ?? params.radiusTop ?? 0.064);
        thigh.position.z = onStool ? 0.21 : 0.18;
        thigh.scale.y = onStool ? Math.max(0.75, 1 - 0.03 / halfLen) : 1;
      }
      for (const { side, group } of this.seatedLegGroups) {
        // Splay legs outward (~32 deg) on the exam stool to clear both sides of the chair column.
        group.rotation.y = onStool ? side * 0.56 : 0;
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
        if (!SHARED_GEOMS.has(child.geometry)) child.geometry.dispose();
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

  private updateHead(dt: number, elapsed: number, lookAt: Readonly<THREE.Vector3> | undefined, focus: THREE.Vector3 | null): void {
    let yaw = 0;
    let pitch = 0;
    if (focus) {
      const target = this.upperBody.worldToLocal(focus).sub(this.head.group.position);
      yaw = Math.atan2(target.x, target.z);
      pitch = Math.atan2(0.127 - target.y, Math.hypot(target.x, target.z));
    } else if (lookAt) {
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
    const examDownPitch = this.onStool ? 0 : 0.34 * this.examArmBlend;
    const maxYaw = focus ? 1.2 : MAX_HEAD_YAW;
    const maxPitchDown = focus ? 0.58 : Math.max(MAX_HEAD_PITCH, examDownPitch);
    const targetPitch = this.examArmBlend > 0.01 && !this.onStool ? Math.max(pitch, examDownPitch) : pitch;
    this.headYaw += (clamp(yaw, -maxYaw, maxYaw) - this.headYaw) * turn;
    this.headPitch += (clamp(targetPitch, -MAX_HEAD_PITCH, maxPitchDown) - this.headPitch) * turn;

    const { emphasis, phase } = this;
    const nod = emphasis * (0.028 * Math.sin(elapsed * 5.1 + phase) + 0.018 * Math.sin(elapsed * 2.3));
    const { group, gazes } = this.head;
    group.rotation.set(
      clamp(this.headPitch + nod, -MAX_HEAD_PITCH, maxPitchDown + 0.04),
      clamp(this.headYaw + Math.sin(elapsed * 0.5 + phase) * 0.015, -maxYaw, maxYaw),
      emphasis * 0.022 * Math.sin(elapsed * 1.7 + phase),
    );
    this.head.neckAnchor?.quaternion.copy(group.quaternion).invert();
    // The eyes cover whatever the neck has not, so eye contact lands before the head does.
    const eyeTurn = damp(dt, 14);
    const eyeYaw = clamp(yaw - this.headYaw, -MAX_EYE_YAW, MAX_EYE_YAW);
    const eyePitchTarget = this.examArmBlend > 0.01 && !this.onStool && !focus
      ? Math.max(pitch - this.headPitch, 0.12 * this.examArmBlend)
      : pitch - this.headPitch;
    const eyePitch = clamp(eyePitchTarget, -MAX_EYE_PITCH, MAX_EYE_PITCH);
    for (const gaze of gazes) {
      gaze.rotation.y += (eyeYaw - gaze.rotation.y) * eyeTurn;
      gaze.rotation.x += (eyePitch - gaze.rotation.x) * eyeTurn;
    }
  }

  private applyArms(elapsed: number, breath: number): void {
    const { emphasis, phase, sitBlend, examining, clipboard, curtainPulling } = this;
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
      if (this.walkBlend > 0.01 && !curtainPulling && !this.examining && this.examArmBlend < 0.01) {
        const swing = Math.sin(this.walkPhase) * side;
        const armPitch = (0.36 * swing + 0.02) * this.walkBlend;
        const forePitch = -(0.16 + (0.2 + 0.2 * Math.max(0, -swing)) * this.walkBlend);
        shoulder.rotation.set(armPitch, 0, side * (0.11 + breath * 0.004));
        elbow.rotation.set(forePitch, -side * 0.1, 0);
        hand.rotation.set(0, 0, 0);
        continue;
      }
      if (examining && this.onStool) continue;
      if (this.examArmBlend > 0.005) {
        // Smoothly lift hands from natural resting stance into the gentle bedside exam gesture.
        const e = this.examArmBlend;
        const examWave = Math.sin(elapsed * 2.1 + phase + side) * 0.12;
        const basePitch = pitch - sitBlend * 0.22;
        const baseTilt = side * (tilt + breath * 0.004);
        const baseElbowX = -(bend - sitBlend * 0.18);
        const baseElbowY = -side * inward;
        shoulder.rotation.set(
          THREE.MathUtils.lerp(basePitch, -0.36 + examWave * 0.6, e),
          0,
          THREE.MathUtils.lerp(baseTilt, side * (0.16 + breath * 0.004), e),
        );
        elbow.rotation.set(
          THREE.MathUtils.lerp(baseElbowX, -(0.92 + examWave * 0.5), e),
          THREE.MathUtils.lerp(baseElbowY, -side * 0.28, e),
          0,
        );
        hand.rotation.set(
          THREE.MathUtils.lerp(0, -0.14, e),
          THREE.MathUtils.lerp(0, side * 0.12, e),
          0,
        );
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

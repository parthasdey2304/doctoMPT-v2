/** Trousers, shoes, and articulated arms with sculpted hands. */
import * as THREE from 'three';
import type { ArmPose, BodyShape, CharacterLook } from './DoctorBodyProfiles';
import type { RigMaterials } from './rig-materials';
import { FINGERS, PALM_RINGS, footwear, stocking, trousers } from './visitor-builds';
import { createJacket, jacketColors } from './rig-outfit';
import {
  Profile, SculptBatch, bump, ellipsoid, lerp, loft, loftProfile, mix, rounded, smoothstep, taperedTube, type Ring,
} from './rig-sculpt';

export interface ArmParts {
  side: number;
  shoulder: THREE.Group;
  elbow: THREE.Group;
  hand: THREE.Group;
  setExamGrip?: (active: boolean) => void;
  rest: ArmPose;
}

const UPPER_ARM = 0.28;
const FOREARM = 0.262;
const DARK = new THREE.Color('#0d0f13');
/** Circular rings for a limb hanging down its local -Y axis. */
function limb(rows: readonly (readonly [number, number])[], girth: number): Profile {
  return new Profile(rows.map(([y, r]): Ring => [y, r * girth, -r * girth, r * girth]), 2);
}

export function addLegs(batch: SculptBatch, m: RigMaterials, look: CharacterLook, body: BodyShape): void {
  const cloth = new THREE.Color(look.trousers);
  const belt = look.gender === 'male' && look.top !== 'scrubs';
  batch.add(m.cloth, trousers(look.gender, belt ? 1.015 : 1.02), cloth);
  if (belt) {
    const waist = new Profile(body.torso, 2.35);
    batch.add(m.gloss, loftProfile(waist, 0.998, 1.031, 48, 4, 0.009), new THREE.Color('#231b19'));
    const steel = new THREE.Color('#aeb4b9');
    const z = waist.at(0, 1.015, 0.012).z;
    for (const side of [-1, 1]) {
      batch.add(m.metal, new THREE.BoxGeometry(0.039, 0.003, 0.004).translate(0, 1.015 + side * 0.011, z), steel);
      batch.add(m.metal, new THREE.BoxGeometry(0.003, 0.022, 0.004).translate(side * 0.018, 1.015, z), steel);
    }
    batch.add(m.metal, new THREE.BoxGeometry(0.023, 0.002, 0.003).translate(0.008, 1.015, z + 0.002), steel);
  }
  const leather = new THREE.Color(look.gender === 'male' ? '#271c19' : '#191d24');
  for (const side of [-1, 1]) {
    batch.add(m.cloth, stocking(look.gender, side), new THREE.Color('#f1f5f9'));
    batch.add(m.gloss, footwear(look.gender, side, false),
      (_x, y) => y < 0.018 || y > 0.093 ? DARK : leather);
  }
}

/** Relaxed hand hanging along -Y with the palm facing the body and the thumb forward. */
function buildHand(m: RigMaterials, look: CharacterLook, scale: number, side: number, grip = false, fittedWrist = false): THREE.Group {
  const hand = new THREE.Group();
  const batch = new SculptBatch();
  const skin = new THREE.Color(look.skin);
  const knuckle = mix(skin, new THREE.Color('#5a2a1c'), 0.16);
  const nail = mix(skin, new THREE.Color('#f0cdbd'), 0.5);
  const inward = -side;
  const tone = (_x: number, y: number) => mix(skin, knuckle, smoothstep(-y, 0.07, 0.085) * (1 - smoothstep(-y, 0.09, 0.105)));

  // A single loft through the carpus and metacarpals continues well inside the shirt cuff.
  const wristRings: readonly Ring[] = fittedWrist
    ? [[-0.003, 0.012, -0.017, 0.017], [0.008, 0.009, -0.013, 0.013], [0.019, 0.004, -0.006, 0.006]]
    : [[0.005, 0.019, -0.027, 0.027], [0.025, 0.021, -0.027, 0.026], [0.063, 0.024, -0.029, 0.029]];
  const wristEnd = fittedWrist ? 0.019 : 0.063;
  const palm = new Profile([...PALM_RINGS, ...wristRings], 2.15);
  batch.add(m.skin, loft((u, v) => {
    if (fittedWrist && v === 1) return new THREE.Vector3(0, wristEnd, 0);
    const p = palm.point(u * 2 * Math.PI, lerp(-0.097, wristEnd, v ** 1.45));
    p.x += inward * 0.004 * bump(p.y + 0.041, 0.022) * bump(p.z - 0.022, 0.019);
    return p;
  }, 22, 20), tone);
  batch.add(m.skin, ellipsoid(0.0135, 0.03, 0.018, inward * 0.007, -0.037, 0.022, 14), skin);

  for (const { y, z, length, curl, girth, splay } of FINGERS) {
    const p = new THREE.Vector3(0, y, z);
    const joints = [p.clone()];
    const fingerCurl = grip ? 2.6 : curl;
    for (const [share, bend] of [[0.42, 0.14], [0.33, 0.48], [0.25, 0.79]]) {
      const angle = bend * fingerCurl;
      p.x += inward * Math.sin(angle) * length * share;
      p.y -= Math.cos(angle) * length * share;
      p.z += share * splay;
      joints.push(p.clone());
    }
    const radius = 0.009 * girth;
    const cap = rounded(1, 0.14);
    batch.add(m.skin, taperedTube(joints, 15, 8, t =>
      radius * cap(t) * (1 - 0.22 * t + 0.055 * bump(t - 0.43, 0.07))), tone);
    const angle = 0.79 * fingerCurl;
    const back = new THREE.Vector3(side * Math.cos(angle), -Math.sin(angle), 0);
    const seat = p.clone().lerp(joints[2], 0.5).addScaledVector(back, radius * 0.75);
    batch.add(m.skin, ellipsoid(0.0013, 0.0054, 0.0045 * girth, 0, 0, 0, 10)
      .rotateZ(inward * angle).translate(seat.x, seat.y, seat.z), nail);
  }

  const thumbPath = grip
    ? [[0.002, -0.018, 0.022], [0.015, -0.045, 0.042], [0.033, -0.063, 0.047], [0.045, -0.073, 0.036]]
    : [[0.002, -0.018, 0.022], [0.007, -0.043, 0.042], [0.013, -0.068, 0.051], [0.019, -0.092, 0.05]];
  const thumb = thumbPath
    .map(([x, y, z]) => new THREE.Vector3(inward * x, y, z));
  const thumbShape = rounded(1, 0.1);
  batch.add(m.skin, taperedTube(thumb, 16, 9, (t) => 0.0108 * (1 - 0.15 * t) * thumbShape(t)), skin);
  batch.add(m.skin, ellipsoid(0.0016, 0.006, 0.005, 0, 0, 0, 10)
    .rotateZ(inward * 0.24).translate(inward * (grip ? 0.036 : 0.0084),
      grip ? -0.066 : -0.081, grip ? 0.046 : 0.051), nail);
  batch.flush(hand);
  hand.scale.setScalar(scale);
  return hand;
}

export function buildArm(
  parent: THREE.Object3D, m: RigMaterials, look: CharacterLook, body: BodyShape, side: number, rest: ArmPose, examHand?: 'grip' | 'inspect',
): ArmParts {
  const { sleeve, cuff } = jacketColors(look);
  const scrubs = look.role === 'nurse';
  const girth = body.armGirth;
  const shoulder = new THREE.Group();
  shoulder.position.set(side * body.shoulder.x, body.shoulder.y, -0.006);
  const elbow = new THREE.Group();
  elbow.position.y = -UPPER_ARM;
  elbow.rotation.order = 'YXZ';
  const lower = new SculptBatch();
  // Room 302 uses a deeper wrist bend, so leave space beneath the coat and shirt cuffs.
  const clearance = examHand ? 0.011 : 0;
  const cuffBand = limb([
    [-0.247, 0.037 + clearance], [-0.241, 0.0385 + clearance],
    [-0.205, 0.039 + clearance * 0.6], [-0.2, 0.0372 + clearance * 0.6],
  ], girth);
  lower.add(m.cloth, loftProfile(cuffBand, -0.247, -0.2, 28, 6), cuff);
  if (look.top !== 'scrubs') {
    const shirtCuff = limb([[-0.258, 0.03 + clearance * 1.6], [-0.22, 0.032 + clearance]], girth);
    lower.add(m.cloth, loftProfile(shirtCuff, -0.258, -0.22, 24, 2), new THREE.Color(look.topColor));
  }
  lower.flush(elbow);

  const hand = buildHand(m, look, body.handScale, side, false, Boolean(examHand));
  let setExamGrip: ArmParts['setExamGrip'];
  if (examHand === 'grip') {
    const relaxed = [...hand.children];
    const closed = buildHand(m, look, body.handScale, side, true, true);
    closed.scale.setScalar(1);
    closed.visible = false;
    hand.add(closed);
    setExamGrip = (active) => {
      if (closed.visible === active) return;
      closed.visible = active;
      for (const part of relaxed) part.visible = !active;
    };
  }
  hand.position.y = -FOREARM;
  elbow.add(hand);
  shoulder.add(elbow);

  // The sleeve is a single skinned shell. Both joints stay in the same local bind space
  // until the shoulder is attached, so separate rigs can be scaled and placed independently.
  const upperBone = new THREE.Bone();
  const lowerBone = new THREE.Bone();
  shoulder.add(upperBone);
  elbow.add(lowerBone);
  const sleeveProfile = limb([
    [-0.236, 0.035 + clearance], [-0.18, 0.038], [-0.09, 0.045], [0, 0.046], [0.11, 0.05],
    [0.195, 0.056], [0.252, 0.059], [0.283, 0.056], [0.308, 0.046], [0.327, 0.029], [0.341, 0.002],
  ], girth);
  const shell = loft((u, v) => {
    const y = lerp(-0.236, 0.341, 1 - (1 - v) ** 1.25);
    const p = sleeveProfile.point(2 * Math.PI * u, y);
    if (!scrubs) p.x -= side * (0.013 * smoothstep(y, 0.17, 0.28) + 0.042 * smoothstep(y, 0.26, 0.35));
    p.y -= UPPER_ARM;
    return p;
  }, 26, 36);
  const vertices = shell.getAttribute('position');
  const normals = shell.getAttribute('normal');
  const garment = createJacket(look, body).surface;
  const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(rest[0], 0, side * rest[1]));
  const inverse = orientation.clone().invert();
  const weights: number[] = [];
  const bones: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < vertices.count; i += 1) {
    // Match the coat normal where the moving sleeve enters the shoulder yoke.
    // Evaluate once in the arm's own neutral pose.
    if (!scrubs && vertices.getY(i) > -0.115) {
      const p = new THREE.Vector3().fromBufferAttribute(vertices, i).applyQuaternion(orientation).add(shoulder.position);
      const half = garment.point(Math.PI / 2, p.y).x;
      const front = garment.point(0, p.y).z;
      const back = garment.point(Math.PI, p.y).z;
      const nx = p.x / half;
      const nz = (2 * p.z - front - back) / (front - back);
      const angle = Math.atan2(Math.sign(nx) * Math.abs(nx) ** 1.175, Math.sign(nz) * Math.abs(nz) ** 1.175);
      const target = garment.normal(angle, p.y);
      const distance = p.sub(garment.point(angle, p.y)).dot(target);
      const blend = (1 - smoothstep(distance, 0, 0.025)) * smoothstep(vertices.getY(i), -0.115, -0.025);
      const normal = new THREE.Vector3().fromBufferAttribute(normals, i)
        .lerp(target.applyQuaternion(inverse), blend).normalize();
      normals.setXYZ(i, normal.x, normal.y, normal.z);
    }
    const bend = smoothstep(-vertices.getY(i), UPPER_ARM - 0.078, UPPER_ARM + 0.078);
    bones.push(0, 1, 0, 0);
    weights.push(1 - bend, bend, 0, 0);
    colors.push(sleeve.r, sleeve.g, sleeve.b);
  }
  shell.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  shell.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  shell.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mesh = new THREE.SkinnedMesh(shell, m.cloth);
  const joints = [upperBone, lowerBone];
  const inverses = [new THREE.Matrix4(), new THREE.Matrix4().makeTranslation(0, UPPER_ARM, 0)];
  if (scrubs) {
    // The rounded yoke overlaps the torso and sleeve at every arm rotation.
    // Keep it on the chest so forearm twists cannot collapse the shoulder.
    const yoke = new SculptBatch();
    yoke.add(m.cloth, ellipsoid(0.071, 0.064, 0.064,
      shoulder.position.x - side * 0.017, shoulder.position.y - 0.003, shoulder.position.z), sleeve);
    yoke.flush(parent);
  }
  mesh.bind(new THREE.Skeleton(joints, inverses), new THREE.Matrix4());
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.21, 0), 0.43);
  mesh.castShadow = true;
  shoulder.add(mesh);
  parent.add(shoulder);
  return { side, shoulder, elbow, hand, rest, setExamGrip };
}

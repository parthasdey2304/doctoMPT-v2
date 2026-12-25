/** Trousers, shoes, and articulated arms with sculpted hands. */
import * as THREE from 'three';
import type { ArmPose, BodyShape, CharacterLook } from './DoctorBodyProfiles';
import type { RigMaterials } from './rig-materials';
import { jacketColors } from './rig-outfit';
import {
  Profile, SculptBatch, bump, ellipsoid, lerp, loft, loftProfile, mix, rounded, smoothstep, taperedTube, type Ring,
} from './rig-sculpt';

export interface ArmParts {
  side: number;
  shoulder: THREE.Group;
  elbow: THREE.Group;
  hand: THREE.Group;
  rest: ArmPose;
}

const UPPER_ARM = 0.28;
const FOREARM = 0.262;
const DARK = new THREE.Color('#0d0f13');
const CROTCH_Y = 0.72;
const HIP_PEAK_Y = 0.87;
const PELVIS_POWER = 2.25;
const MIDLINE_OVERLAP = 0.03;

/** Circular rings for a limb hanging down its local -Y axis. */
function limb(rows: readonly (readonly [number, number])[], girth: number): Profile {
  return new Profile(rows.map(([y, r]): Ring => [y, r * girth, -r * girth, r * girth]), 2);
}

/** Half width, back and front of a profile at one height. */
function section(profile: Profile, y: number): Ring {
  return [y, profile.point(Math.PI / 2, y).x, profile.point(Math.PI, y).z, profile.point(0, y).z];
}

/**
 * One-piece trouser leg and its half of the pelvis (same continuous loft architecture as Phase 6/7 visitors).
 * Eliminates the flat cut-off crotch shelf and dark triangle patch for both male and female staff.
 */
function onePieceStaffLeg(look: CharacterLook, body: BodyShape, leg: Profile, side: number): THREE.BufferGeometry {
  const female = look.gender === 'female';
  const gluteDepth = female ? 0.022 : 0.012;
  const hipRings: Ring[] = female
    ? [...body.hips]
    : body.hips.map(([y, w, b, f]): Ring => [y, Math.min(w, 0.178), b, f]);
  const hips = new Profile(hipRings, PELVIS_POWER);
  const rows = 58;
  return loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    const y = lerp(0.045, 1.02, v);
    const legY = Math.min(y, 0.88);
    const p = leg.point(angle, legY);
    let out = body.legX + side * p.x;
    let z = p.z;

    const blend = smoothstep(y, CROTCH_Y, HIP_PEAK_Y);
    if (blend > 0) {
      const across = Math.min(1, Math.max(-1, (side * p.x) / section(leg, legY)[1]));
      const [, half, back, front] = section(hips, Math.max(y, HIP_PEAK_Y));
      const hipOut = lerp(-MIDLINE_OVERLAP, half, (across + 1) / 2);
      const facing = Math.cos(angle);
      const outline = Math.max(0, 1 - Math.abs(hipOut / half) ** PELVIS_POWER) ** (1 / PELVIS_POWER);
      const turn = across < 0 ? Math.min(1, Math.abs(facing) / 0.35) : 1;
      const sink = 0.006 * smoothstep(-hipOut, 0, 0.02);
      const glute = facing < 0 ? gluteDepth * bump(hipOut - 0.07, 0.06) * bump(y - 0.865, 0.05) : 0;
      const depth = (((front - back) / 2) * outline - sink + glute) * turn;
      out = lerp(out, hipOut, blend);
      z = lerp(z, (front + back) / 2 + Math.sign(facing) * depth, blend);
    }
    return new THREE.Vector3(side * out, y, z);
  }, 40, rows);
}

export function addLegs(batch: SculptBatch, m: RigMaterials, look: CharacterLook, body: BodyShape): void {
  const cloth = new THREE.Color(look.trousers);
  const crease = mix(cloth, DARK, 0.3);
  if (look.gender === 'male' && look.top !== 'scrubs') {
    const waist = new Profile(body.torso, 2.35);
    batch.add(m.gloss, loftProfile(waist, 1.0, 1.032, 56, 3, 0.0075), new THREE.Color('#17120f'));
    const buckle = waist.at(0, 1.016, 0.01);
    batch.add(m.metal, ellipsoid(0.019, 0.013, 0.004, buckle.x, buckle.y, buckle.z, 14), new THREE.Color('#b9bec4'));
  }

  const leg = new Profile(body.leg, 2.15);
  const shoe = new Profile([
    [0, 0.043, -0.085, 0.176], [0.016, 0.046, -0.088, 0.18], [0.036, 0.045, -0.086, 0.168], [0.058, 0.043, -0.081, 0.125],
    [0.08, 0.04, -0.075, 0.074], [0.105, 0.036, -0.068, 0.05],
  ], 2.4);
  const leather = new THREE.Color(look.gender === 'male' ? '#1a1412' : '#15161b');
  const sole = new THREE.Color('#050506');
  for (const side of [-1, 1]) {
    batch.add(
      m.cloth,
      onePieceStaffLeg(look, body, leg, side),
      (x, y, z) => mix(
        cloth,
        crease,
        0.55 * (1 - smoothstep(Math.abs(x - side * body.legX), 0, 0.006)) * (z > 0 ? 1 : 0) * (1 - smoothstep(y, 0.78, 0.92)),
      ),
    );
    batch.add(m.gloss, loftProfile(shoe, 0, 0.105, 36, 18)
      .scale(body.shoeScale, 1, body.shoeScale).rotateY(side * 0.13).translate(side * (body.legX + 0.003), 0, 0),
    (_x, y) => (y < 0.013 ? sole : leather));
  }
}

/** Relaxed hand hanging along -Y with the palm facing the body and the thumb forward. */
function buildHand(m: RigMaterials, look: CharacterLook, scale: number, side: number): THREE.Group {
  const hand = new THREE.Group();
  const batch = new SculptBatch();
  const skin = new THREE.Color(look.skin);
  const knuckle = mix(skin, new THREE.Color('#5a2a1c'), 0.16);
  const nail = mix(skin, new THREE.Color('#f0cdbd'), 0.5);
  const inward = -side;
  const tone = (_x: number, y: number) => mix(skin, knuckle, smoothstep(-y, 0.07, 0.085) * (1 - smoothstep(-y, 0.09, 0.105)));

  batch.add(m.skin, ellipsoid(0.014, 0.046, 0.037, 0, -0.043, 0, 24), tone);
  batch.add(m.skin, ellipsoid(0.0135, 0.029, 0.0175, inward * 0.005, -0.033, 0.02, 18), skin);
  batch.add(m.skin, loftProfile(limb([[-0.036, 0.023], [-0.005, 0.0235], [0.062, 0.027]], 1), -0.036, 0.062, 22, 8).scale(0.84, 1, 1.12), skin);

  // Index to little finger: staggered Phase 7 lengths & tighter anatomical spacing, curling gracefully inward.
  const fingers = [[0.024, 0.074], [0.008, 0.082], [-0.008, 0.076], [-0.024, 0.06]] as const;
  fingers.forEach(([z, length], i) => {
    const curl = 1 + i * 0.14;
    const p = new THREE.Vector3(0, -0.074, z * 0.92);
    const joints = [p.clone()];
    for (const [share, bend] of [[0.18, 0.12], [0.36, 0.32], [0.27, 0.68], [0.19, 0.98]] as const) {
      const angle = bend * curl;
      p.add(new THREE.Vector3(inward * Math.sin(angle), -Math.cos(angle), 0).multiplyScalar(length * share * 1.18));
      joints.push(p.clone());
    }
    const radius = i === 3 ? 0.0073 : 0.0084;
    const shape = rounded(1, 0.09);
    batch.add(m.skin, taperedTube(joints, 22, 10, (t) => radius * (1 - 0.2 * t) * shape(t)), tone);
    const tipAngle = 0.98 * curl;
    const back = new THREE.Vector3(-inward * Math.cos(tipAngle), -Math.sin(tipAngle), 0).multiplyScalar(radius * 0.62);
    const seat = p.clone().lerp(joints[3], 0.45).add(back);
    batch.add(m.skin, new THREE.SphereGeometry(1, 12, 8).scale(0.0022, 0.0058, 0.0046)
      .rotateZ(inward * tipAngle).translate(seat.x, seat.y, seat.z), nail);
  });

  const thumb = [[0.002, -0.018, 0.022], [0.007, -0.043, 0.042], [0.013, -0.068, 0.051], [0.019, -0.092, 0.05]]
    .map(([x, y, z]) => new THREE.Vector3(inward * x, y, z));
  const thumbShape = rounded(1, 0.1);
  batch.add(m.skin, taperedTube(thumb, 20, 10, (t) => 0.0108 * (1 - 0.15 * t) * thumbShape(t)), skin);
  batch.flush(hand);
  hand.scale.setScalar(scale);
  return hand;
}

export function buildArm(
  parent: THREE.Object3D, m: RigMaterials, look: CharacterLook, body: BodyShape, side: number, rest: ArmPose,
): ArmParts {
  const { sleeve, cuff } = jacketColors(look);
  const girth = body.armGirth;
  const shoulder = new THREE.Group();
  const maleShift = look.gender === 'male' ? 0.008 : 0;
  shoulder.position.set(side * (body.shoulder.x + maleShift), body.shoulder.y, -0.006);
  const upper = new SculptBatch();
  const upperSleeve = limb([
    [-0.322, 0.004], [-0.312, 0.026], [-0.28, 0.043], [-0.14, 0.049], [-0.04, 0.055], [0.015, 0.051],
    [0.042, 0.035], [0.056, 0.004],
  ], girth);
  // Blend the sleeve cap inward toward the trapezius so the shoulder slopes cleanly without a sharp step.
  const upperGeo = loft((u, v) => {
    const y = lerp(-0.322, 0.056, v);
    const p = upperSleeve.point((u * 2 - 1) * Math.PI, y);
    p.x -= side * (look.gender === 'male' ? 0.038 : 0.03) * smoothstep(y, -0.06, 0.056);
    return p;
  }, 36, 36);
  upper.add(m.cloth, upperGeo,
    (_x, y) => mix(sleeve, cuff, 0.5 * smoothstep(-y, 0.2, 0.28)));
  upper.flush(shoulder);

  const elbow = new THREE.Group();
  elbow.position.y = -UPPER_ARM;
  // Yaw after bend, so `inward` swings the forearm across the body.
  elbow.rotation.order = 'YXZ';
  const lower = new SculptBatch();
  const foreSleeve = limb([
    [-0.243, 0.0355], [-0.2, 0.0365], [-0.1, 0.0425], [0, 0.0432], [0.03, 0.028], [0.043, 0.004],
  ], girth);
  lower.add(m.cloth, loftProfile(foreSleeve, -0.243, 0.043, 28, 24), sleeve);
  const cuffBand = limb([[-0.247, 0.037], [-0.241, 0.0385], [-0.205, 0.039], [-0.2, 0.0372]], girth);
  lower.add(m.cloth, loftProfile(cuffBand, -0.247, -0.2, 28, 6), cuff);
  if (look.top !== 'scrubs') {
    const shirtCuff = limb([[-0.258, 0.03], [-0.22, 0.032]], girth);
    lower.add(m.cloth, loftProfile(shirtCuff, -0.258, -0.22, 24, 2), new THREE.Color(look.topColor));
  }
  lower.flush(elbow);

  const hand = buildHand(m, look, body.handScale, side);
  hand.position.y = -FOREARM;
  elbow.add(hand);
  shoulder.add(elbow);
  parent.add(shoulder);
  return { side, shoulder, elbow, hand, rest };
}

/**
 * Sculpted boy/girl base bodies for the visitor crowd. Each gender is sculpted once and cached;
 * every visitor reuses those geometries with their own colours and a small skeleton, so shoulders,
 * elbows, hips and knees bend as one continuous surface. The player uses an articulated face for close-up reflections.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildHead, LID_OPEN, LID_SHUT, type HeadParts } from './rig-head';
import { createRigMaterials } from './rig-materials';
import { BODY_SHAPES, CHARACTER_LOOKS, SCULPT_HEIGHT } from './DoctorBodyProfiles';
import {
  Profile, bump, curveAt, ellipsoid, lerp, loft, loftProfile, rounded, smoothstep, taperedTube, type Ring,
} from './rig-sculpt';
import {
  ARM_RINGS, CAP_HEIGHT, CUFF_RINGS, FINGERS, LONG_HAIR_RINGS, NOSE_RIDGE, PALM_RINGS, SHOE_RINGS, SLEEVE_RINGS,
  chestRelief, footwear, stocking, trousers,
  VISITOR_BUILDS, type VisitorGender,
} from './visitor-builds';

export type { VisitorGender };
type VisitorSlot = 'skin' | 'hair' | 'top' | 'bottom' | 'shoe';
export type VisitorColors = Record<VisitorSlot, number>;
type Pair<T> = readonly [T, T];
/** The third influence shares the centre of the seat between the two thighs. */
type Weigh = (x: number, y: number, z: number) => readonly [number, number, number, number?, number?];
/** Brightness multiplier on the slot colour. */
type Tone = (x: number, y: number, z: number) => number;

const SLOTS: readonly VisitorSlot[] = ['skin', 'hair', 'top', 'bottom', 'shoe'];
const ROUGHNESS: Record<VisitorSlot, number> = { skin: 0.62, hair: 0.7, top: 0.88, bottom: 0.9, shoe: 0.5 };
const SIDES = [-1, 1] as const;

// Bone order: pelvis, chest, head, then left/right pairs.
const PELVIS = 0;
const CHEST = 1;
const HEAD = 2;
const ARM = 3;
const FOREARM = 5;
const THIGH = 7;
const SHIN = 9;
const FOOT = 11;
const PARENTS = [-1, PELVIS, CHEST, CHEST, CHEST, ARM, ARM + 1, PELVIS, PELVIS, THIGH, THIGH + 1, SHIN, SHIN + 1];

const UPPER_ARM = 0.28;
const WRIST = 0.542;
const HIP_Y = 0.9;
const KNEE_Y = 0.49;
const ANKLE_Y = 0.08;
const TOE_Z = SHOE_RINGS[0][3] * Math.cos(0.105);
const HEEL_Z = SHOE_RINGS[0][2] * Math.cos(0.105);

/** Origin of the hand along the arm. */
const HAND_Y = -WRIST - 0.016;

/** Distance of the shirt fabric from the trunk profile. */
const CLOTH = 0.006;
const TRUNK_POWER = 2.25;
/** How far the deltoid cap leans into the trapezius, so the shoulder slopes instead of ending in a ball. */
const SHOULDER_LEAN = 0.044;
/** Reach of the fillet between sleeve and torso, giving a smooth rounded shoulder even when arms lift onto armrests. */
const SHOULDER_FILLET = 0.078;

const HIP_BEND = [0.69, 0.945] as const;

/** Sculpted parts gathered per colour slot, with skinning and shading baked into the vertices. */
class BodyBatch {
  private readonly parts: Record<VisitorSlot, THREE.BufferGeometry[]> = { skin: [], hair: [], top: [], bottom: [], shoe: [] };

  /** Weights and tones are evaluated before `place` moves the part onto the body. */
  add(slot: VisitorSlot, geometry: THREE.BufferGeometry, weigh: Weigh, tone: Tone = () => 1, place?: THREE.Matrix4): void {
    geometry.deleteAttribute('uv');
    const position = geometry.getAttribute('position');
    const colors: number[] = [];
    const bones: number[] = [];
    const weights: number[] = [];
    for (let i = 0; i < position.count; i += 1) {
      const at = [position.getX(i), position.getY(i), position.getZ(i)] as const;
      const [a, b, share, c = 0, extra = 0] = weigh(...at);
      const shade = tone(...at);
      colors.push(shade, shade, shade);
      bones.push(a, b, c, 0);
      weights.push(1 - (share + extra), share, extra, 0);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    if (place) geometry.applyMatrix4(place);
    this.parts[slot].push(geometry);
  }

  bake(scale: number): Record<VisitorSlot, THREE.BufferGeometry> {
    const bakeSlot = (slot: VisitorSlot) => mergeGeometries(this.parts[slot]).scale(scale, scale, scale);
    return { skin: bakeSlot('skin'), hair: this.parts.hair.length ? bakeSlot('hair') : new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3)), top: bakeSlot('top'), bottom: bakeSlot('bottom'), shoe: bakeSlot('shoe') };
  }
}

const only = (bone: number): Weigh => () => [bone, bone, 0];

const trunkWeights: Weigh = (_x, y) => (y < 1.47
  ? [PELVIS, CHEST, smoothstep(y, 0.98, 1.16)]
  : [CHEST, HEAD, smoothstep(y, 1.49, 1.56)]);

/** Half width, back and front of a profile at one height. */
function section(profile: Profile, y: number): Ring {
  return [y, profile.point(Math.PI / 2, y).x, profile.point(Math.PI, y).z, profile.point(0, y).z];
}

/** Shoulders and neck share one profile, so the neck grows out of the torso without a seam. */
function trunkRings(gender: VisitorGender): Ring[] {
  const body = BODY_SHAPES[gender];
  const { hemRings, chestRings } = VISITOR_BUILDS[gender];
  const hemTop = hemRings[hemRings.length - 1][0];
  const chestBottom = chestRings.length > 0 ? chestRings[0][0] : 1.5;
  const [, , neckMid, neckTop] = body.neck;
  return [
    ...hemRings,
    ...body.torso.filter(([y]) => y > hemTop && y < chestBottom),
    ...chestRings,
    [1.52, neckMid[1] * 1.14, neckMid[2] * 1.04, neckMid[3] * 1.12],
    [1.55, neckMid[1], neckMid[2], neckMid[3]],
    neckTop,
  ];
}

type TemplateKey = VisitorGender | 'boy' | 'girl' | `player-${VisitorGender}`;

function trunkProfile(gender: VisitorGender, isChild = false): Profile {
  const bust = isChild || gender === 'male' ? 0 : BODY_SHAPES[gender].bust;
  return new Profile(trunkRings(gender), TRUNK_POWER, chestRelief(bust));
}

/**
 * Smooth join between the shirt body and one sleeve. Both surfaces are drawn onto the same fillet, the
 * points where sqrt(distance to torso) + sqrt(distance to sleeve) = sqrt(reach), so they run into each
 * other with matching normals instead of crossing in a crease. All points are in body space.
 */
class ShoulderJoin {
  private readonly place: THREE.Matrix4;
  private readonly toArm: THREE.Matrix4;
  private readonly sleeve: Profile;
  /** The trunk without its chest relief. */
  private readonly shell: Profile;
  private readonly reach: number;

  constructor(gender: VisitorGender, private readonly side: number, private readonly trunk: Profile) {
    const { armGirth } = BODY_SHAPES[gender];
    this.place = armMatrix(gender, side);
    this.toArm = this.place.clone().invert();
    this.sleeve = limb(SLEEVE_RINGS, armGirth);
    this.shell = new Profile(trunkRings(gender), TRUNK_POWER);
    this.reach = SHOULDER_FILLET * armGirth;
  }

  /** Height along the arm, 0 at the shoulder joint. */
  armY(p: THREE.Vector3): number {
    return p.clone().applyMatrix4(this.toArm).y;
  }

  /** Point on the sleeve or its deltoid cap, `offset` out along the surface normal. */
  sleevePoint(angle: number, y: number, offset: number): THREE.Vector3 {
    const seat = Math.min(y, 0);
    const [, half, back, front] = section(this.sleeve, seat);
    const middle = (front + back) / 2;
    const rise = Math.max(0, y) / CAP_HEIGHT;
    const round = Math.max(0.01, Math.sqrt(Math.max(0, 1 - rise * rise)));
    const p = this.sleeve.point(angle, seat);
    p.set(p.x * round, y, middle + (p.z - middle) * round);
    const normal = new THREE.Vector3(p.x / half ** 2, rise / CAP_HEIGHT, (p.z - middle) / ((front - back) / 2) ** 2).normalize();
    p.addScaledVector(normal, offset);
    p.x -= this.side * this.lean(p.y);
    return p.applyMatrix4(this.place);
  }

  /** Pushes a surface point out onto the fillet; `at` gives the point for an offset along its surface. */
  settle(at: (offset: number) => THREE.Vector3, own: 'trunk' | 'sleeve'): THREE.Vector3 {
    const rest = at(0);
    const reach = this.reachAt(this.armY(rest));
    if (reach < 1e-5) return rest;
    const ownGap = own === 'trunk' ? this.trunkGap(rest) : this.sleeveGap(rest);
    const gaps = (p: THREE.Vector3): readonly [number, number] => (own === 'trunk'
      ? [this.trunkGap(p) - ownGap, this.sleeveGap(p)]
      : [this.sleeveGap(p) - ownGap, this.trunkGap(p)]);
    const outside = (p: THREE.Vector3) => {
      const [mine, other] = gaps(p);
      return Math.sqrt(Math.max(0, mine)) + Math.sqrt(Math.max(0, other)) >= Math.sqrt(this.reachAt(this.armY(p)));
    };
    if (outside(rest)) return rest;

    // The surfaces meet at a quarter of the reach; beyond that this one only has to stay hidden.
    let far = 0.32 * reach;
    if (outside(at(far))) {
      let near = 0;
      for (let i = 0; i < 10; i += 1) {
        const middle = (near + far) / 2;
        if (outside(at(middle))) far = middle;
        else near = middle;
      }
    }
    const [mine, other] = gaps(at(far));
    // Keep a gentle clean separation along the seam so sleeve and trunk triangles never z-fight or cross in a sawtooth V when raised.
    const bias = own === 'trunk' ? -0.0022 : 0.0006;
    return at(far + bias * smoothstep(mine - other, -0.04 * reach, 0.12 * reach));
  }

  /** Share of the arm bone. Sleeve and torso agree around the shoulder and part ways below the armpit. */
  armShare(p: THREE.Vector3, own: 'trunk' | 'sleeve'): number {
    const y = this.armY(p);
    const joint = smoothstep(-y, -0.072, 0.048);
    if (joint <= 0) return 0;
    const free = smoothstep(-y, 0.018, 0.125);
    const nearer = smoothstep(this.trunkGap(p) - this.sleeveGap(p), -0.045, 0.045);
    return joint * (own === 'sleeve' ? lerp(nearer, 1, free) : nearer * (1 - free));
  }

  private lean(y: number): number {
    return SHOULDER_LEAN * smoothstep(y, -0.075, CAP_HEIGHT);
  }

  /** The fillet fades out into a natural fold under the arm, and before it reaches the collar. */
  private reachAt(y: number): number {
    return this.reach * smoothstep(y, -0.125, -0.025) * (1 - smoothstep(y, 0.058, 0.092));
  }

  /** Approximate distance from the sleeve, negative inside. */
  private sleeveGap(p: THREE.Vector3): number {
    const q = p.clone().applyMatrix4(this.toArm);
    const [, half, back, front] = section(this.sleeve, Math.min(0, Math.max(SLEEVE_RINGS[0][0], q.y)));
    const x = q.x + this.side * this.lean(q.y);
    const z = q.z - (front + back) / 2;
    const rise = Math.max(0, q.y);
    const ratio = Math.hypot(x / half, z / ((front - back) / 2), rise / CAP_HEIGHT);
    return ratio > 0 ? Math.hypot(x, z, rise) * (1 - 1 / ratio) : -half;
  }

  /** Approximate distance from the shirt body, negative inside. */
  private trunkGap({ x, y, z }: THREE.Vector3): number {
    const [, bareHalf, back, front] = section(this.shell, y);
    const half = bareHalf + CLOTH;
    const depth = (front - back) / 2 + CLOTH;
    let ahead = z - (front + back) / 2;
    if (ahead > 0) {
      const angle = Math.asin(Math.min(1, Math.abs(x) / half) ** (TRUNK_POWER / 2));
      const relief = this.trunk.point(angle, y).z - this.shell.point(angle, y).z;
      ahead -= relief * smoothstep(ahead, 0, 0.02);
    }
    const ratio = (Math.abs(x / half) ** TRUNK_POWER + Math.abs(ahead / depth) ** TRUNK_POWER) ** (1 / TRUNK_POWER);
    return ratio > 0 ? Math.hypot(x, ahead) * (1 - 1 / ratio) : -depth;
  }
}

function addTrunk(batch: BodyBatch, gender: VisitorGender, trunk: Profile, joins: Pair<ShoulderJoin>): void {
  const { hem, neckDip } = VISITOR_BUILDS[gender];
  batch.add('skin', loftProfile(trunk, 1.36, BODY_SHAPES[gender].neck[3][0], 40, 22), trunkWeights);

  const neckline = (angle: number) => 1.5 - neckDip * Math.max(0, Math.cos(angle)) ** 2;
  /** Below this the sleeves have no influence on the torso. */
  const joinBottom = 1.25;
  // About 9 mm between vertices, fine enough for the chest and shoulder curves to shade evenly.
  const rows = 50;
  const top = loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    // The first and last rows tuck inwards, giving hem and collar a visible fabric edge.
    const edge = v === 0 || v === 1;
    const inner = Math.min(rows - 2, Math.max(0, v * rows - 1)) / (rows - 2);
    const fall = 0.004 * Math.cos(2 * angle) + 0.0015 * Math.sin(5 * angle);
    const y = lerp(hem - fall, neckline(angle), inner);
    if (edge) return trunk.point(angle, y, -0.004);
    const drape = 0.0018 * Math.sin(angle * 5 + y * 22) * bump(y - 1.055, 0.08)
      + 0.0018 * bump(y - neckline(angle) + 0.006, 0.005) + 0.0015 * bump(y - hem, 0.008);
    const at = (offset: number) => trunk.point(angle, y, CLOTH + drape + offset);
    return y > joinBottom ? joins[angle < 0 ? 0 : 1].settle(at, 'trunk') : at(0);
  }, 72, rows);
  const weigh: Weigh = (x, y, z) => {
    const index = x < 0 ? 0 : 1;
    const share = y > joinBottom ? joins[index].armShare(new THREE.Vector3(x, y, z), 'trunk') : 0;
    return share > 0 ? [CHEST, ARM + index, share] : trunkWeights(x, y, z);
  };
  batch.add('top', top, weigh, (x, y, z) => {
    const collar = y > neckline(Math.atan2(x, z)) - 0.013;
    return collar || y < hem + 0.011 ? 0.87 : 1;
  });
}

function addHead(batch: BodyBatch, gender: VisitorGender): void {
  const { head: rings, nose, brow, hairline } = VISITOR_BUILDS[gender];
  const bottom = rings[0][0];
  const crown = rings[rings.length - 1][0];
  const head = new Profile(rings, 2.2, (x, y) => (
    nose * curveAt(NOSE_RIDGE, y) * bump(x, 0.0085 + 0.004 * bump(y - 1.617, 0.012))
    + brow * 0.004 * bump(Math.abs(x) - 0.028, 0.02) * bump(y - 1.676, 0.008)
    + 0.004 * bump(Math.abs(x) - 0.043, 0.015) * bump(y - 1.625, 0.014)
    - 0.004 * bump(Math.abs(x) - 0.031, 0.013) * bump(y - 1.652, 0.011)
    + 0.0025 * bump(x, 0.018) * bump(y - 1.585, 0.008)
    + 0.003 * bump(x, 0.014) * bump(y - 1.558, 0.009)
  ));
  batch.add('skin', loft((u, v) => {
    // Columns crowd towards the front, where the nose and brow need them.
    const t = u * 2 - 1;
    return head.point(Math.PI * (0.42 * t + 0.58 * t ** 3), lerp(bottom, crown, 0.5 - 0.5 * Math.cos(v * Math.PI)));
  }, 52, 54), only(HEAD));

  const earX = rings[6][1] + 0.003;
  for (const side of SIDES) {
    const place = new THREE.Matrix4().makeRotationY(side * -0.35).setPosition(side * earX, 1.642, -0.006);
    batch.add('skin', ellipsoid(0.0075, 0.029, 0.017, 0, 0, 0, 14), only(HEAD), undefined, place);
    batch.add('skin', new THREE.TorusGeometry(1, 0.2, 8, 20).rotateY(Math.PI / 2).scale(0.017, 0.025, 0.0145).translate(side * 0.005, 0.002, 0),
      only(HEAD), () => 0.95, place);
  }

  const centre = new THREE.Vector3(0, 1.665, -0.005);
  const female = gender === 'female';
  const strands: Tone = (x, y, z) => 0.94 + 0.14 * Math.sin(Math.atan2(x, z + 0.01) * 20 + y * 35);
  batch.add('hair', loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    const y = lerp(curveAt(hairline, Math.abs(angle)), crown, Math.sin((v * Math.PI) / 2));
    const p = head.point(angle, y);
    const volume = lerp(female ? 0.012 : 0.007, female ? 0.017 : 0.019, smoothstep(y, 1.68, 1.76));
    const thickness = lerp(-0.004, volume, smoothstep(v, 0, 0.22));
    return p.addScaledVector(p.clone().sub(centre).normalize(), thickness);
  }, 56, 26), only(HEAD), strands);

  if (female) {
    const lengths = new Profile(LONG_HAIR_RINGS, 2.3);
    batch.add('hair', loft((u, v) => {
      const angle = (u * 2 - 1) * Math.PI;
      const y = lerp(1.415, 1.75, 1 - Math.cos((v * Math.PI) / 2));
      return lengths.point(angle, y, 0.0025 * Math.sin(angle * 11 + y * 22) * bump(y - 1.52, 0.07));
    }, 56, 30), (_x, y) => [HEAD, CHEST, 0.65 * (1 - smoothstep(y, 1.43, 1.54))], strands);
  }
}

/** Limb hanging down local -Y from the shoulder: [y, half width, back, front], thickened by `girth`. */
function limb(rows: readonly Ring[], girth: number): Profile {
  return new Profile(rows.map(([y, w, b, f]): Ring => [y, w * girth, b * girth, f * girth]), 2);
}

function addArm(batch: BodyBatch, gender: VisitorGender, side: number, index: number, join: ShoulderJoin): void {
  const { armGirth, handScale } = BODY_SHAPES[gender];
  const place = armMatrix(gender, side);

  // Arm and palm are one surface, so the wrist has no join to open up or cast a line.
  const palm = PALM_RINGS.map(([y, w, b, f]): Ring => [HAND_Y + y * handScale, w * handScale, b * handScale, f * handScale]);
  const arm = new Profile([...palm, ...ARM_RINGS.map(([y, w, b, f]): Ring => [y, w * armGirth, b * armGirth, f * armGirth])], 2);
  batch.add('skin', loft((u, v) => arm.point((u * 2 - 1) * Math.PI, lerp(palm[0][0], -0.12, v ** 1.6)), 28, 48), (_x, y) => (
    [ARM + index, FOREARM + index, smoothstep(-y, UPPER_ARM - 0.035, UPPER_ARM + 0.035)]
  ), undefined, place);

  const rows = 28;
  const hem = SLEEVE_RINGS[0][0];
  batch.add('top', loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    if (v === 0) return join.sleevePoint(angle, hem + 0.005, -0.008);
    const y = lerp(hem, CAP_HEIGHT, Math.sin(((v * rows - 1) / (rows - 1)) * (Math.PI / 2)));
    return join.settle((offset) => join.sleevePoint(angle, y, offset), 'sleeve');
  }, 36, rows), (x, y, z) => [CHEST, ARM + index, join.armShare(new THREE.Vector3(x, y, z), 'sleeve')],
  (x, y, z) => (join.armY(new THREE.Vector3(x, y, z)) < hem + 0.014 ? 0.84 : 1));

  // Relaxed hand: palm facing the thigh, thumb forward, fingers curling slightly inwards.
  const inward = -side;
  const onHand = place.clone().multiply(new THREE.Matrix4().makeTranslation(0, HAND_Y, 0))
    .multiply(new THREE.Matrix4().makeScale(handScale, handScale, handScale));
  const hold = only(FOREARM + index);
  const tip = rounded(1, 0.16);
  for (const { y, z, length, curl, splay, girth } of FINGERS) {
    // Each phalanx is shorter and bent further towards the thigh than the one before it.
    const joint = new THREE.Vector3(0, y, z);
    const joints = [joint.clone()];
    for (const [share, bend] of [[0.45, 0.12], [0.3, 0.38], [0.25, 0.62]] as const) {
      joint.x += inward * Math.sin(bend * curl) * share * length;
      joint.y -= Math.cos(bend * curl) * share * length;
      joint.z += splay * share;
      joints.push(joint.clone());
    }
    batch.add('skin', taperedTube(joints, 16, 10, (t) => 0.0092 * girth * (1 - 0.2 * t) * tip(t)), hold, undefined, onHand);
  }
  // The ball of the thumb fills the web between thumb and palm.
  batch.add('skin', ellipsoid(0.0125, 0.03, 0.018, inward * 0.005, -0.036, 0.022, 18), hold, undefined, onHand);
  const thumb = [[0.003, -0.018, 0.018], [0.008, -0.042, 0.038], [0.013, -0.064, 0.046], [0.017, -0.084, 0.047]]
    .map(([x, y, z]) => new THREE.Vector3(inward * x, y, z));
  batch.add('skin', taperedTube(thumb, 16, 10, (t) => 0.0122 * (1 - 0.24 * t) * tip(t)), hold, undefined, onHand);
}

function armMatrix(gender: VisitorGender, side: number): THREE.Matrix4 {
  const { shoulder } = BODY_SHAPES[gender];
  const { armTilt, shoulderOut } = VISITOR_BUILDS[gender];
  return new THREE.Matrix4().makeRotationZ(side * armTilt).setPosition(side * (shoulder.x + shoulderOut), shoulder.y, -0.006);
}

function addLegs(batch: BodyBatch, gender: VisitorGender, player: boolean): void {
  const { legX } = BODY_SHAPES[gender];
  const cuffY = CUFF_RINGS[0][0];
  batch.add('bottom', trousers(gender, VISITOR_BUILDS[gender].hem + 0.055, player), (x, y, z) => {
    const index = x < 0 ? 0 : 1;
    if (y < 0.58) return [SHIN + index, THIGH + index, smoothstep(y, KNEE_Y - 0.065, KNEE_Y + 0.065)];
    const front = smoothstep(z, -0.08, 0.09);
    const share = 1 - smoothstep(y, HIP_BEND[0] + 0.11 * front, HIP_BEND[1] - 0.02 * front);
    const right = smoothstep(x, -legX * 0.8, legX * 0.8);
    return [PELVIS, THIGH, share * (1 - right), THIGH + 1, share * right];
  }, (_x, y) => (y < cuffY + 0.009 ? 0.86 : 1));

  const shoe = new Profile(SHOE_RINGS, 2.55);
  SIDES.forEach((side, index) => {
    batch.add('shoe', stocking(gender, side), (_x, y) =>
      [FOOT + index, SHIN + index, smoothstep(y, 0.067, 0.126)], () => 0.028);
    batch.add('shoe', footwear(gender, side, true), only(FOOT + index),
      (_x, y) => y < 0.018 ? 0.055 : y > 0.093 ? 0.18 : 1);
    const place = new THREE.Matrix4().makeRotationY(side * 0.105).setPosition(side * legX, 0, 0);
    place.scale(new THREE.Vector3(BODY_SHAPES[gender].shoeScale, 1, BODY_SHAPES[gender].shoeScale));
    for (let i = 0; i < 3; i += 1) {
      const y = 0.052 + i * 0.007;
      const lace = [-1, -0.5, 0, 0.5, 1].map(t => shoe.at(t * 0.023, y - 0.004 * t * t, 0.0016));
      batch.add('shoe', taperedTube(lace, 10, 6, rounded(0.0023, 0.17)), only(FOOT + index), () => 0.58, place);
    }
  });
}

interface Template {
  geometries: Record<VisitorSlot, THREE.BufferGeometry>;
  /** Joint positions in body space, in bone order. */
  joints: THREE.Vector3[];
  scale: number;
}

const templates = new Map<TemplateKey, Template>();

function visitorTemplate(gender: VisitorGender, isChild: boolean, player: boolean): Template {
  const key: TemplateKey = player ? `player-${gender}` : isChild ? (gender === 'female' ? 'girl' : 'boy') : gender;
  const cached = templates.get(key);
  if (cached) return cached;
  // Children use the neutral straight/flat-chested torso & hips (zero bust, zero adult curves)
  // while keeping their own gender's hair style (ponytail for girls, short hair for boys).
  const bodyGender: VisitorGender = isChild ? 'male' : gender;
  const batch = new BodyBatch();
  const trunk = trunkProfile(bodyGender, isChild);
  const joins = [new ShoulderJoin(bodyGender, SIDES[0], trunk), new ShoulderJoin(bodyGender, SIDES[1], trunk)] as const;
  addTrunk(batch, bodyGender, trunk, joins);
  if (!player) addHead(batch, gender);
  addLegs(batch, bodyGender, player && !isChild);
  SIDES.forEach((side, index) => addArm(batch, bodyGender, side, index, joins[index]));

  const scale = VISITOR_BUILDS[bodyGender].height / SCULPT_HEIGHT;
  const { legX } = BODY_SHAPES[bodyGender];
  const pair = (place: (side: number) => THREE.Vector3) => SIDES.map(place);
  const joints = [
    new THREE.Vector3(0, 0.96, 0), new THREE.Vector3(0, 1.08, 0), new THREE.Vector3(0, 1.525, -0.01),
    ...pair((side) => new THREE.Vector3().applyMatrix4(armMatrix(bodyGender, side))),
    ...pair((side) => new THREE.Vector3(0, -UPPER_ARM, 0).applyMatrix4(armMatrix(bodyGender, side))),
    ...[HIP_Y, KNEE_Y, ANKLE_Y].flatMap((y) => pair((side) => new THREE.Vector3(side * legX, y, 0))),
  ].map((joint) => joint.multiplyScalar(scale));
  const template = { geometries: batch.bake(scale), joints, scale };
  templates.set(key, template);
  return template;
}

/** Frees the GPU side of the shared bodies. The sculpt stays cached, so a remount is instant. */
export function disposeVisitorTemplates(): void {
  for (const { geometries } of templates.values()) SLOTS.forEach((slot) => geometries[slot].dispose());
}

/** One visitor: shared geometry, own colours, own skeleton. */
export class VisitorBody {
  readonly root = new THREE.Group();
  readonly pelvis: THREE.Bone;
  readonly chest: THREE.Bone;
  readonly head: THREE.Bone;
  readonly arms: Pair<THREE.Bone>;
  readonly forearms: Pair<THREE.Bone>;
  readonly thighs: Pair<THREE.Bone>;
  readonly shins: Pair<THREE.Bone>;
  readonly feet: Pair<THREE.Bone>;
  private readonly materials: THREE.Material[];
  private readonly extraMaterials: THREE.Material[] = [];
  private readonly extraGeometries: THREE.BufferGeometry[] = [];
  private readonly restY: number;
  private readonly scale: number;
  private readonly shoeScale: number;

  private readonly playerHead?: HeadParts;
  private blinkTime = 0;

  constructor(gender: VisitorGender, colors: VisitorColors, isChild = false, belly = 0, player = false) {
    const { geometries, joints, scale } = visitorTemplate(gender, isChild, player);
    const bodyGender: VisitorGender = isChild ? 'male' : gender;
    const bones = joints.map(() => new THREE.Bone());
    bones.forEach((bone, i) => {
      bone.position.copy(joints[i]);
      if (PARENTS[i] < 0) return;
      bone.position.sub(joints[PARENTS[i]]);
      bones[PARENTS[i]].add(bone);
    });
    [this.pelvis, this.chest, this.head] = bones;
    this.arms = [bones[ARM], bones[ARM + 1]];
    this.forearms = [bones[FOREARM], bones[FOREARM + 1]];
    this.thighs = [bones[THIGH], bones[THIGH + 1]];
    this.shins = [bones[SHIN], bones[SHIN + 1]];
    this.feet = [bones[FOOT], bones[FOOT + 1]];
    this.restY = this.pelvis.position.y;
    this.scale = scale;
    this.shoeScale = BODY_SHAPES[bodyGender].shoeScale;

    this.pelvis.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    this.root.add(this.pelvis);
    this.materials = SLOTS.map((slot) => {
      let geom = geometries[slot];
      // Seamless vertex-sculpted shirt drape for natural pregnant / fuller female midsection (never a glued-on sphere, never on males!).
      if (slot === 'top' && belly > 0.005 && !isChild && gender === 'female') {
        const cloned = geom.clone();
        const pos = cloned.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i += 1) {
          const sx = pos.getX(i) / scale;
          const sy = pos.getY(i) / scale;
          const sz = pos.getZ(i) / scale;
          if (sz <= 0.01) continue;
          const front = smoothstep(sz, 0.01, 0.075);
          const dy = sy - 1.075;
          const vert = bump(dy, dy > 0 ? 0.11 : 0.085);
          const horiz = bump(sx, 0.125);
          const w = front * vert * horiz;
          if (w > 0.001) {
            pos.setXYZ(
              i,
              (sx + Math.sign(sx) * belly * 0.22 * w) * scale,
              (sy + belly * 0.08 * w) * scale,
              (sz + belly * w) * scale,
            );
          }
        }
        pos.needsUpdate = true;
        cloned.computeVertexNormals();
        this.extraGeometries.push(cloned);
        geom = cloned;
      }
      const material = new THREE.MeshStandardMaterial({ color: colors[slot], roughness: ROUGHNESS[slot], vertexColors: true });
      const mesh = new THREE.SkinnedMesh(geom, material);
      // Preserve the wardrobe slot order even when the articulated head owns the hair.
      mesh.visible = !(player && slot === 'hair');
      mesh.bind(skeleton, new THREE.Matrix4());
      // Fixed bounds: a walking pose never leaves this sphere, so no per-vertex bounds are needed.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.88, 0), 1.15);
      this.root.add(mesh);
      return material;
    });

    this.materials[0].addEventListener('dispose', () => skeleton.dispose());
    if (player) {
      const materials = createRigMaterials();
      const female = gender === 'female';
      const base = CHARACTER_LOOKS[female ? '303' : '101'];
      this.playerHead = buildHead({
        ...base,
        skin: '#' + new THREE.Color(colors.skin).getHexString(),
        hair: '#' + new THREE.Color(colors.hair).getHexString(),
      }, materials);
      const { group } = this.playerHead;
      group.scale.setScalar(scale);
      // The visitor neck pivot sits 10 mm behind the sculpt origin.
      group.position.z = 0.014 * scale;
      this.head.add(group);
      this.extraMaterials.push(...Object.values(materials));
      group.traverse(part => {
        if (part instanceof THREE.Mesh) this.extraGeometries.push(part.geometry);
      });
      return;
    }

    // Natural eyes, irises, pupils, eyebrows, and lips sitting cleanly ON the sculpted head surface (never sunken inside!).
    const { nose, brow: browStrength } = VISITOR_BUILDS[bodyGender];
    const headProfile = new Profile(VISITOR_BUILDS[bodyGender].head, 2.2, (x, y) => (
      nose * curveAt(NOSE_RIDGE, y) * bump(x, 0.0085 + 0.004 * bump(y - 1.617, 0.012))
      + browStrength * 0.004 * bump(Math.abs(x) - 0.028, 0.02) * bump(y - 1.676, 0.008)
      + 0.004 * bump(Math.abs(x) - 0.043, 0.015) * bump(y - 1.625, 0.014)
      - 0.004 * bump(Math.abs(x) - 0.031, 0.013) * bump(y - 1.652, 0.011)
      + 0.0025 * bump(x, 0.018) * bump(y - 1.585, 0.008)
    ));
    const headPivotY = joints[HEAD].y / scale;
    const faceGroup = new THREE.Group();
    faceGroup.scale.setScalar(scale);
    const scleraMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.22 });
    const irisMat = new THREE.MeshStandardMaterial({
      color: gender === 'female' ? '#3d2415' : '#261810',
      roughness: 0.18,
    });
    const pupilMat = new THREE.MeshStandardMaterial({ color: '#090b10', roughness: 0.12 });
    const browMat = new THREE.MeshStandardMaterial({ color: colors.hair, roughness: 0.72 });
    const skinColor = new THREE.Color(colors.skin);
    const lipBase = gender === 'female'
      ? skinColor.clone().lerp(new THREE.Color('#a63f4e'), 0.52)
      : skinColor.clone().lerp(new THREE.Color('#7c3f38'), 0.42);
    const lipMat = new THREE.MeshStandardMaterial({ color: lipBase, roughness: 0.46 });
    this.extraMaterials.push(scleraMat, irisMat, pupilMat, browMat, lipMat);

    const eyeGeo = new THREE.SphereGeometry(0.0108, 12, 10);
    const irisGeo = new THREE.SphereGeometry(0.0058, 10, 8);
    const pupilGeo = new THREE.SphereGeometry(0.003, 8, 8);
    const browGeo = new THREE.BoxGeometry(0.025, 0.0045, 0.005);
    const upperLipGeo = new THREE.SphereGeometry(0.01, 12, 8);
    const lowerLipGeo = new THREE.SphereGeometry(0.0095, 12, 8);
    for (const side of [-1, 1] as const) {
      const ex = side * 0.03;
      const ez = headProfile.at(ex, 1.652).z + 0.0022;
      const eye = new THREE.Mesh(eyeGeo, scleraMat);
      eye.scale.set(1.22, 0.65, 0.5);
      eye.position.set(ex, 1.652 - headPivotY, ez);
      const iris = new THREE.Mesh(irisGeo, irisMat);
      iris.scale.set(1.0, 0.96, 0.45);
      iris.position.set(ex, 1.652 - headPivotY, ez + 0.0046);
      const pupil = new THREE.Mesh(pupilGeo, pupilMat);
      pupil.scale.set(1.0, 1.0, 0.42);
      pupil.position.set(ex, 1.652 - headPivotY, ez + 0.0062);
      const brow = new THREE.Mesh(browGeo, browMat);
      brow.position.set(side * 0.029, 1.673 - headPivotY, headProfile.at(side * 0.029, 1.673).z + 0.004);
      brow.rotation.z = side * (gender === 'female' ? -0.1 : -0.04);
      faceGroup.add(eye, iris, pupil, brow);
    }
    const mouthZ = headProfile.at(0, 1.588).z + 0.0042;
    const upperLip = new THREE.Mesh(upperLipGeo, lipMat);
    upperLip.scale.set(gender === 'female' ? 1.95 : 1.78, gender === 'female' ? 0.38 : 0.32, 0.48);
    upperLip.position.set(0, 1.592 - headPivotY, mouthZ);
    const lowerLip = new THREE.Mesh(lowerLipGeo, lipMat);
    lowerLip.scale.set(gender === 'female' ? 1.85 : 1.68, gender === 'female' ? 0.46 : 0.38, 0.5);
    lowerLip.position.set(0, 1.585 - headPivotY, mouthZ - 0.0005);
    faceGroup.add(upperLip, lowerLip);
    this.head.add(faceGroup);
  }

  get portraitHead() {
    return this.playerHead?.group;
  }

  updateReflectionFace(dt: number): void {
    if (!this.playerHead) return;
    this.blinkTime = (this.blinkTime + dt) % 4.3;
    const blink = 1 - THREE.MathUtils.smoothstep(Math.abs(this.blinkTime - 3.7), 0, 0.105);
    for (const lid of this.playerHead.upperLids) {
      lid.rotation.x = THREE.MathUtils.lerp(LID_OPEN, LID_SHUT, blink);
    }
  }

  /** The seated hip joint is above the underside of the bent thighs. */
  sitOnCushion(top: number): void {
    const bend = Math.PI / 2 - 0.16;
    for (const i of [0, 1] as const) {
      this.thighs[i].rotation.set(-bend, 0, 0, 'XYZ');
      this.shins[i].rotation.set(bend, 0, 0);
      this.feet[i].rotation.set(0.32, 0, 0);
    }
    // Both player builds extend 197–200 mm below the pivot in this pose.
    this.pelvis.position.y = top + 0.203;
  }

  /** Raises or lowers the pelvis so the lowest sole of the current leg pose rests exactly on the floor. */
  plantFeet(): void {
    let lowest = Infinity;
    this.thighs.forEach((thigh, i) => {
      const hip = thigh.rotation.x;
      const knee = hip + this.shins[i].rotation.x;
      const foot = knee + this.feet[i].rotation.x;
      const ankle = HIP_Y - (HIP_Y - KNEE_Y) * Math.cos(hip) - (KNEE_Y - ANKLE_Y) * Math.cos(knee) - ANKLE_Y * Math.cos(foot);
      lowest = Math.min(lowest, ankle - TOE_Z * this.shoeScale * Math.sin(foot), ankle - HEEL_Z * this.shoeScale * Math.sin(foot));
    });
    this.pelvis.position.y = this.restY - lowest * this.scale;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.materials.forEach((material) => material.dispose());
    this.extraMaterials.forEach((material) => material.dispose());
    this.extraGeometries.forEach((geo) => geo.dispose());
  }
}

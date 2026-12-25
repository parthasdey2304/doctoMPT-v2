/**
 * Sculpted boy/girl base bodies for the visitor crowd. Each gender is sculpted once and cached;
 * every visitor reuses those geometries with their own colours and a small skeleton, so shoulders,
 * elbows, hips and knees bend as one continuous surface. Faces are deliberately left featureless.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BODY_SHAPES, SCULPT_HEIGHT } from './DoctorBodyProfiles';
import {
  Profile, bump, curveAt, ellipsoid, lerp, loft, loftProfile, rounded, smoothstep, taperedTube, type Ring,
} from './rig-sculpt';
import {
  ARM_RINGS, BUST, CAP_HEIGHT, CUFF_RINGS, FINGERS, LONG_HAIR_RINGS, NOSE_RIDGE, PALM_RINGS, SHOE_RINGS, SLEEVE_RINGS,
  VISITOR_BUILDS, type VisitorGender,
} from './visitor-builds';

export type { VisitorGender };
type VisitorSlot = 'skin' | 'hair' | 'top' | 'bottom' | 'shoe';
export type VisitorColors = Record<VisitorSlot, number>;
type Pair<T> = readonly [T, T];
/** [bone A, bone B, share of B] for a vertex. */
type Weigh = (x: number, y: number, z: number) => readonly [number, number, number];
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
const TOE_Z = 0.16;
const HEEL_Z = -0.08;

/** Origin of the hand along the arm. */
const HAND_Y = -WRIST - 0.016;

/** Distance of the shirt fabric from the trunk profile. */
const CLOTH = 0.006;
const TRUNK_POWER = 2.25;
/** How far the deltoid cap leans into the trapezius, so the shoulder slopes instead of ending in a ball. */
const SHOULDER_LEAN = 0.034;
/** Reach of the fillet between sleeve and torso, for the male arm. */
const SHOULDER_FILLET = 0.055;

/** Recess of the waistband behind the shirt profile; the fabric itself sits a further `CLOTH` out. */
const FITTED_GAP = 0.008;
const PELVIS_POWER = 2.25;
/** How far each pelvis half runs past the midline, hidden beneath the other half. */
const MIDLINE_OVERLAP = 0.03;
/**
 * Heights over which the thigh hands over to the pelvis. The long zone ending right at the joint keeps
 * a full stride one even curve, and leaves too little travel at the hem to push through the shirt.
 */
const HIP_BEND = [0.64, 0.89] as const;
/** Inward fold of the trouser cuff. */
const CUFF_LIP = 0.008;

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
      const [a, b, share] = weigh(...at);
      const shade = tone(...at);
      colors.push(shade, shade, shade);
      bones.push(a, b, 0, 0);
      weights.push(1 - share, share, 0, 0);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    if (place) geometry.applyMatrix4(place);
    this.parts[slot].push(geometry);
  }

  bake(scale: number): Record<VisitorSlot, THREE.BufferGeometry> {
    const bakeSlot = (slot: VisitorSlot) => mergeGeometries(this.parts[slot]).scale(scale, scale, scale);
    return { skin: bakeSlot('skin'), hair: bakeSlot('hair'), top: bakeSlot('top'), bottom: bakeSlot('bottom'), shoe: bakeSlot('shoe') };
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

/** Two separate contours with a shallow dip at the sternum: a gentle slope above, rounder below. */
function bustContour(x: number, y: number): number {
  const side = (outward: number) => Math.exp(-((outward / (outward < 0 ? BUST.inner : BUST.outer)) ** 2));
  const rise = y - BUST.y;
  return (side(x - BUST.x) + side(-x - BUST.x)) * Math.exp(-((rise / (rise > 0 ? BUST.above : BUST.below)) ** 2));
}

function trunkProfile(gender: VisitorGender): Profile {
  const { bust } = BODY_SHAPES[gender];
  const relief = gender === 'female'
    ? (x: number, y: number) => bust * bustContour(x, y)
    : (x: number, y: number) => 0.007 * (bump(x - 0.07, 0.045) + bump(x + 0.07, 0.045)) * bump(y - 1.335, 0.045);
  return new Profile(trunkRings(gender), TRUNK_POWER, relief);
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
    return at(far - 0.0015 * smoothstep(mine - other, 0, 0.1 * reach));
  }

  /** Share of the arm bone. Sleeve and torso agree around the shoulder and part ways below the armpit. */
  armShare(p: THREE.Vector3, own: 'trunk' | 'sleeve'): number {
    const y = this.armY(p);
    const joint = smoothstep(-y, -0.05, 0.05);
    if (joint <= 0) return 0;
    const free = smoothstep(-y, 0.03, 0.11);
    const nearer = smoothstep(this.trunkGap(p) - this.sleeveGap(p), -0.03, 0.03);
    return joint * (own === 'sleeve' ? lerp(nearer, 1, free) : nearer * (1 - free));
  }

  private lean(y: number): number {
    return SHOULDER_LEAN * smoothstep(y, -0.07, CAP_HEIGHT);
  }

  /** The fillet fades out into a natural fold under the arm, and before it reaches the collar. */
  private reachAt(y: number): number {
    return this.reach * smoothstep(y, -0.11, -0.02) * (1 - smoothstep(y, 0.055, 0.085));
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
  const rows = 64;
  const top = loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    // The first and last rows tuck inwards, giving hem and collar a visible fabric edge.
    const edge = v === 0 || v === 1;
    const inner = Math.min(rows - 2, Math.max(0, v * rows - 1)) / (rows - 2);
    const y = lerp(hem, neckline(angle), inner);
    if (edge) return trunk.point(angle, y, -0.004);
    const drape = 0.0022 * Math.sin(angle * 5 + y * 26) * bump(y - 1.08, 0.08);
    const at = (offset: number) => trunk.point(angle, y, CLOTH + drape + offset);
    return y > joinBottom ? joins[angle < 0 ? 0 : 1].settle(at, 'trunk') : at(0);
  }, 88, rows);
  const weigh: Weigh = (x, y, z) => {
    const index = x < 0 ? 0 : 1;
    const share = y > joinBottom ? joins[index].armShare(new THREE.Vector3(x, y, z), 'trunk') : 0;
    return share > 0 ? [CHEST, ARM + index, share] : trunkWeights(x, y, z);
  };
  batch.add('top', top, weigh, (x, y, z) => {
    const collar = y > neckline(Math.atan2(x, z)) - 0.013;
    return (collar || y < hem + 0.014 ? 0.84 : 1) * (1 - 0.1 * bump(y - 1.08, 0.07));
  });
}

function addHead(batch: BodyBatch, gender: VisitorGender): void {
  const { head: rings, nose, brow, hairline } = VISITOR_BUILDS[gender];
  const bottom = rings[0][0];
  const crown = rings[rings.length - 1][0];
  const head = new Profile(rings, 2.2, (x, y) => (
    nose * curveAt(NOSE_RIDGE, y) * bump(x, 0.0085 + 0.004 * bump(y - 1.617, 0.012))
    + brow * 0.004 * bump(Math.abs(x) - 0.028, 0.02) * bump(y - 1.676, 0.008)
    - 0.006 * bump(Math.abs(x) - 0.031, 0.013) * bump(y - 1.652, 0.011)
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
  const strands: Tone = (x, y, z) => 0.9 + 0.1 * Math.sin(Math.atan2(x, z + 0.01) * 34 + y * 30);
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

  const rows = 40;
  const hem = SLEEVE_RINGS[0][0];
  batch.add('top', loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    if (v === 0) return join.sleevePoint(angle, hem + 0.005, -0.008);
    const y = lerp(hem, CAP_HEIGHT, Math.sin(((v * rows - 1) / (rows - 1)) * (Math.PI / 2)));
    return join.settle((offset) => join.sleevePoint(angle, y, offset), 'sleeve');
  }, 44, rows), (x, y, z) => [CHEST, ARM + index, join.armShare(new THREE.Vector3(x, y, z), 'sleeve')],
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

/** Trouser leg whose lower end opens into a cuff around the shoe neck. */
function legProfile(gender: VisitorGender): Profile {
  const { leg, shoeScale } = BODY_SHAPES[gender];
  const bare = new Profile(leg, 2.15);
  const cuff = CUFF_RINGS.map(([y, w, b, f]): Ring => {
    const [, half, back, front] = section(bare, y);
    return [y, Math.max(half, w * shoeScale), Math.min(back, b * shoeScale), Math.max(front, f * shoeScale)];
  });
  return new Profile([...cuff, ...leg.filter(([y]) => y > 0.18)], 2.15);
}

/**
 * Trouser leg and its half of the pelvis as one surface from cuff to waistband. The two halves meet
 * at the midline, so hip, glute and crotch curve into the thigh with continuous normals. All shaping
 * happens inside the loft, which keeps the normals true to the final surface.
 */
function onePieceLeg(gender: VisitorGender, shirt: Profile, leg: Profile, side: number): THREE.BufferGeometry {
  const { legX } = BODY_SHAPES[gender];
  const { hem, pelvis: { hips: hipRings, crotchY, peakY, glute: seat } } = VISITOR_BUILDS[gender];
  const hips = new Profile(hipRings, PELVIS_POWER);
  const cuffY = CUFF_RINGS[0][0];
  const rows = 60;

  return loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    const y = v === 0 ? cuffY + 0.004 : lerp(cuffY, hem + 0.06, Math.max(0, (v * rows - 1) / (rows - 1)) ** 1.4);
    const legY = Math.min(y, 0.88);
    const p = leg.point(angle, legY, v === 0 ? -CUFF_LIP : 0);
    // `out` is the distance from the midline towards this leg's own side.
    let out = legX + side * p.x;
    let z = p.z;

    const blend = smoothstep(y, crotchY, peakY);
    if (blend > 0) {
      const across = Math.min(1, Math.max(-1, (side * p.x) / section(leg, legY)[1]));
      const [, half, back, front] = section(hips, Math.max(y, peakY));
      const hipOut = lerp(-MIDLINE_OVERLAP, half, (across + 1) / 2);
      const facing = Math.cos(angle);
      const outline = Math.max(0, 1 - Math.abs(hipOut / half) ** PELVIS_POWER) ** (1 / PELVIS_POWER);
      // Past the midline the edge rounds off and sinks under the other half.
      const turn = across < 0 ? Math.min(1, Math.abs(facing) / 0.35) : 1;
      const sink = 0.006 * smoothstep(-hipOut, 0, 0.02);
      const glute = facing < 0 ? seat.depth * bump(hipOut - seat.out, seat.breadth) * bump(y - seat.y, seat.rise) : 0;
      const depth = (((front - back) / 2) * outline - sink + glute) * turn;
      out = lerp(out, hipOut, blend);
      z = lerp(z, (front + back) / 2 + Math.sign(facing) * depth, blend);
    }

    const press = smoothstep(y, hem - 0.05, hem - 0.005);
    if (press > 0) {
      const [, half, back, front] = section(shirt, Math.max(y, hem));
      const middle = (front + back) / 2;
      const reach = (Math.abs(out / (half - FITTED_GAP)) ** PELVIS_POWER
        + Math.abs((z - middle) / ((front - back) / 2 - FITTED_GAP)) ** PELVIS_POWER) ** (1 / PELVIS_POWER);
      const squeeze = reach > 1 ? lerp(1, 1 / reach, press) : 1;
      out *= squeeze;
      z = middle + (z - middle) * squeeze;
    }
    return new THREE.Vector3(side * out, y, z);
  }, 40, rows);
}

/** Dark inside of a trouser cuff, closed above the ankle, so a lifted heel never shows through the leg. */
function cuffLining(leg: Profile): THREE.BufferGeometry {
  const bottom = CUFF_RINGS[0][0] + 0.004;
  const top = 0.135;
  const [, , back, front] = section(leg, top);
  const middle = (front + back) / 2;
  return loft((u, v) => {
    // Running round the other way turns the surface to face inwards and down.
    const p = leg.point((1 - u * 2) * Math.PI, lerp(bottom, top, Math.min(1, v / 0.6)), -CUFF_LIP);
    const open = 1 - 0.98 * smoothstep(v, 0.6, 1);
    return p.set(p.x * open, p.y, lerp(middle, p.z, open));
  }, 28, 10);
}

function addLegs(batch: BodyBatch, gender: VisitorGender, trunk: Profile): void {
  const body = BODY_SHAPES[gender];
  const leg = legProfile(gender);
  const cuffY = CUFF_RINGS[0][0];
  const shoe = new Profile(SHOE_RINGS, 2.4);
  // The legs follow the pelvis sooner at the midline, so the two halves stay together in a stride.
  const hold = (across: number) => 0.06 * (1 - smoothstep(Math.abs(across), 0, 0.06));
  SIDES.forEach((side, index) => {
    const x = side * body.legX;
    batch.add('bottom', onePieceLeg(gender, trunk, leg, side), (across, y) => (y > 0.57
      ? [THIGH + index, PELVIS, smoothstep(y + hold(across), HIP_BEND[0], HIP_BEND[1])]
      : [SHIN + index, THIGH + index, smoothstep(y, KNEE_Y - 0.05, KNEE_Y + 0.05)]),
    (_x, y) => (y < cuffY + 0.01 ? 0.82 : 1));
    batch.add('bottom', cuffLining(leg).translate(x, 0, 0), only(SHIN + index), () => 0.2);
    // Sock: fills the shoe opening under the cuff when the ankle bends. Charcoal even on white shoes.
    batch.add('shoe', ellipsoid(0.0345, 0.034, 0.0575, 0, 0.092, -0.008, 20)
      .scale(body.shoeScale, 1, body.shoeScale).rotateY(side * 0.12).translate(x, 0, 0), only(FOOT + index), () => 0.05);
    batch.add('shoe', loftProfile(shoe, 0, 0.1, 30, 16)
      .scale(body.shoeScale, 1, body.shoeScale).rotateY(side * 0.12).translate(x, 0, 0), only(FOOT + index), (_x, y) => (y < 0.012 ? 0.45 : 1));
    // Closes the sole, which shows when the heel lifts.
    batch.add('shoe', new THREE.SphereGeometry(1, 24, 4).scale(0.041 * body.shoeScale, 0.002, 0.127 * body.shoeScale)
      .translate(0, 0.002, 0.0445 * body.shoeScale).rotateY(side * 0.12).translate(x, 0, 0), only(FOOT + index), () => 0.45);
  });
}

interface Template {
  geometries: Record<VisitorSlot, THREE.BufferGeometry>;
  /** Joint positions in body space, in bone order. */
  joints: THREE.Vector3[];
  scale: number;
}

const templates = new Map<VisitorGender, Template>();

function visitorTemplate(gender: VisitorGender): Template {
  const cached = templates.get(gender);
  if (cached) return cached;
  const batch = new BodyBatch();
  const trunk = trunkProfile(gender);
  const joins = [new ShoulderJoin(gender, SIDES[0], trunk), new ShoulderJoin(gender, SIDES[1], trunk)] as const;
  addTrunk(batch, gender, trunk, joins);
  addHead(batch, gender);
  addLegs(batch, gender, trunk);
  SIDES.forEach((side, index) => addArm(batch, gender, side, index, joins[index]));

  const scale = VISITOR_BUILDS[gender].height / SCULPT_HEIGHT;
  const { legX } = BODY_SHAPES[gender];
  const pair = (place: (side: number) => THREE.Vector3) => SIDES.map(place);
  const joints = [
    new THREE.Vector3(0, 0.96, 0), new THREE.Vector3(0, 1.08, 0), new THREE.Vector3(0, 1.525, -0.01),
    ...pair((side) => new THREE.Vector3().applyMatrix4(armMatrix(gender, side))),
    ...pair((side) => new THREE.Vector3(0, -UPPER_ARM, 0).applyMatrix4(armMatrix(gender, side))),
    ...[HIP_Y, KNEE_Y, ANKLE_Y].flatMap((y) => pair((side) => new THREE.Vector3(side * legX, y, 0))),
  ].map((joint) => joint.multiplyScalar(scale));
  const template = { geometries: batch.bake(scale), joints, scale };
  templates.set(gender, template);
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
  private readonly restY: number;
  private readonly scale: number;

  constructor(gender: VisitorGender, colors: VisitorColors) {
    const { geometries, joints, scale } = visitorTemplate(gender);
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

    this.pelvis.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    this.root.add(this.pelvis);
    this.materials = SLOTS.map((slot) => {
      const material = new THREE.MeshStandardMaterial({ color: colors[slot], roughness: ROUGHNESS[slot], vertexColors: true });
      const mesh = new THREE.SkinnedMesh(geometries[slot], material);
      mesh.bind(skeleton, new THREE.Matrix4());
      // Fixed bounds: a walking pose never leaves this sphere, so no per-vertex bounds are needed.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.88, 0), 1.15);
      this.root.add(mesh);
      return material;
    });
    // Also releases the bone texture when a scene teardown only disposes materials.
    this.materials[0].addEventListener('dispose', () => skeleton.dispose());
  }

  /** Raises or lowers the pelvis so the lowest sole of the current leg pose rests exactly on the floor. */
  plantFeet(): void {
    let lowest = Infinity;
    this.thighs.forEach((thigh, i) => {
      const hip = thigh.rotation.x;
      const knee = hip + this.shins[i].rotation.x;
      const foot = knee + this.feet[i].rotation.x;
      const ankle = HIP_Y - (HIP_Y - KNEE_Y) * Math.cos(hip) - (KNEE_Y - ANKLE_Y) * Math.cos(knee) - ANKLE_Y * Math.cos(foot);
      lowest = Math.min(lowest, ankle - TOE_Z * Math.sin(foot), ankle - HEEL_Z * Math.sin(foot));
    });
    this.pelvis.position.y = this.restY - lowest * this.scale;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.materials.forEach((material) => material.dispose());
  }
}

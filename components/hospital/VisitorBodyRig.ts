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
  ARM_RINGS, CUFF_RINGS, LONG_HAIR_RINGS, NOSE_RIDGE, SHOE_RINGS, SLEEVE_RINGS, VISITOR_BUILDS, type VisitorGender,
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

/** Recess of the waistband and thighs behind the shirt profile; the fabric itself sits a further 6 mm out. */
const WAIST_GAP = 0.02;
const THIGH_GAP = 0.023;
/** The one-piece trousers move rigidly with the shirt hem, so they can sit closer to it. */
const FITTED_GAP = 0.008;

/** Heights between which a one-piece trouser leg turns from a thigh into its half of the pelvis. */
const CROTCH_Y = 0.72;
const HIP_PEAK_Y = 0.87;
const PELVIS_POWER = 2.25;
/** How far each pelvis half runs past the midline, hidden beneath the other half. */
const MIDLINE_OVERLAP = 0.03;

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

/** Presses trousers inside the shirt from the hem up, easing back to their own shape just below it. */
function tuck(geometry: THREE.BufferGeometry, shirt: Profile, hem: number, gap: number): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i += 1) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const press = smoothstep(y, hem - 0.09, hem - 0.015);
    if (press <= 0) continue;
    const [, half, back, front] = section(shirt, Math.max(y, hem));
    const middle = (front + back) / 2;
    const reach = Math.hypot(x / (half - gap), (z - middle) / ((front - back) / 2 - gap));
    if (reach <= 1) continue;
    const squeeze = lerp(1, 1 / reach, press);
    position.setX(i, x * squeeze);
    position.setZ(i, middle + (z - middle) * squeeze);
  }
  return geometry;
}

function trunkProfile(gender: VisitorGender): Profile {
  const body = BODY_SHAPES[gender];
  const { hemRings } = VISITOR_BUILDS[gender];
  const hemTop = hemRings[hemRings.length - 1][0];
  const [, , neckMid, neckTop] = body.neck;
  // Shoulders and neck share one profile, so the neck grows out of the torso without a seam.
  const rings: Ring[] = [
    ...hemRings,
    ...body.torso.filter(([y]) => y > hemTop && y < 1.5),
    [1.52, neckMid[1] * 1.14, neckMid[2] * 1.04, neckMid[3] * 1.12],
    [1.55, neckMid[1], neckMid[2], neckMid[3]],
    neckTop,
  ];
  const relief = gender === 'female'
    // One soft contour under the fabric: gentle slope from above, fuller below.
    ? (x: number, y: number) => body.bust * (bump(x - 0.06, 0.046) + bump(x + 0.06, 0.046)) * bump(y - 1.285, y > 1.285 ? 0.066 : 0.043)
    : (x: number, y: number) => 0.007 * (bump(x - 0.07, 0.045) + bump(x + 0.07, 0.045)) * bump(y - 1.335, 0.045);
  return new Profile(rings, 2.25, relief);
}

function addTrunk(batch: BodyBatch, gender: VisitorGender, trunk: Profile): void {
  const { hem, neckDip } = VISITOR_BUILDS[gender];
  batch.add('skin', loftProfile(trunk, 1.36, BODY_SHAPES[gender].neck[3][0], 40, 22), trunkWeights);

  const neckline = (angle: number) => 1.5 - neckDip * Math.max(0, Math.cos(angle)) ** 2;
  const rows = 40;
  const top = loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    // The first and last rows tuck inwards, giving hem and collar a visible fabric edge.
    const edge = v === 0 || v === 1;
    const inner = Math.min(rows - 2, Math.max(0, v * rows - 1)) / (rows - 2);
    const y = lerp(hem, neckline(angle), inner);
    const drape = 0.0022 * Math.sin(angle * 5 + y * 26) * bump(y - 1.08, 0.08);
    return trunk.point(angle, y, edge ? -0.004 : 0.006 + drape);
  }, 52, rows);
  batch.add('top', top, trunkWeights, (x, y, z) => {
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

function addArm(batch: BodyBatch, gender: VisitorGender, side: number, index: number): void {
  const { armGirth, handScale } = BODY_SHAPES[gender];
  const weigh: Weigh = (_x, y) => (y > -0.15
    ? [CHEST, ARM + index, smoothstep(-y, -0.05, 0.05)]
    : [ARM + index, FOREARM + index, smoothstep(-y, UPPER_ARM - 0.035, UPPER_ARM + 0.035)]);
  const place = armMatrix(gender, side);

  batch.add('skin', loftProfile(limb(ARM_RINGS, armGirth), -0.59, -0.12, 24, 32), weigh, undefined, place);

  const sleeve = limb(SLEEVE_RINGS, armGirth);
  batch.add('top', loft((u, v) => {
    const y = v === 0 ? -0.185 : lerp(-0.19, 0.056, Math.sin(((v * 26 - 1) / 25) * (Math.PI / 2)));
    const p = sleeve.point((u * 2 - 1) * Math.PI, y, v === 0 ? -0.008 : 0);
    // Lean the deltoid into the trapezius so the shoulder slopes instead of ending in a ball.
    p.x -= side * 0.034 * smoothstep(y, -0.06, 0.056);
    return p;
  }, 28, 26), weigh, (_x, y) => (y < -0.176 ? 0.84 : 1), place);

  // Relaxed hand: palm facing the thigh, thumb forward, fingers curling slightly inwards.
  const inward = -side;
  const onHand = place.clone().multiply(new THREE.Matrix4().makeTranslation(0, -WRIST - 0.016, 0))
    .multiply(new THREE.Matrix4().makeScale(handScale, handScale, handScale));
  const hold = only(FOREARM + index);
  batch.add('skin', ellipsoid(0.0155, 0.05, 0.038, 0, -0.04, 0, 18), hold, undefined, onHand);
  batch.add('skin', ellipsoid(0.0135, 0.028, 0.017, inward * 0.004, -0.032, 0.02, 14), hold, undefined, onHand);
  for (const [z, length] of [[0.026, 0.07], [0.0088, 0.077], [-0.0088, 0.072], [-0.0252, 0.057]] as const) {
    const joints = [0, 0.35, 0.7, 1].map((t) => new THREE.Vector3(inward * 0.026 * t * t, -0.07 - length * 1.08 * t, z * (1 - 0.1 * t)));
    const tip = rounded(1, 0.12);
    batch.add('skin', taperedTube(joints, 12, 8, (t) => 0.0092 * (1 - 0.22 * t) * tip(t)), hold, undefined, onHand);
  }
  const thumb = [[0.002, -0.014, 0.02], [0.007, -0.04, 0.041], [0.012, -0.064, 0.05], [0.017, -0.086, 0.05]]
    .map(([x, y, z]) => new THREE.Vector3(inward * x, y, z));
  const thumbTip = rounded(1, 0.12);
  batch.add('skin', taperedTube(thumb, 12, 8, (t) => 0.0115 * (1 - 0.18 * t) * thumbTip(t)), hold, undefined, onHand);
}

function armMatrix(gender: VisitorGender, side: number): THREE.Matrix4 {
  const { shoulder } = BODY_SHAPES[gender];
  return new THREE.Matrix4().makeRotationZ(side * VISITOR_BUILDS[gender].armTilt).setPosition(side * shoulder.x, shoulder.y, -0.006);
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
  const { hips: hipRings, legX } = BODY_SHAPES[gender];
  const { hem } = VISITOR_BUILDS[gender];
  const hips = new Profile(hipRings, PELVIS_POWER);
  const cuffY = CUFF_RINGS[0][0];
  const rows = 60;

  return loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    const y = v === 0 ? cuffY + 0.004 : lerp(cuffY, hem + 0.06, Math.max(0, (v * rows - 1) / (rows - 1)) ** 1.4);
    const legY = Math.min(y, 0.88);
    const p = leg.point(angle, legY, v === 0 ? -0.006 : 0);
    // `out` is the distance from the midline towards this leg's own side.
    let out = legX + side * p.x;
    let z = p.z;

    const blend = smoothstep(y, CROTCH_Y, HIP_PEAK_Y);
    if (blend > 0) {
      const across = Math.min(1, Math.max(-1, (side * p.x) / section(leg, legY)[1]));
      const [, half, back, front] = section(hips, Math.max(y, HIP_PEAK_Y));
      const hipOut = lerp(-MIDLINE_OVERLAP, half, (across + 1) / 2);
      const facing = Math.cos(angle);
      const outline = Math.max(0, 1 - Math.abs(hipOut / half) ** PELVIS_POWER) ** (1 / PELVIS_POWER);
      // Past the midline the edge rounds off and sinks under the other half.
      const turn = across < 0 ? Math.min(1, Math.abs(facing) / 0.35) : 1;
      const sink = 0.006 * smoothstep(-hipOut, 0, 0.02);
      const glute = facing < 0 ? 0.022 * bump(hipOut - 0.07, 0.06) * bump(y - 0.865, 0.05) : 0;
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

function addLegs(batch: BodyBatch, gender: VisitorGender, trunk: Profile): void {
  const body = BODY_SHAPES[gender];
  const { hem } = VISITOR_BUILDS[gender];
  const leg = legProfile(gender);
  const onePiece = gender === 'female';
  if (!onePiece) {
    // The hips never get wider than the thighs they run into, so no shelf forms at the join.
    const hipHalf = body.legX + section(leg, 0.8)[1] - 0.004;
    const hips = new Profile(body.hips.map(([y, w, b, f]): Ring => [y, Math.min(w, hipHalf), b, f]), 2.25);
    batch.add('bottom', tuck(loftProfile(hips, 0.8, hem + 0.06, 44, 18, 0.002), trunk, hem, WAIST_GAP), only(PELVIS));
  }
  const cuffY = CUFF_RINGS[0][0];
  const rows = 48;
  const shoe = new Profile(SHOE_RINGS, 2.4);
  SIDES.forEach((side, index) => {
    const x = side * body.legX;
    // Rows crowd towards the cuff; the first one tucks inwards as a rounded fabric edge.
    const trouser = onePiece ? onePieceLeg(gender, trunk, leg, side) : tuck(loft((u, v) => leg.point(
      (u * 2 - 1) * Math.PI,
      v === 0 ? cuffY + 0.004 : lerp(cuffY, 0.88, Math.max(0, (v * rows - 1) / (rows - 1)) ** 1.4),
      v === 0 ? -0.006 : 0,
    ), 28, rows).translate(x, 0, 0), trunk, hem, THIGH_GAP);
    // One-piece legs follow the pelvis sooner at the midline, so the halves stay together in a stride.
    const hold = (across: number) => (onePiece ? 0.03 * (1 - smoothstep(Math.abs(across), 0, 0.06)) : 0);
    // The thigh bends wholly below the hem, so a stride cannot push it through the shirt.
    batch.add('bottom', trouser, (across, y) => (y > 0.65
      ? [THIGH + index, PELVIS, smoothstep(y + hold(across), 0.7, 0.84)]
      : [SHIN + index, THIGH + index, smoothstep(y, KNEE_Y - 0.05, KNEE_Y + 0.05)]),
    (_x, y) => (y < cuffY + 0.01 ? 0.82 : 1));
    // Sock: fills the shoe opening under the cuff when the ankle bends.
    batch.add('shoe', ellipsoid(0.032, 0.032, 0.053, 0, 0.094, -0.008, 16)
      .scale(body.shoeScale, 1, body.shoeScale).rotateY(side * 0.12).translate(x, 0, 0), only(FOOT + index), () => 0.7);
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
  addTrunk(batch, gender, trunk);
  addHead(batch, gender);
  addLegs(batch, gender, trunk);
  SIDES.forEach((side, index) => addArm(batch, gender, side, index));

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

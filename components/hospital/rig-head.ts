/** Sculpted head with a mouth that really opens: the skin is split along the lip line and morphed. */
import * as THREE from 'three';
import { HEAD_PIVOT_Y, type CharacterLook, type FaceShape } from './DoctorBodyProfiles';
import { addHair } from './rig-hair';
import type { RigMaterials } from './rig-materials';
import {
  Profile, SculptBatch, bump, clamp, ellipsoid, lerp, loft, mix, smoothstep, taperedTube, weldAll,
  type Ring,
} from './rig-sculpt';

export interface HeadParts {
  group: THREE.Group;
  /** Face skin; morph influences are [open, rounded, spread]. */
  face: THREE.Mesh;
  jaw: THREE.Group;
  upperLids: THREE.Group[];
  gazes: THREE.Group[];
  neckAnchor?: THREE.Bone;
}

export const STAFF_HEAD_OFFSET_Z = 0.004;

/** Upper-lid rotation with the eye open and shut. */
export const LID_OPEN = -0.4;
export const LID_SHUT = 0.36;
/** Jaw rotation in radians at `open = 1`. */
export const JAW_DROP = 0.2;
/** Mouth height above the head pivot, in sculpt space. */
export const MOUTH_Y = 0.058;

const MOUTH_HALF = 0.025;
/** Half the gap left between the split rows, so welding keeps them apart. */
const SLIT = 0.0003;
const HINGE = { y: 0.105, z: -0.005 };
const EYE = { x: 0.0315, y: 0.127, bulge: 0.0064 };
const FACE_COLUMNS = 96;

const HEAD_RINGS: readonly Ring[] = [
  [0.006, 0.001, 0.05, 0.052], [0.008, 0.018, 0.03, 0.072], [0.014, 0.031, 0, 0.084], [0.024, 0.043, -0.035, 0.09],
  [0.04, 0.056, -0.052, 0.091], [0.058, 0.063, -0.074, 0.093], [0.078, 0.067, -0.085, 0.091],
  [0.101, 0.074, -0.092, 0.092], [0.127, 0.075, -0.097, 0.09], [0.15, 0.0765, -0.099, 0.093],
  [0.175, 0.075, -0.097, 0.088], [0.2, 0.067, -0.083, 0.073], [0.218, 0.05, -0.061, 0.051],
  [0.23, 0.028, -0.036, 0.027], [0.236, 0.0005, -0.005, -0.004],
];

/** Forward displacement that carves sockets, brow, nose, cheeks and chin into the cranium. */
function faceRelief(face: FaceShape): (x: number, y: number) => number {
  return (x, y) => {
    const side = Math.abs(x);
    const slope = clamp((0.153 - y) / 0.066, 0, 1);
    const bridge = (0.0045 + 0.013 * slope ** 1.5) * bump(x, 0.006 + 0.002 * slope)
      * smoothstep(y, 0.075, 0.089) * (1 - smoothstep(y, 0.15, 0.17));
    const tip = 0.0115 * bump(x, 0.008) * bump(y - 0.086, 0.0058);
    const ala = 0.01 * bump(side - 0.0125, 0.0045) * bump(y - 0.081, 0.0044);
    const philtrum = 0.0016 * bump(side - 0.004, 0.002) * bump(y - 0.07, 0.005);
    const fold = 0.0016 * bump(side - (0.019 + (0.08 - y) * 0.49), 0.0038) * bump(y - 0.069, 0.012);
    const eyeX = EYE.x * (face.eyeSpacing ?? 1);
    return (bridge + tip + ala) * face.nose + philtrum - fold
      - 0.008 * bump(side - eyeX, 0.0155) * bump(y - EYE.y, 0.011)
      - 0.0073 * bump(side - eyeX + 0.012, 0.0052) * bump(y - EYE.y, 0.0055)
      + 0.0048 * face.brow * bump(side - 0.026, 0.018) * bump(y - 0.148, 0.008)
      + 0.006 * face.cheek * bump(side - 0.043, 0.015) * bump(y - 0.103, 0.013)
      - 0.0022 * bump(side - 0.055, 0.012) * bump(y - 0.072, 0.012)
      + 0.004 * bump(x, 0.022) * bump(y - 0.059, 0.014)
      - 0.0025 * bump(x, 0.016) * bump(y - 0.041, 0.0045)
      + 0.0055 * face.chin * bump(x, 0.017) * bump(y - 0.024, 0.009);
  };
}

function shapedRings(face: FaceShape): Ring[] {
  return HEAD_RINGS.map(([y, half, back, front]) => {
    const jaw = lerp(face.jaw, 1, smoothstep(y, 0.045, 0.11));
    return [y, half * face.width * jaw, back, front] as const;
  });
}

/** Full, short beard with a moustache; 1 where hair grows. */
function beardMask(x: number, y: number, z: number): number {
  const side = Math.abs(x);
  if (z < 0.004) return 0;
  const cheekLine = 0.045 + 0.014 * smoothstep(side, 0.018, 0.035) + 0.05 * smoothstep(side, 0.036, 0.071);
  const beard = 1 - smoothstep(y, cheekLine - 0.008, cheekLine + 0.002);
  const moustache = bump(y - 0.07 + side * 0.16, 0.0036) * (1 - smoothstep(side, 0.026, 0.032));
  const lips = bump(side, 0.018) * bump(y - 0.057, 0.005);
  const grain = Math.sin(x * 1371 + y * 591) * Math.cos(y * 1017 - x * 211);
  return clamp(Math.max(beard, moustache) - lips, 0, 1) * (0.94 + 0.06 * grain);
}

type LipSide = 'auto' | 'lower' | 'upper';

/** Adds the open / rounded / spread targets that `setMouthPose` drives, then relaxes the corners into a faint smile. */
function addMouthMorphs(geometry: THREE.BufferGeometry, part: LipSide, hasNeck = false): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const open: number[] = [];
  const round: number[] = [];
  const spread: number[] = [];
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const front = smoothstep(z, 0, 0.05);
    const across = Math.abs(x) / MOUTH_HALF;
    const lens = across < 1 ? (1 - across * across) ** 0.6 : 0;
    const depth = MOUTH_Y - y;
    if (part === 'lower' || (part === 'auto' && depth > SLIT / 2)) {
      const weight = lens + (1 - lens) * smoothstep(depth, 0, 0.022);
      const jawWeight = hasNeck ? smoothstep(y, 0.004, 0.038) : 1;
      const angle = JAW_DROP * weight * front * jawWeight;
      const dy = y - HINGE.y;
      const dz = z - HINGE.z;
      open.push(0, (Math.cos(angle) - 1) * dy - Math.sin(angle) * dz, Math.sin(angle) * dy + (Math.cos(angle) - 1) * dz);
    } else {
      open.push(0, 0.0025 * lens * bump(depth, 0.007) * front, 0);
    }
    const near = bump(x, 0.022) * bump(depth, 0.014) * front;
    round.push(-x * 0.42 * near, 0, 0.007 * near);
    spread.push(x * 0.24 * near, 0.0018 * Math.min(2, across * across) * near, -0.0015 * near);
    const smile = 0.003 * Math.min(1.6, across * across) * bump(x, 0.03) * bump(depth, 0.012) * front;
    position.setY(i, y + smile);
  }
  geometry.morphAttributes.position = [open, round, spread].map((v) => new THREE.Float32BufferAttribute(v, 3));
  geometry.computeVertexNormals();
  // Relative normals follow the chin and vermilion through the same three poses.
  const target = new THREE.BufferGeometry();
  target.setIndex(geometry.index);
  const normal = geometry.getAttribute('normal');
  geometry.morphAttributes.normal = geometry.morphAttributes.position.map(delta => {
    const posed = new THREE.Float32BufferAttribute(new Float32Array(position.array), 3);
    for (let i = 0; i < posed.array.length; i++) posed.array[i] += delta.array[i];
    target.setAttribute('position', posed);
    target.computeVertexNormals();
    const change = target.getAttribute('normal').clone();
    for (let i = 0; i < change.array.length; i++) change.array[i] -= normal.array[i];
    return change;
  });
  geometry.morphTargetsRelative = true;
  return geometry;
}

function addFaceSkin(batch: SculptBatch, m: RigMaterials, look: CharacterLook, surface: Profile, neck?: readonly Ring[]): void {
  // Columns bunch up towards the front, where the features are.
  const angleAt = (u: number) => {
    const turn = (u * 2 - 1) * Math.PI;
    return turn - 0.77 * Math.sin(turn);
  };
  const jawHeight = (angle: number) => lerp(0.052, 0.025, 0.5 + 0.5 * Math.cos(angle));
  const lower = loft((u, v) => {
    const angle = angleAt(u);
    const p = surface.point(angle, lerp(neck ? jawHeight(angle) : 0.006, MOUTH_Y, v));
    if (v === 1 && p.z > 0 && Math.abs(p.x) < MOUTH_HALF) p.y -= SLIT;
    return p;
  }, FACE_COLUMNS, 24);
  const middle = loft((u, v) => surface.point(angleAt(u), lerp(MOUTH_Y, 0.166, v)), FACE_COLUMNS, 44);
  const crown = loft(
    (u, v) => surface.point(angleAt(u), lerp(0.166, 0.236, Math.sin((v * Math.PI) / 2))), FACE_COLUMNS, 12,
  );
  const skin = new THREE.Color(look.skin);
  const blush = mix(skin, new THREE.Color('#b8473a'), 0.32);
  const shade = mix(skin, new THREE.Color('#3a1c14'), 0.4);
  const hair = new THREE.Color(look.hair);
  const stubble = mix(skin, look.greyTemples ? mix(hair, new THREE.Color('#77726d'), 0.19) : hair, 0.92);
  const surfaces = [lower, middle, crown];
  if (neck) {
    const profile = new Profile(neck, 2.1);
    const neckPoint = (angle: number, y: number) => profile.point(angle, y + HEAD_PIVOT_Y)
      .sub(new THREE.Vector3(0, HEAD_PIVOT_Y, STAFF_HEAD_OFFSET_Z));
    const baseY = neck[0][0] - HEAD_PIVOT_Y;
    // Carry the throat up behind the chin before turning out along the jaw.
    // The nape needs a much longer transition to the back of the skull.
    const throat = (angle: number) => smoothstep(Math.cos(angle), -0.32, 0.76);
    const joinHeight = (angle: number) => lerp(-0.027, -0.003, throat(angle));
    surfaces.unshift(loft((u, v) => {
      const angle = angleAt(u);
      return neckPoint(angle, lerp(baseY, joinHeight(angle), v));
    }, FACE_COLUMNS, 12));
    surfaces.unshift(loft((u, t) => {
      const angle = angleAt(u);
      const joinY = joinHeight(angle);
      const endY = jawHeight(angle);
      const start = neckPoint(angle, joinY);
      const end = surface.point(angle, endY);
      const span = endY - joinY;
      const startTangent = neckPoint(angle, joinY + 0.001).sub(start).multiplyScalar(span / 0.001);
      const endTangent = end.clone().sub(surface.point(angle, endY - 0.001)).multiplyScalar(span / 0.001);
      const point = start.clone().multiplyScalar((1 + 2 * t) * (1 - t) ** 2)
        .addScaledVector(startTangent, t * (1 - t) ** 2)
        .addScaledVector(end, t ** 2 * (3 - 2 * t))
        .addScaledVector(endTangent, t ** 2 * (t - 1));
      // Flatten the underside in profile while keeping both endpoint slopes.
      point.y += throat(angle) * t ** 2 * (1 - t) ** 2 * (0.21 - 0.35 * t);
      return point;
    }, FACE_COLUMNS, 16));
  }
  const geometry = addMouthMorphs(weldAll(surfaces), 'auto', !!neck);
  batch.add(m.skin, geometry, (x, y, z) => {
    const side = Math.abs(x);
    const front = smoothstep(z, 0.02, 0.06);
    const warm = 0.5 * bump(side - 0.044, 0.014) * bump(y - 0.094, 0.013) + 0.35 * bump(x, 0.01) * bump(y - 0.086, 0.007);
    const dark = 0.45 * bump(side - EYE.x, 0.014) * bump(y - EYE.y, 0.009) + 0.35 * bump(side - 0.009, 0.003) * bump(y - 0.0765, 0.002);
    const tone = mix(mix(skin, blush, warm * front), shade, dark * front);
    return look.beard ? mix(tone, stubble, beardMask(x, y, z)) : tone;
  });

  const lips = new THREE.Color(look.lips);
  for (const sign of [1, -1]) {
    const upper = sign === 1;
    const pigment = upper ? mix(lips, shade, 0.25) : mix(lips, blush, 0.12);
    const thickness = (upper ? 0.0061 : 0.0077) * (look.face.lipFullness ?? 1);
    // Cross the wet edge, bow out into the vermilion, then feather into the cheek.
    const lip = loft((u, v) => {
      const s = u * 2 - 1;
      const a = Math.abs(s);
      const span = Math.max(0, 1 - a ** 1.8);
      const bow = upper ? 1 + 0.23 * bump(a - 0.29, 0.15) - 0.13 * bump(a, 0.12) : 1;
      const t = upper ? v : 1 - v;
      const x = s * MOUTH_HALF * 1.04;
      const y = MOUTH_Y + sign * (thickness * span * bow * t - 0.00025 * (1 - t));
      const p = surface.at(x, y);
      const roll = 0.0028 * (1 - t) + 0.003 * Math.sin(t * Math.PI);
      p.z += roll * span - 0.0002 - 0.0019 * (1 - smoothstep(t, 0, 0.12));
      return p;
    }, 38, 12);
    batch.add(m.skin, addMouthMorphs(lip, upper ? 'upper' : 'lower'), (x, y) => {
      const t = Math.abs(y - MOUTH_Y) / thickness;
      const edge = smoothstep(t + (x / MOUTH_HALF) ** 2, 0.68, 1.08);
      return mix(mix(pigment, new THREE.Color('#521e23'), 0.78 * bump(t, 0.15)), skin, edge);
    });
  }
}

/** Dark cavity and upper teeth stay with the skull; lower teeth and tongue swing with the jaw. */
function addMouthInterior(skull: SculptBatch, jaw: SculptBatch, m: RigMaterials, surface: Profile): void {
  const lipZ = surface.at(0, MOUTH_Y).z;
  const enamel = new THREE.Color('#f3ede3');
  const swing = (geometry: THREE.BufferGeometry) => geometry.translate(0, -HINGE.y, -HINGE.z);
  skull.add(m.skin, loft((u, v) => {
    const x = (u * 2 - 1) * 0.029;
    return new THREE.Vector3(x, MOUTH_Y + lerp(-0.033, 0.01, v), surface.at(x, MOUTH_Y).z - 0.021);
  }, 18, 4), new THREE.Color('#371319'));
  // Softly scalloped dental arches, with a narrow change of value between incisors.
  for (const upper of [true, false]) {
    const teeth = loft((u, v) => {
      const x = (u * 2 - 1) * 0.021;
      const edge = 0.00032 * Math.cos(x * 785);
      const y = MOUTH_Y + (upper ? lerp(-0.004 + edge, 0.005, v) : lerp(-0.012, -0.006 - edge, v));
      const z = surface.at(x, MOUTH_Y).z - (upper ? 0.0065 : 0.008) - 0.001 * (2 * v - 1) ** 2;
      return new THREE.Vector3(x, y, z);
    }, 48, 5);
    (upper ? skull : jaw).add(m.gloss, upper ? teeth : swing(teeth),
      x => mix(enamel, new THREE.Color('#987769'), 0.22 * Math.max(0, Math.cos(x * 785)) ** 6));
  }
  jaw.add(m.skin, swing(ellipsoid(0.017, 0.0065, 0.019, 0, MOUTH_Y - 0.003, lipZ - 0.03)), new THREE.Color('#ad555a'));
}

/** The lid edge is a latitude on the globe. Both ends taper into a fixed orbital rim. */
function addEye(
  head: THREE.Group, m: RigMaterials, look: CharacterLook, surface: Profile, side: number,
): { lid: THREE.Group; gaze: THREE.Group } {
  const female = look.gender === 'female';
  const radius = female ? 0.016 : 0.0156;
  const eye = new THREE.Group();
  const x = side * EYE.x * (look.face.eyeSpacing ?? 1);
  eye.position.set(x, EYE.y, surface.at(x, EYE.y).z + EYE.bulge - radius);
  head.add(eye);

  const gaze = new THREE.Group();
  const ball = new SculptBatch();
  const iris = new THREE.Color(look.eyes);
  const amber = new THREE.Color('#b9854b');
  const ink = new THREE.Color('#0d0909');
  const skin = new THREE.Color(look.skin);
  const rim = mix(skin, new THREE.Color('#702d27'), 0.29);
  const sclera = new THREE.Color('#ede8df');
  ball.add(m.gloss, new THREE.SphereGeometry(radius, 32, 9, 0, Math.PI * 2, 0, 1.58).rotateX(Math.PI / 2), (x, y) =>
    mix(sclera, rim, 0.32 * smoothstep(Math.abs(x), 0.007, 0.014) + 0.16 * smoothstep(y, 0, 0.006)));
  // Concentric rows on a single corneal dome keep the limbus, pupil and iris co-rotating.
  const cornea = new THREE.SphereGeometry(radius * 1.018, 40, 14, 0, Math.PI * 2, 0, 0.406).rotateX(Math.PI / 2);
  ball.add(m.gloss, cornea, (x, y) => {
    const r = Math.hypot(x, y) / radius;
    const a = Math.atan2(y, x);
    const fibres = Math.sin(17 * a + 4 * r) * Math.cos(7 * a - 5 * r);
    const light = (0.12 + 0.085 * fibres) * (1 - 0.55 * Math.sin(a)) * bump(r - 0.25, 0.09);
    const color = mix(iris, amber, light);
    return mix(mix(ink, color, smoothstep(r, 0.159, 0.186)), ink, 0.88 * smoothstep(r, 0.33, 0.393));
  });
  ball.flush(gaze);
  const glints = new SculptBatch();
  for (const [dx, dy, size] of [[-0.0031, 0.003, 0.00095], [0.0022, -0.002, 0.00042]]) {
    const z = Math.sqrt((radius * 1.018) ** 2 - dx ** 2 - dy ** 2);
    glints.add(m.sparkle, ellipsoid(size, size, size * 0.42, dx, dy, z, 8), sclera);
  }
  glints.flush(gaze);
  eye.add(gaze);

  const fixed = new SculptBatch();
  const mobile = new SculptBatch();
  const lid = new THREE.Group();
  const tilt = look.face.eyeTilt ?? 0.001;
  const lash = mix(new THREE.Color(look.hair), ink, 0.3);
  for (const upper of [true, false]) {
    const R = radius * 1.072;
    const edge = (s: number, offset = 0) => {
      const dx = s * 0.0136;
      const reach = Math.sqrt(R ** 2 - dx ** 2);
      const arch = 1 - s ** 2;
      const height = tilt * side * s + (upper ? (female ? 0.006 : 0.0056) : -0.00455) * arch;
      const angle = Math.asin(height / reach) + offset;
      return new THREE.Vector3(dx, reach * Math.sin(angle), reach * Math.cos(angle));
    };
    if (upper) {
      mobile.add(m.skin, loft((u, v) => edge(2 * u - 1, LID_OPEN + v * 1.78)
        .multiplyScalar(0.992), 28, 10), skin);
    }
    // Ease out onto the socket tangentially. Both lids share their complete corner
    // edges, so the white of the eye cannot peek through a blink at an angle.
    const apron = loft((u, v) => {
      const a = (u - 0.5) * Math.PI;
      const s = Math.sin(a);
      const t = upper ? v : 1 - v;
      const start = edge(s);
      const dx = lerp(start.x, s * 0.021, t);
      const dy = lerp(start.y, tilt * side * s + (upper ? 0.016 : -0.017) * Math.cos(a), t);
      const p = surface.at(x + dx, EYE.y + dy).sub(eye.position);
      const globe = Math.sqrt(Math.max(0, R * R - dx * dx - dy * dy));
      const blend = smoothstep(t, 0.02, 1);
      const tangent = start.z - (start.x * (dx - start.x) + start.y * (dy - start.y)) / start.z;
      p.z = Math.max(globe - 0.0001, lerp(tangent, p.z - 0.00008, blend));
      return p;
    }, 28, 9);
    fixed.add(m.skin, apron, (dx, y) => {
      const edge = bump(y - tilt * side * dx / 0.0136, 0.006);
      return mix(skin, rim, edge * (1 - smoothstep(Math.abs(dx), 0.014, 0.021)));
    });
    const line = Array.from({ length: 25 }, (_, i) => edge(i / 12 - 1, upper ? LID_OPEN : 0));
    const width = upper ? (female ? 0.00075 : 0.00054) : 0.00034;
    (upper ? mobile : fixed).add(m.skin, taperedTube(line, 28, 6,
      t => width * (0.25 + 0.75 * Math.sin(t * Math.PI) ** 0.45)), upper ? lash : mix(rim, lash, 0.48));
  }
  fixed.add(m.skin, ellipsoid(0.0018, 0.0011, 0.0013, -side * 0.0125, -tilt * 0.85, 0.0112, 10), rim);
  fixed.flush(eye);
  mobile.flush(lid);
  lid.rotation.x = LID_OPEN;
  eye.add(lid);
  return { lid, gaze };
}

function addEarsAndBrows(batch: SculptBatch, m: RigMaterials, look: CharacterLook, surface: Profile): void {
  const skin = new THREE.Color(look.skin);
  const inner = mix(skin, new THREE.Color('#5a2418'), 0.35);
  const female = look.gender === 'female';
  for (const side of [-1, 1]) {
    const place = (geometry: THREE.BufferGeometry) => geometry
      .rotateX(-0.12).rotateY(-side * 0.35).translate(side * 0.0765 * look.face.width, 0.112, -0.012);
    batch.add(m.skin, place(ellipsoid(0.005, 0.027, 0.0165, 0, 0, 0)), inner);
    batch.add(m.skin, place(new THREE.TorusGeometry(0.0165, 0.0036, 8, 28).scale(1, 1.6, 1).rotateY(Math.PI / 2)), skin);
    batch.add(m.skin, place(ellipsoid(0.0045, 0.0075, 0.007, 0, -0.026, 0.005, 14)), skin);
    if (female) batch.add(m.metal, ellipsoid(0.0025, 0.0025, 0.0025, side * 0.08 * look.face.width, 0.085, -0.005, 10), new THREE.Color('#d9b36a'));

    const ala = surface.at(side * 0.009, 0.079);
    batch.add(m.skin, ellipsoid(0.0034 * look.face.nose, 0.00125, 0.00085, 0, 0, 0, 12)
      .rotateX(0.68).rotateZ(side * 0.24).translate(ala.x, ala.y, ala.z + 0.0005), mix(inner, new THREE.Color('#361811'), 0.61));

    const hair = new THREE.Color(look.hair);
    const weight = female ? 0.00225 : 0.00315;
    batch.add(m.hair, loft((u, v) => {
      const t = side > 0 ? u : 1 - u;
      const x = (0.011 + 0.043 * t) * look.face.width;
      const arch = (female ? 0.006 : 0.0045) * Math.sin(Math.PI * t ** 1.26);
      const half = weight * (0.58 + 0.42 * smoothstep(t, 0, 0.21)) * (1 - 0.95 * t ** 2.3);
      const y = 0.146 + arch + (look.face.eyeTilt ?? 0) + (2 * v - 1) * half;
      return surface.at(side * x, y, 0.00045 + 0.00048 * Math.sin(Math.PI * v));
    }, 28, 5), (x, y) => mix(hair, inner, 0.1 + 0.08 * Math.sin(x * 1380 + y * 510)));
  }
}

function addGlasses(batch: SculptBatch, m: RigMaterials, look: CharacterLook, surface: Profile): void {
  const frame = new THREE.Color(look.gender === 'male' ? '#1c1f24' : '#4a2f3a');
  const wire = (points: [number, number, number][]) => taperedTube(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), 18, 8, () => 0.0011,
  );
  const bridge = surface.at(0, 0.134).z + 0.002;
  const centre = 0.033 * (look.face.eyeSpacing ?? 1);
  const z = bridge - 0.004;
  const width = 0.023;
  for (const side of [-1, 1]) {
    const ear = 0.081 * look.face.width;
    const shape = look.gender === 'female' ? 0.92 : 0.73;
    const ring = loft((u, v) => {
      const a = u * 2 * Math.PI;
      const b = v * 2 * Math.PI;
      const axis = (t: number) => Math.sign(t) * Math.abs(t) ** shape;
      const dx = width * axis(Math.cos(a)) + 0.00105 * Math.cos(a) * Math.cos(b);
      const dy = 0.016 * axis(Math.sin(a)) + 0.00105 * Math.sin(a) * Math.cos(b);
      return new THREE.Vector3(side * centre + dx, 0.126 + dy, z - side * dx * 0.14 + 0.00105 * Math.sin(b));
    }, 44, 8);
    batch.add(m.gloss, ring, frame);
    batch.add(m.gloss, wire([
      [side * (centre + width), 0.129, z - 0.003], [side * 0.07, 0.131, 0.082],
      [side * ear, 0.136, 0.025], [side * ear, 0.138, -0.015], [side * ear, 0.121, -0.03],
    ]), frame);
    const inner = side * (centre - width);
    batch.add(m.gloss, wire([[inner, 0.129, z + 0.003], [inner * 0.72, 0.133, bridge], [0, 0.134, bridge]]), frame);
    const pad = surface.at(side * 0.008, 0.124);
    batch.add(m.metal, wire([[inner, 0.127, z + 0.003], [pad.x, pad.y, pad.z]]), frame);
  }
}

export function buildHead(look: CharacterLook, m: RigMaterials, neck?: readonly Ring[]): HeadParts {
  const rings = shapedRings(look.face);
  const surface = new Profile(rings, 2.3, faceRelief(look.face));
  const group = new THREE.Group();

  const skin = new SculptBatch();
  addFaceSkin(skin, m, look, surface, neck);
  let [face] = skin.flush(group);
  let neckAnchor: THREE.Bone | undefined;
  if (neck) {
    const geometry = face.geometry;
    const position = geometry.getAttribute('position');
    const indices = new Uint16Array(position.count * 4);
    const weights = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      const z = position.getZ(i);
      // The chin follows the face even where its underside is level with the throat.
      const headWeight = Math.max(smoothstep(y, -0.031, 0.024), smoothstep(z, 0.04, 0.072));
      indices[4 * i + 1] = 1;
      weights[4 * i] = 1 - headWeight;
      weights[4 * i + 1] = headWeight;
    }
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    neckAnchor = new THREE.Bone();
    const skullBone = new THREE.Bone();
    face.removeFromParent();
    const skinned = new THREE.SkinnedMesh(geometry, m.skin);
    skinned.castShadow = true;
    skinned.add(neckAnchor, skullBone);
    skinned.bind(new THREE.Skeleton([neckAnchor, skullBone]));
    group.add(skinned);
    face = skinned;
  }

  const skull = new SculptBatch();
  const jawParts = new SculptBatch();
  addMouthInterior(skull, jawParts, m, surface);
  addEarsAndBrows(skull, m, look, surface);
  if (look.glasses) addGlasses(skull, m, look, surface);
  addHair(skull, m, look, new Profile(rings));
  skull.flush(group);

  const jaw = new THREE.Group();
  jaw.position.set(0, HINGE.y, HINGE.z);
  jawParts.flush(jaw);
  group.add(jaw);

  const eyes = [-1, 1].map((side) => addEye(group, m, look, surface, side));
  return { group, face, jaw, upperLids: eyes.map(({ lid }) => lid), gazes: eyes.map(({ gaze }) => gaze), neckAnchor };
}

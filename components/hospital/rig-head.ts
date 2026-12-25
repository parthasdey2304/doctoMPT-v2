/** Sculpted head with a mouth that really opens: the skin is split along the lip line and morphed. */
import * as THREE from 'three';
import type { CharacterLook, FaceShape } from './DoctorBodyProfiles';
import { addHair } from './rig-hair';
import type { RigMaterials } from './rig-materials';
import {
  Profile, SculptBatch, bump, clamp, ellipsoid, lerp, loft, mix, rounded, smoothstep, taperedTube, weldAll,
  type Ring,
} from './rig-sculpt';

export interface HeadParts {
  group: THREE.Group;
  /** Face skin; morph influences are [open, rounded, spread]. */
  face: THREE.Mesh;
  jaw: THREE.Group;
  upperLids: THREE.Group[];
  gazes: THREE.Group[];
}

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
const EYE = { x: 0.0315, y: 0.127, bulge: 0.0085 };
const FACE_COLUMNS = 96;

const HEAD_RINGS: readonly Ring[] = [
  [0.006, 0.001, 0.05, 0.052], [0.008, 0.018, 0.03, 0.072], [0.014, 0.034, 0, 0.084], [0.024, 0.046, -0.035, 0.091],
  [0.04, 0.057, -0.06, 0.092], [0.058, 0.064, -0.075, 0.092], [0.078, 0.069, -0.085, 0.092],
  [0.1, 0.073, -0.092, 0.091], [0.127, 0.075, -0.097, 0.09], [0.15, 0.0765, -0.099, 0.093],
  [0.175, 0.075, -0.097, 0.088], [0.2, 0.067, -0.083, 0.073], [0.218, 0.05, -0.061, 0.051],
  [0.23, 0.028, -0.036, 0.027], [0.236, 0.0005, -0.005, -0.004],
];

/** Forward displacement that carves sockets, brow, nose, cheeks and chin into the cranium. */
function faceRelief(face: FaceShape): (x: number, y: number) => number {
  return (x, y) => {
    const side = Math.abs(x);
    const slope = clamp((0.15 - y) / 0.063, 0, 1);
    let bridge = 0.005 + 0.019 * slope ** 1.3;
    if (y < 0.087) bridge *= smoothstep(y, 0.074, 0.087);
    if (y > 0.15) bridge *= 1 - smoothstep(y, 0.15, 0.166);
    const nose = bridge * bump(x, 0.0055 + 0.0035 * slope) + 0.009 * bump(side - 0.0115, 0.005) * bump(y - 0.082, 0.005);
    return nose * face.nose
      - 0.01 * bump(side - EYE.x, 0.015) * bump(y - EYE.y, 0.0095)
      + 0.004 * face.brow * bump(side - 0.026, 0.018) * bump(y - 0.148, 0.006)
      + 0.005 * face.cheek * bump(side - 0.046, 0.014) * bump(y - 0.1, 0.013)
      + 0.004 * bump(x, 0.024) * bump(y - 0.06, 0.014)
      - 0.003 * bump(x, 0.016) * bump(y - 0.04, 0.004)
      + 0.006 * face.chin * bump(x, 0.015) * bump(y - 0.022, 0.009);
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
  const cheekLine = 0.05 + 0.06 * smoothstep(side, 0.03, 0.07);
  const beard = 1 - smoothstep(y, cheekLine - 0.008, cheekLine + 0.002);
  const moustache = bump(y - 0.0695, 0.0035) * (1 - smoothstep(side, 0.026, 0.032));
  const lips = bump(side, 0.018) * bump(y - 0.057, 0.005);
  return clamp(Math.max(beard, moustache) - lips, 0, 1);
}

type LipSide = 'auto' | 'lower' | 'upper';

/** Adds the open / rounded / spread targets that `setMouthPose` drives, then relaxes the corners into a faint smile. */
function addMouthMorphs(geometry: THREE.BufferGeometry, part: LipSide): THREE.BufferGeometry {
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
      open.push(0, -Math.max(0, z - HINGE.z) * JAW_DROP * weight, (y - HINGE.y) * JAW_DROP * weight * front);
    } else {
      open.push(0, 0.0025 * lens * bump(depth, 0.007) * front, 0);
    }
    const near = bump(x, 0.022) * bump(depth, 0.014) * front;
    round.push(-x * 0.42 * near, 0, 0.007 * near);
    spread.push(x * 0.24 * near, 0.0018 * Math.min(2, across * across) * near, -0.0015 * near);
    const smile = 0.0022 * Math.min(1.6, across * across) * bump(x, 0.03) * bump(depth, 0.012) * front;
    position.setY(i, y + smile);
  }
  geometry.morphAttributes.position = [open, round, spread].map((v) => new THREE.Float32BufferAttribute(v, 3));
  geometry.morphTargetsRelative = true;
  return geometry;
}

function addFaceSkin(batch: SculptBatch, m: RigMaterials, look: CharacterLook, surface: Profile): void {
  // Columns bunch up towards the front, where the features are.
  const angleAt = (u: number) => {
    const turn = (u * 2 - 1) * Math.PI;
    return turn - 0.72 * Math.sin(turn);
  };
  const lower = loft((u, v) => {
    const p = surface.point(angleAt(u), lerp(0.006, MOUTH_Y, v));
    if (v === 1 && Math.abs(p.x) < MOUTH_HALF) p.y -= SLIT;
    return p;
  }, FACE_COLUMNS, 24);
  const middle = loft((u, v) => surface.point(angleAt(u), lerp(MOUTH_Y, 0.166, v)), FACE_COLUMNS, 50);
  const crown = loft(
    (u, v) => surface.point(angleAt(u), lerp(0.166, 0.236, Math.sin((v * Math.PI) / 2))), FACE_COLUMNS, 12,
  );
  const skin = new THREE.Color(look.skin);
  const blush = mix(skin, new THREE.Color('#b8473a'), 0.32);
  const shade = mix(skin, new THREE.Color('#3a1c14'), 0.4);
  const hair = new THREE.Color(look.hair);
  const stubble = mix(skin, look.greyTemples ? mix(hair, new THREE.Color('#77726d'), 0.35) : hair, 0.8);
  const geometry = addMouthMorphs(weldAll([lower, middle, crown]), 'auto');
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
    const thickness = sign === 1 ? 0.0046 : 0.0057;
    const points = Array.from({ length: 13 }, (_, i) => {
      const x = (i / 6 - 1) * MOUTH_HALF * 1.06;
      const p = surface.at(x, MOUTH_Y);
      const fullness = Math.max(0.12, 1 - Math.abs(i / 6 - 1) ** 2.4);
      return new THREE.Vector3(x, MOUTH_Y + sign * thickness * 0.92 * fullness, p.z - 0.0015);
    });
    const lip = taperedTube(points, 32, 10, (t) => {
      const s = Math.abs(t * 2 - 1);
      const bow = sign === 1 ? 1 - 0.18 * bump(s, 0.12) : 1;
      return thickness * Math.max(0.1, 1 - s ** 2.4) * bow;
    }, new THREE.Vector3(1, 1, 0.8));
    batch.add(m.skin, addMouthMorphs(lip, sign === 1 ? 'upper' : 'lower'), sign === 1 ? mix(lips, shade, 0.25) : lips);
  }
}

/** Dark cavity and upper teeth stay with the skull; lower teeth and tongue swing with the jaw. */
function addMouthInterior(skull: SculptBatch, jaw: SculptBatch, m: RigMaterials, surface: Profile): void {
  const lipZ = surface.at(0, MOUTH_Y).z;
  const enamel = new THREE.Color('#ece6da');
  const arch = (y: number, inset: number) => [-0.019, -0.011, 0, 0.011, 0.019].map(
    (x) => new THREE.Vector3(x, y, surface.at(x, MOUTH_Y).z - inset),
  );
  const flat = new THREE.Vector3(1, 1, 0.35);
  skull.add(m.skin, ellipsoid(0.03, 0.024, 0.03, 0, MOUTH_Y - 0.006, lipZ - 0.041), new THREE.Color('#2c0d0f'));
  skull.add(m.gloss, taperedTube(arch(MOUTH_Y + 0.0015, 0.0068), 20, 8, rounded(0.005, 0.15), flat), enamel);
  const swing = (geometry: THREE.BufferGeometry) => geometry.translate(0, -HINGE.y, -HINGE.z);
  jaw.add(m.gloss, swing(taperedTube(arch(MOUTH_Y - 0.0095, 0.0078), 20, 8, rounded(0.0042, 0.15), flat)), enamel);
  jaw.add(m.skin, swing(ellipsoid(0.015, 0.005, 0.02, 0, MOUTH_Y - 0.012, lipZ - 0.029)), new THREE.Color('#8f4144'));
}

/** Pulls a lid's edge towards the eye corners so the opening reads as an almond, not a slot. */
function almond(geometry: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    p.fromBufferAttribute(position, i);
    const radius = p.length();
    p.y += amount * (p.x / 0.011) ** 2 * smoothstep(p.z, 0, 0.006);
    p.setLength(radius);
    position.setXYZ(i, p.x, p.y, p.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function addEye(
  head: THREE.Group, m: RigMaterials, look: CharacterLook, surface: Profile, side: number,
): { lid: THREE.Group; gaze: THREE.Group } {
  const female = look.gender === 'female';
  const radius = female ? 0.0152 : 0.0145;
  const eye = new THREE.Group();
  eye.position.set(side * EYE.x, EYE.y, surface.at(side * EYE.x, EYE.y).z + EYE.bulge - radius);
  head.add(eye);

  const gaze = new THREE.Group();
  const ball = new SculptBatch();
  const iris = new THREE.Color(look.eyes);
  const cap = (scale: number, angle: number) => new THREE.SphereGeometry(radius * scale, 28, 4, 0, Math.PI * 2, 0, angle)
    .rotateX(Math.PI / 2);
  ball.add(m.gloss, new THREE.SphereGeometry(radius, 24, 16), new THREE.Color('#e9e3dc'));
  ball.add(m.gloss, cap(1.006, 0.44), mix(iris, new THREE.Color('#0a0706'), 0.7));
  ball.add(m.gloss, cap(1.014, 0.39), iris);
  ball.add(m.gloss, cap(1.022, 0.17), new THREE.Color('#050404'));
  ball.flush(gaze);
  eye.add(gaze);

  // Flattened so it stays under the lid during a blink.
  const highlight = new THREE.Mesh(new THREE.SphereGeometry(0.0012, 10, 8).scale(1, 1, 0.4), m.sparkle);
  highlight.position.set(0.0038, 0.0034, radius * 0.96);
  eye.add(highlight);

  const lidColor = mix(new THREE.Color(look.skin), new THREE.Color('#3a1c14'), 0.16);
  const lashColor = new THREE.Color('#120b09');
  const lid = new THREE.Group();
  const upper = new SculptBatch();
  const upperRadius = radius * 1.085;
  upper.add(m.skin, almond(new THREE.SphereGeometry(upperRadius, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), -0.0035), lidColor);
  // Half torus laid along the lid's front edge.
  const lash = new THREE.TorusGeometry(upperRadius, female ? 0.0009 : 0.0006, 6, 24, Math.PI).rotateX(Math.PI / 2);
  upper.add(m.hair, almond(lash, -0.0035), lashColor);
  upper.flush(lid);
  lid.rotation.x = LID_OPEN;
  eye.add(lid);

  const lower = new SculptBatch();
  lower.add(m.skin, almond(
    new THREE.SphereGeometry(radius * 1.07, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0.0028,
  ).rotateX(0.34), lidColor);
  lower.flush(eye);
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
    if (female) batch.add(m.metal, ellipsoid(0.0025, 0.0025, 0.0025, side * 0.083 * look.face.width, 0.083, -0.004, 10), new THREE.Color('#d9b36a'));

    const arch = [[0.011, 0.1475], [0.022, 0.1505], [0.036, 0.1525], [0.051, 0.1475]].map(
      ([x, y]) => surface.at(side * x, y).add(new THREE.Vector3(0, 0, 0.0008)),
    );
    const weight = female ? 0.0026 : 0.0038;
    batch.add(m.hair, taperedTube(arch, 20, 8, (t) => weight * Math.max(0.08, Math.min(1, t * 5 + 0.45) * (1 - t ** 2.5)),
      new THREE.Vector3(1, 1, 0.5)), new THREE.Color(look.hair));
  }
}

function addGlasses(batch: SculptBatch, m: RigMaterials, look: CharacterLook): void {
  const frame = new THREE.Color(look.gender === 'male' ? '#1c1f24' : '#4a2f3a');
  const wire = (points: [number, number, number][]) => taperedTube(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), 18, 8, () => 0.0011,
  );
  for (const side of [-1, 1]) {
    batch.add(m.gloss, new THREE.TorusGeometry(0.0205, 0.0011, 8, 40).scale(1.1, 0.86, 1)
      .rotateY(side * 0.1).translate(side * 0.0335, 0.1255, 0.099), frame);
    batch.add(m.gloss, wire([
      [side * 0.0555, 0.129, 0.097], [side * 0.07, 0.13, 0.078], [side * 0.081, 0.131, 0.03], [side * 0.083, 0.128, -0.012],
    ]), frame);
  }
  batch.add(m.gloss, wire([[-0.0115, 0.13, 0.1], [0, 0.133, 0.1055], [0.0115, 0.13, 0.1]]), frame);
}

export function buildHead(look: CharacterLook, m: RigMaterials): HeadParts {
  const rings = shapedRings(look.face);
  const surface = new Profile(rings, 2.3, faceRelief(look.face));
  const group = new THREE.Group();

  const skin = new SculptBatch();
  addFaceSkin(skin, m, look, surface);
  const [face] = skin.flush(group);

  const skull = new SculptBatch();
  const jawParts = new SculptBatch();
  addMouthInterior(skull, jawParts, m, surface);
  addEarsAndBrows(skull, m, look, surface);
  if (look.glasses) addGlasses(skull, m, look);
  addHair(skull, m, look, new Profile(rings));
  skull.flush(group);

  const jaw = new THREE.Group();
  jaw.position.set(0, HINGE.y, HINGE.z);
  jawParts.flush(jaw);
  group.add(jaw);

  const eyes = [-1, 1].map((side) => addEye(group, m, look, surface, side));
  return { group, face, jaw, upperLids: eyes.map(({ lid }) => lid), gazes: eyes.map(({ gaze }) => gaze) };
}

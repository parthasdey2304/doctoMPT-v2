/** Torso, neck and layered clothing: shirt or scrubs, tie, lab coat or blazer, stethoscope and lanyard. */
import * as THREE from 'three';
import type { BodyShape, CharacterLook } from './DoctorBodyProfiles';
import { VISITOR_BUILDS, chestRelief } from './visitor-builds';
import type { RigMaterials } from './rig-materials';
import {
  Profile, bump, curveAt, ellipsoid, lerp, loft, loftProfile, mix, rounded, smoothstep, taperedTube, type Ring,
  type SculptBatch,
} from './rig-sculpt';

const TAU = Math.PI * 2;
const BLACK = new THREE.Color('#0b0d10');
const COAT_WHITE = new THREE.Color('#eceff2');
const BLAZER_TEAL = new THREE.Color('#0f6f70');
const STEEL = new THREE.Color('#c9ced4');
export const NURSE_HEM_Y = 0.945;
export const NURSE_WAIST_Y = NURSE_HEM_Y + 0.03;

interface Jacket {
  surface: Profile;
  color: THREE.Color;
  trim: THREE.Color;
  lapel: THREE.Color;
  hem: number;
  /** Half-angle of the front opening by height. */
  gap: readonly (readonly [number, number])[];
  /** Height where the lapels start. */
  button: number;
}

export function torsoSurface(body: BodyShape, look?: CharacterLook): Profile {
  return new Profile(body.torso, 2.35, chestRelief(look?.gender === 'male' ? 0 : body.bust));
}

export function createJacket(look: CharacterLook, body: BodyShape): Jacket {
  const doctor = look.role === 'doctor';
  const female = look.gender === 'female';
  const hem = doctor ? 0.665 : 0.856;
  // Clearance includes the rear seat relief, with the grain falling vertically below the hip.
  const skirt: Ring[] = female ? [
    [0.665, 0.224, -0.181, 0.139], [0.8, 0.219, -0.176, 0.13], [0.863, 0.216, -0.174, 0.123],
    [0.91, 0.211, -0.167, 0.121], [0.968, 0.193, -0.144, 0.115],
  ] : [
    [hem, 0.21, -0.158, 0.137], [0.81, 0.203, -0.153, 0.131], [0.895, 0.198, -0.148, 0.126],
    [0.95, 0.187, -0.136, 0.123],
  ];
  const upper = body.torso.filter(([y]) => y > 0.97).map(([y, w, b, f]): Ring =>
    [y, w + 0.016 + 0.006 * bump(y - 1.45, 0.034), b - 0.016, f + 0.017]);
  const color = doctor ? COAT_WHITE : BLAZER_TEAL;
  return {
    surface: new Profile(
      [...skirt, ...upper],
      2.35,
      chestRelief(body.bust * 0.965),
    ),
    color,
    trim: mix(color, BLACK, doctor ? 0.16 : 0.3),
    lapel: doctor ? new THREE.Color('#fafbfc') : new THREE.Color('#168083'),
    hem,
    gap: doctor
      ? [[hem, 0.31], [0.99, 0.245], [1.14, 0.255], [1.3, 0.4], [1.42, 0.57], [1.51, 0.86]]
      : [[hem, 0.085], [0.99, 0], [1.128, 0], [1.3, 0.253], [1.42, 0.47], [1.51, 0.8]],
    button: doctor ? 1.12 : 1.128,
  };
}

/** Turn the collar back over the garment, with a short stand behind the neck. */
function collar(surface: Profile, opening: number, baseY: number, rise: number): THREE.BufferGeometry {
  return loft((u, v) => {
    const angle = lerp(opening, TAU - opening, u);
    const t = Math.min(1, v * 2);
    const fall = Math.max(0, v * 2 - 1);
    const p = surface.point(angle, baseY + t * 0.014, 0.003 + 0.006 * fall);
    p.x *= 0.96 + 0.04 * t;
    p.z *= 0.95 + 0.05 * t;
    p.y += rise * t - (rise + 0.017) * fall;
    return p;
  }, 52, 8);
}

function addJacket(batch: SculptBatch, m: RigMaterials, jacket: Jacket): void {
  const { surface, color, trim, lapel, hem, gap, button } = jacket;
  const drape = (angle: number, y: number) => 0.0025 * Math.sin(angle * 8) * (1 - smoothstep(y, hem, 1.02));
  batch.add(m.cloth, loft((u, v) => {
    const y = lerp(hem, 1.51, Math.max(0, v * 64 - 1) / 63);
    const opening = curveAt(gap, y);
    const angle = lerp(opening, TAU - opening, u);
    const p = surface.point(angle, y, drape(angle, y) - (v === 0 ? 0.005 : 0));
    if (v === 0) p.y += 0.002;
    return p;
  }, 72, 64), color);

  for (const side of [-1, 1]) {
    const facing = (y: number, outer: number) => {
      const a = side * curveAt(gap, y);
      return surface.point(a, y, drape(a, y) - outer * 0.004);
    };
    batch.add(m.cloth, loft((u, v) => facing(lerp(hem, 1.506, v), u), 2, 54), trim);
    const lapelPoint = (across: number, v: number) => {
      const y = lerp(button, 1.502, v);
      const width = curveAt([[0, 0.016], [0.54, 0.36], [0.775, 0.49], [0.8, 0.25],
        [0.835, 0.445], [1, 0.27]], v);
      const angle = curveAt(gap, y) + across * width;
      const roll = 0.0035 + 0.004 * Math.sin(Math.PI * across);
      return surface.point(side * angle, y, roll);
    };
    batch.add(m.cloth, loft((u, v) => lapelPoint(side === 1 ? u : 1 - u, v), 6, 48), lapel);
    const rim = Array.from({ length: 49 }, (_, i) => lapelPoint(1, i / 48));
    batch.add(m.cloth, taperedTube(rim, 74, 6, () => 0.00125), trim);
  }
  batch.add(m.cloth, collar(surface, 0.84, 1.496, 0.009), lapel);
}

function patch(
  surface: Profile, fromAngle: number, toAngle: number, fromY: number, toY: number, lift: number,
): THREE.BufferGeometry {
  return loft((u, v) => surface.point(lerp(fromAngle, toAngle, u), lerp(fromY, toY, v), lift), 8, 5);
}

function addPocketsAndButtons(batch: SculptBatch, m: RigMaterials, jacket: Jacket, doctor: boolean): void {
  const { surface, trim, gap, color } = jacket;
  const seam = (from: number, to: number, y: number) => taperedTube(
    Array.from({ length: 9 }, (_, i) => surface.point(lerp(from, to, i / 8), y, 0.005)), 16, 6, () => 0.0017,
  );
  const cloth = mix(color, BLACK, 0.04);
  for (const side of [-1, 1]) {
    const [from, to] = side === 1 ? [0.62, 1.12] : [-1.12, -0.62];
    const top = doctor ? 0.93 : 0.95;
    if (doctor) batch.add(m.cloth, patch(surface, from, to, 0.79, top, 0.004), cloth);
    batch.add(m.cloth, seam(from, to, top), trim);
  }
  for (const y of doctor ? [1.08, 0.98, 0.88] : [1.072, 1.012]) {
    const p = surface.point(-(curveAt(gap, y) + (doctor ? 0.07 : -0.01)), y, 0.004);
    batch.add(m.gloss, ellipsoid(0.0065, 0.0065, 0.0028, p.x, p.y, p.z, 14), doctor ? new THREE.Color('#d5d9dd') : BLACK);
  }
  if (!doctor) return;

  const pocket = patch(surface, 0.79, 1.23, 1.213, 1.302, 0.004);
  batch.add(m.cloth, pocket, cloth);
  batch.add(m.cloth, seam(0.79, 1.23, 1.302), trim);
  for (const [angle, ink] of [[0.968, '#17407a'], [1.072, '#252833']] as const) {
    const pen = Array.from({ length: 8 }, (_, i) => surface.point(angle, 1.293 + i * 0.0048, 0.008));
    batch.add(m.gloss, taperedTube(pen, 10, 8, rounded(0.0036, 0.12)), new THREE.Color(ink));
    batch.add(m.metal, taperedTube(pen.slice(2, 7).map(p => p.clone().add(new THREE.Vector3(0.003, 0, 0.002))),
      6, 6, () => 0.0008), STEEL);
  }
  const label = (a: number, b: number, y: number, h: number, lift: number, ink: string) =>
    batch.add(m.gloss, patch(surface, a, b, y, y + h, lift), new THREE.Color(ink));
  label(-1.24, -0.81, 1.254, 0.039, 0.007, '#fafbfc');
  label(-1.24, -0.81, 1.285, 0.008, 0.008, '#0d9488');
  label(-1.18, -0.86, 1.273, 0.004, 0.008, '#253856');
  label(-1.18, -0.96, 1.264, 0.002, 0.008, '#6a7989');
}

const cachedNurseScrubs = new Map<CharacterLook['gender'], THREE.BufferGeometry>();

function nurseScrubs(shirt: Profile, gender: CharacterLook['gender']): THREE.BufferGeometry {
  const existing = cachedNurseScrubs.get(gender);
  if (existing) return existing.clone();
  const { hips, crotchY, glute } = VISITOR_BUILDS[gender].pelvis;
  const seat = new Profile(hips, 2.3);
  const hipTop = hips[hips.length - 1][0];
  // Roll the edge back inside the trousers. Each pair is [height above hem, radial offset].
  const fold = [
    [0.001, -0.003], [0, 0.0008], [0.001, 0.0024], [0.003, 0.004],
    [0.006, 0.0058], [0.01, 0.0073], [0.015, 0.008],
  ] as const;
  const torsoRows = 40;
  const rows = fold.length + torsoRows;
  const geom = loft((u, v) => {
    const row = Math.round(v * rows);
    const angle = u * TAU;
    const y = row < fold.length ? NURSE_HEM_Y + fold[row][0]
      : lerp(NURSE_WAIST_Y, 1.522, (row - fold.length) / torsoRows);
    const p = shirt.point(angle, y);
    if (y >= 1.095) return p;

    if (y < hipTop) {
      // Above peakY the trouser panels are fully blended to the hips. Express their
      // arch and rear relief in terms of fractional hip width instead of panel angle.
      const hip = seat.point(angle, y);
      const inner = Math.min(1, Math.abs(hip.x) / seat.point(Math.PI / 2, y).x);
      const rise = y - crotchY;
      const lift = (rise + Math.hypot(rise, 0.115 * Math.sqrt(inner))) / 2;
      const arch = 1 - Math.exp(-lift / 0.038);
      const depth = Math.sqrt(lerp(4 * inner * (1 - inner), 1 - inner ** 2.3, arch));
      const back = seat.point(Math.PI, y).z;
      const front = seat.point(0, y).z;
      const rear = glute.depth * bump(Math.abs(hip.x) - glute.out, glute.breadth) * bump(y - glute.y, glute.rise);
      const half = (front - back) / 2;
      hip.z = (front + back) / 2 + depth * (Math.cos(angle) < 0 ? -half - rear : half);
      p.lerp(hip, 1 - smoothstep(y, NURSE_WAIST_Y, hipTop));
    }
    const offset = row < fold.length ? fold[row][1] : 0.008 * (1 - smoothstep(y, NURSE_WAIST_Y, 1.095));
    const scale = 1 + offset / Math.hypot(p.x, p.z);
    return p.set(p.x * scale, y, p.z * scale);
  }, 72, rows);
  cachedNurseScrubs.set(gender, geom);
  return geom.clone();
}

function addTop(batch: SculptBatch, m: RigMaterials, look: CharacterLook, shirt: Profile, neckRadius: number): void {
  const color = new THREE.Color(look.topColor);
  const trim = mix(color, BLACK, 0.22);
  if (look.role === 'nurse') {
    batch.add(m.cloth, nurseScrubs(shirt, look.gender), color);
  } else {
    batch.add(m.cloth, loftProfile(shirt, 1.008, 1.522, 48, 36), color);
  }

  const openNeck = look.top === 'scrubs' || look.top === 'blouse';
  if (openNeck) {
    // Shallow V: skin shows only at the collar, well above the chest.
    const point = look.top === 'scrubs' ? 1.407 : 1.428;
    const half = (v: number) => 0.002 + 0.042 * v;
    batch.add(m.skin, loft((u, v) => shirt.at((u * 2 - 1) * half(v), lerp(point, 1.522, v), 0.0025), 14, 12),
      new THREE.Color(look.skin));
    for (const side of [-1, 1]) {
      const border = Array.from({ length: 9 }, (_, i) => shirt.at(side * half(i / 8), lerp(point, 1.522, i / 8), 0.003));
      batch.add(m.cloth, taperedTube(border, 24, 8, () => 0.0042), look.top === 'scrubs' ? trim : color);
    }
  }
  if (!openNeck) {
    batch.add(m.cloth, collar(shirt, 0.155, 1.505, 0.004), color);
    for (const side of [-1, 1]) {
      batch.add(m.cloth, loft((u, v) => {
        const t = side === 1 ? u : 1 - u;
        const x = lerp(0.034, lerp(0.009, neckRadius + 0.012, t), v);
        const y = lerp(1.453, 1.507 - t * 0.017, v);
        return shirt.at(side * x, y, 0.006 + 0.004 * Math.sin(Math.PI * t));
      }, 8, 14), mix(color, COAT_WHITE, 0.043));
    }
  }
  if (look.top === 'shirtTie') {
    const tie = new THREE.Color(look.tieColor ?? '#1b2a4a');
    batch.add(m.cloth, loft((u, v) => {
      const tip = v < 0.08 ? lerp(0.12, 1, v / 0.08) : 1;
      const half = lerp(0.037, 0.014, v) * tip;
      return shirt.at((u * 2 - 1) * half, lerp(1.04, 1.485, v), 0.006 + 0.003 * Math.cos((u - 0.5) * Math.PI));
    }, 10, 36), (x, y) => mix(tie, BLACK, 0.18 * bump(x, 0.005) * bump(y - 1.45, 0.04)));
    const knot = shirt.at(0, 1.49, 0.007);
    batch.add(m.cloth, ellipsoid(0.017, 0.017, 0.011, knot.x, knot.y, knot.z + 0.002), tie);
    return;
  }
  if (look.top === 'scrubs') return;
  const placketTop = openNeck ? 1.44 : 1.49;
  batch.add(m.cloth, loft((u, v) => shirt.at((u * 2 - 1) * 0.012, lerp(1.034, placketTop, v), 0.0025), 6, 32), mix(color, BLACK, 0.06));
  for (let y = 1.06; y < placketTop - 0.02; y += 0.078) {
    const p = shirt.at(0, y, 0.004);
    batch.add(m.gloss, ellipsoid(0.0045, 0.0045, 0.0022, p.x, p.y, p.z, 12), trim);
  }
}

/** Tubing over the back of the collar: chest piece on the right breast, steel binaurals on the left. */
function addStethoscope(batch: SculptBatch, m: RigMaterials, coat: Profile): void {
  const tubing = new THREE.Color('#1c222b');
  const rest = (a: number, y: number, lift: number) =>
    coat.point(a, y).addScaledVector(coat.normal(a, y), lift);
  const front = (side: number) => Array.from({ length: 26 }, (_, i) => {
    const t = i / 25;
    const y = lerp(1.253, 1.486, t);
    const a = 0.54 + 0.19 * t + 0.36 * t ** 5;
    // Track the lapel through the entire shoulder and chest curve.
    return rest(side * a, y, 0.013 - 0.005 * t ** 6);
  });
  const back = Array.from({ length: 28 }, (_, i) => {
    const t = i / 27;
    const angle = lerp(1.18, TAU - 1.18, t);
    return rest(angle, 1.488 + 0.002 * Math.sin(Math.PI * t), 0.007);
  });
  batch.add(m.gloss, taperedTube([...front(1), ...back, ...front(-1).reverse()], 120, 8, () => 0.0045), tubing);

  const angle = -0.531;
  const y = 1.217;
  const axis = coat.normal(angle, y);
  const disc = rest(angle, y, 0.01);
  const place = (geometry: THREE.BufferGeometry, lift = 0) => {
    const p = disc.clone().addScaledVector(axis, lift);
    return geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis))
      .translate(p.x, p.y, p.z);
  };
  batch.add(m.metal, place(new THREE.CylinderGeometry(0.02, 0.021, 0.01, 28)), STEEL);
  batch.add(m.gloss, place(new THREE.CylinderGeometry(0.0165, 0.0165, 0.002, 28), 0.0055), new THREE.Color('#47505c'));
  batch.add(m.metal, place(new THREE.CylinderGeometry(0.0135, 0.0135, 0.002, 28), 0.0065), STEEL);
  batch.add(m.metal, taperedTube([front(-1)[0], rest(-0.535, 1.24, 0.014), disc], 10, 8, () => 0.0052), STEEL);

  const fork = front(1)[0];
  for (const spread of [-0.18, 0.18]) {
    const stem = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      return rest(0.54 + spread * Math.sin(t * 2.65), 1.253 - t * 0.114, 0.0145);
    });
    const tip = stem[12];
    batch.add(m.metal, taperedTube(stem, 20, 8, () => 0.0026), STEEL);
    batch.add(m.gloss, ellipsoid(0.005, 0.0065, 0.005, tip.x, tip.y, tip.z, 10), BLACK);
  }
  batch.add(m.gloss, ellipsoid(0.006, 0.009, 0.006, fork.x, fork.y, fork.z, 12), tubing);
}

function addLanyard(batch: SculptBatch, m: RigMaterials, jacket: Profile, look: CharacterLook): void {
  const ribbon = new THREE.Color('#123d49');
  for (const side of [-1, 1]) {
    batch.add(m.cloth, loft((u, v) => {
      const y = lerp(1.188, 1.506, v);
      const x = side * (0.004 + 0.059 * v) + (u - 0.5) * 0.01;
      return jacket.at(x, y, 0.013);
    }, 4, 40), ribbon);
  }
  const clip = jacket.at(0, 1.185, 0.016);
  batch.add(m.metal, ellipsoid(0.006, 0.01, 0.004, clip.x, clip.y, clip.z, 12), STEEL);
  // A rigid ID holder hung from the clip. Portrait, hospital cross and type bars
  // are inset into the same plane so they remain legible in profile.
  const card = (x: number, y: number, w: number, h: number, depth: number, color: string) =>
    batch.add(m.gloss, new THREE.BoxGeometry(w, h, 0.001).translate(x, y, clip.z + depth), new THREE.Color(color));
  card(0, 1.137, 0.06, 0.083, 0, '#f4f8fa');
  card(0, 1.17, 0.06, 0.016, 0.0012, '#138585');
  card(-0.019, 1.17, 0.01, 0.003, 0.0024, '#ffffff');
  card(-0.019, 1.17, 0.003, 0.01, 0.0026, '#ffffff');
  card(0, 1.141, 0.029, 0.033, 0.0012, '#bfd5dc');
  card(0, 1.13, 0.022, 0.009, 0.0024, '#187374');
  batch.add(m.gloss, ellipsoid(0.009, 0.011, 0.0008, 0, 1.145, clip.z + 0.0026, 12), new THREE.Color(look.hair));
  batch.add(m.gloss, ellipsoid(0.007, 0.009, 0.0008, 0, 1.143, clip.z + 0.0035, 12), new THREE.Color(look.skin));
  card(0, 1.116, 0.038, 0.003, 0.0012, '#18344a');
  card(0, 1.107, 0.025, 0.002, 0.0012, '#66808b');
}

/** Everything that breathes with the chest. */
export function addTorso(batch: SculptBatch, m: RigMaterials, look: CharacterLook, body: BodyShape): void {
  const doctor = look.role === 'doctor';
  const nurse = look.role === 'nurse';
  const skin = new THREE.Color(look.skin);
  const shade = mix(skin, new THREE.Color('#3a1c14'), 0.22);
  // Darkens under the chin, where the baked lights cannot cast a shadow.
  batch.add(m.skin, loftProfile(new Profile(body.neck, 2.1), 1.46, 1.6, 28, 10),
    (_x, y) => mix(skin, shade, smoothstep(y, 1.5, 1.56)));
  const shirt = torsoSurface(body, look);
  addTop(batch, m, look, shirt, body.neck[1][1]);
  if (nurse) {
    // Nurse wears the fitted pink top & pink pants directly without a white coat or blazer.
    addLanyard(batch, m, shirt, look);
    return;
  }
  const jacket = createJacket(look, body);
  addJacket(batch, m, jacket);
  addPocketsAndButtons(batch, m, jacket, doctor);
  if (doctor) addStethoscope(batch, m, jacket.surface);
  else addLanyard(batch, m, jacket.surface, look);
}

export function jacketColors(look: CharacterLook): { sleeve: THREE.Color; cuff: THREE.Color } {
  if (look.role === 'nurse') {
    const sleeve = new THREE.Color(look.topColor);
    return { sleeve, cuff: mix(sleeve, BLACK, 0.14) };
  }
  const sleeve = look.role === 'doctor' ? COAT_WHITE : BLAZER_TEAL;
  return { sleeve, cuff: mix(sleeve, BLACK, look.role === 'doctor' ? 0.08 : 0.2) };
}

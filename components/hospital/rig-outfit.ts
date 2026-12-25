/** Torso, neck and layered clothing: shirt or scrubs, tie, lab coat or blazer, stethoscope and lanyard. */
import * as THREE from 'three';
import type { BodyShape, CharacterLook } from './DoctorBodyProfiles';
import type { RigMaterials } from './rig-materials';
import {
  Profile, bump, curveAt, ellipsoid, lerp, loft, loftProfile, mix, smoothstep, taperedTube, type Ring,
  type SculptBatch,
} from './rig-sculpt';

const TAU = Math.PI * 2;
const BLACK = new THREE.Color('#0b0d10');
const COAT_WHITE = new THREE.Color('#eceff2');
const BLAZER_TEAL = new THREE.Color('#0f6f70');
const STEEL = new THREE.Color('#c9ced4');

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

/**
 * Anatomically rounded clothed hemisphere/teardrop bust profile for female doctors ONLY
 * (walking female visitors, receptionist, and male doctors are completely unaffected).
 * Uses a true dome curve `(1 - r^2)^0.58` with a gentle upper slope and a defined lower fold
 * meeting the ribcage, instead of a flat radial Gaussian bump.
 */
const FEMALE_DOCTOR_BUST_DEPTH = 0.072;

function femaleDoctorBustRelief(depth: number, spread = 1): (x: number, y: number) => number {
  const cx = 0.066 * spread;
  const cy = 1.29;
  const rx = 0.069 * spread;
  const upperRy = 0.118 * spread;
  const lowerRy = 0.064 * spread;
  return (x, y) => {
    const absX = Math.abs(x);
    const dy = y - cy;
    const ry = dy > 0 ? upperRy : lowerRy;
    // Slight inward tilt so the fullness sweeps naturally around the outer ribcage in 3/4 and side views
    const u = (absX - cx) / rx;
    const v = dy / ry;
    const r2 = u * u + v * v;
    const dome = r2 < 1 ? Math.pow(1 - r2, 0.58) : 0;
    // Subtle soft clavicle blend above the upper curve so there is zero hard top shelf
    const upperBridge = dy > -0.01 ? 0.14 * bump(absX - cx * 0.92, 0.056 * spread) * bump(dy - 0.075 * spread, 0.06 * spread) : 0;
    return depth * Math.min(1.04, dome + upperBridge);
  };
}

/** Fully clothed lifted bust contour for non-doctor female staff (receptionist). */
function bustRelief(depth: number, spread: number): ((x: number, y: number) => number) | null {
  if (depth === 0) return null;
  return (x, y) => {
    const rise = y - 1.305;
    const lobe = (cx: number) => bump(x - cx, 0.034 * spread);
    const valley = 1 - 0.38 * bump(x, 0.024 * spread);
    const vertical = bump(rise, (rise > 0 ? 0.066 : 0.043) * spread);
    return depth * (lobe(0.062) + lobe(-0.062)) * valley * vertical;
  };
}

function isFemaleDoctor(look?: CharacterLook): boolean {
  return Boolean(look && look.role === 'doctor' && look.gender === 'female');
}

export function torsoSurface(body: BodyShape, look?: CharacterLook): Profile {
  if (isFemaleDoctor(look)) {
    return new Profile(body.torso, 2.35, femaleDoctorBustRelief(FEMALE_DOCTOR_BUST_DEPTH, 1));
  }
  return new Profile(body.torso, 2.35, bustRelief(body.bust, 1));
}

function createJacket(look: CharacterLook, body: BodyShape): Jacket {
  const doctor = look.role === 'doctor';
  const femDoc = isFemaleDoctor(look);
  const hem = doctor ? 0.64 : 0.84;
  const [, hip, back, front] = body.torso[0];
  const skirt: Ring[] = doctor
    ? [[hem, hip + 0.054, back - 0.056, front + 0.044], [0.86, hip + 0.036, back - 0.04, front + 0.03]]
    : [[hem, hip + 0.038, back - 0.046, front + 0.032]];
  const upper = body.torso.filter(([y]) => y > 0.95).map(([y, w, b, f]): Ring => [y, w + 0.015, b - 0.015, f + 0.015]);
  const color = doctor ? COAT_WHITE : BLAZER_TEAL;
  const relief = femDoc
    ? femaleDoctorBustRelief(FEMALE_DOCTOR_BUST_DEPTH * 0.94, 1.1)
    : bustRelief(body.bust * 0.96, 1.1);
  return {
    surface: new Profile([...skirt, ...upper], 2.35, relief),
    color,
    trim: mix(color, BLACK, doctor ? 0.16 : 0.3),
    lapel: doctor ? mix(color, BLACK, 0.03) : new THREE.Color('#eef4f4'),
    hem,
    gap: doctor
      ? [[0.64, 0.36], [0.9, 0.27], [1.1, 0.27], [1.3, femDoc ? 0.56 : 0.5], [1.42, 0.74], [1.5, 1.0]]
      : [[0.84, 0.16], [1.0, 0.04], [1.12, 0.03], [1.3, 0.36], [1.42, 0.66], [1.5, 1.0]],
    button: doctor ? 1.12 : 1.1,
  };
}

/** Folded band round the neck: rises inside, rolls over the top and falls outside. */
function collarBand(
  baseY: number, height: number, radius: number, flare: number, opening: number, points: number,
): THREE.BufferGeometry {
  return loft((u, v) => {
    const angle = lerp(opening, TAU - opening, u);
    const nearFront = bump(Math.min(angle, TAU - angle) - opening, 0.4);
    const fall = Math.max(0, (v - 0.5) * 2);
    const y = v <= 0.5 ? baseY + height * v * 2 : baseY + height - fall * (height * 0.85 + points * nearFront);
    const r = radius + flare * Math.sin((fall * Math.PI) / 2) * (1 + nearFront * 0.5) + 0.003 * Math.sin(v * Math.PI);
    return new THREE.Vector3(Math.sin(angle) * r, y, Math.cos(angle) * r * 0.97 - 0.012);
  }, 48, 14);
}

function addJacket(batch: SculptBatch, m: RigMaterials, jacket: Jacket): void {
  const { surface, color, trim, lapel, hem, gap, button } = jacket;
  batch.add(m.cloth, loft((u, v) => {
    const y = lerp(hem, 1.51, v);
    const opening = curveAt(gap, y);
    const angle = lerp(opening, TAU - opening, u);
    const fold = 0.0045 * Math.sin(angle * 9) * (1 - smoothstep(y, hem, 1.02));
    return surface.point(angle, y, fold);
  }, 88, 60), color);

  // Rolled hem gives the open skirt some visible thickness.
  const hemPoints = Array.from({ length: 33 }, (_, i) => {
    const opening = curveAt(gap, hem);
    const angle = lerp(opening, TAU - opening, i / 32);
    return surface.point(angle, hem, 0.0045 * Math.sin(angle * 9));
  });
  batch.add(m.cloth, taperedTube(hemPoints, 72, 6, () => 0.0032), trim);

  for (const side of [-1, 1]) {
    const edge = Array.from({ length: 16 }, (_, i) => {
      const y = lerp(hem, 1.46, i / 15);
      return surface.point(side * curveAt(gap, y), y, 0.001);
    });
    batch.add(m.cloth, taperedTube(edge, 48, 6, () => 0.0034), trim);

    // Notched lapel folded back from the opening; the dip in its width is the notch.
    const widthAt = (v: number) => {
      const body = 0.02 + 0.4 * smoothstep(v, 0, 0.72);
      if (v < 0.75) return body;
      return v < 0.82 ? body * 0.58 : body * lerp(0.95, 0.6, (v - 0.82) / 0.18);
    };
    const lapelPoint = (across: number, v: number) => {
      const y = lerp(button, 1.475, v);
      const angle = curveAt(gap, y) - 0.02 + across * widthAt(v);
      return surface.point(side * angle, y, 0.007 + 0.005 * Math.sin(Math.PI * across));
    };
    batch.add(m.cloth, loft((u, v) => lapelPoint(side === 1 ? u : 1 - u, v), 10, 44), lapel);
    const rim = Array.from({ length: 45 }, (_, i) => lapelPoint(1, i / 44));
    batch.add(m.cloth, taperedTube(rim, 90, 6, () => 0.0018), trim);
  }
  batch.add(m.cloth, collarBand(1.49, 0.056, 0.084, 0.018, 1.0, 0.004), lapel);
}

function patch(
  surface: Profile, fromAngle: number, toAngle: number, fromY: number, toY: number, lift: number,
): THREE.BufferGeometry {
  return loft((u, v) => surface.point(lerp(fromAngle, toAngle, u), lerp(fromY, toY, v), lift), 12, 10);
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
  for (const y of doctor ? [1.08, 0.98, 0.88] : [1.09, 1.02]) {
    const p = surface.point(-(curveAt(gap, y) + (doctor ? 0.07 : -0.01)), y, 0.004);
    batch.add(m.gloss, ellipsoid(0.0065, 0.0065, 0.0028, p.x, p.y, p.z, 14), doctor ? new THREE.Color('#d5d9dd') : BLACK);
  }
  if (!doctor) return;

  batch.add(m.cloth, patch(surface, 0.76, 1.12, 1.215, 1.3, 0.004), cloth);
  batch.add(m.cloth, seam(0.76, 1.12, 1.3), trim);
  for (const [angle, ink] of [[0.96, '#17407a'], [1.03, '#15181d']] as const) {
    const p = surface.point(angle, 1.3, 0.008);
    batch.add(m.gloss, new THREE.CapsuleGeometry(0.0036, 0.034, 4, 10).translate(p.x, p.y, p.z), new THREE.Color(ink));
  }
  batch.add(m.gloss, patch(surface, -1.1, -0.8, 1.255, 1.29, 0.007), new THREE.Color('#fafbfc'));
  batch.add(m.gloss, patch(surface, -1.1, -0.8, 1.284, 1.291, 0.0085), new THREE.Color('#0d9488'));
}

function addTop(batch: SculptBatch, m: RigMaterials, look: CharacterLook, shirt: Profile, neckRadius: number): void {
  const color = new THREE.Color(look.topColor);
  const trim = mix(color, BLACK, 0.22);
  const femDoc = isFemaleDoctor(look);
  const blouseColor = femDoc
    ? (x: number, y: number, z: number) => {
        if (z <= 0.01) return color;
        // Subtle baked fabric AO under the rounded lower curve and along the sternum valley
        const underCurveY = 1.226 + 0.018 * Math.pow((Math.abs(x) - 0.066) / 0.072, 2);
        const underAo = 0.2 * bump(y - underCurveY, 0.022) * bump(Math.abs(x) - 0.066, 0.066);
        const centerAo = 0.16 * bump(x, 0.016) * bump(y - 1.285, 0.056);
        return mix(color, BLACK, Math.min(0.28, underAo + centerAo));
      }
    : color;
  batch.add(m.cloth, loftProfile(shirt, 0.98, 1.525, femDoc ? 104 : 88, femDoc ? 76 : 60), blouseColor);

  const openNeck = look.top === 'scrubs' || look.top === 'blouse';
  if (openNeck) {
    // Shallow V: skin shows only at the collar, well above the chest.
    const point = look.top === 'scrubs' ? 1.415 : 1.445;
    const half = (v: number) => 0.002 + 0.042 * v;
    batch.add(m.skin, loft((u, v) => shirt.at((u * 2 - 1) * half(v), lerp(point, 1.522, v), 0.0025), 14, 12),
      new THREE.Color(look.skin));
    for (const side of [-1, 1]) {
      const border = Array.from({ length: 9 }, (_, i) => shirt.at(side * half(i / 8), lerp(point, 1.522, i / 8), 0.003));
      batch.add(m.cloth, taperedTube(border, 24, 8, () => 0.0042), look.top === 'scrubs' ? trim : color);
    }
  }
  if (look.top !== 'scrubs') {
    batch.add(m.cloth, collarBand(1.497, 0.036, neckRadius + 0.006, 0.02, openNeck ? 0.62 : 0.1, 0.026), color);
  }
  if (look.top === 'shirtTie') {
    const tie = new THREE.Color(look.tieColor ?? '#1b2a4a');
    batch.add(m.cloth, loft((u, v) => {
      const tip = v < 0.08 ? lerp(0.12, 1, v / 0.08) : 1;
      const half = lerp(0.037, 0.014, v) * tip;
      return shirt.at((u * 2 - 1) * half, lerp(1.04, 1.485, v), 0.006 + 0.003 * Math.cos((u - 0.5) * Math.PI));
    }, 10, 36), (x, y) => (Math.sin((x + y) * 210) > 0.86 ? mix(tie, COAT_WHITE, 0.22) : tie));
    const knot = shirt.at(0, 1.49, 0.007);
    batch.add(m.cloth, ellipsoid(0.017, 0.017, 0.011, knot.x, knot.y, knot.z + 0.002), tie);
    return;
  }
  if (look.top === 'scrubs') return;
  const placketTop = openNeck ? 1.44 : 1.49;
  batch.add(m.cloth, loft((u, v) => shirt.at((u * 2 - 1) * 0.012, lerp(1.0, placketTop, v), 0.0025), 6, 32), mix(color, BLACK, 0.06));
  for (let y = 1.06; y < placketTop - 0.02; y += 0.078) {
    const p = shirt.at(0, y, 0.004);
    batch.add(m.gloss, ellipsoid(0.0045, 0.0045, 0.0022, p.x, p.y, p.z, 12), trim);
  }
}

/** Tubing over the back of the collar: chest piece on the right breast, steel binaurals on the left. */
function addStethoscope(batch: SculptBatch, m: RigMaterials, coat: Profile): void {
  const tubing = new THREE.Color('#1c222b');
  const back = [
    new THREE.Vector3(0.105, 1.53, -0.05), new THREE.Vector3(0.066, 1.545, -0.108), new THREE.Vector3(0, 1.548, -0.126),
    new THREE.Vector3(-0.066, 1.545, -0.108), new THREE.Vector3(-0.105, 1.53, -0.05),
  ];
  const front = (side: number) => [
    coat.point(side * 0.62, 1.26, 0.02), coat.point(side * 0.68, 1.34, 0.021), coat.point(side * 0.82, 1.42, 0.023),
    coat.point(side * 1.12, 1.485, 0.024),
  ];
  batch.add(m.gloss, taperedTube([...front(1), ...back, ...front(-1).reverse()], 130, 10, () => 0.0046), tubing);

  const angle = -0.6;
  const disc = coat.point(angle, 1.222, 0.018);
  const place = (geometry: THREE.BufferGeometry) => geometry
    .rotateX(Math.PI / 2).rotateY(angle).translate(disc.x, disc.y, disc.z);
  batch.add(m.metal, place(new THREE.CylinderGeometry(0.0205, 0.022, 0.01, 32)), STEEL);
  batch.add(m.gloss, place(new THREE.CylinderGeometry(0.0165, 0.0165, 0.0125, 32)), new THREE.Color('#e4e7ea'));
  batch.add(m.metal, taperedTube([coat.point(-0.62, 1.262, 0.02), coat.point(-0.61, 1.238, 0.021)], 6, 10, () => 0.0058), STEEL);

  const fork = coat.point(0.62, 1.262, 0.02);
  for (const spread of [-0.13, 0.13]) {
    const tip = coat.point(0.62 + spread * 0.7, 1.142, 0.024);
    batch.add(m.metal, taperedTube([fork, coat.point(0.62 + spread, 1.205, 0.022), tip], 20, 8, () => 0.0026), STEEL);
    batch.add(m.gloss, ellipsoid(0.0055, 0.0065, 0.0055, tip.x, tip.y, tip.z, 12), BLACK);
  }
}

function addLanyard(batch: SculptBatch, m: RigMaterials, jacket: Profile): void {
  const ribbon = new THREE.Color('#0b3f45');
  for (const side of [-1, 1]) {
    batch.add(m.cloth, taperedTube([
      new THREE.Vector3(side * 0.062, 1.512, 0.012), jacket.at(side * 0.058, 1.45, 0.014),
      jacket.at(side * 0.042, 1.33, 0.012), jacket.at(side * 0.004, 1.19, 0.016),
    ], 40, 6, () => 0.0032), ribbon);
  }
  const clip = jacket.at(0, 1.185, 0.016);
  batch.add(m.metal, ellipsoid(0.006, 0.01, 0.004, clip.x, clip.y, clip.z, 12), STEEL);
  const card = (half: number, from: number, to: number, lift: number) => loft(
    (u, v) => jacket.at((u * 2 - 1) * half, lerp(from, to, v), lift), 8, 8,
  );
  batch.add(m.cloth, card(0.027, 1.1, 1.178, 0.017), new THREE.Color('#fbfcfd'));
  batch.add(m.cloth, card(0.027, 1.163, 1.178, 0.018), BLAZER_TEAL);
  batch.add(m.cloth, card(0.011, 1.128, 1.155, 0.018), new THREE.Color('#c0926f'));
}

/** Everything that breathes with the chest. */
export function addTorso(batch: SculptBatch, m: RigMaterials, look: CharacterLook, body: BodyShape): void {
  const doctor = look.role === 'doctor';
  const jacket = createJacket(look, body);
  const skin = new THREE.Color(look.skin);
  const shade = mix(skin, new THREE.Color('#3a1c14'), 0.22);
  // Darkens under the chin, where the baked lights cannot cast a shadow.
  batch.add(m.skin, loftProfile(new Profile(body.neck, 2.1), 1.46, 1.6, 40, 14),
    (_x, y) => mix(skin, shade, smoothstep(y, 1.5, 1.56)));
  addTop(batch, m, look, torsoSurface(body, look), body.neck[1][1]);
  addJacket(batch, m, jacket);
  addPocketsAndButtons(batch, m, jacket, doctor);
  if (doctor) addStethoscope(batch, m, jacket.surface);
  else addLanyard(batch, m, jacket.surface);
}

export function jacketColors(look: CharacterLook): { sleeve: THREE.Color; cuff: THREE.Color } {
  const sleeve = look.role === 'doctor' ? COAT_WHITE : BLAZER_TEAL;
  return { sleeve, cuff: mix(sleeve, BLACK, look.role === 'doctor' ? 0.08 : 0.2) };
}

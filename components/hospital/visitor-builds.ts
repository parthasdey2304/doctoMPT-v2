/** Proportions of the two shared visitor bodies, layered on top of the staff `BODY_SHAPES`. */
import { BODY_SHAPES } from './DoctorBodyProfiles';
import * as THREE from 'three';
import { Profile, bump, lerp, loft, smoothstep, weldAll, type Ring } from './rig-sculpt';

export type VisitorGender = 'male' | 'female';
/** Sorted [input, output] pairs for `curveAt`. */
export type Table = readonly (readonly [number, number])[];

/** Seat of the one-piece trousers. */
export interface PelvisBuild {
  hips: readonly Ring[];
  /** Heights between which a trouser leg turns from a thigh into its half of the pelvis. */
  crotchY: number;
  peakY: number;
  /** Glute contour: projection, distance from the midline, half breadth, height and half height. */
  glute: { depth: number; out: number; breadth: number; y: number; rise: number };
}

export interface VisitorBuild {
  /** Standing height in metres. */
  height: number;
  /** Outward tilt that keeps hanging hands clear of the hips. */
  armTilt: number;
  hem: number;
  /** Lower edge of the top, draped just clear of the trousers; replaces the torso rings beneath it. */
  hemRings: readonly Ring[];
  /** Replaces the staff torso from its first height up to the neck; empty keeps the staff torso. */
  chestRings: readonly Ring[];
  /** Extra distance of the shoulder joint from the midline. */
  shoulderOut: number;
  pelvis: PelvisBuild;
  neckDip: number;
  head: readonly Ring[];
  nose: number;
  brow: number;
  /** Hairline height by angle from the front (0) to the nape (PI). */
  hairline: Table;
}

export const VISITOR_BUILDS: Record<VisitorGender, VisitorBuild> = {
  male: {
    height: 1.76,
    armTilt: 0.105,
    hem: 0.917,
    hemRings: [[0.9, 0.181, -0.133, 0.114], [0.94, 0.177, -0.128, 0.112], [1.012, 0.158, -0.108, 0.104]],
    chestRings: [],
    shoulderOut: 0.004,
    pelvis: {
      hips: BODY_SHAPES.male.hips,
      crotchY: 0.759,
      peakY: 0.875,
      glute: { depth: 0.013, out: 0.072, breadth: 0.051, y: 0.842, rise: 0.064 },
    },
    neckDip: 0.037,
    head: [
      [1.538, 0.0005, 0.044, 0.045], [1.541, 0.018, 0.02, 0.068], [1.55, 0.034, -0.012, 0.083],
      [1.565, 0.046, -0.038, 0.089], [1.588, 0.057, -0.064, 0.09], [1.612, 0.065, -0.084, 0.09],
      [1.64, 0.072, -0.097, 0.09], [1.67, 0.075, -0.103, 0.094], [1.7, 0.076, -0.104, 0.092],
      [1.728, 0.071, -0.098, 0.081], [1.752, 0.056, -0.079, 0.059], [1.768, 0.034, -0.05, 0.032],
      [1.777, 0.0005, -0.009, -0.008],
    ],
    nose: 1,
    brow: 1,
    hairline: [
      [0, 1.726], [0.5, 1.722], [0.8, 1.704], [1, 1.692], [1.17, 1.645], [1.32, 1.64], [1.45, 1.668],
      [1.85, 1.664], [2.1, 1.615], [2.6, 1.585], [Math.PI, 1.58],
    ],
  },
  female: {
    height: 1.65,
    armTilt: 0.16,
    hem: 0.943,
    // Steepest at the waist and easing towards vertical at the hem, so the fabric follows the hip.
    hemRings: [[0.923, 0.189, -0.142, 0.109], [0.945, 0.188, -0.139, 0.108], [0.97, 0.179, -0.13, 0.103], [0.997, 0.164, -0.113, 0.098]],
    chestRings: [],
    shoulderOut: 0,
    pelvis: {
      hips: BODY_SHAPES.female.hips,
      crotchY: 0.765,
      peakY: 0.89,
      glute: { depth: 0.023, out: 0.076, breadth: 0.052, y: 0.847, rise: 0.068 },
    },
    neckDip: 0.05,
    head: [
      [1.543, 0.0005, 0.047, 0.048], [1.546, 0.013, 0.028, 0.068], [1.555, 0.027, -0.002, 0.081],
      [1.57, 0.04, -0.03, 0.086], [1.592, 0.053, -0.058, 0.087], [1.615, 0.062, -0.078, 0.087],
      [1.642, 0.069, -0.092, 0.087], [1.67, 0.072, -0.099, 0.09], [1.7, 0.073, -0.1, 0.088],
      [1.728, 0.068, -0.094, 0.077], [1.752, 0.053, -0.075, 0.056], [1.768, 0.032, -0.047, 0.03],
      [1.777, 0.0005, -0.009, -0.008],
    ],
    nose: 0.78,
    brow: 0.4,
    hairline: [
      [0, 1.732], [0.4, 1.724], [0.8, 1.7], [1.1, 1.668], [1.3, 1.62], [1.45, 1.65], [1.85, 1.65],
      [2.2, 1.6], [Math.PI, 1.58],
    ],
  },
};

/** Forward projection of the nose by height. */
export const NOSE_RIDGE: Table = [[1.6, 0], [1.614, 0.014], [1.622, 0.02], [1.648, 0.009], [1.672, 0.003], [1.69, 0]];

/** Bust contour under the fabric: peak height and offset, then the falloff in each direction. */
export const BUST = { y: 1.298, x: 0.063, inner: 0.049, outer: 0.041, above: 0.073, below: 0.047 } as const;

/** Bare arm from the wrist up into the sleeve, along local -Y from the shoulder. */
export const ARM_RINGS: readonly Ring[] = [
  [-0.542, 0.0205, -0.0265, 0.0265], [-0.5, 0.0245, -0.03, 0.029], [-0.42, 0.034, -0.037, 0.036],
  [-0.35, 0.041, -0.041, 0.041], [-0.305, 0.0385, -0.042, 0.037], [-0.27, 0.0375, -0.041, 0.036],
  [-0.2, 0.042, -0.044, 0.046], [-0.12, 0.046, -0.048, 0.048],
];

/** Palm in hand space, continuing the arm below its last ring: flat, and broadest at the knuckles. */
export const PALM_RINGS: readonly Ring[] = [
  [-0.097, 0.0005, -0.012, 0.012], [-0.09, 0.0095, -0.033, 0.033], [-0.078, 0.0135, -0.0375, 0.037],
  [-0.06, 0.015, -0.037, 0.0375], [-0.035, 0.0165, -0.0335, 0.036], [-0.012, 0.0182, -0.0285, 0.03],
];

/** Resting fingers, index to little: knuckle height and position, length, curl and sideways splay. */
export const FINGERS = [
  { y: -0.07, z: 0.0245, length: 0.074, curl: 0.8, splay: 0.0015, girth: 1 },
  { y: -0.073, z: 0.0082, length: 0.082, curl: 1, splay: 0.0003, girth: 1.02 },
  { y: -0.07, z: -0.0082, length: 0.076, curl: 1.2, splay: -0.0008, girth: 0.98 },
  { y: -0.064, z: -0.0235, length: 0.06, curl: 1.35, splay: -0.003, girth: 0.88 },
] as const;

/** Sleeve from its hem up to the shoulder joint; an elliptical deltoid cap of `CAP_HEIGHT` closes it above. */
export const SLEEVE_RINGS: readonly Ring[] = [
  [-0.19, 0.053, -0.054, 0.055], [-0.1, 0.0555, -0.057, 0.057], [-0.04, 0.057, -0.0585, 0.058],
  [0, 0.0575, -0.0585, 0.058],
];
export const CAP_HEIGHT = 0.054;

export const SHOE_RINGS: readonly Ring[] = [
  [0, 0.045, -0.082, 0.174], [0.006, 0.047, -0.085, 0.18], [0.017, 0.047, -0.085, 0.18],
  [0.02, 0.0455, -0.083, 0.178], [0.035, 0.045, -0.082, 0.169], [0.047, 0.044, -0.08, 0.128],
  [0.058, 0.042, -0.078, 0.092], [0.078, 0.039, -0.072, 0.06], [0.099, 0.035, -0.061, 0.043],
];

/** Least size of the trouser cuff, about 1 cm clear of the shoe neck; the leg takes over as it tapers. */
export const CUFF_RINGS: readonly Ring[] = [
  [0.086, 0.0475, -0.08, 0.074], [0.092, 0.049, -0.082, 0.076], [0.104, 0.048, -0.079, 0.07],
  [0.13, 0.043, -0.068, 0.057], [0.165, 0.03, -0.045, 0.035],
];

/** Shoulder-length hair: a layered volume behind the ears, tapering in at the ends. */
export const LONG_HAIR_RINGS: readonly Ring[] = [
  [1.415, 0.0005, -0.098, -0.097], [1.422, 0.044, -0.116, -0.078], [1.445, 0.07, -0.126, -0.058],
  [1.49, 0.082, -0.126, -0.04], [1.55, 0.086, -0.122, -0.026], [1.61, 0.087, -0.12, -0.016],
  [1.66, 0.084, -0.119, -0.012], [1.72, 0.068, -0.108, -0.014], [1.75, 0.04, -0.09, -0.02],
];

/** Front cloth displacement shared by tees, shirts and outerwear. The fabric bridges the sternum. */
export function chestRelief(depth: number): (x: number, y: number) => number {
  if (!depth) return (x, y) => 0.009 * bump(Math.abs(x) - 0.073, 0.048) * bump(y - 1.335, 0.053);
  return (x, y) => {
    const rise = y - BUST.y;
    const offset = Math.abs(x) - BUST.x;
    const lobe = bump(offset, offset < 0 ? BUST.inner : BUST.outer);
    const bridge = bump(Math.abs(x) + BUST.x, BUST.inner);
    const support = bump(rise, rise > 0 ? BUST.above : BUST.below);
    return depth * (lobe + bridge) * support * (1 - 0.12 * bump(x, 0.021));
  };
}

/**
 * Each quarter runs from the inseam to the outseam. At the saddle the two front panels
 * start sharing their centre edge, as do the back panels. Weld before assigning weights
 * so even the split vertex has a single normal and follows both legs in a stride.
 */
export function trousers(gender: VisitorGender, waist: number, player = false): THREE.BufferGeometry {
  const { leg, legX, shoeScale } = BODY_SHAPES[gender];
  const { hips, crotchY, peakY, glute } = VISITOR_BUILDS[gender].pelvis;
  const seat = new Profile(hips, 2.3);
  const bare = new Profile(leg);
  const cuff = CUFF_RINGS.map(([y, w, back, front]): Ring => [
    y, Math.max(w * shoeScale, bare.point(Math.PI / 2, y).x),
    Math.min(back * shoeScale, bare.point(Math.PI, y).z), Math.max(front * shoeScale, bare.point(0, y).z),
  ]);
  const tube = new Profile([...cuff, ...leg.filter(([y]) => y > 0.18)]);
  const heights = [
    0.11, cuff[0][0] + 0.004, ...cuff.map(([y]) => y),
    ...Array.from({ length: 24 }, (_, i) => lerp(0.165, crotchY - 0.045, (i + 1) / 24)),
    ...[-0.028, -0.014, -0.005, 0, 0.003, 0.009, 0.018, 0.03].map(d => crotchY + d),
    ...Array.from({ length: 14 }, (_, i) => lerp(crotchY + 0.03, waist, (i + 1) / 14)),
  ];
  const panels: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (const facing of [-1, 1]) {
      panels.push(loft((u, v) => {
        const row = Math.round(v * (heights.length - 1));
        const y = heights[row];
        const t = side === facing ? u : 1 - u;
        const a = Math.PI * t;
        const p = tube.point(a - Math.PI / 2, y, row < 2 ? -0.008 : 0);
        const w = tube.point(Math.PI / 2, y).x;
        const mid = (tube.point(0, y).z + tube.point(Math.PI, y).z) / 2;
        const h = seat.point(Math.PI / 2, y).x;
        const back = seat.point(Math.PI, y).z;
        const front = seat.point(0, y).z;
        const rise = y - crotchY;
        const blend = smoothstep(y, crotchY - 0.08, peakY);
        const inner = (1 - Math.cos(a)) / 2;
        const close = smoothstep(y, crotchY - 0.065, crotchY);
        const gap = (legX - w) * (1 - close);
        const x = row < 2 ? legX + p.x * (row === 0 ? 0.44 : 1) : lerp(gap, lerp(legX + w, h, blend), inner);
        // The inner curve opens vertically from the fork, then flattens into the waistband.
        const oval = Math.sqrt(Math.max(0, 1 - inner ** 2.3));
        // Round the change of slope everywhere except the actual inseam. A hard
        // max(rise, 0) across the entire leg would create a horizontal crease.
        const fillet = 0.115 * Math.sin(a / 2);
        const lift = 0.5 * (rise + Math.hypot(rise, fillet));
        const arch = smoothstep(rise, -0.14, -0.035) * (1 - Math.exp(-lift / 0.038));
        const depth = Math.sqrt(lerp(Math.sin(a) ** 2, oval ** 2, arch));
        const centre = lerp(mid, (front + back) / 2, blend);
        const fullness = glute.depth * bump(x - glute.out, glute.breadth) * bump(y - glute.y, glute.rise);
        const reach = lerp(p.z - mid, Math.sin(a) * (front - back) / 2, blend)
          + (depth - Math.sin(a)) * (front - back) / 2;
        let z = centre + facing * reach * (row === 0 ? 0.44 : 1) - (facing < 0 ? fullness * depth : 0);
        let width = x;
        if (player && y > 0.62) {
          // The clothed and exam meshes share this contour. Fade before the
          // shirt hem and keep the inseam and lateral panel seams together.
          const female = gender === 'female';
          const seat = bump(y - 0.823, 0.072) * (1 - smoothstep(y, 0.856, VISITOR_BUILDS[gender].hem - 0.008));
          width += (female ? 0.016 : 0.008) * seat * smoothstep(x, 0.078, 0.19);
          if (facing < 0) {
            const round = bump(x - glute.out, 0.056) * smoothstep(x, 0, 0.05);
            z -= (female ? 0.035 : 0.019) * seat * round * depth;
          }
        }
        return new THREE.Vector3(side * width, y, z);
      }, 18, heights.length - 1));
    }
  }
  return weldAll(panels);
}

/** Capped footwear with a rolled welt, a recessed throat and a continuous outsole. */
export function footwear(gender: VisitorGender, side: number, casual: boolean): THREE.BufferGeometry {
  const { shoeScale, legX } = BODY_SHAPES[gender];
  const flat = gender === 'female' && !casual;
  const shoe = new Profile(SHOE_RINGS, casual ? 2.55 : 2.32);
  const rows = [0, ...SHOE_RINGS.map(r => r[0]), 0.095, 0.092];
  return loft((u, v) => {
    const i = Math.round(v * (rows.length - 1));
    const a = (u * 2 - 1) * Math.PI;
    const p = shoe.point(a, rows[i], i === rows.length - 2 ? -0.006 : 0);
    if (i === 0 || i === rows.length - 1) p.set(0, p.y, i ? -0.01 : 0.045);
    p.x *= 1 + 0.115 * Math.sin(a) ** 2 * bump(p.z - 0.085, 0.048);
    if (flat) p.y *= 1 - 0.24 * smoothstep(p.z, 0.01, 0.11);
    if (!casual) {
      p.x *= 1 - 0.09 * smoothstep(p.y, 0.044, 0.08);
      p.y -= 0.003 * bump(p.z - 0.112, 0.008) * smoothstep(p.y, 0.018, 0.045);
    }
    return p;
  }, 32, rows.length - 1).scale(shoeScale, 1, shoeScale).rotateY(side * 0.105).translate(side * legX, 0, 0);
}

/** A dark stocking reaches from inside the shoe up into the folded trouser break. */
export function stocking(gender: VisitorGender, side: number): THREE.BufferGeometry {
  const { shoeScale, legX } = BODY_SHAPES[gender];
  const sock = new Profile([[0.045, 0.032, -0.06, 0.055], [0.09, 0.034, -0.056, 0.048], [0.16, 0.035, -0.047, 0.042]]);
  return loft((u, v) => {
    const p = sock.point(u * Math.PI * 2, lerp(0.045, 0.16, v));
    if (v === 0 || v === 1) p.set(0, p.y, 0);
    return p;
  }, 20, 8).scale(shoeScale, 1, shoeScale).translate(side * legX, 0, 0);
}

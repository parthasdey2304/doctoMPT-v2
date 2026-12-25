/** Proportions of the two shared visitor bodies, layered on top of the staff `BODY_SHAPES`. */
import { BODY_SHAPES } from './DoctorBodyProfiles';
import type { Ring } from './rig-sculpt';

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
    armTilt: 0.1,
    hem: 0.85,
    hemRings: [[0.84, 0.191, -0.14, 0.128], [0.93, 0.178, -0.13, 0.119], [1.02, 0.158, -0.108, 0.105]],
    chestRings: [
      [1.38, 0.168, -0.109, 0.112], [1.43, 0.163, -0.101, 0.097], [1.465, 0.141, -0.085, 0.077],
      [1.495, 0.1, -0.07, 0.058],
    ],
    shoulderOut: 0.01,
    // Barely wider than the thighs, so the trousers drop straight from the waistband.
    pelvis: {
      hips: [
        [0.8, 0.176, -0.122, 0.106], [0.86, 0.178, -0.124, 0.108], [0.93, 0.172, -0.12, 0.108],
        [1.02, 0.158, -0.108, 0.105],
      ],
      crotchY: 0.72,
      peakY: 0.84,
      glute: { depth: 0.012, out: 0.075, breadth: 0.055, y: 0.845, rise: 0.05 },
    },
    neckDip: 0.03,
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
    armTilt: 0.18,
    hem: 0.93,
    // Steepest at the waist and easing towards vertical at the hem, so the fabric follows the hip.
    hemRings: [[0.92, 0.197, -0.154, 0.113], [0.955, 0.189, -0.143, 0.107], [0.99, 0.174, -0.126, 0.101]],
    chestRings: [],
    shoulderOut: 0,
    pelvis: {
      hips: BODY_SHAPES.female.hips,
      crotchY: 0.72,
      peakY: 0.87,
      glute: { depth: 0.022, out: 0.07, breadth: 0.06, y: 0.865, rise: 0.05 },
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
export const BUST = { y: 1.305, x: 0.062, inner: 0.057, outer: 0.046, above: 0.07, below: 0.052 } as const;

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
  [0, 0.042, -0.083, 0.172], [0.014, 0.0455, -0.088, 0.18], [0.034, 0.0445, -0.086, 0.168],
  [0.056, 0.042, -0.081, 0.125], [0.078, 0.039, -0.074, 0.074], [0.1, 0.035, -0.066, 0.05],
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

/** Proportions of the two shared visitor bodies, layered on top of the staff `BODY_SHAPES`. */
import type { Ring } from './rig-sculpt';

export type VisitorGender = 'male' | 'female';
/** Sorted [input, output] pairs for `curveAt`. */
export type Table = readonly (readonly [number, number])[];

export interface VisitorBuild {
  /** Standing height in metres. */
  height: number;
  /** Outward tilt that keeps hanging hands clear of the hips. */
  armTilt: number;
  hem: number;
  /** Lower edge of the top, draped just clear of the trousers; replaces the torso rings beneath it. */
  hemRings: readonly Ring[];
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

/** Bare arm from the wrist up into the sleeve, along local -Y from the shoulder. */
export const ARM_RINGS: readonly Ring[] = [
  [-0.59, 0.009, -0.018, 0.018], [-0.572, 0.0165, -0.025, 0.026], [-0.542, 0.0215, -0.028, 0.0275],
  [-0.5, 0.0245, -0.03, 0.029], [-0.42, 0.034, -0.037, 0.036], [-0.35, 0.041, -0.041, 0.041],
  [-0.305, 0.0385, -0.042, 0.037], [-0.27, 0.0375, -0.041, 0.036], [-0.2, 0.042, -0.044, 0.046],
  [-0.12, 0.046, -0.048, 0.048],
];

export const SLEEVE_RINGS: readonly Ring[] = [
  [-0.19, 0.053, -0.054, 0.055], [-0.1, 0.0555, -0.057, 0.057], [-0.03, 0.057, -0.059, 0.058],
  [0.01, 0.053, -0.057, 0.055], [0.035, 0.04, -0.047, 0.044], [0.05, 0.022, -0.028, 0.025],
  [0.056, 0.0005, -0.001, 0.001],
];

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

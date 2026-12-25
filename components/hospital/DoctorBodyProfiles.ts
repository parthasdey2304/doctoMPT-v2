/** Shared male/female base bodies and the traits that make each staff member distinct. */
import type { DoctorGender, RoomCode } from './doctors-config';
import type { Ring } from './rig-sculpt';

/** Bodies are sculpted at this height, then scaled uniformly to `BodyShape.height`. */
export const SCULPT_HEIGHT = 1.78;
/** Height of the head pivot (top of the neck) in sculpt space. */
export const HEAD_PIVOT_Y = 1.525;

export interface BodyShape {
  height: number;
  torso: readonly Ring[];
  hips: readonly Ring[];
  /** One trouser leg, centred on its own axis. */
  leg: readonly Ring[];
  legX: number;
  neck: readonly Ring[];
  shoulder: { x: number; y: number };
  /** Thickness of arms and hands relative to the male base. */
  armGirth: number;
  handScale: number;
  shoeScale: number;
  /** Forward projection of the bust, always covered by the shirt and coat built from this profile. */
  bust: number;
}

export const BODY_SHAPES: Record<DoctorGender, BodyShape> = {
  male: {
    height: 1.78,
    torso: [
      [0.9, 0.162, -0.112, 0.1], [1.0, 0.152, -0.102, 0.098], [1.1, 0.142, -0.092, 0.098],
      [1.2, 0.147, -0.098, 0.106], [1.3, 0.157, -0.106, 0.116], [1.38, 0.162, -0.108, 0.112],
      [1.43, 0.156, -0.1, 0.096], [1.465, 0.134, -0.084, 0.076], [1.495, 0.098, -0.07, 0.058],
      [1.53, 0.062, -0.06, 0.046],
    ],
    hips: [
      [0.8, 0.12, -0.075, 0.065], [0.86, 0.162, -0.114, 0.1], [0.93, 0.167, -0.116, 0.105],
      [1.02, 0.156, -0.106, 0.104],
    ],
    leg: [
      [0.045, 0.062, -0.066, 0.068], [0.12, 0.06, -0.064, 0.062], [0.32, 0.066, -0.078, 0.06],
      [0.48, 0.066, -0.066, 0.07], [0.68, 0.08, -0.084, 0.088], [0.88, 0.09, -0.104, 0.096],
    ],
    legX: 0.09,
    neck: [
      [1.46, 0.068, -0.076, 0.046], [1.5, 0.059, -0.067, 0.043], [1.54, 0.055, -0.065, 0.038],
      [1.6, 0.056, -0.066, 0.034],
    ],
    shoulder: { x: 0.172, y: 1.415 },
    armGirth: 1,
    handScale: 1,
    shoeScale: 1,
    bust: 0,
  },
  female: {
    height: 1.66,
    torso: [
      [0.9, 0.182, -0.132, 0.1], [0.98, 0.17, -0.113, 0.094], [1.04, 0.142, -0.093, 0.086],
      [1.1, 0.121, -0.078, 0.08], [1.2, 0.124, -0.08, 0.084], [1.3, 0.133, -0.086, 0.09],
      [1.37, 0.138, -0.088, 0.088], [1.42, 0.133, -0.082, 0.078], [1.46, 0.112, -0.07, 0.062],
      [1.495, 0.08, -0.06, 0.048], [1.53, 0.053, -0.052, 0.038],
    ],
    hips: [
      [0.8, 0.12, -0.074, 0.06], [0.84, 0.183, -0.13, 0.098], [0.87, 0.19, -0.138, 0.1],
      [0.93, 0.186, -0.133, 0.1], [1.02, 0.152, -0.104, 0.096],
    ],
    leg: [
      [0.045, 0.05, -0.054, 0.056], [0.12, 0.049, -0.054, 0.05], [0.32, 0.057, -0.07, 0.05],
      [0.48, 0.06, -0.061, 0.063], [0.66, 0.081, -0.086, 0.085], [0.76, 0.0895, -0.104, 0.0905],
      [0.88, 0.097, -0.114, 0.094],
    ],
    legX: 0.092,
    neck: [
      [1.46, 0.056, -0.066, 0.038], [1.5, 0.047, -0.057, 0.034], [1.54, 0.044, -0.054, 0.03],
      [1.6, 0.046, -0.056, 0.026],
    ],
    shoulder: { x: 0.143, y: 1.412 },
    armGirth: 0.82,
    handScale: 0.87,
    shoeScale: 0.9,
    bust: 0.05,
  },
};

export type HairStyle = 'sidePart' | 'fade' | 'layered' | 'lowBun' | 'highBun' | 'ponytail';
export type TopStyle = 'shirtTie' | 'shirt' | 'scrubs' | 'blouse';
export type RestPose = 'attentive' | 'relaxed' | 'open';

/** Multipliers on the shared head sculpt; 1 is the base shape. */
export interface FaceShape {
  width: number;
  jaw: number;
  chin: number;
  cheek: number;
  nose: number;
  brow: number;
}

export interface CharacterLook {
  gender: DoctorGender;
  role: 'doctor' | 'receptionist';
  skin: string;
  lips: string;
  eyes: string;
  hair: string;
  hairStyle: HairStyle;
  greyTemples?: boolean;
  beard?: boolean;
  glasses?: boolean;
  top: TopStyle;
  topColor: string;
  tieColor?: string;
  trousers: string;
  face: FaceShape;
  pose: RestPose;
}

export type StaffId = RoomCode | 'reception';

export const CHARACTER_LOOKS: Record<StaffId, CharacterLook> = {
  '101': {
    gender: 'male', role: 'doctor', skin: '#b07a54', lips: '#8f5245', eyes: '#3b2314',
    hair: '#17120f', hairStyle: 'sidePart', top: 'shirtTie', topColor: '#a9c8e8', tieColor: '#1b2a4a',
    trousers: '#2a2f3a', pose: 'attentive',
    face: { width: 1, jaw: 0.98, chin: 1, cheek: 1, nose: 1, brow: 1 },
  },
  '102': {
    gender: 'female', role: 'doctor', skin: '#c99570', lips: '#ad5f58', eyes: '#76502a',
    hair: '#1f1512', hairStyle: 'layered', top: 'blouse', topColor: '#8cc4ea',
    trousers: '#2b3550', pose: 'open',
    face: { width: 0.96, jaw: 0.9, chin: 0.8, cheek: 0.9, nose: 0.82, brow: 0.35 },
  },
  '103': {
    gender: 'female', role: 'doctor', skin: '#9c6644', lips: '#85443f', eyes: '#8a5a22',
    hair: '#120e0d', hairStyle: 'lowBun', top: 'blouse', topColor: '#0f5f63',
    trousers: '#23272f', pose: 'attentive',
    face: { width: 0.95, jaw: 0.87, chin: 0.95, cheek: 1.5, nose: 0.88, brow: 0.4 },
  },
  '201': {
    gender: 'male', role: 'doctor', skin: '#a87450', lips: '#875044', eyes: '#2a1810',
    hair: '#1d1917', hairStyle: 'sidePart', greyTemples: true, beard: true, glasses: true,
    top: 'shirt', topColor: '#3d434c', trousers: '#20242c', pose: 'attentive',
    face: { width: 1.03, jaw: 1.1, chin: 1.1, cheek: 0.85, nose: 1.08, brow: 1.15 },
  },
  '202': {
    gender: 'male', role: 'doctor', skin: '#b67d4e', lips: '#935546', eyes: '#4a2413',
    hair: '#15110f', hairStyle: 'fade', top: 'scrubs', topColor: '#1f3560',
    trousers: '#1f3560', pose: 'relaxed',
    face: { width: 0.99, jaw: 1.05, chin: 1.25, cheek: 1.25, nose: 0.96, brow: 1.1 },
  },
  '203': {
    gender: 'female', role: 'doctor', skin: '#ae7d57', lips: '#8f4c4a', eyes: '#4a4322',
    hair: '#1a1413', hairStyle: 'ponytail', glasses: true, top: 'blouse', topColor: '#5b4a68',
    trousers: '#2a2833', pose: 'relaxed',
    face: { width: 0.97, jaw: 0.93, chin: 1, cheek: 1.2, nose: 0.92, brow: 0.45 },
  },
  '301': {
    gender: 'male', role: 'doctor', skin: '#b57d52', lips: '#8f5446', eyes: '#382214',
    hair: '#181311', hairStyle: 'sidePart', glasses: true, top: 'shirtTie', topColor: '#b7dec2',
    tieColor: '#14532d', trousers: '#272c34', pose: 'open',
    face: { width: 1.01, jaw: 1.02, chin: 1.05, cheek: 1.05, nose: 0.98, brow: 0.95 },
  },
  '302': {
    gender: 'female', role: 'doctor', skin: '#be8a63', lips: '#9e5350', eyes: '#3e2918',
    hair: '#15100f', hairStyle: 'lowBun', glasses: true, top: 'blouse', topColor: '#0e7490',
    trousers: '#1e293b', pose: 'attentive',
    face: { width: 0.96, jaw: 0.9, chin: 0.9, cheek: 1.15, nose: 0.87, brow: 0.4 },
  },
  reception: {
    gender: 'female', role: 'receptionist', skin: '#c8946d', lips: '#b05a57', eyes: '#352014',
    hair: '#191210', hairStyle: 'highBun', top: 'blouse', topColor: '#f3f5f6',
    trousers: '#12494b', pose: 'open',
    face: { width: 0.96, jaw: 0.91, chin: 0.85, cheek: 1.1, nose: 0.85, brow: 0.35 },
  },
};

/** Arm angles in radians for each side: [shoulder pitch, outward tilt, elbow bend, inward turn]. */
export type ArmPose = readonly [number, number, number, number];

export const REST_POSES: Record<RestPose, { left: ArmPose; right: ArmPose }> = {
  attentive: { left: [-0.1, 0.17, 1.2, 0.4], right: [-0.12, 0.17, 1.28, 0.4] },
  relaxed: { left: [0.02, 0.17, 0.32, 0.2], right: [-0.1, 0.18, 1.15, 0.45] },
  open: { left: [-0.08, 0.18, 1.1, 0.3], right: [0.02, 0.17, 0.38, 0.2] },
};

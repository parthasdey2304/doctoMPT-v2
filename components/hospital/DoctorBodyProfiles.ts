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
      [0.9, 0.171, -0.117, 0.1], [1, 0.154, -0.102, 0.098], [1.095, 0.14, -0.092, 0.097],
      [1.195, 0.15, -0.101, 0.106], [1.29, 0.169, -0.109, 0.113], [1.365, 0.176, -0.111, 0.109],
      [1.421, 0.172, -0.103, 0.093], [1.455, 0.157, -0.091, 0.078], [1.48, 0.125, -0.078, 0.065],
      [1.505, 0.087, -0.068, 0.052], [1.53, 0.061, -0.06, 0.043],
    ],
    hips: [
      [0.74, 0.176, -0.104, 0.094], [0.81, 0.179, -0.116, 0.104], [0.865, 0.179, -0.12, 0.106],
      [0.92, 0.174, -0.117, 0.106], [0.985, 0.161, -0.11, 0.105], [1.025, 0.154, -0.103, 0.101],
    ],
    leg: [
      [0.045, 0.057, -0.062, 0.063], [0.13, 0.054, -0.061, 0.06], [0.245, 0.059, -0.069, 0.059],
      [0.35, 0.065, -0.077, 0.061], [0.475, 0.065, -0.065, 0.072], [0.56, 0.071, -0.07, 0.077],
      [0.68, 0.082, -0.089, 0.088], [0.76, 0.087, -0.103, 0.095], [0.88, 0.091, -0.11, 0.099],
    ],
    legX: 0.093,
    neck: [
      [1.46, 0.068, -0.076, 0.046], [1.5, 0.059, -0.067, 0.043], [1.54, 0.055, -0.065, 0.038],
      [1.6, 0.056, -0.066, 0.034],
    ],
    shoulder: { x: 0.184, y: 1.413 },
    armGirth: 1,
    handScale: 1,
    shoeScale: 1,
    bust: 0,
  },
  female: {
    height: 1.66,
    torso: [
      [0.9, 0.185, -0.137, 0.101], [0.97, 0.173, -0.121, 0.097], [1.03, 0.146, -0.096, 0.09],
      [1.105, 0.12, -0.077, 0.082], [1.15, 0.119, -0.077, 0.081], [1.22, 0.128, -0.084, 0.085],
      [1.295, 0.139, -0.091, 0.093], [1.365, 0.148, -0.094, 0.087], [1.416, 0.15, -0.087, 0.074],
      [1.455, 0.139, -0.075, 0.062], [1.479, 0.112, -0.067, 0.054],
      [1.504, 0.073, -0.057, 0.043], [1.53, 0.051, -0.052, 0.035],
    ],
    hips: [
      [0.74, 0.182, -0.109, 0.094], [0.805, 0.191, -0.128, 0.099], [0.86, 0.196, -0.137, 0.103],
      [0.9, 0.194, -0.135, 0.104], [0.95, 0.181, -0.125, 0.101], [1.02, 0.151, -0.101, 0.094],
    ],
    leg: [
      [0.045, 0.05, -0.055, 0.054], [0.13, 0.047, -0.053, 0.051], [0.24, 0.051, -0.063, 0.051],
      [0.35, 0.058, -0.071, 0.054], [0.47, 0.058, -0.059, 0.065], [0.55, 0.066, -0.066, 0.072],
      [0.66, 0.081, -0.088, 0.085], [0.76, 0.092, -0.108, 0.094], [0.88, 0.099, -0.119, 0.099],
    ],
    legX: 0.095,
    neck: [
      [1.46, 0.056, -0.066, 0.038], [1.5, 0.047, -0.057, 0.034], [1.54, 0.044, -0.054, 0.03],
      [1.6, 0.046, -0.056, 0.026],
    ],
    shoulder: { x: 0.159, y: 1.41 },
    armGirth: 0.86,
    handScale: 0.91,
    shoeScale: 0.9,
    bust: 0.062,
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
  eyeSpacing?: number;
  eyeTilt?: number;
  lipFullness?: number;
}

export interface CharacterLook {
  gender: DoctorGender;
  role: 'doctor' | 'receptionist' | 'nurse';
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
    face: { width: 1, jaw: 0.98, chin: 1, cheek: 1, nose: 1, brow: 1,
      eyeSpacing: 1, eyeTilt: 0.001, lipFullness: 1 },
  },
  '102': {
    gender: 'female', role: 'doctor', skin: '#c99570', lips: '#ad5f58', eyes: '#76502a',
    hair: '#1f1512', hairStyle: 'layered', top: 'blouse', topColor: '#8cc4ea',
    trousers: '#2b3550', pose: 'open',
    face: { width: 0.96, jaw: 0.9, chin: 0.8, cheek: 0.9, nose: 0.82, brow: 0.35,
      eyeSpacing: 0.965, eyeTilt: 0.0024, lipFullness: 1.1 },
  },
  '103': {
    gender: 'female', role: 'doctor', skin: '#9c6644', lips: '#85443f', eyes: '#8a5a22',
    hair: '#120e0d', hairStyle: 'lowBun', top: 'blouse', topColor: '#0f5f63',
    trousers: '#23272f', pose: 'attentive',
    face: { width: 0.95, jaw: 0.87, chin: 0.95, cheek: 1.5, nose: 0.88, brow: 0.4,
      eyeSpacing: 1.035, eyeTilt: 0.0013, lipFullness: 1.04 },
  },
  '201': {
    gender: 'male', role: 'doctor', skin: '#a87450', lips: '#875044', eyes: '#2a1810',
    hair: '#1d1917', hairStyle: 'sidePart', greyTemples: true, beard: true, glasses: true,
    top: 'shirt', topColor: '#3d434c', trousers: '#20242c', pose: 'attentive',
    face: { width: 1.03, jaw: 1.1, chin: 1.1, cheek: 0.85, nose: 1.08, brow: 1.15,
      eyeSpacing: 1.055, eyeTilt: -0.0004, lipFullness: 0.93 },
  },
  '202': {
    gender: 'male', role: 'doctor', skin: '#b67d4e', lips: '#935546', eyes: '#4a2413',
    hair: '#15110f', hairStyle: 'fade', top: 'scrubs', topColor: '#1f3560',
    trousers: '#1f3560', pose: 'relaxed',
    face: { width: 0.99, jaw: 1.05, chin: 1.25, cheek: 1.25, nose: 0.96, brow: 1.1,
      eyeSpacing: 0.98, eyeTilt: 0.0016, lipFullness: 1.05 },
  },
  '203': {
    gender: 'female', role: 'doctor', skin: '#ae7d57', lips: '#8f4c4a', eyes: '#4a4322',
    hair: '#1a1413', hairStyle: 'ponytail', glasses: true, top: 'blouse', topColor: '#5b4a68',
    trousers: '#2a2833', pose: 'relaxed',
    face: { width: 0.97, jaw: 0.93, chin: 1, cheek: 1.2, nose: 0.92, brow: 0.45,
      eyeSpacing: 1.015, eyeTilt: 0.002, lipFullness: 0.95 },
  },
  '301': {
    gender: 'male', role: 'doctor', skin: '#b57d52', lips: '#8f5446', eyes: '#382214',
    hair: '#181311', hairStyle: 'sidePart', glasses: true, top: 'shirtTie', topColor: '#b7dec2',
    tieColor: '#14532d', trousers: '#272c34', pose: 'open',
    face: { width: 1.01, jaw: 1.02, chin: 1.05, cheek: 1.05, nose: 0.98, brow: 0.95,
      eyeSpacing: 0.975, eyeTilt: 0.0003, lipFullness: 0.89 },
  },
  '302': {
    gender: 'female', role: 'doctor', skin: '#be8a63', lips: '#9e5350', eyes: '#3e2918',
    hair: '#15100f', hairStyle: 'lowBun', glasses: true, top: 'blouse', topColor: '#0e7490',
    trousers: '#1e293b', pose: 'attentive',
    face: { width: 0.96, jaw: 0.9, chin: 0.9, cheek: 1.15, nose: 0.87, brow: 0.4,
      eyeSpacing: 0.99, eyeTilt: 0.0007, lipFullness: 1.08 },
  },
  '303': {
    gender: 'male', role: 'doctor', skin: '#b8825a', lips: '#8f5246', eyes: '#2e1d13',
    hair: '#161210', hairStyle: 'sidePart', glasses: true, top: 'shirtTie', topColor: '#c7d2fe',
    tieColor: '#3730a3', trousers: '#1e2433', pose: 'attentive',
    face: { width: 0.99, jaw: 0.96, chin: 1.02, cheek: 1.05, nose: 0.95, brow: 0.85,
      eyeSpacing: 1.0, eyeTilt: 0.0005, lipFullness: 0.94 },
  },
  reception: {
    gender: 'female', role: 'receptionist', skin: '#c8946d', lips: '#b05a57', eyes: '#352014',
    hair: '#191210', hairStyle: 'highBun', top: 'blouse', topColor: '#f3f5f6',
    trousers: '#12494b', pose: 'open',
    face: { width: 0.96, jaw: 0.91, chin: 0.85, cheek: 1.1, nose: 0.85, brow: 0.35,
      eyeSpacing: 1.03, eyeTilt: 0.0017, lipFullness: 1.14 },
  },
};

/** Arm angles in radians for each side: [shoulder pitch, outward tilt, elbow bend, inward turn]. */
export type ArmPose = readonly [number, number, number, number];

export const REST_POSES: Record<RestPose, { left: ArmPose; right: ArmPose }> = {
  attentive: { left: [-0.1, 0.17, 1.2, 0.4], right: [-0.12, 0.17, 1.28, 0.4] },
  relaxed: { left: [0.02, 0.17, 0.32, 0.2], right: [-0.1, 0.18, 1.15, 0.45] },
  open: { left: [-0.08, 0.18, 1.1, 0.3], right: [0.02, 0.17, 0.38, 0.2] },
};

const NURSE_SKINS = ['#c99570', '#b57d52', '#c08a64', '#ae7d57', '#c8946d', '#be8a63', '#b9825c', '#d09b74'] as const;
const NURSE_HAIRS: readonly HairStyle[] = ['lowBun', 'ponytail', 'highBun', 'layered'];

/** Female nurse using the exact sculpted female doctor body, dressed in a pink T-shirt and pink pants. */
export function makeNurseLook(index: number): CharacterLook {
  return {
    gender: 'female',
    role: 'nurse',
    skin: NURSE_SKINS[index % NURSE_SKINS.length],
    lips: '#a85a5e',
    eyes: index % 2 === 0 ? '#3b2416' : '#5e3d21',
    hair: index % 3 === 0 ? '#1b1411' : '#120e0d',
    hairStyle: NURSE_HAIRS[index % NURSE_HAIRS.length],
    top: 'scrubs',
    topColor: '#ec6fa3',
    trousers: '#e25c93',
    pose: 'relaxed',
    face: {
      width: 0.96,
      jaw: 0.9,
      chin: 0.9,
      cheek: 1.08,
      nose: 0.85,
      brow: 0.4,
      eyeSpacing: 1.01,
      eyeTilt: 0.0018,
      lipFullness: 1.06,
    },
  };
}

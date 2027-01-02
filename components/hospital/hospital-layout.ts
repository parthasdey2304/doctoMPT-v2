/**
 * Single source of truth for the hospital floorplan.
 * Units are meters. +Z is south (street side), -Z north, -X west, +X east.
 * The 3D scene, player collision, NPC routing and the 2D minimap all read from here.
 */
import { HOSPITAL_DOCTORS, type HospitalDoctor } from './doctors-config';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type ColliderKind = 'wall' | 'wood' | 'glass' | 'furniture' | 'bound';

export interface Collider extends Rect {
  id: string;
  kind: ColliderKind;
  /** Rendered height. Collision is 2D, so this only matters to the scene builders. */
  height: number;
  /** Which floor owns this collider (0 = Ground, 1 = First, 2 = Second). Defaults to 0. */
  floor?: 0 | 1 | 2;
}

export const EYE_HEIGHT = 1.65;
export const PLAYER_RADIUS = 0.3;
export const LOBBY_CEILING = 4.8;
export const WING_CEILING = 3.4;
export const FIRST_FLOOR_Y = 3.65;
export const FIRST_FLOOR_SLAB = FIRST_FLOOR_Y - WING_CEILING;
export const FIRST_FLOOR_CEILING = FIRST_FLOOR_Y + WING_CEILING;
export const SECOND_FLOOR_Y = FIRST_FLOOR_Y * 2;
export const SECOND_FLOOR_CEILING = SECOND_FLOOR_Y + WING_CEILING;

/** Second staircase climbing West (-X) from First Floor (x=-6.5, Y=3.65) to Second Floor (x=-13.0, Y=7.30).
 * Positioned along the north (right when looking west) wall so the south/left side stays wide open (2.9m) for Pharmacy #2 access. */
export const STAIRCASE_2F = {
  startX: -6.5,
  endX: -13.0,
  minZ: -13.9,
  maxZ: -11.3,
  width: 2.6,
  steps: 18,
} as const;

export function onStair2FFootprint(p: Vec2): boolean {
  return (
    p.x <= STAIRCASE_2F.startX + 0.08 &&
    p.x >= STAIRCASE_2F.endX - 0.08 &&
    p.z >= STAIRCASE_2F.minZ &&
    p.z <= STAIRCASE_2F.maxZ
  );
}

export function stair2FElevationAt(p: Vec2): number {
  const t = (STAIRCASE_2F.startX - p.x) / (STAIRCASE_2F.startX - STAIRCASE_2F.endX);
  return FIRST_FLOOR_Y + Math.max(0, Math.min(1, t)) * FIRST_FLOOR_Y;
}

/** Central grand staircase climbing North (-Z) from Ground Floor (Y=0) to First Floor (Y=3.65). */
export const STAIRCASE = {
  minX: -2.0,
  maxX: 2.0,
  startZ: -2.5,
  endZ: -9.0,
  width: 4.0,
  steps: 18,
  railHalf: 2.1,
} as const;

export const STAIRWELL: Rect = {
  minX: -STAIRCASE.railHalf,
  maxX: STAIRCASE.railHalf,
  minZ: STAIRCASE.endZ,
  maxZ: STAIRCASE.startZ + 0.1,
};

/** Returns true if `(x, z)` is horizontally on the staircase ramp footprint. */
export function onStairFootprint(p: Vec2): boolean {
  return (
    p.x >= STAIRCASE.minX &&
    p.x <= STAIRCASE.maxX &&
    p.z <= STAIRCASE.startZ + 0.08 &&
    p.z >= STAIRCASE.endZ - 0.08
  );
}

/** Smooth floor elevation along the staircase ramp (`0` at startZ to `FIRST_FLOOR_Y` at endZ). */
export function stairElevationAt(p: Vec2): number {
  const t = (STAIRCASE.startZ - p.z) / (STAIRCASE.startZ - STAIRCASE.endZ);
  return Math.max(0, Math.min(1, t)) * FIRST_FLOOR_Y;
}

export const PLAZA: Rect = { minX: -16, maxX: 16, minZ: 15.2, maxZ: 28 };
export const LOBBY: Rect = { minX: -15, maxX: 15, minZ: 2, maxZ: 15 };
export const CORRIDOR: Rect = { minX: -6, maxX: 6, minZ: -14, maxZ: 2 };

export const FACADE_Z = 15;
export const ENTRANCE = {
  z: FACADE_Z,
  halfWidth: 2.4,
  height: 3.0,
  headerMinY: 3.05,
  headerMaxY: 3.55,
  /** Leaves hang on the lobby side of the fixed glazing so they can slide past it. */
  leafZ: 14.86,
  sensorRange: 3.6,
} as const;

export const CAMERA_START = {
  position: { x: 0, y: EYE_HEIGHT, z: 22.8 },
  target: { x: 0, y: 1.6, z: 8 },
} as const;

export const CAMERA_ARRIVAL = {
  position: { x: 0, y: EYE_HEIGHT, z: 10.1 },
  target: { x: 0, y: 1.5, z: 6.2 },
} as const;

export const RECEPTION = {
  center: { x: 0, z: 7.2 },
  width: 5.2,
  depth: 1.3,
  height: 1.05,
  receptionist: { x: 0, z: 6.2 },
  accentWall: { minX: -3.4, maxX: 3.4, minZ: 4.05, maxZ: 4.35 } satisfies Rect,
} as const;

/* ------------------------------------------------------------------ Rooms */

export const ROOM_DOOR_WIDTH = 1.4;
export const ROOM_GLASS_X = 6.5;
export const ROOM_BACK_X = 14.5;

export interface HospitalRoom {
  code: HospitalDoctor['roomCode'];
  doctor: HospitalDoctor;
  /** 0 = Ground Floor, 1 = First Floor. */
  floor: 0 | 1 | 2;
  /** Floor slab Y elevation in world meters. */
  floorY: number;
  /** -1 for the west wing, +1 for the east wing. */
  side: -1 | 1;
  /** X direction the door faces (towards the corridor). */
  facing: -1 | 1;
  bounds: Rect;
  center: Vec2;
  door: Vec2;
  desk: Vec2;
  doctorSpot: Vec2;
  /** The doctor's own chair, positioned behind the desk. */
  officeChair: Vec2;
  /** True when the doctor sits behind the desk by default (standing doctors use a tablet/clipboard). */
  doctorSeated: boolean;
  chairs: Vec2[];
  couch: Vec2;
  /** Medical supply cupboard placed beside the exam bed, front facing the bed. */
  cupboard: { x: number; z: number; rotY: number };
}

export interface ExamScenario {
  title: string;
  detail: string;
}

export const EXAM_SCENARIOS: Record<HospitalDoctor['roomCode'], ExamScenario> = {
  '101': { title: 'Skin / General Exam', detail: 'Evaluating rash & scratch behind closed privacy curtains (draped exam gown).' },
  '102': { title: 'Pediatric Checkup', detail: 'Chest & throat examination on exam bed behind privacy curtains.' },
  '103': { title: 'Private Gynecology Exam', detail: 'Confidential clinical examination behind fully closed privacy curtains (draped).' },
  '201': { title: 'Cardiology Auscultation', detail: 'Heart sound & blood-pressure check on exam bed behind closed curtains (draped).' },
  '202': { title: 'Orthopedic Mobility Exam', detail: 'Joint swelling, scratch & range-of-motion check on exam bed behind closed curtains.' },
  '203': { title: 'Neurology Reflex Exam', detail: 'Sensory & limb reflex examination behind closed privacy curtains.' },
  '301': { title: 'Nutrition Vitals Check', detail: 'Body composition & vitals assessment behind closed privacy curtains.' },
  '302': { title: 'Private Urology Exam', detail: 'Confidential clinical examination behind fully closed privacy curtains (draped).' },
  '303': { title: 'Mental Health Consult', detail: 'Confidential psychiatry & mental wellness conversation behind closed privacy curtains.' },
};

/** 6 doctors sit at their desk by default (including Room 302 Urology); 3 stand with a clipboard/tablet. */
const SEATED_ROOMS = new Set<HospitalDoctor['roomCode']>(['101', '103', '201', '301', '302', '303']);

const ROOM_Z_RANGES: Record<string, readonly [number, number]> = {
  '1': [-2.0, 2.8],
  '2': [-7.6, -2.8],
  '3': [-13.2, -8.4],
};

function makeRoom(doctor: HospitalDoctor): HospitalRoom {
  const isFirst = doctor.floor === 1;
  const side: -1 | 1 = isFirst
    ? doctor.roomCode === '302'
      ? 1
      : -1
    : doctor.roomCode.startsWith('1')
      ? -1
      : 1;
  const facing: -1 | 1 = side === -1 ? 1 : -1;
  // First-floor: 301 Nutrition (west, middle) & 302 Urology (east, middle) + 303 Psychiatry (west, south beside 301).
  const [minZ, maxZ] = isFirst
    ? doctor.roomCode === '303'
      ? ROOM_Z_RANGES['1']
      : ROOM_Z_RANGES['2']
    : ROOM_Z_RANGES[doctor.roomCode[2]];
  const z = (minZ + maxZ) / 2;
  const deskX = side * 10.5 + facing * 0.4;
  const doctorSeated = SEATED_ROOMS.has(doctor.roomCode);
  const doctorSpot = doctor.roomCode === '302'
    ? { x: deskX - facing * 0.80, z: z - 0.26 }
    : { x: deskX - facing * 0.72, z };
  // Left side when facing the bed from inside the room: +Z (south) in west wing, -Z (north) in east wing.
  const cupboard = {
    x: side * 13.55,
    z: side === -1 ? maxZ - 0.22 : minZ + 0.22,
    rotY: side === -1 ? Math.PI : 0,
  };
  return {
    code: doctor.roomCode,
    doctor,
    floor: doctor.floor,
    floorY: doctor.floor === 1 ? FIRST_FLOOR_Y : 0,
    side,
    facing,
    bounds: {
      minX: side === -1 ? -ROOM_BACK_X : ROOM_GLASS_X,
      maxX: side === -1 ? -ROOM_GLASS_X : ROOM_BACK_X,
      minZ,
      maxZ,
    },
    center: { x: side * 10.5, z },
    door: { x: side * ROOM_GLASS_X, z },
    desk: { x: deskX, z },
    doctorSpot,
    officeChair: doctorSeated
      ? doctorSpot
      : { x: deskX - facing * 1.15, z: z + 0.78 },
    doctorSeated,
    chairs: [
      { x: deskX + facing * 1.15, z: z - 0.5 },
      { x: deskX + facing * 1.15, z: z + 0.5 },
      // Extra consultation chair on the north side, pulled closer to the seated Urologist (Room 302)
      ...(doctor.roomCode === '302' ? [{ x: deskX - facing * 1.0, z: z - 1.15 }] : []),
    ],
    couch: { x: side * 13.95, z },
    cupboard,
  };
}

export const ROOMS: readonly HospitalRoom[] = HOSPITAL_DOCTORS.map(makeRoom);

export function doctorChairYaw(room: HospitalRoom): number {
  const sideChair = room.code === '302' ? room.chairs[2] : undefined;
  return sideChair
    ? Math.atan2(sideChair.x - room.doctorSpot.x, sideChair.z - room.doctorSpot.z)
    : (room.facing * Math.PI) / 2;
}
export const GROUND_ROOMS: readonly HospitalRoom[] = ROOMS.filter((r) => r.floor === 0);
export const FIRST_FLOOR_ROOMS: readonly HospitalRoom[] = ROOMS.filter((r) => r.floor === 1);

/* -------------------------------------------------------------- Furniture */

export type FurnitureType = 'sofa' | 'armchair' | 'table' | 'plant' | 'planterBed';

export interface FurnitureItem extends Vec2 {
  type: FurnitureType;
  /** Rotation about Y; at 0 the item faces +Z. */
  rotY: number;
  /** World-space footprint after rotation. */
  sizeX: number;
  sizeZ: number;
}

export const LOUNGE_RUGS: readonly Rect[] = [
  { minX: -11.9, maxX: -8.4, minZ: 8.9, maxZ: 13.6 },
  { minX: 8.4, maxX: 11.9, minZ: 8.9, maxZ: 13.6 },
];

function loungeSide(s: -1 | 1): FurnitureItem[] {
  return [
    { type: 'sofa', x: s * 11.05, z: 11.25, rotY: (-s * Math.PI) / 2, sizeX: 0.85, sizeZ: 2.1 },
    { type: 'armchair', x: s * 9.7, z: 9.45, rotY: 0, sizeX: 0.85, sizeZ: 0.85 },
    { type: 'armchair', x: s * 9.7, z: 13.05, rotY: Math.PI, sizeX: 0.85, sizeZ: 0.85 },
    { type: 'table', x: s * 9.6, z: 11.25, rotY: 0, sizeX: 0.65, sizeZ: 1.15 },
    { type: 'plant', x: s * 11.4, z: 9.3, rotY: 0, sizeX: 0.55, sizeZ: 0.55 },
    { type: 'plant', x: s * 8.75, z: 8.35, rotY: 1, sizeX: 0.55, sizeZ: 0.55 },
    { type: 'plant', x: s * 6.4, z: 14.0, rotY: 2, sizeX: 0.55, sizeZ: 0.55 },
    { type: 'plant', x: s * 14.2, z: 3.8, rotY: 3, sizeX: 0.55, sizeZ: 0.55 },
    { type: 'planterBed', x: s * 7.4, z: 17.7, rotY: 0, sizeX: 5.4, sizeZ: 2.4 },
  ];
}

export const FURNITURE: readonly FurnitureItem[] = [
  ...loungeSide(-1),
  ...loungeSide(1),
  // Wide 4.2 m waiting sofa under the Ground Floor north-end window (between Room 103 & Room 203)
  { type: 'sofa', x: -1.05, z: -13.45, rotY: 0, sizeX: 2.1, sizeZ: 0.85 },
  { type: 'sofa', x: 1.05, z: -13.45, rotY: 0, sizeX: 2.1, sizeZ: 0.85 },
];

/** Waiting-area sofas & plants on the First Floor gallery (west sofa moved to north landing so 1F→2F stairs stay wide open!). */
export const FIRST_FLOOR_FURNITURE: readonly FurnitureItem[] = [
  { type: 'sofa', x: -2.2, z: -13.45, rotY: 0, sizeX: 2.1, sizeZ: 0.85 },
  { type: 'sofa', x: 5.92, z: 0.25, rotY: -Math.PI / 2, sizeX: 0.85, sizeZ: 2.1 },
  { type: 'plant', x: -3.75, z: -13.45, rotY: 1, sizeX: 0.55, sizeZ: 0.55 },
  { type: 'plant', x: 5.85, z: 1.95, rotY: 2, sizeX: 0.55, sizeZ: 0.55 },
];

/* ----------------------------------------------------------- Seat spots */

/** The side consultation chair in Room 302 has a raised seat and a footrest. */
export const UROLOGY_SIDE_CHAIR_RISE = 0.12;

export interface SeatSpot {
  cushionTop?: number;
  id: string;
  kind: 'sofa' | 'armchair' | 'chair' | 'bed';
  label: string;
  floor: 0 | 1 | 2;
  floorY: number;
  roomCode?: HospitalDoctor['roomCode'];
  /** Camera position (eye level when seated/lying). */
  eye: { x: number; y: number; z: number };
  /** Initial look target when seated/lying. */
  lookAt: { x: number; y: number; z: number };
  /** Where the player stands up cleanly. */
  standPos: Vec2;
  /** Proximity trigger center. */
  anchor: Vec2;
}

function buildSeatSpots(): SeatSpot[] {
  const spots: SeatSpot[] = [];
  for (const s of [-1, 1] as const) {
    const tag = s === -1 ? 'w' : 'e';
    const lookCenter = { x: s * 8.2, y: 1.15, z: 11.25 };
    for (const [key, dz] of [['n', -0.6], ['m', 0], ['s', 0.6]] as const) {
      spots.push({
        id: `lobby-sofa-${tag}-${key}`,
        kind: 'sofa',
        label: 'Sit on Sofa',
        floor: 0,
        floorY: 0,
        eye: { x: s * 10.96, y: 1.12, z: 11.25 + dz },
        lookAt: lookCenter,
        standPos: { x: s * 10.05, z: 11.25 + dz },
        anchor: { x: s * 10.5, z: 11.25 + dz },
      });
    }
    spots.push(
      {
        id: `lobby-arm-${tag}-n`,
        kind: 'armchair',
        label: 'Sit on Sofa Chair',
        floor: 0,
        floorY: 0,
        eye: { x: s * 9.7, y: 1.12, z: 9.54 },
        lookAt: { x: s * 9.7, y: 1.15, z: 12.2 },
        standPos: { x: s * 9.7, z: 10.35 },
        anchor: { x: s * 9.7, z: 9.95 },
      },
      {
        id: `lobby-arm-${tag}-s`,
        kind: 'armchair',
        label: 'Sit on Sofa Chair',
        floor: 0,
        floorY: 0,
        eye: { x: s * 9.7, y: 1.12, z: 12.96 },
        lookAt: { x: s * 9.7, y: 1.15, z: 10.2 },
        standPos: { x: s * 9.7, z: 12.15 },
        anchor: { x: s * 9.7, z: 12.55 },
      },
    );
    // First-floor waiting sofas: west moved to north landing (facing +Z south), east south of Urology.
    for (const [key, dz] of [['n', -0.6], ['m', 0], ['s', 0.6]] as const) {
      spots.push({
        id: `1f-sofa-${tag}-${key}`,
        kind: 'sofa',
        label: 'Sit on Sofa',
        floor: 1,
        floorY: FIRST_FLOOR_Y,
        eye: s === 1
          ? { x: 5.83, y: FIRST_FLOOR_Y + 1.12, z: 0.25 + dz }
          : { x: -2.2 + dz, y: FIRST_FLOOR_Y + 1.12, z: -13.28 },
        lookAt: s === 1
          ? { x: 0, y: FIRST_FLOOR_Y + 1.2, z: 0.25 + dz }
          : { x: -2.2 + dz, y: FIRST_FLOOR_Y + 1.2, z: -8.0 },
        standPos: s === 1
          ? { x: 4.95, z: 0.25 + dz }
          : { x: -2.2 + dz, z: -12.45 },
        anchor: s === 1
          ? { x: 5.38, z: 0.25 + dz }
          : { x: -2.2 + dz, z: -12.88 },
      });
    }
  }
  // Ground-floor wide north-end window sofa (6 seat spots facing +Z south)
  for (const [idx, sx] of ([-1.65, -1.05, -0.45, 0.45, 1.05, 1.65] as const).entries()) {
    spots.push({
      id: `north-sofa-${idx}`,
      kind: 'sofa',
      label: 'Sit on Sofa',
      floor: 0,
      floorY: 0,
      eye: { x: sx, y: 1.12, z: -13.28 },
      lookAt: { x: sx, y: 1.18, z: -8.0 },
      standPos: { x: sx, z: -12.45 },
      anchor: { x: sx, z: -12.88 },
    });
  }
  for (const room of ROOMS) {
    room.chairs.forEach((chair, idx) => {
      const isExtraSideChair = room.code === '302' && idx === 2;
      const seatedDoctorEyeY = room.doctorSeated ? 1.18 : 1.38;
      const rise = isExtraSideChair ? UROLOGY_SIDE_CHAIR_RISE : 0;
      spots.push({
        id: `room-${room.code}-chair-${idx}`,
        kind: 'chair',
        label: 'Sit on Chair',
        floor: room.floor,
        floorY: room.floorY,
        roomCode: room.code,
        cushionTop: 0.50 + rise,
        eye: {
          x: isExtraSideChair ? chair.x : chair.x - room.facing * 0.04,
          y: room.floorY + 1.14 + rise,
          z: chair.z,
        },
        lookAt: { x: room.doctorSpot.x, y: room.floorY + seatedDoctorEyeY, z: room.doctorSpot.z },
        standPos: isExtraSideChair
          ? { x: chair.x + 0.65, z: chair.z - 0.15 }
          : { x: chair.x + room.facing * 0.72, z: chair.z },
        anchor: { x: chair.x, z: chair.z },
      });
    });
    if (room.code === '103') {
      // Room 103 Gynecology: player sits reclined in the modern exam chair (headrest on LEFT/+Z side)
      spots.push({
        id: 'room-103-bed',
        kind: 'bed',
        label: 'Sit in Exam Chair',
        floor: room.floor,
        floorY: room.floorY,
        roomCode: room.code,
        // Positioned cleanly above & forward of the reclined collar/chest so the camera never clips inside the torso.
        eye: { x: -13.45, y: room.floorY + 1.52, z: -9.94 },
        lookAt: { x: -13.45, y: room.floorY + 1.02, z: -10.9 },
        standPos: { x: -12.55, z: -10.35 },
        anchor: { x: -12.68, z: -10.35 },
      });
    } else {
      spots.push({
        id: `room-${room.code}-bed`,
        kind: 'bed',
        label: 'Lie on Exam Bed',
        floor: room.floor,
        floorY: room.floorY,
        roomCode: room.code,
        eye: { x: room.couch.x, y: room.floorY + 1.06, z: room.couch.z - 0.55 },
        // Tilt slightly downward along the exam bed so the player immediately sees their own clothed body & legs.
        lookAt: { x: room.couch.x, y: room.floorY + 0.84, z: room.couch.z + 0.65 },
        standPos: { x: room.couch.x + room.facing * 0.95, z: room.couch.z + (room.side === -1 ? -0.95 : 0.95) },
        anchor: { x: room.couch.x + room.facing * 0.65, z: room.couch.z },
      });
    }
  }
  return spots;
}

export const SEAT_SPOTS: readonly SeatSpot[] = buildSeatSpots();

/* -------------------------------------------------------------- Colliders */

function rect(
  id: string,
  kind: ColliderKind,
  x1: number,
  x2: number,
  minZ: number,
  maxZ: number,
  height: number,
  floor: 0 | 1 | 2 = 0,
): Collider {
  return { id, kind, minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minZ, maxZ, height, floor };
}

function around(id: string, p: Vec2, sizeX: number, sizeZ: number, height: number, floor: 0 | 1 | 2 = 0): Collider {
  return rect(id, 'furniture', p.x - sizeX / 2, p.x + sizeX / 2, p.z - sizeZ / 2, p.z + sizeZ / 2, height, floor);
}

const GLASS_HALF = 0.06;

function wingWalls(s: -1 | 1): Collider[] {
  const tag = s === -1 ? 'west' : 'east';
  const front = s * (ROOM_GLASS_X - GLASS_HALF);
  const back = s * ROOM_BACK_X;
  return [
    rect(`${tag}-lobby-outer`, 'wall', s * 14.9, s * 15.1, 3.0, 14.94, LOBBY_CEILING),
    rect(`${tag}-wing-outer`, 'wall', back, s * 15.1, -14.3, 2.8, WING_CEILING),
    rect(`${tag}-wing-south`, 'wall', front, s * 15.1, 2.8, 3.0, LOBBY_CEILING),
    rect(`${tag}-partition-1`, 'wall', front, back, -2.8, -2.0, WING_CEILING),
    rect(`${tag}-partition-2`, 'wall', front, back, -8.4, -7.6, WING_CEILING),
    rect(`${tag}-wing-north`, 'wall', front, back, -14.3, -13.2, WING_CEILING),
    rect(`${tag}-facade-pier`, 'wall', s * 15, s * 16, 14.8, 15.2, LOBBY_CEILING),
    rect(`${tag}-facade-glass`, 'glass', s * ENTRANCE.halfWidth, s * 15, 14.94, 15.06, LOBBY_CEILING),
    rect(`${tag}-plaza-bound`, 'bound', s * 16, s * 16.4, 15, 28.4, 0),
  ];
}

function roomGlass(room: HospitalRoom): Collider[] {
  const x1 = room.door.x - GLASS_HALF;
  const x2 = room.door.x + GLASS_HALF;
  const half = ROOM_DOOR_WIDTH / 2;
  return [
    rect(`${room.code}-glass-n`, 'glass', x1, x2, room.bounds.minZ, room.door.z - half, WING_CEILING, room.floor),
    rect(`${room.code}-glass-s`, 'glass', x1, x2, room.door.z + half, room.bounds.maxZ, WING_CEILING, room.floor),
  ];
}

export const WALL_COLLIDERS: readonly Collider[] = [
  ...wingWalls(-1),
  ...wingWalls(1),
  rect('north-end', 'wall', -ROOM_GLASS_X, ROOM_GLASS_X, -14.3, -14.1, WING_CEILING),
  { id: 'reception-accent', kind: 'wood', height: LOBBY_CEILING, floor: 0, ...RECEPTION.accentWall },
  rect('plaza-south-bound', 'bound', -16.4, 16.4, 28, 28.4, 0),
  ...GROUND_ROOMS.flatMap(roomGlass),
];

// Open-riser floating staircase: block only the LEFT/RIGHT side edges of the low south section
// (where treads sit below 1.9 m headroom) so players can't walk sideways onto the steps.
// The front bottom entrance (z = -2.5) and tall north underside (z = -9.0..-5.88) stay wide open.
const STAIR_HEAD_CLEAR_Z =
  STAIRCASE.startZ - (1.9 / FIRST_FLOOR_Y) * (STAIRCASE.startZ - STAIRCASE.endZ);

const STAIR_SIDE_COLLIDERS: readonly Collider[] = [
  rect('stair-low-side-w', 'glass', -STAIRCASE.railHalf - 0.08, -STAIRCASE.railHalf + 0.04, STAIR_HEAD_CLEAR_Z, STAIRCASE.startZ, 1.9, 0),
  rect('stair-low-side-e', 'glass', STAIRCASE.railHalf - 0.04, STAIRCASE.railHalf + 0.08, STAIR_HEAD_CLEAR_Z, STAIRCASE.startZ, 1.9, 0),
];

export const FURNITURE_COLLIDERS: readonly Collider[] = [
  rect('reception-desk', 'furniture', -2.6, 2.6, 6.55, 7.85, RECEPTION.height),
  rect('reception-return-w', 'furniture', -3.2, -2.6, 4.35, 7.2, RECEPTION.height),
  rect('reception-return-e', 'furniture', 2.6, 3.2, 4.35, 7.2, RECEPTION.height),
  ...FURNITURE.map((f, i) => around(`${f.type}-${i}`, f, f.sizeX, f.sizeZ, 0.8)),
  ...GROUND_ROOMS.flatMap((r) => [
    around(`${r.code}-desk`, r.desk, 0.8, 1.9, 0.76),
    around(`${r.code}-doctor`, r.doctorSpot, 0.5, 0.6, 1.7),
    ...(r.doctorSeated ? [] : [around(`${r.code}-office-chair`, r.officeChair, 0.6, 0.6, 1.1)]),
    around(`${r.code}-couch`, r.code === '103' ? { x: -13.45, z: -10.35 } : r.couch, r.code === '103' ? 0.9 : 0.75, r.code === '103' ? 1.35 : 1.95, 0.7),
    ...(r.code === '103' ? [around('103-trolley', { x: -12.58, z: -11.06 }, 0.6, 0.44, 0.88)] : []),
    around(`${r.code}-cupboard`, r.cupboard, 1.08, 0.42, 1.95),
    ...r.chairs.map((c, i) => around(`${r.code}-chair-${i}`, c, 0.5, 0.5, 0.85)),
  ]),
];

export const STATIC_COLLIDERS: readonly Collider[] = [
  ...WALL_COLLIDERS,
  ...FURNITURE_COLLIDERS,
  ...STAIR_SIDE_COLLIDERS,
];

export const PHARMACY_BOUNDS: Rect = {
  minX: ROOM_GLASS_X,
  maxX: ROOM_BACK_X,
  minZ: -13.2,
  maxZ: -8.4,
};

export const PHARMACY_FURNITURE_COLLIDERS: readonly Collider[] = [
  rect('pharmacy-rack-n', 'furniture', 8.0, 13.2, -13.1, -12.54, 2.05, 1),
  rect('pharmacy-rack-s', 'furniture', 8.0, 13.2, -9.06, -8.5, 2.05, 1),
  rect('pharmacy-rack-e', 'furniture', 13.78, 14.32, -12.6, -9.0, 2.05, 1),
  rect('pharmacy-island', 'furniture', 8.9, 11.1, -11.16, -10.44, 1.0, 1),
  rect('pharmacy-counter', 'furniture', 12.1, 13.1, -11.8, -9.8, 1.05, 1),
];

function firstFloorWingWalls(s: -1 | 1): Collider[] {
  const tag = s === -1 ? '1f-west' : '1f-east';
  const front = s * (ROOM_GLASS_X - GLASS_HALF);
  const back = s * ROOM_BACK_X;
  if (s === -1) {
    // West wing holds 301 Nutrition ([-7.6, -2.8]) and 303 Psychiatry ([-2.0, 2.8]); north bay opens onto the 1F->2F staircase!
    return [
      rect(`${tag}-outer`, 'wall', back, s * 15.1, -7.8, 3.0, WING_CEILING, 1),
      rect(`${tag}-north`, 'wall', front, back, -8.0, -7.6, WING_CEILING, 1),
      rect(`${tag}-partition-1`, 'wall', front, back, -2.8, -2.0, WING_CEILING, 1),
      rect(`${tag}-south`, 'wall', front, back, 2.8, 3.0, WING_CEILING, 1),
      rect(`${tag}-stair-north-trim`, 'wall', front, s * (ROOM_GLASS_X + 0.14), -14.3, STAIRCASE_2F.minZ, WING_CEILING, 1),
      rect(`${tag}-stair-south-trim`, 'wall', front, s * (ROOM_GLASS_X + 0.14), STAIRCASE_2F.maxZ, -7.6, WING_CEILING, 1),
    ];
  }
  return [
    rect(`${tag}-outer`, 'wall', back, s * 15.1, -13.4, -2.6, WING_CEILING, 1),
    rect(`${tag}-pharmacy-north`, 'wall', front, back, -14.3, -13.2, WING_CEILING, 1),
    rect(`${tag}-north`, 'wall', front, back, -8.4, -7.6, WING_CEILING, 1),
    rect(`${tag}-south`, 'wall', front, back, -2.8, -2.4, WING_CEILING, 1),
    // Glass flanks framing the open walk-in Medicine Store entrance at z = -10.8
    rect('pharmacy-glass-n', 'glass', front, s * (ROOM_GLASS_X + 0.06), -13.2, -12.2, WING_CEILING, 1),
    rect('pharmacy-glass-s', 'glass', front, s * (ROOM_GLASS_X + 0.06), -9.4, -8.4, WING_CEILING, 1),
    // Close gallery side span south of Room 302
    rect(`${tag}-gallery-s`, 'wall', front, s * (ROOM_GLASS_X + 0.14), -2.8, 3.0, WING_CEILING, 1),
  ];
}

export const FIRST_FLOOR_WALL_COLLIDERS: readonly Collider[] = [
  ...firstFloorWingWalls(-1),
  ...firstFloorWingWalls(1),
  rect('1f-north-end', 'wall', -ROOM_GLASS_X, ROOM_GLASS_X, -14.3, -14.1, WING_CEILING, 1),
  // Balcony balustrade overlooking the double-height lobby
  rect('1f-lobby-rail', 'glass', -ROOM_GLASS_X, ROOM_GLASS_X, 2.74, 2.9, 1.15, 1),
  // Stairwell glass balustrades (north top edge at Z=-9.0 stays wide open for stair access!)
  rect('1f-stair-rail-w', 'glass', -STAIRCASE.railHalf - 0.08, -STAIRCASE.railHalf + 0.04, STAIRCASE.endZ, STAIRCASE.startZ + 0.1, 1.15, 1),
  rect('1f-stair-rail-e', 'glass', STAIRCASE.railHalf - 0.04, STAIRCASE.railHalf + 0.08, STAIRCASE.endZ, STAIRCASE.startZ + 0.1, 1.15, 1),
  rect('1f-stair-rail-s', 'glass', -STAIRCASE.railHalf, STAIRCASE.railHalf, STAIRCASE.startZ, STAIRCASE.startZ + 0.12, 1.15, 1),
  ...FIRST_FLOOR_ROOMS.flatMap(roomGlass),
];

export const FIRST_FLOOR_FURNITURE_COLLIDERS: readonly Collider[] = [
  ...FIRST_FLOOR_FURNITURE.map((f, i) => around(`1f-${f.type}-${i}`, f, f.sizeX, f.sizeZ, 0.85, 1)),
  ...PHARMACY_FURNITURE_COLLIDERS,
  ...FIRST_FLOOR_ROOMS.flatMap((r) => [
  around(`${r.code}-desk`, r.desk, 0.8, 1.9, 0.76, 1),
  around(`${r.code}-doctor`, r.doctorSpot, 0.5, 0.6, 1.7, 1),
  ...(r.doctorSeated ? [] : [around(`${r.code}-office-chair`, r.officeChair, 0.6, 0.6, 1.1, 1)]),
  around(`${r.code}-couch`, r.couch, 0.75, 1.95, 0.7, 1),
  around(`${r.code}-cupboard`, r.cupboard, 1.08, 0.42, 1.95, 1),
  ...r.chairs.map((c, i) => around(`${r.code}-chair-${i}`, c, 0.5, 0.5, 0.85, 1)),
])];

export const FIRST_FLOOR_COLLIDERS: readonly Collider[] = [
  ...FIRST_FLOOR_WALL_COLLIDERS,
  ...FIRST_FLOOR_FURNITURE_COLLIDERS,
];

/** Active colliders on the 1F -> 2F staircase ramp. */
export const STAIR_2F_RAMP_COLLIDERS: readonly Collider[] = [
  rect('2f-ramp-rail-n', 'glass', STAIRCASE_2F.endX - 0.3, STAIRCASE_2F.startX + 0.3, STAIRCASE_2F.minZ - 0.1, STAIRCASE_2F.minZ + 0.04, 1.15, 1),
  rect('2f-ramp-rail-s', 'glass', STAIRCASE_2F.endX - 0.3, STAIRCASE_2F.startX + 0.3, STAIRCASE_2F.maxZ - 0.04, STAIRCASE_2F.maxZ + 0.1, 1.15, 1),
];

export const SECOND_FLOOR_PHARMACY_COLLIDERS: readonly Collider[] = PHARMACY_FURNITURE_COLLIDERS.map((c) => ({
  ...c,
  id: `2f-${c.id}`,
  floor: 2,
}));

export const SECOND_FLOOR_WALL_COLLIDERS: readonly Collider[] = [
  // Gallery perimeter walls
  rect('2f-north-end', 'wall', -ROOM_GLASS_X, ROOM_GLASS_X, -14.3, -14.1, WING_CEILING, 2),
  rect('2f-south-rail', 'glass', -ROOM_GLASS_X, ROOM_GLASS_X, 2.74, 2.9, 1.15, 2),
  rect('2f-west-outer', 'wall', -ROOM_BACK_X - 0.2, -ROOM_BACK_X, -14.3, -7.6, WING_CEILING, 2),
  rect('2f-west-north', 'wall', -ROOM_BACK_X, -ROOM_GLASS_X, -14.3, STAIRCASE_2F.minZ, WING_CEILING, 2),
  rect('2f-west-south', 'wall', -ROOM_BACK_X, -ROOM_GLASS_X, -8.4, -7.6, WING_CEILING, 2),
  rect('2f-west-gallery-s', 'wall', -ROOM_GLASS_X - 0.14, -ROOM_GLASS_X, -7.6, 3.0, WING_CEILING, 2),
  // Stairwell glass rails around opening from 1F (north, south, and east drop-off edge; wide open south/left walkway!)
  rect('2f-stair-rail-n', 'glass', STAIRCASE_2F.endX, STAIRCASE_2F.startX, STAIRCASE_2F.minZ - 0.08, STAIRCASE_2F.minZ + 0.04, 1.15, 2),
  rect('2f-stair-rail-s', 'glass', STAIRCASE_2F.endX, STAIRCASE_2F.startX, STAIRCASE_2F.maxZ - 0.04, STAIRCASE_2F.maxZ + 0.08, 1.15, 2),
  rect('2f-stair-rail-e', 'glass', STAIRCASE_2F.startX - 0.06, STAIRCASE_2F.startX + 0.06, STAIRCASE_2F.minZ, STAIRCASE_2F.maxZ, 1.15, 2),
  // East side Pharmacy #2 walls (exact same position as Pharmacy #1!)
  rect('2f-east-outer', 'wall', ROOM_BACK_X, ROOM_BACK_X + 0.6, -13.4, -8.2, WING_CEILING, 2),
  rect('2f-pharmacy-north', 'wall', ROOM_GLASS_X - GLASS_HALF, ROOM_BACK_X, -14.3, -13.2, WING_CEILING, 2),
  rect('2f-pharmacy-south', 'wall', ROOM_GLASS_X - GLASS_HALF, ROOM_BACK_X, -8.4, -7.6, WING_CEILING, 2),
  rect('2f-east-gallery-s', 'wall', ROOM_GLASS_X - GLASS_HALF, ROOM_GLASS_X + 0.14, -7.6, 3.0, WING_CEILING, 2),
  rect('2f-pharmacy-glass-n', 'glass', ROOM_GLASS_X - GLASS_HALF, ROOM_GLASS_X + 0.06, -13.2, -12.2, WING_CEILING, 2),
  rect('2f-pharmacy-glass-s', 'glass', ROOM_GLASS_X - GLASS_HALF, ROOM_GLASS_X + 0.06, -9.4, -8.4, WING_CEILING, 2),
];

export const SECOND_FLOOR_COLLIDERS: readonly Collider[] = [
  ...SECOND_FLOOR_WALL_COLLIDERS,
  ...SECOND_FLOOR_PHARMACY_COLLIDERS,
];

/** Active colliders for the staircase ramp itself so walking up/down never snags slab edges. */
export const STAIR_RAMP_COLLIDERS: readonly Collider[] = [
  rect('ramp-rail-w', 'glass', -STAIRCASE.railHalf - 0.08, -STAIRCASE.railHalf + 0.04, STAIRCASE.endZ - 0.3, STAIRCASE.startZ + 0.3, 1.15),
  rect('ramp-rail-e', 'glass', STAIRCASE.railHalf - 0.04, STAIRCASE.railHalf + 0.08, STAIRCASE.endZ - 0.3, STAIRCASE.startZ + 0.3, 1.15),
];

/** Blocks the entrance only while the leaves are too closed to walk through. */
export const ENTRANCE_DOOR_COLLIDER: Collider = rect(
  'entrance-leaves', 'glass', -ENTRANCE.halfWidth, ENTRANCE.halfWidth, 14.8, 14.92, ENTRANCE.height, 0,
);

export function roomDoorCollider(room: HospitalRoom): Collider {
  const half = ROOM_DOOR_WIDTH / 2;
  const { x, z } = room.door;
  return rect(`${room.code}-leaf`, 'glass', x - GLASS_HALF, x + GLASS_HALF, z - half, z + half, 2.4, room.floor);
}

/* ---------------------------------------------------------- Trigger zones */

export interface TriggerZone extends Rect {
  id: string;
  kind: 'plaza' | 'lobby' | 'reception' | 'corridor' | 'stairs' | 'room';
  floor: 0 | 1 | 2;
  label: string;
  detail: string;
  accent: string;
}

export const RECEPTION_ZONE: TriggerZone = {
  id: 'reception',
  kind: 'reception',
  floor: 0,
  label: 'Reception',
  detail: 'Information & admitting',
  accent: '#0d9488',
  minX: -3.4, maxX: 3.4, minZ: 7.85, maxZ: 10.6,
};

export const ROOM_ZONES: readonly TriggerZone[] = ROOMS.map((r) => ({
  id: r.code,
  kind: 'room',
  floor: r.floor,
  label: `Room ${r.code} · ${r.doctor.department}${r.floor === 1 ? ' (1F)' : ''}`,
  detail: r.doctor.name,
  accent: r.doctor.accent,
  ...r.bounds,
}));

/** Ordered most specific first; `zoneAt` filters by floor elevation first so 1F and G never collide. */
export const TRIGGER_ZONES: readonly TriggerZone[] = [
  RECEPTION_ZONE,
  ...ROOM_ZONES,
  {
    id: 'stairs', kind: 'stairs', floor: 0, label: 'Staircase', detail: 'Ground Floor ↔ First Floor (301 · 302 · 303)',
    accent: '#0f766e', ...STAIRWELL,
  },
  {
    id: '2f-pharmacy', kind: 'room', floor: 2, label: 'Medicine Store #2 · Pharmacy (2F)', detail: 'Indian Pharmacist · Prescription Pickup',
    accent: '#15803d', ...PHARMACY_BOUNDS,
  },
  {
    id: '2f-corridor', kind: 'corridor', floor: 2, label: 'Second Floor Gallery', detail: 'Medicine Store #2 (Pharmacy) · Stairs ↓ 1F',
    accent: '#15803d', minX: -6.5, maxX: 6.5, minZ: -14.2, maxZ: 2.8,
  },
  {
    id: 'pharmacy', kind: 'room', floor: 1, label: 'Medicine Store #1 · Pharmacy (1F)', detail: 'Intern Pharmacist · Prescription Pickup',
    accent: '#16a34a', ...PHARMACY_BOUNDS,
  },
  {
    id: '1f-corridor', kind: 'corridor', floor: 1, label: 'First Floor Gallery', detail: '301 Nutrition · 303 Psychiatry · 302 Urology · Pharmacy',
    accent: '#16a34a', minX: -6.5, maxX: 6.5, minZ: -14.2, maxZ: 2.8,
  },
  {
    id: 'corridor', kind: 'corridor', floor: 0, label: 'Specialist Corridor', detail: '101–103 west · 201–203 east · Stairs ↑ 1F',
    accent: '#0284c7', minX: -6.5, maxX: 6.5, minZ: -14.2, maxZ: 2.8,
  },
  {
    id: 'lobby', kind: 'lobby', floor: 0, label: 'Main Lobby', detail: 'Reception is straight ahead',
    accent: '#0d9488', minX: -15, maxX: 15, minZ: 2.8, maxZ: 15,
  },
  {
    id: 'plaza', kind: 'plaza', floor: 0, label: 'DoctoMPT Medical Center', detail: 'Reception · Main Entrance',
    accent: '#0d9488', minX: -16, maxX: 16, minZ: 15, maxZ: 28,
  },
];

export function contains(r: Rect, p: Vec2): boolean {
  return p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;
}

export function zoneAt(p: Vec2, floorY = 0): TriggerZone | null {
  if (onStairFootprint(p) && floorY > 0.2 && floorY < FIRST_FLOOR_Y - 0.2) {
    return TRIGGER_ZONES.find((z) => z.id === 'stairs') ?? null;
  }
  const activeFloor: 0 | 1 | 2 =
    floorY >= SECOND_FLOOR_Y - FIRST_FLOOR_Y * 0.45
      ? 2
      : floorY >= FIRST_FLOOR_Y * 0.55
      ? 1
      : 0;
  return TRIGGER_ZONES.find((zone) => zone.floor === activeFloor && contains(zone, p)) ?? null;
}

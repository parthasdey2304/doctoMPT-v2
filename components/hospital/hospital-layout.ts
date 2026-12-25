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
}

export const EYE_HEIGHT = 1.65;
export const PLAYER_RADIUS = 0.3;
export const LOBBY_CEILING = 4.8;
export const WING_CEILING = 3.4;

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
  /** -1 for the west wing, +1 for the east wing. */
  side: -1 | 1;
  /** X direction the door faces (towards the corridor). */
  facing: -1 | 1;
  bounds: Rect;
  center: Vec2;
  door: Vec2;
  desk: Vec2;
  doctorSpot: Vec2;
  /** The doctor's own chair, pushed back beside them while they stand. */
  officeChair: Vec2;
  chairs: Vec2[];
  couch: Vec2;
}

const ROOM_Z_RANGES: Record<string, readonly [number, number]> = {
  '1': [-2.0, 2.8],
  '2': [-7.6, -2.8],
  '3': [-13.2, -8.4],
};

function makeRoom(doctor: HospitalDoctor): HospitalRoom {
  const side = doctor.roomCode.startsWith('1') ? -1 : 1;
  const facing = side === -1 ? 1 : -1;
  const [minZ, maxZ] = ROOM_Z_RANGES[doctor.roomCode[2]];
  const z = (minZ + maxZ) / 2;
  const deskX = side * 10.5 + facing * 0.4;
  return {
    code: doctor.roomCode,
    doctor,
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
    doctorSpot: { x: deskX - facing * 0.8, z },
    officeChair: { x: deskX - facing * 1.35, z: z + 0.8 },
    chairs: [
      { x: deskX + facing * 1.15, z: z - 0.5 },
      { x: deskX + facing * 1.15, z: z + 0.5 },
    ],
    couch: { x: side * 13.95, z },
  };
}

export const ROOMS: readonly HospitalRoom[] = HOSPITAL_DOCTORS.map(makeRoom);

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

export const FURNITURE: readonly FurnitureItem[] = [...loungeSide(-1), ...loungeSide(1)];

/* -------------------------------------------------------------- Colliders */

function rect(
  id: string,
  kind: ColliderKind,
  x1: number,
  x2: number,
  minZ: number,
  maxZ: number,
  height: number,
): Collider {
  return { id, kind, minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minZ, maxZ, height };
}

function around(id: string, p: Vec2, sizeX: number, sizeZ: number, height: number): Collider {
  return rect(id, 'furniture', p.x - sizeX / 2, p.x + sizeX / 2, p.z - sizeZ / 2, p.z + sizeZ / 2, height);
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
    rect(`${room.code}-glass-n`, 'glass', x1, x2, room.bounds.minZ, room.door.z - half, WING_CEILING),
    rect(`${room.code}-glass-s`, 'glass', x1, x2, room.door.z + half, room.bounds.maxZ, WING_CEILING),
  ];
}

export const WALL_COLLIDERS: readonly Collider[] = [
  ...wingWalls(-1),
  ...wingWalls(1),
  rect('north-end', 'wall', -ROOM_GLASS_X, ROOM_GLASS_X, -14.3, -14.1, WING_CEILING),
  { id: 'reception-accent', kind: 'wood', height: LOBBY_CEILING, ...RECEPTION.accentWall },
  rect('plaza-south-bound', 'bound', -16.4, 16.4, 28, 28.4, 0),
  ...ROOMS.flatMap(roomGlass),
];

export const FURNITURE_COLLIDERS: readonly Collider[] = [
  rect('reception-desk', 'furniture', -2.6, 2.6, 6.55, 7.85, RECEPTION.height),
  rect('reception-return-w', 'furniture', -3.2, -2.6, 4.35, 7.2, RECEPTION.height),
  rect('reception-return-e', 'furniture', 2.6, 3.2, 4.35, 7.2, RECEPTION.height),
  ...FURNITURE.map((f, i) => around(`${f.type}-${i}`, f, f.sizeX, f.sizeZ, 0.8)),
  ...ROOMS.flatMap((r) => [
    around(`${r.code}-desk`, r.desk, 0.8, 1.9, 0.76),
    around(`${r.code}-doctor`, r.doctorSpot, 0.5, 0.6, 1.7),
    around(`${r.code}-office-chair`, r.officeChair, 0.6, 0.6, 1.1),
    around(`${r.code}-couch`, r.couch, 0.75, 1.95, 0.7),
    ...r.chairs.map((c, i) => around(`${r.code}-chair-${i}`, c, 0.5, 0.5, 0.85)),
  ]),
];

export const STATIC_COLLIDERS: readonly Collider[] = [...WALL_COLLIDERS, ...FURNITURE_COLLIDERS];

/** Blocks the entrance only while the leaves are too closed to walk through. */
export const ENTRANCE_DOOR_COLLIDER: Collider = rect(
  'entrance-leaves', 'glass', -ENTRANCE.halfWidth, ENTRANCE.halfWidth, 14.8, 14.92, ENTRANCE.height,
);

export function roomDoorCollider(room: HospitalRoom): Collider {
  const half = ROOM_DOOR_WIDTH / 2;
  const { x, z } = room.door;
  return rect(`${room.code}-leaf`, 'glass', x - GLASS_HALF, x + GLASS_HALF, z - half, z + half, 2.4);
}

/* ---------------------------------------------------------- Trigger zones */

export interface TriggerZone extends Rect {
  id: string;
  kind: 'plaza' | 'lobby' | 'reception' | 'corridor' | 'room';
  label: string;
  detail: string;
  accent: string;
}

export const RECEPTION_ZONE: TriggerZone = {
  id: 'reception',
  kind: 'reception',
  label: 'Reception',
  detail: 'Information & admitting',
  accent: '#0d9488',
  minX: -3.4, maxX: 3.4, minZ: 7.85, maxZ: 10.6,
};

export const ROOM_ZONES: readonly TriggerZone[] = ROOMS.map((r) => ({
  id: r.code,
  kind: 'room',
  label: `Room ${r.code} · ${r.doctor.department}`,
  detail: r.doctor.name,
  accent: r.doctor.accent,
  ...r.bounds,
}));

/** Ordered most specific first; `zoneAt` returns the first hit. */
export const TRIGGER_ZONES: readonly TriggerZone[] = [
  RECEPTION_ZONE,
  ...ROOM_ZONES,
  {
    id: 'corridor', kind: 'corridor', label: 'Specialist Corridor', detail: 'Rooms 101–103 west, 201–203 east',
    accent: '#0284c7', minX: -6.5, maxX: 6.5, minZ: -14.2, maxZ: 2.8,
  },
  {
    id: 'lobby', kind: 'lobby', label: 'Main Lobby', detail: 'Reception is straight ahead',
    accent: '#0d9488', minX: -15, maxX: 15, minZ: 2.8, maxZ: 15,
  },
  {
    id: 'plaza', kind: 'plaza', label: 'Entry Plaza', detail: 'Main entrance',
    accent: '#64748b', minX: -16, maxX: 16, minZ: 15, maxZ: 28,
  },
];

export function contains(r: Rect, p: Vec2): boolean {
  return p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;
}

export function zoneAt(p: Vec2): TriggerZone | null {
  return TRIGGER_ZONES.find((zone) => contains(zone, p)) ?? null;
}

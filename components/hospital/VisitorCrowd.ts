import * as THREE from 'three';
import { BODY_SHAPES, SCULPT_HEIGHT } from './DoctorBodyProfiles';
import type { RoomCode } from './doctors-config';
import { buildPlasticMedicineBag } from './build-pharmacy';
import { EXAM_HOOKS, fitExamShorts, GYN_STATION, seatGynPatient, type ExamHook } from './gynecology-chair';
import type { RoomCurtain } from './RoomCurtain';
import {
  FIRST_FLOOR_FURNITURE, FIRST_FLOOR_Y, FURNITURE, ROOMS, SECOND_FLOOR_Y, STAIRCASE, STAIRCASE_2F,
  onStair2FFootprint, onStairFootprint, stair2FElevationAt, type HospitalRoom, type Vec2,
} from './hospital-layout';
import { canvasTexture, disposeScene } from './scene-kit';
import { VISITOR_BUILDS } from './visitor-builds';
import { VisitorBody, disposeVisitorTemplates, type VisitorColors, type VisitorGender } from './VisitorBodyRig';
import { WAYPOINTS, findRoute, type Waypoint } from './visitor-waypoints';

type BodyBuild = 'slim' | 'average' | 'chubby' | 'heavy';

const BUILD_SCALES: Record<BodyBuild, readonly [number, number]> = {
  slim: [0.9, 0.92],
  average: [1.0, 1.0],
  chubby: [1.13, 1.11],
  heavy: [1.24, 1.2],
};

interface Look extends VisitorColors {
  gender: VisitorGender;
  scale: number;
  build?: BodyBuild;
  /** Optional natural midsection/belly fullness (0 = flat, 0.04 = soft, 0.08 = rounded full belly). */
  belly?: number;
  /** True for children: uses flat-chested straight child body and forward seat clearance. */
  isChild?: boolean;
}

const LOOKS: Look[] = [
  // 0: male entering (tall, heavy build — ZERO belly sphere)
  { gender: 'male', skin: 0x462819, hair: 0x120d0a, top: 0x3f6f9f, bottom: 0x2c3340, shoe: 0x2a211c, scale: 1.06, build: 'heavy', belly: 0 },
  // 1: female exiting (petite, slim, very fair skin)
  { gender: 'female', skin: 0xf2d3bf, hair: 0x3a2216, top: 0xb5475f, bottom: 0xcfc4b4, shoe: 0x6b4a3a, scale: 0.92, build: 'slim', belly: 0 },
  // 2: mom walking toward Pediatrics 102 (average, light peach / Kashmiri skin tone)
  { gender: 'female', skin: 0xe6bea3, hair: 0x2b1a13, top: 0x2f8f83, bottom: 0x23303d, shoe: 0xd8d3ca, scale: 0.99, build: 'average', belly: 0 },
  // 3: boy walking with mom toward Pediatrics 102 (flat child body, light wheatish)
  { gender: 'male', skin: 0xd8a888, hair: 0x201714, top: 0x38bdf8, bottom: 0x1e3a8a, shoe: 0xf8fafc, scale: 0.62, build: 'slim', isChild: true },
  // 4: male walking upstairs to 1F Urology (tall, chubby build, rich deep brown / South Indian tone)
  { gender: 'male', skin: 0x683e26, hair: 0x140e0c, top: 0xd98e3f, bottom: 0x7a3f55, shoe: 0x2b2326, scale: 1.04, build: 'chubby', belly: 0 },
  // 5: female descending from 1F (short, slim, fair ivory skin)
  { gender: 'female', skin: 0xefd0ba, hair: 0x4b2e1f, top: 0x8a6fb0, bottom: 0x2e2b3a, shoe: 0x4a4450, scale: 0.94, build: 'slim', belly: 0 },
  // 6: lobby sofa mom (average-tall, chubby, medium brown / wheatish)
  { gender: 'female', skin: 0xaf7750, hair: 0x1c1412, top: 0xe8c474, bottom: 0x9b4f6e, shoe: 0x3b2d2a, scale: 1.01, build: 'chubby', belly: 0 },
  // 7: lobby sofa girl sitting beside her mom (flat child body, warm brown)
  { gender: 'female', skin: 0x8e5938, hair: 0x241915, top: 0xfb7185, bottom: 0x334155, shoe: 0xf1f5f9, scale: 0.59, build: 'average', isChild: true },
  // 8: lobby sofa female (petite, slim, ebony / deep dark skin)
  { gender: 'female', skin: 0x3a2013, hair: 0x120d0a, top: 0x627ea8, bottom: 0x262d3a, shoe: 0x222024, scale: 0.91, build: 'slim', belly: 0 },
  // 9: lobby armchair male (shorter, heavy build, fair-warm skin — ZERO belly sphere)
  { gender: 'male', skin: 0xdfa989, hair: 0x5d5a58, top: 0xe9e4d8, bottom: 0x4c4a48, shoe: 0x3b2a20, scale: 0.94, build: 'heavy', belly: 0 },
  // 10: Room 101 General Medicine — female patient (tall, average, deep South Indian brown)
  { gender: 'female', skin: 0x7a4c32, hair: 0x140e0c, top: 0x4b8e6b, bottom: 0x2e2d34, shoe: 0x2c282a, scale: 1.03, build: 'average', belly: 0 },
  // 11: Room 102 Pediatrics — mom (average, chubby, light Kashmiri peach tone)
  { gender: 'female', skin: 0xecc7ae, hair: 0x2d1e17, top: 0x9d4edd, bottom: 0x2b2d42, shoe: 0x4a4450, scale: 0.97, build: 'chubby', belly: 0 },
  // 12: Room 102 Pediatrics — daughter seated beside mom (flat child body, light fair)
  { gender: 'female', skin: 0xe6bea3, hair: 0x231712, top: 0xfbbf24, bottom: 0x1e40af, shoe: 0xf8fafc, scale: 0.58, build: 'average', isChild: true },
  // 13: Room 103 Gynecology — pregnant female patient (seamless vertex-sculpted shirt drape)
  { gender: 'female', skin: 0x8e5938, hair: 0x15100e, top: 0xe07a5f, bottom: 0x3d405b, shoe: 0x2b2326, scale: 0.95, build: 'chubby', belly: 0.068 },
  // 14: Room 201 Cardiology — female patient (average-tall, heavy, rich dark ebony skin)
  { gender: 'female', skin: 0x543220, hair: 0x120d0a, top: 0x2a9d8f, bottom: 0x264653, shoe: 0x222024, scale: 1.02, build: 'heavy', belly: 0 },
  // 15: Room 202 Orthopedics — male patient on exam bed (average, slim, fair ivory skin)
  { gender: 'male', skin: 0xf0cfba, hair: 0x3b271c, top: 0xe76f51, bottom: 0x2e3642, shoe: 0x25211f, scale: 0.99, build: 'slim', belly: 0 },
  // 16: Room 203 Neurology — female patient (petite, chubby, golden wheatish skin)
  { gender: 'female', skin: 0xc8926b, hair: 0x2b1a13, top: 0x5c6bc0, bottom: 0x23272f, shoe: 0x3b2d2a, scale: 0.92, build: 'chubby', belly: 0 },
  // 17: Room 301 Nutrition (1F) — male patient (tall, chubby, deep brown skin — ZERO belly sphere)
  { gender: 'male', skin: 0x683e26, hair: 0x120e0c, top: 0x7a8b5a, bottom: 0x5a4a3c, shoe: 0xc9c5bd, scale: 1.07, build: 'chubby', belly: 0 },
  // 18: expectant woman routed to Gynecology Room 103 (seamless vertex-sculpted shirt drape)
  { gender: 'female', skin: 0xdca88a, hair: 0x1a1412, top: 0xd9779b, bottom: 0x30343d, shoe: 0x1c1b1d, scale: 0.96, build: 'chubby', belly: 0.062 },
  // 19: dad accompanying mom & daughter inside Room 102 Pediatrics (tall, average, medium brown)
  { gender: 'male', skin: 0xb9825c, hair: 0x1a1412, top: 0x334155, bottom: 0x475569, shoe: 0x292524, scale: 1.04, build: 'average', belly: 0 },
];

/** Cushion top elevation matching `furniture.ts` (sofa: 0.48 m, consultation visitor chair: 0.50 m). */
const SOFA_TOP_Y = 0.48;
const CHAIR_TOP_Y = 0.5;
/** Smooth transition duration between standing and seated poses (seconds). */
const SIT_TRANSITION_S = 0.65;

interface LoungeSeat {
  id: string;
  kind: 'lounge' | 'doctor';
  loungeNode: string;
  roomCode?: RoomCode;
  floor: 0 | 1 | 2;
  floorY: number;
  seatTopY: number;
  /** Hip center on the cushion. */
  seat: Vec2;
  /** Outward facing angle (radians, 0 = +Z). */
  heading: number;
  /** Clear point right in front of the cushion. */
  approach: Vec2;
  /** Clear bypass point connecting cleanly back to `loungeNode` (coffee table / glass doorway). */
  bypass: Vec2;
  /** Optional doorway point for exiting consultation rooms cleanly outside the sliding glass leaf. */
  exitNode?: Vec2;
  occupant: Visitor | null;
}

function makeSeats(): LoungeSeat[] {
  const seats: LoungeSeat[] = [];
  for (const s of [-1, 1] as const) {
    const node = s === -1 ? 'lounge-w' : 'lounge-e';
    const sofaHeading = (-s * Math.PI) / 2;
    const sofaX = s * 10.96;
    const approachX = s * 10.22;
    seats.push(
      {
        id: `${node}-sofa-n`, kind: 'lounge', loungeNode: node, floor: 0, floorY: 0, seatTopY: SOFA_TOP_Y,
        seat: { x: sofaX - s * 0.08, z: 10.65 }, heading: sofaHeading,
        approach: { x: approachX, z: 10.65 }, bypass: { x: approachX, z: 10.18 }, occupant: null,
      },
      {
        id: `${node}-sofa-m`, kind: 'lounge', loungeNode: node, floor: 0, floorY: 0, seatTopY: SOFA_TOP_Y,
        seat: { x: sofaX - s * 0.08, z: 11.25 }, heading: sofaHeading,
        approach: { x: approachX, z: 11.25 }, bypass: { x: approachX, z: 10.18 }, occupant: null,
      },
      {
        id: `${node}-sofa-s`, kind: 'lounge', loungeNode: node, floor: 0, floorY: 0, seatTopY: SOFA_TOP_Y,
        seat: { x: sofaX - s * 0.08, z: 11.85 }, heading: sofaHeading,
        approach: { x: approachX, z: 11.85 }, bypass: { x: approachX, z: 12.32 }, occupant: null,
      },
      {
        id: `${node}-arm-n`, kind: 'lounge', loungeNode: node, floor: 0, floorY: 0, seatTopY: SOFA_TOP_Y,
        seat: { x: s * 9.7, z: 9.54 }, heading: 0,
        approach: { x: s * 9.7, z: 10.2 }, bypass: { x: s * 8.65, z: 10.3 }, occupant: null,
      },
      {
        id: `${node}-arm-s`, kind: 'lounge', loungeNode: node, floor: 0, floorY: 0, seatTopY: SOFA_TOP_Y,
        seat: { x: s * 9.7, z: 12.96 }, heading: Math.PI,
        approach: { x: s * 9.7, z: 12.3 }, bypass: { x: s * 8.65, z: 12.2 }, occupant: null,
      },
    );
    // First-floor waiting sofa seats: west moved to north landing (facing +Z south), east south of Urology.
    const upNode = s === -1 ? '1f-lounge-w' : '1f-lounge-e';
    const upHeading = s === -1 ? Math.PI / 2 : -Math.PI / 2;
    for (const [key, dz] of [['n', -0.6], ['m', 0], ['s', 0.6]] as const) {
      seats.push({
        id: `${upNode}-sofa-${key}`,
        kind: 'lounge',
        loungeNode: upNode,
        floor: 1,
        floorY: FIRST_FLOOR_Y,
        seatTopY: SOFA_TOP_Y,
        seat: s === 1 ? { x: 5.74, z: 0.25 + dz } : { x: -2.2 + dz, z: -13.28 },
        heading: s === 1 ? upHeading : 0,
        approach: s === 1 ? { x: 5.05, z: 0.25 + dz } : { x: -2.2 + dz, z: -12.45 },
        bypass: s === 1 ? { x: 4.85, z: 0.25 } : { x: -2.2 + dz, z: -12.1 },
        occupant: null,
      });
    }
  }
  // Ground-floor wide north-end window sofa (4 spaced seats facing +Z south)
  for (const [idx, sx] of ([-1.65, -0.55, 0.55, 1.65] as const).entries()) {
    seats.push({
      id: `north-sofa-${idx}`,
      kind: 'lounge',
      loungeNode: 'north-lounge',
      floor: 0,
      floorY: 0,
      seatTopY: SOFA_TOP_Y,
      seat: { x: sx, z: -13.28 },
      heading: 0,
      approach: { x: sx, z: -12.45 },
      bypass: { x: sx, z: -12.1 },
      occupant: null,
    });
  }
  // Patient chair seats inside EVERY specialist room (chairs[0]), plus chairs[1] in Pediatrics 102 for parent + child.
  for (const room of ROOMS) {
    const chairsToAdd = room.code === '102' ? [room.chairs[0], room.chairs[1]] : [room.chairs[0]];
    chairsToAdd.forEach((chair, idx) => {
      seats.push({
        id: idx === 0 ? `room-${room.code}-chair` : `room-${room.code}-chair-2`,
        kind: 'doctor',
        loungeNode: `door-${room.code}`,
        roomCode: room.code,
        floor: room.floor,
        floorY: room.floorY,
        seatTopY: CHAIR_TOP_Y,
        // Shift slightly forward off backrest so glutes never clip the chair back
        seat: { x: chair.x - room.facing * 0.04, z: chair.z },
        heading: (-room.facing * Math.PI) / 2,
        approach: { x: room.door.x - room.facing * 1.1, z: chair.z },
        bypass: { x: room.door.x - room.facing * 0.55, z: room.door.z },
        exitNode: { x: room.door.x + room.facing * 0.9, z: room.door.z },
        occupant: null,
      });
    });
  }
  return seats;
}

/**
 * Smooth floor elevation along the staircase that clears EVERY step nosing (zero sunken ankles!).
 * Each step i rises immediately at `startZ - i * stepDepth` to `(i + 1) * stepRise`, so adding
 * half-to-one step height smoothly rides cleanly on top of the outer step edges.
 */
function visitorStairY(z: number): number {
  const run = STAIRCASE.startZ - STAIRCASE.endZ;
  const t = Math.max(0, Math.min(1, (STAIRCASE.startZ - z) / run));
  if (t <= 0) return 0;
  if (t >= 1) return FIRST_FLOOR_Y;
  const stepBoost = 0.92 / STAIRCASE.steps;
  return Math.min(FIRST_FLOOR_Y, (t + stepBoost) * FIRST_FLOOR_Y);
}

/** Keeps a visitor strictly outside the solid staircase cheek walls by pushing along the nearest outward face. */
function keepOutsideStairBox(p: Vec2): void {
  const maxZ = STAIRCASE.startZ + 0.15;
  const minZ = STAIRCASE.endZ - 0.15;
  const halfW = 2.55;
  if (p.z < maxZ && p.z > minZ && Math.abs(p.x) < halfW) {
    const dSouth = maxZ - p.z;
    const dNorth = p.z - minZ;
    const dSide = halfW - Math.abs(p.x);
    if (dSouth <= dNorth && dSouth <= dSide) {
      p.z = maxZ;
    } else if (dNorth <= dSide) {
      p.z = minZ;
    } else {
      p.x = (p.x < 0 ? -1 : 1) * halfW;
    }
  }
}

/** Push walking visitors & accompanying kids cleanly outside all sofas, armchairs, and tables on their floor. */
function keepOutsideSofasAndChairs(p: Vec2, floor: 0 | 1 | 2): void {
  if (floor === 2) return;
  const items = floor === 1 ? FIRST_FLOOR_FURNITURE : FURNITURE;
  const margin = 0.28;
  for (let i = 0; i < items.length; i += 1) {
    const f = items[i];
    if (f.type !== 'sofa' && f.type !== 'armchair' && f.type !== 'table') continue;
    const minX = f.x - f.sizeX / 2 - margin;
    const maxX = f.x + f.sizeX / 2 + margin;
    const minZ = f.z - f.sizeZ / 2 - margin;
    const maxZ = f.z + f.sizeZ / 2 + margin;
    if (p.x <= minX || p.x >= maxX || p.z <= minZ || p.z >= maxZ) continue;
    const dL = p.x - minX;
    const dR = maxX - p.x;
    const dN = p.z - minZ;
    const dS = maxZ - p.z;
    const minD = Math.min(dL, dR, dN, dS);
    if (minD === dL) p.x = minX;
    else if (minD === dR) p.x = maxX;
    else if (minD === dN) p.z = minZ;
    else p.z = maxZ;
  }
}

/**
 * Keeps visitors (including accompanying kids & parents in `followParent`) strictly clear of
 * every doctor's desk (`desk.x ± 0.58`, `desk.z ± 1.14`) so nobody ever walks across a desk.
 */
function keepOutsideDesks(p: Vec2, floor: 0 | 1 | 2): void {
  if (floor === 2 || Math.abs(p.x) < 7.0) return;
  for (const room of ROOMS) {
    if (room.floor !== floor) continue;
    const minX = room.desk.x - 0.58;
    const maxX = room.desk.x + 0.58;
    const minZ = room.desk.z - 1.14;
    const maxZ = room.desk.z + 1.14;
    if (p.x <= minX || p.x >= maxX || p.z <= minZ || p.z >= maxZ) continue;
    const dMinX = p.x - minX;
    const dMaxX = maxX - p.x;
    const dMinZ = p.z - minZ;
    const dMaxZ = maxZ - p.z;
    const best = Math.min(dMinX, dMaxX, dMinZ, dMaxZ);
    if (best === dMinX) p.x = minX;
    else if (best === dMaxX) p.x = maxX;
    else if (best === dMinZ) p.z = minZ;
    else p.z = maxZ;
  }
}

type StartSpec =
  | { kind: 'walk'; node: string; goal: string; followIndex?: number }
  | { kind: 'sit'; seatId: string; sitFor: number; followIndex?: number }
  | { kind: 'exam'; roomCode: RoomCode; examFor: number };

/** Clear path walking around the non-cupboard end of the room desk to the front side of the exam bed. */
function roomBedPath(room: HospitalRoom): Vec2[] {
  if (room.code === '103') {
    // Stay north of the entire instrument tray until past the stool, then use
    // the wall aisle on the patient's left. Retrace this path on the way out.
    const { stand, change, trolley } = GYN_STATION;
    const clearZ = trolley.z - 1.2;
    return [
      { x: room.desk.x + room.facing * 1.9, z: clearZ },
      { x: change.x, z: clearZ },
      change,
      { x: stand.x, z: change.z + 0.49 },
      stand,
    ];
  }
  const clearZ = room.side === -1 ? room.center.z - 1.45 : room.center.z + 1.45;
  return [
    { x: room.desk.x + room.facing * 1.0, z: clearZ },
    { x: room.couch.x + room.facing * 1.15, z: clearZ },
    { x: room.couch.x + room.facing * 0.76, z: room.couch.z },
  ];
}

/**
 * 19 sculpted visitors (~2.5x chamber occupancy, female-majority, plus kids with parents!):
 * - 7 walking (incl. a mom + young boy walking together to Pediatrics 102, and stair traffic to 1F)
 * - 4 seated on lobby sofas/armchairs (incl. a young girl beside her mom)
 * - 8 patients across 7 of 8 doctor chambers (Rooms 101, 102 [mom + daughter], 103 [exam], 201, 202 [exam], 203, 301).
 */
const STARTS: readonly StartSpec[] = [
  { kind: 'walk', node: 'door-out-e', goal: 'recep-e' },
  { kind: 'walk', node: 'door-in-w', goal: 'out-w' },
  { kind: 'walk', node: 'recep-w', goal: 'lounge-e' },
  { kind: 'walk', node: 'recep-w', goal: 'lounge-e', followIndex: 2 },
  { kind: 'walk', node: 'stair-bot', goal: 'door-302' },
  { kind: 'walk', node: '1f-landing', goal: 'out-w' },
  { kind: 'sit', seatId: 'lounge-w-sofa-n', sitFor: 28 },
  // Sit right on the adjacent middle cushion directly beside Mom (never separated by an empty cushion!)
  { kind: 'sit', seatId: 'lounge-w-sofa-m', sitFor: 28, followIndex: 6 },
  { kind: 'sit', seatId: 'lounge-e-sofa-m', sitFor: 24 },
  { kind: 'sit', seatId: 'lounge-e-arm-n', sitFor: 30 },
  { kind: 'sit', seatId: 'room-101-chair', sitFor: 36 },
  { kind: 'sit', seatId: 'room-102-chair', sitFor: 42 },
  { kind: 'sit', seatId: 'room-102-chair-2', sitFor: 42, followIndex: 11 },
  { kind: 'exam', roomCode: '103', examFor: 50 },
  { kind: 'sit', seatId: 'room-201-chair', sitFor: 28 },
  { kind: 'exam', roomCode: '202', examFor: 45 },
  { kind: 'sit', seatId: 'room-203-chair', sitFor: 34 },
  { kind: 'sit', seatId: 'room-301-chair', sitFor: 32 },
  { kind: 'walk', node: 'pass-e', goal: 'lounge-e' },
  // Father accompanying mother & daughter inside Pediatrics 102 (snapped beside them right on spawn!)
  { kind: 'walk', node: 'door-102', goal: 'door-102', followIndex: 11 },
];

export const VISITOR_COUNT = STARTS.length;

type VisitorMode =
  | 'walking'
  | 'to-seat'
  | 'sitting-down'
  | 'seated'
  | 'standing-up'
  | 'leaving-seat'
  | 'to-bed'
  | 'getting-into-chair'
  | 'lying-exam'
  | 'getting-up-from-bed'
  | 'leaving-bed';

class Visitor implements Vec2 {
  x: number;
  z: number;
  y = 0;
  floor: 0 | 1 | 2 = 0;
  readonly root: THREE.Group;
  private readonly body: VisitorBody;
  private readonly gender: VisitorGender;
  private readonly isChild: boolean;
  private readonly isPregnant: boolean;
  private readonly skinColor: number;
  private gynTransfer?: ReturnType<typeof seatGynPatient>;
  private gynOutfit?: ReturnType<typeof fitExamShorts>;
  private urologyOutfit?: ReturnType<typeof fitExamShorts>;
  private changeTime = 0;
  private readonly shadow: THREE.Mesh;
  private readonly genderScale: number;
  private readonly totalScale: number;
  private readonly phase: number;
  private node: string;
  private route: Waypoint[] = [];
  private pause = 0;
  private heading = 0;
  private gait = Math.random() * 6;
  private stride = 0;
  private sit = 0;
  private mode: VisitorMode = 'walking';
  private seat: LoungeSeat | null = null;
  private seatPath: Vec2[] = [];
  private sitTimer = 0;
  private getUpProgress = 0;
  private examRoom: HospitalRoom | null = null;
  /** Which pharmacy counter (if any) this visitor is currently assigned to. */
  get activePharmacyTarget(): 'pharmacy-counter' | '2f-pharmacy-counter' | null {
    if (this.needsPharmacy && this.pharmacyTarget) return this.pharmacyTarget;
    if ((this.node === 'pharmacy-counter' || this.node === '2f-pharmacy-counter') && this.pause > 0) {
      return this.node;
    }
    return null;
  }

  /** True when this visitor is currently heading to or waiting inside either Pharmacy. */
  get isAtOrHeadingToPharmacy(): boolean {
    return this.activePharmacyTarget !== null;
  }

  /** True when inside either open Pharmacy doorway/store on 1F or 2F. */
  get isInsidePharmacyZone(): boolean {
    return (this.floor === 1 || this.floor === 2) && this.x >= 5.5 && this.z >= -12.8 && this.z <= -8.8;
  }

  /** True when walking along the 1F->2F staircase ramp. */
  get isOnStair2F(): boolean {
    return this.y > FIRST_FLOOR_Y + 0.08 && this.y < SECOND_FLOOR_Y - 0.08 && onStair2FFootprint(this);
  }

  /** Load-balanced assignment computed each tick by VisitorCrowd (max 1 per pharmacy). */
  setAssignedPharmacy(target: 'pharmacy-counter' | '2f-pharmacy-counter' | null): void {
    this.assignedPharmacy = target;
  }

  private wantsExam = false;
  private examDone = false;
  private needsPharmacy = false;
  private pharmacyTarget: 'pharmacy-counter' | '2f-pharmacy-counter' | null = null;
  private hasMedicineBag = false;
  private assignedPharmacy: 'pharmacy-counter' | '2f-pharmacy-counter' | null = null;
  private readonly medicineBag: THREE.Group;
  private readonly certMesh = new THREE.Group();
  private readonly forearmCast = new THREE.Group();
  private prescription?: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private readonly readingPose: { arm: THREE.Quaternion; forearm: THREE.Quaternion }[] = [];
  private sideX = 0;
  private sideZ = 0;
  private bestDist = Infinity;
  private stuckTime = 0;
  private elapsed = Math.random() * 20;
  private readonly speed = 1.0 + Math.random() * 0.28;
  /** Keep-right lane offset so opposite-direction walkers naturally pass side by side. */
  private readonly laneOffset: number;

  constructor(
    look: Look,
    start: StartSpec,
    seats: readonly LoungeSeat[],
    shadow: THREE.Mesh,
    index: number,
    private readonly scene: THREE.Object3D,
  ) {
    this.gender = look.gender;
    this.isChild = Boolean(look.isChild);
    this.isPregnant = look.gender === 'female' && !look.isChild && (look.belly ?? 0) > 0.04;
    this.skinColor = look.skin;
    this.genderScale = VISITOR_BUILDS[this.isChild ? 'male' : look.gender].height / SCULPT_HEIGHT;
    this.totalScale = look.scale;
    this.phase = index * 1.37;
    this.laneOffset = 0.24 + (index % 3) * 0.12;
    this.shadow = shadow;
    this.body = new VisitorBody(look.gender, look, this.isChild, look.belly ?? 0);
    this.root = this.body.root;
    this.root.add(shadow);
    const [bx, bz] = BUILD_SCALES[look.build ?? 'average'];
    this.root.scale.set(look.scale * bx, look.scale, look.scale * bz);

    this.certMesh.visible = false;
    this.body.forearms[0].add(this.certMesh);

    // Attach translucent plastic pharmacy carry bag cleanly to the right hand grip
    this.medicineBag = buildPlasticMedicineBag();
    const armTilt = VISITOR_BUILDS[this.gender].armTilt;
    const handScale = BODY_SHAPES[this.gender].handScale;
    const bagGrip = new THREE.Vector3(-0.01 * handScale, -0.262 - 0.08 * handScale, 0.015 * handScale)
      .applyAxisAngle(new THREE.Vector3(0, 0, 1), armTilt)
      .multiplyScalar(this.genderScale);
    this.medicineBag.position.copy(bagGrip);
    this.medicineBag.scale.setScalar(this.genderScale);
    this.medicineBag.visible = false;
    this.body.forearms[1].add(this.medicineBag);

    // Attach the white gauze/plaster forearm sleeve & subtle rash dots directly onto the patient's
    // actual forearm bone so nothing ever floats off the arm during bed exams.
    const castWrap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.041, 0.036, 0.135, 16),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.9 }),
    );
    castWrap.position.set(0, -0.135, 0);
    this.forearmCast.add(castWrap);
    const dotMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.72, transparent: true, opacity: 0.72 });
    const dotOffsets: readonly [number, number, number][] = [
      [0.01, -0.042, 0.037],
      [-0.012, -0.056, 0.036],
      [0.014, -0.068, 0.034],
      [-0.004, -0.034, 0.038],
    ];
    for (const [dx, dy, dz] of dotOffsets) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 6), dotMat);
      dot.scale.set(1.2, 1.0, 0.5);
      dot.position.set(dx, dy, dz);
      this.forearmCast.add(dot);
    }
    this.forearmCast.scale.setScalar(this.genderScale);
    this.forearmCast.visible = false;
    this.body.forearms[1].add(this.forearmCast);

    if (start.kind === 'exam') {
      const seat = seats.find((s) => s.roomCode === start.roomCode);
      const room = ROOMS.find((r) => r.code === start.roomCode);
      if (seat && room && !seat.occupant) {
        seat.occupant = this;
        this.seat = seat;
        this.examRoom = room;
        this.node = seat.loungeNode;
        if (room.code === '103') {
          this.x = GYN_STATION.chair.x;
          this.z = GYN_STATION.patientPelvis.z;
          this.y = room.floorY + GYN_STATION.seatTopY;
        } else {
          this.x = room.couch.x;
          this.z = room.couch.z + 0.8;
          this.y = room.floorY + 0.81;
        }
        this.floor = room.floor;
        this.sit = 0;
        this.mode = 'lying-exam';
        this.sitTimer = start.examFor;
        this.applyPose(0, 0, 0);
        return;
      }
    }

    if (start.kind === 'sit') {
      const seat = seats.find((s) => s.id === start.seatId);
      if (seat && !seat.occupant) {
        seat.occupant = this;
        this.seat = seat;
        this.node = seat.loungeNode;
        const shift = this.isChild ? (seat.kind === 'lounge' ? 0.1 : 0.08) : 0;
        this.x = seat.seat.x + Math.sin(seat.heading) * shift;
        this.z = seat.seat.z + Math.cos(seat.heading) * shift;
        this.y = seat.floorY;
        this.floor = seat.floor;
        this.heading = seat.heading;
        this.sit = 1;
        this.mode = 'seated';
        this.sitTimer = start.sitFor;
        this.applyPose(0, 0, seat.heading);
        return;
      }
    }

    const walkStart = start.kind === 'walk' ? start : { node: 'lounge-w', goal: 'out-w' };
    const origin = WAYPOINTS.get(walkStart.node) as Waypoint;
    this.node = walkStart.node;
    this.x = origin.x;
    this.z = origin.z;
    this.floor = origin.floor;
    this.y = origin.floor === 1 ? FIRST_FLOOR_Y : 0;
    this.route = findRoute(walkStart.node, walkStart.goal);
    const first = this.route[0];
    if (first) this.heading = Math.atan2(first.x - this.x, first.z - this.z);
  }

  get isSeatedOrTransitioning(): boolean {
    return (
      this.mode === 'sitting-down' ||
      this.mode === 'seated' ||
      this.mode === 'standing-up' ||
      this.mode === 'getting-into-chair' ||
      this.mode === 'lying-exam' ||
      this.mode === 'getting-up-from-bed'
    );
  }

  get seatedGynPatient() {
    return !this.isChild && this.mode === 'lying-exam' && this.examRoom?.code === '103' ? this.root : null;
  }

  get occupiedUrologyHook() {
    return this.urologyOutfit?.station?.name;
  }

  /** Only a settled adult patient behind a closed curtain uses the private exam pose. */
  syncExamPrivacy(curtains: ReadonlyMap<RoomCode, Pick<RoomCurtain, 'currentProgress'>>, playerHook?: ExamHook) {
    if (this.isChild) return;
    const room = this.mode === 'lying-exam' ? this.examRoom : null;
    const screened = room && (curtains.get(room.code)?.currentProgress ?? 0) >= 0.99;
    this.gynOutfit?.setExamPose(screened && room.code === '103' ? 'exam' : 'covered', false);
    // Room 302 uses a flat bed and lacks the chair's separate changing sequence.
    if (screened && room.code === '302') {
      if (!this.urologyOutfit) {
        const hook = EXAM_HOOKS.find(h => h.room === '302' && h.name !== playerHook?.name);
        if (!hook) return;
        this.urologyOutfit = fitExamShorts(this.body, this.skinColor, this.scene, room.floorY,
          this.gender, { ...hook, player: false });
        this.urologyOutfit.setExamPose('exam', false);
      }
    } else if (this.urologyOutfit) {
      this.urologyOutfit.restore();
      this.urologyOutfit = undefined;
    }
  }

  get activeExamRoom(): RoomCode | null {
    if (this.gynOutfit) return '103';
    return this.mode === 'lying-exam' && this.examRoom ? this.examRoom.code : null;
  }

  /** Room code if this visitor is actively consulting with the doctor (seated chat or bed exam). */
  get busyDoctorRoom(): RoomCode | null {
    if (this.gynOutfit) return '103';
    if (this.mode === 'lying-exam' || this.mode === 'getting-up-from-bed' || this.mode === 'to-bed') {
      return this.examRoom?.code ?? null;
    }
    if (this.mode === 'sitting-down' || this.mode === 'seated') {
      return this.seat?.kind === 'doctor' ? (this.seat.roomCode ?? null) : null;
    }
    return null;
  }

  /** True for non-child patients so doctors prioritize facing the parent/adult over a child. */
  get isAdultVisitor(): boolean {
    return !this.isChild;
  }

  /** World eye/face position of this visitor using the prior frame's updated skeleton matrix (zero forced recursion). */
  headWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    this.body.head.getWorldPosition(out);
    if (this.mode !== 'lying-exam') {
      out.y += 0.1 * this.totalScale * this.genderScale;
    }
    return out;
  }

  get occupiedSeatId(): string | null {
    return this.seat ? this.seat.id : null;
  }

  get isOnStairs(): boolean {
    return this.route[0]?.role === 'stair' || (this.y > 0.08 && this.y < FIRST_FLOOR_Y - 0.08);
  }

  /** True when entering/exiting a doctor chamber or lounge seat so the corridor wall clamp never traps them outside the open door. */
  get isPassingThroughDoor(): boolean {
    return (
      this.mode === 'to-seat' ||
      this.mode === 'leaving-seat' ||
      this.mode === 'to-bed' ||
      this.mode === 'leaving-bed'
    );
  }

  /** Immediately vacate a consultation chamber when Reception reserves it, while never yanking an active exam patient off the bed when the player walks in. */
  vacateIfRoom(roomCode: RoomCode, preserveActiveExam = false): void {
    if (this.examRoom?.code === roomCode || this.seat?.roomCode === roomCode) {
      // Never bypass the hanger while changing or returning from the chair.
      if (this.gynOutfit && this.mode !== 'lying-exam') {
        if (!preserveActiveExam && !this.examDone) this.sitTimer = Math.min(this.sitTimer, 3);
        return;
      }
      // If the player just walked in during an ongoing exam, let the patient finish on the bed
      // so the doctor stays at the bedside examining instead of abruptly abandoning them.
      if (preserveActiveExam && (this.mode === 'lying-exam' || this.mode === 'getting-up-from-bed' || this.mode === 'to-bed' || this.wantsExam)) {
        return;
      }
      if (this.mode === 'getting-up-from-bed') return;
      this.wantsExam = false;
      if (this.mode === 'lying-exam' && this.examRoom) {
        // Gracefully wrap up instead of popping straight off the bed in the player's face
        this.sitTimer = Math.min(this.sitTimer, 3);
        return;
      }
      if (this.mode === 'to-bed' && this.examRoom && this.seat) {
        this.changeTime = 0;
        const exitNode = this.seat.exitNode;
        const bypass = this.seat.bypass;
        const loungeNode = this.seat.loungeNode;
        const loungePoint = WAYPOINTS.get(loungeNode) as Waypoint;
        const path = roomBedPath(this.examRoom);
        const back = roomCode === '103' ? path.slice(0, path.length - this.seatPath.length).reverse() : path.reverse().slice(1);
        this.seatPath = exitNode
          ? [...back, bypass, exitNode, { x: loungePoint.x, z: loungePoint.z }]
          : [bypass, { x: loungePoint.x, z: loungePoint.z }];
        this.seat.occupant = null;
        this.seat = null;
        this.examRoom = null;
        this.node = loungeNode;
        this.mode = 'leaving-bed';
        return;
      }
      if (this.mode === 'seated' || this.mode === 'sitting-down') {
        this.mode = 'standing-up';
        this.sitTimer = 0;
      } else if (this.mode === 'to-seat') {
        const loungeNode = this.seat!.loungeNode;
        const bypass = this.seat!.bypass;
        const exitNode = this.seat!.exitNode;
        const alreadyInside = Math.abs(this.x) > 6.4;
        this.seat!.occupant = null;
        this.seat = null;
        this.examRoom = null;
        if (alreadyInside) {
          this.node = loungeNode;
          const back = roomCode === '103' && this.examDone ? this.seatPath.slice(0, -1) : [];
          this.seatPath = exitNode ? [...back, bypass, exitNode] : [bypass];
          this.mode = 'leaving-seat';
        } else {
          // Still outside the glass door: turn away cleanly without stepping inside
          this.mode = 'walking';
          this.route = findRoute(this.node, 'out-w');
        }
      }
      return;
    }
    const targetRoomId = `door-${roomCode}`;
    if (this.route.some((w) => w.id === targetRoomId)) {
      this.route = findRoute(this.node, 'out-w');
    }
  }

  /** Room code if this visitor is physically inside or heading into/out of a doctor's chamber. */
  get claimedRoom(): RoomCode | null {
    if (this.seat?.kind === 'doctor' && this.seat.roomCode) return this.seat.roomCode;
    if (this.examRoom) return this.examRoom.code;
    if (Math.abs(this.x) > 6.55) {
      for (const room of ROOMS) {
        if (
          room.floor === this.floor &&
          this.x >= room.bounds.minX &&
          this.x <= room.bounds.maxX &&
          this.z >= room.bounds.minZ &&
          this.z <= room.bounds.maxZ
        ) {
          return room.code;
        }
      }
    }
    return null;
  }

  /** Room 103 (Gynecology) is strictly for adult female patients only. */
  private canEnterRoom(code?: RoomCode): boolean {
    if (!code) return true;
    if (code === '103' && (this.gender !== 'female' || this.isChild)) return false;
    return true;
  }

  /** People visit lounges and ONLY completely empty, unblocked, eligible doctor chambers (never barging into occupied rooms!). */
  private planNext(
    seats: readonly LoungeSeat[],
    blockedRooms: ReadonlySet<RoomCode>,
    occupiedRooms: ReadonlySet<RoomCode>,
  ): void {
    const here = WAYPOINTS.get(this.node) as Waypoint;

    // Real hospital lifecycle: after receiving a doctor prescription, head straight to the assigned open Pharmacy (1F or 2F).
    if (this.needsPharmacy && this.pharmacyTarget && here.id !== this.pharmacyTarget) {
      const toPharm = findRoute(this.node, this.pharmacyTarget);
      if (toPharm.length > 0) {
        this.route = toPharm;
        return;
      }
    }
    // After picking up medicines at the Pharmacy, carry the plastic bag straight out of the hospital.
    if (this.hasMedicineBag && here.role !== 'outside') {
      const exitGoal = Math.random() < 0.5 ? 'out-w' : 'out-e';
      const toExit = findRoute(this.node, exitGoal);
      if (toExit.length > 0) {
        this.route = toExit;
        return;
      }
    }

    const isRoomFree = (code?: RoomCode) =>
      Boolean(code && this.canEnterRoom(code) && !blockedRooms.has(code) && !occupiedRooms.has(code));
    const freeSeats = seats.filter((s) => !s.occupant && (!s.roomCode || isRoomFree(s.roomCode)));

    // Actively send visitors ONLY to empty unblocked doctor chambers
    // Pregnant visitors prioritize Gynecology (Room 103) whenever it is open.
    if (this.isPregnant && isRoomFree('103') && here.id !== 'door-103') {
      const toGyn = findRoute(this.node, 'door-103');
      if (toGyn.length > 0) {
        this.route = toGyn;
        return;
      }
    }

    const isAdultMale = this.gender === 'male' && !this.isChild;
    // Adult male visitors prioritize Urology (Room 302) whenever it is open.
    if (isAdultMale && isRoomFree('302') && here.id !== 'door-302' && Math.random() < 0.7) {
      const toUrology = findRoute(this.node, 'door-302');
      if (toUrology.length > 0) {
        this.route = toUrology;
        return;
      }
    }

    const freeDoctorRooms = freeSeats.filter(
      (s) =>
        s.kind === 'doctor' &&
        s.loungeNode !== here.id &&
        (s.roomCode !== '302' || isAdultMale || Math.random() < 0.12),
    );
    if (here.role !== 'outside' && freeDoctorRooms.length > 0 && Math.random() < 0.58) {
      const pick = freeDoctorRooms[Math.floor(Math.random() * freeDoctorRooms.length)];
      this.route = findRoute(this.node, pick.loungeNode);
      return;
    }

    const freeLounges = new Set(freeSeats.filter((s) => s.kind === 'lounge').map((s) => s.loungeNode));
    if (here.role !== 'outside' && freeLounges.size > 0 && Math.random() < 0.38) {
      const options = [...freeLounges].filter((id) => id !== here.id);
      if (options.length > 0) {
        this.route = findRoute(this.node, options[Math.floor(Math.random() * options.length)]);
        return;
      }
    }

    // Encourage stair traffic to First Floor rooms only when free
    if (here.floor === 0 && here.role !== 'outside' && Math.random() < 0.3) {
      const upperTargets = (['door-301', 'door-302', '1f-landing'] as const).filter(
        (id) =>
          !(id === 'door-301' && !isRoomFree('301')) &&
          !(id === 'door-302' && (!isRoomFree('302') || !isAdultMale)),
      );
      if (upperTargets.length > 0) {
        this.route = findRoute(this.node, upperTargets[Math.floor(Math.random() * upperTargets.length)]);
        return;
      }
    }

    const leaving = here.role !== 'outside' && Math.random() < 0.42;
    // Never let random wanderers crowd into the Pharmacy unless they have a prescription (`needsPharmacy`).
    const goals = [...WAYPOINTS.values()].filter((w) =>
      leaving
        ? w.role === 'outside'
        : w.role !== 'outside' &&
          w.role !== 'transit' &&
          w.role !== 'stair' &&
          w.id !== here.id &&
          !(w.id.startsWith('door-') && !isRoomFree(w.id.slice(5) as RoomCode)) &&
          !(w.id === 'door-302' && !isAdultMale),
    );
    if (goals.length === 0) return;
    this.route = findRoute(this.node, goals[Math.floor(Math.random() * goals.length)].id);
  }

  private tryClaimSeat(
    loungeNode: string,
    seats: readonly LoungeSeat[],
    blockedRooms: ReadonlySet<RoomCode>,
    occupiedRooms: ReadonlySet<RoomCode>,
  ): boolean {
    const open = seats.filter(
      (s) =>
        s.loungeNode === loungeNode &&
        !s.occupant &&
        (!s.roomCode || (this.canEnterRoom(s.roomCode) && !blockedRooms.has(s.roomCode) && !occupiedRooms.has(s.roomCode))),
    );
    if (open.length === 0) return false;
    const chosen = open[Math.floor(Math.random() * open.length)];
    // Allow up to 7 of 8 specialist chambers occupied simultaneously, strictly 1 patient/family per room.
    if (chosen.kind === 'doctor') {
      if (occupiedRooms.size >= 7 || Math.random() > 0.88) return false;
      chosen.occupant = this;
      this.seat = chosen;
      // Walk dead-center through the open sliding glass door (exitNode -> bypass -> approach -> seat)
      this.seatPath = chosen.exitNode
        ? [chosen.exitNode, chosen.bypass, chosen.approach, chosen.seat]
        : [chosen.bypass, chosen.approach, chosen.seat];
      this.mode = 'to-seat';
      return true;
    }
    if (Math.random() > 0.78) return false;
    chosen.occupant = this;
    this.seat = chosen;
    this.seatPath = [chosen.bypass, chosen.approach, chosen.seat];
    this.mode = 'to-seat';
    return true;
  }

  /** Keep a child seated right beside their parent while sitting, and walking alongside when parent moves. */
  followParent(dt: number, parent: Visitor): void {
    this.elapsed += dt;
    // While this companion already sits next to a seated parent, keep them together!
    if (this.mode === 'seated' && this.seat && (parent.mode === 'seated' || parent.mode === 'sitting-down')) {
      this.sit = 1;
      this.applyPose(dt, 0, this.seat.heading);
      return;
    }
    // If the parent stands up or walks away, stand up cleanly and follow them.
    if (this.mode === 'seated' && this.seat) {
      this.seat.occupant = null;
      this.seat = null;
      this.sit = 0;
      this.mode = 'walking';
    }
    // Keep standing accompanying family inside ONLY Pediatrics (102) when both parents visit with a child;
    // never trail a 2nd/3rd person into non-Pediatrics specialist chambers.
    const parentRoom = parent.seat?.kind === 'doctor' ? parent.seat.roomCode : null;
    if (parentRoom && parentRoom !== '102') {
      this.applyPose(dt, 0, this.heading);
      return;
    }
    // When the patient lies on the exam bed (e.g. Pediatrics 102), keep family members standing cleanly on the FLOOR
    // beside the doctor at the bedside — NEVER climbing onto the patient's body!
    const parentOnBed =
      parent.mode === 'lying-exam' ||
      parent.mode === 'getting-up-from-bed' ||
      parent.mode === 'to-bed';
    if (parentOnBed && parent.examRoom) {
      const room = parent.examRoom;
      const standX = room.couch.x + room.facing * 1.05;
      const standZ = room.couch.z + (this.isChild ? 0.62 : 0.92);
      const dx = standX - this.x;
      const dz = standZ - this.z;
      const dist = Math.hypot(dx, dz);
      this.floor = room.floor;
      this.y += (room.floorY - this.y) * Math.min(1, dt * 14);
      if (dist > 0.14) {
        const step = Math.min(dist, Math.max(0.85, parent.speed) * dt * 1.12);
        this.x += (dx / dist) * step;
        this.z += (dz / dist) * step;
        this.applyPose(dt, 1, Math.atan2(dx, dz));
      } else {
        this.x = standX;
        this.z = standZ;
        this.y = room.floorY;
        const faceBed = Math.atan2(room.couch.x - this.x, room.couch.z - this.z);
        this.applyPose(dt, 0, faceBed);
      }
      return;
    }

    const isSeatedCompanion = parent.mode === 'seated' || parent.mode === 'sitting-down';
    const inRoom = Math.abs(parent.x) > 7.0;
    // When parent is seated against a sofa/wall, keep the child IN FRONT (+forward) instead of behind the wall!
    const forwardDist = isSeatedCompanion ? 0.68 : inRoom ? -0.68 : -0.58;
    const sideDist = isSeatedCompanion ? 0.56 : inRoom ? 0.1 : 0.62;
    const offX = Math.sin(parent.heading) * forwardDist + Math.cos(parent.heading) * sideDist;
    const offZ = Math.cos(parent.heading) * forwardDist - Math.sin(parent.heading) * sideDist;
    const target: Vec2 = { x: parent.x + offX, z: parent.z + offZ };
    keepOutsideDesks(target, parent.floor);
    keepOutsideSofasAndChairs(target, parent.floor);
    const dx = target.x - this.x;
    const dz = target.z - this.z;
    const dist = Math.hypot(dx, dz);
    this.floor = parent.floor;
    this.y += (parent.y - this.y) * Math.min(1, dt * 12);
    if (dist > 0.14) {
      const step = Math.min(dist, Math.max(0.85, parent.speed) * dt * 1.12);
      this.x += (dx / dist) * step;
      this.z += (dz / dist) * step;
      keepOutsideDesks(this, this.floor);
      keepOutsideSofasAndChairs(this, this.floor);
      this.applyPose(dt, 1, Math.atan2(dx, dz));
    } else {
      keepOutsideDesks(this, this.floor);
      keepOutsideSofasAndChairs(this, this.floor);
      this.applyPose(dt, 0, parent.heading);
    }
  }

  private stepTowardsPoint(dt: number, target: Vec2, stopDist: number, speedMult = 0.85): { moving: number; facing: number; arrived: boolean } {
    const dx = target.x - this.x;
    const dz = target.z - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= stopDist) {
      return { moving: 0, facing: this.heading, arrived: true };
    }
    const step = Math.min(dist, this.speed * speedMult * dt);
    this.x += (dx / dist) * step;
    this.z += (dz / dist) * step;
    keepOutsideDesks(this, this.floor);
    return { moving: 1, facing: Math.atan2(dx, dz), arrived: dist - step <= stopDist };
  }

  setCanQueuePharmacy(_allow: boolean): void {}

  private changeAtHanger(dt: number, dressing: boolean): void {
    const { change } = GYN_STATION;
    this.x = change.x;
    this.z = change.z;
    this.changeTime += dt;
    this.applyPose(dt, 0, -Math.PI / 2);
    // Turn to face the wall before reaching for the clips.
    if (this.changeTime < 0.55) return;
    const t = Math.min(1, (this.changeTime - 0.55) / 2.1);
    this.gynOutfit ??= fitExamShorts(this.body, this.skinColor, this.scene, this.y, this.gender, EXAM_HOOKS[0]);
    this.gynOutfit.poseChange(dressing ? 1 - t : t);
    if (t < 1) return;
    if (dressing) {
      this.gynOutfit.restore();
      this.gynOutfit = undefined;
    }
    this.changeTime = 0;
    this.seatPath.shift();
  }

  update(
    dt: number,
    others: readonly Vec2[],
    seats: readonly LoungeSeat[],
    blockedRooms: ReadonlySet<RoomCode>,
    occupiedRooms: ReadonlySet<RoomCode>,
  ): void {
    this.elapsed += dt;
    let moving = 0;
    let facing = this.heading;

    if (this.mode === 'seated' && this.seat) {
      facing = this.seat.heading;
      this.y = this.seat.floorY;
      this.floor = this.seat.floor;
      this.sit = 1;
      this.sitTimer -= dt;
      if (this.sitTimer <= 0) {
        // After chatting in a doctor's chamber (before exam), move to the exam bed behind the doctor.
        // After the bed exam finishes (`examDone`), collect the certificate here and leave cleanly.
        if (
          !this.examDone &&
          this.seat.kind === 'doctor' &&
          this.seat.roomCode &&
          this.canEnterRoom(this.seat.roomCode) &&
          !blockedRooms.has(this.seat.roomCode) &&
          Math.random() < 0.72
        ) {
          this.wantsExam = true;
        }
        this.mode = 'standing-up';
      }
      this.applyPose(dt, 0, facing);
      return;
    }

    if (this.mode === 'sitting-down' && this.seat) {
      facing = this.seat.heading;
      this.y = this.seat.floorY;
      this.floor = this.seat.floor;
      this.sit = Math.min(1, this.sit + dt / SIT_TRANSITION_S);
      const shift = this.isChild ? (this.seat.kind === 'lounge' ? 0.1 : 0.08) : 0;
      const sx = this.seat.seat.x + Math.sin(this.seat.heading) * shift;
      const sz = this.seat.seat.z + Math.cos(this.seat.heading) * shift;
      this.x += (sx - this.x) * Math.min(1, dt * 6);
      this.z += (sz - this.z) * Math.min(1, dt * 6);
      if (this.sit >= 1) {
        this.x = sx;
        this.z = sz;
        this.mode = 'seated';
        if (this.examDone) {
          // Hand over the medical certificate/prescription while seated back at the doctor's desk.
          this.holdPrescription();
          this.sitTimer = 6.5 + Math.random() * 2.5;
        } else {
          this.sitTimer = this.seat.kind === 'doctor' ? 24 + Math.random() * 22 : 14 + Math.random() * 14;
        }
      }
      this.applyPose(dt, 0, facing);
      return;
    }

    if (this.mode === 'standing-up' && this.seat) {
      facing = this.seat.heading;
      this.y = this.seat.floorY;
      this.floor = this.seat.floor;
      this.sit = Math.max(0, this.sit - dt / SIT_TRANSITION_S);
      this.x += (this.seat.approach.x - this.x) * Math.min(1, dt * 3.8);
      this.z += (this.seat.approach.z - this.z) * Math.min(1, dt * 3.8);
      if (this.sit <= 0) {
        this.x = this.seat.approach.x;
        this.z = this.seat.approach.z;
        const room = this.seat.roomCode ? ROOMS.find((r) => r.code === this.seat!.roomCode) ?? null : null;
        if (this.wantsExam && room && !blockedRooms.has(room.code)) {
          this.wantsExam = false;
          this.examRoom = room;
          this.seatPath = roomBedPath(room);
          this.mode = 'to-bed';
        } else {
          this.wantsExam = false;
          const loungeNode = this.seat.loungeNode;
          const bypass = this.seat.bypass;
          const exitNode = this.seat.exitNode;
          this.seat.occupant = null;
          this.seat = null;
          this.examRoom = null;
          this.node = loungeNode;
          const loungePoint = WAYPOINTS.get(loungeNode) as Waypoint;
          this.seatPath = exitNode ? [bypass, exitNode, { x: loungePoint.x, z: loungePoint.z }] : [bypass, { x: loungePoint.x, z: loungePoint.z }];
          this.mode = 'leaving-seat';
        }
      }
      this.applyPose(dt, 0, facing);
      return;
    }

    if ((this.mode === 'to-bed' || this.mode === 'to-seat') && this.seatPath[0] === GYN_STATION.change &&
        Math.hypot(this.x - GYN_STATION.change.x, this.z - GYN_STATION.change.z) < 0.02) {
      this.changeAtHanger(dt, this.mode === 'to-seat');
      return;
    }

    if (this.mode === 'to-bed' && this.examRoom && this.seat) {
      this.y = this.examRoom.floorY;
      this.floor = this.examRoom.floor;
      const next = this.seatPath[0];
      if (next) {
        const stop = this.examRoom.code === '103' ? 0.01 : this.seatPath.length === 1 ? 0.12 : 0.16;
        const res = this.stepTowardsPoint(dt, next, stop, 0.8);
        moving = res.moving;
        facing = res.facing;
        if (res.arrived && next !== GYN_STATION.change) this.seatPath.shift();
      } else {
        if (this.examRoom.code === '103') {
          this.getUpProgress = 1;
          this.mode = 'getting-into-chair';
          return;
        }
        this.x = this.examRoom.couch.x;
        this.z = this.examRoom.couch.z + 0.8;
        this.y = this.examRoom.floorY + 0.81;
        this.sit = 0;
        this.mode = 'lying-exam';
        this.sitTimer = 20 + Math.random() * 14;
      }
      this.applyPose(dt, moving, facing);
      return;
    }

    if (this.mode === 'lying-exam' && this.examRoom && this.seat) {
      if (this.examRoom.code === '103') {
        this.x = GYN_STATION.chair.x;
        this.z = GYN_STATION.patientPelvis.z;
        this.y = this.examRoom.floorY + GYN_STATION.seatTopY;
      } else {
        this.x = this.examRoom.couch.x;
        this.z = this.examRoom.couch.z + 0.8;
        this.y = this.examRoom.floorY + 0.81;
      }
      this.floor = this.examRoom.floor;
      this.sitTimer -= dt;
      if (this.sitTimer <= 0) {
        // Play smooth get-up animation stepping out onto the room side (never through the back wall!)
        this.getUpProgress = 0;
        this.mode = 'getting-up-from-bed';
      }
      this.applyPose(dt, 0, 0);
      return;
    }

    if ((this.mode === 'getting-into-chair' || this.mode === 'getting-up-from-bed') &&
        this.examRoom?.code === '103' && this.seat) {
      const rising = this.mode === 'getting-up-from-bed';
      this.gynTransfer ??= seatGynPatient(this.body, this.gender, this.examRoom.floorY);
      this.getUpProgress = THREE.MathUtils.clamp(this.getUpProgress + (rising ? dt : -dt) / 1.65, 0, 1);
      this.gynTransfer(this.getUpProgress);
      this.gynOutfit?.foldChair(this.getUpProgress);
      this.x = this.root.position.x;
      this.y = this.root.position.y;
      this.z = this.root.position.z;
      this.shadow.visible = this.getUpProgress > 0.65;
      if (this.getUpProgress === 0) {
        this.mode = 'lying-exam';
        this.sitTimer = 20 + Math.random() * 14;
      } else if (this.getUpProgress === 1) {
        this.gynTransfer = undefined;
        this.heading = -Math.PI / 2;
        this.stride = 0;
        this.returnToConsultation(this.examRoom, this.seat);
      }
      return;
    }

    if (this.mode === 'getting-up-from-bed' && this.examRoom && this.seat) {
      const room = this.examRoom;
      this.getUpProgress = Math.min(1, this.getUpProgress + dt / 1.25);
      const t = THREE.MathUtils.smootherstep(this.getUpProgress, 0, 1);
      const clearZ = room.side === -1 ? room.center.z - 1.15 : room.center.z + 1.15;
      // Smoothly lift off the chair/bed toward the open room-facing edge (`+facing`, never into the back wall).
      const startX = room.couch.x;
      const startZ = room.couch.z + 0.8;
      const startY = room.floorY + 0.81;
      const standX = room.couch.x + room.facing * 0.9;
      this.x = THREE.MathUtils.lerp(startX, standX, Math.max(0, (t - 0.15) / 0.85));
      this.z = THREE.MathUtils.lerp(startZ, clearZ, t);
      this.y = THREE.MathUtils.lerp(startY, room.floorY, t);
      this.floor = room.floor;

      const sitUpT = Math.min(1, t / 0.55);
      this.root.rotation.order = 'XYZ';
      this.root.position.set(this.x, this.y, this.z);
      this.root.rotation.set(
        THREE.MathUtils.lerp(-Math.PI / 2, 0, sitUpT),
        THREE.MathUtils.lerp(0, (room.facing * Math.PI) / 2, t),
        0,
      );
      this.body.chest.rotation.set(0, 0, 0);
      this.shadow.visible = t > 0.65;
      const sitBend = Math.sin(sitUpT * Math.PI) * 1.15;
      for (const i of [0, 1] as const) {
        this.body.thighs[i].rotation.order = 'XYZ';
        this.body.thighs[i].rotation.set(-sitBend, 0, 0);
        this.body.shins[i].rotation.set(sitBend, 0, 0);
        this.body.feet[i].rotation.set(0, 0, 0);
        this.body.arms[i].rotation.set(-0.2 * (1 - t), 0, 0);
        this.body.forearms[i].rotation.set(-0.35 * (1 - t), 0, 0);
      }

      if (this.getUpProgress >= 1) {
        this.x = standX;
        this.z = clearZ;
        this.y = room.floorY;
        this.root.rotation.order = 'XYZ';
        this.root.rotation.set(0, (room.facing * Math.PI) / 2, 0);
        this.heading = (room.facing * Math.PI) / 2;
        this.body.plantFeet();
        this.returnToConsultation(room, this.seat);
      }
      return;
    }

    if (this.mode === 'leaving-bed') {
      const next = this.seatPath[0];
      if (next) {
        const res = this.stepTowardsPoint(dt, next, 0.18, 0.9);
        moving = res.moving;
        facing = res.facing;
        if (res.arrived) this.seatPath.shift();
      } else {
        this.mode = 'walking';
        if (this.examDone && !this.isChild && this.assignedPharmacy) {
          // Carry the prescription straight to the load-balanced Pharmacy (1F or 2F; max 1 patient each).
          this.needsPharmacy = true;
          this.pharmacyTarget = this.assignedPharmacy;
        } else {
          this.certMesh.visible = false;
        }
        this.examDone = false;
        this.planNext(seats, blockedRooms, occupiedRooms);
      }
      this.applyPose(dt, moving, facing);
      return;
    }

    if (this.mode === 'to-seat' && this.seat) {
      this.y = this.seat.floorY;
      this.floor = this.seat.floor;
      const next = this.seatPath[0];
      if (next) {
        const stop = next === GYN_STATION.change ? 0.01 : this.seatPath.length === 1 ? 0.08 : 0.14;
        const res = this.stepTowardsPoint(dt, next, stop);
        moving = res.moving;
        facing = res.facing;
        if (res.arrived && next !== GYN_STATION.change) this.seatPath.shift();
      } else {
        this.mode = 'sitting-down';
        facing = this.seat.heading;
      }
      this.applyPose(dt, moving, facing);
      return;
    }

    if (this.mode === 'leaving-seat') {
      const next = this.seatPath[0];
      if (next) {
        const res = this.stepTowardsPoint(dt, next, 0.18, 0.9);
        moving = res.moving;
        facing = res.facing;
        if (res.arrived) this.seatPath.shift();
      } else {
        this.mode = 'walking';
        if (this.examDone && !this.isChild && this.assignedPharmacy) {
          // Carry the prescription straight to the load-balanced Pharmacy (1F or 2F; max 1 patient each).
          this.needsPharmacy = true;
          this.pharmacyTarget = this.assignedPharmacy;
        } else {
          this.certMesh.visible = false;
        }
        this.examDone = false;
        this.planNext(seats, blockedRooms, occupiedRooms);
      }
      this.applyPose(dt, moving, facing);
      return;
    }

    // Regular hallway / lobby / staircase walking with keep-right lane flow & stuck recovery
    const target = this.route[0];
    if (this.pause > 0) {
      this.pause -= dt;
      // While waiting at either Pharmacy counter, hand over the plastic medicine bag briskly and leave immediately.
      if ((this.node === 'pharmacy-counter' || this.node === '2f-pharmacy-counter') && this.needsPharmacy && this.pause < 1.6) {
        this.needsPharmacy = false;
        this.pharmacyTarget = null;
        this.hasMedicineBag = true;
        this.certMesh.visible = false;
        this.medicineBag.visible = true;
      }
      this.sideX *= Math.max(0, 1 - dt * 5);
      this.sideZ *= Math.max(0, 1 - dt * 5);
      this.stuckTime = 0;
      this.bestDist = Infinity;
      const look = WAYPOINTS.get(this.node)?.lookAt;
      if (look) facing = Math.atan2(look.x - this.x, look.z - this.z);
    } else if (!target) {
      this.planNext(seats, blockedRooms, occupiedRooms);
      this.bestDist = Infinity;
      this.stuckTime = 0;
    } else {
      const climbingStair = target.role === 'stair';
      const rawDx = target.x - this.x;
      const rawDz = target.z - this.z;
      const rawDist = Math.hypot(rawDx, rawDz);
      const baseDirX = rawDist > 1e-4 ? rawDx / rawDist : 0;
      const baseDirZ = rawDist > 1e-4 ? rawDz / rawDist : 0;
      const basePerpX = -baseDirZ;
      const basePerpZ = baseDirX;
      // Keep walkers aligned within the stair width mid-flight, centering cleanly at top/bottom landings
      const laneScale = climbingStair ? (target.id === 'stair-mid' ? 0.45 : 0) : target.role === 'transit' ? Math.min(1, rawDist / 1.5) : 0;
      const goalX = target.x + basePerpX * this.laneOffset * laneScale;
      const goalZ = target.z + basePerpZ * this.laneOffset * laneScale;

      const dx = goalX - this.x;
      const dz = goalZ - this.z;
      const distance = Math.hypot(dx, dz);
      const dirX = distance > 1e-4 ? dx / distance : baseDirX;
      const dirZ = distance > 1e-4 ? dz / distance : baseDirZ;
      const perpX = -dirZ;
      const perpZ = dirX;

      const AVOID_RANGE = climbingStair ? 1.3 : 1.9;
      const PASS_WIDTH = climbingStair ? 0.85 : 1.05;
      const MIN_SEP = 0.8;
      let targetSide = 0;
      let speedScale = climbingStair ? 0.82 : 1;
      let crowded = 0;

      for (const other of others) {
        const ox = other.x - this.x;
        const oz = other.z - this.z;
        const gap = Math.hypot(ox, oz);
        if (gap < 1e-4 || gap > AVOID_RANGE) continue;

        const ahead = (ox * dirX + oz * dirZ) / gap;
        const lat = ox * perpX + oz * perpZ;
        if (ahead > -0.25 && Math.abs(lat) < PASS_WIDTH) {
          crowded += 1;
          const strength = (1 - gap / AVOID_RANGE) * (1 - Math.abs(lat) / PASS_WIDTH);
          const passSign = lat > 0.25 ? -1 : 1;
          targetSide += passSign * strength * (climbingStair ? 0.65 : 1.15);
          if (gap < 1.0 && ahead > 0.45) {
            speedScale = Math.min(speedScale, 0.75);
          }
        }
        if (gap < MIN_SEP && !climbingStair) {
          const overlap = (MIN_SEP - gap) / MIN_SEP;
          targetSide += (lat > 0 ? -1 : 1) * overlap * 0.9;
        }
      }

      if (rawDist < this.bestDist - 0.08) {
        this.bestDist = rawDist;
        this.stuckTime = 0;
      } else {
        this.stuckTime += dt;
      }

      const arriveDist = climbingStair ? (target.id === 'stair-mid' ? 0.55 : 0.28) : target.role === 'transit' ? 0.95 : 0.55;
      if (rawDist < arriveDist || (!climbingStair && target.role === 'transit' && crowded >= 1 && rawDist < 1.35)) {
        this.arrive(target, seats, blockedRooms, occupiedRooms);
        this.bestDist = Infinity;
        this.stuckTime = 0;
      } else if (this.stuckTime > 2.2 && !climbingStair) {
        // Never skip or teleport off a stair waypoint while climbing!
        if (target.role === 'transit' && this.route.length > 1) {
          this.arrive(target, seats, blockedRooms, occupiedRooms);
        } else {
          this.planNext(seats, blockedRooms, occupiedRooms);
        }
        this.bestDist = Infinity;
        this.stuckTime = 0;
      } else {
        targetSide = Math.max(climbingStair ? -0.55 : -1.25, Math.min(climbingStair ? 0.55 : 1.25, targetSide));
        const blend = Math.min(1, dt * 6);
        this.sideX += (perpX * targetSide - this.sideX) * blend;
        this.sideZ += (perpZ * targetSide - this.sideZ) * blend;

        let moveX = dirX * speedScale + this.sideX;
        let moveZ = dirZ * speedScale + this.sideZ;
        const moveLen = Math.hypot(moveX, moveZ);
        if (moveLen > 1e-4) {
          moveX /= moveLen;
          moveZ /= moveLen;
        } else {
          moveX = dirX;
          moveZ = dirZ;
        }

        moving = 1;
        facing = Math.atan2(moveX, moveZ);
        const step = Math.min(distance, this.speed * speedScale * dt);
        this.x += moveX * step;
        this.z += moveZ * step;
        if (climbingStair && onStairFootprint(this)) {
          // Stay cleanly inside the tempered glass handrails while climbing/descending
          this.x = Math.max(STAIRCASE.minX + 0.5, Math.min(STAIRCASE.maxX - 0.5, this.x));
        } else if (!climbingStair) {
          // Block walking into the solid side cheek walls / underside of the staircase on Ground Floor
          keepOutsideStairBox(this);
        }
      }

      // Derive Y strictly from physical position across Ground<->1F AND 1F<->2F staircases!
      const onRamp1 = onStairFootprint(this);
      const onRamp2 = onStair2FFootprint(this);
      if (onRamp2 && (climbingStair || (this.y > FIRST_FLOOR_Y + 0.05 && this.y < SECOND_FLOOR_Y - 0.05))) {
        const targetY = stair2FElevationAt(this);
        this.y += (targetY - this.y) * Math.min(1, dt * 18);
        this.floor = this.y >= FIRST_FLOOR_Y + FIRST_FLOOR_Y * 0.55 ? 2 : 1;
      } else if (onRamp1 && (climbingStair || (this.y > 0.05 && this.y < FIRST_FLOOR_Y - 0.05))) {
        const targetY = visitorStairY(this.z);
        this.y += (targetY - this.y) * Math.min(1, dt * 18);
        this.floor = this.y >= FIRST_FLOOR_Y * 0.55 ? 1 : 0;
      } else if (this.z >= STAIRCASE.startZ - 0.05 && this.y < FIRST_FLOOR_Y * 0.55) {
        this.y += (0 - this.y) * Math.min(1, dt * 14);
        if (Math.abs(this.y) < 0.01) this.y = 0;
        this.floor = 0;
      } else if (this.z <= STAIRCASE.endZ + 0.05 && this.y >= FIRST_FLOOR_Y * 0.45 && this.y < FIRST_FLOOR_Y + FIRST_FLOOR_Y * 0.45) {
        this.y += (FIRST_FLOOR_Y - this.y) * Math.min(1, dt * 14);
        if (Math.abs(FIRST_FLOOR_Y - this.y) < 0.01) this.y = FIRST_FLOOR_Y;
        this.floor = 1;
      } else if (this.x <= STAIRCASE_2F.endX + 0.05 && this.y >= FIRST_FLOOR_Y + FIRST_FLOOR_Y * 0.45) {
        this.y += (SECOND_FLOOR_Y - this.y) * Math.min(1, dt * 14);
        if (Math.abs(SECOND_FLOOR_Y - this.y) < 0.01) this.y = SECOND_FLOOR_Y;
        this.floor = 2;
      }
    }
    this.applyPose(dt, moving, facing);
  }

  private returnToConsultation(room: HospitalRoom, seat: LoungeSeat): void {
    this.examDone = true;
    this.examRoom = null;
    this.seatPath = [...roomBedPath(room).reverse().slice(1), seat.approach, seat.seat];
    this.mode = 'to-seat';
  }

  private arrive(
    target: Waypoint,
    seats: readonly LoungeSeat[],
    blockedRooms: ReadonlySet<RoomCode>,
    occupiedRooms: ReadonlySet<RoomCode>,
  ): void {
    this.node = target.id;
    // Never snap Y instantaneously here — physical position drives smooth elevation cleanly!
    this.route.shift();
    if (this.route.length === 0) {
      if (target.id === 'pharmacy-counter' || target.id === '2f-pharmacy-counter') {
        this.pause = 3.0;
        return;
      }
      if (target.role === 'outside') {
        this.hasMedicineBag = false;
        this.needsPharmacy = false;
        this.pharmacyTarget = null;
        this.medicineBag.visible = false;
        this.certMesh.visible = false;
      }
      if (this.tryClaimSeat(target.id, seats, blockedRooms, occupiedRooms)) return;
      this.pause = target.role === 'outside' ? 1 + Math.random() * 3 : 3 + Math.random() * 6;
    }
  }

  private applyPose(dt: number, moving: number, facing: number): void {
    if (this.mode === 'lying-exam' || (this.mode === 'getting-up-from-bed' && this.getUpProgress === 0)) {
      if (!this.isChild && this.examRoom?.code === '103') {
        this.forearmCast.visible = false;
        this.gynOutfit ??= fitExamShorts(this.body, this.skinColor, this.scene, this.examRoom.floorY, this.gender, EXAM_HOOKS[0]);
        this.gynTransfer ??= seatGynPatient(this.body, this.gender, this.examRoom.floorY);
        this.shadow.visible = false;
        this.body.head.rotation.set(0.18, Math.sin(this.elapsed * 0.4 + this.phase) * 0.06, 0);
        return;
      }
      const urology = !this.isChild && this.examRoom?.code === '302';
      this.forearmCast.visible = !urology;
      this.root.rotation.order = 'XYZ';
      this.root.position.set(this.x, this.y, this.z);
      // Head rests cleanly ON TOP of the soft north pillow, face looking up at the ceiling.
      this.root.rotation.set(-Math.PI / 2, 0, 0);
      this.shadow.visible = false;
      this.body.pelvis.rotation.set(0, 0, 0);
      this.body.pelvis.position.x = 0;
      this.body.chest.rotation.set(0, 0, 0);
      this.body.head.rotation.set(0.08, Math.sin(this.elapsed * 0.4 + this.phase) * 0.08, 0);
      for (const i of [0, 1] as const) {
        const side = i === 0 ? -1 : 1;
        this.body.thighs[i].rotation.order = 'XYZ';
        this.body.thighs[i].rotation.set(0, 0, urology ? side * 0.14 : 0);
        this.body.shins[i].rotation.set(0, 0, 0);
        this.body.feet[i].rotation.set(0.25, 0, 0);
        this.body.arms[i].rotation.set(0, 0, side * 0.14);
        this.body.forearms[i].rotation.set(side === 1 ? -0.18 : -0.05, 0, 0);
      }
      return;
    }
    this.forearmCast.visible = false;
    this.root.rotation.order = 'XYZ';
    this.root.rotation.x = 0;
    this.root.rotation.z = 0;
    const turn = Math.atan2(Math.sin(facing - this.heading), Math.cos(facing - this.heading));
    this.heading += turn * Math.min(1, dt * 6);
    this.stride += (moving - this.stride) * Math.min(1, dt * 7);
    this.gait += dt * this.speed * 5.4;
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.heading;
    this.shadow.visible = this.sit < 0.35;
    this.poseSkeleton();
  }

  /** The visitor rig skins the palm and fingers directly to the forearm.
   * Anchor the lower right corner in that bone's space and mirror the grip. */
  private holdPrescription(): void {
    this.certMesh.visible = true;
    if (this.prescription) return;
    const map = canvasTexture(368, 476, (ctx, w, h) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0f766e';
      ctx.fillRect(0, 0, w, 76);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(24, 32, 36, 12);
      ctx.fillRect(36, 20, 12, 36);
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText('PRESCRIPTION', 80, 49);
      ctx.fillStyle = '#0f766e';
      ctx.font = 'bold 46px serif';
      ctx.fillText('Rx', 26, 148);
      ctx.fillRect(25, 422, w - 50, 4);
      ctx.fillStyle = '#94a3b8';
      for (const [i, width] of [270, 208, 295, 180, 240].entries()) {
        ctx.fillRect(32, 182 + 32 * i, width, 6);
      }
      ctx.fillRect(206, 385, 130, 3);
    });
    const width = 0.184, height = 0.238;
    this.prescription = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, 0.0015),
      new THREE.MeshStandardMaterial({ map, roughness: 0.94 }),
    );
    this.certMesh.add(this.prescription);
    this.certMesh.scale.setScalar(this.genderScale);

    const tilt = VISITOR_BUILDS[this.gender].armTilt;
    const hand = BODY_SHAPES[this.gender].handScale;
    const pinch = new THREE.Vector3(0.015 * hand, -0.262 - 0.108 * hand, 0.028 * hand);
    const corner = new THREE.Vector3(width / 2 - 0.006, -height / 2 + 0.012, 0);
    const grip = pinch.applyAxisAngle(new THREE.Vector3(0, 0, 1), -tilt);
    let elbowX = 0;
    for (const i of [0, 1] as const) {
      const side = i === 0 ? -1 : 1;
      const forearm = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(-Math.PI / 2 - 0.15, -side * 0.245, -side * tilt, 'YXZ'),
      );
      if (i === 0) {
        this.certMesh.quaternion.setFromEuler(new THREE.Euler(0.65, Math.PI, 0))
          .premultiply(forearm.clone().invert());
        this.certMesh.position.copy(grip).sub(corner.clone().applyQuaternion(this.certMesh.quaternion))
          .multiplyScalar(this.genderScale);
        elbowX = (corner.x + grip.applyQuaternion(forearm).x) * this.genderScale;
      }
      const reach = elbowX - Math.abs(this.body.arms[i].position.x);
      const swing = Math.asin(reach / this.body.forearms[i].position.length()) - tilt;
      const arm = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.24, 0, side * swing));
      this.readingPose.push({ arm, forearm: forearm.premultiply(arm.clone().invert()) });
    }
  }

  /** Smoothly blends the Phase 6/7 walking gait with a natural seated sofa posture. */
  private poseSkeleton(): void {
    const { gait, stride, sit, body, elapsed, phase } = this;
    const s = THREE.MathUtils.smootherstep(sit, 0, 1);
    const breath = Math.sin(elapsed * 1.3 + phase);

    // 1. Compute standing / walking gait pose first
    body.pelvis.rotation.set(0, 0, 0);
    body.pelvis.position.x = 0;
    for (const i of [0, 1] as const) {
      const side = i === 0 ? -1 : 1;
      const cycle = gait + i * Math.PI;
      const swing = Math.sin(cycle);
      const lift = Math.max(0, Math.cos(cycle + 0.35)) ** 2;
      const walkHip = -(0.04 + 0.36 * swing + 0.14 * lift) * stride;
      const walkKnee = (0.08 + 0.92 * lift) * stride;
      const walkFoot = (0.42 * Math.max(0, -Math.sin(cycle - 0.25)) ** 4 - 0.2 * Math.max(0, swing) ** 4) * stride - walkHip - walkKnee;
      const walkArm = (0.36 * swing + 0.02) * stride;
      const walkFore = -0.16 - (0.2 + 0.2 * Math.max(0, -swing)) * stride;

      // Seated posture: thighs flat on cushion, shoes planted on rug, upper arms down beside torso,
      // forearms angled downward and turned gently inward so hands rest squarely on top of the thighs.
      const sitHip = -1.48;
      const sitKnee = 1.46;
      const sitFoot = 0.02;
      const sitArmX = 0.04 + breath * 0.01;
      const sitArmZ = -side * 0.09;
      const sitForeX = -1.16;
      const sitForeY = -side * 0.34;

      body.forearms[i].rotation.order = 'YXZ';
      body.thighs[i].rotation.x = THREE.MathUtils.lerp(walkHip, sitHip, s);
      body.shins[i].rotation.x = THREE.MathUtils.lerp(walkKnee, sitKnee, s);
      body.feet[i].rotation.x = THREE.MathUtils.lerp(walkFoot, sitFoot, s);
      if (this.certMesh.visible) {
        body.arms[i].quaternion.copy(this.readingPose[i].arm);
        body.forearms[i].quaternion.copy(this.readingPose[i].forearm);
      } else {
        body.arms[i].rotation.set(THREE.MathUtils.lerp(walkArm, sitArmX, s), 0, THREE.MathUtils.lerp(0, sitArmZ, s));
        body.forearms[i].rotation.set(THREE.MathUtils.lerp(walkFore, sitForeX, s), THREE.MathUtils.lerp(0, sitForeY, s), 0);
      }
    }

    const twist = Math.sin(gait) * stride * (1 - s);
    const sway = Math.cos(gait) * stride * (1 - s);
    body.pelvis.rotation.y = 0.05 * twist;
    body.pelvis.position.x = 0.01 * sway;
    body.chest.rotation.set(
      THREE.MathUtils.lerp(0.025 * stride, -0.09 + breath * 0.012, s),
      -0.14 * twist,
      -0.022 * sway,
    );
    // Gentle relaxed head turns while sitting on the sofa watching the lobby
    const idleLook = Math.sin(elapsed * 0.35 + phase) * 0.26 * s;
    body.head.rotation.set(
      THREE.MathUtils.lerp(-0.02 * stride, 0.04 + breath * 0.015, s),
      0.08 * twist + idleLook,
      0.018 * sway,
    );

    // Plant feet on the floor while standing; lift pelvis cleanly onto the cushion (sofa 0.48m or doctor chair 0.50m)
    body.plantFeet();
    if (s > 0 && this.seat) {
      const standingPelvisY = body.pelvis.position.y;
      const cushionClearance = this.isChild ? 0.152 : this.gender === 'female' ? 0.172 : 0.152;
      const seatedPelvisY = this.seat.seatTopY / this.totalScale + cushionClearance * this.genderScale;
      body.pelvis.position.y = THREE.MathUtils.lerp(standingPelvisY, seatedPelvisY, s);
    }
  }

  dispose(): void {
    if (this.seat && this.seat.occupant === this) this.seat.occupant = null;
    this.gynOutfit?.restore();
    this.urologyOutfit?.restore();
    if (this.prescription) {
      this.prescription.geometry.dispose();
      this.prescription.material.map?.dispose();
      this.prescription.material.dispose();
    }
    disposeScene(this.forearmCast);
    disposeScene(this.medicineBag);
    this.body.dispose();
  }
}

/** Ambient patients and relatives walking both floors via the stairs, waiting on sofas, and visiting other doctors. */
export class VisitorCrowd {
  readonly visitors: Visitor[];
  private readonly seats: LoungeSeat[] = makeSeats();
  private reservedRoom: RoomCode | null = null;
  private playerRoom: RoomCode | null = null;
  private readonly shadowGeometry = new THREE.PlaneGeometry(0.85, 0.85).rotateX(-Math.PI / 2);
  private readonly shadowMaterial: THREE.MeshBasicMaterial;
  private readonly busyTargetPool = new Map<RoomCode, THREE.Vector3>();
  private readonly busyPriority = new Map<RoomCode, number>();

  constructor(parent: THREE.Object3D, resumedRoom?: RoomCode, resumedSeat?: string) {
    const shadowMap = canvasTexture(64, 64, (ctx, w, h) => {
      const gradient = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      gradient.addColorStop(0, 'rgba(0,0,0,0.5)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    });
    this.shadowMaterial = new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false });

    this.visitors = STARTS.map((start, i) => {
      const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
      shadow.position.y = 0.045;
      // Keep the restored player's room and seat clear on a development reload.
      const occupied = (start.kind === 'exam' && start.roomCode === resumedRoom) ||
        (start.kind === 'sit' && (start.seatId === resumedSeat ||
          (resumedRoom && start.seatId.startsWith(`room-${resumedRoom}-`))));
      const spawn: StartSpec = occupied ? { kind: 'walk', node: 'recep-w', goal: 'out-w' } : start;
      const visitor = new Visitor(LOOKS[i % LOOKS.length], spawn, this.seats, shadow, i, parent);
      parent.add(visitor.root);
      return visitor;
    });
    // Place standing accompanying family members (like Dad in Pediatrics 102) immediately inside beside their spouse/child.
    STARTS.forEach((start, i) => {
      if (start.kind === 'walk' && start.followIndex !== undefined) {
        const companion = this.visitors[start.followIndex];
        if (companion && (companion.isSeatedOrTransitioning)) {
          this.visitors[i].followParent(10, companion);
        }
      }
    });
  }

  get seatedGynPatient() {
    for (const visitor of this.visitors) {
      const patient = visitor.seatedGynPatient;
      if (patient) return patient;
    }
    return null;
  }

  /** Rooms where a visitor is currently lying on the exam bed (closes privacy curtains & turns doctor). */
  getExamRooms(): Set<RoomCode> {
    const rooms = new Set<RoomCode>();
    for (const v of this.visitors) {
      const code = v.activeExamRoom;
      if (code) rooms.add(code);
    }
    return rooms;
  }

  /** Rooms where the doctor is actively seeing another patient (seated consultation or bed exam). */
  getBusyRooms(): Set<RoomCode> {
    const rooms = new Set<RoomCode>();
    for (const v of this.visitors) {
      const code = v.busyDoctorRoom;
      if (code) rooms.add(code);
    }
    return rooms;
  }

  /** Maps each busy doctor room to the active dummy patient's world head position (zero per-frame allocations). */
  getBusyPatientTargets(out = new Map<RoomCode, THREE.Vector3>()): Map<RoomCode, THREE.Vector3> {
    out.clear();
    this.busyPriority.clear();
    for (const v of this.visitors) {
      const code = v.busyDoctorRoom;
      if (!code) continue;
      // Prefer active bed exam (3), then seated adult (2), then seated child (1).
      const rank = v.activeExamRoom === code ? 3 : v.isAdultVisitor ? 2 : 1;
      if (rank <= (this.busyPriority.get(code) ?? 0)) continue;
      this.busyPriority.set(code, rank);
      let vec = this.busyTargetPool.get(code);
      if (!vec) {
        vec = new THREE.Vector3();
        this.busyTargetPool.set(code, vec);
      }
      out.set(code, v.headWorldPosition(vec));
    }
    return out;
  }

  /** Seat IDs currently occupied by visitors so the player never sits inside a visitor. */
  getOccupiedSeatIds(): Set<string> {
    const ids = new Set<string>();
    for (const v of this.visitors) {
      const id = v.occupiedSeatId;
      if (id) ids.add(id);
    }
    return ids;
  }

  /** Keeps the Reception-assigned doctor chamber empty and ready for the player. */
  setReservedRoom(roomCode: RoomCode | null): void {
    this.reservedRoom = roomCode;
    if (!roomCode) return;
    for (const visitor of this.visitors) {
      visitor.vacateIfRoom(roomCode);
    }
  }

  /** Whenever the player steps into a room (including via Q), block newcomers while keeping anyone seated or on the bed inside. */
  setPlayerRoom(roomCode: RoomCode | null): void {
    this.playerRoom = roomCode;
  }

  update(dt: number, player: Vec2 & { y?: number }): void {
    const blockedRooms = new Set<RoomCode>();
    if (this.reservedRoom) blockedRooms.add(this.reservedRoom);
    if (this.playerRoom) blockedRooms.add(this.playerRoom);
    // Track rooms occupied by ANY seated, lying, entering, or still-exiting patient/family so
    // outsiders never barge into an occupied chamber (strictly one patient/family per room),
    // while allowing the current occupant inside to proceed cleanly to their bed exam!
    const occupiedRooms = new Set<RoomCode>();
    for (const v of this.visitors) {
      const code = v.claimedRoom;
      if (code) occupiedRooms.add(code);
    }

    let p1Count = 0;
    let p2Count = 0;
    for (const v of this.visitors) {
      if (v.activePharmacyTarget === 'pharmacy-counter') p1Count += 1;
      else if (v.activePharmacyTarget === '2f-pharmacy-counter') p2Count += 1;
    }

    const playerY = player.y ?? 0;
    this.visitors.forEach((visitor, i) => {
      visitor.setAssignedPharmacy(
        p1Count === 0 ? 'pharmacy-counter' : p2Count === 0 ? '2f-pharmacy-counter' : null,
      );
      const start = STARTS[i];
      if (start && start.kind !== 'exam' && start.followIndex !== undefined) {
        const parentVisitor = this.visitors[start.followIndex];
        if (parentVisitor) {
          visitor.followParent(dt, parentVisitor);
          return;
        }
      }
      // Only compare walkers on the same elevation/floor so ground & first-floor visitors never push each other
      const others: Vec2[] = [];
      if (Math.abs(visitor.y - playerY) < 1.3) others.push(player);
      for (let j = 0; j < this.visitors.length; j += 1) {
        if (j === i) continue;
        const other = this.visitors[j];
        if (!other.isSeatedOrTransitioning && Math.abs(visitor.y - other.y) < 1.3) {
          others.push(other);
        }
      }
      visitor.update(dt, others, this.seats, blockedRooms, occupiedRooms);
      // Recompute live counts so two visitors finishing on the same tick never double-book a Pharmacy.
      p1Count = 0;
      p2Count = 0;
      for (const v of this.visitors) {
        if (v.activePharmacyTarget === 'pharmacy-counter') p1Count += 1;
        else if (v.activePharmacyTarget === '2f-pharmacy-counter') p2Count += 1;
      }
      // Keep `occupiedRooms` live mid-frame so two walkers reaching doorways on the same tick can't both claim a room.
      const newlyClaimed = visitor.claimedRoom;
      if (newlyClaimed) occupiedRooms.add(newlyClaimed);
    });

    // 2-pass symmetric hard separation solver (same floor only!) so NO two walkers ever overlap or pass inside each other.
    // Crucially: visitors entering/leaving a doctor chamber (`isPassingThroughDoor`) bypass the corridor ±5.9 X wall clamp
    // so they walk smoothly straight through the open sliding glass door instead of getting pinned outside!
    const MIN_GAP = 0.78;
    const isCompanion = (idx: number) => {
      const s = STARTS[idx];
      return Boolean(s && s.kind !== 'exam' && s.followIndex !== undefined);
    };
    const isWalker = (v: Visitor, idx: number) =>
      !v.isSeatedOrTransitioning &&
      !v.isOnStairs &&
      !v.isPassingThroughDoor &&
      !(isCompanion(idx) && Math.abs(v.x) > 5.8);
    for (let pass = 0; pass < 2; pass += 1) {
      for (let i = 0; i < this.visitors.length; i += 1) {
        const a = this.visitors[i];
        if (!isWalker(a, i)) continue;
        for (let j = i + 1; j < this.visitors.length; j += 1) {
          const b = this.visitors[j];
          if (!isWalker(b, j) || Math.abs(a.y - b.y) > 1.2) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const gap = Math.hypot(dx, dz);
          if (gap >= MIN_GAP) continue;
          const nx = gap > 1e-4 ? dx / gap : 1;
          const nz = gap > 1e-4 ? dz / gap : 0;
          const push = (MIN_GAP - gap) * 0.5;
          a.x -= nx * push;
          a.z -= nz * push;
          b.x += nx * push;
          b.z += nz * push;
        }
        // Keep free corridor walkers & accompanying children strictly inside walls on ALL floors (zero wall clipping!).
        if (a.z < 2.6 && a.z > -14.0 && !a.isOnStair2F) {
          if (a.isInsidePharmacyZone) {
            a.x = Math.min(11.95, a.x);
            a.z = Math.max(-12.45, Math.min(-9.25, a.z));
          } else {
            const onStair2Entry = a.floor === 1 && a.x <= -5.2 && a.z >= STAIRCASE_2F.minZ && a.z <= STAIRCASE_2F.maxZ;
            const on2FWestWalkway = a.floor === 2 && a.x <= -5.2 && a.z >= STAIRCASE_2F.minZ && a.z <= -8.6;
            const minX = onStair2Entry || on2FWestWalkway ? -14.2 : -5.9;
            a.x = Math.max(minX, Math.min(5.9, a.x));
            const minZ = onStair2Entry || on2FWestWalkway ? STAIRCASE_2F.minZ + 0.3 : a.floor >= 1 ? -12.95 : -13.45;
            a.z = Math.max(minZ, a.z);
          }
          keepOutsideStairBox(a);
          keepOutsideSofasAndChairs(a, a.floor);
        }
        keepOutsideDesks(a, a.floor);
        a.root.position.set(a.x, a.y, a.z);
      }
    }
  }

  dispose(): void {
    this.visitors.forEach((visitor) => visitor.dispose());
    disposeVisitorTemplates();
    this.shadowGeometry.dispose();
    this.shadowMaterial.map?.dispose();
    this.shadowMaterial.dispose();
  }
}

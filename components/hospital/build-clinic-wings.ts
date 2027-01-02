import * as THREE from 'three';
import { DoctorRig3D } from './DoctorRig3D';
import {
  GROUND_ROOMS, ROOM_DOOR_WIDTH, STAIRWELL, UROLOGY_SIDE_CHAIR_RISE, WING_CEILING, doctorChairYaw, roomDoorCollider,
  type Collider, type HospitalRoom,
} from './hospital-layout';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { addMedicalCupboard, addMonitor, addOfficeChair, addOfficeChairBase, addVisitorChair, buildOfficeChairUpper } from './furniture';
import { buildExamHook, buildGynecologyStation, EXAM_HOOKS } from './gynecology-chair';
import { RoomCurtain } from './RoomCurtain';
import { UROLOGY_BEDSIDE_TRAY } from './UrologySpecimenDelivery';
import { StaticBatch, fitText, signMesh, type HospitalMaterials } from './scene-kit';

export interface FloorPerson {
  x: number;
  z: number;
  y?: number;
}

const flat = { cast: false };
const DOOR_HEIGHT = 2.4;
const GLASS_TOP = 2.9;
const DOOR_TRAVEL = 1.32;
const DOOR_RANGE = 1.9;
/** Doctors stand on the consultation rug, whose top is at this height. */
const RUG_TOP = 0.022;

/** Single sliding glass leaf on a consultation room; opens for anyone standing near it. */
export class RoomDoor {
  readonly collider: Collider;
  private readonly leaf = new THREE.Group();
  private progress = 0;

  constructor(parent: THREE.Object3D, m: HospitalMaterials, private readonly room: HospitalRoom) {
    this.collider = roomDoorCollider(room);
    const batch = new StaticBatch();
    const w = ROOM_DOOR_WIDTH;
    batch.box(m.glass, 0.012, DOOR_HEIGHT - 0.14, w - 0.08, 0, 0.08, 0, { cast: false, receive: false });
    for (const z of [-1, 1]) batch.box(m.aluminium, 0.035, DOOR_HEIGHT - 0.03, 0.05, 0, 0.01, z * (w / 2 - 0.025), flat);
    for (const y of [0.01, DOOR_HEIGHT - 0.08]) batch.box(m.aluminium, 0.035, 0.06, w - 0.1, 0, y, 0, flat);
    for (const x of [-0.045, 0.045]) batch.box(m.steel, 0.02, 0.7, 0.025, x, 0.8, w / 2 - 0.12, flat);
    batch.flush(this.leaf);
    this.leaf.add(createNameplate(room));
    parent.add(this.leaf);
    this.applyPose();
  }

  get isPassable(): boolean {
    return this.progress > 0.6;
  }

  update(
    dt: number,
    people: readonly FloorPerson[],
    privacyLocked = false,
    overridePerson: FloorPerson | null = null,
    playerCheckInBlocked: FloorPerson | null = null,
  ): void {
    const { x, z, floorY } = { x: this.room.door.x, z: this.room.door.z, floorY: this.room.floorY };
    const { side } = this.room;
    const near = people.some((p) => {
      if (Math.abs((p.y ?? 0) - floorY) >= 1.8) return false;
      if (Math.hypot(p.x - x, p.z - z) >= DOOR_RANGE) return false;
      // Player who pressed Q can always enter regardless of privacy curtain or Reception check-in.
      if (overridePerson && p === overridePerson) return true;
      const inside = side === -1 ? p.x < x : p.x > x;
      // While privacy curtain is closed, keep all outsiders out (allow exiting from inside).
      if (privacyLocked) return inside;
      // Before Reception check-in, block only the player from entering (NPC visitors keep moving normally).
      if (playerCheckInBlocked && p === playerCheckInBlocked) return inside;
      return true;
    });
    const next = THREE.MathUtils.clamp(this.progress + (near ? dt / 0.8 : -dt / 1.3), 0, 1);
    if (next === this.progress) return;
    this.progress = next;
    this.applyPose();
  }

  private applyPose(): void {
    const { side, door, floorY } = this.room;
    const eased = THREE.MathUtils.smootherstep(this.progress, 0, 1);
    this.leaf.position.set(door.x + side * 0.09, floorY, door.z - eased * DOOR_TRAVEL);
  }
}

function createNameplate(room: HospitalRoom): THREE.Mesh {
  const { doctor, facing } = room;
  const plate = signMesh(0.92, 0.52, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = doctor.accent;
    ctx.fillRect(0, 0, w * 0.3, h);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    fitText(ctx, room.code, w * 0.15, h * 0.6, w * 0.25, h * 0.3, 700);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#111827';
    fitText(ctx, doctor.department, w * 0.35, h * 0.33, w * 0.6, h * 0.17, 700);
    ctx.fillStyle = '#374151';
    fitText(ctx, doctor.name, w * 0.35, h * 0.58, w * 0.6, h * 0.135, 600);
    ctx.fillStyle = '#6b7280';
    fitText(ctx, doctor.specialty, w * 0.35, h * 0.78, w * 0.6, h * 0.11, 500);
  }, { density: 640 });
  plate.position.set(facing * 0.012, 1.55, 0);
  plate.rotation.y = (facing * Math.PI) / 2;
  return plate;
}

export function addHangingSign(parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials, room: HospitalRoom): void {
  const x = room.side * 5.35;
  const z = room.door.z;
  const baseY = room.floorY;
  batch.box(m.black, 1.94, 0.44, 0.05, x, baseY + 2.6, z, flat);
  for (const dx of [-0.75, 0.75]) batch.box(m.steel, 0.012, WING_CEILING - 3.04, 0.012, x + dx, baseY + 3.04, z, flat);
  for (const face of [-1, 1]) {
    const sign = signMesh(1.9, 0.4, (ctx, w, h) => {
      ctx.fillStyle = '#f9fafb';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = room.doctor.accent;
      ctx.fillRect(0, 0, w * 0.27, h);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      fitText(ctx, room.code, w * 0.135, h * 0.7, w * 0.22, h * 0.56, 700);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#111827';
      fitText(ctx, room.doctor.department, w * 0.31, h * 0.65, w * 0.65, h * 0.42, 700);
    });
    sign.position.set(x, baseY + 2.82, z + face * 0.028);
    if (face === -1) sign.rotation.y = Math.PI;
    parent.add(sign);
  }
}

export function addGlassFront(batch: StaticBatch, m: HospitalMaterials, safetyBand: THREE.Material, room: HospitalRoom): void {
  const { door, bounds, floorY: y0 } = room;
  const half = ROOM_DOOR_WIDTH / 2;
  const x = door.x;
  const glassOptions = { cast: false, receive: false };
  const spans: [number, number][] = [[bounds.minZ, door.z - half], [door.z + half, bounds.maxZ]];
  for (const [a, b] of spans) {
    const length = b - a;
    const mid = (a + b) / 2;
    batch.box(m.glass, 0.016, GLASS_TOP - 0.1, length, x, y0 + 0.1, mid, glassOptions);
    batch.box(safetyBand, 0.02, 0.05, length, x, y0 + 1.025, mid, glassOptions);
    batch.box(m.aluminium, 0.08, 0.1, length, x, y0, mid, flat);
    for (const z of [a + 0.03, mid, b - 0.03]) batch.box(m.aluminium, 0.07, GLASS_TOP, 0.06, x, y0, z, flat);
  }
  const depth = bounds.maxZ - bounds.minZ;
  batch.box(m.glass, 0.016, GLASS_TOP - DOOR_HEIGHT, ROOM_DOOR_WIDTH, x, y0 + DOOR_HEIGHT, door.z, glassOptions);
  batch.box(m.aluminium, 0.09, 0.07, ROOM_DOOR_WIDTH, x, y0 + DOOR_HEIGHT, door.z, flat);
  batch.box(m.white, 0.12, WING_CEILING - GLASS_TOP, depth, x, y0 + GLASS_TOP, door.z, flat);
  batch.box(m.aluminium, 0.13, 0.05, depth, x, y0 + GLASS_TOP, door.z, flat);
}

function addUrologyDeskSupplies(parent: THREE.Object3D, room: HospitalRoom): void {
  const supplies = new THREE.Group();
  supplies.name = 'room-' + room.code + '-desk-supplies';
  supplies.position.set(room.desk.x + 0.18, room.floorY + 0.76, room.desk.z + 0.07);

  const tray = new THREE.Mesh(new RoundedBoxGeometry(0.37, 0.014, 0.36, 2, 0.006),
    new THREE.MeshStandardMaterial({ color: 0xb7c8cc, roughness: 0.74 }));
  tray.position.y = 0.007;
  tray.receiveShadow = true;
  supplies.add(tray);

  const jarBody = new THREE.CylinderGeometry(0.035, 0.031, 0.076, 20);
  const jarLid = new THREE.CylinderGeometry(0.039, 0.039, 0.017, 24);
  const jarPlastic = new THREE.MeshStandardMaterial({
    color: 0xd9eef0, transparent: true, opacity: 0.64, depthWrite: false, roughness: 0.43,
  });
  const lidPlastic = new THREE.MeshStandardMaterial({ color: 0x177a79, roughness: 0.68 });
  const labelPaper = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  const jarLabel = new THREE.BoxGeometry(0.002, 0.023, 0.042);

  for (const [index, [x, z]] of [[0.096, -0.112], [0.099, -0.001], [-0.01, -0.093]].entries()) {
    const jar = new THREE.Group();
    jar.name = 'room-' + room.code + '-specimen-container-' + (index + 1);
    jar.position.set(x, 0.014, z);
    const body = new THREE.Mesh(jarBody, jarPlastic);
    body.position.y = 0.038;
    const lid = new THREE.Mesh(jarLid, lidPlastic);
    lid.name = 'sample-lid';
    if (!index) {
      const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.029, 1, 24),
        new THREE.MeshStandardMaterial({ color: 0xfffdf2 }));
      fill.name = 'sample-fill';
      fill.visible = false;
      jar.add(fill);
    }
    lid.position.y = 0.080;
    lid.castShadow = true;
    const label = new THREE.Mesh(jarLabel, labelPaper);
    label.position.set(0.033, 0.041, 0);
    jar.add(body, lid, label);
    supplies.add(jar);
  }

  const gel = new THREE.Group();
  gel.name = 'room-' + room.code + '-exam-gel';
  gel.position.set(-0.078, 0.014, 0.095);
  const bottle = new THREE.Mesh(new RoundedBoxGeometry(0.064, 0.126, 0.095, 3, 0.017),
    new THREE.MeshStandardMaterial({ color: 0x286c99, roughness: 0.47 }));
  bottle.position.y = 0.063;
  bottle.castShadow = true;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.022, 16), labelPaper);
  cap.position.y = 0.132;
  const label = signMesh(0.079, 0.054, (ctx, width, height) => {
    ctx.fillStyle = '#f0fdfa';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#115e59';
    ctx.textAlign = 'center';
    fitText(ctx, 'EXAM GEL', width / 2, height * 0.66, width * 0.87, height * 0.42, 700);
  }, { density: 1800 });
  label.position.set(0.033, 0.065, 0);
  label.rotation.y = Math.PI / 2;
  gel.add(bottle, cap, label);
  supplies.add(gel);
  parent.add(supplies);

  const standX = room.code === '103' ? -13.03 : room.couch.x + room.facing * 0.79;
  const standZ = room.code === '103' ? -11.17 : room.couch.z + 0.43;
  const stand = new THREE.Group();
  stand.position.set(standX, room.floorY, standZ);
  const steel = new THREE.MeshStandardMaterial({ color: 0x9eaeb4, metalness: 0.58, roughness: 0.38 });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.94, 12), steel);
  mast.position.y = 0.47;
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.035, 0.25, 2, 0.012), steel);
  base.position.y = 0.0175;
  const standTop = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.025, 0.22, 2, 0.009), steel);
  standTop.position.y = 0.9525;
  const trayAnchor = new THREE.Object3D();
  trayAnchor.name = UROLOGY_BEDSIDE_TRAY.replace('302', room.code);
  trayAnchor.position.y = 0.965;
  stand.add(base, mast, standTop, trayAnchor);
  parent.add(stand);
}

export function addRoomInterior(parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials, room: HospitalRoom): THREE.Group | null {
  const { desk, center, couch, side, facing, bounds, officeChair, floorY: y0 } = room;
  // Desk with a modesty panel towards the patient.
  batch.box(m.oakPlain, 0.8, 0.04, 1.9, desk.x, y0 + 0.72, desk.z);
  batch.box(m.white, 0.03, 0.62, 1.7, desk.x + facing * 0.3, y0 + 0.1, desk.z);
  for (const dz of [-0.9, 0.9]) batch.box(m.white, 0.7, 0.72, 0.05, desk.x, y0, desk.z + dz);
  addMonitor(batch, m, desk.x + facing * 0.12, y0 + 0.76, desk.z - 0.6, (-facing * Math.PI) / 2);
  batch.box(m.white, 0.3, 0.015, 0.21, desk.x, y0 + 0.76, desk.z + 0.5, { rotY: 0.15 });
  // Place furniture directly using a local group when on the first floor (furniture helpers assume y=0)
  const roomFurn = y0 === 0 ? batch : new StaticBatch();
  const chairRestYaw = room.doctorSeated ? doctorChairYaw(room) : (facing * Math.PI) / 2 + facing * 0.35;
  let swivelChair: THREE.Group | null = null;
  if (room.doctorSeated) {
    // Fixed 5-star base on the floor + rotatable upper seat/back/armrests that swivel with the doctor.
    addOfficeChairBase(roomFurn, m, officeChair.x, officeChair.z, chairRestYaw);
    swivelChair = buildOfficeChairUpper(m);
    swivelChair.position.set(officeChair.x, y0, officeChair.z);
    swivelChair.rotation.y = chairRestYaw;
    parent.add(swivelChair);
  } else {
    addOfficeChair(roomFurn, m, officeChair.x, officeChair.z, chairRestYaw);
  }
  room.chairs.forEach((chair, idx) => {
    // Extra side consultation chair (Room 302 idx 2) faces the seated doctor directly instead of the back wall.
    const rotY =
      room.code === '302' && idx === 2
        ? Math.atan2(room.doctorSpot.x - chair.x, room.doctorSpot.z - chair.z)
        : (-facing * Math.PI) / 2;
    const rise = room.code === '302' && idx === 2 ? UROLOGY_SIDE_CHAIR_RISE : 0;
    addVisitorChair(roomFurn, m, chair.x, chair.z, rotY, rise);
  });
  if (roomFurn !== batch) {
    const furnGroup = new THREE.Group();
    furnGroup.position.y = y0;
    roomFurn.flush(furnGroup);
    parent.add(furnGroup);
  }

  // Room 103 (Gynecology): full modern reclining examination chair (headrest on LEFT/+Z side),
  // padded clinician exam stool, and rolling stainless Mayo instrument trolley on RIGHT/-Z side.
  if (room.code === '103') {
    const station = buildGynecologyStation(m, y0);
    parent.add(station.group);
  } else {
    // Exam couch along the far wall with a flush soft pillow (never covers the lying patient's face!) and paper sheet.
    batch.box(m.white, 0.62, 0.5, 1.8, couch.x, y0 + 0.05, couch.z);
    batch.box(m.vinyl, 0.7, 0.1, 1.95, couch.x, y0 + 0.55, couch.z);
    batch.add(m.white, new RoundedBoxGeometry(0.48, 0.075, 0.34, 2, 0.025), couch.x, y0 + 0.688, couch.z - 0.74);
    batch.box(m.white, 0.48, 0.006, 1.32, couch.x, y0 + 0.651, couch.z + 0.2, flat);
  }

  // Stocked medical supply cupboard on the left side of the bed, front facing the bed directly.
  addMedicalCupboard(batch, m, room.cupboard.x, y0, room.cupboard.z, room.cupboard.rotY);

  if (room.code === '302' || room.code === '103') {
    addUrologyDeskSupplies(parent, room);
    const sink = new THREE.Group();
    sink.position.set(side * 12.2, y0 + 0.89, bounds.minZ + 0.215);
    parent.add(sink);
    const chrome = new THREE.MeshStandardMaterial({ color: 0xb5c4d0, metalness: 0.45, roughness: 0.24 });
    const ceramic = new THREE.MeshStandardMaterial({ color: 0xf1f7fa });
    function fixture(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) {
      const part = new THREE.Mesh(geometry, material);
      part.position.set(x, y, z);
      sink.add(part);
      return part;
    }
    fixture(new RoundedBoxGeometry(0.54, 0.018, 0.31, 3, 0.009), ceramic, 0, 0.009, 0);
    for (const sign of [-1, 1]) {
      fixture(new RoundedBoxGeometry(0.56, 0.09, 0.028, 3, 0.012), ceramic, 0, 0.045, sign * 0.15);
      fixture(new RoundedBoxGeometry(0.028, 0.09, 0.3, 3, 0.012), ceramic, sign * 0.266, 0.045, 0);
    }
    fixture(new THREE.CylinderGeometry(0.026, 0.026, 0.005), chrome, 0, 0.019, 0);
    const tap = new THREE.CatmullRomCurve3([[0,0,-0.18],[0,0.23,-0.18],[0,0.29,-0.1],[0,0.27,0],[0,0.23,0]]
      .map(([x,y,z]) => new THREE.Vector3(x,y,z)));
    fixture(new THREE.TubeGeometry(tap, 32, 0.014, 12, false), chrome, 0, 0, 0);
    const water = fixture(new THREE.CylinderGeometry(0.008, 0.011, 0.213, 10),
      new THREE.MeshStandardMaterial({ color: 0x84dfff, transparent: true, opacity: 0.74 }), 0, 0.125, 0);
    water.name = 'room-' + room.code + '-water';
    water.visible = false;
    fixture(new RoundedBoxGeometry(0.08, 0.145, 0.08, 3, 0.014), m.frame, 0.38, 0.073, 0);
    fixture(new THREE.CylinderGeometry(0.012, 0.012, 0.04), chrome, 0.38, 0.16, 0);
    fixture(new THREE.BoxGeometry(0.066, 0.012, 0.02), chrome, 0.36, 0.18, 0);
    if (room.code === '302') for (const hook of EXAM_HOOKS) {
      if (hook.room === room.code) parent.add(buildExamHook(m, hook, y0));
    }
  }

  // Storage on the north partition, consultation rug and LED panel.
  batch.box(m.white, 1.5, 0.85, 0.36, side * 12.2, y0, bounds.minZ + 0.18);
  batch.box(m.oakPlain, 1.54, 0.04, 0.4, side * 12.2, y0 + 0.85, bounds.minZ + 0.2);
  batch.box(m.white, 1.5, 0.6, 0.3, side * 12.2, y0 + 1.6, bounds.minZ + 0.15);
  batch.box(m.rug, 3.6, 0.018, 2.9, desk.x + facing * 0.4, y0 + 0.004, desk.z, flat);
  batch.box(m.lightPanel, 2.4, 0.03, 0.9, center.x, y0 + WING_CEILING - 0.07, center.z, flat);
  batch.box(m.aluminium, 2.5, 0.02, 1.0, center.x, y0 + WING_CEILING - 0.06, center.z, flat);

  const title = signMesh(2.3, 0.42, (ctx, w, h) => {
    ctx.fillStyle = room.doctor.accent;
    ctx.textAlign = 'center';
    fitText(ctx, room.doctor.department, w / 2, h * 0.7, w * 0.94, h * 0.62, 700);
  }, { transparent: true });
  title.position.set(side * 14.48, y0 + 2.3, center.z);
  title.rotation.y = (facing * Math.PI) / 2;
  parent.add(title);
  return swivelChair;
}

/** Coloured floor line from the corridor spine to each room door, ending in chevrons. */
function addWayfinding(batch: StaticBatch, accent: THREE.Material, room: HospitalRoom): void {
  const { side, door } = room;
  batch.box(accent, 2.5, 0.03, 0.1, side * 2.85, 0.004, door.z, flat);
  for (const offset of [4.5, 4.95, 5.4]) {
    for (const arm of [-1, 1]) {
      batch.box(accent, 0.4, 0.03, 0.09, side * offset, 0.004, door.z + arm * 0.13,
        { ...flat, rotY: side * arm * (Math.PI / 4) });
    }
  }
}

function addCorridorShell(batch: StaticBatch, m: HospitalMaterials): void {
  // Split ceiling around the central stairwell cutout so climbing the stairs has full open headroom.
  const leftW = STAIRWELL.minX - -15.1;
  const rightW = 15.1 - STAIRWELL.maxX;
  const southLen = 2.8 - STAIRWELL.maxZ;
  const northLen = STAIRWELL.minZ - -14.3;
  const wellW = STAIRWELL.maxX - STAIRWELL.minX;
  // Thin ceiling plane flush beneath the First Floor terrazzo slab (Y=3.40..3.65) to avoid Z-fighting.
  batch.box(m.ceiling, leftW, 0.04, 17.1, -15.1 + leftW / 2, WING_CEILING - 0.04, -5.75);
  batch.box(m.ceiling, rightW, 0.04, 17.1, STAIRWELL.maxX + rightW / 2, WING_CEILING - 0.04, -5.75);
  batch.box(m.ceiling, wellW, 0.04, southLen, 0, WING_CEILING - 0.04, STAIRWELL.maxZ + southLen / 2);
  batch.box(m.ceiling, wellW, 0.04, northLen, 0, WING_CEILING - 0.04, -14.3 + northLen / 2);

  for (const z of [0.6, -2.4, -5.4, -8.4, -11.4]) {
    batch.box(m.lightPanel, 0.3, 0.02, 2.0, -4.1, WING_CEILING - 0.06, z, flat);
    batch.box(m.lightPanel, 0.3, 0.02, 2.0, 4.1, WING_CEILING - 0.06, z, flat);
  }
  batch.box(m.floorBand, 0.36, 0.018, 16.4, -3.4, 0.004, -5.9, flat);
  batch.box(m.floorBand, 0.36, 0.018, 16.4, 3.4, 0.004, -5.9, flat);

  // Daylit window at the north end gives the corridor a focal point.
  const z = -14.08;
  batch.box(m.daylight, 7, 1.9, 0.02, 0, 0.95, z, flat);
  for (let x = -3.5; x <= 3.5; x += 1.75) batch.box(m.frame, 0.06, 1.96, 0.07, x, 0.92, z + 0.01, flat);
  for (const y of [0.9, 2.85]) batch.box(m.frame, 7.06, 0.06, 0.07, 0, y, z + 0.01, flat);
}

export function buildClinicWings(
  parent: THREE.Object3D,
  m: HospitalMaterials,
): { doors: RoomDoor[]; curtains: RoomCurtain[]; doctors: DoctorRig3D[]; swivelChairs: Map<string, THREE.Group> } {
  const batch = new StaticBatch();
  addCorridorShell(batch, m);
  const safetyBand = new THREE.MeshStandardMaterial({
    color: '#eef4f6', roughness: 0.9, transparent: true, opacity: 0.22, depthWrite: false,
  });
  const doors: RoomDoor[] = [];
  const curtains: RoomCurtain[] = [];
  const doctors: DoctorRig3D[] = [];
  const swivelChairs = new Map<string, THREE.Group>();
  GROUND_ROOMS.forEach((room, i) => {
    const accent = new THREE.MeshStandardMaterial({ color: room.doctor.accent, roughness: 0.6 });
    addGlassFront(batch, m, safetyBand, room);
    const swivel = addRoomInterior(parent, batch, m, room);
    if (swivel) swivelChairs.set(room.code, swivel);
    addHangingSign(parent, batch, m, room);
    addWayfinding(batch, accent, room);
    doors.push(new RoomDoor(parent, m, room));
    curtains.push(new RoomCurtain(parent, m, room, room.code === '202' || room.code === '103'));

    const doctor = new DoctorRig3D(room.code, i + 1, {
      startSeated: room.doctorSeated,
      hasClipboard: !room.doctorSeated,
    });
    doctor.object.position.set(room.doctorSpot.x, RUG_TOP, room.doctorSpot.z);
    doctor.object.rotation.y = (room.facing * Math.PI) / 2;
    doctor.captureRestPose();
    doctors.push(doctor);
    parent.add(doctor.object);
  });
  batch.flush(parent);
  return { doors, curtains, doctors, swivelChairs };
}

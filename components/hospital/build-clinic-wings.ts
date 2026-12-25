import * as THREE from 'three';
import { ROOMS, ROOM_DOOR_WIDTH, WING_CEILING, roomDoorCollider, type Collider, type HospitalRoom, type Vec2 } from './hospital-layout';
import { addMonitor, addStaffLowerBody, addVisitorChair } from './furniture';
import { StaticBatch, cutoutMesh, fitText, signMesh, type HospitalMaterials } from './scene-kit';

const flat = { cast: false };
const DOOR_HEIGHT = 2.4;
const GLASS_TOP = 2.9;
const DOOR_TRAVEL = 1.32;
const DOOR_RANGE = 1.9;
const STAFF_BASE_Y = 0.57;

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

  update(dt: number, people: readonly Vec2[]): void {
    const { x, z } = this.room.door;
    const near = people.some((p) => Math.hypot(p.x - x, p.z - z) < DOOR_RANGE);
    const next = THREE.MathUtils.clamp(this.progress + (near ? dt / 0.8 : -dt / 1.3), 0, 1);
    if (next === this.progress) return;
    this.progress = next;
    this.applyPose();
  }

  private applyPose(): void {
    const { side, door } = this.room;
    const eased = THREE.MathUtils.smootherstep(this.progress, 0, 1);
    this.leaf.position.set(door.x + side * 0.09, 0, door.z - eased * DOOR_TRAVEL);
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

function addHangingSign(parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials, room: HospitalRoom): void {
  const x = room.side * 5.35;
  const z = room.door.z;
  batch.box(m.black, 1.94, 0.44, 0.05, x, 2.6, z, flat);
  for (const dx of [-0.75, 0.75]) batch.box(m.steel, 0.012, WING_CEILING - 3.04, 0.012, x + dx, 3.04, z, flat);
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
    sign.position.set(x, 2.82, z + face * 0.028);
    if (face === -1) sign.rotation.y = Math.PI;
    parent.add(sign);
  }
}

function addGlassFront(batch: StaticBatch, m: HospitalMaterials, accent: THREE.Material, room: HospitalRoom): void {
  const { door, bounds } = room;
  const half = ROOM_DOOR_WIDTH / 2;
  const x = door.x;
  const glassOptions = { cast: false, receive: false };
  const spans: [number, number][] = [[bounds.minZ, door.z - half], [door.z + half, bounds.maxZ]];
  for (const [a, b] of spans) {
    const length = b - a;
    const mid = (a + b) / 2;
    batch.box(m.glass, 0.016, GLASS_TOP - 0.1, length, x, 0.1, mid, glassOptions);
    batch.box(m.frosted, 0.02, 0.62, length, x, 0.1, mid, glassOptions);
    batch.box(accent, 0.024, 0.035, length, x, 0.74, mid, flat);
    batch.box(m.aluminium, 0.08, 0.1, length, x, 0, mid, flat);
    for (const z of [a + 0.03, mid, b - 0.03]) batch.box(m.aluminium, 0.07, GLASS_TOP, 0.06, x, 0, z, flat);
  }
  const depth = bounds.maxZ - bounds.minZ;
  batch.box(m.glass, 0.016, GLASS_TOP - DOOR_HEIGHT, ROOM_DOOR_WIDTH, x, DOOR_HEIGHT, door.z, glassOptions);
  batch.box(m.aluminium, 0.09, 0.07, ROOM_DOOR_WIDTH, x, DOOR_HEIGHT, door.z, flat);
  batch.box(m.white, 0.12, WING_CEILING - GLASS_TOP, depth, x, GLASS_TOP, door.z, flat);
  batch.box(accent, 0.13, 0.05, depth, x, GLASS_TOP, door.z, flat);
}

function addRoomInterior(
  parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials, accent: THREE.Material, room: HospitalRoom,
): void {
  const { desk, center, couch, side, facing, bounds } = room;
  // Desk with a modesty panel towards the patient.
  batch.box(m.oakPlain, 0.8, 0.04, 1.9, desk.x, 0.72, desk.z);
  batch.box(m.white, 0.03, 0.62, 1.7, desk.x + facing * 0.3, 0.1, desk.z);
  for (const dz of [-0.9, 0.9]) batch.box(m.white, 0.7, 0.72, 0.05, desk.x, 0, desk.z + dz);
  addMonitor(batch, m, desk.x + facing * 0.12, 0.76, desk.z - 0.6, (-facing * Math.PI) / 2);
  batch.box(m.white, 0.3, 0.015, 0.21, desk.x, 0.76, desk.z + 0.5, { rotY: 0.15 });
  addStaffLowerBody(batch, m, room.doctorSpot.x, room.doctorSpot.z, STAFF_BASE_Y);
  for (const chair of room.chairs) addVisitorChair(batch, m, chair.x, chair.z, (-facing * Math.PI) / 2);

  // Exam couch along the far wall with a raised headrest and paper roll.
  batch.box(m.white, 0.62, 0.5, 1.8, couch.x, 0.05, couch.z);
  batch.box(m.vinyl, 0.7, 0.1, 1.95, couch.x, 0.55, couch.z);
  batch.box(m.vinyl, 0.66, 0.09, 0.5, couch.x, 0.7, couch.z - 0.68, { rotX: 0.3 });
  batch.box(m.white, 0.46, 0.006, 1.3, couch.x, 0.651, couch.z + 0.2, flat);

  // Storage on the north partition, consultation rug, accent band and LED panel.
  batch.box(m.white, 1.5, 0.85, 0.36, side * 12.2, 0, bounds.minZ + 0.18);
  batch.box(m.oakPlain, 1.54, 0.04, 0.4, side * 12.2, 0.85, bounds.minZ + 0.2);
  batch.box(m.white, 1.5, 0.6, 0.3, side * 12.2, 1.6, bounds.minZ + 0.15);
  batch.box(m.rug, 3.6, 0.018, 2.9, desk.x + facing * 0.4, 0.004, desk.z, flat);
  batch.box(accent, 0.02, 0.09, 4.8, side * 14.485, 1.22, center.z, flat);
  batch.box(m.lightPanel, 2.4, 0.03, 0.9, center.x, WING_CEILING - 0.03, center.z, flat);
  batch.box(m.aluminium, 2.5, 0.02, 1.0, center.x, WING_CEILING - 0.02, center.z, flat);

  const title = signMesh(2.3, 0.42, (ctx, w, h) => {
    ctx.fillStyle = room.doctor.accent;
    ctx.textAlign = 'center';
    fitText(ctx, room.doctor.department, w / 2, h * 0.7, w * 0.94, h * 0.62, 700);
  }, { transparent: true });
  title.position.set(side * 14.48, 2.3, center.z);
  title.rotation.y = (facing * Math.PI) / 2;
  parent.add(title);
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
  batch.box(m.ceiling, 30.2, 0.2, 17.1, 0, WING_CEILING, -5.75);
  for (const z of [0.6, -2.4, -5.4, -8.4, -11.4]) {
    batch.box(m.lightPanel, 0.3, 0.02, 2.0, -1.6, WING_CEILING - 0.02, z, flat);
    batch.box(m.lightPanel, 0.3, 0.02, 2.0, 1.6, WING_CEILING - 0.02, z, flat);
  }
  batch.box(m.floorBand, 0.36, 0.018, 16.4, -1.6, 0.004, -5.9, flat);
  batch.box(m.floorBand, 0.36, 0.018, 16.4, 1.6, 0.004, -5.9, flat);

  // Daylit window at the north end gives the corridor a focal point.
  const z = -14.08;
  batch.box(m.daylight, 7, 1.9, 0.02, 0, 0.95, z, flat);
  for (let x = -3.5; x <= 3.5; x += 1.75) batch.box(m.frame, 0.06, 1.96, 0.07, x, 0.92, z + 0.01, flat);
  for (const y of [0.9, 2.85]) batch.box(m.frame, 7.06, 0.06, 0.07, 0, y, z + 0.01, flat);
}

export function buildClinicWings(
  parent: THREE.Object3D,
  loader: THREE.TextureLoader,
  m: HospitalMaterials,
): { doors: RoomDoor[]; doctors: THREE.Mesh[] } {
  const batch = new StaticBatch();
  addCorridorShell(batch, m);
  const doors: RoomDoor[] = [];
  const doctors: THREE.Mesh[] = [];
  for (const room of ROOMS) {
    const accent = new THREE.MeshStandardMaterial({ color: room.doctor.accent, roughness: 0.6 });
    addGlassFront(batch, m, accent, room);
    addRoomInterior(parent, batch, m, accent, room);
    addHangingSign(parent, batch, m, room);
    addWayfinding(batch, accent, room);
    doors.push(new RoomDoor(parent, m, room));

    // Tucked in close to the desk so its top hides the photo's cut edge from standing and seated eye level.
    const doctor = cutoutMesh(loader, room.doctor.avatarUrl, 1.06);
    doctor.position.set(room.doctorSpot.x + room.facing * 0.14, STAFF_BASE_Y, room.doctorSpot.z);
    doctor.rotation.y = (room.facing * Math.PI) / 2;
    doctors.push(doctor);
    parent.add(doctor);
  }
  batch.flush(parent);
  return { doors, doctors };
}

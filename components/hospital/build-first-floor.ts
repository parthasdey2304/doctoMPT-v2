import * as THREE from 'three';
import { DoctorRig3D } from './DoctorRig3D';
import {
  FIRST_FLOOR_CEILING, FIRST_FLOOR_FURNITURE, FIRST_FLOOR_ROOMS, FIRST_FLOOR_SLAB, FIRST_FLOOR_WALL_COLLIDERS, FIRST_FLOOR_Y,
  ROOM_GLASS_X, STAIRCASE, STAIRWELL, WING_CEILING,
} from './hospital-layout';
import { RoomDoor, addGlassFront, addHangingSign, addRoomInterior } from './build-clinic-wings';
import { addFurniture } from './furniture';
import { RoomCurtain } from './RoomCurtain';
import { SIGN_FONT, StaticBatch, fitText, signMesh, type HospitalMaterials } from './scene-kit';

const flat = { cast: false };
const glassOpt = { cast: false, receive: false };
const RUG_TOP = 0.022;

/** Grand terrazzo-and-oak straight staircase rising North (-Z) from Y=0 to Y=FIRST_FLOOR_Y. */
function addStaircase(parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials): void {
  const { minX, maxX, startZ, endZ, width, steps, railHalf } = STAIRCASE;
  const run = startZ - endZ;
  const stepRise = FIRST_FLOOR_Y / steps;
  const stepDepth = run / steps;

  // Solid steps with oak risers, terrazzo treads, and crisp steel anti-slip nosing strips.
  for (let i = 0; i < steps; i += 1) {
    const zCenter = startZ - (i + 0.5) * stepDepth;
    const topY = (i + 1) * stepRise;
    // Solid backing underneath so the staircase looks architectural from every ground-floor angle
    batch.box(m.white, width - 0.08, topY - 0.05, stepDepth + 0.02, 0, 0, zCenter);
    batch.box(m.oakPlain, width, 0.05, stepDepth + 0.04, 0, topY - 0.05, zCenter);
    batch.box(m.steel, width - 0.04, 0.008, 0.045, 0, topY, zCenter + stepDepth / 2 - 0.02, flat);
  }

  // Smooth sloped side stringers & tempered glass handrails
  const railHeight = 1.02;
  const slopeAngle = Math.atan2(FIRST_FLOOR_Y, run);
  const railLen = Math.hypot(run, FIRST_FLOOR_Y);
  const midZ = (startZ + endZ) / 2;
  const midY = FIRST_FLOOR_Y / 2;

  for (const side of [-1, 1] as const) {
    const x = side * railHalf;
    // Vertical steel posts at bottom, middle, and top of each rail
    for (const [z, baseY] of [
      [startZ, 0],
      [midZ, midY],
      [endZ, FIRST_FLOOR_Y],
    ] as const) {
      batch.box(m.steel, 0.06, railHeight, 0.06, x, baseY, z, flat);
    }
    // Sloped tempered glass panel along the flight
    batch.box(m.glass, 0.02, 0.78, railLen, x, midY + 0.14, midZ, { ...glassOpt, rotX: slopeAngle });
    // Warm oak top handrail
    batch.box(m.oakPlain, 0.08, 0.055, railLen + 0.15, x, midY + railHeight, midZ, { ...flat, rotX: slopeAngle });
    // Ground-side trim cheek wall capping the step sides
    batch.box(m.white, 0.14, FIRST_FLOOR_Y * 0.45, run, x, 0, midZ, flat);
  }

  // Overhead directional sign at the bottom of the stairs
  const signX = 0;
  const signZ = startZ + 0.4;
  batch.box(m.black, 3.6, 0.52, 0.06, signX, 2.66, signZ, flat);
  for (const dx of [-1.4, 1.4]) batch.box(m.steel, 0.015, WING_CEILING - 3.16, 0.015, signX + dx, 3.16, signZ, flat);
  for (const face of [-1, 1]) {
    const sign = signMesh(3.52, 0.46, (ctx, w, h) => {
      ctx.fillStyle = '#0f766e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${h * 0.58}px ${SIGN_FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText('↑', w * 0.03, h * 0.7);
      fitText(ctx, 'First Floor — Staircase', w * 0.1, h * 0.45, w * 0.85, h * 0.36, 700);
      fitText(ctx, 'Room 301 Nutrition (Male) · Room 302 Urology (Female)', w * 0.1, h * 0.81, w * 0.86, h * 0.22, 500);
    });
    sign.position.set(signX, 2.92, signZ + face * 0.035);
    if (face === -1) sign.rotation.y = Math.PI;
    parent.add(sign);
  }

  // Subtle floor arrow pad inviting players straight onto the staircase
  batch.box(m.floorBand, maxX - minX, 0.012, 0.9, 0, 0.005, startZ + 0.55, flat);
}

/** First-floor terrazzo floor slab with clean openings for the stairwell and double-height lobby. */
function addFirstFloorSlab(batch: StaticBatch, m: HospitalMaterials): void {
  const y = FIRST_FLOOR_Y - FIRST_FLOOR_SLAB;
  const h = FIRST_FLOOR_SLAB;
  // West wing & gallery slab (full corridor depth from Z=-14.3 to +2.8, west edge -14.8..-2.1)
  const sideW = ROOM_GLASS_X - STAIRCASE.railHalf;
  batch.box(m.terrazzo, sideW, h, 17.1, -STAIRCASE.railHalf - sideW / 2, y, -5.75, flat);
  batch.box(m.terrazzo, sideW, h, 17.1, STAIRCASE.railHalf + sideW / 2, y, -5.75, flat);
  // North landing slab behind top of stairs (Z=-14.3 to -9.0)
  const northLen = STAIRWELL.minZ - -14.3;
  const wellW = STAIRWELL.maxX - STAIRWELL.minX;
  batch.box(m.terrazzo, wellW, h, northLen, 0, y, -14.3 + northLen / 2, flat);
  // South balcony deck overlooking the double-height lobby (Z=-2.4 to +2.8)
  const southLen = 2.8 - STAIRWELL.maxZ;
  batch.box(m.terrazzo, wellW, h, southLen, 0, y, STAIRWELL.maxZ + southLen / 2, flat);

  // Room 301 & 302 floor slabs
  batch.box(m.terrazzo, 8.2, h, 5.2, -10.5, y, -5.2, flat);
  batch.box(m.terrazzo, 8.2, h, 5.2, 10.5, y, -5.2, flat);

  // Crisp accent floor runners leading from the top landing straight to Rooms 301 & 302
  batch.box(m.floorBand, 8.6, 0.015, 0.36, 0, FIRST_FLOOR_Y + 0.004, -10.6, flat);
  batch.box(m.floorBand, 0.36, 0.015, 5.8, -4.3, FIRST_FLOOR_Y + 0.004, -7.8, flat);
  batch.box(m.floorBand, 0.36, 0.015, 5.8, 4.3, FIRST_FLOOR_Y + 0.004, -7.8, flat);
}

/** First-floor safety glass balustrades around the stairwell cutout and lobby overlook. */
function addBalustrades(batch: StaticBatch, m: HospitalMaterials): void {
  const y0 = FIRST_FLOOR_Y;
  const railH = 1.08;
  const span = (x1: number, x2: number, z1: number, z2: number) => {
    const w = Math.max(0.025, Math.abs(x2 - x1));
    const d = Math.max(0.025, Math.abs(z2 - z1));
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    batch.box(m.glass, w, railH - 0.14, d, cx, y0 + 0.08, cz, glassOpt);
    batch.box(m.oakPlain, w + 0.04, 0.055, d + 0.04, cx, y0 + railH - 0.04, cz, flat);
    batch.box(m.aluminium, w + 0.03, 0.08, d + 0.03, cx, y0, cz, flat);
  };
  // South balcony rail overlooking the double-height reception atrium
  span(-ROOM_GLASS_X, ROOM_GLASS_X, 2.78, 2.82);
  // Stairwell cutout balustrades (north edge at Z=-9.0 stays wide open!)
  span(-STAIRCASE.railHalf, -STAIRCASE.railHalf, STAIRWELL.minZ, STAIRWELL.maxZ);
  span(STAIRCASE.railHalf, STAIRCASE.railHalf, STAIRWELL.minZ, STAIRWELL.maxZ);
  span(-STAIRCASE.railHalf, STAIRCASE.railHalf, STAIRWELL.maxZ, STAIRWELL.maxZ);

  // Subtle brushed-steel corner posts along lobby overlook
  for (const x of [-6.4, -3.2, 0, 3.2, 6.4]) {
    batch.box(m.steel, 0.06, railH, 0.06, x, y0, 2.8, flat);
  }
}

/** First-floor ceiling, recessed LEDs, bright stairwell skylight, and upper north window. */
function addFirstFloorShell(parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials): void {
  batch.box(m.ceiling, 30.2, 0.22, 17.3, 0, FIRST_FLOOR_CEILING, -5.65, flat);

  // Recessed LED strips flanking the gallery + luminous skylight directly over the stairwell
  for (const z of [-11.5, -5.2, 0.2]) {
    batch.box(m.lightPanel, 0.32, 0.025, 2.2, -4.3, FIRST_FLOOR_CEILING - 0.025, z, flat);
    batch.box(m.lightPanel, 0.32, 0.025, 2.2, 4.3, FIRST_FLOOR_CEILING - 0.025, z, flat);
  }
  batch.box(m.daylight, 3.6, 0.04, 5.4, 0, FIRST_FLOOR_CEILING - 0.04, -5.7, flat);
  batch.box(m.frame, 3.74, 0.03, 5.54, 0, FIRST_FLOOR_CEILING - 0.03, -5.7, flat);
  // Clerestory glazing closing the south end of the First Floor gallery above the lobby ceiling
  batch.box(m.daylight, ROOM_GLASS_X * 2, FIRST_FLOOR_CEILING - 4.75, 0.08, 0, 4.75, 2.86, flat);
  batch.box(m.aluminium, ROOM_GLASS_X * 2 + 0.2, 0.14, 0.24, 0, 4.72, 2.86, flat);

  // Render all opaque first-floor walls straight from FIRST_FLOOR_WALL_COLLIDERS so visuals match collision 1:1
  for (const wall of FIRST_FLOOR_WALL_COLLIDERS) {
    if (wall.kind !== 'wall') continue;
    batch.box(
      m.wall,
      wall.maxX - wall.minX,
      wall.height,
      wall.maxZ - wall.minZ,
      (wall.minX + wall.maxX) / 2,
      FIRST_FLOOR_Y,
      (wall.minZ + wall.maxZ) / 2,
    );
  }

  // Bright daylight window on the first-floor north landing
  const nz = -14.06;
  batch.box(m.daylight, 7.2, 2.1, 0.02, 0, FIRST_FLOOR_Y + 0.9, nz, flat);
  for (let x = -3.6; x <= 3.6; x += 1.8) {
    batch.box(m.frame, 0.06, 2.16, 0.07, x, FIRST_FLOOR_Y + 0.87, nz + 0.01, flat);
  }
  for (const y of [FIRST_FLOOR_Y + 0.87, FIRST_FLOOR_Y + 3.0]) {
    batch.box(m.frame, 7.26, 0.06, 0.07, 0, y, nz + 0.01, flat);
  }

  // Welcome banner sign facing players as they step off the top of the stairs
  const banner = signMesh(4.4, 0.54, (ctx, w, h) => {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#14b8a6';
    ctx.fillRect(0, 0, w * 0.02, h);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    fitText(ctx, 'FIRST FLOOR · SPECIALIST SUITES', w / 2, h * 0.44, w * 0.9, h * 0.34, 700);
    ctx.fillStyle = '#99f6e4';
    fitText(ctx, '← Room 301 Nutrition     ·     Room 302 Urology →', w / 2, h * 0.78, w * 0.92, h * 0.24, 600);
  });
  banner.position.set(0, FIRST_FLOOR_Y + 2.65, -13.98);
  parent.add(banner);
}

export function buildFirstFloor(
  parent: THREE.Object3D,
  m: HospitalMaterials,
): { doors: RoomDoor[]; curtains: RoomCurtain[]; doctors: DoctorRig3D[] } {
  const batch = new StaticBatch();
  addStaircase(parent, batch, m);
  addFirstFloorSlab(batch, m);
  addBalustrades(batch, m);
  addFirstFloorShell(parent, batch, m);

  const safetyBand = new THREE.MeshStandardMaterial({
    color: '#eef4f6', roughness: 0.9, transparent: true, opacity: 0.22, depthWrite: false,
  });

  const doors: RoomDoor[] = [];
  const curtains: RoomCurtain[] = [];
  const doctors: DoctorRig3D[] = [];
  FIRST_FLOOR_ROOMS.forEach((room, i) => {
    addGlassFront(batch, m, safetyBand, room);
    addRoomInterior(parent, batch, m, room);
    addHangingSign(parent, batch, m, room);
    doors.push(new RoomDoor(parent, m, room));
    curtains.push(new RoomCurtain(parent, m, room));

    const doctor = new DoctorRig3D(room.code, 10 + i, {
      startSeated: room.doctorSeated,
      hasClipboard: !room.doctorSeated,
    });
    doctor.object.position.set(room.doctorSpot.x, FIRST_FLOOR_Y + RUG_TOP, room.doctorSpot.z);
    doctor.object.rotation.y = (room.facing * Math.PI) / 2;
    doctor.captureRestPose();
    doctors.push(doctor);
    parent.add(doctor.object);
  });

  batch.flush(parent);

  // Add symmetrical waiting sofas & plants flanking both sides of the First Floor gallery.
  const upperFurniture = new StaticBatch();
  addFurniture(upperFurniture, m, FIRST_FLOOR_FURNITURE);
  const upperGroup = new THREE.Group();
  upperGroup.position.y = FIRST_FLOOR_Y;
  upperFurniture.flush(upperGroup);
  parent.add(upperGroup);

  return { doors, curtains, doctors };
}

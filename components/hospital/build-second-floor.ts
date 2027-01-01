import * as THREE from 'three';
import type { CharacterLook } from './DoctorBodyProfiles';
import type { DoctorRig3D } from './DoctorRig3D';
import { buildPharmacy } from './build-pharmacy';
import {
  FIRST_FLOOR_CEILING, FIRST_FLOOR_SLAB, FIRST_FLOOR_Y, ROOM_GLASS_X,
  SECOND_FLOOR_CEILING, SECOND_FLOOR_WALL_COLLIDERS, SECOND_FLOOR_Y, STAIRCASE_2F, WING_CEILING,
} from './hospital-layout';
import { SIGN_FONT, StaticBatch, fitText, signMesh, type HospitalMaterials } from './scene-kit';

const flat = { cast: false };
const glassOpt = { cast: false, receive: false };

const PHARMACY_2_LOOK: CharacterLook = {
  gender: 'female',
  role: 'nurse',
  skin: '#b87c52',
  lips: '#9b4f4a',
  eyes: '#2f1c12',
  hair: '#17110e',
  hairStyle: 'lowBun',
  top: 'scrubs',
  topColor: '#16a34a',
  trousers: '#166534',
  pose: 'open',
  face: {
    width: 1.04,
    jaw: 1.05,
    chin: 1.02,
    cheek: 1.45,
    nose: 0.9,
    brow: 0.35,
    eyeSpacing: 1.01,
    eyeTilt: 0.0014,
    lipFullness: 1.12,
  },
};

/** Open-riser floating oak staircase climbing West (-X) from First Floor (x=-6.5, Y=3.65) to Second Floor (x=-13.0, Y=7.30). */
function addSecondFloorStaircase(parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials): void {
  const { startX, endX, minZ, maxZ, width, steps } = STAIRCASE_2F;
  const run = startX - endX;
  const stepRise = FIRST_FLOOR_Y / steps;
  const stepDepth = run / steps;
  const treadThickness = 0.068;
  const midZ = (minZ + maxZ) / 2;

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#c2cdd6',
    metalness: 0.88,
    roughness: 0.24,
  });

  for (let i = 0; i < steps; i += 1) {
    const xCenter = startX - (i + 0.5) * stepDepth;
    const topY = FIRST_FLOOR_Y + (i + 1) * stepRise;
    const treadBottomY = topY - treadThickness;
    batch.box(m.oakPlain, stepDepth + 0.05, treadThickness, width, xCenter, treadBottomY, midZ);
    // Steel side risers/brackets supporting treads
    for (const side of [-1, 1] as const) {
      batch.box(steelMat, 0.04, FIRST_FLOOR_CEILING - treadBottomY, 0.04, xCenter, treadBottomY, midZ + side * (width / 2 - 0.12), flat);
    }
  }

  // Oak handrails flanking the staircase
  const slopeAngle = Math.atan2(FIRST_FLOOR_Y, run);
  const railLen = Math.hypot(run, FIRST_FLOOR_Y);
  const midX = (startX + endX) / 2;
  const midY = FIRST_FLOOR_Y + FIRST_FLOOR_Y / 2;
  for (const side of [-1, 1] as const) {
    const z = midZ + side * (width / 2 + 0.02);
    batch.box(m.oakPlain, railLen + 0.16, 0.055, 0.08, midX, midY + 1.0, z, { ...flat, rotZ: -slopeAngle });
  }

  // Overhead sign at the First Floor entrance pointing to Second Floor Pharmacy #2
  const sign = signMesh(2.9, 0.48, (ctx, w, h) => {
    ctx.fillStyle = '#15803d';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    fitText(ctx, '↑ SECOND FLOOR · PHARMACY #2', w / 2, h * 0.48, w * 0.92, h * 0.36, 700);
    ctx.fillStyle = '#bbf7d0';
    fitText(ctx, 'Take stairs up if 1F Pharmacy is busy', w / 2, h * 0.8, w * 0.9, h * 0.23, 500);
  });
  sign.position.set(startX + 0.08, FIRST_FLOOR_Y + 2.9, midZ);
  sign.rotation.y = Math.PI / 2;
  parent.add(sign);

  // Enclose the 1F->2F stairwell north/right side and west back wall, while stopping the south/left wall at 2F floor
  // height (FIRST_FLOOR_Y) so the wide 2.9m left walkway opens straight from the top of the stairs to Pharmacy #2.
  const encH = FIRST_FLOOR_Y + WING_CEILING;
  batch.box(m.wall, run + 1.8, encH, 0.22, midX - 0.8, FIRST_FLOOR_Y, minZ - 0.14, flat);
  batch.box(m.wall, run, FIRST_FLOOR_Y, 0.22, midX, FIRST_FLOOR_Y, maxZ + 0.14, flat);
  batch.box(m.wall, 0.22, encH, maxZ - minZ + 0.5, endX - 1.65, FIRST_FLOOR_Y, midZ, flat);

  // Subtle green guide strip inviting visitors to the 1F->2F stairs
  batch.box(new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.5 }), 1.4, 0.012, 0.36, startX + 0.7, FIRST_FLOOR_Y + 0.008, midZ, flat);
}

/** Second Floor gallery slab, stairwell opening, glass balustrades, ceiling, banner, and Pharmacy #2. */
export function buildSecondFloor(
  parent: THREE.Object3D,
  m: HospitalMaterials,
): {
  pharmacist2: DoctorRig3D;
  pharmacy2Packet: THREE.Group;
} {
  const batch = new StaticBatch();
  const y0 = SECOND_FLOOR_Y;
  // Sit 2F terrazzo slabs cleanly above the 1F ceiling (7.05..7.095) at 7.10..7.30 to eliminate z-fighting.
  const h = FIRST_FLOOR_SLAB - 0.05;

  // Main gallery slab (x: -6.5..6.5, z: -14.3..2.8)
  batch.box(m.terrazzo, ROOM_GLASS_X * 2, h, 17.1, 0, y0 - h, -5.75, flat);
  // West landing slab at top of 1F->2F staircase + wide left (south) walkway connecting straight to Pharmacy #2
  const leftWalkD = -8.2 - STAIRCASE_2F.maxZ;
  batch.box(m.terrazzo, 1.7, h, 5.9, -13.8, y0 - h, -11.15, flat);
  batch.box(m.terrazzo, 8.25, h, leftWalkD, -10.525, y0 - h, STAIRCASE_2F.maxZ + leftWalkD / 2, flat);

  // Safety glass balustrades overlooking the atrium & 2F stairwell opening (north, south, and east drop-off edge)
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
  span(-ROOM_GLASS_X, ROOM_GLASS_X, 2.78, 2.82);
  span(STAIRCASE_2F.endX, STAIRCASE_2F.startX, STAIRCASE_2F.minZ, STAIRCASE_2F.minZ);
  span(STAIRCASE_2F.endX, STAIRCASE_2F.startX, STAIRCASE_2F.maxZ, STAIRCASE_2F.maxZ);
  span(STAIRCASE_2F.startX, STAIRCASE_2F.startX, STAIRCASE_2F.minZ, STAIRCASE_2F.maxZ);

  // Ceiling + recessed LEDs
  batch.box(m.ceiling, 30.2, 0.22, 17.3, 0, SECOND_FLOOR_CEILING, -5.65, flat);
  for (const z of [-11.5, -5.2, 0.2]) {
    batch.box(m.lightPanel, 0.32, 0.025, 2.2, -4.3, SECOND_FLOOR_CEILING - 0.025, z, flat);
    batch.box(m.lightPanel, 0.32, 0.025, 2.2, 4.3, SECOND_FLOOR_CEILING - 0.025, z, flat);
  }
  // North daylight window
  batch.box(m.daylight, 7.2, 2.1, 0.02, 0, y0 + 0.9, -14.06, flat);
  for (let x = -3.6; x <= 3.6; x += 1.8) {
    batch.box(m.frame, 0.06, 2.16, 0.07, x, y0 + 0.87, -14.05, flat);
  }

  // Opaque walls rendered 1:1 from SECOND_FLOOR_WALL_COLLIDERS
  for (const wall of SECOND_FLOOR_WALL_COLLIDERS) {
    if (wall.kind !== 'wall') continue;
    batch.box(
      m.wall,
      wall.maxX - wall.minX,
      wall.height,
      wall.maxZ - wall.minZ,
      (wall.minX + wall.maxX) / 2,
      y0,
      (wall.minZ + wall.maxZ) / 2,
    );
  }

  // Second-floor banner
  const banner = signMesh(4.4, 0.54, (ctx, w, h) => {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(0, 0, w * 0.02, h);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    fitText(ctx, 'SECOND FLOOR · MEDICINE STORE #2', w / 2, h * 0.44, w * 0.9, h * 0.34, 700);
    ctx.fillStyle = '#bbf7d0';
    fitText(ctx, '← Stairs down to 1F   ·   Pharmacy #2 →', w / 2, h * 0.78, w * 0.94, h * 0.23, 600);
  });
  banner.position.set(0, y0 + 2.65, -13.98);
  parent.add(banner);

  addSecondFloorStaircase(parent, batch, m);
  batch.flush(parent);

  // Build Pharmacy #2 at the exact same east-north slot on the 2nd Floor with a chubby Indian pharmacist
  const { pharmacist: pharmacist2, packet: pharmacy2Packet } = buildPharmacy(parent, m, {
    y0: SECOND_FLOOR_Y,
    title: '✚  PHARMACY #2 · MEDICINE STORE',
    subtitle: 'Prescription Pickup · Second Floor',
    pharmacistLook: PHARMACY_2_LOOK,
    pharmacistScale: [1.14, 1.0, 1.12],
  });

  // Unused import guard
  void SIGN_FONT;
  void WING_CEILING;

  return { pharmacist2, pharmacy2Packet };
}

import * as THREE from 'three';
import { RECEPTIONIST_AVATAR_URL } from './doctors-config';
import { FURNITURE, LOBBY_CEILING, LOUNGE_RUGS, RECEPTION, WALL_COLLIDERS, WING_CEILING } from './hospital-layout';
import { addFurniture, addMonitor, addStaffLowerBody } from './furniture';
import { SIGN_FONT, StaticBatch, cutoutMesh, fitText, signMesh, type HospitalMaterials } from './scene-kit';

const flat = { cast: false };
const STAFF_BASE_Y = 0.58;

/** Horizontal slab bounded by two concentric arcs, bulging towards +Z with its front edge at `frontZ`. */
function arcBand(radius: number, thickness: number, halfAngle: number, height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const segments = 40;
  const angle = (i: number) => -halfAngle + (2 * halfAngle * i) / segments;
  for (let i = 0; i <= segments; i += 1) {
    const x = radius * Math.sin(angle(i));
    const y = -radius * Math.cos(angle(i));
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const inner = radius - thickness;
  for (let i = segments; i >= 0; i -= 1) {
    shape.lineTo(inner * Math.sin(angle(i)), -inner * Math.cos(angle(i)));
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

function addReceptionDesk(batch: StaticBatch, m: HospitalMaterials): void {
  const { center, width, depth, height } = RECEPTION;
  const thickness = 0.7;
  const sagitta = depth - thickness;
  const radius = ((width * width) / 4 + sagitta * sagitta) / (2 * sagitta);
  const half = Math.asin(width / 2 / radius);
  const originZ = center.z + depth / 2 - radius;
  const layer = (material: THREE.Material, inset: number, bottom: number, h: number, options = {}) => {
    batch.add(material, arcBand(radius - inset, thickness - inset * 2, half, h), 0, bottom, originZ, options);
  };
  layer(m.steel, 0.07, 0, 0.1);
  layer(m.oak, 0.025, 0.1, 0.42);
  layer(m.warmLight, 0.015, 0.52, 0.025, flat);
  layer(m.white, 0, 0.545, 0.455);
  layer(m.oakPlain, -0.02, 1.0, height - 1.0);

  // Staff-side work surface and the return counters that close off the back office.
  batch.box(m.white, 4.6, 0.04, 0.4, 0, 0.72, 6.62);
  for (const side of [-1, 1]) {
    batch.box(m.white, 0.56, 1.0, 2.6, side * 2.9, 0, 5.72);
    batch.box(m.oakPlain, 0.62, 0.05, 2.66, side * 2.9, 1.0, 5.72);
    addMonitor(batch, m, side * 1.25, 0.76, 6.62, Math.PI);
  }
  addStaffLowerBody(batch, m, RECEPTION.receptionist.x, RECEPTION.receptionist.z, STAFF_BASE_Y);

  // Small vase of greenery on the counter.
  batch.add(m.steel, new THREE.CylinderGeometry(0.06, 0.045, 0.2, 16), -2.05, 1.15, 7.12);
  for (let i = 0; i < 7; i += 1) {
    batch.add(m.leafLight, new THREE.SphereGeometry(0.045, 8, 6),
      -2.05 + Math.sin(i * 2.4) * 0.08, 1.3 + (i % 3) * 0.05, 7.12 + Math.cos(i * 2.4) * 0.08);
  }
}

function addAccentWall(parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials): void {
  const wall = RECEPTION.accentWall;
  const width = wall.maxX - wall.minX;
  const z = (wall.minZ + wall.maxZ) / 2;
  batch.box(m.oak, width, LOBBY_CEILING, wall.maxZ - wall.minZ, 0, 0, z);
  const slats = 46;
  for (let i = 0; i < slats; i += 1) {
    const x = wall.minX + ((i + 0.5) * width) / slats;
    for (const face of [wall.minZ - 0.015, wall.maxZ + 0.015]) {
      batch.box(m.oakPlain, 0.055, LOBBY_CEILING, 0.03, x, 0, face, flat);
    }
  }
  const title = signMesh(2.9, 0.62, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `600 ${h * 0.5}px ${SIGN_FONT}`;
    ctx.letterSpacing = `${h * 0.09}px`;
    ctx.fillText('RECEPTION', w / 2, h * 0.5);
    ctx.font = `500 ${h * 0.2}px ${SIGN_FONT}`;
    ctx.letterSpacing = `${h * 0.03}px`;
    ctx.fillText('DoctoMPT Medical Center', w / 2, h * 0.84);
  }, { transparent: true });
  title.position.set(0, 2.55, wall.maxZ + 0.045);
  parent.add(title);
}

function addDirectionSigns(parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials): void {
  const signs = [
    { x: -5, arrow: '↑', title: 'Rooms 101 – 103', lines: 'General Medicine · Pediatrics · Gynecology', color: '#0f766e' },
    { x: 5, arrow: '↑', title: 'Rooms 201 – 203', lines: 'Cardiology · Orthopedics · Neurology', color: '#1e4e79' },
  ];
  for (const { x, arrow, title, lines, color } of signs) {
    const sign = signMesh(2.7, 0.52, (ctx, w, h) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${h * 0.6}px ${SIGN_FONT}`;
      ctx.fillText(arrow, w * 0.035, h * 0.7);
      fitText(ctx, title, w * 0.15, h * 0.46, w * 0.8, h * 0.36, 700);
      fitText(ctx, lines, w * 0.15, h * 0.8, w * 0.8, h * 0.2, 500);
    });
    sign.position.set(x, 2.98, 4.23);
    parent.add(sign);
    batch.box(m.black, 2.74, 0.56, 0.05, x, 2.7, 4.2, flat);
    for (const dx of [-1.1, 1.1]) batch.box(m.steel, 0.012, 1.55, 0.012, x + dx, 3.25, 4.2, flat);
  }
}

function addCeiling(batch: StaticBatch, m: HospitalMaterials): void {
  batch.box(m.ceiling, 30.2, 0.2, 12.2, 0, LOBBY_CEILING, 8.9);
  // Bulkhead where the double-height lobby drops to the corridor ceiling.
  batch.box(m.white, 12.88, LOBBY_CEILING - WING_CEILING, 0.2, 0, WING_CEILING, 2.9, flat);
  for (const side of [-1, 1]) {
    batch.box(m.white, 0.5, 0.34, 11.8, side * 4.2, LOBBY_CEILING - 0.34, 9, flat);
    batch.box(m.warmLight, 0.03, 0.05, 11.6, side * 3.93, LOBBY_CEILING - 0.1, 9, flat);
    for (const z of [5.6, 8.8, 12]) {
      batch.box(m.lightPanel, 3.4, 0.02, 0.16, side * 8.2, LOBBY_CEILING - 0.02, z, flat);
      batch.box(m.lightPanel, 2.2, 0.02, 0.16, side * 12.6, LOBBY_CEILING - 0.02, z, flat);
    }
  }
  for (const z of [7.6, 10.2, 12.8]) {
    batch.box(m.lightPanel, 5.2, 0.02, 0.18, 0, LOBBY_CEILING - 0.02, z, flat);
  }
  const downlight = new THREE.CylinderGeometry(0.08, 0.08, 0.02, 20);
  for (const x of [-2.4, -0.8, 0.8, 2.4]) {
    batch.add(m.warmLight, downlight, x, LOBBY_CEILING - 0.01, 5.1, flat);
  }
}

/** Clerestory windows, oak wainscot rail and framed art on the east and west walls. */
function addSideWalls(batch: StaticBatch, m: HospitalMaterials): void {
  for (const side of [-1, 1]) {
    const x = side * 14.88;
    batch.box(m.daylight, 0.02, 1.0, 11, x, 3.45, 9, flat);
    for (let z = 3.5; z <= 14.6; z += 1.833) batch.box(m.frame, 0.07, 1.06, 0.06, x, 3.42, z, flat);
    for (const y of [3.4, 4.44]) batch.box(m.frame, 0.07, 0.06, 11.06, x, y, 9, flat);
    batch.box(m.oakPlain, 0.05, 0.14, 11.8, x, 0.9, 9, flat);
    batch.box(m.floorBand, 0.04, 0.12, 11.8, x, 0, 9, flat);
    for (const [z, tint] of [[6.2, m.vinyl], [9, m.fabricTaupe], [11.8, m.leafLight]] as const) {
      batch.box(m.oakPlain, 0.05, 1.1, 1.5, x, 1.55, z, flat);
      batch.box(m.white, 0.055, 1.0, 1.4, x, 1.6, z, flat);
      batch.box(tint, 0.06, 0.55, 0.9, x, 1.72, z + 0.1, flat);
      batch.box(m.warmLight, 0.062, 0.3, 0.42, x, 2.0, z - 0.2, flat);
    }
  }
}

export function buildLobby(
  parent: THREE.Object3D,
  loader: THREE.TextureLoader,
  m: HospitalMaterials,
): { receptionist: THREE.Mesh } {
  const batch = new StaticBatch();

  // One continuous terrazzo slab runs under the lobby, corridor and both wings.
  batch.box(m.terrazzo, 30.2, 0.2, 29.3, 0, -0.2, 0.35, flat);
  for (const x of [-4.2, 4.2]) batch.box(m.floorBand, 0.6, 0.02, 11.9, x, 0.002, 8.9, flat);
  for (const z of [4.6, 9.2, 13.8]) {
    for (const side of [-1, 1]) batch.box(m.floorBand, 10.2, 0.02, 0.5, side * 9.6, 0.002, z, flat);
  }
  batch.box(m.floorBand, 7.8, 0.02, 0.5, 0, 0.002, 9.2, flat);
  batch.box(m.rug, 4.4, 0.02, 1.7, 0, 0.004, 13.75, flat);
  for (const rug of LOUNGE_RUGS) {
    batch.box(m.rug, rug.maxX - rug.minX, 0.03, rug.maxZ - rug.minZ,
      (rug.minX + rug.maxX) / 2, 0.004, (rug.minZ + rug.maxZ) / 2, flat);
  }

  // Every opaque wall is generated from the same boxes the player collides with.
  for (const wall of WALL_COLLIDERS) {
    if (wall.kind !== 'wall' || wall.id.endsWith('facade-pier')) continue;
    batch.box(m.wall, wall.maxX - wall.minX, wall.height, wall.maxZ - wall.minZ,
      (wall.minX + wall.maxX) / 2, 0, (wall.minZ + wall.maxZ) / 2);
  }

  addReceptionDesk(batch, m);
  addAccentWall(parent, batch, m);
  addDirectionSigns(parent, batch, m);
  addCeiling(batch, m);
  addSideWalls(batch, m);
  addFurniture(batch, m, FURNITURE);
  batch.flush(parent);

  // The photo's cut edge sits below the work surface, out of sight from the patient side.
  const receptionist = cutoutMesh(loader, RECEPTIONIST_AVATAR_URL, 1.1);
  receptionist.position.set(RECEPTION.receptionist.x, STAFF_BASE_Y, RECEPTION.receptionist.z);
  parent.add(receptionist);
  return { receptionist };
}

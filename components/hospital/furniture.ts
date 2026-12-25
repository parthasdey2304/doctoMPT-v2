import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { FurnitureItem } from './hospital-layout';
import type { HospitalMaterials, StaticBatch } from './scene-kit';

type PlaceBox = (
  material: THREE.Material,
  w: number, h: number, d: number,
  localX: number, bottomY: number, localZ: number,
  soft?: number,
) => void;

/** Returns a box placer working in the item's local frame, where +Z is its front. */
function localBoxes(batch: StaticBatch, x: number, z: number, rotY: number): PlaceBox {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return (material, w, h, d, lx, bottomY, lz, soft) => {
    const wx = x + lx * cos + lz * sin;
    const wz = z - lx * sin + lz * cos;
    if (soft) {
      batch.add(material, new RoundedBoxGeometry(w, h, d, 2, soft), wx, bottomY + h / 2, wz, { rotY });
    } else {
      batch.box(material, w, h, d, wx, bottomY, wz, { rotY });
    }
  };
}

function addSeat(batch: StaticBatch, m: HospitalMaterials, item: FurnitureItem): void {
  const sofa = item.type === 'sofa';
  const width = sofa ? 2.1 : 0.85;
  const fabric = sofa ? m.fabricTaupe : m.fabricGrey;
  const box = localBoxes(batch, item.x, item.z, item.rotY);
  box(fabric, width, 0.2, 0.8, 0, 0.16, 0, 0.04);
  box(fabric, width, 0.5, 0.2, 0, 0.32, -0.31, 0.06);
  for (const side of [-1, 1]) {
    box(fabric, 0.13, 0.34, 0.8, side * (width / 2 - 0.065), 0.28, 0, 0.05);
  }
  const cushions = sofa ? 3 : 1;
  const cushionWidth = (width - 0.28) / cushions;
  for (let i = 0; i < cushions; i += 1) {
    box(fabric, cushionWidth - 0.01, 0.14, 0.58, (i - (cushions - 1) / 2) * cushionWidth, 0.34, 0.09, 0.05);
  }
  for (const lx of [-1, 1]) {
    for (const lz of [-0.32, 0.32]) box(m.oakPlain, 0.05, 0.17, 0.05, lx * (width / 2 - 0.08), 0, lz);
  }
}

function addTable(batch: StaticBatch, m: HospitalMaterials, item: FurnitureItem): void {
  const { x, z, sizeX, sizeZ } = item;
  batch.box(m.oakPlain, sizeX, 0.05, sizeZ, x, 0.36, z);
  batch.box(m.oakPlain, sizeX - 0.12, 0.33, 0.05, x, 0.03, z - sizeZ / 2 + 0.12);
  batch.box(m.oakPlain, sizeX - 0.12, 0.33, 0.05, x, 0.03, z + sizeZ / 2 - 0.12);
  batch.box(m.white, 0.21, 0.012, 0.29, x - 0.05, 0.41, z + 0.2, { rotY: 0.3 });
  batch.box(m.vinyl, 0.21, 0.012, 0.29, x + 0.06, 0.41, z - 0.2, { rotY: -0.2 });
}

/** Tapered blade that arcs outwards as it rises; base sits at the origin. */
function bladeGeometry(length: number, width: number, bend: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(width, length, 2, 5);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i += 1) {
    const t = position.getY(i) / length + 0.5;
    const taper = Math.sin(Math.PI * Math.min(0.97, 0.12 + t * 0.86));
    const across = position.getX(i);
    position.setXYZ(
      i,
      across * taper,
      length * (t - bend * 0.45 * t * t),
      length * bend * t * t + Math.abs(across) * 0.25,
    );
  }
  geometry.computeVertexNormals();
  return geometry;
}

const GOLDEN_ANGLE = 2.39996;

function addFoliage(
  batch: StaticBatch, material: THREE.Material,
  x: number, y: number, z: number,
  count: number, length: number, width: number, seed: number,
): void {
  const inner = bladeGeometry(length, width, 0.35);
  const outer = bladeGeometry(length * 0.82, width, 0.85);
  for (let i = 0; i < count; i += 1) {
    const rotY = seed + i * GOLDEN_ANGLE;
    batch.add(material, i % 2 ? outer : inner, x, y, z, { rotY, rotX: 0.1 + (i / count) * 0.35 });
  }
}

function addPlant(batch: StaticBatch, m: HospitalMaterials, item: FurnitureItem): void {
  const { x, z, rotY } = item;
  const pot = new THREE.CylinderGeometry(0.26, 0.19, 0.5, 20);
  batch.add(Math.round(rotY) % 2 ? m.black : m.white, pot, x, 0.25, z);
  batch.add(m.soil, new THREE.CylinderGeometry(0.235, 0.235, 0.02, 20), x, 0.495, z);
  addFoliage(batch, m.leaf, x, 0.48, z, 16, 0.95, 0.17, rotY);
  addFoliage(batch, m.leafLight, x, 0.48, z, 8, 0.55, 0.12, rotY + 1);
}

function addPlanterBed(batch: StaticBatch, m: HospitalMaterials, item: FurnitureItem): void {
  const { x, z, sizeX, sizeZ } = item;
  const wall = 0.16;
  const height = 0.62;
  for (const s of [-1, 1]) {
    batch.box(m.planter, sizeX, height, wall, x, 0, z + s * (sizeZ / 2 - wall / 2));
    batch.box(m.planter, wall, height, sizeZ - wall * 2, x + s * (sizeX / 2 - wall / 2), 0, z);
  }
  batch.box(m.soil, sizeX - wall * 2, 0.5, sizeZ - wall * 2, x, 0, z);
  let index = 0;
  for (let px = -sizeX / 2 + 0.5; px <= sizeX / 2 - 0.4; px += 0.62) {
    for (const pz of [-0.72, -0.05, 0.62]) {
      index += 1;
      const tall = index % 3 === 0;
      const jitter = Math.sin(index * 12.9) * 0.14;
      addFoliage(
        batch, index % 2 ? m.leaf : m.leafLight,
        x + px + jitter, 0.48, z + pz - jitter,
        tall ? 20 : 14, tall ? 0.85 : 0.5, tall ? 0.035 : 0.085, index,
      );
    }
  }
}

export function addFurniture(batch: StaticBatch, m: HospitalMaterials, items: readonly FurnitureItem[]): void {
  for (const item of items) {
    if (item.type === 'sofa' || item.type === 'armchair') addSeat(batch, m, item);
    else if (item.type === 'table') addTable(batch, m, item);
    else if (item.type === 'plant') addPlant(batch, m, item);
    else addPlanterBed(batch, m, item);
  }
}

/** Upholstered four-leg chair used by patients in consultation rooms. */
export function addVisitorChair(
  batch: StaticBatch, m: HospitalMaterials, x: number, z: number, rotY: number,
): void {
  const box = localBoxes(batch, x, z, rotY);
  box(m.fabricGrey, 0.48, 0.08, 0.46, 0, 0.42, 0, 0.03);
  box(m.fabricGrey, 0.46, 0.42, 0.06, 0, 0.5, -0.22, 0.025);
  for (const lx of [-0.2, 0.2]) {
    box(m.oakPlain, 0.035, 0.42, 0.035, lx, 0, 0.19);
    box(m.oakPlain, 0.035, 0.5, 0.035, lx, 0, -0.2);
  }
}

/** Slim monitor, keyboard and stand; the screen faces local +Z. */
export function addMonitor(
  batch: StaticBatch, m: HospitalMaterials, x: number, y: number, z: number, rotY: number,
): void {
  const box = localBoxes(batch, x, z, rotY);
  box(m.black, 0.22, 0.012, 0.16, 0, y, 0);
  box(m.black, 0.03, 0.14, 0.02, 0, y, -0.02);
  box(m.black, 0.54, 0.32, 0.025, 0, y + 0.11, 0);
  box(m.screen, 0.51, 0.285, 0.004, 0, y + 0.127, 0.014);
  box(m.black, 0.38, 0.012, 0.12, 0, y, 0.24);
}

/** Ergonomic swivel chair: cushioned seat, curved mesh back, armrests and a five-star castor base. Faces local +Z. */
export function addOfficeChair(
  batch: StaticBatch, m: HospitalMaterials, x: number, z: number, rotY: number,
): void {
  const box = localBoxes(batch, x, z, rotY);
  box(m.fabricGrey, 0.5, 0.09, 0.48, 0, 0.44, 0.02, 0.04);
  box(m.fabricGrey, 0.44, 0.34, 0.06, 0, 0.6, -0.24, 0.028);
  box(m.fabricGrey, 0.38, 0.26, 0.05, 0, 0.92, -0.265, 0.024);
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const rod = (geometry: THREE.BufferGeometry, lx: number, y: number, lz: number) => {
    batch.add(m.black, geometry, x + lx * cos + lz * sin, y, z - lx * sin + lz * cos, { rotY });
  };
  rod(new THREE.CapsuleGeometry(0.02, 0.56, 4, 12), 0, 0.76, -0.285);
  for (const side of [-1, 1]) {
    rod(new THREE.CapsuleGeometry(0.015, 0.18, 4, 10), side * 0.265, 0.57, 0);
    rod(new THREE.CapsuleGeometry(0.026, 0.2, 4, 12).rotateX(Math.PI / 2), side * 0.265, 0.68, 0.03);
  }
  batch.add(m.steel, new THREE.CylinderGeometry(0.028, 0.028, 0.34, 16), x, 0.27, z);
  batch.add(m.black, new THREE.CylinderGeometry(0.05, 0.06, 0.06, 20), x, 0.1, z);
  const castor = new THREE.SphereGeometry(0.028, 12, 8);
  for (let i = 0; i < 5; i += 1) {
    const angle = rotY + (i * Math.PI * 2) / 5;
    const spoke = new THREE.CapsuleGeometry(0.018, 0.24, 4, 10).rotateX(Math.PI / 2);
    batch.add(m.black, spoke, x + Math.sin(angle) * 0.15, 0.085, z + Math.cos(angle) * 0.15, { rotY: angle });
    batch.add(m.black, castor, x + Math.sin(angle) * 0.28, 0.05, z + Math.cos(angle) * 0.28);
  }
}

export function addTree(batch: StaticBatch, m: HospitalMaterials, x: number, z: number, scale: number): void {
  batch.add(m.bark, new THREE.CylinderGeometry(0.09 * scale, 0.15 * scale, 2.4 * scale, 8), x, 1.2 * scale, z);
  const crown = new THREE.IcosahedronGeometry(1.15 * scale, 2);
  const position = crown.getAttribute('position');
  for (let i = 0; i < position.count; i += 1) {
    const px = position.getX(i);
    const py = position.getY(i);
    const pz = position.getZ(i);
    const bump = 1 + 0.13 * Math.sin(px * 5 + x) * Math.cos(py * 6) * Math.sin(pz * 5 + z);
    position.setXYZ(i, px * bump, py * bump, pz * bump);
  }
  crown.computeVertexNormals();
  batch.add(m.leaf, crown, x, 3.2 * scale, z);
  batch.add(m.leafLight, crown, x + 0.6 * scale, 2.75 * scale, z + 0.35 * scale, { rotY: 1.3 });
  batch.add(m.leaf, crown, x - 0.55 * scale, 2.65 * scale, z - 0.3 * scale, { rotY: 2.6 });
}

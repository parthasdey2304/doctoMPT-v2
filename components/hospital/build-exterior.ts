import * as THREE from 'three';
import { ENTRANCE, FACADE_Z, LOBBY_CEILING, PLAZA } from './hospital-layout';
import { addTree } from './furniture';
import { SIGN_FONT, StaticBatch, canvasTexture, signMesh, type HospitalMaterials } from './scene-kit';

const TOWER_TOP = 11;

/** Fixed glazing, mullions and transom either side of (and above) the sliding entrance. */
function addFacade(batch: StaticBatch, m: HospitalMaterials): void {
  const glassOptions = { cast: false, receive: false };
  const bays = [2.4, 4.9, 7.4, 9.9, 12.4, 15];
  for (const side of [-1, 1]) {
    for (let i = 0; i < bays.length - 1; i += 1) {
      const width = bays[i + 1] - bays[i];
      const x = (side * (bays[i] + bays[i + 1])) / 2;
      batch.box(m.glass, width - 0.08, LOBBY_CEILING - 0.2, 0.02, x, 0.12, FACADE_Z, glassOptions);
      batch.box(m.frame, width, 0.12, 0.12, x, 0, FACADE_Z);
      batch.box(m.frame, width, 0.07, 0.1, x, 3.15, FACADE_Z);
    }
    for (const bay of bays.slice(1)) {
      batch.box(m.frame, 0.08, LOBBY_CEILING, 0.12, side * bay, 0, FACADE_Z);
    }
    batch.box(m.stone, 1, LOBBY_CEILING, 0.4, side * 15.5, 0, FACADE_Z);
  }
  const transomHeight = LOBBY_CEILING - ENTRANCE.headerMaxY;
  batch.box(m.glass, 4.8, transomHeight, 0.02, 0, ENTRANCE.headerMaxY, FACADE_Z, glassOptions);
  for (const x of [-0.8, 0.8]) {
    batch.box(m.frame, 0.06, transomHeight, 0.1, x, ENTRANCE.headerMaxY, FACADE_Z);
  }
}

/** Upper floors: reflective curtain wall over the lobby, stone wings stepping forward on both sides. */
function addBuildingMass(batch: StaticBatch, m: HospitalMaterials): void {
  const height = TOWER_TOP - LOBBY_CEILING;
  batch.box(m.towerGlass, 32, height - 0.2, 0.3, 0, LOBBY_CEILING + 0.2, FACADE_Z);
  batch.box(m.frame, 32, 0.24, 0.42, 0, LOBBY_CEILING, FACADE_Z);
  for (let x = -14.9; x <= 15; x += 2.48) {
    batch.box(m.frame, 0.07, height, 0.08, x, LOBBY_CEILING, FACADE_Z + 0.18);
  }
  for (const y of [6.4, 8.2, 8.6, 10.6]) batch.box(m.frame, 32, 0.08, 0.09, 0, y, FACADE_Z + 0.18);

  for (const side of [-1, 1]) {
    const x = side * 21;
    batch.box(m.stone, 10, TOWER_TOP + 0.6, 34, x, 0, 4.4);
    const face = side * 15.98;
    for (const y of [0.9, 4.7, 8.1]) {
      for (const z of [17.0, 19.6]) {
        batch.box(m.towerGlass, 0.06, 2.3, 2.2, face, y, z, { cast: false });
        batch.box(m.frame, 0.09, 0.07, 2.3, face, y + 1.4, z, { cast: false });
        batch.box(m.frame, 0.09, 2.3, 0.07, face, y, z, { cast: false });
      }
      batch.box(m.towerGlass, 8, 2.3, 0.06, x, y, 21.42, { cast: false });
      for (let i = -2; i <= 2; i += 1) {
        batch.box(m.frame, 0.07, 2.3, 0.1, x + i * 2, y, 21.42, { cast: false });
      }
    }
  }
}

function addCanopy(parent: THREE.Object3D, batch: StaticBatch, m: HospitalMaterials): void {
  const width = 10.4;
  batch.box(m.aluminium, width, 0.62, 1.75, 0, 3.74, FACADE_Z + 0.95);
  for (const x of [-1.75, 1.75]) {
    batch.box(m.frame, 0.014, 0.62, 1.76, x, 3.74, FACADE_Z + 0.95, { cast: false });
  }
  batch.box(m.lightPanel, 7.5, 0.012, 0.09, 0, 3.728, FACADE_Z + 1.2, { cast: false });
  for (const side of [-1, 1]) {
    batch.box(m.frame, 0.16, 3.74, 0.16, side * 4.98, 0, FACADE_Z + 1.65);
  }

  const sign = signMesh(6.4, 0.5, (ctx, w, h) => {
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(w * 0.035, h * 0.38, h * 0.62, h * 0.24);
    ctx.fillRect(w * 0.035 + h * 0.19, h * 0.19, h * 0.24, h * 0.62);
    ctx.fillStyle = '#1f2937';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${h * 0.56}px ${SIGN_FONT}`;
    ctx.letterSpacing = `${h * 0.07}px`;
    ctx.fillText('DoctoMPT MEDICAL CENTER', w * 0.11, h * 0.53, w * 0.86);
  }, { transparent: true, density: 256 });
  sign.position.set(0, 4.05, FACADE_Z + 1.835);
  parent.add(sign);
}

function addGround(batch: StaticBatch, m: HospitalMaterials): void {
  const flat = { cast: false };
  const depth = PLAZA.maxZ - FACADE_Z;
  batch.box(m.concrete, 32.4, 0.2, depth + 0.4, 0, -0.2, FACADE_Z + depth / 2 + 0.2, flat);
  // Walk-off mat straddling the threshold.
  batch.box(m.rug, 4.4, 0.02, 1.5, 0, 0.004, FACADE_Z + 1.05, flat);
  batch.box(m.asphalt, 160, 0.1, 9, 0, -0.22, 33.6, flat);
  for (let x = -60; x <= 60; x += 6) batch.box(m.white, 2.4, 0.01, 0.14, x, -0.115, 33.6, flat);
  batch.box(m.lawn, 160, 0.1, 44, 0, -0.24, 60, flat);
  for (const side of [-1, 1]) batch.box(m.lawn, 60, 0.1, 70, side * 46.2, -0.24, -6, flat);

  const trees: [number, number, number][] = [
    [-24, 41, 1.7], [-15, 44, 2.1], [-6, 41.5, 1.6], [4, 44, 2.0], [13, 41, 1.75], [23, 44, 2.1],
    [-34, 46, 2.3], [34, 45, 2.2], [-29, 25.5, 1.5], [29, 25.5, 1.5],
  ];
  for (const [x, z, scale] of trees) addTree(batch, m, x, z, scale);

  // Plaza bollards along the kerb.
  const bollard = new THREE.CylinderGeometry(0.08, 0.08, 0.9, 16);
  for (let x = -12; x <= 12; x += 3) batch.add(m.steel, bollard, x, 0.45, 28.15);
}

function createSky(): THREE.Mesh {
  const map = canvasTexture(16, 512, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#5f9bd1');
    gradient.addColorStop(0.36, '#a9cde8');
    gradient.addColorStop(0.5, '#e9f1f4');
    gradient.addColorStop(1, '#dfe5e2');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(110, 24, 16),
    new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, depthWrite: false, toneMapped: false }),
  );
  sky.renderOrder = -1;
  return sky;
}

export function buildExterior(parent: THREE.Object3D, m: HospitalMaterials): void {
  const batch = new StaticBatch();
  addFacade(batch, m);
  addBuildingMass(batch, m);
  addCanopy(parent, batch, m);
  addGround(batch, m);
  batch.flush(parent);
  parent.add(createSky());
}

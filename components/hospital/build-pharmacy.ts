import * as THREE from 'three';
import { DoctorRig3D } from './DoctorRig3D';
import type { CharacterLook } from './DoctorBodyProfiles';
import { FIRST_FLOOR_SLAB, FIRST_FLOOR_Y, PHARMACY_BOUNDS, PHARMACY_FURNITURE_COLLIDERS, ROOM_GLASS_X, WING_CEILING } from './hospital-layout';
import { SIGN_FONT, StaticBatch, fitText, signMesh, type HospitalMaterials } from './scene-kit';

const flat = { cast: false };
const glassOpt = { cast: false, receive: false };

const PHARMACY_INTERN_LOOK: CharacterLook = {
  gender: 'female',
  role: 'nurse',
  skin: '#cf9b78',
  lips: '#b95f68',
  eyes: '#3b2416',
  hair: '#1c1310',
  hairStyle: 'layered',
  glasses: true,
  top: 'scrubs',
  topColor: '#7dd3fc',
  trousers: '#2563eb',
  pose: 'open',
  face: {
    width: 1.04,
    jaw: 1.06,
    chin: 1.02,
    cheek: 1.48,
    nose: 0.82,
    brow: 0.3,
    eyeSpacing: 1.02,
    eyeTilt: 0.0024,
    lipFullness: 1.18,
  },
};

const BOX_COLORS = [
  0x0d9488, // teal
  0x16a34a, // pharmacy green
  0x2563eb, // blue
  0xea580c, // orange
  0x7c3aed, // purple
  0xdc2626, // red
  0xeab308, // yellow
  0xf8fafc, // white
  0x0284c7, // sky
  0xdb2777, // pink
];

/** Supermarket-style metallic shopping trolley with wireframe basket, wheels, and green handle. */
function addShoppingTrolley(
  parent: THREE.Object3D,
  steelMat: THREE.Material,
  greenMat: THREE.Material,
  wheelMat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotY: number,
  withItems = false,
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  const b = new StaticBatch();

  // Lower chassis rails
  b.box(steelMat, 0.032, 0.032, 0.84, -0.22, 0.12, 0, flat);
  b.box(steelMat, 0.032, 0.032, 0.84, 0.22, 0.12, 0, flat);
  b.box(steelMat, 0.47, 0.03, 0.032, 0, 0.12, 0.4, flat);
  b.box(steelMat, 0.47, 0.03, 0.032, 0, 0.12, -0.4, flat);
  // Lower flat tray
  b.box(steelMat, 0.42, 0.015, 0.68, 0, 0.14, 0.02, flat);

  // 4 rolling caster wheels
  for (const wx of [-0.22, 0.22]) {
    for (const wz of [-0.34, 0.34]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.026, 12), wheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.055, wz);
      g.add(wheel);
      b.box(steelMat, 0.02, 0.07, 0.02, wx, 0.055, wz, flat);
    }
  }

  // Vertical riser posts supporting basket & push handle
  b.box(steelMat, 0.028, 0.84, 0.028, -0.22, 0.12, -0.4, flat);
  b.box(steelMat, 0.028, 0.84, 0.028, 0.22, 0.12, -0.4, flat);
  b.box(steelMat, 0.028, 0.36, 0.028, -0.22, 0.12, 0.36, flat);
  b.box(steelMat, 0.028, 0.36, 0.028, 0.22, 0.12, 0.36, flat);

  // Green supermarket push handle bar
  b.box(greenMat, 0.5, 0.044, 0.044, 0, 0.94, -0.42, flat);

  // Basket floor (big deep tray)
  const basketY = 0.48;
  b.box(steelMat, 0.48, 0.018, 0.78, 0, basketY, 0.0, flat);
  // Wireframe horizontal perimeter bars
  for (const hy of [0.56, 0.68, 0.8, 0.86]) {
    b.box(steelMat, 0.016, 0.016, 0.78, -0.24, hy, 0, flat);
    b.box(steelMat, 0.016, 0.016, 0.78, 0.24, hy, 0, flat);
    b.box(steelMat, 0.49, 0.016, 0.016, 0, hy, 0.39, flat);
    b.box(steelMat, 0.49, 0.016, 0.016, 0, hy, -0.39, flat);
  }
  // Vertical basket bars
  for (let bz = -0.32; bz <= 0.32; bz += 0.16) {
    b.box(steelMat, 0.012, 0.39, 0.012, -0.24, basketY, bz, flat);
    b.box(steelMat, 0.012, 0.39, 0.012, 0.24, basketY, bz, flat);
  }
  for (let bx = -0.16; bx <= 0.16; bx += 0.16) {
    b.box(steelMat, 0.012, 0.39, 0.012, bx, basketY, 0.39, flat);
    b.box(steelMat, 0.012, 0.39, 0.012, bx, basketY, -0.39, flat);
  }

  // Optional medicine boxes already resting inside the trolley basket
  if (withItems) {
    const itemMats = [0x0d9488, 0x2563eb, 0xea580c, 0x16a34a].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }),
    );
    b.box(itemMats[0], 0.14, 0.09, 0.2, -0.07, basketY + 0.02, 0.1, flat);
    b.box(itemMats[1], 0.12, 0.11, 0.16, 0.08, basketY + 0.02, -0.08, flat);
    b.box(itemMats[2], 0.15, 0.07, 0.14, 0.06, basketY + 0.02, 0.16, flat);
    b.box(itemMats[3], 0.13, 0.13, 0.12, -0.08, basketY + 0.02, -0.14, flat);
  }

  b.flush(g);
  parent.add(g);
}

/** Tall shelving unit with big raised medicine trays. */
function addMedicineTrayRack(
  batch: StaticBatch,
  frameMat: THREE.Material,
  trayMat: THREE.Material,
  lipMat: THREE.Material,
  medPositions: { x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number }[],
  cx: number,
  y0: number,
  cz: number,
  length: number,
  depth: number,
  alongZ: boolean,
  levels = 4,
): void {
  const height = 2.05;
  const w = alongZ ? depth : length;
  const d = alongZ ? length : depth;
  // Back panel + side uprights
  batch.box(frameMat, w, height, d * 0.08 + 0.02, cx, y0, alongZ ? cz : cz, flat);
  for (const end of [-1, 1]) {
    const px = alongZ ? cx : cx + end * (length / 2 - 0.03);
    const pz = alongZ ? cz + end * (length / 2 - 0.03) : cz;
    batch.box(frameMat, alongZ ? depth : 0.05, height, alongZ ? 0.05 : depth, px, y0, pz, flat);
  }

  const slots = Math.max(4, Math.floor(length / 0.24));
  for (let lv = 0; lv < levels; lv += 1) {
    const ty = y0 + 0.34 + lv * 0.44;
    // Big white medicine tray deck
    batch.box(trayMat, w, 0.04, d, cx, ty, cz, flat);
    // Green front/back retainer lip recessed cleanly inside the side uprights (zero coplanar z-fighting)
    if (alongZ) {
      batch.box(lipMat, 0.022, 0.085, d - 0.12, cx - depth / 2 - 0.004, ty + 0.042, cz, flat);
      batch.box(lipMat, 0.022, 0.085, d - 0.12, cx + depth / 2 + 0.004, ty + 0.042, cz, flat);
    } else {
      batch.box(lipMat, w - 0.12, 0.085, 0.022, cx, ty + 0.042, cz - depth / 2 - 0.004, flat);
      batch.box(lipMat, w - 0.12, 0.085, 0.022, cx, ty + 0.042, cz + depth / 2 + 0.004, flat);
    }
    // Populate tray with varied medicine boxes
    for (let s = 0; s < slots; s += 1) {
      const offset = -length / 2 + 0.16 + (s / Math.max(1, slots - 1)) * (length - 0.32);
      const sx = alongZ ? 0.18 : 0.14;
      const sz = alongZ ? 0.14 : 0.18;
      const sy = 0.09 + ((s * 7 + lv * 3) % 5) * 0.025;
      const mx = alongZ ? cx : cx + offset;
      const mz = alongZ ? cz + offset : cz;
      const color = BOX_COLORS[(s * 3 + lv * 5) % BOX_COLORS.length];
      medPositions.push({ x: mx, y: ty + 0.04 + sy / 2, z: mz, sx, sy, sz, color });
    }
  }
}

/** First-floor Medicine Store / Pharmacy beside Urology (302) and directly above Neurology (203). */
export function buildPharmacy(
  parent: THREE.Object3D,
  m: HospitalMaterials,
): {
  pharmacist: DoctorRig3D;
  packet: THREE.Group;
  updateCustomer: (dt: number, elapsed: number) => void;
  disposeCustomer: () => void;
} {
  const batch = new StaticBatch();
  const y0 = FIRST_FLOOR_Y;
  const { minX, maxX, minZ, maxZ } = PHARMACY_BOUNDS;
  const width = maxX - minX;
  const depth = maxZ - minZ;

  const greenMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.45 });
  const mintMat = new THREE.MeshStandardMaterial({ color: '#dcfce7', roughness: 0.72 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85, roughness: 0.28 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.85 });
  const trayMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.55 });
  const counterMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.4 });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.65 });

  // Terrazzo floor slab + non-overlapping green pharmacy runner and raised mint floor pad (zero z-fighting)
  batch.box(m.terrazzo, width + 0.1, FIRST_FLOOR_SLAB, depth + 0.2, (minX + maxX) / 2, y0 - FIRST_FLOOR_SLAB, (minZ + maxZ) / 2, flat);
  batch.box(greenMat, 2.0, 0.008, 0.36, 5.5, y0 + 0.012, -10.8, flat);
  batch.box(mintMat, width - 0.5, 0.008, depth - 0.5, (minX + maxX) / 2, y0 + 0.016, (minZ + maxZ) / 2, flat);

  // Subtle glass storefront flanks leaving a wide 2.8 m open walk-in entrance centered at z = -10.8
  batch.box(m.glass, 0.08, WING_CEILING - 0.1, 1.0, ROOM_GLASS_X, y0, -12.7, glassOpt);
  batch.box(m.glass, 0.08, WING_CEILING - 0.1, 1.0, ROOM_GLASS_X, y0, -8.9, glassOpt);
  batch.box(m.aluminium, 0.12, WING_CEILING, 0.1, ROOM_GLASS_X, y0, -12.2, flat);
  batch.box(m.aluminium, 0.12, WING_CEILING, 0.1, ROOM_GLASS_X, y0, -9.4, flat);

  // Overhead green Medicine Store / Pharmacy sign visible from both the gallery and inside
  const signZ = -10.8;
  batch.box(greenMat, 0.08, 0.56, 3.2, ROOM_GLASS_X - 0.05, y0 + 2.66, signZ, flat);
  for (const face of [-1, 1]) {
    const sign = signMesh(3.08, 0.48, (ctx, w, h) => {
      ctx.fillStyle = '#15803d';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      fitText(ctx, '✚  PHARMACY · MEDICINE STORE', w / 2, h * 0.48, w * 0.92, h * 0.38, 700);
      ctx.fillStyle = '#bbf7d0';
      fitText(ctx, 'Prescription Pickup · First Floor', w / 2, h * 0.8, w * 0.9, h * 0.24, 500);
    });
    sign.position.set(ROOM_GLASS_X - 0.05 + face * 0.045, y0 + 2.94, signZ);
    sign.rotation.y = face === 1 ? Math.PI / 2 : -Math.PI / 2;
    parent.add(sign);
  }

  // Big medicine tray racks along the north, south, and east walls + 2 central island tray displays
  const medPositions: { x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number }[] = [];
  addMedicineTrayRack(batch, frameMat, trayMat, greenMat, medPositions, 10.6, y0, -12.82, 5.2, 0.55, false, 4);
  addMedicineTrayRack(batch, frameMat, trayMat, greenMat, medPositions, 10.6, y0, -8.78, 5.2, 0.55, false, 4);
  addMedicineTrayRack(batch, frameMat, trayMat, greenMat, medPositions, 14.05, y0, -10.8, 3.6, 0.55, true, 4);
  // Two waist-high big medicine display tray islands in the center aisle
  addMedicineTrayRack(batch, frameMat, trayMat, greenMat, medPositions, 10.0, y0, -10.8, 2.2, 0.72, false, 2);

  // Checkout / Pharmacist counter with green front accent, glowing POS monitor (facing pharmacist), keyboard & mouse
  const posScreenMat = new THREE.MeshStandardMaterial({
    color: '#bae6fd',
    emissive: '#38bdf8',
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });
  batch.box(counterMat, 1.0, 1.0, 2.0, 12.6, y0, -10.8, flat);
  batch.box(greenMat, 0.04, 0.82, 1.92, 12.06, y0 + 0.06, -10.8, flat);
  // Monitor stand & housing
  batch.box(steelMat, 0.14, 0.02, 0.18, 12.55, y0 + 1.0, -10.2, flat);
  batch.box(steelMat, 0.06, 0.14, 0.08, 12.55, y0 + 1.01, -10.2, flat);
  batch.box(m.black, 0.036, 0.34, 0.5, 12.55, y0 + 1.1, -10.2, flat);
  // Glowing POS screen facing the pharmacist (+X)
  batch.box(posScreenMat, 0.012, 0.29, 0.45, 12.576, y0 + 1.125, -10.2, flat);
  // Keyboard & mouse on counter in front of the pharmacist
  batch.box(m.black, 0.16, 0.018, 0.44, 12.82, y0 + 1.0, -10.2, flat);
  batch.box(m.black, 0.09, 0.022, 0.06, 12.82, y0 + 1.0, -9.88, flat);

  batch.flush(parent);

  // Render all medicine boxes across the racks & trays in ONE GPU InstancedMesh (ultra-fast draw call!)
  if (medPositions.length > 0) {
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const medMat = new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0.05 });
    const medMesh = new THREE.InstancedMesh(unitBox, medMat, medPositions.length);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < medPositions.length; i += 1) {
      const p = medPositions[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      medMesh.setMatrixAt(i, dummy.matrix);
      color.setHex(p.color);
      medMesh.setColorAt(i, color);
    }
    medMesh.instanceMatrix.needsUpdate = true;
    if (medMesh.instanceColor) medMesh.instanceColor.needsUpdate = true;
    medMesh.castShadow = false;
    medMesh.receiveShadow = true;
    parent.add(medMesh);
  }

  // Realistic translucent white plastic pharmacy carry bag with medicine boxes inside & loop handles
  const buildPlasticBag = (): THREE.Group => {
    const bag = new THREE.Group();
    const plasticMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.35,
      metalness: 0.04,
      transparent: true,
      opacity: 0.92,
    });
    const pouch = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.135, 0.25, 16), plasticMat);
    pouch.scale.set(1.05, 1, 0.62);
    pouch.position.y = -0.17;
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.125, 0.055, 16), greenMat);
    stripe.scale.set(1.07, 1, 0.64);
    stripe.position.y = -0.17;
    // Tiny colorful medicine boxes visible inside top opening of the plastic bag
    const innerA = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 0.05), new THREE.MeshStandardMaterial({ color: '#0d9488', roughness: 0.5 }));
    innerA.position.set(-0.04, -0.06, 0);
    const innerB = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.05), new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.5 }));
    innerB.position.set(0.04, -0.055, 0.01);
    // Two thin curved plastic loop handles rising cleanly to the grip point at y = 0
    for (const side of [-1, 1]) {
      const handle = new THREE.Mesh(
        new THREE.TorusGeometry(0.065, 0.009, 8, 18, Math.PI),
        plasticMat,
      );
      handle.position.set(0, -0.05, side * 0.038);
      bag.add(handle);
    }
    bag.add(pouch, stripe, innerA, innerB);
    return bag;
  };

  // 3D medicine packet placed on the counter when the pharmacist packs a prescription
  const packet = buildPlasticBag();
  packet.position.set(12.25, y0 + 1.3, -10.8);
  packet.visible = false;
  parent.add(packet);

  // Female pharmacist intern wearing light blue dress/scrubs standing behind the checkout counter
  const pharmacist = new DoctorRig3D('reception', 99, {
    startSeated: false,
    hasClipboard: true,
    lookOverride: PHARMACY_INTERN_LOOK,
  });
  pharmacist.object.position.set(13.38, y0, -10.8);
  pharmacist.object.rotation.y = -Math.PI / 2;
  // Slightly fuller / chubbier build while keeping feet planted on the floor
  pharmacist.object.scale.set(1.1, 1.0, 1.09);

  // Extended voluminous flowing back hair (~3x longer than shoulder-length layered hair)
  const hairMat = new THREE.MeshStandardMaterial({ color: '#1c1310', roughness: 0.52 });
  const longHairCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.38, -0.088),
    new THREE.Vector3(0, 1.24, -0.112),
    new THREE.Vector3(0, 1.02, -0.125),
    new THREE.Vector3(0, 0.82, -0.155),
    new THREE.Vector3(0, 0.62, -0.165),
    new THREE.Vector3(0, 0.52, -0.158),
  ]);
  const longHairSegs = 22;
  const longHairRadial = 14;
  const lFrames = longHairCurve.computeFrenetFrames(longHairSegs, false);
  const lhPos: number[] = [];
  const lhIdx: number[] = [];
  const sideAxis = new THREE.Vector3(1, 0, 0);
  const backAxis = new THREE.Vector3();
  for (let i = 0; i <= longHairSegs; i += 1) {
    const t = i / longHairSegs;
    const pt = longHairCurve.getPointAt(t);
    backAxis.crossVectors(lFrames.tangents[i], sideAxis).normalize();
    const widthX = 0.095 + 0.048 * Math.sin(t * Math.PI * 0.82) * (1 - 0.18 * t * t);
    const thickZ = 0.036 + 0.014 * Math.sin(t * Math.PI);
    for (let j = 0; j <= longHairRadial; j += 1) {
      const a = (j / longHairRadial) * Math.PI * 2;
      lhPos.push(
        pt.x + sideAxis.x * Math.cos(a) * widthX + backAxis.x * Math.sin(a) * thickZ,
        pt.y + sideAxis.y * Math.cos(a) * widthX + backAxis.y * Math.sin(a) * thickZ,
        pt.z + sideAxis.z * Math.cos(a) * widthX + backAxis.z * Math.sin(a) * thickZ,
      );
    }
  }
  const lhStride = longHairRadial + 1;
  for (let i = 0; i < longHairSegs; i += 1) {
    for (let j = 0; j < longHairRadial; j += 1) {
      const a = i * lhStride + j;
      const b = a + lhStride;
      lhIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const longHairGeo = new THREE.BufferGeometry();
  longHairGeo.setAttribute('position', new THREE.Float32BufferAttribute(lhPos, 3));
  longHairGeo.setIndex(lhIdx);
  longHairGeo.computeVertexNormals();
  const longHairMesh = new THREE.Mesh(longHairGeo, hairMat);
  pharmacist.object.add(longHairMesh);

  // Two soft side hair locks draping forward over both shoulders down to waist level
  for (const side of [-1, 1] as const) {
    const lockCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.088, 1.38, -0.02),
      new THREE.Vector3(side * 0.105, 1.24, 0.055),
      new THREE.Vector3(side * 0.112, 1.06, 0.088),
      new THREE.Vector3(side * 0.102, 0.88, 0.082),
    ]);
    const lock = new THREE.Mesh(new THREE.TubeGeometry(lockCurve, 14, 0.018, 8, false), hairMat);
    pharmacist.object.add(lock);
  }

  pharmacist.captureRestPose();
  parent.add(pharmacist.object);

  // 3 distinct ambient customers walking continuously from the First Floor gallery into the Pharmacy,
  // waiting at the counter, and leaving carrying the plastic medicine bag cleanly in their right hand.
  const customerSpecs: { look: CharacterLook; laneZ: number; offset: number }[] = [
    {
      laneZ: -10.1,
      offset: 0,
      look: {
        gender: 'male', role: 'nurse', skin: '#b57d52', lips: '#8f5446', eyes: '#382214',
        hair: '#17120f', hairStyle: 'sidePart', top: 'scrubs', topColor: '#3b82f6', trousers: '#334155',
        pose: 'relaxed', face: { width: 1, jaw: 1, chin: 1, cheek: 1, nose: 1, brow: 1 },
      },
    },
    {
      laneZ: -11.95,
      offset: 10,
      look: {
        gender: 'female', role: 'nurse', skin: '#c8946e', lips: '#a85a5e', eyes: '#3b2416',
        hair: '#1a120f', hairStyle: 'layered', top: 'scrubs', topColor: '#a855f7', trousers: '#1e293b',
        pose: 'relaxed', face: { width: 0.95, jaw: 0.89, chin: 0.88, cheek: 1.12, nose: 0.84, brow: 0.35 },
      },
    },
    {
      laneZ: -11.5,
      offset: 20,
      look: {
        gender: 'male', role: 'nurse', skin: '#a87450', lips: '#875044', eyes: '#2a1810',
        hair: '#15110f', hairStyle: 'fade', top: 'scrubs', topColor: '#f59e0b', trousers: '#272c34',
        pose: 'relaxed', face: { width: 1.01, jaw: 1.04, chin: 1.05, cheek: 1, nose: 1, brow: 1 },
      },
    },
  ];

  const customers = customerSpecs.map((spec, idx) => {
    const rig = new DoctorRig3D('reception', 101 + idx, {
      startSeated: false,
      hasClipboard: false,
      lookOverride: spec.look,
    });
    const bag = buildPlasticBag();
    // Hang cleanly downward from the palm/finger grip along local -Y (zero hand clipping between boxes!)
    bag.position.set(0.015, -0.075, 0.01);
    bag.visible = false;
    rig.attachRightHandProp(bag);
    parent.add(rig.object);
    return { rig, bag, laneZ: spec.laneZ, offset: spec.offset };
  });

  // Continuous 30s loop per customer:
  // 0-5s: walk from far gallery north/south toward Pharmacy door
  // 5-10s: enter Pharmacy & walk to counter
  // 10-14.5s: wait at counter; pharmacist hands plastic bag at 12.8s
  // 14.5-19.5s: walk out of Pharmacy holding the plastic medicine bag in right hand
  // 19.5-25s: walk away down the gallery toward the stairs/other rooms
  const cycle = 30;
  const updateCustomer = (dt: number, elapsed: number) => {
    for (const c of customers) {
      const t = (elapsed + c.offset) % cycle;
      let px = 4.4;
      let pz = -13.0;
      let yaw = 0;
      let walking = false;
      let hasBag = false;

      if (t < 5) {
        const k = t / 5;
        px = 4.4;
        pz = -13.4 + k * (c.laneZ - -13.4);
        yaw = 0;
        walking = true;
      } else if (t < 10) {
        const k = (t - 5) / 5;
        px = 4.4 + k * (11.25 - 4.4);
        pz = c.laneZ;
        yaw = Math.PI / 2;
        walking = true;
      } else if (t < 14.5) {
        px = 11.25;
        pz = c.laneZ;
        yaw = Math.PI / 2;
        walking = false;
        hasBag = t > 12.8;
      } else if (t < 19.5) {
        const k = (t - 14.5) / 5;
        px = 11.25 - k * (11.25 - 4.4);
        pz = c.laneZ;
        yaw = -Math.PI / 2;
        walking = true;
        hasBag = true;
      } else if (t < 25) {
        const k = (t - 19.5) / 5.5;
        px = 4.4;
        pz = c.laneZ + k * (-13.4 - c.laneZ);
        yaw = Math.PI;
        walking = true;
        hasBag = true;
      } else {
        c.rig.object.visible = false;
        c.bag.visible = false;
        continue;
      }

      c.rig.object.visible = true;
      c.bag.visible = hasBag;
      c.rig.object.position.set(px, y0, pz);
      c.rig.object.rotation.y = yaw;
      c.rig.setWalking(walking);
      c.rig.update(dt, elapsed);
    }
  };
  const disposeCustomer = () => {
    for (const c of customers) c.rig.dispose();
  };

  // Unused import guard for collider sync verification
  void PHARMACY_FURNITURE_COLLIDERS;
  void addShoppingTrolley;

  return { pharmacist, packet, updateCustomer, disposeCustomer };
}

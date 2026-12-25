/** Hair styles, all grown from the same cranium surface the face is sculpted on. */
import * as THREE from 'three';
import type { CharacterLook } from './DoctorBodyProfiles';
import type { RigMaterials } from './rig-materials';
import {
  Profile, bump, curveAt, lerp, loft, mix, rounded, smoothstep, taperedTube, type ColorAt, type Ring,
  type SculptBatch,
} from './rig-sculpt';

const CROWN_Y = 0.236;
const CENTRE = new THREE.Vector3(0, 0.135, 0);

/** Height of the hairline by angle from the face: forehead, temple, sideburn, over the ear, nape. */
const HAIRLINE = {
  male: [
    [0, 0.188], [0.5, 0.187], [0.85, 0.176], [1.1, 0.157], [1.25, 0.12], [1.38, 0.108], [1.5, 0.138],
    [1.8, 0.143], [2.05, 0.108], [2.35, 0.055], [Math.PI, 0.04],
  ],
  female: [
    [0, 0.191], [0.5, 0.187], [0.9, 0.171], [1.15, 0.15], [1.3, 0.128], [1.42, 0.124], [1.55, 0.14],
    [1.85, 0.143], [2.1, 0.1], [2.4, 0.055], [Math.PI, 0.045],
  ],
} as const;

/** How far the hair stands off the scalp, in metres. */
function volumeAt(look: CharacterLook, p: THREE.Vector3, angle: number): number {
  const top = smoothstep(p.y, 0.168, 0.212);
  const sweep = angle + 2.8 * (p.y - 0.18);
  const strands = 0.0007 * Math.sin(sweep * 23) * (1 - smoothstep(p.y, 0.214, CROWN_Y));
  switch (look.hairStyle) {
    case 'sidePart': {
      const dir = look.pose === 'open' ? -1 : 1;
      const part = 0.008 * bump(dir * p.x - 0.026 - p.z * 0.14, 0.0055) * top;
      const quiff = (look.greyTemples ? 0.005 : 0.012) * bump(dir * p.x + 0.027, 0.036)
        * bump(p.z - 0.055, 0.031) * smoothstep(p.y, 0.178, 0.203);
      return 0.006 + (look.greyTemples ? 0.009 : 0.013) * top + quiff - part + strands;
    }
    case 'fade': {
      const texture = 0.003 * Math.sin(p.x * 260 + p.z * 90) * Math.sin(p.z * 240 - p.x * 60);
      return 0.002 + (0.012 + texture) * top;
    }
    case 'layered':
      return 0.012 + 0.009 * top - 0.006 * bump(p.x - 0.02, 0.005) * top + strands;
    default:
      return 0.006 + 0.005 * top + strands;
  }
}

function strandColor(look: CharacterLook): ColorAt {
  const base = new THREE.Color(look.hair);
  const light = mix(base, new THREE.Color('#7a5238'), look.gender === 'female' ? 0.3 : 0.18);
  const scalp = mix(base, new THREE.Color(look.skin), 0.5);
  const grey = new THREE.Color('#a3a09b');
  return (x, y, z) => {
    const angle = Math.atan2(x, z);
    const streak = 0.52 + 0.3 * Math.sin(angle * 23 + y * 61) + 0.18 * Math.sin(angle * 34 - y * 56);
    const shine = bump(y - 0.176 - 0.008 * Math.cos(angle * 3), 0.012);
    const tone = mix(base, light, streak * (0.44 + 0.42 * shine));
    if (look.hairStyle === 'fade') return mix(tone, scalp, 1 - smoothstep(y, 0.125, 0.178));
    if (!look.greyTemples) return tone;
    const temple = smoothstep(Math.abs(x), 0.05, 0.072) * (1 - smoothstep(y, 0.165, 0.2));
    return mix(tone, grey, temple * (0.35 + 0.4 * streak));
  };
}

function hairCap(look: CharacterLook, scalp: Profile): THREE.BufferGeometry {
  const table = HAIRLINE[look.gender];
  return loft((u, v) => {
    const angle = (u * 2 - 1) * Math.PI;
    const front = bump(angle, 0.89);
    const temple = bump(Math.abs(angle) - 0.82, 0.24);
    const peak = look.hairStyle === 'fade' ? 0.002 : 0.005;
    const hairline = curveAt(table, Math.abs(angle))
      + (look.greyTemples ? 0.012 : 0.003) * temple - peak * bump(angle - 0.08, 0.18)
      + front * (0.0012 * Math.sin(13 * angle) + 0.0018 * Math.sin(4 * angle));
    const p = scalp.point(angle, lerp(hairline, CROWN_Y, Math.sin((v * Math.PI) / 2)));
    if (v === 1) p.set(0, CROWN_Y, -0.0045);
    // The root row tucks just under the skin, giving a clean hairline.
    const lift = lerp(-0.0015, volumeAt(look, p, angle), smoothstep(v, 0, 0.23));
    const outward = p.clone().sub(CENTRE).normalize();
    if (look.hairStyle === 'sidePart') {
      const flow = smoothstep(p.y, 0.177, 0.222) * smoothstep(v, 0, 0.24);
      p.x += (look.pose === 'open' ? 1 : -1) * 0.009 * flow;
    }
    return p.addScaledVector(outward, lift);
  }, 88, 24);
}

const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Shoulder-length layers: a curtain behind the ears plus two soft locks that frame the face. */
function addLayers(batch: SculptBatch, m: RigMaterials, color: ColorAt): void {
  const rings: Ring[] = [
    [-0.085, 0.08, -0.1, 0.056], [-0.05, 0.09, -0.115, 0.064], [0.02, 0.091, -0.114, 0.066], [0.1, 0.09, -0.115, 0.08],
    [0.15, 0.09, -0.115, 0.095], [0.2, 0.078, -0.1, 0.082], [0.222, 0.055, -0.072, 0.055],
  ];
  const curtain = new Profile(rings);
  const opening = 1.08;
  batch.add(m.hair, loft((u, v) => {
    const angle = lerp(opening, Math.PI * 2 - opening, u);
    const y = lerp(-0.085, 0.215, v) - (v === 0 ? 0.005 * Math.sin(angle * 9) : 0);
    return curtain.point(angle, y, 0.003 * Math.sin(y * 39 + angle * 6) + 0.0018 * Math.sin(angle * 23 + y * 14));
  }, 54, 25), color);
  for (const side of [-1, 1]) {
    const lock = [
      vec(side * 0.034, 0.208, 0.07), vec(side * 0.068, 0.175, 0.062), vec(side * 0.083, 0.11, 0.045),
      vec(side * 0.084, 0.03, 0.05), vec(side * 0.076, -0.035, 0.075), vec(side * 0.071, -0.062 - 0.019 * side, 0.114),
    ];
    batch.add(m.hair, taperedTube(lock, 32, 10, (t) => 0.016 * Math.max(0.05, Math.sin(Math.PI * (0.12 + 0.86 * t)) ** 0.6),
      vec(0.55, 1, 1)), color);
  }
}

function addBun(batch: SculptBatch, m: RigMaterials, color: ColorAt, y: number, z: number, radius: number): void {
  const bun = loft((u, v) => {
    const a = u * Math.PI * 2;
    const rise = Math.PI * (v - 0.5);
    const r = radius * (1 + 0.046 * Math.cos(a * 9 - rise * 5)) * Math.cos(rise);
    return vec(1.08 * r * Math.sin(a), y + radius * Math.sin(rise), z + 0.91 * r * Math.cos(a));
  }, 36, 16);
  batch.add(m.hair, bun, color);
  // A coil wound round the bun reads as twisted hair.
  const coil = Array.from({ length: 25 }, (_, i) => {
    const turn = (i / 24) * Math.PI * 4.4;
    const reach = radius * lerp(0.95, 0.3, i / 24);
    return vec(Math.cos(turn) * reach * 1.05, y + Math.sin(turn) * reach, z - radius * lerp(0.2, 0.82, i / 24));
  });
  batch.add(m.hair, taperedTube(coil, 90, 8, rounded(radius * 0.24, 0.1)), color);
}

function addPonytail(batch: SculptBatch, m: RigMaterials, color: ColorAt): void {
  const tail = [
    vec(0, 0.142, -0.1), vec(0, 0.15, -0.128), vec(0, 0.122, -0.155), vec(0.003, 0.05, -0.16),
    vec(0.014, -0.03, -0.166), vec(0.02, -0.112, -0.155),
  ];
  batch.add(m.hair, taperedTube(tail, 44, 14, (t) => {
    const swell = curveAt([[0, 0.013], [0.12, 0.014], [0.4, 0.026], [0.75, 0.02], [1, 0.002]], t);
    return swell;
  }, vec(1.1, 1, 0.8)), color);
  batch.add(m.gloss, new THREE.TorusGeometry(0.0135, 0.004, 10, 24).translate(0, 0.148, -0.118), new THREE.Color('#2b1f33'));
}

export function addHair(batch: SculptBatch, m: RigMaterials, look: CharacterLook, scalp: Profile): void {
  const color = strandColor(look);
  batch.add(m.hair, hairCap(look, scalp), color);
  // Short, swept temple wisps soften the transition to tied-back styles.
  if (look.gender === 'female' && look.hairStyle !== 'layered') {
    for (const side of [-1, 1]) {
      const points = [[1.1, 0.169], [1.18, 0.154], [1.28, 0.139], [1.32, 0.115]]
        .map(([a, y]) => scalp.point(side * a, y, 0.0014));
      batch.add(m.hair, taperedTube(points, 18, 7, t => 0.0036 * (1 - t ** 1.7)), color);
    }
  }
  if (look.hairStyle === 'layered') addLayers(batch, m, color);
  if (look.hairStyle === 'lowBun') addBun(batch, m, color, look.glasses ? 0.099 : 0.078, -0.12, look.glasses ? 0.038 : 0.033);
  if (look.hairStyle === 'highBun') addBun(batch, m, color, 0.198, -0.102, 0.043);
  if (look.hairStyle === 'ponytail') addPonytail(batch, m, color);
}

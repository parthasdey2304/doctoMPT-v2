/** Geometry toolkit for the 3D staff: smooth lofted surfaces, tapered tubes and per-material merging. */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** One horizontal cross-section: [y, half width, back z, front z]. Lists run bottom to top. */
export type Ring = readonly [number, number, number, number];
export type ColorAt = (x: number, y: number, z: number) => THREE.Color;

const WELD_TOLERANCE = 1e-5;

export const { lerp, clamp, smoothstep } = THREE.MathUtils;

/** Bell curve: 1 at distance 0, fading out over a few `sigma`. */
export function bump(distance: number, sigma: number): number {
  return Math.exp(-(distance * distance) / (2 * sigma * sigma));
}

export function mix(a: THREE.Color, b: THREE.Color, amount: number): THREE.Color {
  return a.clone().lerp(b, clamp(amount, 0, 1));
}

/** Piecewise-smooth lookup through [input, output] pairs sorted by input. */
export function curveAt(table: readonly (readonly [number, number])[], input: number): number {
  const next = table.findIndex(([at]) => at >= input);
  if (next === 0) return table[0][1];
  if (next === -1) return table[table.length - 1][1];
  const [x0, y0] = table[next - 1];
  const [x1, y1] = table[next];
  return lerp(y0, y1, smoothstep(input, x0, x1));
}

/** Monotone slope at a ring, so interpolated silhouettes never overshoot their control rings. */
function slopeAt(rings: readonly Ring[], i: number, channel: number): number {
  const secant = (k: number) => (rings[k + 1][channel] - rings[k][channel]) / (rings[k + 1][0] - rings[k][0]);
  if (i === 0) return secant(0);
  if (i === rings.length - 1) return secant(i - 1);
  const before = secant(i - 1);
  const after = secant(i);
  return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
}

/**
 * Smooth body surface through a stack of rounded cross-sections.
 * Angle 0 faces +Z (front) and grows towards +X. `relief` pushes the front half forward.
 */
export class Profile {
  private readonly slopes: number[][];

  constructor(
    private readonly rings: readonly Ring[],
    private readonly power = 2.3,
    private readonly relief: ((x: number, y: number) => number) | null = null,
  ) {
    this.slopes = rings.map((_, i) => [0, 1, 2, 3].map((channel) => slopeAt(rings, i, channel)));
  }

  point(angle: number, y: number, lift = 0): THREE.Vector3 {
    const halfWidth = Math.max(1e-4, this.sample(y, 1));
    const back = this.sample(y, 2);
    const front = this.sample(y, 3);
    const halfDepth = Math.max(1e-4, (front - back) / 2);
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const exponent = 2 / this.power;
    let x = halfWidth * Math.sign(sin) * Math.abs(sin) ** exponent;
    let z = halfDepth * Math.sign(cos) * Math.abs(cos) ** exponent;
    if (lift !== 0) {
      const nx = x / (halfWidth * halfWidth);
      const nz = z / (halfDepth * halfDepth);
      const length = Math.hypot(nx, nz) || 1;
      x += (nx / length) * lift;
      z += (nz / length) * lift;
    }
    z += (back + front) / 2;
    if (this.relief && cos > 0) z += this.relief(x, y) * smoothstep(cos, 0.05, 0.45);
    return new THREE.Vector3(x, y, z);
  }

  /** Direction perpendicular to the finished surface, including any sculpted relief. */
  normal(angle: number, y: number): THREE.Vector3 {
    const across = this.point(angle + 0.006, y).sub(this.point(angle - 0.006, y));
    const up = this.point(angle, y + 0.0005).sub(this.point(angle, y - 0.0005));
    return across.cross(up).normalize();
  }

  /** Point on the front half at a given x. */
  at(x: number, y: number, lift = 0): THREE.Vector3 {
    const reach = Math.min(1, Math.abs(x) / Math.max(1e-4, this.sample(y, 1)));
    return this.point(Math.sign(x) * Math.asin(reach ** (this.power / 2)), y, lift);
  }

  private sample(y: number, channel: number): number {
    const { rings, slopes } = this;
    const last = rings.length - 1;
    if (y <= rings[0][0]) return rings[0][channel];
    if (y >= rings[last][0]) return rings[last][channel];
    let i = 0;
    while (y > rings[i + 1][0]) i += 1;
    const h = rings[i + 1][0] - rings[i][0];
    const t = (y - rings[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * rings[i][channel] + (t3 - 2 * t2 + t) * h * slopes[i][channel]
      + (3 * t2 - 2 * t3) * rings[i + 1][channel] + (t3 - t2) * h * slopes[i + 1][channel];
  }
}

/** Merges coincident vertices and rebuilds normals, which hides loft seams. */
export function weld(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');
  const welded = mergeVertices(geometry, WELD_TOLERANCE);
  welded.computeVertexNormals();
  return welded;
}

export function weldAll(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return weld(mergeGeometries(geometries));
}

/** Lathe grid reshaped by `surface(u, v)`; faces point along dU x dV. */
export function loft(
  surface: (u: number, v: number) => THREE.Vector3, segments: number, rows: number,
): THREE.BufferGeometry {
  const vertices = new Float32Array((segments + 1) * (rows + 1) * 3);
  const indices: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    for (let j = 0; j <= rows; j += 1) {
      const a = i * (rows + 1) + j;
      surface(i / segments, j / rows).toArray(vertices, a * 3);
      if (i === segments || j === rows) continue;
      const b = a + rows + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  return weld(geometry);
}

/** Closed loft around a profile between two heights, with its seam at the back. */
export function loftProfile(
  profile: Profile, fromY: number, toY: number, segments: number, rows: number, lift = 0,
): THREE.BufferGeometry {
  return loft((u, v) => profile.point((u * 2 - 1) * Math.PI, lerp(fromY, toY, v), lift), segments, rows);
}

/** Tube through `points` whose radius varies along its length; `squash` flattens it per world axis. */
export function taperedTube(
  points: THREE.Vector3[], segments: number, radial: number,
  radiusAt: (t: number) => number, squash = new THREE.Vector3(1, 1, 1),
): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(points);
  const geometry = new THREE.TubeGeometry(path, segments, 1, radial, false);
  const position = geometry.getAttribute('position');
  const vertex = new THREE.Vector3();
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const centre = path.getPointAt(t);
    const radius = radiusAt(t);
    for (let j = 0; j <= radial; j += 1) {
      const index = i * (radial + 1) + j;
      vertex.fromBufferAttribute(position, index).sub(centre).multiply(squash).multiplyScalar(radius).add(centre);
      position.setXYZ(index, vertex.x, vertex.y, vertex.z);
    }
  }
  return weld(geometry);
}

/** Radius function for a tube with rounded ends. */
export function rounded(radius: number, cap = 0.08): (t: number) => number {
  return (t) => {
    const inset = Math.max(0, 1 - Math.min(t, 1 - t) / cap);
    return radius * Math.max(0.02, Math.sqrt(1 - inset * inset));
  };
}

export function ellipsoid(
  rx: number, ry: number, rz: number, x: number, y: number, z: number, detail = 20,
): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, detail, Math.ceil(detail * 0.7)).scale(rx, ry, rz).translate(x, y, z);
}

function paint(geometry: THREE.BufferGeometry, color: THREE.Color | ColorAt): void {
  const position = geometry.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < position.count; i += 1) {
    const c = color instanceof THREE.Color ? color : color(position.getX(i), position.getY(i), position.getZ(i));
    colors.push(c.r, c.g, c.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}

/** Collects vertex-coloured parts and merges them into one mesh per material. */
export class SculptBatch {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(material: THREE.Material, geometry: THREE.BufferGeometry, color: THREE.Color | ColorAt): void {
    geometry.deleteAttribute('uv');
    if (!geometry.getIndex()) {
      geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i));
    }
    paint(geometry, color);
    const list = this.parts.get(material);
    if (list) list.push(geometry);
    else this.parts.set(material, [geometry]);
  }

  flush(parent: THREE.Object3D): THREE.Mesh[] {
    const meshes = [...this.parts].map(([material, geometries]) => {
      const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    });
    this.parts.clear();
    return meshes;
  }
}

import * as THREE from 'three';
import { bump, lerp, loft, smoothstep, taperedTube, weldAll } from './rig-sculpt';
import type { VisitorBody, VisitorGender } from './VisitorBodyRig';

// Project just the posed hip triangles into the local XY plane once per outfit.
// Bin them by height so each surface sample only tests a short row of triangles.
function posedDepth(pants: THREE.SkinnedMesh, group: THREE.Group) {
  const toLocal = group.matrixWorld.clone().invert().multiply(pants.matrixWorld);
  const vertices = Array.from({ length: pants.geometry.getAttribute('position').count }, (_, i) =>
    pants.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(toLocal));
  const index = pants.geometry.getIndex()!;
  const row = (y: number) => Math.floor(y * 1000);
  const rows = new Map<number, THREE.Triangle[]>();
  for (let i = 0; i < index.count; i += 3) {
    const a = vertices[index.getX(i)], b = vertices[index.getX(i + 1)], c = vertices[index.getX(i + 2)];
    if (Math.min(a.x, b.x, c.x) > 0.055 || Math.max(a.x, b.x, c.x) < -0.055) continue;
    const lo = Math.max(-70, row(Math.min(a.y, b.y, c.y)));
    const hi = Math.min(70, row(Math.max(a.y, b.y, c.y)));
    if (lo > hi) continue;
    const triangle = new THREE.Triangle(a, b, c);
    for (let r = lo; r <= hi; r++) {
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r)!.push(triangle);
    }
  }
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
  const point = new THREE.Vector3();
  return (x: number, y: number) => {
    ray.origin.set(x, y, 0.3);
    let front = -0.12;
    for (const { a, b, c } of rows.get(row(y)) ?? []) {
      if (ray.intersectTriangle(a, b, c, true, point)) front = Math.max(front, point.z);
    }
    return front;
  };
}

/** A continuous, vertex-coloured surface for the adult exam pose. All distances in metres. */
function vulva(base: THREE.Color, reclined: boolean, skinDepth: (x: number, y: number) => number) {
  const outer = base.clone().lerp(new THREE.Color(0x9e4852), 0.22);
  const inner = base.clone().lerp(new THREE.Color(0xcc6979), 0.58);
  const shadow = inner.clone().multiplyScalar(0.48);
  const opening = inner.clone().multiplyScalar(0.12);

  function sample(x: number, y: number) {
    const side = Math.abs(x);
    const arc = Math.sqrt(Math.max(0, 1 - ((y + 0.003) / 0.051) ** 2));
    const extent = smoothstep(y, -0.054, -0.024) * (1 - smoothstep(y, 0.019, 0.046));
    const outerFold = bump(side - 0.019 * arc, 0.007) * extent;
    const lip = 0.009 * arc + 0.002 * bump(y + 0.012, 0.009);
    const innerFold = bump(side - lip, 0.0029) * extent;
    const vestibule = (1 - smoothstep(side, lip - 0.004, lip + 0.001)) * extent;
    const hood = bump(x, 0.005) * bump(y - 0.024, 0.0045);
    // Keep the meatus and introitus as separate recessed landmarks.
    const meatus = Math.hypot(x / 0.0026, (y - 0.009) / 0.0033);
    const introitus = Math.hypot(x / 0.0066, (y + 0.012) / 0.012);
    const recess = 1 - smoothstep(Math.min(meatus, introitus), 0.6, 1.14);
    const mons = bump(x, 0.026) * bump(y - 0.043, 0.015);
    const depth = 0.003 * mons + 0.006 * outerFold + 0.003 * innerFold + 0.003 * hood
      - 0.001 * vestibule - 0.001 * recess;
    // Keep the central features facing both sightlines. Turn down gently
    // around them and taper the curved surround into the underlying skin.
    const radius = Math.hypot(x / 0.051, y / (reclined && y > 0 ? 0.047 : 0.058));
    const roll = reclined ? 0.008 * (x / 0.04) ** 2 - 0.18 * y : 0.03 * y;
    const skin = skinDepth(x, y);
    const z = lerp(Math.max(skin + 0.0004, depth + roll), skin - 0.00025, smoothstep(radius, 0.4, 1));
    const color = base.clone().lerp(outer, outerFold).lerp(shadow, vestibule)
      .lerp(inner, Math.max(innerFold, hood)).lerp(opening, recess);
    return { z, color, alpha: 1 - smoothstep(radius, 0.6, 0.95) };
  }

  const geometry = loft((u, v) => new THREE.Vector3((u - 0.5) * 0.104, (v - 0.5) * 0.12, 0), 96, 112);
  const positions = geometry.getAttribute('position');
  const colors = new Float32Array(positions.count * 4);
  for (let i = 0; i < positions.count; i++) {
    const { z, color, alpha } = sample(positions.getX(i), positions.getY(i));
    positions.setZ(i, z);
    color.toArray(colors, i * 4);
    colors[i * 4 + 3] = alpha;
  }
  geometry.computeVertexNormals();
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, alphaTest: 0.01, roughness: 0.86,
  }));
  mesh.name = 'vestibule';
  // Short, sparse, tapered strands rooted directly in the curved surface.
  const hair = new THREE.MeshStandardMaterial({ color: base.clone().multiplyScalar(0.22), roughness: 1 });
  const strands: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 32; i++) {
    const x = Math.sin(i * 2.4) * (0.009 + (i % 5) * 0.004);
    const y = 0.034 + 0.007 * ((i * 0.618) % 1);
    const points = [0, 0.5, 1].map(t => {
      const sx = x * (1 - 0.19 * t) + 0.0014 * Math.sin(i + 3 * t);
      const sy = y - (0.004 + 0.001 * (i % 4)) * t;
      return new THREE.Vector3(sx, sy, sample(sx, sy).z + 0.0009 * Math.sin(t * 2.6));
    });
    strands.push(taperedTube(points, 5, 4, t => 0.00042 * (1 - 0.85 * t)));
  }
  mesh.add(new THREE.Mesh(weldAll(strands), hair));
  return mesh;
}

/** Stylized external anatomy landmarks for the private adult examination scene. */
export function buildPelvicModel(
  body: VisitorBody,
  pants: THREE.SkinnedMesh,
  gender: VisitorGender,
  skin: number,
  reclined: boolean,
  circumcised: boolean,
) {
  const group = new THREE.Group();
  group.name = 'adult-exam-model';
  group.visible = false;
  const female = gender === 'female';
  group.position.y = female ? (reclined ? -0.085 : -0.122) : (reclined ? -0.11 : -0.133);
  group.rotation.x = female ? 0 : (reclined ? 0.81 : 0.51);

  const sphere = new THREE.SphereGeometry(1, 28, 20);
  const base = new THREE.Color(skin);
  const materials = [
    new THREE.MeshStandardMaterial({ color: base, roughness: 0.86 }),
    new THREE.MeshStandardMaterial({ color: base.clone().lerp(new THREE.Color(0x873e3f), 0.36), roughness: 0.88 }),
  ];
  function landmark(name: string, tone: number, x: number, y: number, z: number,
    w: number, h: number, d: number) {
    const mesh = new THREE.Mesh(sphere, materials[tone]);
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    group.add(mesh);
    return mesh;
  }
  let update: (visible: boolean, dt: number) => void = () => {};
  if (!female) {
    landmark('scrotum-left', 0, -0.014, -0.026, 0.003, 0.016, 0.027, 0.022);
    landmark('scrotum-right', 0, 0.014, -0.026, 0.003, 0.016, 0.027, 0.022);
    const shaft = landmark('penis', 0, 0, 0, 0, 0.014, 0.03, 0.014);
    const tip = landmark(circumcised ? 'glans' : 'foreskin', circumcised ? 1 : 0,
      0, 0, 0, 0.014, 0.014, 0.013);
    const origin = new THREE.Vector3(0, 0.027, 0.006);
    const axis = new THREE.Vector3();
    function pose(amount: number) {
      const length = THREE.MathUtils.lerp(2, 7, amount) * 0.0254;
      const angle = THREE.MathUtils.lerp(0.62, 1.84, amount);
      axis.set(0, -Math.cos(angle), Math.sin(angle));
      shaft.rotation.x = -angle;
      shaft.scale.y = length / 2;
      shaft.position.copy(origin).addScaledVector(axis, length / 2);
      tip.position.copy(origin).addScaledVector(axis, length - tip.scale.y);
    }
    pose(0);
    const onset = Math.random() < 0.5 ? 5 + Math.random() * 6 : Infinity;
    let elapsed = 0;
    update = (visible, dt) => {
      if (!visible) {
        elapsed = 0;
        pose(0);
        return;
      }
      elapsed += dt;
      const t = elapsed - onset;
      const { smoothstep } = THREE.MathUtils;
      pose(smoothstep(t, 0, 12) - smoothstep(t, 17, 29));
    };
  }

  body.pelvis.add(group);
  function alignToSurface() {
    // Refresh the skinned mesh's inverse bind matrix even on the first frame
    // after a seat change. Sample beside the deep centre seam in the chair.
    body.root.updateMatrixWorld(true);
    const x = female && reclined ? 0.036 : 0;
    const origin = body.pelvis.localToWorld(new THREE.Vector3(x, group.position.y, 0.5));
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(body.pelvis.matrixWorld);
    const [hit] = new THREE.Raycaster(origin, direction, 0, 0.7).intersectObject(pants, false);
    const z = hit ? body.pelvis.worldToLocal(hit.point).z : (reclined ? 0.17 : 0.07);
    group.position.z = z + (female ? (reclined ? 0.01 : 0.016) : 0.018);
    if (female && !group.children.length) {
      group.updateMatrixWorld(true);
      group.add(vulva(base, reclined, posedDepth(pants, group)));
    }
    group.visible = true;
  }
  return {
    group,
    alignToSurface,
    update,
    dispose() {
      group.removeFromParent();
      sphere.dispose();
      const owned = new Set(materials);
      group.traverse(part => {
        if (!(part instanceof THREE.Mesh)) return;
        if (part.geometry !== sphere) part.geometry.dispose();
        owned.add(part.material);
      });
      owned.forEach(material => material.dispose());
    },
  };
}

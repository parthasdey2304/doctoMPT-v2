import * as THREE from 'three';
import { Profile, bump, lerp, loft, loftProfile, smoothstep, taperedTube, weldAll } from './rig-sculpt';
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
  const outer = base.clone().lerp(new THREE.Color(0xa84d54), 0.32);
  const inner = base.clone().lerp(new THREE.Color(0xb75060), 0.62);
  const shadow = inner.clone().multiplyScalar(0.43);
  const opening = shadow.clone().multiplyScalar(0.26);

  function sample(x: number, y: number) {
    // Both sets of folds follow the same tapered contour. The inner edges
    // converge at the hood and the posterior end, with a shallow groove between.
    const t = THREE.MathUtils.clamp((y + 0.042) / 0.075, 0, 1);
    const arc = Math.sin(Math.PI * t);
    const extent = smoothstep(t, 0, 0.19) * (1 - smoothstep(t, 0.8, 1));
    const side = Math.abs(x - 0.0008 * Math.sin(2 * Math.PI * t));
    const lip = 0.0015 + 0.006 * arc + 0.002 * bump(y - 0.004, 0.007);
    const outerFold = bump(side - lip - 0.009 * arc, 0.0075) * extent;
    const innerFold = bump(side - lip, 0.0022) * extent;
    const groove = bump(side - lip - 0.004, 0.0019) * extent;
    const vestibule = (1 - smoothstep(side, lip - 0.003, lip)) * extent;
    const hood = bump(x, 0.004) * bump(y - 0.023, 0.005);
    // Keep the meatus and introitus as separate recessed landmarks.
    const meatus = Math.hypot(x / 0.0019, (y - 0.009) / 0.003);
    const introitus = Math.hypot(side / (0.0042 + 0.001 * arc), (y + 0.012) / 0.014);
    const recess = 1 - smoothstep(Math.min(meatus, introitus), 0.45, 1.1);
    const mons = bump(x, 0.026) * bump(y - 0.043, 0.015);
    const depth = 0.003 * mons + 0.006 * outerFold + 0.004 * innerFold + 0.004 * hood
      - 0.0015 * groove - 0.001 * vestibule - 0.002 * recess;
    // Keep the central features facing both sightlines. Turn down gently
    // around them and taper the curved surround into the underlying skin.
    const radius = Math.hypot(x / 0.051, y / (reclined && y > 0 ? 0.047 : 0.058));
    const roll = reclined ? 0.011 * (x / 0.04) ** 2 + 0.12 * y : 0.13 * y;
    const skin = skinDepth(x, y);
    const z = lerp(Math.max(skin + 0.0004, depth + roll), skin - 0.00025, smoothstep(radius, 0.4, 1));
    const color = base.clone().lerp(outer, outerFold).lerp(shadow, vestibule + 0.4 * groove)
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
  pose: 'standing' | 'reclined' | 'supine',
  circumcised: boolean,
) {
  const group = new THREE.Group();
  group.name = 'adult-exam-model';
  group.visible = false;
  const female = gender === 'female';
  const reclined = pose === 'reclined';
  const standing = pose === 'standing';
  group.position.y = female ? (reclined ? -0.085 : standing ? -0.135 : -0.122) : (reclined ? -0.11 : -0.133);
  group.rotation.x = female ? 0 : (reclined ? 0.81 : standing ? 0.18 : 0.51);

  const base = new THREE.Color(skin);
  let update: (dt: number) => void = () => {};
  if (!female) {
    const skinMaterial = new THREE.MeshStandardMaterial({ color: base, roughness: 0.86 });
    // One continuous sac surface, with a subtle centre crease and asymmetry.
    const sac = new Profile([
      [-0.061, 0.0001, 0.003, 0.004], [-0.056, 0.019, -0.011, 0.021],
      [-0.038, 0.031, -0.023, 0.031], [-0.015, 0.029, -0.028, 0.027],
      [0.011, 0.02, -0.024, 0.015], [0.026, 0.001, -0.012, -0.01],
    ], 2);
    const scrotum = new THREE.Mesh(loft((u, v) => {
      const p = sac.point(u * 2 * Math.PI, lerp(-0.061, 0.026, v));
      p.y += p.x * 0.09;
      p.z -= 0.003 * bump(p.x, 0.004) * smoothstep(p.z, 0, 0.02);
      return p;
    }, 40, 32), skinMaterial);
    scrotum.name = 'scrotum';
    const shaft = new THREE.Mesh(loftProfile(new Profile([
      [-0.2, 0.015, -0.015, 0.015], [0, 0.018, -0.017, 0.017],
      [0.52, 0.016, -0.016, 0.016], [1, 0.014, -0.014, 0.014],
    ], 2), -0.2, 1, 32, 16), skinMaterial);
    shaft.name = 'penis';
    const tipProfile = new Profile([
      [-0.006, 0.013, -0.013, 0.013], [0, circumcised ? 0.018 : 0.015, -0.016, 0.016],
      [0.009, 0.016, -0.015, 0.015], [0.019, 0.011, -0.01, 0.01],
      [0.024, 0.005, -0.005, 0.005], [0.025, 0.0001, -0.0001, 0.0001],
    ], 2);
    const tip = new THREE.Mesh(loftProfile(tipProfile, -0.006, 0.025, 32, 20),
      circumcised ? new THREE.MeshStandardMaterial({
        color: base.clone().lerp(new THREE.Color(0xb7626a), 0.48), roughness: 0.82,
      }) : skinMaterial);
    tip.name = circumcised ? 'glans' : 'foreskin';
    // Rotate around the attachment point. Only the middle section changes length.
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.027, 0.006);
    pivot.add(shaft, tip);
    group.add(scrotum, pivot);
    function setLength(amount: number) {
      const length = THREE.MathUtils.lerp(2, 7, amount) * 0.0254;
      const angle = THREE.MathUtils.lerp(0.62, 1.84, amount);
      pivot.rotation.x = Math.PI - angle;
      shaft.scale.y = length - 0.025;
      tip.position.y = shaft.scale.y;
    }
    setLength(0);
    const onset = Math.random() < 0.5 ? 5 + Math.random() * 6 : Infinity;
    let elapsed = 0;
    update = (dt) => {
      elapsed += dt;
      const t = elapsed - onset;
      setLength(smoothstep(t, 0, 12) - smoothstep(t, 17, 29));
    };
  }

  body.pelvis.add(group);
  function alignToSurface() {
    // Refresh the skinned mesh's inverse bind matrix even on the first frame
    // after a seat change. Sample beside the deep centre seam in the chair.
    body.root.updateMatrixWorld(true);
    const x = female && reclined ? 0.016 : 0;
    const origin = body.pelvis.localToWorld(new THREE.Vector3(x, group.position.y, 0.5));
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(body.pelvis.matrixWorld);
    const [hit] = new THREE.Raycaster(origin, direction, 0, 0.7).intersectObject(pants, false);
    const z = hit ? body.pelvis.worldToLocal(hit.point).z : (reclined ? 0.17 : 0.07);
    group.position.z = z + (female ? (reclined ? 0.004 : 0.011) : 0.018);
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
      group.visible = false;
      group.removeFromParent();
      const owned = new Set<THREE.Material>();
      group.traverse(part => {
        if (!(part instanceof THREE.Mesh)) return;
        part.geometry.dispose();
        owned.add(part.material);
      });
      owned.forEach(material => material.dispose());
    },
  };
}

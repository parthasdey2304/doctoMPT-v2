import * as THREE from 'three';
import type { ArmParts } from './rig-limbs';
import { Profile, bump, lerp, loft, smoothstep } from './rig-sculpt';
import type { VisitorBody } from './VisitorBodyRig';

const down = new THREE.Vector3(0, -1, 0);
const { clamp } = THREE.MathUtils;

// Solve the elbow in the plane through the wrist and an outward, lowered elbow pole.
// All targets are world space so the coat's breathing and seated lean don't move the grip.
export function reachExamArm(arm: ArmParts, wrist: THREE.Vector3, orientation: THREE.Quaternion, scale: number, elbowPole?: THREE.Vector3) {
  const { shoulder, elbow, hand, side } = arm;
  const origin = shoulder.getWorldPosition(new THREE.Vector3());
  const axis = wrist.clone().sub(origin);
  const upper = -elbow.position.y * scale;
  const lower = -hand.position.y * scale;
  const distance = clamp(axis.length(), Math.abs(upper - lower) + 0.001, upper + lower - 0.0001);
  axis.normalize();
  const along = (upper ** 2 - lower ** 2 + distance ** 2) / (2 * distance);
  const bend = (elbowPole ?? new THREE.Vector3(side * 0.48, -1, -0.35)).projectOnPlane(axis).normalize();
  const humerus = axis.clone().multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, upper ** 2 - along ** 2)));
  const forearm = axis.multiplyScalar(distance).sub(humerus);
  // Solve in torso space so turning around cannot add a half-turn of sleeve twist.
  const toLocal = shoulder.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
  const upperRotation = new THREE.Quaternion().setFromUnitVectors(down, humerus.normalize().applyQuaternion(toLocal));
  const lowerRotation = new THREE.Quaternion().setFromUnitVectors(down, forearm.normalize().applyQuaternion(toLocal));
  shoulder.quaternion.copy(upperRotation);
  elbow.quaternion.copy(upperRotation.invert()).multiply(lowerRotation);
  hand.quaternion.copy(lowerRotation.invert()).multiply(toLocal).multiply(orientation);
}

export function buildUrologyExamModel(
  body: VisitorBody,
  pants: THREE.SkinnedMesh,
  skin: number,
  circumcised: boolean,
  reclined = false,
) {
  const group = new THREE.Group();
  group.name = 'adult-exam-model';
  group.visible = false;
  group.position.y = -0.133;
  group.rotation.x = 0.51;
  const base = new THREE.Color(skin);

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
  // Build a single closed mesh so a side view cannot see inside either seam.
  const profile = new Profile([
    [-0.18, 0.015, -0.015, 0.015], [0, 0.017, -0.016, 0.016],
    [0.6, 0.0155, -0.015, 0.015], [1, 0.014, -0.014, 0.014],
    [1.005, circumcised ? 0.017 : 0.015, -0.016, 0.016],
    [1.012, 0.015, -0.014, 0.014], [1.021, 0.009, -0.009, 0.009],
    [1.026, 0.003, -0.003, 0.003],
  ], 2);
  const geometry = loft((u, v) => {
    if (v === 0) return new THREE.Vector3(0, -0.19, 0);
    if (v === 1) return new THREE.Vector3(0, 1.027, 0);
    const y = v <= 0.7 ? lerp(-0.18, 1, v / 0.7) : lerp(1, 1.027, (v - 0.7) / 0.3);
    return profile.point((u * 2 - 1) * Math.PI, y);
  }, 40, 50);
  const positions = geometry.getAttribute('position');
  const relaxed = 0.030;
  const firm = 0.085;
  const extended = positions.clone();
  const colors = [];
  const tipColor = circumcised ? base.clone().lerp(new THREE.Color(0xb7626a), 0.38) : base;
  for (let i = 0; i < positions.count; i++) {
    const t = positions.getY(i);
    const shaft = clamp(t, 0, 1);
    const root = Math.min(0, t) * 0.16;
    const buried = smoothstep(-t, 0, 0.19) * 0.055;
    positions.setZ(i, positions.getZ(i) + buried);
    extended.setZ(i, extended.getZ(i) + buried);
    const tip = Math.max(0, t - 1);
    positions.setY(i, root + relaxed * shaft + tip);
    extended.setY(i, root + firm * shaft + tip);
    const color = base.clone().lerp(tipColor, smoothstep(t, 1, 1.012));
    colors.push(color.r, color.g, color.b);
  }
  geometry.computeVertexNormals();
  const extendedGeometry = new THREE.BufferGeometry();
  extendedGeometry.setIndex(geometry.getIndex());
  extendedGeometry.setAttribute('position', extended);
  extendedGeometry.computeVertexNormals();
  geometry.morphAttributes.position = [extended];
  geometry.morphAttributes.normal = [extendedGeometry.getAttribute('normal')];
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const surface = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.86,
  }));
  surface.name = 'penis';
  const pivot = new THREE.Group();
  pivot.position.set(0, 0.027, 0.011);
  pivot.scale.setScalar(1.5);
  const grip = new THREE.Object3D();
  const tip = new THREE.Object3D();
  tip.name = circumcised ? 'glans' : 'foreskin';
  pivot.add(surface, grip, tip);
  group.add(scrotum, pivot);

  function setFirmness(amount: number) {
    pivot.rotation.x = Math.PI - lerp(0.34, 1.6, amount) - (reclined ? 0.68 : 0) + (grip.userData.tilt ?? 0);
    surface.morphTargetInfluences![0] = amount;
    const shaftLength = lerp(relaxed, firm, amount);
    grip.position.y = shaftLength * 0.52;
    tip.position.y = shaftLength + 0.027;
  }

  setFirmness(0);
  let contactTime = 0;
  let firmness = 0;
  function update(dt: number, contact: boolean) {
    const before = contactTime;
    if (grip.userData.finished) contactTime = 0;
    else if (contactTime < 0.95) contactTime = contact ? contactTime + dt : 0;
    const desired = smoothstep(contactTime, 0.12, 0.95);
    firmness = lerp(firmness, desired, 1 - Math.exp(-dt * (contact ? 8 : 2)));
    setFirmness(firmness);
    const gel = grip.userData.gel ?? 0;
    surface.material.roughness = 0.86 - 0.65 * gel;
    surface.material.color.setRGB(1 + 0.06 * gel, 1 + 0.06 * gel, 1 + 0.06 * gel);
    return before < 0.95 && contactTime >= 0.95;
  }

  body.pelvis.add(group);

  return {
    contactTarget: grip,
    get inspectionTarget() { return firmness >= 0.86 ? tip : undefined; },
    update,
    alignToSurface() {
      body.root.updateMatrixWorld(true);
      const origin = body.pelvis.localToWorld(new THREE.Vector3(0, group.position.y, 0.5));
      const direction = new THREE.Vector3(0, 0, -1).transformDirection(body.pelvis.matrixWorld);
      const [hit] = new THREE.Raycaster(origin, direction, 0, 0.7).intersectObject(pants, false);
      const depth = hit ? body.pelvis.worldToLocal(hit.point).z : 0.07;
      group.position.z = depth + 0.018;
      group.visible = true;
    },
    dispose() {
      group.visible = false;
      group.removeFromParent();
      geometry.dispose();
      scrotum.geometry.dispose();
      surface.material.dispose();
      skinMaterial.dispose();
    },
  };
}

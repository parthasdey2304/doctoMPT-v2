import * as THREE from 'three';
import type { VisitorBody, VisitorGender } from './VisitorBodyRig';

/** Simplified, non-photorealistic external landmarks for the adult exam pose. */
export function buildPelvicModel(body: VisitorBody, gender: VisitorGender, skin: number, reclined: boolean, circumcised: boolean) {
  const group = new THREE.Group();
  group.name = 'adult-exam-model';
  group.visible = false;
  const female = gender === 'female';
  const surface = female ? (reclined ? 0.111 : 0.062) : (reclined ? 0.14 : 0.081);
  group.position.set(0, reclined ? -0.11 : -0.133, surface);
  group.rotation.x = reclined ? 0.81 : 0.51;
  const sphere = new THREE.SphereGeometry(1, 24, 16);
  const base = new THREE.Color(skin);
  const materials = [base, base.clone().lerp(new THREE.Color(0x873e3f), 0.36), base.clone().multiplyScalar(0.42)]
    .map(color => new THREE.MeshStandardMaterial({ color, roughness: 0.86 }));
  function landmark(name: string, tone: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    const part = new THREE.Mesh(sphere, materials[tone]);
    part.name = name;
    part.position.set(x, y, z);
    part.scale.set(w, h, d);
    group.add(part);
    return part;
  }
  let update: (visible: boolean, dt: number) => void = () => {};
  if (female) {
    // Only the external vulva and vestibule are visible from this view.
    for (const side of [-1, 1]) {
      landmark('outer-fold', 0, side * 0.012, 0, -0.002, 0.013, 0.042, 0.012).rotation.z = -side * 0.08;
      landmark('inner-fold', 1, side * 0.005, 0, 0.005, 0.004, 0.029, 0.005);
    }
    landmark('vestibule', 2, 0, -0.006, 0.004, 0.004, 0.019, 0.003);
  } else {
    landmark('scrotum', 0, 0, -0.02, 0.003, 0.029, 0.033, 0.023);
    const shaft = landmark('penis', 0, 0, 0, 0, 0.014, 0.03, 0.014);
    const tip = landmark(circumcised ? 'glans' : 'foreskin', circumcised ? 1 : 0,
      0, 0, 0, 0.014, 0.014, 0.013);
    const origin = new THREE.Vector3(0, 0.027, 0.006);
    const axis = new THREE.Vector3();
    function pose(amount: number) {
      // Illustrative dimensions in metres. Keep the base fixed to the pelvis.
      const length = THREE.MathUtils.lerp(2, 7, amount) * 0.0254;
      const angle = THREE.MathUtils.lerp(0.62, 1.84, amount);
      axis.set(0, -Math.cos(angle), Math.sin(angle));
      shaft.rotation.x = -angle;
      shaft.scale.y = length / 2;
      shaft.position.copy(origin).addScaledVector(axis, length / 2);
      tip.position.copy(origin).addScaledVector(axis, length - tip.scale.y);
    }
    pose(0);
    // One optional transient event per outfit. This is a simulation choice,
    // independent of staff actions, not a clinical frequency estimate.
    const onset = Math.random() < 0.5 ? 5 + Math.random() * 6 : Infinity;
    let elapsed = 0;
    update = (visible, dt) => {
      if (!visible && elapsed === 0) return;
      elapsed = visible ? elapsed + dt : 0;
      const t = elapsed - onset;
      const { smoothstep } = THREE.MathUtils;
      pose(smoothstep(t, 0, 7) - smoothstep(t, 12, 22));
    };
  }
  body.pelvis.add(group);
  return {
    group,
    update,
    dispose() {
      group.removeFromParent();
      sphere.dispose();
      materials.forEach(material => material.dispose());
    },
  };
}

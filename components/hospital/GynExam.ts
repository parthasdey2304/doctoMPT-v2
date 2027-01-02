import * as THREE from 'three';
import type { ArmParts } from './rig-limbs';
import { GYN_STATION } from './gynecology-chair';

const { smoothstep, clamp } = THREE.MathUtils;
const down = new THREE.Vector3(0, -1, 0);
const forward = new THREE.Vector3(0, 0, 1);
const halfPi = Math.PI / 2;

// Solve the elbow in the plane through the wrist and an outward, lowered elbow pole.
// All targets are world space so the coat's breathing and seated lean don't move the grip.
function reach(arm: ArmParts, wrist: THREE.Vector3, orientation: THREE.Quaternion, scale: number) {
  const { shoulder, elbow, hand, side } = arm;
  const origin = shoulder.getWorldPosition(new THREE.Vector3());
  const axis = wrist.clone().sub(origin);
  const upper = -elbow.position.y * scale;
  const lower = -hand.position.y * scale;
  const distance = clamp(axis.length(), Math.abs(upper - lower) + 0.001, upper + lower - 0.0001);
  axis.normalize();
  const along = (upper ** 2 - lower ** 2 + distance ** 2) / (2 * distance);
  const bend = new THREE.Vector3(side * 0.48, -1, -0.35).projectOnPlane(axis).normalize();
  const humerus = axis.clone().multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, upper ** 2 - along ** 2)));
  const forearm = axis.multiplyScalar(distance).sub(humerus);
  const upperRotation = new THREE.Quaternion().setFromUnitVectors(down, humerus.normalize());
  const lowerRotation = new THREE.Quaternion().setFromUnitVectors(down, forearm.normalize());
  shoulder.quaternion.copy(shoulder.parent!.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(upperRotation);
  elbow.quaternion.copy(upperRotation.invert()).multiply(lowerRotation);
  hand.quaternion.copy(lowerRotation.invert()).multiply(orientation);
}

export class GynExam {
  private patient: THREE.Group | null = null;
  private tool?: THREE.Object3D;
  private readonly home = new THREE.Vector3();
  private readonly rest = new THREE.Quaternion();
  private readonly light = new THREE.SpotLight(0xfff7df, 0, 0.56, 0.26, 0.65, 2);
  private contact?: THREE.Vector3;
  private time = 0;
  trayReach = 0;

  constructor(private torch: THREE.Group) {
    this.light.position.set(0, 0, 0.093);
    this.light.target.position.z = 0.45;
    torch.add(this.light, this.light.target);
  }

  setTool(tool?: THREE.Object3D) {
    this.tool = tool;
    if (tool) {
      this.home.copy(tool.position);
      this.rest.copy(tool.quaternion);
    }
  }

  setPatient(patient: THREE.Group | null) {
    if (patient === this.patient) return;
    this.patient = patient;
    this.reset();
  }

  reset() {
    this.time = 0;
    this.trayReach = 0;
    this.contact = undefined;
    this.light.intensity = 0;
    if (this.tool) {
      this.tool.position.copy(this.home);
      this.tool.quaternion.copy(this.rest);
    }
  }

  update(dt: number, arms: ArmParts[], torso: THREE.Group, floor: number) {
    const { stool, patientPelvis } = GYN_STATION;
    const point = (x: number, y: number, z: number) => new THREE.Vector3(stool.x + x, floor + y, stool.z + z);
    const scale = torso.getWorldScale(new THREE.Vector3()).y;
    const [left, right] = arms;
    if (this.patient && !this.contact) {
      // Sample the fitted clothing once per seated patient, after posing the skeleton.
      this.patient.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(point(0.05, patientPelvis.y + 0.036, 0), forward, 0.4, 0.78);
      this.contact = ray.intersectObject(this.patient)[0]?.point;
    }
    if (this.contact) this.time += dt;
    const t = this.time % 14;
    const press = smoothstep(t, 0.35, 1.6) - smoothstep(t, 3.6, 4.5);
    const tray = this.tool ? smoothstep(t, 4.5, 5.9) - smoothstep(t, 6.25, 7.65)
      + smoothstep(t, 10.5, 11.9) - smoothstep(t, 12.25, 13.65) : 0;
    this.trayReach = tray;
    const pinch = smoothstep(t, 5.9, 6.18) - smoothstep(t, 11.92, 12.22);
    for (const mesh of left.hand.children) {
      if (mesh instanceof THREE.Mesh && mesh.morphTargetInfluences && mesh.visible) {
        mesh.morphTargetInfluences[0] = this.tool ? pinch : 0;
      }
    }
    const holding = !!this.tool && t >= 6.1 && t < 12.05;
    const inspect = holding ? smoothstep(t, 7.65, 8.55) - smoothstep(t, 9.65, 10.5) : 0;
    const surface = this.contact ?? point(0.05, 0.92, 0.59);
    const aim = surface.clone();
    aim.x -= 0.04 + 0.022 * Math.sin(t * 1.7) * (1 - inspect);
    aim.y += 0.018 * Math.sin(t * 2.2) * (1 - inspect);
    aim.x += 0.04 * inspect;
    this.light.intensity = 0.085 * smoothstep(this.time, 0.35, 1.4);

    const grip = point(-0.098, 0.966 + 0.055 * tray, 0.355);
    const direction = aim.clone().sub(grip).normalize();
    const pen = new THREE.Quaternion().setFromUnitVectors(forward, direction);
    const rightPose = pen.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -halfPi));
    reach(right, grip.sub(this.torch.position.clone().multiplyScalar(scale * right.hand.scale.x).applyQuaternion(rightPose)), rightPose, scale);

    const dock = this.tool?.parent?.localToWorld(this.home.clone()) ?? point(0.66, 0.87, -0.03);
    const leftPose = new THREE.Quaternion().setFromEuler(new THREE.Euler(-halfPi, halfPi * tray, 0, 'YXZ'));
    leftPose.multiply(new THREE.Quaternion().setFromAxisAngle(down, 0.35 + (halfPi - 0.35) * tray));
    const handScale = scale * left.hand.scale.x;
    const offset = new THREE.Vector3(-0.026, -0.095, 0.016).multiplyScalar(handScale).applyQuaternion(leftPose);
    const target = point(0.139, 0.956, 0.303);
    if (holding) {
      target.lerp(surface.clone().addScaledVector(forward, -0.137), inspect);
    } else {
      target.lerp(surface.clone().add(new THREE.Vector3(0.028, -0.008, -0.151).multiplyScalar(handScale)).add(offset), press);
    }
    // Sweep back around the foot support and lift clear of the raised tray rim.
    target.lerp(dock, tray);
    const arc = 4 * tray * (1 - tray);
    target.z -= 0.215 * arc;
    target.y += 0.055 * arc;
    reach(left, target.clone().sub(offset), leftPose, scale);
    if (this.tool?.parent) {
      if (holding) {
        this.tool.position.copy(this.tool.parent.worldToLocal(target));
        this.tool.quaternion.identity().slerp(this.rest, tray);
      } else {
        this.tool.position.copy(this.home);
        this.tool.quaternion.copy(this.rest);
      }
    }
    return aim.lerp(dock, tray);
  }
}

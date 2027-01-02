import * as THREE from 'three';
import type { DoctorRig3D } from './DoctorRig3D';
import type { HospitalRoom } from './hospital-layout';

export const UROLOGY_DESK_JAR = 'room-302-specimen-container-1';
export const UROLOGY_DESK_GEL = 'room-302-exam-gel';
export const UROLOGY_BEDSIDE_TRAY = 'room-302-bedside-tray';

export type UrologyNurseStop = 'desk' | 'handoff' | 'opposite' | 'assist' | 'withdraw' | 'tray' | 'store' | 'sink' | 'home';
type Phase = 'idle' | 'pickup' | 'walk' | 'gel' | 'placeGel' | 'jar' | 'placeJar' | 'ready';

export function urologyNursePath(room: HospitalRoom, stop: UrologyNurseStop, trackX: number) {
  if (room.code === '103') {
    const home = { x: room.desk.x - 1.05, z: room.center.z - 1.32 };
    const desk = { x: room.desk.x - 0.86, z: room.desk.z - 0.32 };
    const aisle = { x: -12.3, z: -11.78 };
    const handoff = { x: -12.96, z: -11.59 };
    if (stop === 'desk') return [{ x: trackX, z: home.z }, home, desk];
    if (stop === 'handoff') return [home, aisle, handoff];
    if (stop === 'store') return [aisle, home, desk];
    if (stop === 'home') return [home];
    return [handoff];
  }
  const footZ = room.couch.z + 1.32;
  const beside = { x: room.couch.x - 0.41, z: footZ };
  const foot = { x: room.couch.x + 0.21, z: footZ };
  const aisle = { x: room.couch.x - 1.22, z: footZ };
  const desk = { x: room.desk.x + 0.88, z: footZ };
  if (stop === 'tray') return [beside, aisle, { x: aisle.x, z: room.couch.z + 0.55 }];
  if (stop === 'store') return [aisle, desk, { x: desk.x, z: room.desk.z + 0.29 }];
  if (stop === 'sink') return [
    { x: 12.2, z: room.couch.z + 0.3 },
    { x: 12.2, z: room.bounds.minZ + 0.8 },
  ];
  if (stop === 'home') return [{ x: 12.2, z: footZ }, { x: room.desk.x + 1.05, z: footZ }];
  if (stop === 'assist') return [beside, { x: beside.x, z: room.couch.z + 0.46 }];
  if (stop === 'withdraw') return [beside, foot];
  if (stop === 'desk') return [
    { x: trackX, z: footZ },
    { x: room.desk.x + 0.96, z: footZ },
    { x: room.desk.x + 0.96, z: room.couch.z + 0.62 },
  ];
  if (stop === 'handoff') return [
    { x: room.desk.x + 1.13, z: footZ },
    { x: room.couch.x - 1.12, z: footZ },
    { x: room.couch.x - 1.12, z: room.couch.z + 0.68 },
  ];
  return [
    { x: room.couch.x - 0.92, z: footZ },
    { x: room.couch.x + 0.21, z: footZ },
  ];
}

const LEAN_SECONDS = 0.8;
const CONTACT_END = LEAN_SECONDS + 10;
const POUR_START = CONTACT_END + 0.6;
const POUR_END = POUR_START + 0.18;

const HANDOFF_SECONDS = 0.38;
const PLACEMENT_SECONDS = 0.3;
const JAR_HAND_HEIGHT = 0.045;
const GEL_HAND_HEIGHT = 0.066;

export class UrologySpecimenDelivery {
  private phase: Phase = 'idle';
  private elapsed = 0;
  private readonly jarHome: THREE.Vector3;
  private readonly gelHome: THREE.Vector3;

  constructor(
    private readonly jar: THREE.Object3D,
    private readonly gel: THREE.Object3D,
    private readonly tray: THREE.Object3D,
    private readonly water?: THREE.Object3D,
    private readonly chair = false,
  ) {
    this.stream.visible = false;
    this.jar.add(this.stream, this.inflow);
    this.inflow.visible = false;
    this.jarHome = jar.position.clone();
    this.gelHome = gel.position.clone();
  }

  private stage: 'waiting' | 'apply' | 'collect' | 'assist' | 'seal' | 'wash' | 'done' = 'waiting';
  private clock = 0;
  private cleanup?: 'tray' | 'store' | 'sink' | 'home';
  private cleanupTime = 0;
  private lastStop?: UrologyNurseStop;
  private assistantReady = false;
  private stored = false;
  private assisted = false;
  private confirmed = false;

  get asking() {
    return !this.chair && this.stage === 'collect' && !this.confirmed && this.clock >= 6 && this.clock < 20;
  }

  answer(ready: boolean) {
    if (!this.asking) return;
    if (ready) {
      this.confirmed = true;
    } else {
      this.assistantReady = false;
      this.assisted = true;
      this.next('assist');
    }
  }
  private readonly stream = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.003, 1, 10),
    new THREE.MeshStandardMaterial({ color: 0xfffdf2 }));
  private readonly inflow = this.stream.clone();
  private readonly up = new THREE.Vector3(0, 1, 0);

  private next(stage: UrologySpecimenDelivery['stage']) {
    this.stage = stage;
    this.clock = 0;
  }

  animate(dt: number, doctor: DoctorRig3D) {
    if (!this.isReady) return;
    const target = doctor.urologyContactTarget;
    const tip = doctor.urologyInspectionTarget;
    if (this.stage === 'waiting' && target && tip) this.next('apply');
    if (!target || !tip || this.stage === 'waiting') return;
    const t = this.clock += this.stage === 'assist' && !this.assistantReady ? 0 : dt;
    const center = target.getWorldPosition(new THREE.Vector3());
    const end = tip.getWorldPosition(new THREE.Vector3());
    const slot = this.trayPosition(true);
    slot.y += JAR_HAND_HEIGHT;
    // Keep the upright cup beneath the tip, just beyond the hand.
    const hold = end.clone().add(new THREE.Vector3(-0.012, -0.064, this.chair ? -0.061 : 0.061));
    const ease = THREE.MathUtils.smoothstep;
    doctor.urologyJarPoseBlend = 1;
    if (this.stage === 'apply') {
      const gel = this.trayPosition(false);
      gel.y += GEL_HAND_HEIGHT;
      const blend = ease(t, 0, 0.25) - ease(t, 0.48, 0.7);
      doctor.urologyOtherSupplyReach = gel.lerp(end.clone().add(new THREE.Vector3(-0.062, 0.02, 0)), blend);
      target.userData.gel = ease(t, 0.25, 0.75);
      doctor.gripTravel = 0.016 * Math.sin(2 * Math.PI * ease(t, 0.25, 0.82));
      if (t >= 0.85) this.next('collect');
    } else if (this.stage === 'assist') {
      const cup = this.assistedCup(end);
      doctor.urologyOtherSupplyReach = slot.lerp(cup, ease(t, CONTACT_END - 0.5, POUR_START));
      doctor.urologyJarReach = doctor.urologyJarCarryPoint();
      target.userData.tilt = 0;
      if (t >= POUR_END) this.next('seal');
    } else if (this.stage === 'collect') {
      target.userData.tilt = 0.47 * ease(t, 19.5, 20);
      doctor.urologyOtherSupplyReach = slot.lerp(hold, ease(t, 0, 0.45));
      doctor.gripTravel = 0.023 * Math.sin(t * Math.PI * 3.2) * (1 - ease(t, 19.6, 20));
      if (t >= 20.85) this.next('seal');
    } else if (this.stage === 'seal') {
      if (this.chair) slot.copy(this.chairHandoff());
      const jar = (this.assisted ? this.assistedCup(end) : hold).lerp(slot, ease(t, 0.48, 0.95));
      doctor.urologyOtherSupplyReach = jar;
      doctor.urologyJarReach = (this.assisted ? doctor.urologyJarCarryPoint() : center).lerp(jar.clone().add(new THREE.Vector3(0, 0.065, 0)), ease(t, 0, 0.32));
      target.userData.tilt = this.assisted ? 0 : 0.47 * (1 - ease(t, 0.42, 0.98));
      if (t >= 1) {
        target.userData.finished = true;
        this.cleanup = this.chair ? 'store' : 'tray';
        this.cleanupTime = 0;
        this.next(this.water ? 'wash' : 'done');
      }
    }
  }

  private chairHandoff() {
    return new THREE.Vector3(-13.12, 1.04, -11.26);
  }

  private finish(doctor: DoctorRig3D, dt: number) {
    if (this.stage !== 'wash' || !this.water) return;
    const sink = this.water.getWorldPosition(new THREE.Vector3());
    doctor.faceSink(sink);
    if (!doctor.isAtExamPosition) return;
    const t = this.clock += dt;
    this.water.visible = t > 0.45 && t < 4.5;
    doctor.washing = true;
    doctor.urologyJarPoseBlend = THREE.MathUtils.smoothstep(t, 0.12, 0.55);
    const rub = 0.032 * Math.sin(t * 11);
    doctor.urologyJarReach = sink.clone().add(new THREE.Vector3(-0.026, 0.027, 0.04 + rub));
    doctor.urologyOtherSupplyReach = sink.clone().add(new THREE.Vector3(0.026, -0.012, 0.04 - rub));
    if (t > 4.8) this.next('done');
  }

  private returnSupplies(dt: number, arrived: boolean, nurse: DoctorRig3D) {
    const stop = this.cleanup;
    if (!stop || stop === 'home') return;
    const t = this.cleanupTime += arrived ? dt : 0;
    const ease = THREE.MathUtils.smoothstep;
    if (stop === 'sink') {
      if (!this.water || !arrived) return;
      const bend = ease(t, 0.18, 0.95) - ease(t, 3.05, 3.8);
      this.water.visible = t > 0.45 && t < 3.35;
      nurse.assistPoint = this.water.getWorldPosition(new THREE.Vector3());
      nurse.assistPoint.y += 0.035 + 0.014 * Math.sin(t * 7);
      nurse.assistPoint.z += 0.035;
      nurse.assistBlend = bend;
      if (t >= 3.85) this.cleanup = 'home';
      return;
    }
    if (stop === 'store') {
      nurse.urologyJarCarry = nurse.urologyOtherSupplyCarry = true;
      // Let the doctor leave the shared sink before the nurse approaches.
      if (arrived && this.stage === 'done' && t > 1.1) {
        this.stored = true;
        this.cleanup = this.assisted && this.water ? 'sink' : 'home';
        this.cleanupTime = 0;
        nurse.urologyJarCarry = nurse.urologyOtherSupplyCarry = false;
        return;
      }
    }
    if (!arrived) return;
    const atTray = stop === 'tray';
    const reach = ease(t, 0.12, 0.62) - ease(t, 0.75, 1.1);
    const destination = (isJar: boolean) => {
      const height = isJar ? JAR_HAND_HEIGHT : GEL_HAND_HEIGHT;
      if (!atTray) return isJar ? this.home(this.jar, this.jarHome, height) : this.home(this.gel, this.gelHome, height);
      const point = this.trayPosition(isJar);
      point.y += height;
      return point;
    };
    nurse.urologyJarPoseBlend = atTray ? ease(t, 0, 0.32) : 1 - ease(t, 0.75, 1.1);
    nurse.urologyJarReach = nurse.urologyJarCarryPoint().lerp(destination(true), reach);
    nurse.urologyOtherSupplyReach = nurse.urologyJarCarryPoint(1).lerp(destination(false), reach);
    if (atTray && t >= 1.1) {
      this.cleanup = 'store';
      this.cleanupTime = 0;
    }
  }

  private assistedCup(end: THREE.Vector3) {
    return end.clone().add(new THREE.Vector3(-0.15, 0.065, 0.14));
  }

  private showSample(doctor: DoctorRig3D, nurse?: DoctorRig3D) {
    const lid = this.jar.getObjectByName('sample-lid');
    const fill = this.jar.getObjectByName('sample-fill');
    const t = this.clock;
    const collecting = this.stage === 'collect';
    const assisting = this.stage === 'assist';
    const sealing = this.stage === 'seal';
    const progress = assisting ? THREE.MathUtils.smoothstep(t, POUR_START, POUR_END)
      : collecting ? THREE.MathUtils.smoothstep(t, 20, 20.85)
      : this.stored || sealing || this.stage === 'wash' || this.stage === 'done' ? 1 : 0;
    if (fill) {
      fill.visible = progress > 0;
      fill.scale.y = 0.024 * progress;
      fill.position.y = 0.003 + fill.scale.y / 2;
    }
    if (lid) {
      lid.position.set(0, 0.08, 0);
      lid.rotation.y = 0;
      if (collecting || sealing || assisting) {
        const open = assisting || (this.assisted && collecting) ? 1 : collecting ? THREE.MathUtils.smoothstep(t, 0, 0.18)
          : 1 - THREE.MathUtils.smoothstep(t, 0, 0.42);
        const rest = this.tray.localToWorld(new THREE.Vector3(0.078, 0.009, 0.04));
        lid.position.lerp(this.jar.worldToLocal(rest), open);
        lid.position.y += 0.08 * Math.sin(Math.PI * open);
        lid.rotation.y = open * Math.PI;
      }
    }
    this.stream.visible = this.inflow.visible = false;
    if ((collecting || assisting) && progress > 0 && doctor.urologyInspectionTarget) {
      const start = assisting ? nurse?.mouthPosition() : doctor.urologyInspectionTarget.getWorldPosition(new THREE.Vector3());
      if (!start) return;
      const a = this.jar.worldToLocal(start);
      const rim = new THREE.Vector3(a.x * 0.26, 0, a.z * 0.26).clampLength(0, 0.022);
      rim.y = 0.083;
      this.connect(this.stream, a, rim);
      this.connect(this.inflow, rim, new THREE.Vector3(0, 0.003 + progress * 0.024, 0));
    }
  }

  private connect(part: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    part.position.copy(a).lerp(b, 0.5);
    part.scale.y = a.distanceTo(b);
    part.quaternion.setFromUnitVectors(this.up, b.clone().sub(a).normalize());
    part.visible = true;
  }

  get nurseStop(): UrologyNurseStop | undefined {
    if (this.cleanup) return this.cleanup;
    if (this.phase === 'idle') return undefined;
    if (this.phase === 'pickup') return 'desk';
    if (this.stage === 'assist' || (this.assisted && this.stage === 'seal' && this.clock < 0.65)) return 'assist';
    if (this.phase === 'ready' && this.chair) return 'handoff';
    if (this.phase === 'ready') return this.assisted ? 'withdraw' : 'opposite';
    return 'handoff';
  }

  get canApproachBed(): boolean {
    return this.stage !== 'done' && this.phase !== 'idle';
  }

  get completed() { return this.stage === 'wash' || this.stage === 'done'; }

  get isReady(): boolean {
    return this.phase === 'ready' && !this.completed;
  }

  prepare(dt: number, active: boolean, nurseArrived: boolean, doctor: DoctorRig3D, nurse: DoctorRig3D, onBed = true): void {
    nurse.assistPoint = undefined;
    nurse.assistBlend = 0;
    this.assistantReady = this.stage === 'assist' && this.lastStop === 'assist' && nurseArrived;
    const arrived = nurseArrived && this.lastStop === this.nurseStop;
    this.lastStop = this.nurseStop;
    if (active && onBed && this.assistantReady && doctor.urologyInspectionTarget) {
      const end = doctor.urologyInspectionTarget.getWorldPosition(new THREE.Vector3());
      const t = this.clock;
      const ease = THREE.MathUtils.smoothstep;
      const release = ease(t, CONTACT_END, POUR_START);
      const axis = new THREE.Vector3(0, 1, 0).transformDirection(doctor.urologyInspectionTarget.matrixWorld);
      const depth = 0.039 * (1 - Math.cos(Math.max(0, t - LEAN_SECONDS) * 2 * Math.PI));
      const aboveCup = this.assistedCup(end);
      aboveCup.y += 0.09;
      nurse.assistPoint = end.addScaledVector(axis, -depth).lerp(aboveCup, release);
      nurse.assistPoint.y += 0.045 * Math.sin(Math.PI * release);
      nurse.assistBlend = ease(t, 0, LEAN_SECONDS);
    }
    if (active && onBed && this.assisted && this.stage === 'seal' && doctor.urologyInspectionTarget) {
      nurse.assistPoint = this.assistedCup(doctor.urologyInspectionTarget.getWorldPosition(new THREE.Vector3()));
      nurse.assistPoint.y += 0.09;
      nurse.assistBlend = 1 - THREE.MathUtils.smoothstep(this.clock, 0, 0.65);
    }
    doctor.gripTravel = 0;
    doctor.urologyJarPoseBlend = 1;
    doctor.washing = false;
    doctor.urologyOtherSupplyReach = undefined;
    doctor.urologyJarReach = undefined;
    doctor.urologyJarCarry = false;
    nurse.urologyJarReach = undefined;
    nurse.urologyJarCarry = false;
    nurse.urologyOtherSupplyReach = undefined;
    nurse.urologyOtherSupplyCarry = false;

    if (this.cleanup && (this.cleanup !== 'home' || this.stage !== 'done' || (active && onBed))) {
      this.finish(doctor, dt);
      this.returnSupplies(dt, arrived, nurse);
      return;
    }
    if (!active || (!onBed && this.phase !== 'pickup' && this.phase !== 'walk' && this.phase !== 'idle')) {
      if (this.water) this.water.visible = false;
      this.cleanup = undefined;
      this.assisted = this.confirmed = false;
      this.next('waiting');
      this.showSample(doctor);
      this.gel.rotation.z = 0;
      if (this.phase !== 'idle') {
        this.jar.position.copy(this.jarHome);
        this.gel.position.copy(this.gelHome);
      }
      this.setPhase('idle');
      return;
    }

    this.finish(doctor, dt);
    if (this.chair && this.stage === 'seal') {
      nurse.urologyJarPoseBlend = THREE.MathUtils.smoothstep(this.clock, 0.28, 0.78);
      nurse.urologyJarReach = this.chairHandoff();
      nurse.urologyOtherSupplyReach = this.trayPosition(false);
      nurse.urologyOtherSupplyReach.y += GEL_HAND_HEIGHT;
    }
    if (this.phase === 'idle') this.setPhase('pickup');
    if (this.phase === 'pickup' && nurseArrived) this.stored = false;
    if (this.phase === 'pickup' && nurseArrived) {
      this.elapsed += dt;
      if (this.elapsed >= 0.8) this.setPhase('walk');
    }
    if (this.phase === 'walk' && onBed && nurseArrived && doctor.isAtExamPosition) this.setPhase('gel');

    if (this.phase === 'gel' || this.phase === 'jar') {
      this.elapsed += dt;
      if (this.elapsed >= HANDOFF_SECONDS) this.setPhase(this.phase === 'gel' ? 'placeGel' : 'placeJar');
    }
    if (this.phase === 'placeGel' || this.phase === 'placeJar') {
      this.elapsed += dt;
      if (this.elapsed >= PLACEMENT_SECONDS) this.setPhase(this.phase === 'placeGel' ? 'jar' : 'ready');
    }

    if (this.phase === 'pickup' && nurseArrived) {
      const approach = THREE.MathUtils.smoothstep(this.elapsed, 0, 0.55);
      nurse.urologyJarReach = nurse.urologyJarCarryPoint()
        .lerp(this.home(this.jar, this.jarHome, JAR_HAND_HEIGHT), approach);
      nurse.urologyOtherSupplyReach = nurse.urologyJarCarryPoint(1)
        .lerp(this.home(this.gel, this.gelHome, GEL_HAND_HEIGHT), approach);
      nurse.urologyJarPoseBlend = approach;
    } else {
      nurse.urologyJarCarry = this.phase === 'walk' || this.phase === 'gel' || this.phase === 'placeGel' || this.phase === 'jar';
      nurse.urologyOtherSupplyCarry = this.phase === 'walk' || this.phase === 'gel';
    }

    if (this.phase === 'gel' || this.phase === 'jar') {
      const isJar = this.phase === 'jar';
      const meeting = this.meetingPoint(doctor, nurse);
      const blend = THREE.MathUtils.smoothstep(this.elapsed, 0, 0.18);
      doctor.urologyJarReach = doctor.urologyJarCarryPoint().lerp(meeting, blend);
      doctor.urologyJarPoseBlend = blend;
      if (isJar) nurse.urologyJarReach = nurse.urologyJarCarryPoint().lerp(meeting, blend);
      else nurse.urologyOtherSupplyReach = nurse.urologyJarCarryPoint(1).lerp(meeting, blend);
      nurse.urologyJarPoseBlend = 1;
    }

    if (this.phase === 'placeGel' || this.phase === 'placeJar') {
      const isJar = this.phase === 'placeJar';
      const target = this.trayPosition(isJar);
      target.y += isJar ? JAR_HAND_HEIGHT : GEL_HAND_HEIGHT;
      doctor.urologyJarReach = this.meetingPoint(doctor, nurse).lerp(target,
        THREE.MathUtils.smoothstep(this.elapsed, 0, 0.25));
      doctor.urologyJarPoseBlend = 1;
    }
  }

  updateProps(doctor: DoctorRig3D, nurse: DoctorRig3D): void {
    if (this.phase === 'idle') return;
    this.updateProp(this.gel, this.gelHome, false, doctor, nurse);
    this.updateProp(this.jar, this.jarHome, true, doctor, nurse);
    if (this.stage === 'apply' && this.gel.parent) {
      const hand = doctor.urologyJarHandPoint(1);
      const tilt = THREE.MathUtils.smoothstep(this.clock, 0, 0.28) - THREE.MathUtils.smoothstep(this.clock, 0.45, 0.7);
      this.gel.rotation.z = -1.95 * tilt;
      this.gel.position.copy(this.gel.parent.worldToLocal(hand))
        .sub(new THREE.Vector3(0, GEL_HAND_HEIGHT, 0).applyQuaternion(this.gel.quaternion));
    } else this.gel.rotation.z = 0;
    if ((this.stage === 'collect' || this.stage === 'assist' || this.stage === 'seal') && this.jar.parent) {
      const hand = doctor.urologyJarHandPoint(1);
      hand.y -= JAR_HAND_HEIGHT;
      this.jar.position.copy(this.jar.parent.worldToLocal(hand));
    }
    if (this.chair && this.stage === 'seal' && this.jar.parent) {
      const receiving = nurse.urologyJarHandPoint();
      receiving.y -= JAR_HAND_HEIGHT;
      this.jar.position.lerp(this.jar.parent.worldToLocal(receiving), THREE.MathUtils.smoothstep(this.clock, 0.8, 1));
    }
    this.showSample(doctor, nurse);
  }

  private updateProp(prop: THREE.Object3D, home: THREE.Vector3, isJar: boolean, doctor: DoctorRig3D, nurse: DoctorRig3D): void {
    if (!prop.parent) return;
    const offset = isJar ? JAR_HAND_HEIGHT : GEL_HAND_HEIGHT;
    const point = nurse.urologyJarHandPoint(isJar ? 0 : 1);
    const tray = this.trayPosition(isJar);
    point.y -= offset;

    if (this.cleanup) {
      if (this.cleanup === 'tray') {
        point.lerp(tray, 1 - THREE.MathUtils.smoothstep(this.cleanupTime, 0.54, 0.74));
      } else {
        const blend = this.cleanup === 'store' ? THREE.MathUtils.smoothstep(this.cleanupTime, 0.48, 0.72) : 1;
        point.lerp(this.home(prop, home), blend);
      }
    } else if (this.phase === 'pickup') {
      point.lerp(this.home(prop, home), 1 - THREE.MathUtils.smoothstep(this.elapsed, 0.42, 0.77));
    } else if (this.phase === (isJar ? 'jar' : 'gel')) {
      const received = doctor.urologyJarHandPoint();
      received.y -= offset;
      point.lerp(received, THREE.MathUtils.smoothstep(this.elapsed, 0.18, 0.36));
    } else if (this.phase === (isJar ? 'placeJar' : 'placeGel')) {
      point.copy(doctor.urologyJarHandPoint());
      point.y -= offset;
      point.lerp(tray, THREE.MathUtils.smoothstep(this.elapsed, 0.25, PLACEMENT_SECONDS));
    } else if (this.phase === 'ready' || (!isJar && (this.phase === 'jar' || this.phase === 'placeJar'))) {
      point.copy(tray);
    }

    if (this.chair && this.stage === 'seal' && !isJar) {
      const hand = nurse.urologyJarHandPoint(1);
      hand.y -= offset;
      point.lerp(hand, THREE.MathUtils.smoothstep(this.clock, 0.72, 1));
    }
    prop.position.copy(prop.parent.worldToLocal(point));
  }

  private meetingPoint(doctor: DoctorRig3D, nurse: DoctorRig3D): THREE.Vector3 {
    const point = doctor.object.getWorldPosition(new THREE.Vector3())
      .lerp(nurse.object.getWorldPosition(new THREE.Vector3()), 0.5);
    if (this.chair) return this.chairHandoff();
    point.x += 0.37;
    point.y += 1.09;
    return point;
  }

  private trayPosition(isJar: boolean): THREE.Vector3 {
    return this.tray.localToWorld(new THREE.Vector3(0, 0, isJar ? 0.055 : -0.055));
  }

  private home(prop: THREE.Object3D, position: THREE.Vector3, height = 0): THREE.Vector3 {
    const point = position.clone();
    point.y += height;
    return prop.parent?.localToWorld(point) ?? point;
  }

  private setPhase(phase: Phase): void {
    this.phase = phase;
    this.elapsed = 0;
  }
}

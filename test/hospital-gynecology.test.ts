import { expect, spyOn, test } from 'bun:test';
import * as THREE from 'three';
import { EXAM_HOOKS, GYN_SHORTS_COLOR, GYN_STATION } from '../components/hospital/gynecology-chair';
import { ROOMS } from '../components/hospital/hospital-layout';
import { NurseCast } from '../components/hospital/NurseCast';
import { RoomCurtain } from '../components/hospital/RoomCurtain';
import type { HospitalMaterials } from '../components/hospital/scene-kit';
import { VisitorCrowd } from '../components/hospital/VisitorCrowd';

function expectVisibleFrom(patient: THREE.Group, name: string, offset: THREE.Vector3) {
  patient.updateMatrixWorld(true);
  const part = patient.getObjectByName(name) as THREE.Mesh;
  expect(part).toBeDefined();
  expect(patient.getObjectByName('adult-exam-model')?.visible).toBe(true);
  part.geometry.computeBoundingBox();
  const target = part.localToWorld(part.geometry.boundingBox!.getCenter(new THREE.Vector3()));
  const ray = new THREE.Raycaster(target.add(offset), offset.clone().normalize().negate());
  expect(ray.intersectObject(patient, true)[0]?.object.name).toBe(name);
}

test('screened adult visitor exams show the correct model and cover it on opening or getting up', () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true, value: { createElement: () => ({ getContext: () => null }) },
  });
  const random = spyOn(Math, 'random');
  try {
    // These routes send a woman and a man, respectively, to the first-floor bed.
    for (const route of [0.35, 0.5]) {
      random.mockReturnValue(route);
      const scene = new THREE.Scene();
      const crowd = new VisitorCrowd(scene);
      const curtain = { currentProgress: 1 };
      const screens = new Map([['103', curtain], ['302', curtain]] as const);
      try {
        const gyn = crowd.seatedGynPatient!;
        for (const v of crowd.visitors) {
          v.syncExamPrivacy(screens);
          if (v.root !== gyn) expect(v.root.getObjectByName('adult-exam-model')).toBeUndefined();
        }
        expectVisibleFrom(gyn, 'vestibule', new THREE.Vector3(-0.25, 0.65, -1.2));
        let examined = false;
        for (let i = 0; i < 1800; i++) {
          crowd.update(0.1, { x: 0, z: 0 });
          const patient = crowd.visitors.find(v => v.activeExamRoom === '302');
          if (patient && !examined) {
            curtain.currentProgress = 0.95;
            patient.syncExamPrivacy(screens);
            expect(patient.root.getObjectByName('adult-exam-model')).toBeUndefined();
            curtain.currentProgress = 1;
            const hooks = EXAM_HOOKS.filter(h => h.room === '302');
            patient.syncExamPrivacy(screens, hooks[0]);
            expect(patient.occupiedUrologyHook).toBe(hooks[1].name);
            for (const name of route === 0.35 ? ['vestibule'] : ['penis', 'scrotum']) {
              expectVisibleFrom(patient.root, name, new THREE.Vector3(0.45, 0.7, 0.35));
            }
            curtain.currentProgress = 0.9;
            patient.syncExamPrivacy(screens);
            expect(patient.occupiedUrologyHook).toBeUndefined();
            expect(patient.root.getObjectByName('adult-exam-model')).toBeUndefined();
            expect(scene.getObjectByName('room-302-trousers')).toBeUndefined();
            curtain.currentProgress = 1;
            examined = true;
          }
          for (const v of crowd.visitors) v.syncExamPrivacy(screens);
          if (examined && !patient) break;
        }
        expect(examined).toBe(true);
        expect(gyn.getObjectByName('adult-exam-model')).toBeUndefined();
        expect(scene.getObjectByName('room-302-trousers')).toBeUndefined();
      } finally {
        crowd.dispose();
      }
    }
  } finally {
    random.mockRestore();
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('changing interrupts an opening curtain and keeps it fully closed', () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true, value: { createElement: () => ({ getContext: () => null }) },
  });
  const scene = new THREE.Scene();
  const viewer = new THREE.Vector3();
  const aluminium = new THREE.MeshStandardMaterial();
  let nurses: NurseCast | undefined;
  try {
    const room = ROOMS.find(r => r.code === '103')!;
    const curtain = new RoomCurtain(scene, { aluminium } as HospitalMaterials, room, true);
    nurses = new NurseCast(scene, [curtain]);
    for (let i = 0; i < 300 && curtain.currentProgress > 0.85; i++) {
      nurses.update(0.05, i * 0.05, new Set(), viewer);
    }
    expect(curtain.currentProgress).toBeLessThan(0.86);
    curtain.closeForChanging();
    for (let i = 0; i < 10; i++) {
      nurses.update(0.05, 16 + i * 0.05, new Set([room.code]), viewer);
      expect(curtain.currentProgress).toBe(1);
    }
  } finally {
    nurses?.dispose();
    aluminium.dispose();
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('Room 103 patients change at the wall, dismount left and walk clear of the tray', () => {
  // Simulate the initial exam and a later consultation that proceeds to an exam.
  const random = spyOn(Math, 'random').mockReturnValue(0.35);
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true, value: { createElement: () => ({ getContext: () => null }) },
  });
  const scene = new THREE.Scene();
  const { chair, stand, change, hanger, trolley } = GYN_STATION;
  let crowd: VisitorCrowd | undefined;
  try {
    crowd = new VisitorCrowd(scene);
    const seen = new Set<THREE.Group>();
    let clearance = Infinity;
    let exits = 0;
    let visits = 0;
    let dressed = 0;
    for (let i = 0; i < 2200; i++) {
      const patient = crowd.visitors.find(v => v.claimedRoom === '103');
      const trousers = scene.getObjectByName('room-103-trousers') as THREE.Mesh | undefined;
      if (patient) {
        const dx = Math.max(0, Math.abs(patient.x - trolley.x) - 0.3);
        const dz = Math.max(0, Math.abs(patient.z - trolley.z) - 0.22);
        clearance = Math.min(clearance, Math.hypot(dx, dz));
        if (patient.x === chair.x && !seen.has(patient.root)) {
          seen.add(patient.root);
          const shorts = patient.root.children.find(o => o instanceof THREE.SkinnedMesh && Array.isArray(o.material));
          expect((shorts as THREE.SkinnedMesh).material).toContainEqual(expect.objectContaining({
            color: new THREE.Color(GYN_SHORTS_COLOR),
          }));
          expect(trousers?.visible).toBe(true);
          expect(trousers?.position.x).toBeCloseTo(hanger.x);
          expect(trousers?.position.z).toBeCloseTo(hanger.z);
        }
        if (patient.x === stand.x && patient.z === stand.z && seen.has(patient.root)) {
          expect(patient.x).toBeLessThan(chair.x);
          expect(trousers?.visible).toBe(true);
          exits++;
        }
      }
      crowd.update(0.1, { x: 0, z: 0 });
      const next = scene.getObjectByName('room-103-trousers');
      if (!trousers && next) {
        expect(patient?.x).toBeCloseTo(change.x);
        expect(patient?.z).toBeCloseTo(change.z);
        visits++;
      }
      if (patient && trousers && !next) {
        expect(patient.x).toBeCloseTo(change.x);
        expect(patient.z).toBeCloseTo(change.z);
        expect(patient.root.children.some(o => o instanceof THREE.SkinnedMesh &&
          o.geometry === trousers.geometry && o.material === trousers.material)).toBe(true);
        dressed++;
      }
    }
    expect(seen.size).toBe(2);
    expect(visits).toBe(1);
    expect(exits).toBe(2);
    expect(dressed).toBe(2);
    expect(clearance).toBeGreaterThan(0.4);
  } finally {
    crowd?.dispose();
    random.mockRestore();
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

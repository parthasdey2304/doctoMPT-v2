import { expect, spyOn, test } from 'bun:test';
import * as THREE from 'three';
import { GYN_SHORTS_COLOR, GYN_STATION } from '../components/hospital/gynecology-chair';
import { VisitorCrowd } from '../components/hospital/VisitorCrowd';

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

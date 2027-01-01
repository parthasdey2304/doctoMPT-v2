import { expect, test } from 'bun:test';
import * as THREE from 'three';
import { EXAM_HOOKS, fitExamShorts } from '../components/hospital/gynecology-chair';
import { FIRST_FLOOR_Y } from '../components/hospital/hospital-layout';
import { VisitorBody } from '../components/hospital/VisitorBodyRig';

const colors = { skin: 0xb9825c, hair: 0x191919, top: 0x345678, bottom: 0x171717, shoe: 0xeeeeee };

test('both Room 302 hooks place the trousers on the first floor and release them on restore', () => {
  const scene = new THREE.Scene();
  const body = new VisitorBody('male', colors, false, 0, true);
  scene.add(body.root);
  const hooks = EXAM_HOOKS.filter(h => h.room === '302');
  expect(hooks).toHaveLength(2);
  expect(Math.abs(hooks[0].x - hooks[1].x)).toBeGreaterThan(0.4);
  for (const hook of hooks) {
    const outfit = fitExamShorts(body, colors.skin, scene, FIRST_FLOOR_Y, 'male', hook);
    const trousers = scene.getObjectByName('room-302-player-trousers')!;
    expect(trousers.position.x).toBeCloseTo(hook.x);
    expect(trousers.position.z).toBeCloseTo(hook.z);
    expect(trousers.position.y).toBeGreaterThan(FIRST_FLOOR_Y);
    expect(body.pelvis.getObjectByName('adult-exam-model')).toBeUndefined();
    const variant = hook === hooks[0];
    outfit.setExamVisible(true, variant);
    const model = body.pelvis.getObjectByName('adult-exam-model')!;
    expect(model.getObjectByName(variant ? 'glans' : 'foreskin')).toBeDefined();
    outfit.setExamVisible(false, variant);
    expect(model.visible).toBe(false);
    outfit.restore();
    expect(model.parent).toBeNull();
    expect(trousers.parent).toBeNull();
  }
  body.dispose();
});

test('Room 103 player outfit and visitor outfit remain independent', () => {
  const scene = new THREE.Scene();
  const visitor = new VisitorBody('female', colors);
  const player = new VisitorBody('female', colors, false, 0, true);
  const hook = EXAM_HOOKS.find(h => h.room === '103' && h.player);
  const visitorOutfit = fitExamShorts(visitor, colors.skin, scene, 0);
  const outfit = fitExamShorts(player, colors.skin, scene, 0, 'female', hook);
  visitorOutfit.setExamVisible(true, false);
  outfit.setExamVisible(true, false);
  expect(visitor.pelvis.getObjectByName('adult-exam-model')).toBeUndefined();
  expect(player.pelvis.getObjectByName('vestibule')).toBeDefined();
  expect(player.portraitHead?.parent).toBe(player.head);
  outfit.restore();
  expect(scene.getObjectByName('room-103-trousers')).toBeDefined();
  visitorOutfit.restore();
  visitor.dispose();
  player.dispose();
});

test('seated thighs rest on the cushion in both outfits', () => {
  for (const gender of ['female', 'male'] as const) {
    const body = new VisitorBody(gender, colors, false, 0, true);
    const scene = new THREE.Scene();
    scene.add(body.root);
    const pants = body.root.children.filter(o => o instanceof THREE.SkinnedMesh)[3] as THREE.SkinnedMesh;
    for (const top of [0.5, 0.48]) {
      body.sitOnCushion(top);
      body.root.updateMatrixWorld(true);
      for (const changed of [false, true]) {
        const outfit = changed ? fitExamShorts(body, colors.skin, scene, 0, gender) : null;
        const vertex = new THREE.Vector3();
        let bottom = Infinity;
        for (let i = 0; i < pants.geometry.attributes.position.count; i++) {
          pants.getVertexPosition(i, vertex);
          if (vertex.z <= 0.27) bottom = Math.min(bottom, vertex.y);
        }
        expect(bottom).toBeGreaterThanOrEqual(top);
        expect(bottom).toBeLessThan(top + 0.01);
        outfit?.restore();
      }
    }
    body.dispose();
  }
});

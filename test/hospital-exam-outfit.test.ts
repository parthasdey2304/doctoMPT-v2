import { expect, test } from 'bun:test';
import * as THREE from 'three';
import { EXAM_HOOKS, examView, fitExamShorts, GYN_SHORTS_COLOR, seatGynPatient } from '../components/hospital/gynecology-chair';
import { FIRST_FLOOR_Y, ROOMS, SEAT_SPOTS } from '../components/hospital/hospital-layout';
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
    outfit.setExamPose('exam', variant);
    const model = body.pelvis.getObjectByName('adult-exam-model')!;
    expect(model.getObjectByName(variant ? 'glans' : 'foreskin')).toBeDefined();
    outfit.setExamPose('covered', variant);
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
  visitorOutfit.setExamPose('exam', false);
  outfit.setExamPose('exam', false);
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

test('looking back at either headrest keeps the attached face in frame', () => {
  for (const gender of ['female', 'male'] as const) {
    for (const code of ['103', '302']) {
      const room = ROOMS.find(r => r.code === code)!;
      const seat = SEAT_SPOTS.find(s => s.kind === 'bed' && s.roomCode === code)!;
      const body = new VisitorBody(gender, colors, false, 0, true);
      if (code === '103') seatGynPatient(body, gender, room.floorY);
      else {
        body.root.position.set(room.couch.x, room.floorY + 0.81, room.couch.z + 0.8);
        body.root.rotation.x = -Math.PI / 2;
        body.plantFeet();
      }
      const camera = new THREE.PerspectiveCamera(64, 1.6, 0.08, 260);
      const yaw = code === '103' ? Math.PI : 0;
      const face = body.portraitHead!;
      expect(face.parent).toBe(body.head);
      for (const privateExam of [false, true]) {
        const pitch = examView(seat, -1.15, camera.position, yaw, privateExam);
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        camera.updateMatrixWorld();
        const crown = face.localToWorld(new THREE.Vector3(0, 0.24, 0)).project(camera);
        const chin = face.localToWorld(new THREE.Vector3(0, 0.01, 0.08)).project(camera);
        expect(crown.y).toBeLessThan(1);
        expect(chin.y).toBeGreaterThan(-1);
        expect(crown.y - chin.y).toBeGreaterThan(0.5);
      }
      body.dispose();
    }
  }
});

test('looking down in either private exam pose leaves both landmarks unobstructed', () => {
  for (const code of ['103', '302']) {
    const scene = new THREE.Scene();
    const body = new VisitorBody('female', colors, false, 0, true);
    scene.add(body.root);
    const room = ROOMS.find(r => r.code === code)!;
    const seat = SEAT_SPOTS.find(s => s.kind === 'bed' && s.roomCode === code)!;
    const hook = EXAM_HOOKS.find(h => h.player && h.room === code)!;
    const outfit = fitExamShorts(body, colors.skin, scene, room.floorY, 'female', hook);
    if (code === '103') seatGynPatient(body, 'female', room.floorY);
    else {
      body.root.position.set(room.couch.x, room.floorY + 0.81, room.couch.z + 0.8);
      body.root.rotation.x = -Math.PI / 2;
      body.thighs.forEach((thigh, i) => { thigh.rotation.z = i ? 0.14 : -0.14; });
      body.plantFeet();
    }
    const legs = body.root.children.find(child => child instanceof THREE.SkinnedMesh &&
      Array.isArray(child.material)) as THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial[]>;
    expect(legs.material[0].color.getHex()).toBe(GYN_SHORTS_COLOR);
    outfit.setExamPose('exam', false);
    expect(legs.material[0].color.getHex()).toBe(colors.skin);
    scene.updateMatrixWorld(true);
    const surface = body.pelvis.getObjectByName('vestibule') as THREE.Mesh;
    const camera = new THREE.PerspectiveCamera(64, 1, 0.08, 260);
    const yaw = code === '103' ? 0 : Math.PI;
    const pitch = examView(seat, -1.15, camera.position, yaw, true);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    for (const y of [0.009, -0.012]) {
      const ray = new THREE.Raycaster(surface.localToWorld(new THREE.Vector3(0, y, 0.1)),
        new THREE.Vector3(0, 0, -1).transformDirection(surface.matrixWorld));
      const point = ray.intersectObject(surface, false)[0].point;
      expect(Math.abs(point.clone().project(camera).y)).toBeLessThan(1);
      ray.set(camera.position, point.clone().sub(camera.position).normalize());
      expect(ray.intersectObject(body.root, true)[0].object === surface).toBe(true);
    }
    outfit.setExamPose('covered', false);
    expect(surface.parent?.visible).toBe(false);
    expect(legs.material[0].color.getHex()).toBe(GYN_SHORTS_COLOR);
    outfit.restore();
    body.dispose();
  }
});

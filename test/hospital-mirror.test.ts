import { expect, test } from 'bun:test';
import * as THREE from 'three';
import { EYE_HEIGHT, FIRST_FLOOR_Y, ROOMS } from '../components/hospital/hospital-layout';
import { EXAM_HOOKS, fitExamShorts } from '../components/hospital/gynecology-chair';
import { RoomMirror } from '../components/hospital/RoomMirror';
import { VisitorBody } from '../components/hospital/VisitorBodyRig';

test('the standing outfit fits the reflected body and clears when covered', () => {
  for (const gender of ['female', 'male'] as const) {
    const code = gender === 'female' ? '103' : '302';
    const room = ROOMS.find(r => r.code === code)!;
    const hook = EXAM_HOOKS.find(h => h.room === code && h.player)!;
    const mirror = new RoomMirror(room);
    const camera = new THREE.PerspectiveCamera();
    camera.position.copy(mirror.group.position);
    camera.position.y = room.floorY + EYE_HEIGHT;
    camera.position.z -= 1.4;
    camera.rotation.set(-0.28, Math.PI, 0, 'YXZ');
    const body = new VisitorBody(gender, { skin: 1, hair: 2, top: 3, bottom: 4, shoe: 5 }, false, 0, true);
    const scene = new THREE.Scene();
    scene.add(body.root);
    const outfit = fitExamShorts(body, 1, scene, room.floorY, gender, hook);
    body.root.visible = false;
    mirror.update(body, camera, 0.016);
    outfit.setExamPose('standing', true);
    scene.updateMatrixWorld(true);
    const model = body.pelvis.getObjectByName('adult-exam-model')!;
    const part = model.getObjectByName(gender === 'female' ? 'vestibule' : 'glans')!;
    if (gender === 'male') expect(model.getObjectByName('scrotum')).toBeDefined();
    const eye = camera.position.clone();
    eye.z = 2 * mirror.group.position.z - eye.z;
    const target = part.getWorldPosition(new THREE.Vector3());
    const ray = new THREE.Raycaster(eye, target.sub(eye).normalize());
    expect(ray.intersectObject(body.root, true)[0]?.object === part).toBe(true);
    outfit.setExamPose('covered', true);
    expect(model.parent).toBeNull();
    outfit.restore();
    mirror.dispose();
    body.dispose();
  }
});

test('Urology mirror faces the room and keeps the reflected avatar on the first floor', () => {
  const room = ROOMS.find(r => r.code === '302')!;
  const mirror = new RoomMirror(room);
  const camera = new THREE.PerspectiveCamera();
  const body = new VisitorBody('male', { skin: 1, hair: 2, top: 3, bottom: 4, shoe: 5 }, false, 0, true);
  body.root.visible = false;
  camera.position.set(room.desk.x, FIRST_FLOOR_Y + 1.65, room.center.z);
  mirror.update(body, camera, 0.016);
  expect(mirror.group.position.z).toBeCloseTo(room.bounds.maxZ - 0.036);
  expect(mirror.group.getWorldDirection(new THREE.Vector3()).z).toBeCloseTo(-1);
  expect(body.root.position.y).toBeCloseTo(FIRST_FLOOR_Y);
  camera.position.y -= 0.69;
  mirror.update(body, camera, 0.016);
  expect(body.root.position.y).toBeCloseTo(FIRST_FLOOR_Y);
  expect(body.thighs[0].rotation.x).toBeLessThan(-1);
  mirror.update(null, camera, 0.016);
  expect(mirror.group.children[1].visible).toBe(false);
  mirror.dispose();
  body.dispose();
});

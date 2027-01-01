import { expect, test } from 'bun:test';
import * as THREE from 'three';
import { FIRST_FLOOR_Y, ROOMS } from '../components/hospital/hospital-layout';
import { RoomMirror } from '../components/hospital/RoomMirror';
import { VisitorBody } from '../components/hospital/VisitorBodyRig';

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

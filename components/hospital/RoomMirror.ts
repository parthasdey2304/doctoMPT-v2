import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EYE_HEIGHT, type HospitalRoom } from './hospital-layout';
import type { VisitorBody } from './VisitorBodyRig';

/** South partition of a consultation room, facing into the room. */
export class RoomMirror {
  readonly group = new THREE.Group();
  private readonly glass = new Reflector(new THREE.PlaneGeometry(3.08, 1.98), {
    color: 0xbabdc0, textureWidth: 1024, textureHeight: 768, multisample: 0, clipBias: 0.001,
  });
  private player: VisitorBody | null = null;
  private gait = 0;
  private stride = 0;

  constructor(readonly room: HospitalRoom) {
    const centerX = room.code === '302' ? room.desk.x - 0.55 : room.cupboard.x + 2.28;
    this.group.position.set(centerX, room.floorY + 1.36, room.bounds.maxZ - 0.036);
    this.group.rotation.y = Math.PI;
    const frame = new THREE.Mesh(
      new RoundedBoxGeometry(3.16, 2.06, 0.06, 3, 0.021),
      new THREE.MeshStandardMaterial({ color: 0x647784, metalness: 0.65, roughness: 0.32 }),
    );
    this.glass.position.z = 0.031;
    this.group.add(frame, this.glass);
    this.glass.visible = false;

    // The primary camera hides the player's head or entire body. Reveal it only
    // during Three's reflected camera pass, after the primary render list is built.
    const reflect = this.glass.onBeforeRender.bind(this.glass);
    this.glass.onBeforeRender = (...args) => {
      const body = this.player;
      if (!body) return;
      const visible = body.root.visible;
      const scale = body.head.scale.x;
      body.root.visible = true;
      body.head.scale.setScalar(1);
      try {
        reflect(...args);
      } finally {
        body.root.visible = visible;
        body.head.scale.setScalar(scale);
        body.head.updateMatrixWorld(true);
      }
    };
  }

  update(body: VisitorBody | null, camera: THREE.Camera, dt: number) {
    this.glass.visible = !!body;
    body?.updateReflectionFace(dt);
    const walking = body && !body.root.visible;
    if (!walking || body !== this.player) this.stride = 0;
    const previous = this.player;
    this.player = body;
    if (!body || !walking) return;

    const { root } = body;
    const { x, y, z } = camera.position;
    const distance = previous === body ? Math.hypot(x - root.position.x, z - root.position.z) : 0;
    this.gait += Math.min(distance, 0.15) * 5;
    this.stride = THREE.MathUtils.damp(this.stride, Math.min(1, distance / Math.max(dt * 1.5, 0.001)), 12, dt);
    const crouch = THREE.MathUtils.smoothstep(this.room.floorY + EYE_HEIGHT - y, 0.02, 0.69);
    root.position.set(x, Math.max(this.room.floorY, y - EYE_HEIGHT - 0.015), z);
    root.rotation.set(0, camera.rotation.y + Math.PI, 0, 'YXZ');
    body.chest.rotation.set(0.32 * crouch, 0, 0);
    body.head.rotation.x = THREE.MathUtils.clamp(-camera.rotation.x, -0.55, 0.65) - 0.32 * crouch;
    for (const i of [0, 1] as const) {
      const swing = Math.sin(this.gait + i * Math.PI) * this.stride;
      const knee = 2.37 * crouch + 0.56 * Math.max(0, swing);
      const hip = -1.19 * crouch - 0.38 * swing;
      body.thighs[i].rotation.set(hip, 0, 0);
      body.shins[i].rotation.set(knee, 0, 0);
      body.feet[i].rotation.set(-hip - knee, 0, 0);
      body.arms[i].rotation.set(0.32 * swing - 0.6 * crouch, 0, 0);
      body.forearms[i].rotation.set(-0.16 - 0.35 * crouch, 0, 0);
    }
    body.plantFeet();
  }

  dispose() {
    this.glass.removeFromParent();
    this.glass.geometry.dispose();
    this.glass.dispose();
  }
}

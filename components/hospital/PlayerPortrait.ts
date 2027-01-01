import * as THREE from 'three';
import type { VisitorBody } from './VisitorBodyRig';

/** Render the avatar's head in a small self-view without putting it in the eye camera. */
export class PlayerPortrait {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-0.17, 0.17, 0.278, -0.062, 0.1, 2);
  private readonly neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.13, 24), new THREE.MeshStandardMaterial());
  private readonly shirt = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshStandardMaterial());
  private readonly disc = new THREE.Mesh(new THREE.CircleGeometry(0.168, 64), new THREE.MeshBasicMaterial({ color: 0xdce8ef }));
  private readonly viewport = new THREE.Vector4();

  constructor() {
    this.camera.position.z = 1;
    this.disc.position.set(0, 0.108, -0.2);
    this.neck.position.y = -0.01;
    this.shirt.position.y = -0.087;
    this.shirt.scale.set(0.115, 0.079, 0.105);
    const key = new THREE.DirectionalLight(0xfff9ed, 1.8);
    key.position.set(-1, 2, 3);
    this.scene.add(this.disc, this.neck, this.shirt, key, new THREE.HemisphereLight(0xffffff, 0xdde5ef, 1.9));
  }

  render(renderer: THREE.WebGLRenderer, body: VisitorBody, colors: { skin: number; top: number }, width: number, height: number) {
    const head = body.portraitHead;
    if (!head) return;
    const size = Math.round(THREE.MathUtils.clamp(Math.min(width, height) * 0.21, 84, 174));
    this.neck.material.color.setHex(colors.skin);
    this.shirt.material.color.setHex(colors.top);
    renderer.getViewport(this.viewport);
    const autoClear = renderer.autoClear;
    this.scene.add(head);
    try {
      renderer.autoClear = false;
      renderer.setViewport(width - size - 18, (height - size) / 2, size, size);
      renderer.clearDepth();
      renderer.render(this.scene, this.camera);
    } finally {
      body.head.add(head);
      renderer.autoClear = autoClear;
      renderer.setViewport(this.viewport);
    }
  }

  dispose() {
    for (const part of [this.disc, this.shirt, this.neck]) {
      part.geometry.dispose();
      part.material.dispose();
    }
  }
}

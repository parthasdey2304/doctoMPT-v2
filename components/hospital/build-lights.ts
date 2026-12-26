import * as THREE from 'three';

export function addLights(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight(0xf4f8ff, 0xcdbfa9, 1.55));

  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  sun.position.set(13, 21, 40);
  sun.target.position.set(0, 0, 13);
  sun.castShadow = true;
  // Static daylight shadow map rendered once; 1024 keeps it sharp yet cache-friendly on laptop GPUs.
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  const frustum = sun.shadow.camera;
  frustum.left = -24;
  frustum.right = 24;
  frustum.top = 20;
  frustum.bottom = -20;
  frustum.near = 2;
  frustum.far = 80;
  scene.add(sun, sun.target);

  // Shadowless fill so interior walls and faces keep some modelling.
  const fill = new THREE.DirectionalLight(0xffffff, 0.55);
  fill.position.set(-6, 9, 8);
  scene.add(fill);
  const reception = new THREE.PointLight(0xffd9a8, 9, 8, 1.8);
  reception.position.set(0, 3.7, 6);
  scene.add(reception);
}

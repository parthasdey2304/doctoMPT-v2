import * as THREE from 'three';

/** Every part is vertex-coloured, so a whole character needs only these few materials. */
export interface RigMaterials {
  skin: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial;
  /** Eyes, teeth, shoes, spectacles and stethoscope tubing. */
  gloss: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  /** Unlit catchlight in the eyes. */
  sparkle: THREE.MeshBasicMaterial;
}

export function createRigMaterials(): RigMaterials {
  const vertexColors = true;
  const side = THREE.DoubleSide;
  return {
    skin: new THREE.MeshStandardMaterial({ vertexColors, roughness: 0.6 }),
    cloth: new THREE.MeshStandardMaterial({ vertexColors, side, roughness: 0.88 }),
    hair: new THREE.MeshStandardMaterial({ vertexColors, side, roughness: 0.5 }),
    gloss: new THREE.MeshStandardMaterial({ vertexColors, roughness: 0.18 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors, roughness: 0.28, metalness: 0.85 }),
    sparkle: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
  };
}

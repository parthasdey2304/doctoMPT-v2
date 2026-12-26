import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ---------------------------------------------------------- Canvas helpers */

export function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export const SIGN_FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

/** Shrinks the font until `text` fits `maxWidth`, then draws it. */
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  size: number,
  weight = 600,
): void {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px ${SIGN_FONT}`;
    px -= 2;
  } while (ctx.measureText(text).width > maxWidth && px > 10);
  ctx.fillText(text, x, y);
}

function concreteTexture(): THREE.CanvasTexture {
  const texture = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#c9c5bd';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3500; i += 1) {
      const shade = Math.random() > 0.5 ? 255 : 70;
      ctx.fillStyle = `rgba(${shade},${shade},${shade},${Math.random() * 0.07})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    ctx.strokeStyle = 'rgba(70,66,60,0.6)';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, w, h);
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / 3, 1 / 3);
  return texture;
}

/* --------------------------------------------------------------- Materials */

export function createMaterials(loader: THREE.TextureLoader, maxAnisotropy = 4) {
  const aniso = Math.min(4, Math.max(1, maxAnisotropy));
  /** Box UVs are in meters, so `repeat` converts meters to texture tiles. */
  const tiled = (url: string, meters: number) => {
    const texture = loader.load(url);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1 / meters, 1 / meters);
    texture.anisotropy = aniso;
    return texture;
  };
  const std = (params: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(params);
  const glow = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false });

  return {
    terrazzo: std({ map: tiled('/hospital/textures/floor-terrazzo.jpg', 2.4), roughness: 0.3 }),
    floorBand: std({ color: 0xa9a59d, roughness: 0.35 }),
    wall: std({ map: tiled('/hospital/textures/wall-panel.jpg', 2.4), roughness: 0.85 }),
    oak: std({ map: tiled('/hospital/textures/wood-accent.jpg', 1.6), roughness: 0.55 }),
    oakPlain: std({ color: 0xb98a5a, roughness: 0.55 }),
    white: std({ color: 0xf5f5f2, roughness: 0.45 }),
    ceiling: std({ color: 0xf4f3ef, roughness: 0.95 }),
    concrete: std({ map: concreteTexture(), roughness: 0.9 }),
    stone: std({ color: 0xcfc4b4, roughness: 0.9 }),
    planter: std({ color: 0xb4b1aa, roughness: 0.92 }),
    aluminium: std({ color: 0xc8ccd0, metalness: 0.85, roughness: 0.34 }),
    steel: std({ color: 0xe2e5e8, metalness: 0.95, roughness: 0.2 }),
    frame: std({ color: 0x3a3835, metalness: 0.5, roughness: 0.5 }),
    black: std({ color: 0x17191c, roughness: 0.45 }),
    glass: std({
      color: 0xd8ecec, transparent: true, opacity: 0.16, roughness: 0.04, metalness: 0.1,
      envMapIntensity: 1.4, depthWrite: false, side: THREE.DoubleSide,
    }),
    frosted: std({
      color: 0xf4fbfb, transparent: true, opacity: 0.45, roughness: 0.9, depthWrite: false,
      side: THREE.DoubleSide,
    }),
    towerGlass: std({ color: 0x4c6b7d, metalness: 0.75, roughness: 0.14, envMapIntensity: 1.3 }),
    fabricGrey: std({ color: 0x8b959c, roughness: 0.95 }),
    fabricTaupe: std({ color: 0xa2948a, roughness: 0.95 }),
    vinyl: std({ color: 0x5f8f96, roughness: 0.6 }),
    rug: std({ color: 0x77736e, roughness: 1 }),
    leaf: std({ color: 0x3f7a43, roughness: 0.8, side: THREE.DoubleSide }),
    leafLight: std({ color: 0x86a557, roughness: 0.85, side: THREE.DoubleSide }),
    bark: std({ color: 0x6d5642, roughness: 1 }),
    soil: std({ color: 0x4b3a2d, roughness: 1 }),
    lawn: std({ color: 0x7d9a5c, roughness: 1 }),
    asphalt: std({ color: 0x5b5e62, roughness: 1 }),
    lightPanel: glow(0xffffff),
    warmLight: glow(0xffd9a0),
    daylight: glow(0xdcecf7),
    screen: glow(0x9fd3da),
  };
}

export type HospitalMaterials = ReturnType<typeof createMaterials>;

/* ---------------------------------------------------------- Static batching */

interface PlaceOptions {
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  cast?: boolean;
  receive?: boolean;
}

interface Bucket {
  material: THREE.Material;
  cast: boolean;
  receive: boolean;
  geometries: THREE.BufferGeometry[];
}

/** Box whose UVs are in meters, so tiled textures keep a constant world scale. */
export function meterBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d);
  const uv = geometry.getAttribute('uv');
  const faceSizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i += 1) {
    const [su, sv] = faceSizes[Math.floor(i / 4)];
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  return geometry;
}

/** Collects static geometry and merges it into one mesh per material to keep draw calls low. */
export class StaticBatch {
  private readonly buckets = new Map<string, Bucket>();

  add(
    material: THREE.Material,
    source: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    { rotX = 0, rotY = 0, rotZ = 0, cast = true, receive = true }: PlaceOptions = {},
  ): void {
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    geometry.applyMatrix4(
      new THREE.Matrix4()
        .makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ, 'YXZ'))
        .setPosition(x, y, z),
    );
    const key = `${material.uuid}:${cast}:${receive}`;
    const bucket = this.buckets.get(key) ?? { material, cast, receive, geometries: [] };
    bucket.geometries.push(geometry);
    this.buckets.set(key, bucket);
  }

  /** Box centred on (x, z) with its underside at `bottomY`. */
  box(
    material: THREE.Material,
    w: number, h: number, d: number,
    x: number, bottomY: number, z: number,
    options?: PlaceOptions,
  ): void {
    this.add(material, meterBox(w, h, d), x, bottomY + h / 2, z, options);
  }

  flush(parent: THREE.Object3D): void {
    for (const { material, cast, receive, geometries } of this.buckets.values()) {
      const merged = mergeGeometries(geometries);
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    this.buckets.clear();
  }
}

/* ------------------------------------------------------------ Signs/cutouts */

export function signMesh(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  { transparent = false, density = 320 }: { transparent?: boolean; density?: number } = {},
): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const map = canvasTexture(Math.round(width * density), Math.round(height * density), draw);
  const material = new THREE.MeshBasicMaterial({ map, transparent, toneMapped: false, depthWrite: !transparent });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
}

/** Upright photo cutout anchored at its bottom edge; width follows the image aspect ratio. */
export function cutoutMesh(loader: THREE.TextureLoader, url: string, height: number): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const material = new THREE.MeshBasicMaterial({
    color: 0xf3f1ee, transparent: true, alphaTest: 0.04, toneMapped: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.scale.set(height, height, 1);
  const texture = loader.load(url, (loaded) => {
    const image = loaded.image as { width: number; height: number };
    mesh.scale.x = (height * image.width) / image.height;
  });
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  material.map = texture;
  return mesh;
}

/* ----------------------------------------------------------------- Disposal */

export function disposeScene(root: THREE.Object3D): void {
  root.traverse((object) => {
    // The shadow map is the only GPU resource a light owns here.
    if (object instanceof THREE.DirectionalLight) object.shadow.dispose();
    if (!(object instanceof THREE.Mesh)) return;
    (object.geometry as THREE.BufferGeometry).dispose();
    const materials = (Array.isArray(object.material) ? object.material : [object.material]) as THREE.Material[];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      material.dispose();
    }
  });
}

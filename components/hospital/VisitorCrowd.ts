import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vec2 } from './hospital-layout';
import { canvasTexture } from './scene-kit';
import { WAYPOINTS, findRoute, type Waypoint } from './visitor-waypoints';

interface Look {
  skin: number;
  hair: number;
  top: number;
  bottom: number;
  longHair: boolean;
  tunic: boolean;
  scale: number;
}

const LOOKS: Look[] = [
  { skin: 0xb9825c, hair: 0x1c1512, top: 0x3f6f9f, bottom: 0x2c3340, longHair: false, tunic: false, scale: 1.02 },
  { skin: 0xc68f68, hair: 0x15100e, top: 0xb5475f, bottom: 0xe8dfd2, longHair: true, tunic: true, scale: 0.95 },
  { skin: 0xa8714c, hair: 0x5d5a58, top: 0xe9e4d8, bottom: 0x4c4a48, longHair: false, tunic: true, scale: 0.98 },
  { skin: 0xd09b74, hair: 0x1b1412, top: 0x2f8f83, bottom: 0x23303d, longHair: true, tunic: false, scale: 0.94 },
  { skin: 0xb07a55, hair: 0x120e0c, top: 0x7a8b5a, bottom: 0x5a4a3c, longHair: false, tunic: false, scale: 1.05 },
  { skin: 0xc48d66, hair: 0x201714, top: 0xd98e3f, bottom: 0x7a3f55, longHair: true, tunic: true, scale: 0.93 },
  { skin: 0xbb8660, hair: 0x1a1412, top: 0x5b5f77, bottom: 0x30343d, longHair: false, tunic: false, scale: 1.0 },
  { skin: 0xcb9670, hair: 0x18110f, top: 0x8a6fb0, bottom: 0x2e2b3a, longHair: true, tunic: false, scale: 0.96 },
];

/** Starting nodes chosen so people are already walking through the doors on first paint. */
const STARTS: [node: string, goal: string][] = [
  ['door-out-e', 'recep-e'],
  ['door-in-w', 'out-w'],
  ['recep-w', 'out-e'],
  ['plaza-e', 'door-102'],
  ['lounge-e', 'out-e'],
  ['hall-2-w', 'door-201'],
  ['pass-e', 'out-w'],
  ['out-e', 'lounge-w'],
];

export const VISITOR_COUNT = STARTS.length;

function tint(source: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source;
  const c = new THREE.Color(color);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) c.toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function bodyGeometry(look: Look): THREE.BufferGeometry {
  const parts = [
    tint(new THREE.CapsuleGeometry(0.17, 0.3, 6, 16).scale(1.05, 1, 0.66).translate(0, 1.17, 0), look.top),
    tint(new THREE.CapsuleGeometry(0.075, 0.27, 4, 12).rotateZ(Math.PI / 2).translate(0, 1.38, 0), look.top),
    tint(new THREE.SphereGeometry(0.155, 14, 10).scale(1, 0.75, 0.75).translate(0, 0.93, 0), look.tunic ? look.top : look.bottom),
    tint(new THREE.CylinderGeometry(0.048, 0.055, 0.12, 12).translate(0, 1.48, 0), look.skin),
    tint(new THREE.SphereGeometry(0.105, 20, 16).scale(0.9, 1.15, 0.98).translate(0, 1.61, 0.005), look.skin),
    tint(new THREE.SphereGeometry(0.018, 8, 6).translate(0, 1.6, 0.108), look.skin),
    tint(
      new THREE.SphereGeometry(0.115, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)
        .scale(0.92, 1.12, 1).rotateX(-0.42).translate(0, 1.625, -0.006),
      look.hair,
    ),
  ];
  if (look.tunic) {
    parts.push(tint(new THREE.CylinderGeometry(0.165, 0.225, 0.46, 18, 1, true).scale(1, 1, 0.72).translate(0, 0.78, 0), look.top));
  }
  if (look.longHair) {
    parts.push(tint(new THREE.CapsuleGeometry(0.085, 0.2, 4, 12).scale(1, 1, 0.5).translate(0, 1.47, -0.09), look.hair));
  }
  return mergeGeometries(parts);
}

function legGeometry(look: Look): THREE.BufferGeometry {
  return mergeGeometries([
    tint(new THREE.CapsuleGeometry(0.072, 0.68, 4, 12).translate(0, -0.42, 0), look.bottom),
    tint(new THREE.BoxGeometry(0.095, 0.075, 0.25).translate(0, -0.85, 0.045), 0x2a2523),
  ]);
}

function armGeometry(look: Look): THREE.BufferGeometry {
  return mergeGeometries([
    tint(new THREE.CapsuleGeometry(0.048, 0.36, 4, 10).translate(0, -0.21, 0), look.top),
    tint(new THREE.CapsuleGeometry(0.036, 0.12, 4, 10).translate(0, -0.5, 0.015), look.skin),
  ]);
}

class Visitor implements Vec2 {
  x: number;
  z: number;
  readonly root = new THREE.Group();
  private readonly limbs: { mesh: THREE.Mesh; swing: number }[] = [];
  private node: string;
  private route: Waypoint[] = [];
  private pause = 0;
  private blockedFor = 0;
  private heading = 0;
  private gait = Math.random() * 6;
  private stride = 0;
  private readonly speed = 1.0 + Math.random() * 0.3;
  private readonly lane = (Math.random() - 0.5) * 0.36;

  constructor(look: Look, start: string, goal: string, body: THREE.Material, shadow: THREE.Mesh) {
    const origin = WAYPOINTS.get(start) as Waypoint;
    this.node = start;
    this.x = origin.x;
    this.z = origin.z;
    this.route = findRoute(start, goal);
    this.root.add(new THREE.Mesh(bodyGeometry(look), body), shadow);
    const leg = legGeometry(look);
    const arm = armGeometry(look);
    for (const side of [-1, 1]) {
      this.addLimb(leg, body, side * 0.085, 0.9, side * 0.5);
      this.addLimb(arm, body, side * 0.225, 1.37, side * -0.42);
    }
    this.root.scale.setScalar(look.scale);
    const first = this.route[0];
    if (first) this.heading = Math.atan2(first.x - this.x, first.z - this.z);
  }

  private addLimb(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, swing: number): void {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, 0);
    this.limbs.push({ mesh, swing });
    this.root.add(mesh);
  }

  /** People still inside usually visit another stop or two before heading home. */
  private planNext(): void {
    const here = WAYPOINTS.get(this.node) as Waypoint;
    const leaving = here.role !== 'outside' && Math.random() < 0.5;
    const goals = [...WAYPOINTS.values()].filter((w) =>
      leaving ? w.role === 'outside' : w.role !== 'outside' && w.role !== 'transit' && w.id !== here.id);
    this.route = findRoute(this.node, goals[Math.floor(Math.random() * goals.length)].id);
  }

  update(dt: number, yieldTo: readonly Vec2[]): void {
    const target = this.route[0];
    let moving = 0;
    let facing = this.heading;
    if (this.pause > 0) {
      this.pause -= dt;
      const look = WAYPOINTS.get(this.node)?.lookAt;
      if (look) facing = Math.atan2(look.x - this.x, look.z - this.z);
    } else if (!target) {
      this.planNext();
    } else {
      const goalX = target.x + this.lane;
      const goalZ = target.z + this.lane;
      const dx = goalX - this.x;
      const dz = goalZ - this.z;
      const distance = Math.hypot(dx, dz);
      facing = Math.atan2(dx, dz);
      const blocked = distance > 0 && yieldTo.some((p) => {
        const px = p.x - this.x;
        const pz = p.z - this.z;
        const gap = Math.hypot(px, pz);
        return gap < 0.95 && (px * dx + pz * dz) / (gap * distance + 1e-6) > 0.55;
      });
      this.blockedFor = blocked ? this.blockedFor + dt : 0;
      // Give way briefly, then carry on so nobody gets stuck behind a parked player.
      moving = blocked && this.blockedFor < 2.5 ? 0 : 1;
      if (moving) {
        const step = Math.min(distance, this.speed * dt);
        if (distance > 1e-4) {
          this.x += (dx / distance) * step;
          this.z += (dz / distance) * step;
        }
        if (distance - step < 0.05) this.arrive(target);
      }
    }
    this.animate(dt, moving, facing);
  }

  private arrive(target: Waypoint): void {
    this.node = target.id;
    this.route.shift();
    if (this.route.length === 0) this.pause = target.role === 'outside' ? 1 + Math.random() * 3 : 4 + Math.random() * 7;
  }

  private animate(dt: number, moving: number, facing: number): void {
    const turn = Math.atan2(Math.sin(facing - this.heading), Math.cos(facing - this.heading));
    this.heading += turn * Math.min(1, dt * 6);
    this.stride += (moving - this.stride) * Math.min(1, dt * 7);
    this.gait += dt * this.speed * 5.4;
    const phase = Math.sin(this.gait) * this.stride;
    for (const { mesh, swing } of this.limbs) mesh.rotation.x = phase * swing;
    this.root.position.set(this.x, Math.abs(Math.cos(this.gait)) * 0.022 * this.stride, this.z);
    this.root.rotation.y = this.heading;
  }
}

/** Ambient patients and relatives walking the shared waypoint graph. */
export class VisitorCrowd {
  readonly visitors: Visitor[];

  constructor(parent: THREE.Object3D) {
    const body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const shadowMap = canvasTexture(64, 64, (ctx, w, h) => {
      const gradient = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      gradient.addColorStop(0, 'rgba(0,0,0,0.5)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    });
    const shadowMaterial = new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false });
    const shadowGeometry = new THREE.PlaneGeometry(0.85, 0.85).rotateX(-Math.PI / 2);

    this.visitors = STARTS.map(([start, goal], i) => {
      const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
      shadow.position.y = 0.045;
      const visitor = new Visitor(LOOKS[i % LOOKS.length], start, goal, body, shadow);
      parent.add(visitor.root);
      return visitor;
    });
  }

  update(dt: number, player: Vec2): void {
    this.visitors.forEach((visitor, i) => {
      // Yielding only to lower indices keeps two people from deadlocking face to face.
      visitor.update(dt, [player, ...this.visitors.slice(0, i)]);
    });
  }
}

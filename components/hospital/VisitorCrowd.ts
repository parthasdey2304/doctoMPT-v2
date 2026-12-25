import * as THREE from 'three';
import type { Vec2 } from './hospital-layout';
import { canvasTexture } from './scene-kit';
import { VisitorBody, disposeVisitorTemplates, type VisitorColors, type VisitorGender } from './VisitorBodyRig';
import { WAYPOINTS, findRoute, type Waypoint } from './visitor-waypoints';

interface Look extends VisitorColors {
  gender: VisitorGender;
  scale: number;
}

const LOOKS: Look[] = [
  { gender: 'male', skin: 0xb9825c, hair: 0x1c1512, top: 0x3f6f9f, bottom: 0x2c3340, shoe: 0x2a211c, scale: 1.02 },
  { gender: 'female', skin: 0xc68f68, hair: 0x15100e, top: 0xb5475f, bottom: 0xcfc4b4, shoe: 0x6b4a3a, scale: 0.98 },
  { gender: 'male', skin: 0xa8714c, hair: 0x5d5a58, top: 0xe9e4d8, bottom: 0x4c4a48, shoe: 0x3b2a20, scale: 0.97 },
  { gender: 'female', skin: 0xd09b74, hair: 0x2b1a13, top: 0x2f8f83, bottom: 0x23303d, shoe: 0xd8d3ca, scale: 1.0 },
  { gender: 'male', skin: 0xb07a55, hair: 0x120e0c, top: 0x7a8b5a, bottom: 0x5a4a3c, shoe: 0xc9c5bd, scale: 1.04 },
  { gender: 'female', skin: 0xc48d66, hair: 0x201714, top: 0xd98e3f, bottom: 0x7a3f55, shoe: 0x2b2326, scale: 0.95 },
  { gender: 'male', skin: 0xbb8660, hair: 0x1a1412, top: 0x5b5f77, bottom: 0x30343d, shoe: 0x1c1b1d, scale: 1.0 },
  { gender: 'female', skin: 0xcb9670, hair: 0x3a2218, top: 0x8a6fb0, bottom: 0x2e2b3a, shoe: 0x4a4450, scale: 1.03 },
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

class Visitor implements Vec2 {
  x: number;
  z: number;
  readonly root: THREE.Group;
  private readonly body: VisitorBody;
  private node: string;
  private route: Waypoint[] = [];
  private pause = 0;
  private heading = 0;
  private gait = Math.random() * 6;
  private stride = 0;
  private sideX = 0;
  private sideZ = 0;
  private readonly speed = 1.0 + Math.random() * 0.3;
  private readonly lane = (Math.random() - 0.5) * 0.32;

  constructor(look: Look, start: string, goal: string, shadow: THREE.Mesh) {
    const origin = WAYPOINTS.get(start) as Waypoint;
    this.node = start;
    this.x = origin.x;
    this.z = origin.z;
    this.route = findRoute(start, goal);
    this.body = new VisitorBody(look.gender, look);
    this.root = this.body.root;
    this.root.add(shadow);
    this.root.scale.setScalar(look.scale);
    const first = this.route[0];
    if (first) this.heading = Math.atan2(first.x - this.x, first.z - this.z);
  }

  /** People still inside usually visit another stop or two before heading home. */
  private planNext(): void {
    const here = WAYPOINTS.get(this.node) as Waypoint;
    const leaving = here.role !== 'outside' && Math.random() < 0.5;
    const goals = [...WAYPOINTS.values()].filter((w) =>
      leaving ? w.role === 'outside' : w.role !== 'outside' && w.role !== 'transit' && w.id !== here.id);
    this.route = findRoute(this.node, goals[Math.floor(Math.random() * goals.length)].id);
  }

  update(dt: number, others: readonly Vec2[]): void {
    const target = this.route[0];
    let moving = 0;
    let facing = this.heading;
    if (this.pause > 0) {
      this.pause -= dt;
      this.sideX *= Math.max(0, 1 - dt * 5);
      this.sideZ *= Math.max(0, 1 - dt * 5);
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
      const dirX = distance > 1e-4 ? dx / distance : 0;
      const dirZ = distance > 1e-4 ? dz / distance : 0;
      // Right-hand perpendicular to the visitor's forward direction
      const perpX = -dirZ;
      const perpZ = dirX;

      // Lateral sidestep avoidance: steer smoothly left/right around oncoming or nearby people,
      // then relax right back onto the original direction after passing.
      const AVOID_RANGE = 1.65;
      const PASS_WIDTH = 0.92;
      const MIN_SEP = 0.72;
      let targetSide = 0;
      let pushX = 0;
      let pushZ = 0;
      let speedScale = 1;

      for (const other of others) {
        const ox = other.x - this.x;
        const oz = other.z - this.z;
        const gap = Math.hypot(ox, oz);
        if (gap < 1e-4 || gap > AVOID_RANGE) continue;

        const ahead = (ox * dirX + oz * dirZ) / gap;
        const lat = ox * perpX + oz * perpZ;

        // If another person is ahead or beside along our line, shift gently to the clear side
        if (ahead > -0.3 && Math.abs(lat) < PASS_WIDTH) {
          const strength = (1 - gap / AVOID_RANGE) * (1 - Math.abs(lat) / PASS_WIDTH);
          // Nearly head-on: both oncoming walkers drift to their own right (+1) so they never deadlock
          const passSign = Math.abs(lat) < 0.14 ? 1 : lat > 0 ? -1 : 1;
          targetSide += passSign * strength * 1.15;
          if (gap < 0.95 && ahead > 0.35) {
            speedScale = Math.min(speedScale, 0.72);
          }
        }

        // Soft hard-separation cushion so one character body never passes inside another
        if (gap < MIN_SEP) {
          const overlap = (MIN_SEP - gap) / MIN_SEP;
          pushX -= (ox / gap) * overlap * 1.6;
          pushZ -= (oz / gap) * overlap * 1.6;
        }
      }

      targetSide = Math.max(-1.05, Math.min(1.05, targetSide));
      const blend = Math.min(1, dt * 6);
      this.sideX += (perpX * targetSide - this.sideX) * blend;
      this.sideZ += (perpZ * targetSide - this.sideZ) * blend;

      let moveX = dirX * speedScale + this.sideX + pushX;
      let moveZ = dirZ * speedScale + this.sideZ + pushZ;
      const moveLen = Math.hypot(moveX, moveZ);
      if (moveLen > 1e-4) {
        moveX /= moveLen;
        moveZ /= moveLen;
      } else {
        moveX = dirX;
        moveZ = dirZ;
      }

      moving = 1;
      facing = Math.atan2(moveX, moveZ);
      const step = Math.min(distance, this.speed * speedScale * dt);
      if (distance > 1e-4) {
        this.x += moveX * step;
        this.z += moveZ * step;
      }

      // Apply immediate anti-overlap correction even if nearly arrived at a waypoint
      for (const other of others) {
        const ox = this.x - other.x;
        const oz = this.z - other.z;
        const gap = Math.hypot(ox, oz);
        if (gap > 1e-4 && gap < MIN_SEP) {
          const nudge = (MIN_SEP - gap) * 0.5;
          this.x += (ox / gap) * nudge;
          this.z += (oz / gap) * nudge;
        }
      }

      if (Math.hypot(goalX - this.x, goalZ - this.z) < 0.22) this.arrive(target);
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
    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = this.heading;
    this.walk();
  }

  /** Poses the skeleton for the current gait phase; `stride` fades the cycle out to a relaxed stand. */
  private walk(): void {
    const { gait, stride, body } = this;
    for (const i of [0, 1] as const) {
      const cycle = gait + i * Math.PI;
      const swing = Math.sin(cycle);
      // The knee folds early in the forward swing, then straightens for the heel strike.
      const lift = Math.max(0, Math.cos(cycle + 0.35)) ** 2;
      const hip = -(0.04 + 0.36 * swing + 0.14 * lift) * stride;
      const knee = (0.08 + 0.92 * lift) * stride;
      const heelOff = 0.42 * Math.max(0, -Math.sin(cycle - 0.25)) ** 4;
      const heelStrike = 0.2 * Math.max(0, swing) ** 4;
      body.thighs[i].rotation.x = hip;
      body.shins[i].rotation.x = knee;
      body.feet[i].rotation.x = (heelOff - heelStrike) * stride - hip - knee;

      // Each arm swings against its own leg, with the elbow closing as it comes forward.
      body.arms[i].rotation.x = (0.36 * swing + 0.02) * stride;
      body.forearms[i].rotation.x = -0.16 - (0.2 + 0.2 * Math.max(0, -swing)) * stride;
    }
    const twist = Math.sin(gait) * stride;
    const sway = Math.cos(gait) * stride;
    body.pelvis.rotation.y = 0.05 * twist;
    body.pelvis.position.x = 0.01 * sway;
    body.chest.rotation.set(0.025 * stride, -0.14 * twist, -0.022 * sway);
    body.head.rotation.set(-0.02 * stride, 0.08 * twist, 0.018 * sway);
    // Planting the lower foot produces the vertical bob and keeps shoes on the floor.
    body.plantFeet();
  }

  dispose(): void {
    this.body.dispose();
  }
}

/** Ambient patients and relatives walking the shared waypoint graph. */
export class VisitorCrowd {
  readonly visitors: Visitor[];
  private readonly shadowGeometry = new THREE.PlaneGeometry(0.85, 0.85).rotateX(-Math.PI / 2);
  private readonly shadowMaterial: THREE.MeshBasicMaterial;

  constructor(parent: THREE.Object3D) {
    const shadowMap = canvasTexture(64, 64, (ctx, w, h) => {
      const gradient = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      gradient.addColorStop(0, 'rgba(0,0,0,0.5)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    });
    this.shadowMaterial = new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false });

    this.visitors = STARTS.map(([start, goal], i) => {
      const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
      shadow.position.y = 0.045;
      const visitor = new Visitor(LOOKS[i % LOOKS.length], start, goal, shadow);
      parent.add(visitor.root);
      return visitor;
    });
  }

  update(dt: number, player: Vec2): void {
    this.visitors.forEach((visitor, i) => {
      // Check against the player and ALL other visitors so everyone sidesteps cleanly instead of clipping through
      const others: Vec2[] = [player];
      for (let j = 0; j < this.visitors.length; j += 1) {
        if (j !== i) others.push(this.visitors[j]);
      }
      visitor.update(dt, others);
    });
  }

  dispose(): void {
    this.visitors.forEach((visitor) => visitor.dispose());
    disposeVisitorTemplates();
    this.shadowGeometry.dispose();
    this.shadowMaterial.map?.dispose();
    this.shadowMaterial.dispose();
  }
}

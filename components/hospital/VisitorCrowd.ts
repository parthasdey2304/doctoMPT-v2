import * as THREE from 'three';
import { SCULPT_HEIGHT } from './DoctorBodyProfiles';
import type { Vec2 } from './hospital-layout';
import { canvasTexture } from './scene-kit';
import { VISITOR_BUILDS } from './visitor-builds';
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
  { gender: 'female', skin: 0xb8825d, hair: 0x1c1412, top: 0xe8c474, bottom: 0x9b4f6e, shoe: 0x3b2d2a, scale: 0.99 },
  { gender: 'male', skin: 0xc28a62, hair: 0x231a16, top: 0x5a9e95, bottom: 0x2e3642, shoe: 0x25211f, scale: 1.01 },
];

/** Cushion top elevation matching `furniture.ts` (`bottomY = 0.34, height = 0.14`). */
const SEAT_TOP_Y = 0.48;
/** Smooth transition duration between standing and seated poses (seconds). */
const SIT_TRANSITION_S = 0.65;

interface LoungeSeat {
  id: string;
  loungeNode: 'lounge-w' | 'lounge-e';
  /** Hip center on the cushion. */
  seat: Vec2;
  /** Outward facing angle (radians, 0 = +Z). */
  heading: number;
  /** Clear point right in front of the cushion (between sofa and coffee table). */
  approach: Vec2;
  /** Clear bypass point around the coffee table connecting to `loungeNode`. */
  bypass: Vec2;
  occupant: Visitor | null;
}

function makeSeats(): LoungeSeat[] {
  const seats: LoungeSeat[] = [];
  for (const s of [-1, 1] as const) {
    const node = s === -1 ? 'lounge-w' : 'lounge-e';
    const sofaHeading = (-s * Math.PI) / 2;
    const sofaX = s * 11.07;
    const approachX = s * 10.22;
    seats.push(
      {
        id: `${node}-sofa-n`, loungeNode: node,
        seat: { x: sofaX, z: 10.65 }, heading: sofaHeading,
        approach: { x: approachX, z: 10.65 },
        bypass: { x: approachX, z: 10.18 },
        occupant: null,
      },
      {
        id: `${node}-sofa-m`, loungeNode: node,
        seat: { x: sofaX, z: 11.25 }, heading: sofaHeading,
        approach: { x: approachX, z: 11.25 },
        bypass: { x: approachX, z: 10.18 },
        occupant: null,
      },
      {
        id: `${node}-sofa-s`, loungeNode: node,
        seat: { x: sofaX, z: 11.85 }, heading: sofaHeading,
        approach: { x: approachX, z: 11.85 },
        bypass: { x: approachX, z: 12.32 },
        occupant: null,
      },
      {
        id: `${node}-arm-n`, loungeNode: node,
        seat: { x: s * 9.7, z: 9.43 }, heading: 0,
        approach: { x: s * 9.7, z: 10.18 },
        bypass: { x: s * 8.65, z: 10.3 },
        occupant: null,
      },
      {
        id: `${node}-arm-s`, loungeNode: node,
        seat: { x: s * 9.7, z: 13.07 }, heading: Math.PI,
        approach: { x: s * 9.7, z: 12.32 },
        bypass: { x: s * 8.65, z: 12.2 },
        occupant: null,
      },
    );
  }
  return seats;
}

type StartSpec =
  | { kind: 'walk'; node: string; goal: string }
  | { kind: 'sit'; seatId: string; sitFor: number };

/** 6 walkers (already moving through the entrance on first paint) + 4 seated on sofas on BOTH sides of Reception. */
const STARTS: readonly StartSpec[] = [
  { kind: 'walk', node: 'door-out-e', goal: 'recep-e' },
  { kind: 'walk', node: 'door-in-w', goal: 'out-w' },
  { kind: 'walk', node: 'recep-w', goal: 'lounge-w' },
  { kind: 'walk', node: 'plaza-e', goal: 'door-102' },
  { kind: 'walk', node: 'hall-2-w', goal: 'door-201' },
  { kind: 'walk', node: 'pass-e', goal: 'lounge-e' },
  { kind: 'sit', seatId: 'lounge-w-sofa-n', sitFor: 15 },
  { kind: 'sit', seatId: 'lounge-w-sofa-s', sitFor: 24 },
  { kind: 'sit', seatId: 'lounge-e-sofa-m', sitFor: 19 },
  { kind: 'sit', seatId: 'lounge-e-arm-n', sitFor: 28 },
];

export const VISITOR_COUNT = STARTS.length;

type VisitorMode =
  | 'walking'
  | 'to-seat'
  | 'sitting-down'
  | 'seated'
  | 'standing-up'
  | 'leaving-seat';

class Visitor implements Vec2 {
  x: number;
  z: number;
  readonly root: THREE.Group;
  private readonly body: VisitorBody;
  private readonly shadow: THREE.Mesh;
  private readonly genderScale: number;
  private readonly totalScale: number;
  private readonly phase: number;
  private node: string;
  private route: Waypoint[] = [];
  private pause = 0;
  private heading = 0;
  private gait = Math.random() * 6;
  private stride = 0;
  private sit = 0;
  private mode: VisitorMode = 'walking';
  private seat: LoungeSeat | null = null;
  private seatPath: Vec2[] = [];
  private sitTimer = 0;
  private sideX = 0;
  private sideZ = 0;
  private elapsed = Math.random() * 20;
  private readonly speed = 1.0 + Math.random() * 0.3;
  private readonly lane = (Math.random() - 0.5) * 0.32;

  constructor(
    look: Look,
    start: StartSpec,
    seats: readonly LoungeSeat[],
    shadow: THREE.Mesh,
    index: number,
  ) {
    this.genderScale = VISITOR_BUILDS[look.gender].height / SCULPT_HEIGHT;
    this.totalScale = look.scale;
    this.phase = index * 1.37;
    this.shadow = shadow;
    this.body = new VisitorBody(look.gender, look);
    this.root = this.body.root;
    this.root.add(shadow);
    this.root.scale.setScalar(look.scale);

    if (start.kind === 'sit') {
      const seat = seats.find((s) => s.id === start.seatId);
      if (seat && !seat.occupant) {
        seat.occupant = this;
        this.seat = seat;
        this.node = seat.loungeNode;
        this.x = seat.seat.x;
        this.z = seat.seat.z;
        this.heading = seat.heading;
        this.sit = 1;
        this.mode = 'seated';
        this.sitTimer = start.sitFor;
        this.applyPose(0, 0, seat.heading);
        return;
      }
    }

    const walkStart = start.kind === 'walk' ? start : { node: 'lounge-w', goal: 'out-w' };
    const origin = WAYPOINTS.get(walkStart.node) as Waypoint;
    this.node = walkStart.node;
    this.x = origin.x;
    this.z = origin.z;
    this.route = findRoute(walkStart.node, walkStart.goal);
    const first = this.route[0];
    if (first) this.heading = Math.atan2(first.x - this.x, first.z - this.z);
  }

  get isSeatedOrTransitioning(): boolean {
    return this.mode === 'sitting-down' || this.mode === 'seated' || this.mode === 'standing-up';
  }

  /** People still inside regularly head to the reception sofas on either side or visit a doctor wing. */
  private planNext(seats: readonly LoungeSeat[]): void {
    const here = WAYPOINTS.get(this.node) as Waypoint;
    const freeLounges = new Set(seats.filter((s) => !s.occupant).map((s) => s.loungeNode));
    if (here.role !== 'outside' && freeLounges.size > 0 && Math.random() < 0.42) {
      const options = [...freeLounges].filter((id) => id !== here.id);
      if (options.length > 0) {
        this.route = findRoute(this.node, options[Math.floor(Math.random() * options.length)]);
        return;
      }
    }
    const leaving = here.role !== 'outside' && Math.random() < 0.45;
    const goals = [...WAYPOINTS.values()].filter((w) =>
      leaving ? w.role === 'outside' : w.role !== 'outside' && w.role !== 'transit' && w.id !== here.id);
    this.route = findRoute(this.node, goals[Math.floor(Math.random() * goals.length)].id);
  }

  private tryClaimSeat(loungeNode: string, seats: readonly LoungeSeat[]): boolean {
    if (loungeNode !== 'lounge-w' && loungeNode !== 'lounge-e') return false;
    const open = seats.filter((s) => s.loungeNode === loungeNode && !s.occupant);
    if (open.length === 0) return false;
    // Prefer claiming an open seat most of the time so both sofas stay lively
    if (Math.random() > 0.78) return false;
    const chosen = open[Math.floor(Math.random() * open.length)];
    chosen.occupant = this;
    this.seat = chosen;
    this.seatPath = [chosen.bypass, chosen.approach, chosen.seat];
    this.mode = 'to-seat';
    return true;
  }

  private stepTowardsPoint(dt: number, target: Vec2, stopDist: number, speedMult = 0.85): { moving: number; facing: number; arrived: boolean } {
    const dx = target.x - this.x;
    const dz = target.z - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= stopDist) {
      return { moving: 0, facing: this.heading, arrived: true };
    }
    const step = Math.min(dist, this.speed * speedMult * dt);
    this.x += (dx / dist) * step;
    this.z += (dz / dist) * step;
    return { moving: 1, facing: Math.atan2(dx, dz), arrived: dist - step <= stopDist };
  }

  update(dt: number, others: readonly Vec2[], seats: readonly LoungeSeat[]): void {
    this.elapsed += dt;
    let moving = 0;
    let facing = this.heading;

    if (this.mode === 'seated' && this.seat) {
      facing = this.seat.heading;
      this.sit = 1;
      this.sitTimer -= dt;
      if (this.sitTimer <= 0) {
        this.mode = 'standing-up';
      }
      this.applyPose(dt, 0, facing);
      return;
    }

    if (this.mode === 'sitting-down' && this.seat) {
      facing = this.seat.heading;
      this.sit = Math.min(1, this.sit + dt / SIT_TRANSITION_S);
      this.x += (this.seat.seat.x - this.x) * Math.min(1, dt * 6);
      this.z += (this.seat.seat.z - this.z) * Math.min(1, dt * 6);
      if (this.sit >= 1) {
        this.x = this.seat.seat.x;
        this.z = this.seat.seat.z;
        this.mode = 'seated';
        this.sitTimer = 14 + Math.random() * 14;
      }
      this.applyPose(dt, 0, facing);
      return;
    }

    if (this.mode === 'standing-up' && this.seat) {
      facing = this.seat.heading;
      this.sit = Math.max(0, this.sit - dt / SIT_TRANSITION_S);
      this.x += (this.seat.approach.x - this.x) * Math.min(1, dt * 3.8);
      this.z += (this.seat.approach.z - this.z) * Math.min(1, dt * 3.8);
      if (this.sit <= 0) {
        this.x = this.seat.approach.x;
        this.z = this.seat.approach.z;
        const loungeNode = this.seat.loungeNode;
        const bypass = this.seat.bypass;
        this.seat.occupant = null;
        this.seat = null;
        this.node = loungeNode;
        const loungePoint = WAYPOINTS.get(loungeNode) as Waypoint;
        this.seatPath = [bypass, { x: loungePoint.x, z: loungePoint.z }];
        this.mode = 'leaving-seat';
      }
      this.applyPose(dt, 0, facing);
      return;
    }

    if (this.mode === 'to-seat' && this.seat) {
      const next = this.seatPath[0];
      if (next) {
        const res = this.stepTowardsPoint(dt, next, this.seatPath.length === 1 ? 0.08 : 0.14);
        moving = res.moving;
        facing = res.facing;
        if (res.arrived) this.seatPath.shift();
      } else {
        this.mode = 'sitting-down';
        facing = this.seat.heading;
      }
      this.applyPose(dt, moving, facing);
      return;
    }

    if (this.mode === 'leaving-seat') {
      const next = this.seatPath[0];
      if (next) {
        const res = this.stepTowardsPoint(dt, next, 0.18, 0.9);
        moving = res.moving;
        facing = res.facing;
        if (res.arrived) this.seatPath.shift();
      } else {
        this.mode = 'walking';
        this.planNext(seats);
      }
      this.applyPose(dt, moving, facing);
      return;
    }

    // Regular hallway / lobby walking with lateral sidestep avoidance
    const target = this.route[0];
    if (this.pause > 0) {
      this.pause -= dt;
      this.sideX *= Math.max(0, 1 - dt * 5);
      this.sideZ *= Math.max(0, 1 - dt * 5);
      const look = WAYPOINTS.get(this.node)?.lookAt;
      if (look) facing = Math.atan2(look.x - this.x, look.z - this.z);
    } else if (!target) {
      this.planNext(seats);
    } else {
      const goalX = target.x + this.lane;
      const goalZ = target.z + this.lane;
      const dx = goalX - this.x;
      const dz = goalZ - this.z;
      const distance = Math.hypot(dx, dz);
      const dirX = distance > 1e-4 ? dx / distance : 0;
      const dirZ = distance > 1e-4 ? dz / distance : 0;
      const perpX = -dirZ;
      const perpZ = dirX;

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
        if (ahead > -0.3 && Math.abs(lat) < PASS_WIDTH) {
          const strength = (1 - gap / AVOID_RANGE) * (1 - Math.abs(lat) / PASS_WIDTH);
          const passSign = Math.abs(lat) < 0.14 ? 1 : lat > 0 ? -1 : 1;
          targetSide += passSign * strength * 1.15;
          if (gap < 0.95 && ahead > 0.35) {
            speedScale = Math.min(speedScale, 0.72);
          }
        }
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

      if (Math.hypot(goalX - this.x, goalZ - this.z) < 0.22) this.arrive(target, seats);
    }
    this.applyPose(dt, moving, facing);
  }

  private arrive(target: Waypoint, seats: readonly LoungeSeat[]): void {
    this.node = target.id;
    this.route.shift();
    if (this.route.length === 0) {
      if (this.tryClaimSeat(target.id, seats)) return;
      this.pause = target.role === 'outside' ? 1 + Math.random() * 3 : 3 + Math.random() * 6;
    }
  }

  private applyPose(dt: number, moving: number, facing: number): void {
    const turn = Math.atan2(Math.sin(facing - this.heading), Math.cos(facing - this.heading));
    this.heading += turn * Math.min(1, dt * 6);
    this.stride += (moving - this.stride) * Math.min(1, dt * 7);
    this.gait += dt * this.speed * 5.4;
    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = this.heading;
    this.shadow.visible = this.sit < 0.35;
    this.poseSkeleton();
  }

  /** Smoothly blends the Phase 6/7 walking gait with a natural seated sofa posture. */
  private poseSkeleton(): void {
    const { gait, stride, sit, body, elapsed, phase } = this;
    const s = THREE.MathUtils.smootherstep(sit, 0, 1);
    const breath = Math.sin(elapsed * 1.3 + phase);

    // 1. Compute standing / walking gait pose first
    body.pelvis.rotation.set(0, 0, 0);
    body.pelvis.position.x = 0;
    for (const i of [0, 1] as const) {
      const side = i === 0 ? -1 : 1;
      const cycle = gait + i * Math.PI;
      const swing = Math.sin(cycle);
      const lift = Math.max(0, Math.cos(cycle + 0.35)) ** 2;
      const walkHip = -(0.04 + 0.36 * swing + 0.14 * lift) * stride;
      const walkKnee = (0.08 + 0.92 * lift) * stride;
      const walkFoot = (0.42 * Math.max(0, -Math.sin(cycle - 0.25)) ** 4 - 0.2 * Math.max(0, swing) ** 4) * stride - walkHip - walkKnee;
      const walkArm = (0.36 * swing + 0.02) * stride;
      const walkFore = -0.16 - (0.2 + 0.2 * Math.max(0, -swing)) * stride;

      // Seated posture: thighs flat on cushion, shoes planted on rug, upper arms down beside torso,
      // forearms angled downward and turned gently inward so hands rest squarely on top of the thighs.
      const sitHip = -1.48;
      const sitKnee = 1.46;
      const sitFoot = 0.02;
      const sitArmX = 0.04 + breath * 0.01;
      const sitArmZ = -side * 0.09;
      const sitForeX = -1.16;
      const sitForeY = -side * 0.34;

      body.forearms[i].rotation.order = 'YXZ';
      body.thighs[i].rotation.x = THREE.MathUtils.lerp(walkHip, sitHip, s);
      body.shins[i].rotation.x = THREE.MathUtils.lerp(walkKnee, sitKnee, s);
      body.feet[i].rotation.x = THREE.MathUtils.lerp(walkFoot, sitFoot, s);
      body.arms[i].rotation.x = THREE.MathUtils.lerp(walkArm, sitArmX, s);
      body.arms[i].rotation.z = THREE.MathUtils.lerp(0, sitArmZ, s);
      body.forearms[i].rotation.x = THREE.MathUtils.lerp(walkFore, sitForeX, s);
      body.forearms[i].rotation.y = THREE.MathUtils.lerp(0, sitForeY, s);
    }

    const twist = Math.sin(gait) * stride * (1 - s);
    const sway = Math.cos(gait) * stride * (1 - s);
    body.pelvis.rotation.y = 0.05 * twist;
    body.pelvis.position.x = 0.01 * sway;
    body.chest.rotation.set(
      THREE.MathUtils.lerp(0.025 * stride, -0.09 + breath * 0.012, s),
      -0.14 * twist,
      -0.022 * sway,
    );
    // Gentle relaxed head turns while sitting on the sofa watching the lobby
    const idleLook = Math.sin(elapsed * 0.35 + phase) * 0.26 * s;
    body.head.rotation.set(
      THREE.MathUtils.lerp(-0.02 * stride, 0.04 + breath * 0.015, s),
      0.08 * twist + idleLook,
      0.018 * sway,
    );

    // Plant feet on the floor while standing; blend smoothly down to the sofa cushion when seated
    body.plantFeet();
    if (s > 0) {
      const standingPelvisY = body.pelvis.position.y;
      // Local Y of hip center resting naturally into the 0.48m cushion so shoes sit flush on the rug
      const seatedPelvisY = SEAT_TOP_Y / this.totalScale + 0.102 * this.genderScale;
      body.pelvis.position.y = THREE.MathUtils.lerp(standingPelvisY, seatedPelvisY, s);
    }
  }

  dispose(): void {
    if (this.seat && this.seat.occupant === this) this.seat.occupant = null;
    this.body.dispose();
  }
}

/** Ambient patients and relatives walking the lobby/wings and rotating onto the reception sofas on both sides. */
export class VisitorCrowd {
  readonly visitors: Visitor[];
  private readonly seats: LoungeSeat[] = makeSeats();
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

    this.visitors = STARTS.map((start, i) => {
      const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
      shadow.position.y = 0.045;
      const visitor = new Visitor(LOOKS[i % LOOKS.length], start, this.seats, shadow, i);
      parent.add(visitor.root);
      return visitor;
    });
  }

  update(dt: number, player: Vec2): void {
    this.visitors.forEach((visitor, i) => {
      // Only active walkers exert sidestep pressure so seated visitors never push passersby around sofas
      const others: Vec2[] = [player];
      for (let j = 0; j < this.visitors.length; j += 1) {
        if (j !== i && !this.visitors[j].isSeatedOrTransitioning) others.push(this.visitors[j]);
      }
      visitor.update(dt, others, this.seats);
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

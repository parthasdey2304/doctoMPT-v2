/**
 * Gentle interior pharmacy patrol controller for both 1F and 2F pharmacists.
 * Walks along clear orthogonal aisles between racks/counter using the rig's dummy-patient gait
 * whenever nobody is inside or approaching that pharmacy; smoothly returns to the checkout counter
 * whenever a player or visiting patient enters that pharmacy.
 */
import type { DoctorRig3D } from './DoctorRig3D';

type PatrolNodeId = 'counter' | 'back-n' | 'back-s' | 'aisle-n' | 'aisle-s' | 'west-n' | 'west-s' | 'mid';

interface PatrolNode {
  readonly id: PatrolNodeId;
  readonly x: number;
  readonly z: number;
  /** Facing yaw (+Z = 0, -Z = Math.PI, +X = Math.PI/2, -X = -Math.PI/2) while paused at this spot. */
  readonly lookYaw: number;
  readonly neighbors: readonly PatrolNodeId[];
}

/** Obstacle-free orthogonal graph centered between PHARMACY_FURNITURE_COLLIDERS. */
const NODES: Record<PatrolNodeId, PatrolNode> = {
  counter: { id: 'counter', x: 13.38, z: -10.8, lookYaw: -Math.PI / 2, neighbors: ['back-n', 'back-s'] },
  'back-n': { id: 'back-n', x: 13.43, z: -12.17, lookYaw: Math.PI / 2, neighbors: ['counter', 'aisle-n'] },
  'back-s': { id: 'back-s', x: 13.43, z: -9.43, lookYaw: Math.PI / 2, neighbors: ['counter', 'aisle-s'] },
  'aisle-n': { id: 'aisle-n', x: 11.6, z: -12.17, lookYaw: Math.PI, neighbors: ['back-n', 'west-n', 'mid'] },
  'aisle-s': { id: 'aisle-s', x: 11.6, z: -9.43, lookYaw: 0, neighbors: ['back-s', 'west-s', 'mid'] },
  'west-n': { id: 'west-n', x: 9.6, z: -12.02, lookYaw: Math.PI, neighbors: ['aisle-n'] },
  'west-s': { id: 'west-s', x: 9.6, z: -9.58, lookYaw: 0, neighbors: ['aisle-s'] },
  mid: { id: 'mid', x: 11.6, z: -10.8, lookYaw: -Math.PI / 2, neighbors: ['aisle-n', 'aisle-s'] },
};

const PATROL_SPOTS: readonly PatrolNodeId[] = ['back-n', 'back-s', 'aisle-n', 'aisle-s', 'west-n', 'west-s', 'mid'];
const PATROL_SPEED = 0.85;
const RETURN_SPEED = 1.24;
const ARRIVE_EPS = 0.04;

const damp = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

function shortestPath(from: PatrolNodeId, to: PatrolNodeId): PatrolNodeId[] {
  if (from === to) return [];
  const queue: PatrolNodeId[] = [from];
  const prev = new Map<PatrolNodeId, PatrolNodeId | null>([[from, null]]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === to) break;
    for (const next of NODES[cur].neighbors) {
      if (!prev.has(next)) {
        prev.set(next, cur);
        queue.push(next);
      }
    }
  }
  const path: PatrolNodeId[] = [];
  let step: PatrolNodeId | null | undefined = to;
  while (step && step !== from) {
    path.push(step);
    step = prev.get(step);
  }
  path.reverse();
  return path;
}

function pathDistance(startX: number, startZ: number, first: PatrolNodeId, rest: readonly PatrolNodeId[]): number {
  let dist = Math.hypot(NODES[first].x - startX, NODES[first].z - startZ);
  let prev = NODES[first];
  for (const id of rest) {
    const next = NODES[id];
    dist += Math.hypot(next.x - prev.x, next.z - prev.z);
    prev = next;
  }
  return dist;
}

export class PharmacistPatrol {
  private readonly rig: DoctorRig3D;
  private curNode: PatrolNodeId = 'counter';
  private nextNode: PatrolNodeId | null = null;
  private route: PatrolNodeId[] = [];
  private pauseTimer: number;
  private wasOccupied = false;
  private seed: number;

  constructor(rig: DoctorRig3D, initialDelay: number, seed: number) {
    this.rig = rig;
    this.pauseTimer = initialDelay;
    this.seed = seed;
    this.rig.setExternalControl(true);
  }

  private nextRandom(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private pickNextPatrolRoute(): void {
    const cur = this.curNode;
    let choice: PatrolNodeId = PATROL_SPOTS[Math.floor(this.nextRandom() * PATROL_SPOTS.length)];
    if (choice === cur) {
      choice = PATROL_SPOTS[(PATROL_SPOTS.indexOf(choice) + 1) % PATROL_SPOTS.length];
    }
    this.route = shortestPath(cur, choice);
    this.nextNode = this.route.shift() ?? null;
  }

  private routeHome(): void {
    const pos = this.rig.object.position;
    if (this.curNode === 'counter' && this.nextNode === null) {
      this.route = [];
      return;
    }
    // Compare going via `curNode` vs finishing the current segment to `nextNode` and pick the shorter obstacle-free route.
    if (this.nextNode) {
      const fromCur = shortestPath(this.curNode, 'counter');
      const fromNext = shortestPath(this.nextNode, 'counter');
      const dCur = pathDistance(pos.x, pos.z, this.curNode, fromCur);
      const dNext = pathDistance(pos.x, pos.z, this.nextNode, fromNext);
      if (dCur + 0.1 < dNext) {
        this.route = fromCur;
        this.nextNode = this.curNode;
      } else {
        this.route = fromNext;
      }
    } else {
      this.route = shortestPath(this.curNode, 'counter');
      this.nextNode = this.route.shift() ?? null;
    }
  }

  update(dt: number, occupied: boolean): void {
    const obj = this.rig.object;
    const pos = obj.position;

    if (occupied && !this.wasOccupied) {
      this.pauseTimer = 0;
      this.routeHome();
    } else if (!occupied && this.wasOccupied) {
      // Wait briefly at the counter after the last customer leaves before strolling again.
      this.pauseTimer = 1.6 + this.nextRandom() * 1.4;
    }
    this.wasOccupied = occupied;

    // Ensure someone entering while she's mid-pause at a shelf sends her straight home immediately.
    if (occupied && !this.nextNode && this.curNode !== 'counter') {
      this.routeHome();
    }

    const speed = occupied ? RETURN_SPEED : PATROL_SPEED;

    if (this.nextNode) {
      const target = NODES[this.nextNode];
      const dx = target.x - pos.x;
      const dz = target.z - pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= ARRIVE_EPS) {
        pos.x = target.x;
        pos.z = target.z;
        this.curNode = this.nextNode;
        this.nextNode = this.route.shift() ?? null;
        if (!this.nextNode) {
          this.rig.setWalking(false, 1);
          this.pauseTimer = occupied ? 0 : 1.5 + this.nextRandom() * 1.8;
        }
        return;
      }

      const step = Math.min(dist, dt * speed);
      pos.x += (dx / dist) * step;
      pos.z += (dz / dist) * step;
      // Scale gait cycle frequency smoothly to ground speed so feet match stride with zero sliding.
      this.rig.setWalking(true, speed);

      const walkYaw = Math.atan2(dx, dz);
      const diff = Math.atan2(Math.sin(walkYaw - obj.rotation.y), Math.cos(walkYaw - obj.rotation.y));
      obj.rotation.y += diff * damp(dt, 7.5);
      return;
    }

    // Idle standing at current node (either serving at `counter` or briefly inspecting a shelf rack).
    this.rig.setWalking(false, 1);
    const desiredYaw = NODES[this.curNode].lookYaw;
    const yawDiff = Math.atan2(Math.sin(desiredYaw - obj.rotation.y), Math.cos(desiredYaw - obj.rotation.y));
    if (Math.abs(yawDiff) > 0.005) {
      obj.rotation.y += yawDiff * damp(dt, occupied ? 7.0 : 4.5);
    }

    if (!occupied) {
      this.pauseTimer -= dt;
      if (this.pauseTimer <= 0) {
        this.pickNextPatrolRoute();
      }
    }
  }
}

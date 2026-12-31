import * as THREE from 'three';
import { STAIRCASE, type HospitalRoom, type Vec2 } from './hospital-layout';
import { canvasTexture } from './scene-kit';

/** Above every rug and floor marking (which top out at 0.034 m), so nothing Z-fights. */
const PATH_Y = 0.035;
const RIBBON_WIDTH = 0.72;
const TILE_LENGTH = 0.72;
const FLOW_SPEED = 0.95;
const CORNER_RADIUS = 1.3;
const CORNER_STEPS = 10;

/** Patient side of the reception desk; the staff side is walled off from the corridor. */
const START: Vec2 = { x: 0, z: 8.75 };
/** Centre of the walkways that pass the reception desk on either side. */
const LANE_X = 4.2;

function corners(room: HospitalRoom): Vec2[] {
  const { side, door } = room;
  const lane = side * LANE_X;
  const inside: Vec2 = { x: door.x + side * 0.9, z: door.z };
  const past: Vec2[] = [START, { x: lane, z: START.z }];
  // The first pair of rooms opens straight off the walkway; the rest are reached along the spine.
  if (room.code.endsWith('1')) return [...past, { x: lane, z: door.z }, inside];
  return [...past, { x: lane, z: 3 }, { x: 0, z: 0.6 }, { x: 0, z: door.z }, inside];
}

function roundCorners(points: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const [before, corner, after] = [points[i - 1], points[i], points[i + 1]];
    const towards = (p: Vec2): Vec2 => {
      const length = Math.hypot(p.x - corner.x, p.z - corner.z);
      const t = Math.min(CORNER_RADIUS, length / 2) / length;
      return { x: corner.x + (p.x - corner.x) * t, z: corner.z + (p.z - corner.z) * t };
    };
    const a = towards(before);
    const b = towards(after);
    for (let step = 0; step <= CORNER_STEPS; step += 1) {
      const t = step / CORNER_STEPS;
      const u = 1 - t;
      out.push({
        x: u * u * a.x + 2 * u * t * corner.x + t * t * b.x,
        z: u * u * a.z + 2 * u * t * corner.z + t * t * b.z,
      });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Walkable polyline from reception into the room. The 3D ribbon and both maps draw these points. */
export function guideRoute(room: HospitalRoom): Vec2[] {
  return roundCorners(corners(room));
}

export interface NavGuidance {
  /** Target point in world meters the arrow is currently steering toward. */
  aim: Vec2;
  /** Signed angle in radians from player forward (positive = right, negative = left). */
  relAngle: number;
  /** Normalized horizontal track offset in [-1, 1] (edges = behind / hard turn). */
  lateral: number;
  /** Total remaining walking distance in meters (including stair run when cross-floor). */
  distance: number;
  /** Concise direction + distance cue for the yellow HUD pill. */
  label: string;
}

const STAIR_RUN_DIST = Math.hypot(STAIRCASE.startZ - STAIRCASE.endZ, 3.65);

function polylineLength(pts: readonly Vec2[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }
  return total;
}

function buildFirstFloorRunner(from: Vec2, to: Vec2, side: -1 | 1): Vec2[] {
  const laneX = side * 4.3;
  // Already near the doorway or inside the room wing past the runner lane -> go straight to the door
  if (Math.hypot(from.x - to.x, from.z - to.z) < 2.6) {
    return [from, to];
  }
  if (Math.sign(from.x || side) === side && Math.abs(from.x) >= 4.0 && Math.abs(from.z - to.z) < 1.2) {
    return [from, to];
  }
  // Already inside or right outside the target room wing
  if (Math.sign(from.x || side) === side && Math.abs(from.x) > 3.2 && from.z >= -10.8 && from.z <= 2.4) {
    return [from, { x: laneX, z: to.z }, to];
  }
  // Coming from stairs / north landing or the opposite side of the gallery
  if (from.z > -9.2 && Math.abs(from.x) <= 3.2) {
    return [from, { x: 0, z: -10.6 }, { x: laneX, z: -10.6 }, { x: laneX, z: to.z }, to];
  }
  return [from, { x: laneX, z: -10.6 }, { x: laneX, z: to.z }, to];
}

function buildGroundRouteFrom(from: Vec2, to: Vec2, side: -1 | 1): Vec2[] {
  const laneX = side * LANE_X;
  const doorTarget: Vec2 = to;
  // Already right at the doorway -> go straight in
  if (Math.hypot(from.x - doorTarget.x, from.z - doorTarget.z) < 2.6) {
    return [from, doorTarget];
  }
  // Outside the entrance plaza -> enter through the central glass doors first
  if (from.z > 15.2) {
    return [from, { x: 0, z: 14.2 }, { x: laneX, z: 10.5 }, { x: laneX, z: 3.0 }, { x: 0, z: 0.6 }, { x: 0, z: doorTarget.z }, doorTarget];
  }
  // South of the reception desk / in the lobby -> route around the desk on the target side
  if (from.z > 3.2) {
    if (doorTarget.z > -2.5 && Math.sign(from.x || side) === side && Math.abs(from.x) > 3.1) {
      return [from, { x: laneX, z: doorTarget.z }, doorTarget];
    }
    if (doorTarget.z > -2.5) {
      return [from, { x: laneX, z: Math.min(from.z, 8.75) }, { x: laneX, z: doorTarget.z }, doorTarget];
    }
    return [
      from,
      { x: laneX, z: Math.min(from.z, 8.75) },
      { x: laneX, z: 3.0 },
      { x: 0, z: 0.6 },
      { x: 0, z: doorTarget.z },
      doorTarget,
    ];
  }
  // Inside the central ground-floor corridor -> walk down the spine directly to the doorway
  if (Math.abs(from.x) > 4.6 && Math.abs(from.z - doorTarget.z) > 2.2) {
    return [from, { x: 0, z: from.z }, { x: 0, z: doorTarget.z }, doorTarget];
  }
  return [from, { x: 0, z: doorTarget.z }, doorTarget];
}

function buildRouteToStairs(from: Vec2, floor: 0 | 1): Vec2[] {
  if (floor === 0) {
    const stairBot: Vec2 = { x: 0, z: STAIRCASE.startZ };
    if (from.z > 15.2) {
      return [from, { x: 0, z: 14.2 }, { x: 4.2, z: 9.0 }, { x: 4.2, z: 2.2 }, { x: 0, z: 2.2 }, stairBot];
    }
    if (from.z > 3.2) {
      const side = from.x < 0 ? -1 : 1;
      const laneX = side * 4.2;
      return [from, { x: laneX, z: Math.min(from.z, 8.8) }, { x: laneX, z: 2.2 }, { x: 0, z: 2.2 }, stairBot];
    }
    return [from, stairBot];
  }
  // On First Floor heading down to Ground Floor
  const stairTop: Vec2 = { x: 0, z: STAIRCASE.endZ };
  if (from.z > -9.2 && Math.abs(from.x) > 2.2) {
    const side = from.x < 0 ? -1 : 1;
    return [from, { x: side * 4.3, z: -10.6 }, { x: 0, z: -10.6 }, stairTop];
  }
  if (Math.abs(from.x) > 2.2) {
    return [from, { x: 0, z: -10.6 }, stairTop];
  }
  return [from, stairTop];
}

function pickLookAhead(route: readonly Vec2[], lookAheadMeters = 1.9): Vec2 {
  if (route.length <= 1) return route[0];
  let traveled = 0;
  for (let i = 1; i < route.length; i += 1) {
    const a = route[i - 1];
    const b = route[i];
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    if (seg < 0.01) continue;
    if (traveled + seg >= lookAheadMeters) {
      const t = (lookAheadMeters - traveled) / seg;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    traveled += seg;
  }
  return route[route.length - 1];
}

/**
 * Computes accurate wall-aware route steering for the top yellow arrow indicator.
 * Guides players around the Reception desk, through the stairwell for 1F rooms,
 * and directly to the target doorway without pointing through walls.
 */
export function computeNavGuidance(
  player: Vec2,
  floor: 0 | 1,
  yaw: number,
  room: HospitalRoom,
): NavGuidance {
  const crossFloor = room.floor !== floor;
  const targetDoor: Vec2 = { x: room.door.x, z: room.door.z };

  const route = crossFloor
    ? buildRouteToStairs(player, floor)
    : floor === 1
      ? buildFirstFloorRunner(player, targetDoor, room.side)
      : buildGroundRouteFrom(player, targetDoor, room.side);

  // Compute remaining distance (including stairs + 1F/GF leg when cross-floor)
  let distance = polylineLength(route);
  if (crossFloor) {
    const landing: Vec2 = floor === 0 ? { x: 0, z: STAIRCASE.endZ } : { x: 0, z: STAIRCASE.startZ };
    const nextLeg =
      room.floor === 1
        ? buildFirstFloorRunner(landing, targetDoor, room.side)
        : buildGroundRouteFrom(landing, targetDoor, room.side);
    distance += STAIR_RUN_DIST + polylineLength(nextLeg);
  }

  // Filter degenerate initial point before look-ahead
  const aim = pickLookAhead(route, 2.0);
  const dx = aim.x - player.x;
  const dz = aim.z - player.z;
  const fwd = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
  const right = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
  const relAngle = Math.atan2(right, fwd);
  const absDeg = Math.abs((relAngle * 180) / Math.PI);

  // Pin cleanly to track edges when target is to the side or behind (> 90 deg)
  const lateral =
    Math.abs(relAngle) >= Math.PI / 2 ? Math.sign(relAngle || 1) : Math.sin(relAngle);

  const rounded = Math.max(0, Math.round(distance));
  let label: string;
  if (!crossFloor && distance < 1.8) {
    label = 'Arrived';
  } else if (crossFloor) {
    label = `Stairs ${room.floor === 1 ? '↑ 1F' : '↓ G'} · ${rounded}m`;
  } else if (absDeg >= 135) {
    label = `Turn around · ${rounded}m`;
  } else if (absDeg >= 40) {
    label = `${relAngle > 0 ? 'Turn right' : 'Turn left'} · ${rounded}m`;
  } else {
    label = `Straight · ${rounded}m`;
  }

  return { aim, relAngle, lateral, distance, label };
}

/** Flat strip along the route. V runs in tiles of distance walked, U across the width. */
function ribbonGeometry(route: readonly Vec2[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let distance = 0;
  route.forEach((point, i) => {
    const before = route[Math.max(0, i - 1)];
    const after = route[Math.min(route.length - 1, i + 1)];
    const length = Math.hypot(after.x - before.x, after.z - before.z) || 1;
    const rightX = (-(after.z - before.z) / length) * (RIBBON_WIDTH / 2);
    const rightZ = ((after.x - before.x) / length) * (RIBBON_WIDTH / 2);
    if (i > 0) distance += Math.hypot(point.x - before.x, point.z - before.z);
    const v = distance / TILE_LENGTH;
    positions.push(point.x - rightX, 0, point.z - rightZ, point.x + rightX, 0, point.z + rightZ);
    uvs.push(0, v, 1, v);
    if (i > 0) {
      const n = i * 2;
      indices.push(n - 2, n - 1, n, n - 1, n + 1, n);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** One tile: a solid accent band with a soft halo either side and a white chevron pointing along +V. */
function chevronTexture(accent: string): THREE.CanvasTexture {
  const texture = canvasTexture(256, 256, (ctx, w, h) => {
    const band = ctx.createLinearGradient(0, 0, w, 0);
    for (const [stop, alpha] of [[0, '00'], [0.2, '55'], [0.23, 'd9'], [0.77, 'd9'], [0.8, '55'], [1, '00']] as const) {
      band.addColorStop(stop, `${accent}${alpha}`);
    }
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 26;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.35, h * 0.64);
    ctx.lineTo(w * 0.5, h * 0.4);
    ctx.lineTo(w * 0.65, h * 0.64);
    ctx.stroke();
  });
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

interface ActivePath {
  ribbon: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  beacon: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  texture: THREE.CanvasTexture;
}

/** Glowing chevrons that flow along the floor from reception to the selected room. */
export class FloorGuidePath {
  private active: ActivePath | null = null;

  constructor(private readonly parent: THREE.Object3D) {}

  show(room: HospitalRoom): void {
    this.clear();
    const route = guideRoute(room);
    const texture = chevronTexture(room.doctor.accent);
    const surface = {
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    };
    const ribbon = new THREE.Mesh(ribbonGeometry(route), new THREE.MeshBasicMaterial({ ...surface, map: texture }));
    ribbon.position.y = PATH_Y;
    const beacon = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.5, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ ...surface, color: room.doctor.accent }),
    );
    const end = route[route.length - 1];
    beacon.position.set(end.x, PATH_Y + 0.002, end.z);
    this.parent.add(ribbon, beacon);
    this.active = { ribbon, beacon, texture };
  }

  update(dt: number, seconds: number): void {
    if (!this.active) return;
    const { beacon, texture } = this.active;
    texture.offset.y = (texture.offset.y - (dt * FLOW_SPEED) / TILE_LENGTH) % 1;
    const pulse = (seconds * 0.7) % 1;
    beacon.scale.setScalar(0.45 + pulse * 0.9);
    beacon.material.opacity = 1 - pulse;
  }

  clear(): void {
    if (!this.active) return;
    const { ribbon, beacon, texture } = this.active;
    for (const mesh of [ribbon, beacon]) {
      this.parent.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    texture.dispose();
    this.active = null;
  }
}

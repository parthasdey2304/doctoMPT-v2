import { GROUND_ROOMS, type Vec2 } from './hospital-layout';

export type WaypointRole = 'outside' | 'transit' | 'reception' | 'lounge' | 'room';

export interface Waypoint extends Vec2 {
  id: string;
  role: WaypointRole;
  /** Directed links. Entrance lanes are one-way: visitors enter on the east, leave on the west. */
  links: string[];
  /** Point visitors turn to face while they wait here. */
  lookAt?: Vec2;
}

type Seed = [id: string, x: number, z: number, role: WaypointRole, links: string[], lookAt?: Vec2];

const DESK: Vec2 = { x: 0, z: 6.2 };

const SEEDS: Seed[] = [
  ['out-w', -13, 25, 'outside', ['plaza-w']],
  ['out-e', 13, 25, 'outside', ['plaza-e']],
  ['plaza-w', -3, 20.8, 'transit', ['out-w', 'plaza-e']],
  ['plaza-e', 3, 20.8, 'transit', ['out-e', 'door-out-e']],
  ['door-out-e', 1.15, 16.8, 'transit', ['door-in-e']],
  ['door-in-e', 1.15, 13.2, 'transit', ['recep-e', 'lobby-e', 'lobby-w']],
  ['door-in-w', -1.15, 13.2, 'transit', ['door-out-w']],
  ['door-out-w', -1.15, 16.8, 'transit', ['plaza-w']],
  ['lobby-w', -4.6, 10.9, 'transit', ['door-in-w', 'recep-w', 'lounge-w', 'pass-w']],
  ['lobby-e', 4.6, 10.9, 'transit', ['door-in-w', 'recep-e', 'lounge-e', 'pass-e']],
  ['recep-w', -1.6, 8.9, 'reception', ['lobby-w', 'door-in-w'], DESK],
  ['recep-e', 1.6, 8.9, 'reception', ['lobby-e', 'door-in-w'], DESK],
  ['lounge-w', -7.7, 11.2, 'lounge', ['lobby-w'], { x: -11, z: 11.2 }],
  ['lounge-e', 7.7, 11.2, 'lounge', ['lobby-e'], { x: 11, z: 11.2 }],
  ['pass-w', -5, 4.2, 'transit', ['lobby-w', 'hall-1-w']],
  ['pass-e', 5, 4.2, 'transit', ['lobby-e', 'hall-1-e']],
];

const hallSeeds: Seed[] = GROUND_ROOMS.flatMap((room): Seed[] => {
  const row = Number(room.code[2]);
  const tag = room.side === -1 ? 'w' : 'e';
  const other = room.side === -1 ? 'e' : 'w';
  const hall = `hall-${row}-${tag}`;
  // Row 2 flanks the central staircase (X in [-2.1, 2.1], Z in [-9.0, -2.5]), so no cross-link there.
  const links = row === 2 ? [`door-${room.code}`] : [`hall-${row}-${other}`, `door-${room.code}`];
  links.push(row === 1 ? `pass-${tag}` : `hall-${row - 1}-${tag}`);
  if (row < 3) links.push(`hall-${row + 1}-${tag}`);
  const laneX = row === 2 ? room.side * 3.4 : room.side * 2.8;
  return [
    [hall, laneX, room.door.z, 'transit', links],
    [`door-${room.code}`, room.side * 4.9, room.door.z - 1.2, 'room', [hall], room.door],
  ];
});

export const WAYPOINTS: ReadonlyMap<string, Waypoint> = new Map(
  [...SEEDS, ...hallSeeds].map(([id, x, z, role, links, lookAt]) => [id, { id, x, z, role, links, lookAt }]),
);

/** Breadth-first route; the result excludes the start node. Empty when unreachable. */
export function findRoute(from: string, to: string): Waypoint[] {
  const cameFrom = new Map<string, string | null>([[from, null]]);
  const queue = [from];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (id === to) break;
    for (const next of WAYPOINTS.get(id)?.links ?? []) {
      if (cameFrom.has(next)) continue;
      cameFrom.set(next, id);
      queue.push(next);
    }
  }
  if (!cameFrom.has(to)) return [];
  const route: Waypoint[] = [];
  for (let id: string | null = to; id && id !== from; id = cameFrom.get(id) ?? null) {
    const node = WAYPOINTS.get(id);
    if (node) route.unshift(node);
  }
  return route;
}

import { FIRST_FLOOR_ROOMS, GROUND_ROOMS, STAIRCASE, type Vec2 } from './hospital-layout';

export type WaypointRole = 'outside' | 'transit' | 'reception' | 'lounge' | 'room' | 'stair';

export interface Waypoint extends Vec2 {
  id: string;
  role: WaypointRole;
  floor: 0 | 1 | 2;
  /** Directed links. Entrance lanes are one-way: visitors enter on the east, leave on the west. */
  links: string[];
  /** Point visitors turn to face while they wait here. */
  lookAt?: Vec2;
}

type Seed = [id: string, x: number, z: number, role: WaypointRole, links: string[], lookAt?: Vec2, floor?: 0 | 1 | 2];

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
  // Central staircase connecting Ground Floor corridor to First Floor gallery (Y = 0 <-> FIRST_FLOOR_Y)
  ['stair-bot', 0, STAIRCASE.startZ + 0.55, 'stair', ['hall-1-w', 'hall-1-e', 'stair-mid'], undefined, 0],
  ['stair-mid', 0, (STAIRCASE.startZ + STAIRCASE.endZ) / 2, 'stair', ['stair-bot', 'stair-top'], undefined, 0],
  ['stair-top', 0, STAIRCASE.endZ - 0.55, 'stair', ['stair-mid', '1f-landing'], undefined, 1],
  ['1f-landing', 0, -10.8, 'transit', ['stair-top', '1f-hall-w', '1f-hall-e'], undefined, 1],
  ['1f-hall-w', -4.3, -10.8, 'transit', ['1f-landing', '1f-hall-301', '1f-lounge-w', '1f-stair2-bot'], undefined, 1],
  ['1f-hall-e', 4.3, -10.8, 'transit', ['1f-landing', '1f-hall-302', '1f-lounge-e', 'pharmacy-door'], undefined, 1],
  ['pharmacy-door', 6.5, -10.8, 'transit', ['1f-hall-e', 'pharmacy-s', 'pharmacy-n'], undefined, 1],
  ['pharmacy-s', 9.9, -9.65, 'transit', ['pharmacy-door', 'pharmacy-counter'], undefined, 1],
  ['pharmacy-n', 9.9, -11.95, 'transit', ['pharmacy-door', 'pharmacy-counter'], undefined, 1],
  ['pharmacy-counter', 11.45, -10.8, 'transit', ['pharmacy-n', 'pharmacy-s'], { x: 13.38, z: -10.8 }, 1],
  ['1f-lounge-w', -2.2, -12.35, 'lounge', ['1f-hall-w'], { x: -2.2, z: -8 }, 1],
  ['1f-lounge-e', 4.85, 0.25, 'lounge', ['1f-hall-e'], { x: 0, z: 0.25 }, 1],
  ['north-lounge', 0, -12.1, 'lounge', ['hall-3-w', 'hall-3-e'], { x: 0, z: -8.0 }, 0],
  // Second-floor staircase (shifted north/right) & wide left/south walkway straight to Pharmacy #2
  ['1f-stair2-bot', -6.1, -12.6, 'stair', ['1f-hall-w', '2f-stair-mid'], undefined, 1],
  ['2f-stair-mid', -9.75, -12.6, 'stair', ['1f-stair2-bot', '2f-stair-top'], undefined, 1],
  ['2f-stair-top', -13.5, -12.6, 'stair', ['2f-stair-mid', '2f-walk-w'], undefined, 2],
  ['2f-walk-w', -13.5, -9.8, 'transit', ['2f-stair-top', '2f-walk-e'], undefined, 2],
  ['2f-walk-e', -5.6, -9.8, 'transit', ['2f-walk-w', '2f-landing'], undefined, 2],
  ['2f-landing', -4.3, -10.8, 'transit', ['2f-walk-e', '2f-hall-e'], undefined, 2],
  ['2f-hall-e', 4.3, -10.8, 'transit', ['2f-landing', '2f-pharmacy-door'], undefined, 2],
  ['2f-pharmacy-door', 6.5, -10.8, 'transit', ['2f-hall-e', '2f-pharmacy-s', '2f-pharmacy-n'], undefined, 2],
  ['2f-pharmacy-s', 9.9, -9.65, 'transit', ['2f-pharmacy-door', '2f-pharmacy-counter'], undefined, 2],
  ['2f-pharmacy-n', 9.9, -11.95, 'transit', ['2f-pharmacy-door', '2f-pharmacy-counter'], undefined, 2],
  ['2f-pharmacy-counter', 11.45, -10.8, 'transit', ['2f-pharmacy-n', '2f-pharmacy-s'], { x: 13.38, z: -10.8 }, 2],
];

const hallSeeds: Seed[] = GROUND_ROOMS.flatMap((room): Seed[] => {
  const row = Number(room.code[2]);
  const tag = room.side === -1 ? 'w' : 'e';
  const other = room.side === -1 ? 'e' : 'w';
  const hall = `hall-${row}-${tag}`;
  // Row 1 connects to the bottom of the central staircase so visitors walk straight upstairs to 1F.
  const links =
    row === 2
      ? [`door-${room.code}`]
      : row === 1
      ? [`hall-${row}-${other}`, `door-${room.code}`, 'stair-bot']
      : [`hall-${row}-${other}`, `door-${room.code}`, 'north-lounge'];
  links.push(row === 1 ? `pass-${tag}` : `hall-${row - 1}-${tag}`);
  if (row < 3) links.push(`hall-${row + 1}-${tag}`);
  const laneX = row === 2 ? room.side * 3.4 : room.side * 2.8;
  return [
    [hall, laneX, room.door.z, 'transit', links, undefined, 0],
    [`door-${room.code}`, room.side * 4.9, room.door.z - 1.2, 'room', [hall], room.door, 0],
  ];
});

const firstFloorSeeds: Seed[] = FIRST_FLOOR_ROOMS.flatMap((room): Seed[] => {
  const tag = room.side === -1 ? 'w' : 'e';
  const hall = `1f-hall-${room.code}`;
  return [
    [hall, room.side * 4.3, room.door.z, 'transit', [`1f-hall-${tag}`, `door-${room.code}`], undefined, 1],
    [`door-${room.code}`, room.side * 4.9, room.door.z - 1.2, 'room', [hall], room.door, 1],
  ];
});

export const WAYPOINTS: ReadonlyMap<string, Waypoint> = new Map(
  [...SEEDS, ...hallSeeds, ...firstFloorSeeds].map(([id, x, z, role, links, lookAt, floor = 0]) => [
    id,
    { id, x, z, role, links, lookAt, floor },
  ]),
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

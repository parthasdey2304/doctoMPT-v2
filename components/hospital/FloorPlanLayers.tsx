import type { Ref } from 'react';
import type { RoomCode } from './doctors-config';
import { guideRoute } from './FloorGuidePath';
import {
  CORRIDOR, FIRST_FLOOR_ROOMS, FIRST_FLOOR_WALL_COLLIDERS, FURNITURE_COLLIDERS,
  GROUND_ROOMS, LOBBY, PLAZA, RECEPTION, ROOMS, STAIRCASE, STAIRWELL, WALL_COLLIDERS, type Rect,
} from './hospital-layout';

export const box = (r: Rect) => ({ x: r.minX, y: r.minZ, width: r.maxX - r.minX, height: r.maxZ - r.minZ });

export interface PlanTheme {
  plaza: string;
  floor: string;
  wall: string;
  wood: string;
  glass: string;
  furniture: string;
  roomOpacity: number;
  /** Outline that lifts the route and player off the plan. */
  casing: string;
  player: string;
}

export const DARK_PLAN: PlanTheme = {
  plaza: '#1e293b', floor: '#334155', wall: '#cbd5e1', wood: '#d6a66f', glass: '#67e8f9', furniture: '#64748b',
  roomOpacity: 0.45, casing: '#ffffff', player: '#2dd4bf',
};

export const LIGHT_PLAN: PlanTheme = {
  plaza: '#e2e8f0', floor: '#ffffff', wall: '#475569', wood: '#b98a5a', glass: '#38bdf8', furniture: '#cbd5e1',
  roomOpacity: 0.14, casing: '#ffffff', player: '#0f766e',
};

/** Floors, room zones, furniture and walls in world meters: SVG x is world X, SVG y is world Z, north is up. */
export function PlanBase({ theme, activeRoom, floor = 0 }: { theme: PlanTheme; activeRoom: string | null; floor?: 0 | 1 }) {
  if (floor === 1) {
    return (
      <>
        {/* Subtle dimmed lobby outline below the first-floor balcony */}
        <rect {...box({ ...LOBBY, minZ: 2.8 })} fill={theme.plaza} fillOpacity={0.5} />
        <rect {...box({ ...CORRIDOR, minX: -6.5, maxX: 6.5, maxZ: 2.8 })} fill={theme.floor} />
        {/* Stairwell opening with clean step lines and down arrow */}
        <rect {...box(STAIRWELL)} fill={theme.plaza} stroke="#14b8a6" strokeWidth={0.3} />
        {Array.from({ length: 7 }, (_, i) => {
          const z = STAIRCASE.endZ + ((i + 1) * (STAIRCASE.startZ - STAIRCASE.endZ)) / 8;
          return <line key={i} x1={STAIRCASE.minX} y1={z} x2={STAIRCASE.maxX} y2={z} stroke={theme.wall} strokeOpacity={0.45} strokeWidth={0.18} />;
        })}
        <text
          x={0} y={(STAIRCASE.startZ + STAIRCASE.endZ) / 2}
          fontSize={1.85} fontWeight={800} textAnchor="middle" dominantBaseline="central"
          fill="#2dd4bf"
        >
          ↓ G
        </text>
        {FIRST_FLOOR_ROOMS.map((room) => (
          <g key={room.code}>
            <rect {...box(room.bounds)} fill={theme.floor} />
            <rect
              {...box(room.bounds)}
              fill={room.doctor.accent}
              fillOpacity={activeRoom === room.code ? theme.roomOpacity * 1.8 : theme.roomOpacity}
            />
          </g>
        ))}
        {FIRST_FLOOR_WALL_COLLIDERS.map((c) => (
          c.kind === 'wall' || c.kind === 'wood' || c.kind === 'glass'
            ? <rect key={c.id} {...box(c)} fill={theme[c.kind]} />
            : null
        ))}
      </>
    );
  }

  return (
    <>
      <rect {...box(PLAZA)} fill={theme.plaza} />
      <rect {...box({ ...LOBBY, minZ: 2.8 })} fill={theme.floor} />
      <rect {...box({ ...CORRIDOR, minX: -6.5, maxX: 6.5, maxZ: 2.8 })} fill={theme.floor} />
      {/* Central staircase leading up to First Floor */}
      <rect {...box(STAIRWELL)} fill={theme.plaza} stroke="#14b8a6" strokeWidth={0.3} />
      {Array.from({ length: 7 }, (_, i) => {
        const z = STAIRCASE.endZ + ((i + 1) * (STAIRCASE.startZ - STAIRCASE.endZ)) / 8;
        return <line key={i} x1={STAIRCASE.minX} y1={z} x2={STAIRCASE.maxX} y2={z} stroke={theme.wall} strokeOpacity={0.55} strokeWidth={0.18} />;
      })}
      <text
        x={0} y={(STAIRCASE.startZ + STAIRCASE.endZ) / 2}
        fontSize={1.75} fontWeight={800} textAnchor="middle" dominantBaseline="central"
        fill="#2dd4bf"
      >
        1F ↑
      </text>
      {GROUND_ROOMS.map((room) => (
        <g key={room.code}>
          <rect {...box(room.bounds)} fill={theme.floor} />
          <rect
            {...box(room.bounds)}
            fill={room.doctor.accent}
            fillOpacity={activeRoom === room.code ? theme.roomOpacity * 1.8 : theme.roomOpacity}
          />
        </g>
      ))}
      {/* Consultation room furniture is left out so the room labels stay readable. */}
      {FURNITURE_COLLIDERS.filter((c) => !/^\d/.test(c.id)).map((c) => (
        <rect key={c.id} {...box(c)} rx={0.2} fill={c.id.startsWith('reception') ? '#0d9488' : theme.furniture} />
      ))}
      {WALL_COLLIDERS.map((c) => (
        c.kind === 'wall' || c.kind === 'wood' || c.kind === 'glass'
          ? <rect key={c.id} {...box(c)} fill={theme[c.kind]} />
          : null
      ))}
    </>
  );
}

/** Waypoint route polyline & beacon on the active floor (routes to the stairs when target is on another floor). */
export function PlanRoute({ waypoint, theme, width, floor = 0 }: { waypoint: RoomCode | null; theme: PlanTheme; width: number; floor?: 0 | 1 }) {
  const room = ROOMS.find(({ code }) => code === waypoint);
  if (!room) return null;
  if (room.floor !== floor) {
    const stairTarget = floor === 0 ? { x: 0, z: STAIRCASE.startZ } : { x: 0, z: STAIRCASE.endZ };
    const stairPath =
      floor === 0
        ? [
            { x: RECEPTION.center.x, z: RECEPTION.center.z + 1.8 },
            { x: 4.2, z: RECEPTION.center.z + 1.8 },
            { x: 4.2, z: 2.2 },
            { x: 0, z: 2.2 },
            stairTarget,
          ]
        : [
            { x: room.side * 4.3, z: -10.6 },
            { x: 0, z: -10.6 },
            stairTarget,
          ];
    const stairLine = {
      points: stairPath.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`).join(' '),
      fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round',
    } as const;
    return (
      <g>
        {stairPath.length > 1 && (
          <>
            <polyline {...stairLine} stroke="#713f12" strokeWidth={width * 2.0} />
            <polyline {...stairLine} stroke="#facc15" strokeWidth={width * 1.15} />
          </>
        )}
        <circle
          cx={stairTarget.x} cy={stairTarget.z} r={width * 3.4} fill="none" stroke="#facc15" strokeWidth={width * 0.75}
          className="origin-center animate-ping [transform-box:fill-box] motion-reduce:animate-none"
        />
        <circle
          cx={stairTarget.x} cy={stairTarget.z} r={width * 1.6} fill="#facc15"
          stroke={theme.casing} strokeWidth={width * 0.45}
        />
      </g>
    );
  }
  const route = room.floor === 0
    ? guideRoute(room)
    : [{ x: 0, z: STAIRCASE.endZ }, { x: 0, z: -10.6 }, { x: room.side * 4.3, z: -10.6 }, { x: room.side * 4.3, z: room.door.z }, room.door];
  const end = route[route.length - 1];
  const line = {
    points: route.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`).join(' '),
    fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round',
  } as const;
  return (
    <g>
      <polyline {...line} stroke="#713f12" strokeWidth={width * 2.0} />
      <polyline {...line} stroke="#facc15" strokeWidth={width * 1.15} />
      <circle
        cx={end.x} cy={end.z} r={width * 3.2} fill="none" stroke="#facc15" strokeWidth={width * 0.75}
        className="origin-center animate-ping [transform-box:fill-box] motion-reduce:animate-none"
      />
      <circle
        cx={end.x} cy={end.z} r={width * 1.5} fill="#facc15"
        stroke={theme.casing} strokeWidth={width * 0.5}
      />
    </g>
  );
}

/** Position dot with a view cone. The engine sets the outer group's transform every frame. */
export function PlanPlayer({ theme, ref, scale = 1 }: { theme: PlanTheme; ref: Ref<SVGGElement>; scale?: number }) {
  return (
    <g ref={ref}>
      <g transform={`scale(${scale})`}>
        <path d="M0 0 L-2.6 -4.2 A4.94 4.94 0 0 1 2.6 -4.2 Z" fill={theme.player} fillOpacity={0.4} />
        <circle r={0.95} fill={theme.player} stroke="#ffffff" strokeWidth={0.35} />
      </g>
    </g>
  );
}

export function ReceptionMarker({ radius }: { radius: number }) {
  const { x, z } = RECEPTION.center;
  return (
    <g>
      <circle cx={x} cy={z} r={radius} fill="#0d9488" stroke="#ffffff" strokeWidth={radius * 0.16} />
      <text
        x={x} y={z} fontSize={radius * 1.25} fontWeight={700} textAnchor="middle" dominantBaseline="central"
        fill="#ffffff"
      >
        R
      </text>
    </g>
  );
}

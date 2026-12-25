import type { Ref } from 'react';
import type { RoomCode } from './doctors-config';
import { guideRoute } from './FloorGuidePath';
import {
  CORRIDOR, FURNITURE_COLLIDERS, LOBBY, PLAZA, RECEPTION, ROOMS, WALL_COLLIDERS, type Rect,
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
export function PlanBase({ theme, activeRoom }: { theme: PlanTheme; activeRoom: string | null }) {
  return (
    <>
      <rect {...box(PLAZA)} fill={theme.plaza} />
      <rect {...box({ ...LOBBY, minZ: 2.8 })} fill={theme.floor} />
      <rect {...box({ ...CORRIDOR, minX: -6.5, maxX: 6.5, maxZ: 2.8 })} fill={theme.floor} />
      {ROOMS.map((room) => (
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

/** The same polyline the 3D floor path follows, ending in a pulsing beacon. */
export function PlanRoute({ waypoint, theme, width }: { waypoint: RoomCode | null; theme: PlanTheme; width: number }) {
  const room = ROOMS.find(({ code }) => code === waypoint);
  if (!room) return null;
  const route = guideRoute(room);
  const end = route[route.length - 1];
  const line = {
    points: route.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`).join(' '),
    fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round',
  } as const;
  return (
    <g>
      <polyline {...line} stroke={theme.casing} strokeWidth={width * 1.8} />
      <polyline {...line} stroke={room.doctor.accent} strokeWidth={width} />
      <circle
        cx={end.x} cy={end.z} r={width * 3.2} fill="none" stroke={room.doctor.accent} strokeWidth={width * 0.7}
        className="origin-center animate-ping [transform-box:fill-box] motion-reduce:animate-none"
      />
      <circle
        cx={end.x} cy={end.z} r={width * 1.5} fill={room.doctor.accent}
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

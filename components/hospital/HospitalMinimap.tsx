'use client';

import { memo, type Ref } from 'react';
import type { RoomCode } from './doctors-config';
import { DARK_PLAN, PlanBase, PlanPlayer, PlanRoute, ReceptionMarker } from './FloorPlanLayers';
import { ROOMS, type TriggerZone, type Vec2 } from './hospital-layout';

/** Circle in world meters that takes in the whole building and the plaza start point. */
const RADAR = { x: 0, z: 3, radius: 23.6 };
const EDGE = RADAR.radius - 2.2;

/** Keeps the player marker on the dial when they wander into the far corners of the plaza. */
export function clampToRadar({ x, z }: Vec2): Vec2 {
  const dx = x - RADAR.x;
  const dz = z - RADAR.z;
  const scale = Math.min(1, EDGE / (Math.hypot(dx, dz) || 1));
  return { x: RADAR.x + dx * scale, z: RADAR.z + dz * scale };
}

interface HospitalMinimapProps {
  zone: TriggerZone | null;
  waypoint: RoomCode | null;
  /** The engine moves these markers directly each frame, so React never re-renders for motion. */
  playerRef: Ref<SVGGElement>;
  visitorsRef: Ref<SVGGElement>;
  visitorCount: number;
  onExpand: () => void;
}

export const HospitalMinimap = memo(function HospitalMinimap({
  zone, waypoint, playerRef, visitorsRef, visitorCount, onExpand,
}: HospitalMinimapProps) {
  const { x, z, radius } = RADAR;
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-label={`Open floor plan. You are in ${zone?.label ?? 'the hospital'}.`}
      title="Open floor plan"
      className="pointer-events-auto block size-28 shrink-0 cursor-pointer overflow-hidden rounded-full bg-slate-950/75 shadow-lg ring-2 ring-teal-400/60 backdrop-blur-md transition-shadow duration-200 hover:ring-4 hover:ring-teal-300 focus-visible:ring-4 focus-visible:ring-teal-300 focus-visible:outline-none lg:size-44"
    >
      <svg viewBox={`${x - radius} ${z - radius} ${radius * 2} ${radius * 2}`} className="block size-full" aria-hidden>
        <PlanBase theme={DARK_PLAN} activeRoom={zone?.id ?? null} />
        <PlanRoute waypoint={waypoint} theme={DARK_PLAN} width={0.65} />
        {ROOMS.map(({ code, center, side, doctor }) => (
          <g key={code} transform={`translate(${center.x + side * 0.8} ${center.z})`}>
            <rect
              x={-2.6} y={-1.6} width={5.2} height={3.2} rx={1.6}
              fill={doctor.accent} stroke="#ffffff" strokeWidth={waypoint === code ? 0.5 : 0.2}
            />
            <text fontSize={2.3} fontWeight={700} textAnchor="middle" dominantBaseline="central" fill="#ffffff">
              {code}
            </text>
          </g>
        ))}
        <ReceptionMarker radius={1.5} />
        <g ref={visitorsRef}>
          {Array.from({ length: visitorCount }, (_, i) => (
            <circle key={i} r={0.4} fill="#e2e8f0" fillOpacity={0.7} />
          ))}
        </g>
        <PlanPlayer theme={DARK_PLAN} ref={playerRef} scale={1.25} />
        <circle
          cx={x} cy={z} r={radius - 0.9} fill="none" stroke="#2dd4bf" strokeOpacity={0.55}
          strokeWidth={0.7} strokeDasharray="0.25 2.2"
        />
      </svg>
    </button>
  );
});

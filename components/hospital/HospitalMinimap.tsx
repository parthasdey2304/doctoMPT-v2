'use client';

import { memo, useEffect, type Ref } from 'react';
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
  expanded: boolean;
  /** The engine moves these markers directly each frame, so React never re-renders for motion. */
  playerRef: Ref<SVGGElement>;
  visitorsRef: Ref<SVGGElement>;
  visitorCount: number;
  onToggleExpand: () => void;
  onCollapse: () => void;
}

export const HospitalMinimap = memo(function HospitalMinimap({
  zone, waypoint, expanded, playerRef, visitorsRef, visitorCount, onToggleExpand, onCollapse,
}: HospitalMinimapProps) {
  const { x, z, radius } = RADAR;

  useEffect(() => {
    if (!expanded) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCollapse();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded, onCollapse]);

  const mapSvg = (
    <svg viewBox={`${x - radius} ${z - radius} ${radius * 2} ${radius * 2}`} className="block size-full" aria-hidden>
      <PlanBase theme={DARK_PLAN} activeRoom={zone?.id ?? null} />
      <PlanRoute waypoint={waypoint} theme={DARK_PLAN} width={expanded ? 0.55 : 0.65} />
      {ROOMS.map(({ code, center, side, doctor }) => (
        <g key={code} transform={`translate(${center.x + side * 0.8} ${center.z})`}>
          <rect
            x={expanded ? -3.2 : -2.6}
            y={expanded ? -2.3 : -1.6}
            width={expanded ? 6.4 : 5.2}
            height={expanded ? 4.6 : 3.2}
            rx={expanded ? 1.8 : 1.6}
            fill={doctor.accent}
            stroke="#ffffff"
            strokeWidth={waypoint === code ? 0.5 : 0.2}
          />
          <text
            y={expanded ? -0.6 : 0}
            fontSize={expanded ? 2.1 : 2.3}
            fontWeight={700}
            textAnchor="middle"
            dominantBaseline="central"
            fill="#ffffff"
          >
            {code}
          </text>
          {expanded && (
            <text
              y={1.15}
              fontSize={1.08}
              fontWeight={600}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#ffffff"
              fillOpacity={0.95}
            >
              {doctor.department.slice(0, 7)}
            </text>
          )}
        </g>
      ))}
      <ReceptionMarker radius={1.5} />
      <g ref={visitorsRef}>
        {Array.from({ length: visitorCount }, (_, i) => (
          <circle key={i} r={expanded ? 0.45 : 0.4} fill="#e2e8f0" fillOpacity={0.75} />
        ))}
      </g>
      <PlanPlayer theme={DARK_PLAN} ref={playerRef} scale={expanded ? 1.1 : 1.25} />
      <circle
        cx={x} cy={z} r={radius - 0.9} fill="none" stroke="#2dd4bf" strokeOpacity={0.55}
        strokeWidth={0.7} strokeDasharray="0.25 2.2"
      />
    </svg>
  );

  if (expanded) {
    return (
      <>
        {/* Keep layout slot stable so the top-center pill does not jump */}
        <div className="size-24 shrink-0 sm:size-28 lg:size-36" aria-hidden />
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
          onClick={onCollapse}
          role="dialog"
          aria-modal="true"
          aria-label="Expanded circular hospital map"
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onToggleExpand();
            }}
            aria-label="Shrink map circle"
            title="Tap to shrink map"
            className="block size-[min(82vw,340px)] shrink-0 cursor-pointer overflow-hidden rounded-full bg-slate-950/90 shadow-2xl ring-4 ring-teal-400/75 backdrop-blur-md transition-all duration-200 hover:ring-teal-300 focus-visible:ring-4 focus-visible:ring-teal-300 focus-visible:outline-none sm:size-[min(70vw,420px)] lg:size-[480px]"
          >
            {mapSvg}
          </button>
        </div>
      </>
    );
  }

  return (
    <button
      type="button"
      onClick={onToggleExpand}
      aria-label={`Expand map circle. You are in ${zone?.label ?? 'the hospital'}.`}
      title="Tap to enlarge map"
      className="pointer-events-auto block size-24 shrink-0 cursor-pointer overflow-hidden rounded-full bg-slate-950/75 shadow-lg ring-2 ring-teal-400/60 backdrop-blur-md transition-all duration-200 hover:ring-4 hover:ring-teal-300 focus-visible:ring-4 focus-visible:ring-teal-300 focus-visible:outline-none sm:size-28 lg:size-36"
    >
      {mapSvg}
    </button>
  );
});

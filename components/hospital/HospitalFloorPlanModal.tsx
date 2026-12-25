'use client';

import { Navigation, X } from 'lucide-react';
import type { Ref } from 'react';
import { HOSPITAL_DOCTORS, type RoomCode } from './doctors-config';
import { LIGHT_PLAN, PlanBase, PlanPlayer, PlanRoute } from './FloorPlanLayers';
import { HospitalDialog } from './HospitalDialog';
import { RECEPTION, ROOMS, type TriggerZone } from './hospital-layout';

const VIEW = '-16.8 -15 33.6 43.4';

interface HospitalFloorPlanModalProps {
  zone: TriggerZone | null;
  waypoint: RoomCode | null;
  playerRef: Ref<SVGGElement>;
  onSetWaypoint: (room: RoomCode | null) => void;
  onClose: () => void;
}

function FloorPlan({ zone, waypoint, playerRef }: Pick<HospitalFloorPlanModalProps, 'zone' | 'waypoint' | 'playerRef'>) {
  return (
    <svg
      viewBox={VIEW}
      className="mx-auto block max-h-[52dvh] w-full lg:max-h-[74dvh]"
      role="img"
      aria-label={`Hospital floor plan, north at the top. You are in ${zone?.label ?? 'the hospital'}.`}
    >
      <PlanBase theme={LIGHT_PLAN} activeRoom={zone?.id ?? null} />
      <PlanRoute waypoint={waypoint} theme={LIGHT_PLAN} width={0.4} />
      <g textAnchor="middle" fontWeight={600} fill="#475569">
        {ROOMS.map(({ code, center, side, doctor }) => (
          // Set back from the doorway, where the route ends in its beacon.
          <g key={code} transform={`translate(${center.x + side * 0.8} ${center.z})`}>
            <text y={-0.75} fontSize={1.25} fontWeight={700} fill={doctor.accent}>{code}</text>
            <text y={0.4} fontSize={0.7} fill="#0f172a">{doctor.department}</text>
            <text y={1.4} fontSize={0.65} fontWeight={500}>{doctor.name}</text>
          </g>
        ))}
        <text x={RECEPTION.center.x} y={RECEPTION.center.z + 0.25} fontSize={0.72} fill="#ffffff">Reception</text>
        <text x={RECEPTION.center.x} y={10.3} fontSize={0.7}>Check in here</text>
        <text y={-12.6} fontSize={0.75}>Specialist corridor</text>
        <text x={-7.6} y={6.2} fontSize={0.75}>Main lobby</text>
        <text y={17} fontSize={0.85}>Main entrance</text>
      </g>
      <PlanPlayer theme={LIGHT_PLAN} ref={playerRef} scale={0.8} />
    </svg>
  );
}

/** Full labelled plan with a directory of doctors, each of whom can be set as the walking destination. */
export function HospitalFloorPlanModal({
  zone, waypoint, playerRef, onSetWaypoint, onClose,
}: HospitalFloorPlanModalProps) {
  return (
    <HospitalDialog labelledBy="floor-plan-title" onClose={onClose} className="lg:max-w-6xl">
      <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[1fr_23rem]">
        <div className="min-w-0">
          <h2 id="floor-plan-title" className="pr-12 text-xl font-semibold">Floor plan</h2>
          <p className="mt-0.5 mb-3 text-sm text-slate-600">
            You are here: <b className="font-semibold text-slate-900">{zone?.label ?? 'DoctoMPT Medical Center'}</b>
          </p>
          <FloorPlan zone={zone} waypoint={waypoint} playerRef={playerRef} />
        </div>

        <div className="flex flex-col lg:pt-12">
          <ul className="divide-y divide-slate-200">
            {HOSPITAL_DOCTORS.map((doctor) => {
              const active = waypoint === doctor.roomCode;
              return (
                <li key={doctor.id} className="flex items-center gap-3 py-3">
                  <span
                    className="grid size-11 shrink-0 place-items-center rounded-lg text-sm font-bold text-white"
                    style={{ backgroundColor: doctor.accent }}
                  >
                    {doctor.roomCode}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{doctor.name}</p>
                    <p className="text-xs text-slate-600">{doctor.specialty}</p>
                    <p className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700 capitalize">
                      {doctor.gender}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-label={`Set waypoint and guide me to ${doctor.name}, Room ${doctor.roomCode}`}
                    onClick={() => onSetWaypoint(doctor.roomCode)}
                    className={`flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                      active ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                    }`}
                  >
                    <Navigation className="size-4" aria-hidden />
                    {active ? 'Guiding' : 'Guide Me'}
                  </button>
                </li>
              );
            })}
          </ul>
          {waypoint && (
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 flex-1 cursor-pointer rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              >
                Start walking
              </button>
              <button
                type="button"
                onClick={() => onSetWaypoint(null)}
                className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-teal-700"
              >
                <X className="size-4" aria-hidden />
                Clear Waypoint
              </button>
            </div>
          )}
        </div>
      </div>
    </HospitalDialog>
  );
}

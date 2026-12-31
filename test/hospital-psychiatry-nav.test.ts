import { describe, expect, test } from 'bun:test';
import { computeNavGuidance } from '../components/hospital/FloorGuidePath';
import { HOSPITAL_DOCTORS } from '../components/hospital/doctors-config';
import { FIRST_FLOOR_ROOMS, ROOMS } from '../components/hospital/hospital-layout';
import { triage } from '../components/hospital/triage';

describe('Hospital First-Floor Psychiatry (Room 303) & Yellow Arrow Navigation', () => {
  test('registers Dr. Riya Sen (female Psychiatrist) in Room 303 beside Room 301 Nutrition on 1F', () => {
    const psychDoc = HOSPITAL_DOCTORS.find((d) => d.roomCode === '303');
    expect(psychDoc).toBeDefined();
    expect(psychDoc?.name).toBe('Dr. Riya Sen');
    expect(psychDoc?.gender).toBe('female');
    expect(psychDoc?.department).toBe('Psychiatry');
    expect(psychDoc?.specialty).toBe('Psychiatrist');
    expect(psychDoc?.floor).toBe(1);

    const room301 = FIRST_FLOOR_ROOMS.find((r) => r.code === '301');
    const room303 = FIRST_FLOOR_ROOMS.find((r) => r.code === '303');
    expect(room301).toBeDefined();
    expect(room303).toBeDefined();
    // Both on west wing (side === -1) separated by an 0.8m partition wall with zero overlap
    expect(room303?.side).toBe(-1);
    expect(room301?.side).toBe(-1);
    expect(room303!.bounds.minZ).toBeGreaterThan(room301!.bounds.maxZ);
    expect(room303!.bounds.minZ - room301!.bounds.maxZ).toBeCloseTo(0.8, 3);
  });

  test('routes mental health queries to Room 303 and keeps nutrition in Room 301', () => {
    expect(triage('I feel severe anxiety and panic attacks lately', '26').roomCode).toBe('303');
    expect(triage('Looking for a psychiatrist for insomnia and depression', '34').roomCode).toBe('303');
    expect(triage('Need a weight loss diet and meal plan', '28').roomCode).toBe('301');
  });

  test('computeNavGuidance steers around Reception toward stairs for 1F Room 303', () => {
    const room303 = ROOMS.find((r) => r.code === '303')!;
    const nav = computeNavGuidance({ x: 0, z: 9.5 }, 0, 0, room303);
    // Should aim toward a side lane (around the desk), not straight through Reception desk at x=0
    expect(Math.abs(nav.aim.x)).toBeGreaterThan(1.0);
    expect(nav.label).toContain('Stairs ↑ 1F');
    expect(nav.distance).toBeGreaterThan(10);
  });

  test('computeNavGuidance pins lateral offset cleanly to track edge when target is behind player', () => {
    const room303 = ROOMS.find((r) => r.code === '303')!;
    // Player standing in 1F gallery at (0, -10.6) facing south (yaw = PI) while doorway is to the west/south
    const navAhead = computeNavGuidance({ x: -4.3, z: 0.4 }, 1, Math.PI / 2, room303);
    expect(navAhead.label).toContain('Straight');
    expect(Math.abs(navAhead.lateral)).toBeLessThan(0.35);

    // Facing straight away east (yaw = -PI/2) -> target is directly behind -> pins to edge (|lateral| === 1)
    const navBehind = computeNavGuidance({ x: -4.3, z: 0.4 }, 1, -Math.PI / 2, room303);
    expect(Math.abs(navBehind.lateral)).toBe(1);
    expect(navBehind.label).toContain('Turn around');

    // Standing right at the doorway -> Arrived
    const navArrived = computeNavGuidance(
      { x: room303.door.x + 0.6, z: room303.door.z },
      1,
      Math.PI / 2,
      room303,
    );
    expect(navArrived.label).toBe('Arrived');
  });
});

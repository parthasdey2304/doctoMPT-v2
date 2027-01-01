/** Tab-local development navigation only. Never serialize an intake, chat, or recording. */
export interface HospitalView {
  x: number;
  z: number;
  floor: 0 | 1 | 2;
  stairs?: 1 | 2;
  yaw: number;
  pitch: number;
  seat?: string;
  avatar: 'male' | 'female';
  checkedIn: boolean;
  examOutfit?: boolean;
}

const key = 'doctompt:dev:hospital-view:v1';

export function readHospitalView(): HospitalView | null {
  if (process.env.NODE_ENV !== 'development') return null;
  if (window.location.hash === '#mirror') {
    // A one-time preview shortcut. Subsequent edits keep the current viewpoint.
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    return { x: -11.27, z: -9.28, floor: 0, yaw: Math.PI, pitch: -0.09, avatar: 'female', checkedIn: false };
  }
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (!data || ![data.x, data.z, data.yaw, data.pitch].every(Number.isFinite) ||
        Math.abs(data.x) > 16 || data.z < -14.3 || data.z > 28.4 ||
        ![0, 1, 2].includes(data.floor) || !['female', 'male'].includes(data.avatar)) return null;
    return data;
  } catch {
    return null;
  }
}

export function saveHospitalView(view: HospitalView) {
  if (process.env.NODE_ENV !== 'development') return;
  try {
    if (window.location.pathname === '/hospital') sessionStorage.setItem(key, JSON.stringify(view));
    else sessionStorage.removeItem(key);
  } catch {
    // Browsers that block session storage can still run the scene.
  }
}

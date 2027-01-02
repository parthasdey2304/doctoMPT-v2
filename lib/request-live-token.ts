import { AUTH_EVENT_NAME } from '@/hooks/useAuthSession';

let pendingLocalSignIn: Promise<boolean> | undefined;

function signInLocalPatient(): Promise<boolean> {
  pendingLocalSignIn ??= (async () => {
    const session = await fetch('/api/auth/session', { cache: 'no-store' });
    if (session.ok && (await session.json()).authenticated) return true;

    const login = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'patient' }),
    });
    if (!login.ok || !(await login.json()).authenticated) return false;

    window.dispatchEvent(new Event(AUTH_EVENT_NAME));
    return true;
  })().finally(() => {
    pendingLocalSignIn = undefined;
  });
  return pendingLocalSignIn;
}

export async function requestLiveToken(headers: Record<string, string>): Promise<Response> {
  const request = () => fetch('/api/live-token', { method: 'POST', headers });
  const response = await request();

  if (
    response.status === 401 &&
    process.env.NODE_ENV === 'development' &&
    process.env.NEXT_PUBLIC_LOCAL_DEMO_VOICE === 'true' &&
    typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) &&
    (await signInLocalPatient())
  ) {
    return request();
  }

  return response;
}

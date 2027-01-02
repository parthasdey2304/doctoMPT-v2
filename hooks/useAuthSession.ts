'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Role } from '@/lib/schemas/clinical-core';

export interface ClientAuthUser {
  userId: string;
  role: Role;
  patientId?: string;
  doctorId?: string;
  regNo?: string;
  tenantId: string;
  displayName?: string;
}

export interface DemoSignInOptions {
  role: Role;
  userId?: string;
  patientId?: string;
  doctorId?: string;
  regNo?: string;
  displayName?: string;
}

export const AUTH_EVENT_NAME = 'doctompt:auth-changed';

export function useAuthSession() {
  const [user, setUser] = useState<ClientAuthUser | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const res = await fetch('/api/auth/session', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.authenticated && data?.user) {
        setUser(data.user as ClientAuthUser);
        setAuthenticated(true);
      } else {
        setUser(null);
        setAuthenticated(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check session');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const handleSync = () => {
      void refresh();
    };
    window.addEventListener(AUTH_EVENT_NAME, handleSync);
    return () => window.removeEventListener(AUTH_EVENT_NAME, handleSync);
  }, [refresh]);

  const signInDemo = useCallback(
    async (options: DemoSignInOptions): Promise<ClientAuthUser | null> => {
      setError(null);
      setLoading(true);
      try {
        const res = await fetch('/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || 'Sign-in failed');
        }
        if (data?.authenticated && data?.user) {
          setUser(data.user as ClientAuthUser);
          setAuthenticated(true);
          window.dispatchEvent(new CustomEvent(AUTH_EVENT_NAME));
          return data.user as ClientAuthUser;
        }
        return null;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sign-in failed';
        setError(message);
        return null;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const signOut = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      await fetch('/api/auth/session', { method: 'DELETE' });
      setUser(null);
      setAuthenticated(false);
      window.dispatchEvent(new CustomEvent(AUTH_EVENT_NAME));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-out failed');
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    user,
    authenticated,
    loading,
    error,
    refresh,
    signInDemo,
    signOut,
  };
}

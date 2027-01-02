import { createHmac, timingSafeEqual } from 'crypto';
import { cookies, headers } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import type { Role } from '@/lib/schemas/clinical-core';

export type { Role };

export const SESSION_COOKIE_NAME = 'doctompt_session';

const DEV_TEST_FALLBACK_SECRET = 'doctompt-dev-test-jwt-secret-do-not-use-in-prod';

export interface AuthContext {
  userId: string;
  role: Role;
  patientId?: string;
  doctorId?: string;
  regNo?: string;
  tenantId: string;
  displayName?: string;
}

export class AuthError extends Error {
  readonly status: 401 | 403;
  readonly code: 'UNAUTHORIZED' | 'FORBIDDEN';

  constructor(message: string, status: 401 | 403 = 401) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN';
  }
}

export function getAuthJwtSecret(): string {
  const configured =
    process.env.AUTH_JWT_SECRET?.trim() || process.env.JWT_SECRET?.trim();
  if (configured) {
    return configured;
  }

  if (
    process.env.NODE_ENV === 'production' &&
    process.env.APP_ENV === 'production'
  ) {
    throw new Error(
      'AUTH_JWT_SECRET must be set when NODE_ENV=production and APP_ENV=production'
    );
  }

  return DEV_TEST_FALLBACK_SECRET;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const padLength = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLength);
  return Buffer.from(padded, 'base64');
}

export function signAuthToken(
  context: AuthContext,
  options: { expiresInSeconds?: number } = {}
): string {
  const secret = getAuthJwtSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + (options.expiresInSeconds ?? 60 * 60 * 8);

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadObj: Record<string, unknown> = {
    sub: context.userId,
    userId: context.userId,
    role: context.role,
    tenantId: context.tenantId || 'default',
    iat: nowSec,
    exp,
  };
  if (context.patientId) payloadObj.patientId = context.patientId;
  if (context.doctorId) payloadObj.doctorId = context.doctorId;
  if (context.regNo) payloadObj.regNo = context.regNo;
  if (context.displayName) payloadObj.displayName = context.displayName;

  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const signingInput = `${header}.${payload}`;
  const signature = base64UrlEncode(
    createHmac('sha256', secret).update(signingInput).digest()
  );

  return `${signingInput}.${signature}`;
}

export function verifyAuthToken(token: string): AuthContext {
  if (!token || typeof token !== 'string') {
    throw new AuthError('Missing authentication token', 401);
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new AuthError('Malformed authentication token', 401);
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const secret = getAuthJwtSecret();
  const expectedSig = base64UrlEncode(
    createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`).digest()
  );

  const actualBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    throw new AuthError('Invalid authentication signature', 401);
  }

  let claims: Record<string, unknown>;
  try {
    const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
      alg?: string;
    };
    if (header.alg !== 'HS256') {
      throw new AuthError('Unsupported token algorithm', 401);
    }
    claims = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new AuthError('Corrupted authentication token payload', 401);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
    throw new AuthError('Authentication token expired', 401);
  }

  const userId =
    typeof claims.userId === 'string'
      ? claims.userId
      : typeof claims.sub === 'string'
      ? claims.sub
      : '';
  const role = claims.role as Role;

  if (!userId || !['patient', 'doctor', 'admin'].includes(role)) {
    throw new AuthError('Invalid authentication claims', 401);
  }

  const tenantId =
    typeof claims.tenantId === 'string' && claims.tenantId.trim()
      ? claims.tenantId.trim()
      : 'default';

  const patientId =
    typeof claims.patientId === 'string' && claims.patientId.trim()
      ? claims.patientId.trim()
      : role === 'patient'
      ? userId
      : undefined;

  return {
    userId,
    role,
    patientId,
    doctorId: typeof claims.doctorId === 'string' ? claims.doctorId : undefined,
    regNo: typeof claims.regNo === 'string' ? claims.regNo : undefined,
    tenantId,
    displayName:
      typeof claims.displayName === 'string' ? claims.displayName : undefined,
  };
}

export function extractTokenFromRequest(
  request: NextRequest | Request,
  cookieToken?: string | null
): string | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const actorHeader = request.headers.get('x-actor-token')?.trim();
  if (actorHeader) return actorHeader;

  if ('cookies' in request && typeof request.cookies?.get === 'function') {
    const reqCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (reqCookie) return reqCookie;
  }

  const cookieHeader = request.headers.get('cookie');
  if (cookieHeader) {
    for (const part of cookieHeader.split(';')) {
      const [rawKey, ...rest] = part.trim().split('=');
      if (rawKey === SESSION_COOKIE_NAME) {
        const val = decodeURIComponent(rest.join('='));
        if (val) return val;
      }
    }
  }

  if (cookieToken) return cookieToken;
  return null;
}

export function requireAuth(
  request: NextRequest | Request,
  options: { allowedRoles?: Role[]; cookieToken?: string | null } = {}
): AuthContext {
  const token = extractTokenFromRequest(request, options.cookieToken);
  if (!token) {
    throw new AuthError('Authentication required', 401);
  }

  const auth = verifyAuthToken(token);
  if (
    options.allowedRoles &&
    options.allowedRoles.length > 0 &&
    !options.allowedRoles.includes(auth.role)
  ) {
    throw new AuthError(
      `Access denied: requires role ${options.allowedRoles.join(' or ')}`,
      403
    );
  }

  return auth;
}

export function assertPatientOwnership(
  auth: AuthContext,
  patientId: string | null | undefined
): string {
  if (auth.role === 'doctor' || auth.role === 'admin') {
    return (patientId || auth.patientId || auth.userId).trim();
  }

  const ownerPatientId = (auth.patientId || auth.userId).trim();
  const requested = (patientId || '').trim();
  if (requested && requested !== ownerPatientId) {
    throw new AuthError(
      'Forbidden: cannot access or modify another patient record',
      403
    );
  }
  return ownerPatientId;
}

export async function optOutOfCacheAndReadCookie(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    await headers();
    return cookieStore.get(SESSION_COOKIE_NAME)?.value || null;
  } catch {
    // Direct route invocation in unit tests runs outside Next.js AsyncLocalStorage
    return null;
  }
}

export async function requireAuthDynamic(
  request: NextRequest | Request,
  options: { allowedRoles?: Role[] } = {}
): Promise<AuthContext> {
  const cookieToken = await optOutOfCacheAndReadCookie();
  return requireAuth(request, { ...options, cookieToken });
}

export function authErrorResponse(error: AuthError): NextResponse {
  return NextResponse.json(
    {
      error: error.message,
      code: error.code,
    },
    { status: error.status }
  );
}

export function createTestAuthHeader(
  overrides: Partial<AuthContext> = {}
): Record<string, string> {
  const role: Role = overrides.role || 'patient';
  const userId = overrides.userId || (role === 'doctor' ? 'doc-test-1' : 'pat-test-1');
  const token = signAuthToken({
    userId,
    role,
    patientId:
      overrides.patientId !== undefined
        ? overrides.patientId
        : role === 'patient'
        ? userId
        : undefined,
    doctorId:
      overrides.doctorId !== undefined
        ? overrides.doctorId
        : role === 'doctor'
        ? userId
        : undefined,
    regNo: overrides.regNo,
    tenantId: overrides.tenantId || 'default',
    displayName: overrides.displayName,
  });

  return {
    Authorization: `Bearer ${token}`,
  };
}

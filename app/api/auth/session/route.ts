import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  AuthContext,
  SESSION_COOKIE_NAME,
  extractTokenFromRequest,
  optOutOfCacheAndReadCookie,
  signAuthToken,
  verifyAuthToken,
} from '@/lib/auth';
import { RoleSchema } from '@/lib/schemas/clinical-core';

const LoginRequestSchema = z.object({
  role: RoleSchema.default('patient'),
  userId: z.string().min(1).max(120).optional(),
  patientId: z.string().min(1).max(120).optional(),
  doctorId: z.string().min(1).max(120).optional(),
  regNo: z.string().min(1).max(64).optional(),
  displayName: z.string().min(1).max(120).optional(),
  tenantId: z.string().min(1).max(64).optional(),
  password: z.string().optional(),
  credentialToken: z.string().optional(),
});

function isDemoAuthAllowed(): boolean {
  return (
    process.env.APP_ENV !== 'production' &&
    (process.env.NODE_ENV !== 'production' ||
      process.env.ENABLE_DEMO_AUTH === 'true')
  );
}

export async function GET(req: NextRequest) {
  const cookieToken = await optOutOfCacheAndReadCookie();
  const token = extractTokenFromRequest(req, cookieToken);

  if (!token) {
    return NextResponse.json({ authenticated: false, user: null }, { status: 200 });
  }

  try {
    const user = verifyAuthToken(token);
    return NextResponse.json({ authenticated: true, user }, { status: 200 });
  } catch {
    return NextResponse.json({ authenticated: false, user: null }, { status: 200 });
  }
}

export async function POST(req: NextRequest) {
  await optOutOfCacheAndReadCookie();

  try {
    const rawBody = await req.json().catch(() => ({}));
    const parsed = LoginRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid authentication payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const demoAllowed = isDemoAuthAllowed();

    // Production guard: reject passwordless demo role selection / escalation
    if (!demoAllowed) {
      return NextResponse.json(
        {
          error:
            'Demo role authentication is disabled in production. Sign in with verified provider credentials.',
          code: 'DEMO_AUTH_DISABLED',
        },
        { status: 403 }
      );
    }

    const role = input.role;
    const userId =
      input.userId?.trim() ||
      (role === 'doctor'
        ? 'demo-doctor-1'
        : role === 'admin'
        ? 'demo-admin-1'
        : 'demo-patient-1');

    const authContext: AuthContext = {
      userId,
      role,
      patientId:
        role === 'patient'
          ? input.patientId?.trim() || userId
          : input.patientId?.trim(),
      doctorId:
        role === 'doctor'
          ? input.doctorId?.trim() || userId
          : input.doctorId?.trim(),
      regNo: role === 'doctor' ? input.regNo?.trim() : undefined,
      tenantId: input.tenantId?.trim() || 'default',
      displayName: input.displayName?.trim(),
    };

    const token = signAuthToken(authContext);
    const response = NextResponse.json(
      {
        authenticated: true,
        user: authContext,
      },
      { status: 200 }
    );

    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: token,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 8,
    });

    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Authentication failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE() {
  await optOutOfCacheAndReadCookie();

  const response = NextResponse.json(
    { authenticated: false, user: null },
    { status: 200 }
  );

  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 0,
  });

  return response;
}

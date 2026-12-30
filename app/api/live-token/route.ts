import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { AuthError, authErrorResponse, requireAuthDynamic } from '@/lib/auth';
import { formatErrorMessage } from '@/lib/error-utils';
import { emitClinicalSpan } from '@/lib/observability';

export async function GET(req: NextRequest) {
  try {
    await requireAuthDynamic(req);
    const configured = Boolean(
      process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
    );
    return NextResponse.json({ configured });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    return NextResponse.json({ error: 'Failed to inspect token configuration' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);

    const apiKey =
      req.headers.get('x-gemini-api-key') ||
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            'GEMINI_API_KEY is not configured. Please set GEMINI_API_KEY in .env.local or supply it in the app settings.',
        },
        { status: 400 }
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1alpha' },
    });

    const now = Date.now();
    const expireTime = new Date(now + 30 * 60 * 1000).toISOString();
    const newSessionExpireTime = new Date(now + 2 * 60 * 1000).toISOString();

    const authToken = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
      },
    });

    if (!authToken || !authToken.name) {
      throw new Error('Failed to obtain ephemeral token from Gemini API');
    }

    emitClinicalSpan('api.live_token.issue', {
      traceId,
      metadata: { role: auth.role },
    });

    return NextResponse.json({ token: authToken.name });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    console.error('Error generating ephemeral token:', error);
    const cleanMessage = formatErrorMessage(error);
    return NextResponse.json(
      {
        error: cleanMessage,
      },
      { status: 500 }
    );
  }
}

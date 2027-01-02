import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { AuthError, authErrorResponse, requireAuthDynamic } from '@/lib/auth';
import { emitClinicalSpan } from '@/lib/observability';

const AYUSH_VOICE_ID = 'HqRQSXEwwdjbY3dgUSzb';
const BILL_VOICE_ID = 'pqHfZKP75CvOlQylNhV4';

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const {
      text,
      voiceId = AYUSH_VOICE_ID,
      modelId = 'eleven_v3',
      stability = 0.0,
      similarityBoost = 0.75,
    } = await req.json();

    if (!text || typeof text !== 'string') {
      return NextResponse.json({ error: 'Text is required for TTS' }, { status: 400 });
    }

    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        {
          error: 'ELEVENLABS_API_KEY is not configured in server environment',
          code: 'TTS_UNAVAILABLE',
        },
        { status: 503 }
      );
    }

    const synthesize = async (targetVoiceId: string) => {
      const url = `https://api.elevenlabs.io/v1/text-to-speech/${targetVoiceId}/stream`;
      return await fetch(url, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: modelId,
          voice_settings: {
            stability,
            similarity_boost: similarityBoost,
          },
        }),
      });
    };

    const startedAt = Date.now();
    let response = await synthesize(voiceId);

    if (!response.ok && (response.status === 402 || response.status === 400)) {
      const errJson = await response.json().catch(() => ({}));
      if (
        errJson?.detail?.code === 'paid_plan_required' ||
        errJson?.detail?.status === 'payment_required'
      ) {
        response = await synthesize(BILL_VOICE_ID);
      } else {
        return NextResponse.json(
          { error: errJson?.detail?.message || 'ElevenLabs TTS failed' },
          { status: response.status }
        );
      }
    }

    if (!response.ok) {
      const errorText = await response.text();
      return NextResponse.json(
        { error: `ElevenLabs TTS request failed: ${errorText}` },
        { status: response.status }
      );
    }

    emitClinicalSpan('api.elevenlabs_tts', {
      traceId,
      modelVersion: modelId,
      latencyMs: Date.now() - startedAt,
      metadata: { role: auth.role },
    });

    const audioStream = response.body;
    return new Response(audioStream, {
      headers: {
        'Content-Type': 'audio/mpeg',
        'Transfer-Encoding': 'chunked',
        'Cache-Control': 'no-cache',
      },
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return authErrorResponse(err);
    }
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

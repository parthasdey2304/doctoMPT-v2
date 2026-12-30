import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import {
  AuthError,
  assertPatientOwnership,
  authErrorResponse,
  requireAuthDynamic,
} from '@/lib/auth';
import { formatErrorMessage } from '@/lib/error-utils';
import { emitClinicalSpan } from '@/lib/observability';
import {
  ConsultationLanguage,
  DEFAULT_CONSULTATION_LANGUAGE,
  getLanguageInstruction,
} from '@/lib/constants';

interface VisionTurn {
  role: 'doctor' | 'patient';
  text: string;
}

export async function POST(req: NextRequest) {
  const traceId = req.headers.get('x-trace-id') || randomUUID();
  try {
    const auth = await requireAuthDynamic(req);
    const body = await req.json();
    const {
      patientId,
      encounterId,
      imageBase64,
      mimeType = 'image/jpeg',
      question = 'Please examine what I am showing you and tell me what you notice.',
      history = [],
      language = DEFAULT_CONSULTATION_LANGUAGE,
    } = body as {
      patientId?: string;
      encounterId?: string;
      imageBase64?: string;
      mimeType?: string;
      question?: string;
      history?: VisionTurn[];
      language?: ConsultationLanguage;
    };

    if (patientId) {
      assertPatientOwnership(auth, patientId);
    }

    const apiKey =
      req.headers.get('x-gemini-api-key') ||
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            'GEMINI_API_KEY is not configured. Add your free Google AI Studio key in Settings or in .env.local.',
        },
        { status: 400 }
      );
    }

    const ai = new GoogleGenAI({ apiKey });
    const languageDirective = getLanguageInstruction(language);

    const systemInstruction = `You are an AI Clinical Pre-Consultation Visual Triage Assistant examining a live camera frame shared by the patient (you are NOT a licensed physician).
Guidelines:
1. Directly describe what is clearly visible in the image without inventing unseen details. If blurry, dark, or unclear, ask the patient to adjust lighting or distance.
2. Provide cautious preliminary observations, safe supportive considerations, and explicit warning signs requiring urgent in-person physician evaluation or emergency 112 care.
3. Ask 1 concise follow-up question when helpful (e.g., duration, pain, fever).
4. Keep your response concise and conversational (2 to 4 sentences max).

${languageDirective}`;

    const recentHistory = Array.isArray(history)
      ? history
          .slice(-6)
          .map((t) => `${t.role === 'doctor' ? 'ASSISTANT' : 'PATIENT'}: ${t.text}`)
          .join('\n')
      : '';

    const promptText = recentHistory
      ? `Recent conversation:\n${recentHistory}\n\nPatient's current question: ${question.trim()}`
      : `Patient's question: ${question.trim()}`;

    const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [
      { text: promptText },
    ];

    if (imageBase64 && typeof imageBase64 === 'string') {
      const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
      if (cleanBase64.length > 0) {
        parts.unshift({
          inlineData: {
            data: cleanBase64,
            mimeType: mimeType || 'image/jpeg',
          },
        });
      }
    }

    const modelName = 'gemini-2.5-flash';
    const startedAt = Date.now();
    const response = await ai.models.generateContent({
      model: modelName,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction,
        temperature: 0.4,
        maxOutputTokens: 320,
      },
    });

    const reply =
      response.text?.trim() ||
      'I received the frame, but could not generate a clear observation. Please try holding the camera steady in better light and ask again.';

    emitClinicalSpan('api.live_vision.analyze', {
      traceId,
      encounterId: encounterId ?? null,
      modelVersion: modelName,
      latencyMs: Date.now() - startedAt,
    });

    return NextResponse.json({
      reply,
      model: modelName,
    });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    console.error('[Live Doctor Vision] Error:', error);
    const cleanMessage = formatErrorMessage(error);
    return NextResponse.json(
      {
        error: cleanMessage || 'Failed to analyze the camera frame.',
      },
      { status: 500 }
    );
  }
}

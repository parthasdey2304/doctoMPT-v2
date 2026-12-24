import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { formatErrorMessage } from '@/lib/error-utils';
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
  try {
    const body = await req.json();
    const {
      imageBase64,
      mimeType = 'image/jpeg',
      question = 'Please examine what I am showing you and tell me what you notice.',
      history = [],
      language = DEFAULT_CONSULTATION_LANGUAGE,
    } = body as {
      imageBase64?: string;
      mimeType?: string;
      question?: string;
      history?: VisionTurn[];
      language?: ConsultationLanguage;
    };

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

    const systemInstruction = `You are the Doctor conducting a real-time LIVE visual medical examination via the patient's camera. If introducing yourself, say "Hi, I am the Doctor" and never pronounce "DoctoMPT" out loud.
The patient is actively showing you a live camera frame or photo (e.g., skin rash, wound, swelling, eye, throat, tongue, medicine strip, or report).

Guidelines:
1. Directly describe what you actually see in the image clearly and concisely. If the image is blurry, dark, or too far away, politely ask the patient to hold the camera steady, move closer, or improve lighting.
2. Provide focused, practical clinical guidance: likely causes/differential impression, immediate home care or OTC options if appropriate, and clear warning signs that need urgent in-person care.
3. Ask 1 concise follow-up question when helpful (e.g., duration, itching, pain, fever).
4. Keep your response concise and conversational (2 to 4 sentences max) so it is easy to read and listen to in real time. No markdown bullet lists or headers.
5. Never invent details you cannot clearly see in the image.

${languageDirective}`;

    const recentHistory = Array.isArray(history)
      ? history
          .slice(-6)
          .map((t) => `${t.role === 'doctor' ? 'DOCTOR' : 'PATIENT'}: ${t.text}`)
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
      'I received the frame, but could not generate a clear assessment. Please try holding the camera steady in better light and ask again.';

    return NextResponse.json({
      reply,
      model: modelName,
    });
  } catch (error: unknown) {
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

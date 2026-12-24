/**
 * Hugging Face Medical Practitioner & Handwriting OCR helper.
 *
 * Uses the Hugging Face Inference Router when HF_TOKEN / HUGGINGFACE_API_KEY
 * is configured to extract handwritten text from prescription or lab report
 * images (e.g. via microsoft/trocr-large-handwritten or a custom medical OCR
 * model configured via HF_MEDICAL_OCR_MODEL).
 *
 * Gracefully returns null when unconfigured, on PDFs (handled by multimodal
 * PDF parsing), or when the upstream HF endpoint is unavailable.
 */

export interface HuggingFaceOcrOptions {
  buffer: Buffer | Uint8Array | ArrayBuffer;
  mimeType: string;
  model?: string;
  timeoutMs?: number;
}

const DEFAULT_MEDICAL_OCR_MODEL = 'microsoft/trocr-large-handwritten';

export function isHuggingFaceOcrConfigured(): boolean {
  return Boolean(process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY);
}

export async function extractTextWithHuggingFaceOcr({
  buffer,
  mimeType,
  model,
  timeoutMs = 10000,
}: HuggingFaceOcrOptions): Promise<string | null> {
  const token = process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY;
  if (!token) return null;

  const normalizedMime = (mimeType || '').toLowerCase();
  // TrOCR / vision-to-text HF models accept image bytes directly (not multi-page PDFs)
  if (!normalizedMime.startsWith('image/')) {
    return null;
  }

  const targetModel =
    model || process.env.HF_MEDICAL_OCR_MODEL || DEFAULT_MEDICAL_OCR_MODEL;
  const endpoint = `https://router.huggingface.co/hf-inference/models/${targetModel}`;

  const rawBytes = Buffer.isBuffer(buffer)
    ? buffer
    : buffer instanceof Uint8Array
    ? Buffer.from(buffer)
    : Buffer.from(new Uint8Array(buffer));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': normalizedMime,
        Accept: 'application/json',
      },
      body: new Uint8Array(rawBytes),
      signal: controller.signal,
    });

    if (!res.ok) {
      return null;
    }

    const data = await res.json().catch(() => null);
    if (!data) return null;

    if (Array.isArray(data) && data[0]?.generated_text) {
      const text = String(data[0].generated_text).trim();
      return text.length > 0 ? text : null;
    }

    if (typeof data === 'object' && 'generated_text' in data && data.generated_text) {
      const text = String((data as { generated_text: unknown }).generated_text).trim();
      return text.length > 0 ? text : null;
    }

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

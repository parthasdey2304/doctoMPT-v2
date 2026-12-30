import { GoogleGenAI, Type } from '@google/genai';
import { PhysicalPrescriptionOCR } from '@/types/consultation';

export class OcrServiceError extends Error {
  readonly code = 'OCR_UNAVAILABLE' as const;
  readonly status: 502 | 503;
  readonly retryable = true as const;

  constructor(message: string, status: 502 | 503 = 503) {
    super(message);
    this.name = 'OcrServiceError';
    this.status = status;
  }
}

export const ALLOWED_OCR_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/bmp',
  'image/tiff',
]);

export function verifyOcrBufferMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (!buffer || buffer.length < 4) return false;
  const mime = mimeType.toLowerCase().trim();

  if (mime === 'application/pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mime === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'image/bmp') {
    return buffer[0] === 0x42 && buffer[1] === 0x4d;
  }
  if (mime === 'image/tiff') {
    const isLittleEndian =
      buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00;
    const isBigEndian =
      buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a;
    return isLittleEndian || isBigEndian;
  }
  if (mime === 'image/heic' || mime === 'image/heif') {
    if (buffer.length < 12) return false;
    const box = buffer.subarray(4, 8).toString('ascii');
    const brand = buffer.subarray(8, 12).toString('ascii');
    return (
      box === 'ftyp' &&
      ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'].includes(
        brand
      )
    );
  }
  return false;
}

export const INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION = `You are a Clinical Pharmacist & Medical Transcription Assistant experienced in deciphering handwritten and printed prescriptions from Indian and South Asian clinics.

CHEMIST & PHARMACIST DECODING HEURISTICS FOR DOCTOR HANDWRITING:
1. FIRST-LETTER + TRAILING STROKE + INDICATION MATCHING:
   - Doctors typically write the first 1-2 letters clearly, followed by wavy or flat cursive loops, ending with a number (e.g., "D~~~ 650" is Dolo 650; "P~~~ 40" is Pan 40; "Aug~~~ 625" is Augmentin 625; "Az~~~ 500" is Azithral 500; "M~~~ LC" is Montair-LC; "Z~~~ SP" is Zerodol-SP; "Mef~~~ Spas" is Meftal-Spas; "C~~~ 500" is Calpol 500).
   - Cross-reference illegible words against the chief complaint and diagnosis when clearly visible, and mark uncertain items explicitly with low confidence rather than guessing.
2. DOSAGE STRENGTH ANCHORING:
   - Use visible numbers (e.g., "650", "625", "500", "40", "20", "10", "5", "0.5") as primary anchors to identify the exact drug molecule and brand.
3. CLINICAL PAIRING & CO-PRESCRIPTION HEURISTICS:
   - Indian doctors routinely pair antibiotics (Augmentin, Azithral, Taxim-O) with a protective PPI (Pan 40, Pantocid, Omez) taken 1-0-0 before breakfast.
   - NSAIDs/Painkillers (Combiflam, Zerodol, Voveran) are paired with antacids to prevent gastritis.
4. INDIAN DOSAGE TIMING & NUMERICAL NOTATION:
   - "1-0-1": Take 1 in morning, 0 in afternoon, 1 at night (Twice daily / BD).
   - "1-1-1": Take morning, afternoon, and night (Three times daily / TDS).
   - "1-0-0": Morning only (Once daily / OD, usually before breakfast / BBF).
   - "0-0-1": Night only (Bedtime / HS).
   - "1/2 tab": Half tablet.
   - "SOS": Si opus sit (take only when needed for high fever or acute pain).
   - "Stat": Take immediately.

5. ABBREVIATIONS & LATIN TERMS:
   - Formulations: Tab (Tablet), Cap (Capsule), Syr (Syrup), Inj (Injection), Oint (Ointment), Dps (Drops), Sachet, Resp (Respules).
   - Timing: AC (ante cibum - before food / khali pet), PC (post cibum - after food), HS (hora somni - at bedtime), BBF (before breakfast).
   - Frequency: OD (once daily), BD/BID (twice daily), TDS/TID (thrice daily), QID (four times daily).
   - Clinical: "Rx" (take), "c/o" (complaints of), "k/c/o" (known case of), "h/o" (history of), "O/E" (on examination), "BP" (blood pressure), "PR" (pulse), "Temp" (temperature), "Inv" (investigations).

6. COMMON INDIAN BRAND MEDICATIONS & ACTIVE SALTS:
   - Dolo 650 / Calpol (Paracetamol)
   - Pan 40 / Pantocid (Pantoprazole)
   - Omez / Omee (Omeprazole)
   - Augmentin 625 / Moxikind-CV (Amoxicillin + Potassium Clavulanate)
   - Azithral 500 / Azee 500 (Azithromycin)
   - Zyrtec / Okacet (Cetirizine)
   - Allegra 120/180 (Fexofenadine)
   - Montair-LC / Telekast-L (Montelukast + Levocetirizine)
   - Meftal-Spas (Mefenamic Acid + Dicyclomine)
   - Combiflam (Ibuprofen + Paracetamol)
   - Zerodol-SP (Aceclofenac + Paracetamol + Serratiopeptidase)
   - Voveran / Dynapar (Diclofenac)
   - Taxim-O / Cefix (Cefixime)
   - Telma 40 / Telmikind (Telmisartan)
   - Amlong 5 (Amlodipine)
   - Glycomet 500/850 (Metformin)

7. LETTERHEAD & DOCTOR CREDENTIALS:
   - Extract ONLY text visibly printed on the prescription (Doctor's Name, Medical Degrees, Registration Number, Clinic/Hospital name, and Consultation Date). Never invent missing registration numbers or credentials.

OUTPUT: Return a clean JSON structure matching the schema.`;

export const PHYSICAL_PRESCRIPTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    doctorName: { type: Type.STRING, description: "Physician's full name from letterhead or signature" },
    doctorDegree: { type: Type.STRING, description: "Degrees/qualifications, e.g. MBBS, MD (Medicine)" },
    clinicOrHospital: { type: Type.STRING, description: "Clinic, hospital, or dispensary name and address" },
    registrationNumber: { type: Type.STRING, description: "Medical council registration number" },
    date: { type: Type.STRING, description: "Date written on prescription (YYYY-MM-DD or DD/MM/YYYY)" },
    patientName: { type: Type.STRING, description: "Patient name if written" },
    patientAge: { type: Type.STRING, description: "Patient age if written" },
    chiefComplaints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Complaints listed (c/o fever, cough, etc.)",
    },
    diagnosis: { type: Type.STRING, description: "Diagnosis, impression, or provisional condition written" },
    vitals: {
      type: Type.OBJECT,
      properties: {
        bloodPressure: { type: Type.STRING, description: "BP reading, e.g. 120/80 mmHg" },
        pulseRate: { type: Type.STRING, description: "Pulse, e.g. 78 bpm" },
        temperature: { type: Type.STRING, description: "Body temperature, e.g. 100.4 F" },
        spo2: { type: Type.STRING, description: "Oxygen saturation, e.g. 98%" },
        weight: { type: Type.STRING, description: "Weight, e.g. 68 kg" },
      },
    },
    medications: {
      type: Type.ARRAY,
      description: "All handwritten medications deciphered from the Rx",
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: "Deciphered brand name or medicine name" },
          genericName: { type: Type.STRING, description: "Active chemical/generic drug name" },
          dosage: { type: Type.STRING, description: "Strength/dosage, e.g. 650mg, 40mg, 10ml" },
          form: { type: Type.STRING, description: "Tablet, Capsule, Syrup, Drops, Injection" },
          frequency: { type: Type.STRING, description: "Dosage schedule, e.g. 1-0-1 (BD), 1-1-1 (TDS), SOS" },
          timing: { type: Type.STRING, description: "Timing instruction, e.g. After food, Before breakfast" },
          duration: { type: Type.STRING, description: "Duration, e.g. 5 days, 1 week" },
          instructions: { type: Type.STRING, description: "Specific administration guidance" },
        },
        required: ['name', 'dosage', 'frequency', 'timing', 'duration'],
      },
    },
    investigations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Lab tests, blood tests, or radiology ordered (e.g. CBC, ESR, Chest X-ray)",
    },
    advice: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Lifestyle, diet, or follow-up advice given by the physical doctor",
    },
    handwritingAnalysisSummary: {
      type: Type.STRING,
      description:
        "A clear 2-3 sentence clinical summary of the prescription deciphered, including doctor name, condition diagnosed, and primary medications prescribed.",
    },
    rawText: {
      type: Type.STRING,
      description: "Verbatim transcription of visible handwritten and printed text",
    },
    confidence: {
      type: Type.STRING,
      description: "Confidence in deciphering handwriting: high, medium, or low",
    },
  },
  required: ['medications', 'handwritingAnalysisSummary'],
};

export interface ProcessOcrOptions {
  buffer: Buffer | ArrayBuffer | string; // base64 string or binary buffer
  mimeType: string;
  fileName?: string;
  apiKey?: string;
}

export async function processPrescriptionWithOcr({
  buffer,
  mimeType,
  fileName,
  apiKey,
}: ProcessOcrOptions): Promise<PhysicalPrescriptionOCR> {
  const resolvedApiKey =
    apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

  if (!resolvedApiKey) {
    throw new OcrServiceError(
      'Prescription OCR service is unavailable: GEMINI_API_KEY is not configured.',
      503
    );
  }

  let base64Data: string;
  if (typeof buffer === 'string') {
    base64Data = buffer.replace(/^data:[^;]+;base64,/, '');
  } else if (Buffer.isBuffer(buffer)) {
    base64Data = buffer.toString('base64');
  } else {
    base64Data = Buffer.from(buffer).toString('base64');
  }

  const ai = new GoogleGenAI({ apiKey: resolvedApiKey });
  const modelCandidates = ['gemini-2.5-flash', 'gemini-1.5-flash', 'gemini-3.5-flash-lite'];
  let lastError: unknown = null;

  for (const model of modelCandidates) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  data: base64Data,
                  mimeType,
                },
              },
              {
                text: `Please perform medical OCR on this physical prescription document (${fileName || 'document'}). Decipher only visibly present doctor handwriting, clinic details, diagnosis, prescribed medications with dosage timings (1-0-1, OD, BD, TDS, SOS, etc.), and patient instructions. Do not fabricate missing details. Return the structured JSON conforming to the schema.`,
              },
            ],
          },
        ],
        config: {
          systemInstruction: { parts: [{ text: INDIAN_DOCTOR_OCR_SYSTEM_INSTRUCTION }] },
          responseMimeType: 'application/json',
          responseSchema: PHYSICAL_PRESCRIPTION_SCHEMA,
        },
      });

      const responseText = response.text;
      if (responseText) {
        const parsed = JSON.parse(responseText) as PhysicalPrescriptionOCR;
        parsed.fileName = fileName;
        return parsed;
      }
    } catch (err) {
      lastError = err;
      console.warn(`Model ${model} OCR failed:`, (err as Error)?.message);
    }
  }

  const detail = lastError instanceof Error ? lastError.message : 'Upstream OCR model failure';
  throw new OcrServiceError(
    `Prescription OCR service failed to process document: ${detail}`,
    502
  );
}

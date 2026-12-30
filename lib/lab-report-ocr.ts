import { GoogleGenAI, Type } from '@google/genai';
import { LabReportOCR, LabTestItem, LabResultStatus } from '@/types/consultation';
import { OcrServiceError } from '@/lib/prescription-ocr';

export { OcrServiceError };

export const INDIAN_LAB_REPORT_OCR_SYSTEM_INSTRUCTION = `You are a Clinical Laboratory Transcription Assistant experienced in parsing diagnostic laboratory reports, pathology test slips, and multi-page medical test PDFs or scanned images from accredited Indian laboratories.

CLINICAL TEST PANELS & REFERENCE RANGE PARSING RULES:
1. COMPLETE BLOOD COUNT (CBC) & HEMATOLOGY:
   - Parameters: Hemoglobin (Hb), Total Leucocyte Count (TLC / WBC), Differential Leucocyte Count (Neutrophils, Lymphocytes, Monocytes, Eosinophils, Basophils), Platelet Count, PCV (Hematocrit), MCV, MCH, MCHC, RDW, ESR.
   - Accurately flag Leukocytosis (high WBC), Leukopenia (low WBC), Anemia (low Hb), Thrombocytopenia (low platelets), or Neutrophilia/Lymphopenia.

2. BIOCHEMISTRY - LIVER FUNCTION TESTS (LFT):
   - Parameters: Serum Bilirubin (Total, Direct, Indirect), SGOT (AST), SGPT (ALT), Alkaline Phosphatase (ALP), Total Protein, Serum Albumin, Globulin, A:G Ratio.

3. BIOCHEMISTRY - RENAL / KIDNEY FUNCTION TESTS (KFT / RFT):
   - Parameters: Serum Creatinine, Blood Urea, Blood Urea Nitrogen (BUN), Serum Uric Acid, Electrolytes (Sodium Na+, Potassium K+, Chloride Cl-).

4. DIABETIC & METABOLIC PROFILES:
   - Parameters: Fasting Blood Sugar (FBS), Post-Prandial Blood Sugar (PPBS), Random Blood Sugar (RBS), Glycated Hemoglobin (HbA1c), Estimated Average Glucose (eAG).

5. LIPID PROFILE:
   - Parameters: Total Cholesterol, Triglycerides, HDL (Good Cholesterol), LDL (Bad Cholesterol), VLDL, Total/HDL Ratio.

6. THYROID PROFILE:
   - Parameters: TSH (Thyroid Stimulating Hormone), Total/Free T3, Total/Free T4.

7. URINALYSIS (URINE ROUTINE & MICROSCOPY):
   - Parameters: Color, Transparency/Appearance, Specific Gravity, pH, Protein/Albumin, Glucose, Pus Cells (WBC), Red Blood Cells (RBC), Epithelial Cells, Casts, Crystals, Bacteria.

8. IMAGING & SPECIAL DIAGNOSTICS:
   - Ultrasonography (USG Whole Abdomen/Pelvis), Chest X-Ray PA View, ECG, 2D Echo, CT/MRI impression summaries.

STATUS ASSIGNMENT CRITERIA:
- 'normal': Value is within the biological reference interval.
- 'high': Value exceeds the upper reference limit.
- 'low': Value is below the lower reference limit.
- 'critical': Value requires urgent medical intervention (e.g. Platelets < 50,000 /cumm, Potassium > 6.0 or < 2.8 mEq/L, Glucose > 400 mg/dL or < 50 mg/dL, Hb < 7.0 g/dL, Creatinine > 3.5 mg/dL).
- 'borderline': Value is within 5% of the upper or lower boundary.
- 'abnormal': Qualitative test reported Positive/Reactive or abnormal morphology detected.

OUTPUT REQUIREMENT:
Extract ONLY visibly printed test rows and metadata from the report. Never fabricate missing test results, patient names, or lab accreditation.`;

export const LAB_REPORT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    laboratoryName: {
      type: Type.STRING,
      description: "Name of diagnostic laboratory or hospital printed on the report",
    },
    accreditation: {
      type: Type.STRING,
      description: "Laboratory accreditation status if printed on the report",
    },
    patientName: { type: Type.STRING, description: "Patient full name printed on the report" },
    patientAge: { type: Type.STRING, description: "Patient age and gender printed on the report" },
    patientGender: { type: Type.STRING, description: "Male, Female, or Other if printed" },
    referringDoctor: {
      type: Type.STRING,
      description: "Doctor who ordered or referred the test if printed",
    },
    collectionDate: {
      type: Type.STRING,
      description: "Sample collection date & time if printed",
    },
    reportDate: {
      type: Type.STRING,
      description: "Report release or reporting date if printed",
    },
    sampleType: {
      type: Type.STRING,
      description: "Sample specimen type if printed",
    },
    overallImpression: {
      type: Type.STRING,
      description:
        "Comprehensive 2-4 sentence summary of the extracted lab findings, detailing key abnormalities.",
    },
    abnormalFindings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Concise bullet points highlighting all tests that deviate from normal reference ranges",
    },
    criticalAlerts: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Any dangerous or life-threatening panic values requiring immediate clinical attention",
    },
    tests: {
      type: Type.ARRAY,
      description: "All quantitative and qualitative tests parsed from the report",
      items: {
        type: Type.OBJECT,
        properties: {
          testName: {
            type: Type.STRING,
            description: "Standard name of the diagnostic test or biomarker",
          },
          category: {
            type: Type.STRING,
            description: "Panel or discipline",
          },
          observedValue: {
            type: Type.STRING,
            description: "Observed numerical result or qualitative reading",
          },
          unit: {
            type: Type.STRING,
            description: "Measurement unit",
          },
          referenceRange: {
            type: Type.STRING,
            description: "Normal biological reference interval",
          },
          status: {
            type: Type.STRING,
            description: "Status flag: 'normal', 'high', 'low', 'critical', 'abnormal', or 'borderline'",
          },
          clinicalSignificance: {
            type: Type.STRING,
            description: "Brief note on what this deviation indicates",
          },
        },
        required: ['testName', 'observedValue', 'status'],
      },
    },
    rawText: {
      type: Type.STRING,
      description: "Transcription of visible report text",
    },
    confidence: {
      type: Type.STRING,
      description: "Extraction confidence: high, medium, or low",
    },
  },
  required: ['overallImpression', 'abnormalFindings', 'tests'],
};

export interface ProcessLabOcrOptions {
  buffer: Buffer | ArrayBuffer | string;
  mimeType: string;
  fileName?: string;
  apiKey?: string;
}

export async function processLabReportWithOcr({
  buffer,
  mimeType,
  fileName,
  apiKey,
}: ProcessLabOcrOptions): Promise<LabReportOCR> {
  const resolvedApiKey =
    apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

  if (!resolvedApiKey) {
    throw new OcrServiceError(
      'Lab report OCR service is unavailable: GEMINI_API_KEY is not configured.',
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

  const normalizedMime = (mimeType || 'image/jpeg').toLowerCase();
  const effectiveMime =
    normalizedMime.includes('pdf')
      ? 'application/pdf'
      : normalizedMime.includes('png')
      ? 'image/png'
      : normalizedMime.includes('webp')
      ? 'image/webp'
      : 'image/jpeg';

  try {
    const ai = new GoogleGenAI({ apiKey: resolvedApiKey });

    const contents = [
      {
        role: 'user',
        parts: [
          {
            text:
              'Please perform clinical optical character recognition on this diagnostic laboratory test report / pathology document. ' +
              'Transcribe only visibly printed laboratory metadata, patient details, individual test names, observed numerical or qualitative results, units, biological reference intervals, and status flags (normal, high, low, critical, abnormal). Do not fabricate missing fields.',
          },
          {
            inlineData: {
              mimeType: effectiveMime,
              data: base64Data,
            },
          },
        ],
      },
    ];

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents,
      config: {
        systemInstruction: INDIAN_LAB_REPORT_OCR_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: LAB_REPORT_SCHEMA,
        temperature: 0.1,
      },
    });

    const responseText = response.text;
    if (!responseText) {
      throw new OcrServiceError('Gemini OCR returned an empty text payload.', 502);
    }

    const parsed: LabReportOCR = JSON.parse(responseText);

    const safeTests: LabTestItem[] = Array.isArray(parsed.tests)
      ? parsed.tests.map((t) => ({
          testName: String(t.testName || 'Laboratory Test'),
          category: t.category ? String(t.category) : 'General Biochemistry',
          observedValue: String(t.observedValue || ''),
          unit: t.unit ? String(t.unit) : undefined,
          referenceRange: t.referenceRange ? String(t.referenceRange) : undefined,
          status: (['normal', 'high', 'low', 'critical', 'abnormal', 'borderline'].includes(t.status)
            ? t.status
            : 'normal') as LabResultStatus,
          clinicalSignificance: t.clinicalSignificance ? String(t.clinicalSignificance) : undefined,
        }))
      : [];

    return {
      laboratoryName: parsed.laboratoryName || 'Unspecified Laboratory',
      accreditation: parsed.accreditation,
      patientName: parsed.patientName || 'Unknown',
      patientAge: parsed.patientAge,
      patientGender: parsed.patientGender,
      referringDoctor: parsed.referringDoctor,
      collectionDate: parsed.collectionDate,
      reportDate: parsed.reportDate,
      sampleType: parsed.sampleType,
      overallImpression:
        parsed.overallImpression ||
        'Diagnostic laboratory report parsed. Review extracted values against original document.',
      abnormalFindings: Array.isArray(parsed.abnormalFindings) ? parsed.abnormalFindings : [],
      criticalAlerts: Array.isArray(parsed.criticalAlerts) ? parsed.criticalAlerts : [],
      tests: safeTests,
      rawText: parsed.rawText,
      confidence: parsed.confidence || 'medium',
      fileName: fileName || (effectiveMime === 'application/pdf' ? 'lab-report.pdf' : 'lab-report.jpg'),
    };
  } catch (err) {
    if (err instanceof OcrServiceError) throw err;
    const detail = err instanceof Error ? err.message : 'Upstream OCR model failure';
    throw new OcrServiceError(
      `Lab report OCR service failed to process document: ${detail}`,
      502
    );
  }
}

import { jsPDF } from 'jspdf';
import { PrescriptionData } from '@/types/consultation';
import { MRS_SAINT_DELAFIELD_BASE64 } from '@/lib/fonts/mrs-saint-delafield-base64';
import { normalizeMedication } from '@/lib/medication-utils';

export const DRAFT_BANNER_TEXT =
  'DRAFT — AI-ASSISTED CLINICAL SUMMARY (NOT A VALID PRESCRIPTION UNTIL SIGNED BY A LICENSED PHYSICIAN)';

export function generatePrescriptionPdf(
  prescription: PrescriptionData,
  autoDownload: boolean = true
): { doc: jsPDF; blobUrl: string; fileName: string } {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  // Register Google Font 'Mrs Saint Delafield' for signed physician signatures
  try {
    doc.addFileToVFS('MrsSaintDelafield-Regular.ttf', MRS_SAINT_DELAFIELD_BASE64);
    doc.addFont('MrsSaintDelafield-Regular.ttf', 'MrsSaintDelafield', 'normal');
  } catch (fontErr) {
    console.warn('Could not register Mrs Saint Delafield font in jsPDF:', fontErr);
  }

  const signOff = prescription.physicianSignOff;
  const isApproved =
    signOff?.status === 'approved' && Boolean(signOff?.doctorName?.trim());

  const pageWidth = 210;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = 14;

  // Prominent Draft Banner when not signed off by a licensed physician
  if (!isApproved) {
    doc.setFillColor(254, 242, 242); // red-50
    doc.setDrawColor(220, 38, 38); // red-600
    doc.roundedRect(margin, y, contentWidth, 12, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(153, 27, 27); // red-800
    const bannerLines = doc.splitTextToSize(DRAFT_BANNER_TEXT, contentWidth - 8);
    doc.text(bannerLines, pageWidth / 2, y + 5, { align: 'center' });
    y += 15;
  }

  // Top Brand Header Bar
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(margin, y, contentWidth, 22, 'F');

  // Clinic Title
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('DOCTOMPT CLINICAL DECISION SUPPORT', margin + 6, y + 9);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225); // slate-300
  doc.text(
    isApproved
      ? 'Physician-Reviewed Clinical Consultation Record'
      : 'AI-Assisted Pre-Consultation Summary (Draft Pending Physician Review)',
    margin + 6,
    y + 15
  );

  // Clinician / Sign-Off Info on Right (never fabricated reg numbers)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  if (isApproved && signOff?.doctorName) {
    doc.text(signOff.doctorName, pageWidth - margin - 6, y + 9, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(148, 163, 184);
    doc.setFontSize(7.5);
    doc.text('Licensed Reviewing Physician', pageWidth - margin - 6, y + 14, { align: 'right' });
    if (signOff.regNo) {
      doc.text(`Reg: ${signOff.regNo}`, pageWidth - margin - 6, y + 18, { align: 'right' });
    }
  } else {
    doc.text('DRAFT SUMMARY', pageWidth - margin - 6, y + 9, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(252, 165, 165); // red-300
    doc.setFontSize(7.5);
    doc.text('Status: Pending Physician Review', pageWidth - margin - 6, y + 14, { align: 'right' });
    doc.text('Unsigned AI Output', pageWidth - margin - 6, y + 18, { align: 'right' });
  }

  y += 26;

  // Patient Info & Metadata Box
  const col2X = margin + 85;
  const complaintLines = doc.splitTextToSize(
    prescription.chiefComplaint || 'General health consultation',
    contentWidth - 89
  );
  const patientBoxHeight = Math.max(24, 11 + complaintLines.length * 3.6);

  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.roundedRect(margin, y, contentWidth, patientBoxHeight, 2, 2, 'FD');

  doc.setTextColor(71, 85, 105); // slate-600
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('PATIENT NAME:', margin + 4, y + 6);
  doc.text('AGE / GENDER:', margin + 4, y + 12);
  doc.text('DATE:', margin + 4, y + 18);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42); // slate-900
  doc.setFontSize(9);
  doc.text(prescription.patientName || 'Unknown', margin + 30, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(prescription.patientAge || 'Unknown', margin + 30, y + 12);
  doc.text(prescription.date || new Date().toISOString().split('T')[0], margin + 30, y + 18);

  // Right column of Patient Box
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.setFontSize(8);
  doc.text('CHIEF COMPLAINT:', col2X, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8);
  doc.text(complaintLines, col2X, y + 11);

  y += patientBoxHeight + 4;

  // Clinical Assessment
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Clinical Assessment & Triage Impression:', margin, y);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  const assessmentLines = doc.splitTextToSize(
    prescription.assessmentNotes || 'Preliminary AI-assisted pre-consultation summary.',
    contentWidth
  );
  doc.text(assessmentLines, margin, y);
  y += assessmentLines.length * 4 + 4;

  // Big Rx Symbol
  doc.setFont('times', 'bolditalic');
  doc.setFontSize(20);
  doc.setTextColor(13, 148, 136); // teal-600
  doc.text('Rx', margin, y + 4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(
    isApproved
      ? 'PRESCRIBED MEDICATIONS & REGIMEN'
      : 'SUGGESTED MEDICATIONS (DRAFT — PENDING PHYSICIAN REVIEW)',
    margin + 12,
    y + 2.5
  );

  y += 8;

  // Table Header
  const colWidths = [44, 26, 32, 18, 36, 26];
  const headers = ['Medicine & Strength', 'Frequency', 'Timing', 'Duration', 'Reason / Indication', 'Instructions'];

  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 7, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(255, 255, 255);

  let curX = margin;
  headers.forEach((h, i) => {
    doc.text(h, curX + 2, y + 4.5);
    curX += colWidths[i];
  });

  y += 7;

  const meds = Array.isArray(prescription.medications) ? prescription.medications : [];

  if (meds.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, 12, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'No medications prescribed — non-pharmacological / diagnostic plan only',
      pageWidth / 2,
      y + 7,
      { align: 'center' }
    );
    y += 12;
  } else {
    meds.forEach((med, idx) => {
      const isEven = idx % 2 === 0;
      const medNorm = normalizeMedication(med);

      const brandText = medNorm.brandName || medNorm.name || 'Medicine';
      const genericText = medNorm.genericName || '';
      const strengthRaw = medNorm.dosage || '';
      const strengthText = strengthRaw
        ? strengthRaw.toLowerCase().startsWith('strength')
          ? strengthRaw
          : `Strength: ${strengthRaw}`
        : '';

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      const brandLines: string[] = doc.splitTextToSize(brandText, colWidths[0] - 4);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      const genericLines: string[] = genericText ? doc.splitTextToSize(genericText, colWidths[0] - 4) : [];
      const strengthLines: string[] = strengthText ? doc.splitTextToSize(strengthText, colWidths[0] - 4) : [];

      const col0Height =
        brandLines.length * 3.4 +
        (genericLines.length > 0 ? genericLines.length * 3.0 : 0) +
        (strengthLines.length > 0 ? strengthLines.length * 3.0 : 0);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      const freqLines: string[] = doc.splitTextToSize(medNorm.frequency || 'As directed', colWidths[1] - 4);
      const col1Height = freqLines.length * 3.4;

      const timingLines: string[] = doc.splitTextToSize(medNorm.timing || 'After food', colWidths[2] - 4);
      const col2Height = timingLines.length * 3.4;

      const durationLines: string[] = doc.splitTextToSize(medNorm.duration || 'As directed', colWidths[3] - 4);
      const col3Height = durationLines.length * 3.4;

      const reasonLines: string[] = doc.splitTextToSize(medNorm.reason || 'Supportive care', colWidths[4] - 4);
      const col4Height = reasonLines.length * 3.4;

      const instLines: string[] = doc.splitTextToSize(medNorm.instructions || 'As advised', colWidths[5] - 4);
      const col5Height = instLines.length * 3.4;

      const maxContentHeight = Math.max(col0Height, col1Height, col2Height, col3Height, col4Height, col5Height);
      const rowPadding = 3;
      const rowHeight = Math.max(14, maxContentHeight + rowPadding * 2);

      doc.setFillColor(isEven ? 255 : 248, isEven ? 255 : 250, isEven ? 255 : 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentWidth, rowHeight, 'FD');

      let sepX = margin;
      for (let c = 0; c < colWidths.length - 1; c++) {
        sepX += colWidths[c];
        doc.setDrawColor(226, 232, 240);
        doc.line(sepX, y, sepX, y + rowHeight);
      }

      let cellX = margin;

      let curCol0Y = y + rowPadding + 2.5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text(brandLines, cellX + 2, curCol0Y);
      curCol0Y += brandLines.length * 3.4;

      if (genericLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(13, 148, 136);
        doc.text(genericLines, cellX + 2, curCol0Y);
        curCol0Y += genericLines.length * 3.0;
      }

      if (strengthLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text(strengthLines, cellX + 2, curCol0Y);
      }
      cellX += colWidths[0];

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(15, 23, 42);
      doc.text(freqLines, cellX + 2, y + rowPadding + 2.5);
      cellX += colWidths[1];

      doc.text(timingLines, cellX + 2, y + rowPadding + 2.5);
      cellX += colWidths[2];

      doc.text(durationLines, cellX + 2, y + rowPadding + 2.5);
      cellX += colWidths[3];

      doc.setTextColor(51, 65, 85);
      doc.text(reasonLines, cellX + 2, y + rowPadding + 2.5);
      cellX += colWidths[4];

      doc.text(instLines, cellX + 2, y + rowPadding + 2.5);

      y += rowHeight;
    });
  }

  y += 4;

  // Recommended Diagnostic Tests & Lab Investigations Section
  const testsList =
    prescription.recommendedTests && prescription.recommendedTests.length > 0
      ? prescription.recommendedTests.slice(0, 4)
      : ['No diagnostic tests specified in this summary'];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  const wrappedTestItems = testsList.map((t) =>
    doc.splitTextToSize(`[ ]  ${t}`, contentWidth - 8)
  );
  const totalTestLines = wrappedTestItems.reduce((acc, lines) => acc + lines.length, 0);
  const testBoxHeight = Math.max(14, 7 + totalTestLines * 3.5);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, testBoxHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 41, 59);
  doc.text('RECOMMENDED DIAGNOSTIC TESTS & LAB INVESTIGATIONS', margin + 4, y + 4.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(51, 65, 85);

  let curTestY = y + 8.5;
  wrappedTestItems.forEach((lines) => {
    doc.text(lines, margin + 4, curTestY);
    curTestY += lines.length * 3.5;
  });

  y += testBoxHeight + 3.5;

  // Supportive Care & Lifestyle Advice Box
  const adviceList =
    prescription.advice && prescription.advice.length > 0
      ? prescription.advice.slice(0, 4)
      : [
          'Maintain adequate hydration and rest as appropriate.',
          'Review this draft summary with a licensed physician before starting medications.',
        ];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  const wrappedAdviceItems = adviceList.map((adv) =>
    doc.splitTextToSize(`•  ${adv}`, contentWidth - 8)
  );
  const totalAdviceLines = wrappedAdviceItems.reduce((acc, lines) => acc + lines.length, 0);
  const adviceBoxHeight = Math.max(20, 9 + totalAdviceLines * 3.8);

  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(204, 251, 241);
  doc.roundedRect(margin, y, contentWidth, adviceBoxHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(13, 148, 136);
  doc.text('SUPPORTIVE CARE & RECOVERY GUIDANCE', margin + 4, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);

  let curAdviceY = y + 9.5;
  wrappedAdviceItems.forEach((lines) => {
    doc.text(lines, margin + 4, curAdviceY);
    curAdviceY += lines.length * 3.8;
  });

  y += adviceBoxHeight + 4;

  // Follow-up Box
  const followUpText =
    prescription.followUp ||
    'Consult a licensed physician for clinical evaluation and sign-off, or call 112 / go to the Emergency Room immediately if severe red-flag symptoms develop.';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  const followUpLines = doc.splitTextToSize(followUpText, contentWidth - 8);
  const followUpBoxHeight = Math.max(12, 7 + followUpLines.length * 3.6);

  doc.setFillColor(254, 252, 232);
  doc.setDrawColor(254, 240, 138);
  doc.roundedRect(margin, y, contentWidth, followUpBoxHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(161, 98, 7);
  doc.text('FOLLOW-UP & CLINICAL GUIDANCE:', margin + 4, y + 4.8);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(113, 63, 18);
  doc.text(followUpLines, margin + 4, y + 8.5);

  y += followUpBoxHeight + 6;

  // Signature / Review Block
  const sigX = pageWidth - margin - 68;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(sigX, y + 10, pageWidth - margin, y + 10);

  if (isApproved && signOff?.doctorName) {
    try {
      doc.setFont('MrsSaintDelafield', 'normal');
      doc.setFontSize(22);
      doc.setTextColor(13, 148, 136);
      doc.text(signOff.doctorName, sigX + 4, y + 7.5);
    } catch {
      doc.setFont('times', 'italic');
      doc.setFontSize(13);
      doc.setTextColor(13, 148, 136);
      doc.text(signOff.doctorName, sigX + 6, y + 8);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Signed: ${signOff.doctorName}${signOff.regNo ? ` (${signOff.regNo})` : ''}`,
      sigX + 2,
      y + 13.5
    );
    if (signOff.signedAt) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text(`Signed At: ${signOff.signedAt}`, sigX + 2, y + 17);
    }
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(153, 27, 27);
    doc.text('UNSIGNED DRAFT — PENDING PHYSICIAN SIGN-OFF', sigX + 2, y + 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Requires licensed clinician approval', sigX + 2, y + 13.5);
  }

  const displayRef = prescription.referenceCode
    ? prescription.referenceCode.startsWith('Ref:')
      ? prescription.referenceCode
      : `Ref: ${prescription.referenceCode}`
    : `Ref: DRAFT-${Date.now().toString(36).toUpperCase()}`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(148, 163, 184);
  doc.text(displayRef, margin, y + 13.5);

  // Footer Draft Watermark when unsigned
  if (!isApproved) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(153, 27, 27);
    doc.text(DRAFT_BANNER_TEXT, pageWidth / 2, 286, { align: 'center' });
  }

  const fileName = `Prescription-${(prescription.patientName || 'Patient').replace(/\s+/g, '_')}-${prescription.date || 'today'}.pdf`;

  if (autoDownload && typeof window !== 'undefined') {
    doc.save(fileName);
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  return { doc, blobUrl, fileName };
}

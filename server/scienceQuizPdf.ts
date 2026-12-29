import PDFDocument from 'pdfkit';
import type { ScienceQuizQuestion } from '../src/db/schema.ts';

export interface ScienceQuizPdfInput {
  title: string;
  yearLevel: number;
  framework: string;
  schoolName?: string | null;
  difficulty: string;
  totalMarks: number;
  strands: string[];
  questions: ScienceQuizQuestion[];
  mode: 'student' | 'full' | 'answer-key';
}

const ACCENT = '#1D4ED8';
const INK = '#0F172A';
const MUTED = '#475569';
const LIGHT_BG = '#EFF6FF';
const BORDER = '#CBD5E1';

function sanitizePdfText(raw: string): string {
  return String(raw || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u00D7/g, 'x')
    .replace(/\u00F7/g, '/')
    .replace(/\u00B2/g, '2')
    .replace(/\u00B3/g, '3')
    .replace(/\u03C1/g, 'rho')
    .replace(/\u03BB/g, 'lambda')
    .replace(/\u03A9/g, 'ohms')
    .replace(/\u2082/g, '2')
    .replace(/\u2083/g, '3')
    .replace(/\u2086/g, '6')
    .replace(/\u2081\u2082/g, '12')
    .replace(/\u2212/g, '-')
    .replace(/\u00B0/g, ' deg ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

function drawFooter(doc: PDFKit.PDFDocument, pageNum: number, totalPages: number, subtitle: string) {
  const pageHeight = doc.page.height;
  const margin = doc.page.margins.left;
  const usableWidth = doc.page.width - margin - doc.page.margins.right;
  const y = pageHeight - 34;
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;

  doc
    .save()
    .strokeColor(BORDER)
    .lineWidth(0.5)
    .moveTo(margin, y - 6)
    .lineTo(margin + usableWidth, y - 6)
    .stroke()
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(MUTED)
    .text(sanitizePdfText(subtitle), margin, y, {
      width: usableWidth * 0.7,
      lineBreak: false,
    })
    .text(`Page ${pageNum} of ${totalPages}`, margin + usableWidth * 0.7, y, {
      width: usableWidth * 0.3,
      align: 'right',
      lineBreak: false,
    })
    .restore();

  doc.page.margins.bottom = prevBottom;
}

export async function generateScienceQuizPdfBuffer(
  input: ScienceQuizPdfInput,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 46, bottom: 54, left: 48, right: 48 },
      bufferPages: true,
      info: {
        Title: sanitizePdfText(input.title),
        Subject: sanitizePdfText(`${input.framework} - Year ${input.yearLevel} Science Quiz`),
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const margin = doc.page.margins.left;
    const contentWidth = doc.page.width - margin - doc.page.margins.right;
    const bottomLimit = doc.page.height - 64;

    const ensureSpace = (neededHeight: number) => {
      if (doc.y + neededHeight > bottomLimit) {
        doc.addPage();
      }
    };

    const drawQuizHeader = (isAnswerKeyBanner: boolean) => {
      const startY = doc.y;
      doc
        .save()
        .fillColor(isAnswerKeyBanner ? '#065F46' : ACCENT)
        .rect(margin, startY, contentWidth, 6)
        .fill()
        .restore();

      doc.y = startY + 14;
      if (input.schoolName?.trim()) {
        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor(isAnswerKeyBanner ? '#065F46' : ACCENT)
          .text(sanitizePdfText(input.schoolName.trim().toUpperCase()), margin, doc.y, {
            width: contentWidth,
          });
      }

      doc
        .font('Helvetica-Bold')
        .fontSize(17)
        .fillColor(INK)
        .text(
          sanitizePdfText(
            isAnswerKeyBanner ? `${input.title} - Answer Key & Mark Scheme` : input.title,
          ),
          margin,
          doc.y + 2,
          { width: contentWidth },
        );

      const metaParts = [
        `Year ${input.yearLevel}`,
        input.framework,
        input.strands.length > 0 ? input.strands.join(', ') : 'General Science',
        `Difficulty: ${input.difficulty.charAt(0).toUpperCase()}${input.difficulty.slice(1)}`,
        `Total Marks: ${input.totalMarks}`,
      ];
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor(MUTED)
        .text(sanitizePdfText(metaParts.join('  |  ')), margin, doc.y + 4, {
          width: contentWidth,
        });

      doc.y += 10;

      if (!isAnswerKeyBanner) {
        const boxY = doc.y;
        const boxH = 44;
        doc
          .save()
          .fillColor(LIGHT_BG)
          .strokeColor('#BFDBFE')
          .lineWidth(0.8)
          .roundedRect(margin, boxY, contentWidth, boxH, 5)
          .fillAndStroke()
          .restore();

        doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK);
        doc.text('Name: ______________________________', margin + 12, boxY + 9, { width: 220, lineBreak: false });
        doc.text('Class: _______________', margin + 250, boxY + 9, { width: 130, lineBreak: false });
        doc.text('Date: _____________', margin + 392, boxY + 9, { width: 110, lineBreak: false });
        doc.text(`Score: _______ / ${input.totalMarks}`, margin + 12, boxY + 26, { width: 220, lineBreak: false });
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor(MUTED)
          .text('Instructions: Answer all questions clearly. Show working where required.', margin + 250, boxY + 26, {
            width: 245,
            lineBreak: false,
          });

        doc.y = boxY + boxH + 16;
      } else {
        doc
          .save()
          .strokeColor('#A7F3D0')
          .lineWidth(1)
          .moveTo(margin, doc.y)
          .lineTo(margin + contentWidth, doc.y)
          .stroke()
          .restore();
        doc.y += 12;
      }
    };

    const drawStudentQuestions = () => {
      drawQuizHeader(false);

      input.questions.forEach((q, idx) => {
        const optionCount = q.type === 'mcq' ? (q.options || []).length : q.type === 'true-false' ? 2 : 0;
        const answerLines = q.type === 'short' ? Math.max(2, Math.min(5, q.marks + 1)) : q.type === 'fill-blank' ? 1 : 0;
        const approxH = 44 + optionCount * 16 + answerLines * 20;
        ensureSpace(Math.min(approxH, 160));

        const qTop = doc.y;
        const marksLabel = `[${q.marks} mark${q.marks === 1 ? '' : 's'}]`;

        // Tag row
        doc
          .font('Helvetica-Bold')
          .fontSize(8)
          .fillColor(ACCENT)
          .text(sanitizePdfText(`${q.strand.toUpperCase()}  -  ${q.unitTitle}`), margin, qTop, {
            width: contentWidth - 75,
            lineBreak: false,
          });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(MUTED)
          .text(marksLabel, margin + contentWidth - 72, qTop, {
            width: 72,
            align: 'right',
            lineBreak: false,
          });

        doc.y = qTop + 12;

        // Question text
        doc
          .font('Helvetica-Bold')
          .fontSize(10.5)
          .fillColor(INK)
          .text(sanitizePdfText(`${q.number || idx + 1}. ${q.question}`), margin, doc.y, {
            width: contentWidth,
            lineGap: 2,
          });

        doc.y += 6;

        if (q.type === 'mcq' && Array.isArray(q.options) && q.options.length > 0) {
          q.options.forEach((opt, oi) => {
            ensureSpace(18);
            const letter = String.fromCharCode(65 + oi);
            const cleanOpt = sanitizePdfText(opt.replace(/^[A-D][).:\s]+/i, '').trim());
            doc
              .save()
              .strokeColor('#64748B')
              .lineWidth(0.75)
              .circle(margin + 12, doc.y + 5, 4.5)
              .stroke()
              .restore();
            doc
              .font('Helvetica')
              .fontSize(10)
              .fillColor(INK)
              .text(`${letter}.  ${cleanOpt}`, margin + 24, doc.y, {
                width: contentWidth - 28,
              });
            doc.y += 4;
          });
        } else if (q.type === 'true-false') {
          doc
            .font('Helvetica')
            .fontSize(10)
            .fillColor(INK)
            .text('[   ] True        [   ] False', margin + 18, doc.y, { width: contentWidth - 20 });
          doc.y += 6;
        } else if (q.type === 'fill-blank') {
          const lineY = doc.y + 12;
          doc.font('Helvetica').fontSize(9.5).fillColor(MUTED).text('Answer:', margin + 14, doc.y + 2);
          doc
            .save()
            .strokeColor('#94A3B8')
            .lineWidth(0.6)
            .moveTo(margin + 58, lineY)
            .lineTo(margin + contentWidth - 10, lineY)
            .stroke()
            .restore();
          doc.y = lineY + 8;
        } else {
          // Short answer lined space
          for (let l = 0; l < answerLines; l++) {
            ensureSpace(22);
            const lineY = doc.y + 16;
            doc
              .save()
              .strokeColor('#CBD5E1')
              .lineWidth(0.6)
              .dash(2, { space: 2 })
              .moveTo(margin + 10, lineY)
              .lineTo(margin + contentWidth - 4, lineY)
              .stroke()
              .undash()
              .restore();
            doc.y = lineY + 3;
          }
        }

        doc.y += 12;
      });
    };

    const drawAnswerKey = () => {
      drawQuizHeader(true);

      input.questions.forEach((q, idx) => {
        ensureSpace(58);
        const startY = doc.y;

        doc
          .font('Helvetica-Bold')
          .fontSize(10)
          .fillColor('#065F46')
          .text(
            sanitizePdfText(
              `Q${q.number || idx + 1}. ${q.answer}  [${q.marks} mark${q.marks === 1 ? '' : 's'}]`,
            ),
            margin,
            startY,
            { width: contentWidth },
          );

        if (q.explanation?.trim()) {
          doc
            .font('Helvetica')
            .fontSize(9.2)
            .fillColor(MUTED)
            .text(sanitizePdfText(`Mark scheme / Explanation: ${q.explanation}`), margin + 14, doc.y + 2, {
              width: contentWidth - 18,
              lineGap: 1.5,
            });
        }

        doc.y += 6;
        doc
          .save()
          .strokeColor('#E2E8F0')
          .lineWidth(0.5)
          .moveTo(margin, doc.y)
          .lineTo(margin + contentWidth, doc.y)
          .stroke()
          .restore();
        doc.y += 8;
      });
    };

    if (input.mode === 'student') {
      drawStudentQuestions();
    } else if (input.mode === 'answer-key') {
      drawAnswerKey();
    } else {
      drawStudentQuestions();
      doc.addPage();
      drawAnswerKey();
    }

    const range = doc.bufferedPageRange();
    const footerLabel = `${input.framework} | Year ${input.yearLevel} Science`;
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      drawFooter(doc, i + 1, range.count, footerLabel);
    }

    doc.end();
  });
}

// Edge-compatible (Cloudflare Workers) handler for /api/science/*
// Serves the 63-unit Cambridge Science curriculum seed database, AI quiz generation,
// uploaded file extraction/adaptation, and pdf-lib printable quiz PDF exports.

import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { CAMBRIDGE_SCIENCE_SEED } from './scienceSeedData.ts';

export interface EdgeScienceTopic {
  id: number;
  slug: string;
  yearLevel: number;
  stageLabel: string;
  framework: string;
  strand: string;
  unitCode: string;
  unitTitle: string;
  subtopics: string[];
  keyConcepts: string[];
  learningObjectives: string;
  isCustom: boolean;
}

export interface EdgeScienceQuizQuestion {
  id: string;
  number: number;
  type: 'mcq' | 'short' | 'true-false' | 'fill-blank';
  strand: string;
  unitTitle: string;
  marks: number;
  question: string;
  options?: string[];
  answer: string;
  explanation: string;
}

export interface EdgeScienceQuizRecord {
  id: number;
  publicId: string;
  title: string;
  yearLevel: number;
  framework: string;
  schoolName?: string | null;
  strands: string[];
  topicIds: number[];
  difficulty: string;
  questionCount: number;
  totalMarks: number;
  includeAnswerKey: boolean;
  questions: EdgeScienceQuizQuestion[];
  createdAt: string;
}

export interface ScienceEdgeAiDeps {
  generateJsonText: (opts: {
    prompt: string;
    systemInstruction: string;
    responseSchema: unknown;
    thinkingLevel?: string;
  }) => Promise<string>;
  generateMultimodalJsonText: (opts: {
    mimeType: string;
    base64Data: string;
    instruction: string;
    systemInstruction: string;
    responseSchema: unknown;
  }) => Promise<string>;
  parseJson: <T>(raw: string | undefined, fallback: T) => T;
  formatError: (err: unknown) => { status: number; message: string };
}

const seedTopics: EdgeScienceTopic[] = CAMBRIDGE_SCIENCE_SEED.map((item, idx) => ({
  id: idx + 1,
  slug: item.slug,
  yearLevel: item.yearLevel,
  stageLabel: item.stageLabel,
  framework: item.framework,
  strand: item.strand,
  unitCode: item.unitCode,
  unitTitle: item.unitTitle,
  subtopics: item.subtopics,
  keyConcepts: item.keyConcepts,
  learningObjectives: item.learningObjectives,
  isCustom: false,
}));

const customTopics: EdgeScienceTopic[] = [];
const savedQuizzes: EdgeScienceQuizRecord[] = [];
let nextTopicId = seedTopics.length + 1;
let nextQuizId = 1;

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function randomHex(bytes = 4): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function safePdfFilename(title: string, suffix: string): string {
  const clean = (title || 'cambridge-science-quiz')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${clean || 'cambridge-science-quiz'}-${suffix}.pdf`;
}

function getAllTopics(): EdgeScienceTopic[] {
  return [...seedTopics, ...customTopics].sort((a, b) => {
    if (a.yearLevel !== b.yearLevel) return a.yearLevel - b.yearLevel;
    if (a.unitCode !== b.unitCode) return a.unitCode.localeCompare(b.unitCode);
    return a.id - b.id;
  });
}

function sanitizePdfText(text: string): string {
  // Standard pdf-lib Helvetica only supports WinAnsi characters
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00B2/g, '^2')
    .replace(/\u00B3/g, '^3')
    .replace(/\u00B0/g, ' deg ')
    .replace(/[\u2080-\u2089]/g, (ch) => String(ch.charCodeAt(0) - 0x2080))
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ');
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  const paragraphs = sanitizePdfText(text).split(/\r?\n/);
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

async function generateEdgeScienceQuizPdf(input: {
  title: string;
  yearLevel: number;
  framework: string;
  schoolName?: string;
  difficulty: string;
  totalMarks: number;
  strands: string[];
  questions: EdgeScienceQuizQuestion[];
  mode: 'student' | 'full' | 'answer-key';
}): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 46;
  const contentWidth = pageWidth - margin * 2;
  const bottomLimit = 56;

  const navy = rgb(0.06, 0.14, 0.25);
  const accent = rgb(0.02, 0.47, 0.34);
  const muted = rgb(0.39, 0.45, 0.55);
  const border = rgb(0.82, 0.86, 0.9);
  const lightBg = rgb(0.95, 0.97, 0.98);
  const ink = rgb(0.09, 0.12, 0.17);

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < bottomLimit) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  const drawHeader = (isAnswerKey: boolean) => {
    page.drawRectangle({
      x: margin,
      y: y - 74,
      width: contentWidth,
      height: 74,
      color: isAnswerKey ? accent : navy,
    });

    page.drawText(sanitizePdfText(input.schoolName || 'CAMBRIDGE SCIENCE ASSESSMENT'), {
      x: margin + 16,
      y: y - 22,
      size: 8.5,
      font: bold,
      color: rgb(0.82, 0.96, 0.9),
    });

    const headline = isAnswerKey ? `${input.title} - Answer Key` : input.title;
    page.drawText(sanitizePdfText(headline).slice(0, 68), {
      x: margin + 16,
      y: y - 44,
      size: 16,
      font: bold,
      color: rgb(1, 1, 1),
    });

    const metaLine = [
      `Year ${input.yearLevel}`,
      input.framework,
      `Difficulty: ${input.difficulty}`,
      `Total Marks: ${input.totalMarks}`,
    ].join('  |  ');
    page.drawText(sanitizePdfText(metaLine).slice(0, 96), {
      x: margin + 16,
      y: y - 62,
      size: 8.5,
      font,
      color: rgb(0.9, 0.93, 0.97),
    });

    y -= 92;

    if (!isAnswerKey) {
      page.drawRectangle({
        x: margin,
        y: y - 34,
        width: contentWidth,
        height: 34,
        color: lightBg,
        borderColor: border,
        borderWidth: 0.8,
      });
      page.drawText('Name: __________________________', {
        x: margin + 12,
        y: y - 21,
        size: 9.5,
        font,
        color: ink,
      });
      page.drawText('Class: ___________', {
        x: margin + 215,
        y: y - 21,
        size: 9.5,
        font,
        color: ink,
      });
      page.drawText('Date: ____________', {
        x: margin + 325,
        y: y - 21,
        size: 9.5,
        font,
        color: ink,
      });
      page.drawText(`Score: ____ / ${input.totalMarks}`, {
        x: margin + 430,
        y: y - 21,
        size: 9.5,
        font: bold,
        color: navy,
      });
      y -= 52;
    }
  };

  if (input.mode !== 'answer-key') {
    drawHeader(false);

    for (let i = 0; i < input.questions.length; i++) {
      const q = input.questions[i];
      const qLines = wrapText(`${q.number || i + 1}. ${q.question}`, bold, 10.5, contentWidth - 70);
      const optCount = q.type === 'mcq' && Array.isArray(q.options) ? q.options.length : 0;
      const estimatedHeight =
        24 + qLines.length * 14 + (q.type === 'mcq' ? optCount * 15 + 6 : q.type === 'true-false' ? 24 : q.type === 'fill-blank' ? 16 : 46);
      ensureSpace(estimatedHeight);

      page.drawText(sanitizePdfText(`${q.strand}  -  ${q.unitTitle}`).slice(0, 72), {
        x: margin,
        y,
        size: 7.5,
        font,
        color: accent,
      });
      page.drawText(`[${q.marks} ${q.marks === 1 ? 'mark' : 'marks'}]`, {
        x: pageWidth - margin - 56,
        y,
        size: 8.5,
        font: bold,
        color: muted,
      });
      y -= 13;

      for (const line of qLines) {
        page.drawText(line, { x: margin, y, size: 10.5, font: bold, color: ink });
        y -= 14;
      }

      if (q.type === 'mcq' && Array.isArray(q.options)) {
        y -= 2;
        q.options.forEach((opt, oi) => {
          const letter = String.fromCharCode(65 + oi);
          const optLines = wrapText(`${letter}. ${opt}`, font, 9.5, contentWidth - 28);
          for (const ol of optLines) {
            ensureSpace(16);
            page.drawText(ol, { x: margin + 16, y, size: 9.5, font, color: ink });
            y -= 14;
          }
        });
      } else if (q.type === 'true-false') {
        page.drawText('[  ] True        [  ] False', { x: margin + 16, y: y - 4, size: 9.5, font, color: ink });
        y -= 22;
      } else if (q.type === 'short') {
        const lineCount = Math.max(2, Math.min(4, q.marks));
        for (let l = 0; l < lineCount; l++) {
          y -= 16;
          page.drawLine({
            start: { x: margin + 12, y },
            end: { x: pageWidth - margin, y },
            thickness: 0.6,
            color: border,
          });
        }
        y -= 8;
      } else {
        y -= 6;
      }

      y -= 10;
      page.drawLine({
        start: { x: margin, y },
        end: { x: pageWidth - margin, y },
        thickness: 0.5,
        color: rgb(0.9, 0.92, 0.95),
      });
      y -= 14;
    }
  }

  if (input.mode === 'full' || input.mode === 'answer-key') {
    if (input.mode === 'full') {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
    drawHeader(true);

    for (let i = 0; i < input.questions.length; i++) {
      const q = input.questions[i];
      const ansLines = wrapText(`Q${q.number || i + 1} (${q.marks}m): ${q.answer}`, bold, 9.5, contentWidth - 16);
      const expLines = q.explanation
        ? wrapText(`Explanation: ${q.explanation}`, font, 8.8, contentWidth - 16)
        : [];
      const blockH = ansLines.length * 13 + expLines.length * 12 + 16;
      ensureSpace(blockH);

      page.drawRectangle({
        x: margin,
        y: y - blockH + 8,
        width: contentWidth,
        height: blockH - 4,
        color: lightBg,
        borderColor: border,
        borderWidth: 0.5,
      });

      let cy = y - 6;
      for (const al of ansLines) {
        page.drawText(al, { x: margin + 8, y: cy, size: 9.5, font: bold, color: accent });
        cy -= 13;
      }
      for (const el of expLines) {
        page.drawText(el, { x: margin + 8, y: cy, size: 8.8, font, color: muted });
        cy -= 12;
      }
      y -= blockH + 6;
    }
  }

  // Footers
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    p.drawText(`Page ${idx + 1} of ${pages.length}`, {
      x: pageWidth - margin - 60,
      y: 26,
      size: 8,
      font,
      color: muted,
    });
    p.drawText(sanitizePdfText(input.framework).slice(0, 60), {
      x: margin,
      y: 26,
      size: 8,
      font,
      color: muted,
    });
  });

  return pdfDoc.save();
}

async function extractTextFromDocxBase64(base64Data: string): Promise<string> {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const zip = await JSZip.loadAsync(bytes);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) return '';
  return docXml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBase64Utf8(base64Data: string): string {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export async function handleScienceEdgeRequest(
  req: Request,
  pathname: string,
  url: URL,
  ai: ScienceEdgeAiDeps,
): Promise<Response | null> {
  if (!pathname.startsWith('/api/science/')) return null;
  const subPath = pathname.slice('/api/science'.length);

  // POST /api/science/seed
  if (subPath === '/seed' && req.method === 'POST') {
    return jsonRes({ ok: true, seeded: seedTopics.length });
  }

  // GET /api/science/topics
  if (subPath === '/topics' && req.method === 'GET') {
    const yearRaw = url.searchParams.get('year');
    const yearNum = yearRaw ? Number(yearRaw) : NaN;
    const strand = (url.searchParams.get('strand') || '').trim();
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();

    const allRows = getAllTopics();
    const yearCounts: Record<number, number> = {};
    for (const r of allRows) {
      yearCounts[r.yearLevel] = (yearCounts[r.yearLevel] || 0) + 1;
    }

    const filtered = allRows.filter((row) => {
      if (Number.isInteger(yearNum) && yearNum >= 1 && yearNum <= 11 && row.yearLevel !== yearNum) {
        return false;
      }
      if (strand && strand !== 'all' && row.strand.toLowerCase() !== strand.toLowerCase()) {
        return false;
      }
      if (q) {
        const hay = [
          row.unitTitle,
          row.unitCode,
          row.framework,
          row.strand,
          row.stageLabel,
          row.learningObjectives,
          ...(row.subtopics || []),
          ...(row.keyConcepts || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return jsonRes({
      topics: filtered,
      totalCount: allRows.length,
      yearCounts,
    });
  }

  // POST /api/science/topics
  if (subPath === '/topics' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      yearLevel?: number;
      strand?: string;
      unitTitle?: string;
      unitCode?: string;
      framework?: string;
      subtopics?: string[] | string;
      keyConcepts?: string[] | string;
      learningObjectives?: string;
    };
    const yearLevel = Number(body.yearLevel);
    const unitTitle = String(body.unitTitle || '').trim();
    if (!Number.isInteger(yearLevel) || yearLevel < 1 || yearLevel > 11) {
      return jsonRes({ error: 'Year level must be between 1 and 11.' }, 400);
    }
    if (!unitTitle) {
      return jsonRes({ error: 'Unit title is required.' }, 400);
    }
    const toStringArray = (val?: string[] | string): string[] => {
      if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean).slice(0, 25);
      if (typeof val === 'string') return val.split(/\n|,/).map((x) => x.trim()).filter(Boolean).slice(0, 25);
      return [];
    };
    const allowedStrands = new Set(['Biology', 'Chemistry', 'Physics', 'Earth & Space']);
    const strand = body.strand && allowedStrands.has(body.strand) ? body.strand : 'Biology';
    const stageLabel = yearLevel <= 9 ? `Year ${yearLevel} (Stage ${yearLevel})` : `Year ${yearLevel} (IGCSE)`;
    const framework =
      String(body.framework || '').trim() ||
      (yearLevel <= 6
        ? 'Cambridge Primary Science 0097'
        : yearLevel <= 9
          ? 'Cambridge Lower Secondary Science 0893'
          : 'Cambridge IGCSE Science');

    const created: EdgeScienceTopic = {
      id: nextTopicId++,
      slug: `custom-y${yearLevel}-${randomHex(4)}`,
      yearLevel,
      stageLabel,
      framework,
      strand,
      unitCode: String(body.unitCode || `Y${yearLevel}-CUSTOM`).trim().slice(0, 24),
      unitTitle: unitTitle.slice(0, 160),
      subtopics: toStringArray(body.subtopics),
      keyConcepts: toStringArray(body.keyConcepts),
      learningObjectives: String(
        body.learningObjectives || `Master key concepts and exam-style questions for ${unitTitle}.`,
      ).slice(0, 1200),
      isCustom: true,
    };
    customTopics.push(created);
    return jsonRes({ topic: created }, 201);
  }

  // DELETE /api/science/topics/:id
  const delTopicMatch = subPath.match(/^\/topics\/(\d+)$/);
  if (delTopicMatch && req.method === 'DELETE') {
    const id = Number(delTopicMatch[1]);
    const idx = customTopics.findIndex((t) => t.id === id);
    if (idx === -1) {
      return jsonRes({ error: 'Custom topic not found (built-in curriculum units cannot be deleted).' }, 404);
    }
    customTopics.splice(idx, 1);
    return jsonRes({ ok: true, id });
  }

  // GET /api/science/quizzes
  if (subPath === '/quizzes' && req.method === 'GET') {
    return jsonRes({ quizzes: [...savedQuizzes].reverse().slice(0, 50) });
  }

  // DELETE /api/science/quizzes/:publicId
  const delQuizMatch = subPath.match(/^\/quizzes\/([^/]+)$/);
  if (delQuizMatch && req.method === 'DELETE') {
    const publicId = decodeURIComponent(delQuizMatch[1]);
    const idx = savedQuizzes.findIndex((q) => q.publicId === publicId);
    if (idx >= 0) savedQuizzes.splice(idx, 1);
    return jsonRes({ ok: true });
  }

  // POST /api/science/quizzes/generate
  if (subPath === '/quizzes/generate' && req.method === 'POST') {
    try {
      const body = (await req.json().catch(() => ({}))) as {
        yearLevel?: number;
        topicIds?: number[];
        difficulty?: 'easy' | 'medium' | 'hard' | 'mixed';
        questionCount?: number;
        questionTypes?: Array<'mcq' | 'short' | 'true-false' | 'fill-blank'>;
        title?: string;
        schoolName?: string;
        includeAnswerKey?: boolean;
        extraInstructions?: string;
      };
      const allTopics = getAllTopics();
      const topicIds = Array.isArray(body.topicIds)
        ? body.topicIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
        : [];
      const selectedTopics =
        topicIds.length > 0
          ? allTopics.filter((t) => topicIds.includes(t.id))
          : Number.isInteger(Number(body.yearLevel))
            ? allTopics.filter((t) => t.yearLevel === Number(body.yearLevel))
            : [];

      if (selectedTopics.length === 0) {
        return jsonRes({ error: 'Please select at least one Cambridge Science unit from the database.' }, 400);
      }

      const questionCount = Math.max(5, Math.min(30, Number(body.questionCount) || 10));
      const difficulty =
        body.difficulty && ['easy', 'medium', 'hard', 'mixed'].includes(body.difficulty)
          ? body.difficulty
          : 'medium';
      const validTypes = new Set(['mcq', 'short', 'true-false', 'fill-blank']);
      const questionTypes =
        Array.isArray(body.questionTypes) && body.questionTypes.filter((t) => validTypes.has(t)).length > 0
          ? body.questionTypes.filter((t) => validTypes.has(t))
          : (['mcq', 'short'] as Array<'mcq' | 'short' | 'true-false' | 'fill-blank'>);

      const primaryYear = selectedTopics[0].yearLevel;
      const primaryFramework = selectedTopics[0].framework;
      const strands = Array.from(new Set(selectedTopics.map((t) => t.strand)));
      const quizTitle =
        (body.title || '').trim() ||
        `Year ${primaryYear} Science Quiz${strands.length === 1 ? ` - ${strands[0]}` : ''}`;

      const curriculumContext = selectedTopics
        .map(
          (t) =>
            `[${t.unitCode}] ${t.stageLabel} | ${t.strand} | ${t.unitTitle}\n` +
            `Subtopics: ${(t.subtopics || []).join('; ')}\n` +
            `Key Concepts: ${(t.keyConcepts || []).join(' | ')}\n` +
            `Objectives: ${t.learningObjectives}`,
        )
        .join('\n\n');

      const prompt = [
        `Write an original, exam-style Cambridge Science quiz with EXACTLY ${questionCount} questions strictly based on the curriculum booklet database entries below.`,
        `Year Level: Year ${primaryYear} (${primaryFramework})`,
        `Difficulty: ${difficulty}`,
        `Allowed question types: ${questionTypes.join(', ')} (mix them evenly across the selected units).`,
        body.extraInstructions?.trim() ? `Extra teacher instructions: ${body.extraInstructions.trim()}` : '',
        '',
        'Rules:',
        '- Every question must be scientifically accurate and age-appropriate for the year level.',
        '- For "mcq", supply EXACTLY 4 distinct choices in "options" without repeating A/B/C/D prefixes, and put the exact correct choice letter and text in "answer" (e.g. "B. Diffusion").',
        '- For "true-false", answer must be "True" or "False".',
        '- For "fill-blank", include a clear "________" blank inside the question text.',
        '- For "short", allocate 2 or 3 marks depending on depth and write a crisp mark-scheme answer.',
        '- Provide a helpful, clear "explanation" for every question.',
        '',
        'Curriculum Database Units:',
        curriculumContext,
      ]
        .filter(Boolean)
        .join('\n');

      const rawText = await ai.generateJsonText({
        prompt,
        systemInstruction:
          'You are an experienced Cambridge Science curriculum examiner. Write crisp, original, unambiguous exam-style quiz questions grounded in the provided syllabus units. Return valid JSON matching the requested schema only.',
        thinkingLevel: 'LOW',
        responseSchema: {
          type: 'OBJECT',
          required: ['questions'],
          properties: {
            title: { type: 'STRING' },
            questions: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                required: ['type', 'strand', 'unitTitle', 'marks', 'question', 'answer', 'explanation'],
                properties: {
                  type: { type: 'STRING' },
                  strand: { type: 'STRING' },
                  unitTitle: { type: 'STRING' },
                  marks: { type: 'INTEGER' },
                  question: { type: 'STRING' },
                  options: { type: 'ARRAY', items: { type: 'STRING' } },
                  answer: { type: 'STRING' },
                  explanation: { type: 'STRING' },
                },
              },
            },
          },
        },
      });

      const parsed = ai.parseJson<{ title?: string; questions?: Array<Partial<EdgeScienceQuizQuestion>> }>(rawText, {
        questions: [],
      });

      const normalizedQuestions: EdgeScienceQuizQuestion[] = (parsed.questions || [])
        .slice(0, questionCount)
        .map((q, idx) => {
          const rawType = String(q.type || 'short').toLowerCase();
          const type: EdgeScienceQuizQuestion['type'] =
            rawType === 'mcq' || rawType === 'true-false' || rawType === 'fill-blank' || rawType === 'short'
              ? rawType
              : 'short';
          const fallbackTopic = selectedTopics[idx % selectedTopics.length];
          const marks = Math.max(1, Math.min(5, Number(q.marks) || (type === 'short' ? 2 : 1)));
          return {
            id: `q_${idx + 1}_${randomHex(2)}`,
            number: idx + 1,
            type,
            strand: String(q.strand || fallbackTopic.strand).trim(),
            unitTitle: String(q.unitTitle || fallbackTopic.unitTitle).trim(),
            marks,
            question: String(q.question || '').trim(),
            options:
              type === 'mcq' && Array.isArray(q.options) && q.options.length > 0
                ? q.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4)
                : undefined,
            answer: String(q.answer || '').trim(),
            explanation: String(q.explanation || '').trim(),
          };
        })
        .filter((q) => q.question.length > 0);

      if (normalizedQuestions.length === 0) {
        return jsonRes({ error: 'Could not generate quiz questions. Please try again.' }, 502);
      }

      const quiz: EdgeScienceQuizRecord = {
        id: nextQuizId++,
        publicId: `sci_${randomHex(6)}`,
        title: (body.title || '').trim() || parsed.title?.trim() || quizTitle,
        yearLevel: primaryYear,
        framework: primaryFramework,
        schoolName: body.schoolName?.trim() || null,
        strands,
        topicIds: selectedTopics.map((t) => t.id),
        difficulty,
        questionCount: normalizedQuestions.length,
        totalMarks: normalizedQuestions.reduce((acc, q) => acc + q.marks, 0),
        includeAnswerKey: body.includeAnswerKey !== false,
        questions: normalizedQuestions,
        createdAt: new Date().toISOString(),
      };
      savedQuizzes.push(quiz);
      if (savedQuizzes.length > 40) savedQuizzes.shift();

      return jsonRes({ quiz }, 201);
    } catch (err) {
      const formatted = ai.formatError(err);
      return jsonRes({ error: formatted.message }, formatted.status);
    }
  }

  // POST /api/science/quizzes/import-file
  if (subPath === '/quizzes/import-file' && req.method === 'POST') {
    try {
      const body = (await req.json().catch(() => ({}))) as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        yearLevel?: number;
        title?: string;
        schoolName?: string;
        maxQuestions?: number;
        mode?: 'extract' | 'adapt';
        saveAsTopic?: boolean;
      };
      const fileName = String(body.fileName || '').trim().slice(0, 180);
      const rawMime = String(body.mimeType || '').trim().toLowerCase();
      const rawBase64 = String(body.base64Data || '').replace(/^data:[^;]+;base64,/, '').trim();
      if (!fileName || !rawBase64) {
        return jsonRes({ error: 'A valid file name and file contents are required.' }, 400);
      }
      if (!/\.(pdf|docx|png|jpe?g|webp|txt|md)$/i.test(fileName)) {
        return jsonRes({ error: 'Supported formats: PDF, DOCX, PNG, JPG, WebP, or TXT.' }, 400);
      }
      const yearLevel = Number.isInteger(Number(body.yearLevel))
        ? Math.max(1, Math.min(11, Number(body.yearLevel)))
        : 8;
      const maxQuestions = Math.max(5, Math.min(35, Number(body.maxQuestions) || 20));
      const importMode: 'extract' | 'adapt' = body.mode === 'adapt' ? 'adapt' : 'extract';
      const saveAsTopic = Boolean(body.saveAsTopic);

      const lower = fileName.toLowerCase();
      const isPdf = lower.endsWith('.pdf') || rawMime === 'application/pdf';
      const isImage = /\.(png|jpe?g|webp)$/i.test(lower) || rawMime.startsWith('image/');
      const isDocx = lower.endsWith('.docx');
      const resolvedMime = isPdf
        ? 'application/pdf'
        : lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
            ? 'image/webp'
            : /\.jpe?g$/i.test(lower)
              ? 'image/jpeg'
              : rawMime || 'application/octet-stream';
      const framework =
        yearLevel <= 6
          ? 'Cambridge Primary Science 0097'
          : yearLevel <= 9
            ? 'Cambridge Lower Secondary Science 0893'
            : 'Cambridge IGCSE Science';

      const instruction = [
        importMode === 'adapt'
          ? `Read the attached science document ("${fileName}") and create UP TO ${maxQuestions} ORIGINAL practice quiz questions adapted to the same topics, difficulty, and mark style for Year ${yearLevel} (${framework}).`
          : `Read the attached science worksheet or test paper ("${fileName}") and extract UP TO ${maxQuestions} clean, structured quiz questions suitable for a printable PDF quiz for Year ${yearLevel} (${framework}).`,
        'Rules: Preserve marks; 4 options for MCQ without A/B/C/D prefixes; True/False answers must be "True" or "False"; include "________" for fill-blank; classify strand as Biology, Chemistry, Physics, or Earth & Space; include explanation, subtopics, and keyConcepts. Return valid JSON only.',
      ].join('\n');

      const schema = {
        type: 'OBJECT',
        required: ['questions'],
        properties: {
          title: { type: 'STRING' },
          unitTitle: { type: 'STRING' },
          subtopics: { type: 'ARRAY', items: { type: 'STRING' } },
          keyConcepts: { type: 'ARRAY', items: { type: 'STRING' } },
          learningObjectives: { type: 'STRING' },
          questions: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              required: ['type', 'strand', 'unitTitle', 'marks', 'question', 'answer', 'explanation'],
              properties: {
                type: { type: 'STRING' },
                strand: { type: 'STRING' },
                unitTitle: { type: 'STRING' },
                marks: { type: 'INTEGER' },
                question: { type: 'STRING' },
                options: { type: 'ARRAY', items: { type: 'STRING' } },
                answer: { type: 'STRING' },
                explanation: { type: 'STRING' },
              },
            },
          },
        },
      };

      let rawJsonText = '';
      if (isPdf || isImage) {
        rawJsonText = await ai.generateMultimodalJsonText({
          mimeType: resolvedMime,
          base64Data: rawBase64,
          instruction,
          systemInstruction:
            'You are a Cambridge Science curriculum specialist. Read uploaded worksheets or test papers accurately and convert them into clean JSON quiz items.',
          responseSchema: schema,
        });
      } else {
        const docText = (isDocx ? await extractTextFromDocxBase64(rawBase64) : decodeBase64Utf8(rawBase64)).slice(0, 50000);
        rawJsonText = await ai.generateJsonText({
          prompt: `${instruction}\n\nDocument Text:\n${docText}`,
          systemInstruction:
            'You are a Cambridge Science curriculum specialist. Read uploaded worksheets or test papers accurately and convert them into clean JSON quiz items.',
          responseSchema: schema,
          thinkingLevel: 'LOW',
        });
      }

      const parsed = ai.parseJson<{
        title?: string;
        unitTitle?: string;
        subtopics?: string[];
        keyConcepts?: string[];
        learningObjectives?: string;
        questions?: Array<Partial<EdgeScienceQuizQuestion>>;
      }>(rawJsonText, { questions: [] });

      const normalizedQuestions: EdgeScienceQuizQuestion[] = (parsed.questions || [])
        .slice(0, maxQuestions)
        .map((q, idx) => {
          const rawType = String(q.type || 'short').toLowerCase();
          const type: EdgeScienceQuizQuestion['type'] =
            rawType === 'mcq' || rawType === 'true-false' || rawType === 'fill-blank' || rawType === 'short'
              ? rawType
              : 'short';
          const marks = Math.max(1, Math.min(6, Number(q.marks) || (type === 'short' ? 2 : 1)));
          return {
            id: `imp_${idx + 1}_${randomHex(2)}`,
            number: idx + 1,
            type,
            strand: String(q.strand || 'Biology').trim(),
            unitTitle: String(q.unitTitle || parsed.unitTitle || fileName.replace(/\.[^.]+$/, '')).trim(),
            marks,
            question: String(q.question || '').trim(),
            options:
              type === 'mcq' && Array.isArray(q.options) && q.options.length > 0
                ? q.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4)
                : undefined,
            answer: String(q.answer || '').trim(),
            explanation: String(q.explanation || '').trim(),
          };
        })
        .filter((q) => q.question.length > 0);

      if (normalizedQuestions.length === 0) {
        return jsonRes({ error: `No readable quiz questions could be extracted from "${fileName}".` }, 422);
      }

      const strands = Array.from(new Set(normalizedQuestions.map((q) => q.strand)));
      const defaultTitle = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const finalTitle =
        (body.title || '').trim() || parsed.title?.trim() || defaultTitle || `Year ${yearLevel} Imported Quiz`;

      let addedTopic: EdgeScienceTopic | null = null;
      if (saveAsTopic) {
        addedTopic = {
          id: nextTopicId++,
          slug: `upload-y${yearLevel}-${randomHex(4)}`,
          yearLevel,
          stageLabel: yearLevel <= 9 ? `Year ${yearLevel} (Stage ${yearLevel})` : `Year ${yearLevel} (IGCSE)`,
          framework,
          strand: ['Biology', 'Chemistry', 'Physics', 'Earth & Space'].includes(strands[0]) ? strands[0] : 'Biology',
          unitCode: `Y${yearLevel}-PDF`,
          unitTitle: (parsed.unitTitle || finalTitle).slice(0, 160),
          subtopics: Array.isArray(parsed.subtopics) ? parsed.subtopics.slice(0, 15).map(String) : [],
          keyConcepts: Array.isArray(parsed.keyConcepts) ? parsed.keyConcepts.slice(0, 12).map(String) : [],
          learningObjectives: String(
            parsed.learningObjectives || `Imported practice concepts from ${fileName}.`,
          ).slice(0, 1200),
          isCustom: true,
        };
        customTopics.push(addedTopic);
      }

      const quiz: EdgeScienceQuizRecord = {
        id: nextQuizId++,
        publicId: `sci_${randomHex(6)}`,
        title: finalTitle.slice(0, 180),
        yearLevel,
        framework,
        schoolName: body.schoolName?.trim() || null,
        strands,
        topicIds: addedTopic ? [addedTopic.id] : [],
        difficulty: importMode === 'adapt' ? 'medium' : 'mixed',
        questionCount: normalizedQuestions.length,
        totalMarks: normalizedQuestions.reduce((acc, q) => acc + q.marks, 0),
        includeAnswerKey: true,
        questions: normalizedQuestions,
        createdAt: new Date().toISOString(),
      };
      savedQuizzes.push(quiz);
      if (savedQuizzes.length > 40) savedQuizzes.shift();

      return jsonRes({ quiz, addedTopic, mode: importMode }, 201);
    } catch (err) {
      const formatted = ai.formatError(err);
      return jsonRes({ error: formatted.message }, formatted.status);
    }
  }

  // POST /api/science/quizzes/export-pdf
  if (subPath === '/quizzes/export-pdf' && req.method === 'POST') {
    try {
      const body = (await req.json().catch(() => ({}))) as {
        publicId?: string;
        mode?: 'student' | 'full' | 'answer-key';
        quiz?: {
          title: string;
          yearLevel: number;
          framework: string;
          schoolName?: string | null;
          difficulty: string;
          strands?: string[];
          questions: EdgeScienceQuizQuestion[];
        };
      };
      const mode: 'student' | 'full' | 'answer-key' =
        body.mode === 'student' || body.mode === 'answer-key' ? body.mode : 'full';
      let payload = body.quiz || null;
      if (!payload && body.publicId) {
        const hit = savedQuizzes.find((q) => q.publicId === body.publicId);
        if (hit) {
          payload = {
            title: hit.title,
            yearLevel: hit.yearLevel,
            framework: hit.framework,
            schoolName: hit.schoolName,
            difficulty: hit.difficulty,
            strands: hit.strands,
            questions: hit.questions,
          };
        }
      }
      if (!payload || !Array.isArray(payload.questions) || payload.questions.length === 0) {
        return jsonRes({ error: 'Quiz questions are required to export a PDF.' }, 400);
      }
      const totalMarks = payload.questions.reduce((acc, q) => acc + (Number(q.marks) || 1), 0);
      const pdfBytes = await generateEdgeScienceQuizPdf({
        title: payload.title || 'Cambridge Science Quiz',
        yearLevel: Number(payload.yearLevel) || 8,
        framework: payload.framework || 'Cambridge Lower Secondary Science 0893',
        schoolName: payload.schoolName || undefined,
        difficulty: payload.difficulty || 'medium',
        totalMarks,
        strands: payload.strands || [],
        questions: payload.questions,
        mode,
      });
      const filename = safePdfFilename(
        payload.title,
        mode === 'student' ? 'student-quiz' : mode === 'answer-key' ? 'answer-key' : 'quiz-with-key',
      );
      return new Response(pdfBytes as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return jsonRes({ error: 'Failed to export quiz PDF.' }, 500);
    }
  }

  return jsonRes({ error: `API endpoint not found: ${pathname}` }, 404);
}

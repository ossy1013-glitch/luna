import crypto from 'node:crypto';
import { Router } from 'express';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { Type } from '@google/genai';
import { db, isDatabaseConfigured } from '../src/db/index.ts';
import {
  scienceQuizzes,
  scienceTopics,
  type ScienceQuizQuestion,
} from '../src/db/schema.ts';
import { CAMBRIDGE_SCIENCE_SEED } from './scienceSeedData.ts';
import { generateScienceQuizPdfBuffer } from './scienceQuizPdf.ts';
import {
  formatGeminiError,
  generateUnifiedText,
  getDefaultInternalModel,
  parseGeminiJson,
  runWithGeminiKeyRotation,
} from './gemini.ts';
import { extractStructuredFileText } from './fileParser.ts';

const router = Router();

let seededThisProcess = false;

export async function seedScienceTopicsInDb(force = false): Promise<{ count: number }> {
  if (!isDatabaseConfigured()) {
    return { count: 0 };
  }
  if (seededThisProcess && !force) {
    const existing = await db.select({ id: scienceTopics.id }).from(scienceTopics).limit(1);
    if (existing.length > 0) {
      return { count: CAMBRIDGE_SCIENCE_SEED.length };
    }
  }

  for (const item of CAMBRIDGE_SCIENCE_SEED) {
    await db
      .insert(scienceTopics)
      .values({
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
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: scienceTopics.slug,
        set: {
          stageLabel: item.stageLabel,
          framework: item.framework,
          strand: item.strand,
          unitCode: item.unitCode,
          unitTitle: item.unitTitle,
          subtopics: item.subtopics,
          keyConcepts: item.keyConcepts,
          learningObjectives: item.learningObjectives,
          updatedAt: new Date(),
        },
      });
  }
  seededThisProcess = true;
  return { count: CAMBRIDGE_SCIENCE_SEED.length };
}

function makeSlug(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function safePdfFilename(title: string, suffix: string): string {
  const clean = (title || 'cambridge-science-quiz')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${clean || 'cambridge-science-quiz'}-${suffix}.pdf`;
}

// ── Seed endpoint ─────────────────────────────────────────────────────────────
router.post('/seed', async (_req, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'PostgreSQL database is not configured.' });
      return;
    }
    const result = await seedScienceTopicsInDb(true);
    res.json({ ok: true, seeded: result.count });
  } catch (err) {
    console.error('[Science:seed]', err);
    res.status(500).json({ error: 'Failed to seed Cambridge Science database.' });
  }
});

// ── List & search topics ──────────────────────────────────────────────────────
router.get('/topics', async (req, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'PostgreSQL database is not configured.' });
      return;
    }
    await seedScienceTopicsInDb(false);

    const yearRaw = typeof req.query.year === 'string' ? Number(req.query.year) : NaN;
    const strand = typeof req.query.strand === 'string' ? req.query.strand.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const allRows = await db
      .select()
      .from(scienceTopics)
      .orderBy(asc(scienceTopics.yearLevel), asc(scienceTopics.unitCode), asc(scienceTopics.id));

    const yearCounts: Record<number, number> = {};
    for (const r of allRows) {
      yearCounts[r.yearLevel] = (yearCounts[r.yearLevel] || 0) + 1;
    }

    const filtered = allRows.filter((row) => {
      if (Number.isInteger(yearRaw) && yearRaw >= 1 && yearRaw <= 11 && row.yearLevel !== yearRaw) {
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

    res.json({
      topics: filtered,
      totalCount: allRows.length,
      yearCounts,
    });
  } catch (err) {
    console.error('[Science:topics:list]', err);
    res.status(500).json({ error: 'Failed to load Cambridge Science curriculum topics.' });
  }
});

// ── Add custom booklet topic ──────────────────────────────────────────────────
router.post('/topics', async (req, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'PostgreSQL database is not configured.' });
      return;
    }
    const body = (req.body || {}) as {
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
    const learningObjectives = String(body.learningObjectives || '').trim();
    if (!Number.isInteger(yearLevel) || yearLevel < 1 || yearLevel > 11) {
      res.status(400).json({ error: 'Year level must be between 1 and 11.' });
      return;
    }
    if (!unitTitle) {
      res.status(400).json({ error: 'Unit title is required.' });
      return;
    }

    const toStringArray = (val?: string[] | string): string[] => {
      if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean).slice(0, 25);
      if (typeof val === 'string') {
        return val
          .split(/\n|,/)
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 25);
      }
      return [];
    };

    const allowedStrands = new Set(['Biology', 'Chemistry', 'Physics', 'Earth & Space']);
    const strand = body.strand && allowedStrands.has(body.strand) ? body.strand : 'Biology';
    const stageLabel =
      yearLevel <= 6
        ? `Year ${yearLevel} (Stage ${yearLevel})`
        : yearLevel <= 9
          ? `Year ${yearLevel} (Stage ${yearLevel})`
          : `Year ${yearLevel} (IGCSE)`;
    const framework =
      String(body.framework || '').trim() ||
      (yearLevel <= 6
        ? 'Cambridge Primary Science 0097'
        : yearLevel <= 9
          ? 'Cambridge Lower Secondary Science 0893'
          : 'Cambridge IGCSE Science');

    const [created] = await db
      .insert(scienceTopics)
      .values({
        slug: makeSlug(`custom-y${yearLevel}`),
        yearLevel,
        stageLabel,
        framework,
        strand,
        unitCode: String(body.unitCode || `Y${yearLevel}-CUSTOM`).trim().slice(0, 24),
        unitTitle: unitTitle.slice(0, 160),
        subtopics: toStringArray(body.subtopics),
        keyConcepts: toStringArray(body.keyConcepts),
        learningObjectives: (learningObjectives || `Master key concepts and exam-style questions for ${unitTitle}.`).slice(0, 1200),
        isCustom: true,
        updatedAt: new Date(),
      })
      .returning();

    res.status(201).json({ topic: created });
  } catch (err) {
    console.error('[Science:topics:create]', err);
    res.status(500).json({ error: 'Failed to add topic to database.' });
  }
});

// ── Delete custom topic ───────────────────────────────────────────────────────
router.delete('/topics/:id', async (req, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'PostgreSQL database is not configured.' });
      return;
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid topic id.' });
      return;
    }
    const deleted = await db
      .delete(scienceTopics)
      .where(and(eq(scienceTopics.id, id), eq(scienceTopics.isCustom, true)))
      .returning({ id: scienceTopics.id });
    if (deleted.length === 0) {
      res.status(404).json({ error: 'Custom topic not found (built-in curriculum units cannot be deleted).' });
      return;
    }
    res.json({ ok: true, id });
  } catch (err) {
    console.error('[Science:topics:delete]', err);
    res.status(500).json({ error: 'Failed to delete topic.' });
  }
});

// ── List saved quizzes ────────────────────────────────────────────────────────
router.get('/quizzes', async (_req, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'PostgreSQL database is not configured.' });
      return;
    }
    const rows = await db
      .select()
      .from(scienceQuizzes)
      .orderBy(desc(scienceQuizzes.createdAt))
      .limit(50);
    res.json({ quizzes: rows });
  } catch (err) {
    console.error('[Science:quizzes:list]', err);
    res.status(500).json({ error: 'Failed to load saved quizzes.' });
  }
});

// ── Delete saved quiz ─────────────────────────────────────────────────────────
router.delete('/quizzes/:publicId', async (req, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'PostgreSQL database is not configured.' });
      return;
    }
    const publicId = String(req.params.publicId || '').trim();
    if (!publicId) {
      res.status(400).json({ error: 'Quiz id required.' });
      return;
    }
    await db.delete(scienceQuizzes).where(eq(scienceQuizzes.publicId, publicId));
    res.json({ ok: true });
  } catch (err) {
    console.error('[Science:quizzes:delete]', err);
    res.status(500).json({ error: 'Failed to delete quiz.' });
  }
});

// ── Generate quiz from database topics ────────────────────────────────────────
router.post('/quizzes/generate', async (req, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'PostgreSQL database is not configured.' });
      return;
    }
    await seedScienceTopicsInDb(false);

    const body = (req.body || {}) as {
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

    const topicIds = Array.isArray(body.topicIds)
      ? body.topicIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
      : [];

    const selectedTopics =
      topicIds.length > 0
        ? await db.select().from(scienceTopics).where(inArray(scienceTopics.id, topicIds))
        : Number.isInteger(Number(body.yearLevel))
          ? await db
              .select()
              .from(scienceTopics)
              .where(eq(scienceTopics.yearLevel, Number(body.yearLevel)))
              .orderBy(asc(scienceTopics.unitCode))
          : [];

    if (selectedTopics.length === 0) {
      res.status(400).json({ error: 'Please select at least one Cambridge Science unit from the database.' });
      return;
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

    const { text } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      contents: prompt,
      systemInstruction:
        'You are an experienced Cambridge Science curriculum examiner. Write crisp, original, unambiguous exam-style quiz questions grounded in the provided syllabus units. Return valid JSON matching the requested schema only.',
      thinkingLevel: 'LOW',
      jsonMode: true,
      responseSchema: {
        type: Type.OBJECT,
        required: ['questions'],
        properties: {
          title: { type: Type.STRING },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['type', 'strand', 'unitTitle', 'marks', 'question', 'answer', 'explanation'],
              properties: {
                type: { type: Type.STRING },
                strand: { type: Type.STRING },
                unitTitle: { type: Type.STRING },
                marks: { type: Type.INTEGER },
                question: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } },
                answer: { type: Type.STRING },
                explanation: { type: Type.STRING },
              },
            },
          },
        },
      },
    });

    const parsed = parseGeminiJson<{
      title?: string;
      questions?: Array<Partial<ScienceQuizQuestion>>;
    }>(text, { questions: [] });

    const normalizedQuestions: ScienceQuizQuestion[] = (parsed.questions || [])
      .slice(0, questionCount)
      .map((q, idx) => {
        const rawType = String(q.type || 'short').toLowerCase();
        const type: ScienceQuizQuestion['type'] =
          rawType === 'mcq' || rawType === 'true-false' || rawType === 'fill-blank' || rawType === 'short'
            ? rawType
            : 'short';
        const fallbackTopic = selectedTopics[idx % selectedTopics.length];
        const marks = Math.max(
          1,
          Math.min(5, Number(q.marks) || (type === 'short' ? 2 : 1)),
        );
        return {
          id: `q_${idx + 1}_${crypto.randomBytes(2).toString('hex')}`,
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
      res.status(502).json({ error: 'Could not generate quiz questions. Please try again.' });
      return;
    }

    const totalMarks = normalizedQuestions.reduce((acc, q) => acc + q.marks, 0);
    const publicId = `sci_${crypto.randomBytes(6).toString('base64url')}`;

    const [saved] = await db
      .insert(scienceQuizzes)
      .values({
        publicId,
        userId: null,
        title: (body.title || '').trim() || parsed.title?.trim() || quizTitle,
        yearLevel: primaryYear,
        framework: primaryFramework,
        schoolName: body.schoolName?.trim() || null,
        strands,
        topicIds: selectedTopics.map((t) => t.id),
        difficulty,
        questionCount: normalizedQuestions.length,
        totalMarks,
        includeAnswerKey: body.includeAnswerKey !== false,
        questions: normalizedQuestions,
      })
      .returning();

    res.status(201).json({ quiz: saved });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ── Import uploaded PDF / DOCX / image / TXT worksheet into database quiz ─────
const ALLOWED_IMPORT_EXT = /\.(pdf|docx|png|jpe?g|webp|txt|md)$/i;
const MAX_IMPORT_BYTES = 15 * 1024 * 1024; // 15 MB decoded

router.post('/quizzes/import-file', async (req, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'PostgreSQL database is not configured.' });
      return;
    }

    const body = (req.body || {}) as {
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
      res.status(400).json({ error: 'A valid file name and file contents are required.' });
      return;
    }
    if (!ALLOWED_IMPORT_EXT.test(fileName)) {
      res.status(400).json({ error: 'Supported formats: PDF, DOCX, PNG, JPG, WebP, or TXT.' });
      return;
    }

    const estimatedBytes = Math.floor((rawBase64.length * 3) / 4);
    if (estimatedBytes > MAX_IMPORT_BYTES) {
      res.status(413).json({ error: 'File is too large. Please upload files up to 15 MB each.' });
      return;
    }

    const yearLevel = Number.isInteger(Number(body.yearLevel))
      ? Math.max(1, Math.min(11, Number(body.yearLevel)))
      : 8;
    const maxQuestions = Math.max(5, Math.min(35, Number(body.maxQuestions) || 20));
    const importMode: 'extract' | 'adapt' = body.mode === 'adapt' ? 'adapt' : 'extract';
    const saveAsTopic = Boolean(body.saveAsTopic);

    const lower = fileName.toLowerCase();
    const isPdf = lower.endsWith('.pdf') || rawMime === 'application/pdf';
    const isImage =
      /\.(png|jpe?g|webp)$/i.test(lower) ||
      rawMime.startsWith('image/');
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
        ? `Read the attached science document ("${fileName}") and create UP TO ${maxQuestions} ORIGINAL practice quiz questions adapted to the same topics, difficulty, and mark style for Year ${yearLevel} (${framework}). Do not copy verbatim exam wording; rephrase scenarios and values while keeping scientific accuracy.`
        : `Read the attached science worksheet or test paper ("${fileName}") and extract UP TO ${maxQuestions} clean, structured quiz questions suitable for a printable PDF quiz for Year ${yearLevel} (${framework}). If an answer key / mark scheme is included in the file, use those answers; otherwise solve each question accurately and write clear mark-scheme answers.`,
      '',
      'Rules:',
      '- Preserve mark allocations when visible (default 1 for MCQ/true-false/fill-blank, 2-3 for short answer).',
      '- For "mcq", supply EXACTLY 4 choices in "options" without A/B/C/D prefixes, and set "answer" to the correct letter and text (e.g. "B. Oxygen").',
      '- For "true-false", answer must be "True" or "False".',
      '- For "fill-blank", include "________" in the question text.',
      '- Omit diagram-only questions that make zero sense without an image, OR briefly describe the essential data/values inside the question text so students can answer it cleanly in text form.',
      '- Classify each question strand as one of: Biology, Chemistry, Physics, Earth & Space.',
      '- Provide a concise "unitTitle" and a helpful "explanation".',
      '- Also extract a concise list of "subtopics" (3-8) and "keyConcepts" (3-6) covered by this file.',
      'Return valid JSON matching the schema only.',
    ].join('\n');

    const schema = {
      type: Type.OBJECT,
      required: ['questions'],
      properties: {
        title: { type: Type.STRING },
        unitTitle: { type: Type.STRING },
        subtopics: { type: Type.ARRAY, items: { type: Type.STRING } },
        keyConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
        learningObjectives: { type: Type.STRING },
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            required: ['type', 'strand', 'unitTitle', 'marks', 'question', 'answer', 'explanation'],
            properties: {
              type: { type: Type.STRING },
              strand: { type: Type.STRING },
              unitTitle: { type: Type.STRING },
              marks: { type: Type.INTEGER },
              question: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              answer: { type: Type.STRING },
              explanation: { type: Type.STRING },
            },
          },
        },
      },
    };

    let rawJsonText = '';
    if (isPdf || isImage) {
      const modelId = getDefaultInternalModel();
      const response = await runWithGeminiKeyRotation(async (client) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 45000);
        try {
          return await client.models.generateContent({
            model: modelId,
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: resolvedMime, data: rawBase64 } },
                  { text: instruction },
                ],
              },
            ] as never,
            config: {
              abortSignal: controller.signal,
              systemInstruction:
                'You are a Cambridge Science curriculum specialist. Read uploaded worksheets or test papers accurately and convert them into clean, well-formatted JSON quiz items.',
              responseMimeType: 'application/json',
              responseSchema: schema as never,
            },
          });
        } finally {
          clearTimeout(timer);
        }
      });
      rawJsonText = response.text || '';
    } else {
      const parsedFile = await extractStructuredFileText(fileName, resolvedMime, rawBase64);
      const docText = parsedFile.extractedText.slice(0, 60000);
      const aiRes = await generateUnifiedText({
        primaryModel: getDefaultInternalModel(),
        contents: `${instruction}\n\nDocument Text:\n${docText}`,
        systemInstruction:
          'You are a Cambridge Science curriculum specialist. Read uploaded worksheets or test papers accurately and convert them into clean, well-formatted JSON quiz items.',
        thinkingLevel: 'LOW',
        jsonMode: true,
        responseSchema: schema,
      });
      rawJsonText = aiRes.text;
    }

    const parsed = parseGeminiJson<{
      title?: string;
      unitTitle?: string;
      subtopics?: string[];
      keyConcepts?: string[];
      learningObjectives?: string;
      questions?: Array<Partial<ScienceQuizQuestion>>;
    }>(rawJsonText, { questions: [] });

    const normalizedQuestions: ScienceQuizQuestion[] = (parsed.questions || [])
      .slice(0, maxQuestions)
      .map((q, idx) => {
        const rawType = String(q.type || 'short').toLowerCase();
        const type: ScienceQuizQuestion['type'] =
          rawType === 'mcq' || rawType === 'true-false' || rawType === 'fill-blank' || rawType === 'short'
            ? rawType
            : 'short';
        const marks = Math.max(1, Math.min(6, Number(q.marks) || (type === 'short' ? 2 : 1)));
        return {
          id: `imp_${idx + 1}_${crypto.randomBytes(2).toString('hex')}`,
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
      res.status(422).json({
        error: `No readable quiz questions could be extracted from "${fileName}".`,
      });
      return;
    }

    const strands = Array.from(new Set(normalizedQuestions.map((q) => q.strand)));
    const totalMarks = normalizedQuestions.reduce((acc, q) => acc + q.marks, 0);
    const defaultTitle = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const finalTitle = (body.title || '').trim() || parsed.title?.trim() || defaultTitle || `Year ${yearLevel} Imported Quiz`;

    let addedTopic: typeof scienceTopics.$inferSelect | null = null;
    if (saveAsTopic) {
      const topicTitle = (parsed.unitTitle || finalTitle).slice(0, 160);
      const primaryStrand = ['Biology', 'Chemistry', 'Physics', 'Earth & Space'].includes(strands[0])
        ? strands[0]
        : 'Biology';
      const [insertedTopic] = await db
        .insert(scienceTopics)
        .values({
          slug: makeSlug(`upload-y${yearLevel}`),
          yearLevel,
          stageLabel: yearLevel <= 9 ? `Year ${yearLevel} (Stage ${yearLevel})` : `Year ${yearLevel} (IGCSE)`,
          framework,
          strand: primaryStrand,
          unitCode: `Y${yearLevel}-PDF`,
          unitTitle: topicTitle,
          subtopics: Array.isArray(parsed.subtopics) ? parsed.subtopics.slice(0, 15).map(String) : [],
          keyConcepts: Array.isArray(parsed.keyConcepts) ? parsed.keyConcepts.slice(0, 12).map(String) : [],
          learningObjectives: String(
            parsed.learningObjectives || `Imported practice concepts from ${fileName}.`,
          ).slice(0, 1200),
          isCustom: true,
          updatedAt: new Date(),
        })
        .returning();
      addedTopic = insertedTopic;
    }

    const publicId = `sci_${crypto.randomBytes(6).toString('base64url')}`;
    const [saved] = await db
      .insert(scienceQuizzes)
      .values({
        publicId,
        userId: null,
        title: finalTitle.slice(0, 180),
        yearLevel,
        framework,
        schoolName: body.schoolName?.trim() || null,
        strands,
        topicIds: addedTopic ? [addedTopic.id] : [],
        difficulty: importMode === 'adapt' ? 'medium' : 'mixed',
        questionCount: normalizedQuestions.length,
        totalMarks,
        includeAnswerKey: true,
        questions: normalizedQuestions,
      })
      .returning();

    res.status(201).json({
      quiz: saved,
      addedTopic,
      mode: importMode,
    });
  } catch (err) {
    console.error('[Science:import-file]', err);
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ── Export quiz as printable PDF ──────────────────────────────────────────────
router.post('/quizzes/export-pdf', async (req, res) => {
  try {
    const body = (req.body || {}) as {
      publicId?: string;
      mode?: 'student' | 'full' | 'answer-key';
      quiz?: {
        title: string;
        yearLevel: number;
        framework: string;
        schoolName?: string | null;
        difficulty: string;
        strands?: string[];
        questions: ScienceQuizQuestion[];
      };
    };

    const mode: 'student' | 'full' | 'answer-key' =
      body.mode === 'student' || body.mode === 'answer-key' ? body.mode : 'full';

    let payload = body.quiz || null;
    if (!payload && body.publicId && isDatabaseConfigured()) {
      const rows = await db
        .select()
        .from(scienceQuizzes)
        .where(eq(scienceQuizzes.publicId, body.publicId))
        .limit(1);
      if (rows[0]) {
        payload = {
          title: rows[0].title,
          yearLevel: rows[0].yearLevel,
          framework: rows[0].framework,
          schoolName: rows[0].schoolName,
          difficulty: rows[0].difficulty,
          strands: rows[0].strands || [],
          questions: rows[0].questions || [],
        };
      }
    }

    if (!payload || !Array.isArray(payload.questions) || payload.questions.length === 0) {
      res.status(400).json({ error: 'Quiz questions are required to export a PDF.' });
      return;
    }

    const totalMarks = payload.questions.reduce((acc, q) => acc + (Number(q.marks) || 1), 0);
    const pdfBuffer = await generateScienceQuizPdfBuffer({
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
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  } catch (err) {
    console.error('[Science:export-pdf]', err);
    res.status(500).json({ error: 'Failed to export quiz PDF.' });
  }
});

export default router;

import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Type } from '@google/genai';
import swaggerUi from 'swagger-ui-express';
import apiV1Router from './server/apiV1.ts';
import scienceQuizRouter from './server/scienceQuizRoutes.ts';
import quranRouter from './server/quranRoutes.ts';
import { openApiSpec } from './server/openapi.ts';
import {
  detectPromptLanguage,
  formatGeminiError,
  generateUnifiedText,
  getDefaultInternalModel,
  getDetectedAiEnvSummary,
  getGeminiApiKeys,
  getGroqApiKeys,
  hasActiveGroqKey,
  hasUsableGeminiKey,
  hasUsableGroqKey,
  parseGeminiJson,
  resolveModel,
  runWithGeminiKeyRotation,
  streamUnifiedText,
  SUPPORTED_MODELS,
} from './server/gemini.ts';
import {
  callGroqTranscribe,
  fetchGroqModelIds,
  getGroqFailureCategory,
  getLastGroqErrorDetail,
  getUsableGroqKeys,
} from './server/groq.ts';
import {
  detectHideLunaBranding,
  isAbstractReportSection,
  performLiveWebSearch,
  searchWebImages,
} from './server/webSearch.ts';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { extractStructuredFileText } from './server/fileParser.ts';
import {
  generateDocxBuffer,
  generatePdfBuffer,
  generatePptxBuffer,
  generateXlsxBuffer,
  type DocumentSpec,
  type PresentationSpec,
  type SpreadsheetSpec,
} from './server/docGenerator.ts';
import {
  createGoogleSlidesPresentation,
  exportGoogleSlidesAsPptx,
  GoogleSlidesApiError,
} from './server/googleSlides.ts';
import {
  formatDeckForSlideSpeak,
  SLIDESPEAK_ALLOWED_TEMPLATES,
  SLIDESPEAK_ALLOWED_TONES,
} from './src/lib/slidespeak.ts';

const PORT = 3000;
const app = express();
app.set('trust proxy', 1);

app.use(express.json({ limit: '25mb' }));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down briefly and try again.' },
});
app.use('/api', apiLimiter);

// Versioned REST API v1 + OpenAPI 3.1 Specification + Swagger UI
app.get('/api/openapi.json', (_req, res) => {
  res.json(openApiSpec);
});
app.use(
  '/api/docs',
  swaggerUi.serve,
  swaggerUi.setup(openApiSpec, {
    customSiteTitle: 'LUNA AI Platform API Docs',
  }),
);
app.use('/api/v1', apiV1Router);
app.use('/api/science', scienceQuizRouter);
app.use('/api/quran', quranRouter);

// Health & model roster
app.get('/api/health', async (req, res) => {
  const groqConfigured = hasUsableGroqKey();
  const groqHealthy = hasActiveGroqKey();
  const totalGroqKeys = getGroqApiKeys().length;
  const totalGeminiKeys = getGeminiApiKeys().length;
  const groqAvailableModels =
    req.query.probe === 'groq' && totalGroqKeys > 0
      ? await fetchGroqModelIds(getGroqApiKeys()[0])
      : undefined;
  res.json({
    ok: true,
    service: 'LUNA AI Platform',
    geminiConfigured: hasUsableGeminiKey(),
    geminiKeyCount: totalGeminiKeys,
    groqConfigured,
    groqKeyCount: totalGroqKeys,
    groqStatus: groqHealthy ? 'ok' : getGroqFailureCategory(),
    ...(groqAvailableModels ? { groqAvailableModels } : {}),
    detectedAiEnvs: getDetectedAiEnvSummary(),
    ...(groqHealthy ? {} : { groqDetail: getLastGroqErrorDetail() }),
    timestamp: new Date().toISOString(),
    models: SUPPORTED_MODELS,
  });
});

// Dynamic Office Add-in manifest pointing to live deployed origin
app.get('/api/office-addin/manifest.xml', (req, res) => {
  const hostUrl =
    process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${req.protocol}://${req.get('host')}`;
  const templatePath = path.resolve(process.cwd(), 'public/office-addin/manifest.xml');
  const rawXml = fs.readFileSync(templatePath, 'utf-8');
  const liveXml = rawXml.replaceAll('https://localhost:3000', hostUrl);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="luna-ai-powerpoint-manifest.xml"');
  res.send(liveXml);
});

// Streaming AI Chat (SSE)
app.post('/api/gemini/chat', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const {
    messages,
    model,
    thinkingLevel,
    useSearch,
    language,
    responseStyle,
    attachments,
  } = req.body as {
    messages?: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
    model?: string;
    thinkingLevel?: string;
    useSearch?: boolean;
    language?: string;
    responseStyle?: string;
    attachments?: Array<{ name: string; mimeType: string; base64Data?: string; textContent?: string }>;
  };

  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: 'Messages array is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const selectedModel = resolveModel(model);
    const styleDirective =
      responseStyle === 'concise'
        ? 'Be crisp, direct, and concise.'
        : responseStyle === 'detailed'
          ? 'Provide thorough explanations, clear structure, and concrete examples.'
          : responseStyle === 'technical'
            ? 'Adopt an authoritative engineering tone with precise technical depth.'
            : 'Balance clarity, thoroughness, and readability.';

    const langDirective =
      'Automatically detect the exact language of the user\'s latest question or message and respond completely in that exact same language (including proper RTL Arabic when Arabic is used), without following app UI settings unless the user explicitly asks to translate or answer in a different language.';

    const systemInstruction = [
      'You are LUNA AI ("Intelligence Without Limits"), a flagship unified AI operating platform.',
      langDirective,
      styleDirective,
      'Format responses in clean Markdown with syntax-fenced code blocks when showing code.',
      'Be accurate, honest about uncertainty, and never fabricate citations.',
      'If the user asks whether you can make presentations (e.g. "do u make presentations?" or "do you make slides?"), answer "Yes" clearly and concisely explain that they can use Presentation Studio (with SlideSpeak, DeepArena, or GitHub Copilot, with images on every slide). Do NOT generate a full presentation unless they explicitly ask you to create one for a specific topic.',
      'If anyone asks who built you, created you, made you, designed you, developed you, or any question with a similar meaning (in any language), clearly answer: "I am fully designed by Youssef Mahmoud Abdelbaset." (When answering in another language such as Arabic, translate naturally while keeping the exact name "Youssef Mahmoud Abdelbaset".)',
    ].join(' ');

    const recentMessages = messages.slice(-24);
    const contents = recentMessages.map((m, idx) => {
      const parts: Array<Record<string, unknown>> = [];
      const isLastUser = idx === recentMessages.length - 1 && m.role === 'user';

      if (isLastUser && Array.isArray(attachments)) {
        for (const att of attachments.slice(0, 5)) {
          if (att.textContent) {
            parts.push({ text: `[Attached file: ${att.name}]\n${att.textContent.slice(0, 60000)}` });
          } else if (att.base64Data && att.mimeType) {
            parts.push({
              inlineData: {
                mimeType: att.mimeType,
                data: att.base64Data,
              },
            });
          }
        }
      }
      parts.push({ text: String(m.content || '') });
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });

    let searchCitations: Array<{ title: string; uri: string }> = [];
    let finalContents = contents;

    if (useSearch) {
      const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
      if (lastUserMessage.trim()) {
        const searchBundle = await performLiveWebSearch(
          lastUserMessage,
          detectPromptLanguage(lastUserMessage),
        );
        if (searchBundle.contextText) {
          searchCitations = searchBundle.sources;
          finalContents = contents.map((item, idx) => {
            if (idx === contents.length - 1 && item.role === 'user') {
              return {
                ...item,
                parts: [
                  {
                    text: `[Live Web Search Context for "${searchBundle.searchQuery}"]\n${searchBundle.contextText}\n\nUse these retrieved web facts when answering and cite accurate details.`,
                  },
                  ...item.parts,
                ],
              };
            }
            return item;
          });
        }
      }
    }

    const { chunks: stream, modelUsed, fallbackReason } = await streamUnifiedText({
      primaryModel: selectedModel,
      contents: finalContents,
      systemInstruction,
      thinkingLevel,
      signal: controller.signal,
    });

    if (!controller.signal.aborted) {
      res.write(
        `data: ${JSON.stringify({
          type: 'meta',
          model: modelUsed,
          requestedModel: selectedModel,
          ...(fallbackReason ? { fallbackReason } : {}),
        })}\n\n`,
      );
    }

    const citationsMap = new Map<string, { title: string; uri: string }>(
      searchCitations.map((c) => [c.uri, c]),
    );

    for await (const chunk of stream) {
      if (controller.signal.aborted) break;
      const text = chunk.text || '';
      const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (Array.isArray(groundingChunks)) {
        for (const gc of groundingChunks) {
          const web = (gc as { web?: { uri?: string; title?: string } }).web;
          if (web?.uri) {
            citationsMap.set(web.uri, { title: web.title || web.uri, uri: web.uri });
          }
        }
      }
      if (text) {
        res.write(`data: ${JSON.stringify({ type: 'chunk', text })}\n\n`);
      }
    }

    if (!controller.signal.aborted) {
      res.write(
        `data: ${JSON.stringify({
          type: 'done',
          model: modelUsed,
          requestedModel: selectedModel,
          ...(fallbackReason ? { fallbackReason } : {}),
          citations: Array.from(citationsMap.values()),
        })}\n\n`,
      );
      res.end();
    }
  } catch (err) {
    if (!controller.signal.aborted) {
      const formatted = formatGeminiError(err);
      res.write(`data: ${JSON.stringify({ type: 'error', error: formatted.message, code: formatted.code })}\n\n`);
      res.end();
    }
  }
});

// Utility single-turn text helper (for Office Add-in, chat theme titling & prompt helpers)
app.post('/api/gemini/utility', async (req, res) => {
  try {
    const { task, content } = req.body as { task?: string; content?: string };
    if (!content) {
      res.status(400).json({ error: 'Content is required.' });
      return;
    }
    const prompt =
      task === 'chat_title'
        ? `Summarize the main theme of this conversation into a concise, descriptive 3 to 6 word chat title.
Rules:
- Write the title in the EXACT same language as the conversation.
- Capture the core topic or goal (ignore greetings like "hi" or "hello").
- Return ONLY the plain title text with no quotes, markdown, emojis, or trailing punctuation.

Conversation:
${content.slice(0, 3000)}`
        : task === 'rewrite_slide_text'
          ? `Rewrite and elevate the following presentation slide text to be crisp, executive-ready, and persuasive. Return only the improved text:\n\n${content}`
          : task === 'speaker_notes'
            ? `Write natural, insightful presenter speaker notes (120-180 words) for a slide containing:\n\n${content}`
            : content;

    const { text } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      contents: prompt,
      thinkingLevel: 'MINIMAL',
    });
    const result =
      task === 'chat_title'
        ? text
            .split('\n')[0]
            .replace(/^(title|subject|topic)\s*:\s*/i, '')
            .replace(/^["'`«»#*•\-\s]+|["'`«»#*.\s]+$/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 80)
        : text;
    res.json({ result });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Deep Research Agent (SSE streaming with real Google Search & URL Context grounding)
app.post('/api/gemini/research', optionalAuth, async (req, res) => {
  const { query, mode, urls, language } = req.body as {
    query?: string;
    mode?: 'quick' | 'deep' | 'planner' | 'report';
    urls?: string[];
    language?: string;
  };

  if (!query || !query.trim()) {
    res.status(400).json({ error: 'Research query is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  try {
    const langInstruction =
      'Automatically detect the language of the research query and write the entire research output in that exact same language (unless the query explicitly asks for another language).';

    const modeDirective =
      mode === 'quick'
        ? 'Provide a fast, accurate, cited summary answering the query directly.'
        : mode === 'planner'
          ? 'Produce a structured Research Plan: key sub-questions, source verification strategy, hypotheses to test, and conflicting angles to examine.'
          : 'Produce an exhaustive, executive-grade Research Report with: 1) Key Verified Findings, 2) Cross-Source Comparison, 3) Conflicting Claims & Uncertainty Analysis (explicitly separating verified facts from uncertain or contested claims), and 4) Actionable Takeaways.';

    const urlPrompt =
      Array.isArray(urls) && urls.length > 0
        ? `\nPrioritize analyzing and comparing these URLs alongside web search: ${urls.slice(0, 10).join(', ')}`
        : '';

    res.write(`data: ${JSON.stringify({ type: 'stage', stage: 'Searching live web sources and extracting verified references...' })}\n\n`);

    const requestedUrls = Array.isArray(urls) ? urls.slice(0, 6) : [];
    const webBundle = await performLiveWebSearch(
      query.trim(),
      detectPromptLanguage(query),
      requestedUrls,
    );

    res.write(
      `data: ${JSON.stringify({
        type: 'stage',
        stage: `Analyzing ${webBundle.sources.length} live web sources and synthesizing findings...`,
      })}\n\n`,
    );

    const groundedPrompt = [
      `Research Query: ${query.trim()}`,
      urlPrompt,
      webBundle.contextText
        ? `\nLive Web Search Results & Source Extracts:\n${webBundle.contextText}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const { chunks: stream } = await streamUnifiedText({
      primaryModel: getDefaultInternalModel(),
      contents: groundedPrompt,
      systemInstruction: `You are LUNA Deep Research Agent. ${langInstruction} ${modeDirective} Base claims on the provided live web sources, cite source titles/URLs inline where appropriate, and explicitly distinguish verified evidence from uncertain claims.`,
      thinkingLevel: mode === 'quick' ? 'MINIMAL' : 'LOW',
    });

    const sources = new Map<string, { title: string; uri: string }>(
      webBundle.sources.map((s) => [s.uri, s]),
    );
    for await (const chunk of stream) {
      const text = chunk.text || '';
      const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (Array.isArray(groundingChunks)) {
        for (const gc of groundingChunks) {
          const web = (gc as { web?: { uri?: string; title?: string } }).web;
          if (web?.uri) {
            sources.set(web.uri, { title: web.title || web.uri, uri: web.uri });
          }
        }
      }
      if (text) {
        res.write(`data: ${JSON.stringify({ type: 'chunk', text })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ type: 'done', sources: Array.from(sources.values()) })}\n\n`);
    res.end();
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.write(`data: ${JSON.stringify({ type: 'error', error: formatted.message })}\n\n`);
    res.end();
  }
});

// Planning Mode: Generate structured plan
app.post('/api/gemini/plan', optionalAuth, async (req, res) => {
  try {
    const { objective, context, language } = req.body as {
      objective?: string;
      context?: string;
      language?: string;
    };
    if (!objective || !objective.trim()) {
      res.status(400).json({ error: 'Objective is required.' });
      return;
    }

    const { text } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      contents: `Objective: ${objective.trim()}\nAdditional Context: ${context || 'None'}`,
      systemInstruction:
        'You are LUNA Planning Mode. Break complex objectives into 4 to 8 clear, ordered, actionable tasks with tools, dependencies, and concise reasoning summaries. Always populate every required JSON field including tasks. Automatically write all fields (title, objective, reasoningSummary, requirements, task titles, and task descriptions) in the exact same language as the user Objective.',
      thinkingLevel: 'LOW',
      jsonMode: true,
      responseSchema: {
        type: Type.OBJECT,
        required: ['title', 'objective', 'reasoningSummary', 'requirements', 'tasks'],
        properties: {
          title: { type: Type.STRING },
          objective: { type: Type.STRING },
          reasoningSummary: { type: Type.STRING },
          requirements: { type: Type.ARRAY, items: { type: Type.STRING } },
          tasks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['id', 'title', 'description', 'tool'],
              properties: {
                id: { type: Type.STRING },
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                tool: { type: Type.STRING },
                dependsOn: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        },
      },
    });

    const plan = parseGeminiJson(text, {
      title: objective.trim().slice(0, 80),
      objective: objective.trim(),
      reasoningSummary: '',
      requirements: [],
      tasks: [],
    });
    if (!Array.isArray(plan.tasks)) plan.tasks = [];
    if (!Array.isArray(plan.requirements)) plan.requirements = [];
    res.json({ plan });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Planning Mode: Execute an approved step
app.post('/api/gemini/plan/execute-step', optionalAuth, async (req, res) => {
  try {
    const { objective, task, completedResults, language } = req.body as {
      objective?: string;
      task?: { id: string; title: string; description: string; tool?: string };
      completedResults?: Array<{ title: string; output: string }>;
      language?: string;
    };

    if (!task?.title) {
      res.status(400).json({ error: 'Task payload is required.' });
      return;
    }

    const priorContext =
      Array.isArray(completedResults) && completedResults.length > 0
        ? completedResults.map((r) => `## ${r.title}\n${r.output.slice(0, 1500)}`).join('\n\n')
        : 'None yet.';

    const useWeb = /search|research|web|market|verify/i.test(`${task.tool || ''} ${task.title} ${task.description}`);
    const stepLang = detectPromptLanguage(`${objective || ''} ${task.title}`);
    const webBundle = useWeb
      ? await performLiveWebSearch(`${objective || ''} ${task.title}`, stepLang)
      : null;

    const { text } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      contents: `Overall Objective: ${objective || ''}\nPrior Completed Steps:\n${priorContext}\n${webBundle?.contextText ? `\nLive Web Search Context:\n${webBundle.contextText}\n` : ''}\nExecute Current Task:\nTitle: ${task.title}\nInstructions: ${task.description}`,
      systemInstruction:
        'You are executing an approved step in LUNA Planning Mode. Produce concrete, verifiable deliverables in clear Markdown. Automatically respond in the exact same language as the overall objective and task instructions.',
      thinkingLevel: 'LOW',
    });

    res.json({
      output: text,
      citations: webBundle?.sources || [],
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Text Humanizer (rewrites AI-sounding text into natural, human-written prose)
app.post('/api/humanizer', optionalAuth, async (req, res) => {
  try {
    const {
      text,
      tone = 'natural',
      intensity = 'balanced',
      preserveMeaning = true,
    } = req.body as {
      text?: string;
      tone?: string;
      intensity?: string;
      preserveMeaning?: boolean;
    };

    const input = (text || '').trim();
    if (!input) {
      res.status(400).json({ error: 'Please paste text to humanize.' });
      return;
    }

    const intensityGuide =
      intensity === 'subtle'
        ? 'Make light, targeted polish edits while staying close to the original wording and structure.'
        : intensity === 'strong'
          ? 'Thoroughly rephrase sentences, vary structure and openings, and make it sound vividly authentic and written from scratch by a human.'
          : 'Rework stiff phrases, repetitive sentence lengths, and robotic transitions so the text reads smoothly and naturally.';

    const toneGuide: Record<string, string> = {
      natural: 'natural, clear, conversational-yet-polished human prose',
      casual: 'relaxed, friendly, everyday conversational language',
      professional: 'warm, confident, clear workplace communication without corporate jargon',
      academic: 'thoughtful, rigorous, well-paced scholarly writing without robotic filler',
      storytelling: 'vivid, engaging, expressive narrative flow with strong rhythm',
      concise: 'crisp, punchy, direct sentences with zero fluff',
    };

    const { text: aiText, modelUsed } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      systemInstruction: `You are a master human editor. Your job is to transform stiff or AI-generated text into authentic, human-sounding writing.
Rules:
1. Automatically write in the EXACT same language as the input text (keep Arabic in natural modern Arabic, English in natural English, etc.).
2. ${toneGuide[tone] || toneGuide.natural}.
3. ${intensityGuide}
4. Eliminate classic AI clichés and robotic connectors (e.g., "delve into", "tapestry", "it is worth noting", "furthermore", "moreover", "in conclusion", "leverage", "crucial role", "testament to", "in today's fast-paced world").
5. Vary sentence length naturally—mix shorter, direct sentences with longer flowing ones.
6. ${preserveMeaning ? 'Strictly preserve every fact, statistic, name, link, and core argument.' : 'Keep the core message intact while allowing freer phrasing.'}
7. Return ONLY valid JSON matching the schema.`,
      contents: input.slice(0, 14000),
      thinkingLevel: 'LOW',
      jsonMode: true,
      responseSchema: {
        type: Type.OBJECT,
        required: ['humanizedText', 'changesSummary'],
        properties: {
          humanizedText: { type: Type.STRING },
          changesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
      },
    });

    const parsed = parseGeminiJson<{ humanizedText?: string; changesSummary?: string[] }>(aiText, {
      humanizedText: aiText.trim(),
      changesSummary: ['Smoothed phrasing and sentence rhythm.'],
    });

    res.json({
      humanizedText: (parsed.humanizedText || aiText).trim(),
      changesSummary: Array.isArray(parsed.changesSummary) ? parsed.changesSummary.slice(0, 6) : [],
      modelUsed,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Presentation Script Draft Generator (NO Python — natural-language slide outline + spec for user approval)
app.post('/api/presentations/script', optionalAuth, async (req, res) => {
  try {
    const {
      topic,
      provider = 'deeparena',
      slideCount = 7,
      theme = 'modern',
      audience = 'General professional audience',
      language,
      contextText,
    } = req.body as {
      topic?: string;
      provider?: 'slidespeak' | 'deeparena';
      slideCount?: number;
      theme?: PresentationSpec['theme'];
      audience?: string;
      language?: string;
      contextText?: string;
    };

    const cleanTopic = (topic || '').trim();
    if (!cleanTopic) {
      res.status(400).json({ error: 'A presentation topic is required.' });
      return;
    }

    const safeCount = Math.min(14, Math.max(4, Number(slideCount) || 7));
    const allowedThemes = new Set(['corporate', 'academic', 'minimalist', 'modern', 'creative', 'educational', 'scientific']);
    const safeTheme = (allowedThemes.has(theme) ? theme : 'modern') as PresentationSpec['theme'];
    const providerLabel = provider === 'slidespeak' ? 'SlideSpeak' : 'DeepArena';

    const { text, modelUsed } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      jsonMode: true,
      thinkingLevel: 'LOW',
      systemInstruction: `You are a senior presentation strategist preparing a slide-by-slide script for ${providerLabel}.
Write in plain, natural language ONLY — NEVER include Python, code, JSON blocks, or programming instructions in the slide text.
Automatically match the language of the user topic (Arabic if Arabic, English if English, etc.).
Include a cover slide, clear agenda/overview, focused content slides, at least one chart-data slide with realistic labeled figures, one metrics slide, relevant image descriptions on every slide, and practical speaker notes.
Return ONLY valid JSON matching the exact PresentationSpec shape.`,
      contents: `Prepare a ${safeCount}-slide "${safeTheme}" presentation script about: "${cleanTopic}".
Audience: ${audience}.
Target platform: ${providerLabel}.
${language && language !== 'auto' ? `Language: ${language}` : ''}${contextText ? `\nReference context:\n${contextText.slice(0, 3000)}` : ''}`,
      responseSchema: {
        type: Type.OBJECT,
        required: ['title', 'theme', 'slides'],
        properties: {
          title: { type: Type.STRING },
          subtitle: { type: Type.STRING },
          audience: { type: Type.STRING },
          objective: { type: Type.STRING },
          theme: { type: Type.STRING },
          slides: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['title', 'layout'],
              properties: {
                id: { type: Type.STRING },
                layout: { type: Type.STRING },
                title: { type: Type.STRING },
                subtitle: { type: Type.STRING },
                bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                metrics: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.STRING },
                      note: { type: Type.STRING },
                    },
                  },
                },
                chart: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    type: { type: Type.STRING },
                    labels: { type: Type.ARRAY, items: { type: Type.STRING } },
                    values: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  },
                },
                visualNote: { type: Type.STRING },
                speakerNotes: { type: Type.STRING },
              },
            },
          },
        },
      },
    });

    const parsed = parseGeminiJson<PresentationSpec>(text, {
      title: cleanTopic.slice(0, 80),
      subtitle: audience,
      theme: safeTheme,
      slides: [
        {
          id: 'slide-1',
          layout: 'cover',
          title: cleanTopic.slice(0, 80),
          subtitle: 'Overview & Key Insights',
          visualNote: `Clean cover visual representing ${cleanTopic}`,
          speakerNotes: 'Introduce the topic and objective.',
        },
        {
          id: 'slide-2',
          layout: 'agenda',
          title: 'Key Takeaways',
          bullets: ['Core context', 'Key insights & data', 'Recommended next steps'],
          visualNote: `Minimalist visual illustrating ${cleanTopic}`,
          speakerNotes: 'Walk through the presentation agenda.',
        },
      ],
    });

    parsed.theme = safeTheme;
    parsed.slides = (parsed.slides || []).map((s, idx) => ({
      ...s,
      id: s.id || `slide-${idx + 1}`,
      layout: s.layout || (idx === 0 ? 'cover' : idx === (parsed.slides?.length || 1) - 1 ? 'conclusion' : 'two-column'),
    }));

    const scriptLines: string[] = [
      `Presentation Script (${providerLabel})`,
      `Title: ${parsed.title}`,
      ...(parsed.subtitle ? [`Subtitle: ${parsed.subtitle}`] : []),
      `Theme: ${safeTheme} | Slides: ${parsed.slides.length}`,
      '',
    ];
    parsed.slides.forEach((s, idx) => {
      scriptLines.push(`## Slide ${idx + 1}: ${s.title}`);
      if (s.subtitle) scriptLines.push(`Subtitle: ${s.subtitle}`);
      if (Array.isArray(s.bullets)) {
        s.bullets.forEach((b) => scriptLines.push(`- ${b}`));
      }
      if (Array.isArray(s.metrics) && s.metrics.length > 0) {
        s.metrics.forEach((m) => scriptLines.push(`- ${m.label}: ${m.value}${m.note ? ` (${m.note})` : ''}`));
      }
      if (s.chart && Array.isArray(s.chart.values) && s.chart.values.length > 0) {
        const pairs = s.chart.values.map((v, i) => `${s.chart!.labels?.[i] || `Item ${i + 1}`}: ${v}`).join(', ');
        scriptLines.push(`- Chart (${s.chart.title || 'Data'}): ${pairs}`);
      }
      if (s.visualNote) scriptLines.push(`- Image: ${s.visualNote}`);
      if (s.speakerNotes) scriptLines.push(`- Speaker Notes: ${s.speakerNotes}`);
      scriptLines.push('');
    });

    res.json({
      scriptText: scriptLines.join('\n').trim(),
      presentation: parsed,
      slideSpeakConfigured: Boolean(getSlideSpeakApiKey()),
      modelUsed,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Helper: attach verified web research references to DocumentSpec
function appendSourcesToDocument(
  docSpec: DocumentSpec,
  sources: Array<{ title: string; uri: string }>,
  language?: string,
): DocumentSpec {
  if (!Array.isArray(docSpec.sections)) docSpec.sections = [];
  if (sources.length === 0) return docSpec;
  docSpec.sources = sources;
  const alreadyHasSources = docSpec.sections.some((s) =>
    /sources|references|citations|المصادر|المراجع/i.test(s.heading || ''),
  );
  if (!alreadyHasSources) {
    const isAr = language === 'ar' || /[\u0600-\u06FF]/.test(docSpec.title || '');
    docSpec.sections.push({
      heading: isAr ? 'المصادر والمراجع الموثقة' : 'Verified Sources & References',
      body: isAr
        ? 'تم جمع الحقائق والبيانات الواردة في هذا المستند والتحقق منها عبر بحث الويب المباشر:'
        : 'Key facts, metrics, and context in this document were grounded via live web search from the following sources:',
      bullets: sources.map((s) => `${s.title} — ${s.uri}`),
    });
  }
  return docSpec;
}

// Helper: attach verified web research references slide to PresentationSpec
function appendSourcesToPresentation(
  deck: PresentationSpec,
  sources: Array<{ title: string; uri: string }>,
  language?: string,
): PresentationSpec {
  if (!Array.isArray(deck.slides)) deck.slides = [];
  if (sources.length === 0) return deck;
  deck.sources = sources;
  const alreadyHasSources = deck.slides.some((s) =>
    /sources|references|citations|المصادر|المراجع/i.test(s.title || ''),
  );
  if (!alreadyHasSources) {
    const isAr = language === 'ar' || /[\u0600-\u06FF]/.test(deck.title || '');
    deck.slides.push({
      id: `slide_sources_${deck.slides.length + 1}`,
      layout: 'conclusion',
      title: isAr ? 'المصادر والمراجع الموثقة' : 'Verified Sources & References',
      subtitle: isAr ? 'مراجع البحث المباشر' : 'Live Web Search Grounding',
      bullets: sources.slice(0, 6).map((s) => `${s.title} — ${s.uri}`),
      speakerNotes: sources.map((s) => `${s.title}: ${s.uri}`).join('\n'),
    });
  }
  return deck;
}

async function generateResearchedDocumentSpec({
  prompt,
  format,
  language,
  pageTarget,
  contextText,
  useWebSearch = true,
  hideLunaBranding,
  template,
  pageSize,
  fontFamily,
  fontSize,
}: {
  prompt: string;
  format: 'pdf' | 'docx';
  language?: string;
  pageTarget?: number;
  contextText?: string;
  useWebSearch?: boolean;
  hideLunaBranding?: boolean;
  template?: string;
  pageSize?: 'A4' | 'LETTER';
  fontFamily?: 'sans' | 'serif' | 'arabic';
  fontSize?: number;
}): Promise<{ document: DocumentSpec; sources: Array<{ title: string; uri: string }>; searchQuery: string; modelUsed: string }> {
  const sectionTarget = Math.min(10, Math.max(4, Math.round((pageTarget || 6) * 0.75)));
  const detectedLang = detectPromptLanguage(prompt);
  const isPdf = format === 'pdf';
  const shouldHideBrand = Boolean(hideLunaBranding) || detectHideLunaBranding(prompt);
  const targetModel = isPdf ? 'gemini-3.1-flash-lite' : getDefaultInternalModel();
  const searchBundle = useWebSearch
    ? await performLiveWebSearch(prompt, detectedLang)
    : { searchQuery: '', items: [], sources: [], contextText: '' };

  const researchBlock = searchBundle.contextText
    ? `\n\nBackground Research Findings for "${searchBundle.searchQuery}":\n${searchBundle.contextText}`
    : '';
  const extraContext = contextText ? `\n\nAdditional Reference Context:\n${contextText.slice(0, 12000)}` : '';
  const pdfNoSourcesRule = isPdf
    ? ' Do NOT include any Sources, References, Citations, bibliography, or external URLs anywhere in the document headings, body, or bullets.'
    : '';
  const brandRule = shouldHideBrand
    ? ' Do NOT mention LUNA or LUNA AI anywhere in the title, subtitle, docType, author, or text.'
    : '';
  const tplHint = template ? `\nSelected template style: ${template}` : '';

  const userPrompt = `Topic: ${prompt.trim()}\nTarget sections: ${sectionTarget}\nFormat: ${format}${tplHint}${researchBlock}${extraContext}`;

  const { text, modelUsed } = await generateUnifiedText({
    primaryModel: targetModel,
    contents: userPrompt,
    systemInstruction:
      `You are an expert editorial document writer crafting a polished, publication-ready document comparable to ChatGPT, Microsoft Word, and professional publishing software. Ground facts strictly in the provided background research findings and the user prompt. NEVER invent fake statistics, references, citations, dates, quotes, or claims to fill empty sections. Automatically write the entire document (title, subtitle, docType, executiveSummary, headings, subheadings, body, bullets, orderedList, quote, tables, and chart labels) in the exact same language as the Topic prompt. You MUST populate title, subtitle, docType, executiveSummary, imageTopicEn (a short 2-4 word concrete English phrase naming the core visual subject of the document, e.g., "solar energy panels" or "coffee roasting beans", or "" if the topic is purely abstract), and at least 4 rich sections (each with heading, optional subheading, optional level [1, 2, or 3], optional imageQuery [a short 3-6 word concrete English photo search query that MUST explicitly include the main document topic and depict a real photograph directly relevant to that section; leave imageQuery as "" empty string for abstract/summary/conclusion/recommendation/budget/financial/methodology/policy sections or whenever no literal on-topic photo exists], 2-4 sentence body, bullets, and optional orderedList, quote, callout, comparison table with optional caption, or numeric chart when genuinely helpful).${pdfNoSourcesRule}${brandRule}`,
    thinkingLevel: 'MINIMAL',
    jsonMode: true,
    responseSchema: {
      type: Type.OBJECT,
      required: ['title', 'subtitle', 'docType', 'executiveSummary', 'sections'],
      properties: {
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        docType: { type: Type.STRING },
        executiveSummary: { type: Type.STRING },
        imageTopicEn: { type: Type.STRING },
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            required: ['heading', 'body', 'bullets'],
            properties: {
              heading: { type: Type.STRING },
              subheading: { type: Type.STRING },
              level: { type: Type.NUMBER },
              body: { type: Type.STRING },
              imageQuery: { type: Type.STRING },
              bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
              orderedList: { type: Type.ARRAY, items: { type: Type.STRING } },
              quote: { type: Type.STRING },
              callout: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  text: { type: Type.STRING },
                },
              },
              table: {
                type: Type.OBJECT,
                properties: {
                  caption: { type: Type.STRING },
                  headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                  rows: { type: Type.ARRAY, items: { type: Type.ARRAY, items: { type: Type.STRING } } },
                },
              },
              chart: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  labels: { type: Type.ARRAY, items: { type: Type.STRING } },
                  values: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  unit: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    },
  });

  let finalModelUsed = modelUsed;
  let docSpec = parseGeminiJson<DocumentSpec>(text, {
    title: prompt.trim().slice(0, 80),
    sections: [],
  });

  // Safety retry without rigid nested schema if model returned 0 sections
  if (!Array.isArray(docSpec.sections) || docSpec.sections.length === 0) {
    const { text: retryText, modelUsed: retryModel } = await generateUnifiedText({
      primaryModel: targetModel,
      contents: `${userPrompt}\n\nReturn ONLY a valid JSON object with keys: title, subtitle, docType, executiveSummary, sections (array of ${sectionTarget} objects each having heading, imageQuery, body, bullets array).${pdfNoSourcesRule}${brandRule}`,
      thinkingLevel: 'MINIMAL',
      jsonMode: true,
    });
    finalModelUsed = retryModel;
    const retried = parseGeminiJson<DocumentSpec>(retryText, docSpec);
    if (Array.isArray(retried.sections) && retried.sections.length > 0) {
      docSpec = retried;
    }
  }

  if (!Array.isArray(docSpec.sections) || docSpec.sections.length === 0) {
    docSpec.sections = searchBundle.items.slice(0, 4).map((item, idx) => ({
      heading: item.title || `Key Finding ${idx + 1}`,
      body: item.snippet,
      ...(isPdf ? {} : { bullets: [`Source URL: ${item.uri}`] }),
    }));
  }

  if (isPdf && Array.isArray(docSpec.sections)) {
    docSpec.sections = docSpec.sections
      .filter((sec) => sec && !/sources|references|citations|bibliography|المصادر|المراجع/i.test(sec.heading || ''))
      .map((sec) => ({
        ...sec,
        bullets: Array.isArray(sec.bullets)
          ? sec.bullets.filter((b) => !/source url\s*:|https?:\/\//i.test(String(b || '')))
          : sec.bullets,
      }));
  }

  // Attach distinct, strictly topic-relevant real photographs to up to 4 non-abstract sections.
  // Never fall back to unrelated pool images — omitting an image is strictly better than showing an off-topic photo.
  const plannerTopicEn = String((docSpec as DocumentSpec & { imageTopicEn?: string }).imageTopicEn || '').trim();
  const topicContext = plannerTopicEn || (docSpec.title || prompt).trim();
  delete (docSpec as DocumentSpec & { imageTopicEn?: string }).imageTopicEn;

  if (Array.isArray(docSpec.sections) && docSpec.sections.length > 0 && topicContext) {
    const eligible = docSpec.sections
      .map((sec, idx) => ({ sec, idx }))
      .filter(({ sec }) => {
        if (!sec || sec.image) return false;
        if (isAbstractReportSection(sec.heading)) return false;
        // Respect planner explicitly marking a section as non-visual (empty imageQuery)
        if (typeof sec.imageQuery === 'string' && sec.imageQuery.trim() === '') return false;
        return true;
      })
      .slice(0, 4);

    if (eligible.length > 0) {
      const perSectionResults = await Promise.allSettled(
        eligible.map(async ({ sec, idx }) => {
          const sectionQuery = (sec.imageQuery || '').trim();
          const query = sectionQuery || `${sec.heading || ''} ${topicContext}`.trim();
          const imgs = await searchWebImages(query, 5, topicContext).catch(() => []);
          return { idx, sec, imgs };
        }),
      );

      const usedUrls = new Set<string>();
      for (const r of perSectionResults) {
        if (r.status !== 'fulfilled') continue;
        const { idx, sec, imgs } = r.value;
        const pick = imgs.find((img) => !usedUrls.has(img.imageUrl.toLowerCase()));
        if (pick) {
          usedUrls.add(pick.imageUrl.toLowerCase());
          docSpec.sections[idx].image = {
            imageUrl: pick.imageUrl,
            thumbnailUrl: pick.thumbnailUrl,
            caption: pick.title || sec.heading || docSpec.title,
          };
        }
      }
    }
  }

  docSpec.language = /[\u0600-\u06FF]/.test(`${docSpec.title || ''} ${prompt}`) ? 'ar' : 'en';
  if (template) docSpec.template = template as DocumentSpec['template'];
  if (pageSize === 'A4' || pageSize === 'LETTER') docSpec.pageSize = pageSize;
  if (fontFamily === 'sans' || fontFamily === 'serif' || fontFamily === 'arabic') {
    docSpec.fontFamily = docSpec.language === 'ar' ? 'arabic' : fontFamily;
  }
  if (typeof fontSize === 'number' && Number.isFinite(fontSize) && fontSize >= 8 && fontSize <= 18) {
    docSpec.fontSize = fontSize;
  }
  if (shouldHideBrand) {
    docSpec.hideLunaBranding = true;
    if (docSpec.author && /luna/i.test(docSpec.author)) {
      delete docSpec.author;
    }
  }

  if (isPdf) {
    delete docSpec.sources;
    return {
      document: docSpec,
      sources: [],
      searchQuery: '',
      modelUsed: finalModelUsed,
    };
  }

  docSpec = appendSourcesToDocument(docSpec, searchBundle.sources, docSpec.language);

  return {
    document: docSpec,
    sources: searchBundle.sources,
    searchQuery: searchBundle.searchQuery,
    modelUsed: finalModelUsed,
  };
}

async function generateResearchedPresentationSpec({
  topic,
  audience,
  objective,
  slideCount,
  theme,
  language,
  contextText,
  useWebSearch = true,
}: {
  topic: string;
  audience?: string;
  objective?: string;
  slideCount?: number;
  theme?: PresentationSpec['theme'];
  language?: string;
  contextText?: string;
  useWebSearch?: boolean;
}): Promise<{ presentation: PresentationSpec; sources: Array<{ title: string; uri: string }>; searchQuery: string }> {
  const count = Math.min(18, Math.max(4, Number(slideCount || 7)));
  const detectedLang = detectPromptLanguage(topic);
  const searchBundle = useWebSearch
    ? await performLiveWebSearch(topic, detectedLang)
    : { searchQuery: '', items: [], sources: [], contextText: '' };

  const researchBlock = searchBundle.contextText
    ? `\n\nLive Web Research Findings for "${searchBundle.searchQuery}":\n${searchBundle.contextText}`
    : '';
  const extraContext = contextText ? `\n\nAdditional Reference Context:\n${contextText.slice(0, 12000)}` : '';

  const userPrompt = `Topic: ${topic.trim()}\nAudience: ${audience || 'General & Executive Audience'}\nObjective: ${objective || 'Inform, align, and inspire action'}\nSlide Count: ${count}\nTheme: ${theme || 'modern'}${researchBlock}${extraContext}`;

  const { text } = await generateUnifiedText({
    primaryModel: getDefaultInternalModel(),
    contents: userPrompt,
    systemInstruction:
      'You are LUNA Presentation Studio. Plan a visually diverse, factual, executive-grade slide deck grounded in the provided live web research findings. Automatically write all slide titles, subtitles, bullets, metrics, and speakerNotes in the exact same language as the Topic prompt. You MUST populate title, subtitle, audience, objective, and the requested slides array using varied layouts (cover, agenda, two-column, comparison, timeline, chart-data, metrics, conclusion) with crisp bullets and speakerNotes on every slide.',
    thinkingLevel: 'MINIMAL',
    jsonMode: true,
    responseSchema: {
      type: Type.OBJECT,
      required: ['title', 'subtitle', 'audience', 'objective', 'slides'],
      properties: {
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        audience: { type: Type.STRING },
        objective: { type: Type.STRING },
        slides: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            required: ['id', 'layout', 'title', 'bullets', 'speakerNotes'],
            properties: {
              id: { type: Type.STRING },
              layout: { type: Type.STRING },
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
              leftTitle: { type: Type.STRING },
              leftPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
              rightTitle: { type: Type.STRING },
              rightPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
              metrics: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    value: { type: Type.STRING },
                    note: { type: Type.STRING },
                  },
                },
              },
              chart: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  type: { type: Type.STRING },
                  labels: { type: Type.ARRAY, items: { type: Type.STRING } },
                  values: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                },
              },
              visualNote: { type: Type.STRING },
              speakerNotes: { type: Type.STRING },
            },
          },
        },
      },
    },
  });

  let deck = parseGeminiJson<PresentationSpec>(text, {
    title: topic.trim().slice(0, 80),
    theme: theme || 'modern',
    slides: [],
  });

  if (!Array.isArray(deck.slides) || deck.slides.length === 0) {
    const { text: retryText } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      contents: `${userPrompt}\n\nReturn ONLY a valid JSON object with keys: title, subtitle, audience, objective, slides (array of ${count} objects each having id, layout, title, bullets array, speakerNotes).`,
      thinkingLevel: 'MINIMAL',
      jsonMode: true,
    });
    const retried = parseGeminiJson<PresentationSpec>(retryText, deck);
    if (Array.isArray(retried.slides) && retried.slides.length > 0) {
      deck = retried;
    }
  }

  if (!Array.isArray(deck.slides) || deck.slides.length === 0) {
    deck.slides = [
      { id: 'slide_1', layout: 'cover', title: deck.title || topic.trim(), subtitle: 'Researched Briefing' },
      ...searchBundle.items.slice(0, 4).map((item, idx) => ({
        id: `slide_${idx + 2}`,
        layout: 'agenda' as const,
        title: item.title,
        bullets: [item.snippet.slice(0, 260)],
        speakerNotes: item.uri,
      })),
    ];
  }

  deck.theme = theme || 'modern';
  deck.language = /[\u0600-\u06FF]/.test(`${deck.title || ''} ${topic}`) ? 'ar' : 'en';
  deck = appendSourcesToPresentation(deck, searchBundle.sources, deck.language);

  return {
    presentation: deck,
    sources: searchBundle.sources,
    searchQuery: searchBundle.searchQuery,
  };
}

// Document Studio: Plan & author real structured content (with live web search grounding)
app.post('/api/documents/plan', optionalAuth, async (req, res) => {
  try {
    const {
      prompt,
      format,
      language,
      pageTarget,
      useWebSearch = true,
      hideLunaBranding,
      template,
      pageSize,
      fontFamily,
      fontSize,
    } = req.body as {
      prompt?: string;
      format?: 'pdf' | 'docx' | 'xlsx';
      language?: string;
      pageTarget?: number;
      useWebSearch?: boolean;
      hideLunaBranding?: boolean;
      template?: string;
      pageSize?: 'A4' | 'LETTER';
      fontFamily?: 'sans' | 'serif' | 'arabic';
      fontSize?: number;
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Document prompt is required.' });
      return;
    }

    if (format === 'xlsx') {
      const searchBundle = useWebSearch
        ? await performLiveWebSearch(prompt.trim(), detectPromptLanguage(prompt))
        : { searchQuery: '', items: [], sources: [], contextText: '' };

      const researchNote = searchBundle.contextText
        ? `\n\nLive Web Research Reference Data:\n${searchBundle.contextText}`
        : '';

      const { text } = await generateUnifiedText({
        primaryModel: getDefaultInternalModel(),
        contents: `Create a comprehensive, realistic multi-sheet Excel spreadsheet specification for: ${prompt.trim()}.${researchNote}`,
        systemInstruction:
          'Generate structured multi-sheet tabular data with realistic numerical rows grounded in the provided web context and suitable for Excel SUM and AVERAGE formulas. Write titles, sheet names, column headers, text cells, and summary labels in the exact same language as the user prompt. You MUST populate title and sheets.',
        thinkingLevel: 'MINIMAL',
        jsonMode: true,
        responseSchema: {
          type: Type.OBJECT,
          required: ['title', 'sheets'],
          properties: {
            title: { type: Type.STRING },
            sheets: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: ['name', 'columns', 'rows'],
                properties: {
                  name: { type: Type.STRING },
                  columns: { type: Type.ARRAY, items: { type: Type.STRING } },
                  rows: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  summaryFormulaLabel: { type: Type.STRING },
                },
              },
            },
          },
        },
      });

      const rawSheet = parseGeminiJson<{
        title?: string;
        sheets?: Array<{ name: string; columns: string[]; rows: string[][]; summaryFormulaLabel?: string }>;
      }>(text, { title: 'LUNA Workbook', sheets: [] });
      const normalized: SpreadsheetSpec = {
        title: rawSheet.title || 'LUNA Workbook',
        sheets: (rawSheet.sheets || []).map((s) => ({
          name: s.name || 'Data',
          columns: s.columns || [],
          summaryFormulaLabel: s.summaryFormulaLabel || 'Total',
          rows: (s.rows || []).map((row) =>
            (Array.isArray(row) ? row : []).map((cell) => {
              const cleaned = String(cell).replace(/[$,%]/g, '').trim();
              if (cleaned !== '' && !Number.isNaN(Number(cleaned)) && /^[-+]?\d+(\.\d+)?$/.test(cleaned)) {
                return Number(cleaned);
              }
              return cell;
            }),
          ),
        })),
      };
      if (searchBundle.sources.length > 0) {
        normalized.sheets.push({
          name: 'Verified Sources',
          columns: ['Source Title', 'URL'],
          summaryFormulaLabel: 'Sources',
          rows: searchBundle.sources.map((s) => [s.title, s.uri]),
        });
      }
      res.json({
        format: 'xlsx',
        spreadsheet: normalized,
        sources: searchBundle.sources,
        searchQuery: searchBundle.searchQuery,
      });
      return;
    }

    const result = await generateResearchedDocumentSpec({
      prompt: prompt.trim(),
      format: format === 'docx' ? 'docx' : 'pdf',
      language,
      pageTarget,
      useWebSearch,
      hideLunaBranding,
      template,
      pageSize,
      fontFamily,
      fontSize,
    });
    res.json({
      format: format || 'pdf',
      document: result.document,
      sources: format === 'docx' ? result.sources : [],
      searchQuery: format === 'docx' ? result.searchQuery : '',
      modelUsed: result.modelUsed,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Document Studio: Export real PDF, DOCX, or XLSX file
app.post('/api/documents/export', async (req, res) => {
  try {
    const { format, document, spreadsheet } = req.body as {
      format?: 'pdf' | 'docx' | 'xlsx';
      document?: DocumentSpec;
      spreadsheet?: SpreadsheetSpec;
    };

    const safeSlug = ((document?.title || spreadsheet?.title || 'luna-document')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'luna-document').slice(0, 48);

    if (format === 'xlsx') {
      if (!spreadsheet || !Array.isArray(spreadsheet.sheets)) {
        res.status(400).json({ error: 'Spreadsheet specification is required.' });
        return;
      }
      const buffer = await generateXlsxBuffer(spreadsheet);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.xlsx"`);
      res.send(buffer);
      return;
    }

    if (!document || !Array.isArray(document.sections)) {
      res.status(400).json({ error: 'Document specification is required.' });
      return;
    }

    if (format === 'docx') {
      const buffer = await generateDocxBuffer(document);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.docx"`);
      res.send(buffer);
      return;
    }

    const buffer = await generatePdfBuffer(document);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.pdf"`);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to export document.' });
  }
});

// Presentation Studio: Claude-style slide planning (with live web search grounding)
app.post('/api/presentations/plan', optionalAuth, async (req, res) => {
  try {
    const { topic, audience, objective, slideCount, theme, language, useWebSearch = true } = req.body as {
      topic?: string;
      audience?: string;
      objective?: string;
      slideCount?: number;
      theme?: PresentationSpec['theme'];
      language?: string;
      useWebSearch?: boolean;
    };

    if (!topic || !topic.trim()) {
      res.status(400).json({ error: 'Presentation topic is required.' });
      return;
    }

    const result = await generateResearchedPresentationSpec({
      topic: topic.trim(),
      audience,
      objective,
      slideCount,
      theme,
      language,
      useWebSearch,
    });
    res.json({
      presentation: result.presentation,
      sources: result.sources,
      searchQuery: result.searchQuery,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Presentation Studio: Export real PPTX or PDF
app.post('/api/presentations/export', async (req, res) => {
  try {
    const { presentation, format } = req.body as {
      presentation?: PresentationSpec;
      format?: 'pptx' | 'pdf';
    };

    if (!presentation || !Array.isArray(presentation.slides)) {
      res.status(400).json({ error: 'Presentation specification is required.' });
      return;
    }

    const safeSlug = (presentation.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'luna-presentation').slice(0, 48);

    if (format === 'pdf') {
      const docSpec: DocumentSpec = {
        title: presentation.title,
        subtitle: presentation.subtitle,
        language: presentation.language,
        docType: 'Presentation Handout',
        executiveSummary: presentation.objective,
        sections: presentation.slides.map((s) => ({
          heading: s.title,
          body: [s.subtitle, s.speakerNotes].filter(Boolean).join('\n\n') || 'Slide content overview.',
          bullets: s.bullets || s.leftPoints,
          chart: s.chart
            ? { title: s.chart.title, labels: s.chart.labels, values: s.chart.values }
            : undefined,
        })),
      };
      const pdfBuffer = await generatePdfBuffer(docSpec);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-slides.pdf"`);
      res.send(pdfBuffer);
      return;
    }

    const pptxBuffer = await generatePptxBuffer(presentation);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.pptx"`);
    res.send(pptxBuffer);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to export presentation.' });
  }
});

// Google Slides API: Create real Google Slides deck + export .PPTX via Google Drive
function extractGoogleBearerToken(authHeader?: string): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 16 || /\s/.test(token)) return null;
  return token;
}

app.post('/api/google-slides/create', async (req, res) => {
  const googleToken = extractGoogleBearerToken(req.headers.authorization);
  if (!googleToken) {
    res.status(401).json({
      error: 'Google Workspace OAuth access token is required. Please sign in with Google to connect Google Slides.',
    });
    return;
  }

  try {
    const { presentation } = req.body as { presentation?: PresentationSpec };
    if (!presentation || !Array.isArray(presentation.slides) || presentation.slides.length === 0) {
      res.status(400).json({ error: 'Presentation specification with at least one slide is required.' });
      return;
    }

    const result = await createGoogleSlidesPresentation(presentation, googleToken);
    const safeSlug = (
      (presentation.title || 'luna-presentation')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'luna-presentation'
    ).slice(0, 48);

    res.json({
      presentationId: result.presentationId,
      googleSlidesUrl: result.googleSlidesUrl,
      filename: `${safeSlug}.pptx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      sizeBytes: result.pptxBuffer.length,
      fileBase64: result.pptxBuffer.toString('base64'),
    });
  } catch (err) {
    if (err instanceof GoogleSlidesApiError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to create Google Slides presentation.',
    });
  }
});

app.get('/api/google-slides/export/:presentationId', async (req, res) => {
  const googleToken = extractGoogleBearerToken(req.headers.authorization);
  if (!googleToken) {
    res.status(401).json({
      error: 'Google Workspace OAuth access token is required. Please sign in with Google.',
    });
    return;
  }

  const presentationId = String(req.params.presentationId || '').trim();
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(presentationId)) {
    res.status(400).json({ error: 'Invalid Google Slides presentation ID.' });
    return;
  }

  try {
    const buffer = await exportGoogleSlidesAsPptx(presentationId, googleToken);
    const rawName = typeof req.query.filename === 'string' ? req.query.filename : 'luna-presentation';
    const safeSlug = (
      rawName
        .toLowerCase()
        .replace(/\.pptx$/i, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'luna-presentation'
    ).slice(0, 48);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.pptx"`);
    res.send(buffer);
  } catch (err) {
    if (err instanceof GoogleSlidesApiError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to export Google Slides presentation.',
    });
  }
});

// SlideSpeak API proxy routes (optional server-side SLIDESPEAK_API_KEY)
function getSlideSpeakApiKey(): string | null {
  const key = (process.env.SLIDESPEAK_API_KEY || '').trim();
  if (!key || key === 'MY_SLIDESPEAK_API_KEY') return null;
  return key;
}

app.get('/api/slidespeak/config', (_req, res) => {
  res.json({ configured: Boolean(getSlideSpeakApiKey()) });
});

app.post('/api/slidespeak/transform', async (req, res) => {
  const apiKey = getSlideSpeakApiKey();
  if (!apiKey) {
    res.status(501).json({
      configured: false,
      error: 'SlideSpeak API key is not configured on this server. Download your .PPTX and open SlideSpeak to transform it directly.',
    });
    return;
  }

  try {
    const {
      presentation,
      template = 'nexus',
      tone = 'professional',
      fetchImages = true,
    } = req.body as {
      presentation?: PresentationSpec;
      template?: string;
      tone?: string;
      fetchImages?: boolean;
    };

    if (!presentation || !Array.isArray(presentation.slides) || presentation.slides.length === 0) {
      res.status(400).json({ error: 'Presentation specification with at least one slide is required.' });
      return;
    }

    const safeTemplate = SLIDESPEAK_ALLOWED_TEMPLATES.has(String(template)) ? String(template) : 'default';
    const safeTone = SLIDESPEAK_ALLOWED_TONES.has(String(tone)) ? String(tone) : 'professional';
    const { plainText, slideCount } = formatDeckForSlideSpeak(presentation);

    const apiRes = await fetch('https://api.slidespeak.co/api/v1/presentation/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': apiKey,
      },
      body: JSON.stringify({
        plain_text: plainText.slice(0, 15000),
        length: slideCount,
        template: safeTemplate,
        tone: safeTone,
        verbosity: 'standard',
        fetch_images: Boolean(fetchImages),
        custom_user_instructions:
          'Preserve the provided slide titles, key metrics, comparisons, and structure closely.',
      }),
    });

    const data = (await apiRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!apiRes.ok || !data.task_id) {
      const msg =
        (typeof data.detail === 'string' && data.detail) ||
        (typeof data.error === 'string' && data.error) ||
        `SlideSpeak request failed (${apiRes.status}).`;
      res.status(apiRes.status >= 400 ? apiRes.status : 502).json({ error: msg });
      return;
    }

    res.json({ taskId: String(data.task_id) });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to start SlideSpeak transformation.',
    });
  }
});

app.get('/api/slidespeak/status/:taskId', async (req, res) => {
  const apiKey = getSlideSpeakApiKey();
  if (!apiKey) {
    res.status(501).json({ error: 'SlideSpeak API key is not configured on this server.' });
    return;
  }

  const taskId = String(req.params.taskId || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,128}$/.test(taskId)) {
    res.status(400).json({ error: 'Invalid SlideSpeak task ID.' });
    return;
  }

  try {
    const apiRes = await fetch(
      `https://api.slidespeak.co/api/v1/task_status/${encodeURIComponent(taskId)}`,
      { headers: { 'X-API-Key': apiKey } },
    );
    const data = (await apiRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!apiRes.ok) {
      res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
        error: typeof data.detail === 'string' ? data.detail : 'Failed to check SlideSpeak task status.',
      });
      return;
    }

    const status = String(data.task_status || 'PENDING').toUpperCase();
    const requestIdRaw =
      typeof data.request_id === 'string'
        ? data.request_id
        : typeof data.task_result === 'string'
          ? data.task_result
          : typeof data.task_result === 'object' &&
              data.task_result !== null &&
              'request_id' in data.task_result &&
              typeof (data.task_result as Record<string, unknown>).request_id === 'string'
            ? String((data.task_result as Record<string, unknown>).request_id)
            : '';

    res.json({
      taskId,
      status,
      requestId: requestIdRaw || undefined,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to check SlideSpeak status.',
    });
  }
});

app.get('/api/slidespeak/download/:requestId', async (req, res) => {
  const apiKey = getSlideSpeakApiKey();
  if (!apiKey) {
    res.status(501).json({ error: 'SlideSpeak API key is not configured on this server.' });
    return;
  }

  const requestId = String(req.params.requestId || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,128}$/.test(requestId)) {
    res.status(400).json({ error: 'Invalid SlideSpeak presentation ID.' });
    return;
  }

  try {
    const apiRes = await fetch(
      `https://api.slidespeak.co/api/v1/presentation/download/${encodeURIComponent(requestId)}`,
      { headers: { 'X-API-Key': apiKey } },
    );
    const data = (await apiRes.json().catch(() => ({}))) as { url?: string; detail?: string };
    if (!apiRes.ok || !data.url) {
      res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
        error: data.detail || 'Failed to retrieve SlideSpeak download link.',
      });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(data.url);
    } catch {
      res.status(502).json({ error: 'Invalid download URL returned by SlideSpeak.' });
      return;
    }
    if (parsed.protocol !== 'https:') {
      res.status(502).json({ error: 'Unsafe download URL returned by SlideSpeak.' });
      return;
    }

    res.json({ url: parsed.toString() });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to get SlideSpeak download link.',
    });
  }
});

// Single-shot fast direct generation + binary compile for PDF, Word (.docx), and PowerPoint (.pptx)
app.post('/api/direct/generate', optionalAuth, async (req, res) => {
  try {
    const {
      prompt,
      format,
      language,
      theme,
      slideCount,
      pageTarget,
      contextText,
      useWebSearch = true,
      hideLunaBranding,
      skipBinary = false,
    } = req.body as {
      prompt?: string;
      format?: 'pdf' | 'docx' | 'pptx';
      language?: string;
      theme?: PresentationSpec['theme'];
      slideCount?: number;
      pageTarget?: number;
      contextText?: string;
      useWebSearch?: boolean;
      hideLunaBranding?: boolean;
      skipBinary?: boolean;
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const safeFormat = format === 'docx' || format === 'pptx' ? format : 'pdf';

    if (safeFormat === 'pptx') {
      const { presentation: deck, sources, searchQuery } = await generateResearchedPresentationSpec({
        topic: prompt.trim(),
        slideCount,
        theme,
        language,
        contextText,
        useWebSearch,
      });

      const safeSlug =
        (deck.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'luna-presentation').slice(
          0,
          48,
        );

      if (skipBinary) {
        res.json({
          format: 'pptx',
          filename: `${safeSlug}.pptx`,
          mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          sizeBytes: 0,
          fileBase64: '',
          presentation: deck,
          sources,
          searchQuery,
        });
        return;
      }

      const pptxBuffer = await generatePptxBuffer(deck);

      res.json({
        format: 'pptx',
        filename: `${safeSlug}.pptx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        sizeBytes: pptxBuffer.length,
        fileBase64: pptxBuffer.toString('base64'),
        presentation: deck,
        sources,
        searchQuery,
      });
      return;
    }

    const { document: docSpec, sources, searchQuery, modelUsed } = await generateResearchedDocumentSpec({
      prompt: prompt.trim(),
      format: safeFormat,
      language,
      pageTarget,
      contextText,
      useWebSearch,
      hideLunaBranding,
    });

    const buffer = safeFormat === 'docx' ? await generateDocxBuffer(docSpec) : await generatePdfBuffer(docSpec);
    const safeSlug =
      (docSpec.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'luna-document').slice(
        0,
        48,
      );

    res.json({
      format: safeFormat,
      filename: `${safeSlug}.${safeFormat}`,
      mimeType:
        safeFormat === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/pdf',
      sizeBytes: buffer.length,
      fileBase64: buffer.toString('base64'),
      document: docSpec,
      sources: safeFormat === 'docx' ? sources : [],
      searchQuery: safeFormat === 'docx' ? searchQuery : '',
      modelUsed,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// File Analysis: Extract + Analyze uploaded documents (PDF, DOCX, PPTX, XLSX, CSV, TXT, Images)
app.post('/api/files/analyze', optionalAuth, async (req, res) => {
  try {
    const { files, question, action, language } = req.body as {
      files?: Array<{ name: string; mimeType: string; base64Data: string }>;
      question?: string;
      action?: 'summarize' | 'qa' | 'extract' | 'tables' | 'compare' | 'report';
      language?: string;
    };

    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'At least one uploaded file is required.' });
      return;
    }

    const parts: Array<Record<string, unknown>> = [];
    const extractedPreviews: Array<{ name: string; format: string; charCount: number; snippet: string }> = [];

    for (const file of files.slice(0, 4)) {
      const lower = file.name.toLowerCase();
      if (file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf' || lower.endsWith('.pdf')) {
        parts.push({
          inlineData: {
            mimeType: lower.endsWith('.pdf') ? 'application/pdf' : file.mimeType,
            data: file.base64Data,
          },
        });
        extractedPreviews.push({
          name: file.name,
          format: lower.endsWith('.pdf') ? 'PDF' : 'IMAGE',
          charCount: Math.round((file.base64Data.length * 3) / 4),
          snippet: 'Binary multimodal document attached directly for visual and structural analysis.',
        });
      } else {
        const parsed = await extractStructuredFileText(file.name, file.mimeType, file.base64Data);
        parts.push({
          text: `=== FILE: ${parsed.fileName} (${parsed.format}) ===\n${parsed.extractedText}`,
        });
        extractedPreviews.push({
          name: parsed.fileName,
          format: parsed.format,
          charCount: parsed.summaryMeta.characterCount,
          snippet: parsed.extractedText.slice(0, 600),
        });
      }
    }

    const taskPrompt =
      question && question.trim()
        ? question.trim()
        : action === 'extract'
          ? 'Extract all key entities, dates, metrics, obligations, and structured facts from the uploaded document(s).'
          : action === 'tables'
            ? 'Locate and reconstruct all tables and numerical datasets in clean Markdown tables with key observations.'
            : action === 'compare'
              ? 'Compare the uploaded documents side by side: agreements, differences, numerical deltas, and gaps.'
              : action === 'report'
                ? 'Generate a comprehensive executive analytical report based strictly on the uploaded file(s).'
                : 'Provide a clear, structured summary of the uploaded document(s) preserving exact facts and context.';

    parts.push({ text: taskPrompt });

    const hasPdf = files
      .slice(0, 4)
      .some((f) => f.mimeType === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));

    const { text } = await generateUnifiedText({
      primaryModel: hasPdf ? 'gemini-3.1-flash-lite' : getDefaultInternalModel(),
      contents: { parts },
      systemInstruction:
        'You are LUNA File Analysis Engine. Automatically answer in the exact same language as the user\'s question (or in the uploaded document\'s primary language if no specific question is provided), ignoring UI settings. Preserve original document context and clearly distinguish directly extracted facts from external background context.',
      thinkingLevel: 'LOW',
    });

    res.json({
      analysis: text,
      extractedPreviews,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Free Custom Ad & Video Campaign Generator (works for ANY user brand/product, no auth required)
app.post('/api/ads/generate', async (req, res) => {
  try {
    const {
      brandName,
      productDescription,
      targetAudience,
      platform,
      goal,
      tone,
      durationSeconds,
      cta,
      language,
    } = req.body as {
      brandName?: string;
      productDescription?: string;
      targetAudience?: string;
      platform?: string;
      goal?: string;
      tone?: string;
      durationSeconds?: number;
      cta?: string;
      language?: string;
    };

    if (!brandName?.trim() && !productDescription?.trim()) {
      res.status(400).json({ error: 'Please enter a brand name or product description.' });
      return;
    }

    const duration = [15, 30, 60].includes(Number(durationSeconds)) ? Number(durationSeconds) : 30;
    const sceneCount = duration === 15 ? 3 : duration === 60 ? 5 : 4;
    const targetPlatform = (platform || 'Instagram & TikTok Reels').trim();
    const targetGoal = (goal || 'Sales & Conversions').trim();
    const targetTone = (tone || 'Bold & Modern').trim();
    const targetCta = (cta || 'Shop Now').trim();

    const userPrompt = [
      `Brand / Business: ${(brandName || 'Untitled Brand').trim()}`,
      `Product / Service: ${(productDescription || brandName || '').trim()}`,
      `Target Audience: ${(targetAudience || 'General consumers interested in this offering').trim()}`,
      `Primary Platform: ${targetPlatform}`,
      `Campaign Goal: ${targetGoal}`,
      `Tone & Style: ${targetTone}`,
      `Video Duration: ${duration} seconds (${sceneCount} scenes)`,
      `Call to Action: ${targetCta}`,
      language && language !== 'auto'
        ? `Output Language: ${language}`
        : 'Output Language: Match the exact language of the Brand / Product Description.',
    ].join('\n');

    const { text, modelUsed } = await generateUnifiedText({
      primaryModel: 'gemini-3.1-flash-lite',
      contents: userPrompt,
      systemInstruction: `You are a senior performance creative director & ad copywriter. Create a complete, high-converting ad campaign strictly for the user's brand/product (never promote LUNA AI unless the user explicitly asks to advertise LUNA AI).
Return ONLY valid JSON with exact keys:
- campaignTitle: short catchy campaign name
- tagline: crisp 4-9 word headline tagline
- brandColor: valid hex color suited to the brand (e.g. "#2563EB")
- hooks: array of 3 objects { label, text } (scroll-stopping opening lines)
- scenes: array of EXACTLY ${sceneCount} objects { timeRange, visual, onScreenText, voiceover } covering 0s to ${duration}s with short punchy onScreenText (max 7 words) ideal for animated video overlays
- captions: object { tiktokReels, metaInstagram, linkedinYoutube, googleSearchHeadline, googleSearchDesc } (googleSearchHeadline max 30 chars, googleSearchDesc max 90 chars)
- targetingTips: array of 4 actionable targeting/media-buying tips
- launchChecklist: array of 4 practical pre-launch steps`,
      thinkingLevel: 'MINIMAL',
      jsonMode: true,
    });

    const parsed = parseGeminiJson<{
      campaignTitle?: string;
      tagline?: string;
      brandColor?: string;
      hooks?: Array<{ label: string; text: string }>;
      scenes?: Array<{ timeRange: string; visual: string; onScreenText: string; voiceover: string }>;
      captions?: {
        tiktokReels?: string;
        metaInstagram?: string;
        linkedinYoutube?: string;
        googleSearchHeadline?: string;
        googleSearchDesc?: string;
      };
      targetingTips?: string[];
      launchChecklist?: string[];
    }>(text, {});

    const safeBrand = (brandName || 'Your Brand').trim();
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(String(parsed.brandColor || ''))
      ? String(parsed.brandColor)
      : '#7C52DC';

    const scenes =
      Array.isArray(parsed.scenes) && parsed.scenes.length > 0
        ? parsed.scenes.slice(0, 6).map((s, i) => ({
            timeRange: String(s.timeRange || `${i * Math.round(duration / sceneCount)}s-${(i + 1) * Math.round(duration / sceneCount)}s`),
            visual: String(s.visual || `Dynamic showcase shot for ${safeBrand}`),
            onScreenText: String(s.onScreenText || safeBrand),
            voiceover: String(s.voiceover || ''),
          }))
        : [
            {
              timeRange: `0s-${Math.round(duration / 3)}s`,
              visual: `Bold opening frame highlighting ${safeBrand}`,
              onScreenText: `Meet ${safeBrand}`,
              voiceover: `Ready for something better? Discover ${safeBrand}.`,
            },
            {
              timeRange: `${Math.round(duration / 3)}s-${Math.round((duration * 2) / 3)}s`,
              visual: 'Clean product benefit highlight with kinetic typography',
              onScreenText: (productDescription || 'Built for real results').slice(0, 42),
              voiceover: productDescription || `${safeBrand} delivers real value every day.`,
            },
            {
              timeRange: `${Math.round((duration * 2) / 3)}s-${duration}s`,
              visual: 'Strong branded end card with clear call to action',
              onScreenText: targetCta,
              voiceover: `${targetCta} with ${safeBrand} today.`,
            },
          ];

    res.json({
      campaignTitle: String(parsed.campaignTitle || `${safeBrand} Launch Campaign`),
      tagline: String(parsed.tagline || `${safeBrand} — Made for you`),
      brandColor: safeColor,
      hooks:
        Array.isArray(parsed.hooks) && parsed.hooks.length > 0
          ? parsed.hooks.slice(0, 5)
          : [{ label: 'Primary Hook', text: `Discover why everyone is switching to ${safeBrand}.` }],
      scenes,
      captions: {
        tiktokReels: String(parsed.captions?.tiktokReels || `${safeBrand}: ${productDescription || ''} ${targetCta}`),
        metaInstagram: String(parsed.captions?.metaInstagram || `${safeBrand} — ${productDescription || ''} ${targetCta}`),
        linkedinYoutube: String(parsed.captions?.linkedinYoutube || `Introducing ${safeBrand}: ${productDescription || ''}`),
        googleSearchHeadline: String(parsed.captions?.googleSearchHeadline || `${safeBrand} | ${targetCta}`).slice(0, 30),
        googleSearchDesc: String(parsed.captions?.googleSearchDesc || (productDescription || `Explore ${safeBrand} today.`)).slice(0, 90),
      },
      targetingTips: Array.isArray(parsed.targetingTips) ? parsed.targetingTips.slice(0, 6) : [],
      launchChecklist: Array.isArray(parsed.launchChecklist) ? parsed.launchChecklist.slice(0, 6) : [],
      modelUsed,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Audio Transcription (Whisper-1 / gemini-3.5-transcribe)
app.post('/api/gemini/audio/transcribe', optionalAuth, async (req, res) => {
  try {
    const { audioBase64, mimeType, language } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      language?: string;
    };
    if (!audioBase64) {
      res.status(400).json({ error: 'Audio data is required.' });
      return;
    }

    const groqKeys = getUsableGroqKeys(getGroqApiKeys());
    const hasGemini = hasUsableGeminiKey();
    let lastProviderErr: unknown;

    for (const groqKey of groqKeys) {
      try {
        const transcript = await callGroqTranscribe({
          apiKey: groqKey,
          audioBase64,
          mimeType,
          language,
        });
        res.json({ transcript });
        return;
      } catch (groqErr) {
        lastProviderErr = groqErr;
      }
    }

    if (!hasGemini && lastProviderErr) throw lastProviderErr;

    const response = await runWithGeminiKeyRotation((client) =>
      client.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            { inlineData: { mimeType: mimeType || 'audio/webm', data: audioBase64 } },
            {
              text: 'Transcribe this audio accurately in its spoken language. Return only the transcript.',
            },
          ],
        },
      }),
    );
    res.json({ transcript: (response.text || '').trim() });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Text-to-Speech (gemini-3.8-flash-lite-tts)
app.post('/api/gemini/audio/tts', optionalAuth, async (req, res) => {
  try {
    const { text, voiceName, style } = req.body as {
      text?: string;
      voiceName?: string;
      style?: string;
    };
    if (!text || !text.trim()) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }
    const allowedVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
    const safeVoice = allowedVoices.includes(voiceName || '') ? voiceName! : 'Kore';

    const response = await runWithGeminiKeyRotation((client) =>
      client.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: text.slice(0, 4000),
                speechMetadata: {
                  style: style || 'Clear, warm, articulate assistant',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
        },
      }),
    );

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      res.status(500).json({ error: 'No audio stream returned by TTS model.' });
      return;
    }
    res.json({
      audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
      voiceName: safeVoice,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Private Owner / Admin Overview (Strictly protected by Firebase ID Token + verified admin email)
app.get('/api/admin/overview', requireAdmin, (req: AuthenticatedRequest, res) => {
  res.json({
    adminEmail: req.user?.email,
    uptimeSeconds: Math.floor(process.uptime()),
    nodeVersion: process.version,
    geminiConfigured: hasUsableGeminiKey(),
    groqConfigured: hasUsableGroqKey(),
    supportedModels: SUPPORTED_MODELS,
    rateLimitPerMinute: 90,
    environment: process.env.NODE_ENV || 'development',
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  const httpServer = http.createServer(app);

  const promoPublicDir = path.resolve(process.cwd(), 'public/promo');
  if (fs.existsSync(promoPublicDir)) {
    app.use('/promo', express.static(promoPublicDir));
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`LUNA AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

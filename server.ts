import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { Type } from '@google/genai';
import {
  ai,
  formatGeminiError,
  parseGeminiJson,
  resolveModel,
  resolveThinkingLevel,
  SUPPORTED_MODELS,
  withGeminiFallback,
} from './server/gemini.ts';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { executeInSandbox } from './server/sandbox.ts';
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

// Health & model roster
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'LUNA AI Platform',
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

  const controller = new AbortController();
  req.on('close', () => controller.abort());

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
      language && language !== 'auto'
        ? `Respond in language code "${language}" unless the user explicitly writes in or requests another language.`
        : 'Automatically detect the user language and respond fluently in the exact same language (including proper RTL Arabic when Arabic is used).';

    const systemInstruction = [
      'You are LUNA AI ("Intelligence Without Limits"), a flagship unified AI operating platform.',
      langDirective,
      styleDirective,
      'Format responses in clean Markdown with syntax-fenced code blocks when showing code.',
      'Be accurate, honest about uncertainty, and never fabricate citations.',
    ].join(' ');

    const contents = messages.map((m, idx) => {
      const parts: Array<Record<string, unknown>> = [];
      const isLastUser = idx === messages.length - 1 && m.role === 'user';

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

    const buildConfig = (modelId: string) => {
      const cfg: Record<string, unknown> = { systemInstruction };
      if (modelId === 'gemini-4-hydrogen') {
        cfg.thinkingConfig = { thinkingLevel: resolveThinkingLevel(thinkingLevel) };
      }
      if (useSearch) {
        cfg.tools = [{ googleSearch: {} }];
      }
      return cfg;
    };

    const { result: stream, modelUsed } = await withGeminiFallback(selectedModel, (m) =>
      ai.models.generateContentStream({
        model: m,
        contents,
        config: buildConfig(m),
      }),
    );

    const citationsMap = new Map<string, { title: string; uri: string }>();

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
          citations: Array.from(citationsMap.values()),
        })}\n\n`,
      );
      res.end();
    }
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.write(`data: ${JSON.stringify({ type: 'error', error: formatted.message, code: formatted.code })}\n\n`);
    res.end();
  }
});

// Utility single-turn text helper (for Office Add-in & prompt helpers)
app.post('/api/gemini/utility', async (req, res) => {
  try {
    const { task, content } = req.body as { task?: string; content?: string };
    if (!content) {
      res.status(400).json({ error: 'Content is required.' });
      return;
    }
    const prompt =
      task === 'rewrite_slide_text'
        ? `Rewrite and elevate the following presentation slide text to be crisp, executive-ready, and persuasive. Return only the improved text:\n\n${content}`
        : task === 'speaker_notes'
          ? `Write natural, insightful presenter speaker notes (120-180 words) for a slide containing:\n\n${content}`
          : content;

    const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
      ai.models.generateContent({
        model: m,
        contents: prompt,
        config: m === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('MINIMAL') } } : undefined,
      }),
    );
    res.json({ result: (response.text || '').trim() });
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

  try {
    const langInstruction =
      language && language !== 'auto'
        ? `Write the research output in language "${language}".`
        : 'Respond in the same language as the research query.';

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

    res.write(`data: ${JSON.stringify({ type: 'stage', stage: 'Searching live web sources and grounding claims...' })}\n\n`);

    const hasUrls = Array.isArray(urls) && urls.length > 0;

    const { result: stream } = await withGeminiFallback('gemini-3.1-flash-lite', (m) => {
      const tools: Array<Record<string, unknown>> = [{ googleSearch: {} }];
      if (hasUrls && m === 'gemini-4-hydrogen') {
        tools.push({ urlContext: {} });
      }
      return ai.models.generateContentStream({
        model: m,
        contents: `${query.trim()}${urlPrompt}`,
        config: {
          systemInstruction: `You are LUNA Deep Research Agent. ${langInstruction} ${modeDirective} Always distinguish verified evidence from uncertain claims.`,
          tools,
          ...(m === 'gemini-4-hydrogen'
            ? {
                thinkingConfig: {
                  thinkingLevel:
                    mode === 'quick' ? resolveThinkingLevel('MINIMAL') : resolveThinkingLevel('LOW'),
                },
              }
            : {}),
        },
      });
    });

    const sources = new Map<string, { title: string; uri: string }>();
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

    const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
      ai.models.generateContent({
        model: m,
        contents: `Objective: ${objective.trim()}\nAdditional Context: ${context || 'None'}\nLanguage: ${language || 'en'}`,
        config: {
          systemInstruction:
            'You are LUNA Planning Mode. Break complex objectives into clear, ordered, actionable tasks with tools, dependencies, and concise reasoning summaries. Never output hidden chain-of-thought.',
          ...(m === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('LOW') } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              objective: { type: Type.STRING },
              reasoningSummary: { type: Type.STRING },
              requirements: { type: Type.ARRAY, items: { type: Type.STRING } },
              tasks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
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
        },
      }),
    );

    const plan = parseGeminiJson(response.text, {
      title: objective.trim().slice(0, 80),
      objective: objective.trim(),
      reasoningSummary: '',
      requirements: [],
      tasks: [],
    });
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

    const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
      ai.models.generateContent({
        model: m,
        contents: `Overall Objective: ${objective || ''}\nPrior Completed Steps:\n${priorContext}\n\nExecute Current Task:\nTitle: ${task.title}\nInstructions: ${task.description}`,
        config: {
          systemInstruction: `You are executing an approved step in LUNA Planning Mode. Produce concrete, verifiable deliverables in clear Markdown. Respond in language "${language || 'en'}".`,
          ...(m === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('LOW') } }
            : {}),
          tools: useWeb ? [{ googleSearch: {} }] : undefined,
        },
      }),
    );

    res.json({
      output: (response.text || '').trim(),
      citations:
        response.candidates?.[0]?.groundingMetadata?.groundingChunks
          ?.map((c) => (c as { web?: { title?: string; uri?: string } }).web)
          .filter((w): w is { title: string; uri: string } => Boolean(w?.uri)) || [],
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Coding Agent (Codex-style multi-file planner & generator)
app.post('/api/gemini/coding', optionalAuth, async (req, res) => {
  try {
    const { prompt, projectName, files, actionMode } = req.body as {
      prompt?: string;
      projectName?: string;
      files?: Array<{ path: string; language: string; content: string }>;
      actionMode?: 'build' | 'refactor' | 'debug' | 'test' | 'explain';
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Coding prompt is required.' });
      return;
    }

    const projectContext = Array.isArray(files)
      ? files
          .slice(0, 20)
          .map((f) => `--- FILE: ${f.path} (${f.language}) ---\n${f.content.slice(0, 8000)}`)
          .join('\n\n')
      : 'Empty workspace.';

    const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
      ai.models.generateContent({
        model: m,
        contents: `Project: ${projectName || 'LUNA Workspace'}\nMode: ${actionMode || 'build'}\nUser Request: ${prompt.trim()}\n\nCurrent Files:\n${projectContext}`,
        config: {
          systemInstruction:
            'You are LUNA Coding Agent (Codex-style autonomous software engineer). Inspect the project files, create a clear development plan, and generate complete, production-ready code changes. Include runnable JavaScript test/entry files when helpful.',
          ...(m === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('LOW') } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              plan: { type: Type.ARRAY, items: { type: Type.STRING } },
              summary: { type: Type.STRING },
              gitCommitMessage: { type: Type.STRING },
              entryPreviewPath: { type: Type.STRING },
              fileChanges: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    language: { type: Type.STRING },
                    action: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      }),
    );

    const parsed = parseGeminiJson(response.text, {
      plan: [],
      summary: 'No changes generated.',
      fileChanges: [],
    });
    res.json(parsed);
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Isolated Sandbox Execution (Strict Firebase Auth required)
app.post('/api/sandbox/run', requireAuth, (req: AuthenticatedRequest, res) => {
  const { code } = req.body as { code?: string };
  if (!code || typeof code !== 'string') {
    res.status(400).json({ error: 'JavaScript code string is required.' });
    return;
  }
  const result = executeInSandbox(code);
  res.json(result);
});

// Document Studio: Plan & author real structured content
app.post('/api/documents/plan', optionalAuth, async (req, res) => {
  try {
    const { prompt, format, language, pageTarget } = req.body as {
      prompt?: string;
      format?: 'pdf' | 'docx' | 'xlsx';
      language?: string;
      pageTarget?: number;
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Document prompt is required.' });
      return;
    }

    if (format === 'xlsx') {
      const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
        ai.models.generateContent({
          model: m,
          contents: `Create a comprehensive, realistic multi-sheet Excel spreadsheet specification for: ${prompt.trim()}. Language: ${language || 'en'}.`,
          config: {
            systemInstruction:
              'Generate structured multi-sheet tabular data with realistic numerical rows suitable for Excel SUM and AVERAGE formulas.',
            ...(m === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('MINIMAL') } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                sheets: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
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
          },
        }),
      );

      const rawSheet = parseGeminiJson<{
        title?: string;
        sheets?: Array<{ name: string; columns: string[]; rows: string[][]; summaryFormulaLabel?: string }>;
      }>(response.text, { title: 'LUNA Workbook', sheets: [] });
      const normalized: SpreadsheetSpec = {
        title: rawSheet.title || 'LUNA Workbook',
        sheets: (rawSheet.sheets || []).map((s) => ({
          name: s.name || 'Data',
          columns: s.columns || [],
          summaryFormulaLabel: s.summaryFormulaLabel || 'Total',
          rows: (s.rows || []).map((row) =>
            row.map((cell) => {
              const cleaned = String(cell).replace(/[$,%]/g, '').trim();
              if (cleaned !== '' && !Number.isNaN(Number(cleaned)) && /^[-+]?\d+(\.\d+)?$/.test(cleaned)) {
                return Number(cleaned);
              }
              return cell;
            }),
          ),
        })),
      };
      res.json({ format: 'xlsx', spreadsheet: normalized });
      return;
    }

    const sectionTarget = Math.min(12, Math.max(4, Math.round((pageTarget || 6) * 0.8)));
    const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
      ai.models.generateContent({
        model: m,
        contents: `Topic: ${prompt.trim()}\nTarget sections: ${sectionTarget}\nFormat: ${format || 'pdf'}\nLanguage: ${language || 'en'}`,
        config: {
          systemInstruction:
            'You are LUNA Document Studio. Plan and write a rich, crisp, structured document with executive summary, clear sections, bullet takeaways, comparison tables, and quantitative chart series where helpful.',
          ...(m === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('MINIMAL') } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              docType: { type: Type.STRING },
              executiveSummary: { type: Type.STRING },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    heading: { type: Type.STRING },
                    body: { type: Type.STRING },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    table: {
                      type: Type.OBJECT,
                      properties: {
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
        },
      }),
    );

    const documentSpec = parseGeminiJson<DocumentSpec>(response.text, {
      title: prompt.trim().slice(0, 80),
      sections: [],
    });
    if (!Array.isArray(documentSpec.sections)) documentSpec.sections = [];
    documentSpec.language = language || 'en';
    res.json({ format: format || 'pdf', document: documentSpec });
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

// Presentation Studio: Claude-style slide planning
app.post('/api/presentations/plan', optionalAuth, async (req, res) => {
  try {
    const { topic, audience, objective, slideCount, theme, language } = req.body as {
      topic?: string;
      audience?: string;
      objective?: string;
      slideCount?: number;
      theme?: PresentationSpec['theme'];
      language?: string;
    };

    if (!topic || !topic.trim()) {
      res.status(400).json({ error: 'Presentation topic is required.' });
      return;
    }

    const count = Math.min(20, Math.max(4, Number(slideCount || 8)));
    const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
      ai.models.generateContent({
        model: m,
        contents: `Topic: ${topic.trim()}\nAudience: ${audience || 'General & Executive Audience'}\nObjective: ${objective || 'Inform, align, and inspire action'}\nSlide Count: ${count}\nTheme: ${theme || 'modern'}\nLanguage: ${language || 'en'}`,
        config: {
          systemInstruction:
            'You are LUNA Presentation Studio. Plan a visually diverse, executive-grade slide deck using varied layouts (cover, agenda, two-column, comparison, timeline, chart-data, metrics, conclusion). Include speakerNotes and visualNote on every slide.',
          ...(m === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('MINIMAL') } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              audience: { type: Type.STRING },
              objective: { type: Type.STRING },
              slides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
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
        },
      }),
    );

    const deck = parseGeminiJson<PresentationSpec>(response.text, {
      title: topic.trim().slice(0, 80),
      theme: theme || 'modern',
      slides: [],
    });
    if (!Array.isArray(deck.slides)) deck.slides = [];
    deck.theme = theme || 'modern';
    deck.language = language || 'en';
    res.json({ presentation: deck });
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

// Single-shot fast direct generation + binary compile for PDF, Word (.docx), and PowerPoint (.pptx)
app.post('/api/direct/generate', optionalAuth, async (req, res) => {
  try {
    const { prompt, format, language, theme, slideCount, pageTarget, contextText } = req.body as {
      prompt?: string;
      format?: 'pdf' | 'docx' | 'pptx';
      language?: string;
      theme?: PresentationSpec['theme'];
      slideCount?: number;
      pageTarget?: number;
      contextText?: string;
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const safeFormat = format === 'docx' || format === 'pptx' ? format : 'pdf';
    const contextAddon = contextText ? `\n\nReference Context:\n${contextText.slice(0, 12000)}` : '';

    if (safeFormat === 'pptx') {
      const count = Math.min(16, Math.max(4, Number(slideCount || 7)));
      const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
        ai.models.generateContent({
          model: m,
          contents: `Topic: ${prompt.trim()}\nSlide Count: ${count}\nTheme: ${theme || 'modern'}\nLanguage: ${language || 'auto'}${contextAddon}`,
          config: {
            systemInstruction:
              'You are LUNA Presentation Studio. Plan a crisp, executive-grade slide deck with varied layouts (cover, agenda, two-column, comparison, timeline, chart-data, metrics, conclusion) and speakerNotes.',
            ...(m === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('MINIMAL') } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                subtitle: { type: Type.STRING },
                audience: { type: Type.STRING },
                objective: { type: Type.STRING },
                slides: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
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
                      speakerNotes: { type: Type.STRING },
                    },
                  },
                },
              },
            },
          },
        }),
      );

      const deck = parseGeminiJson<PresentationSpec>(response.text, {
        title: prompt.trim().slice(0, 80),
        theme: theme || 'modern',
        slides: [],
      });
      if (!Array.isArray(deck.slides)) deck.slides = [];
      deck.theme = theme || 'modern';
      deck.language = language || 'en';

      const pptxBuffer = await generatePptxBuffer(deck);
      const safeSlug =
        (deck.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'luna-presentation').slice(
          0,
          48,
        );

      res.json({
        format: 'pptx',
        filename: `${safeSlug}.pptx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        sizeBytes: pptxBuffer.length,
        fileBase64: pptxBuffer.toString('base64'),
        presentation: deck,
      });
      return;
    }

    const sectionTarget = Math.min(8, Math.max(4, Math.round((pageTarget || 6) * 0.75)));
    const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
      ai.models.generateContent({
        model: m,
        contents: `Topic: ${prompt.trim()}\nTarget sections: ${sectionTarget}\nFormat: ${safeFormat}\nLanguage: ${language || 'auto'}${contextAddon}`,
        config: {
          systemInstruction:
            'You are LUNA Document Studio. Write a clear, professional structured document with executive summary, well-organized sections, bullet points, and tables or numeric charts where appropriate.',
          ...(m === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('MINIMAL') } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              docType: { type: Type.STRING },
              executiveSummary: { type: Type.STRING },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    heading: { type: Type.STRING },
                    body: { type: Type.STRING },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    table: {
                      type: Type.OBJECT,
                      properties: {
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
        },
      }),
    );

    const docSpec = parseGeminiJson<DocumentSpec>(response.text, {
      title: prompt.trim().slice(0, 80),
      sections: [],
    });
    if (!Array.isArray(docSpec.sections)) docSpec.sections = [];
    docSpec.language = language || 'en';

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

    const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
      ai.models.generateContent({
        model: m,
        contents: { parts },
        config: {
          systemInstruction: `You are LUNA File Analysis Engine. Language: ${language || 'auto'}. Preserve original document context and clearly distinguish directly extracted facts from external background context.`,
          ...(m === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('LOW') } }
            : {}),
        },
      }),
    );

    res.json({
      analysis: (response.text || '').trim(),
      extractedPreviews,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Image Generation Studio (Prompt enhance, multimodal analysis, SVG artwork, and raster API)
app.post('/api/gemini/image', optionalAuth, async (req, res) => {
  try {
    const { mode, prompt, aspectRatio, imageBase64, mimeType } = req.body as {
      mode?: 'enhance' | 'analyze' | 'svg' | 'raster';
      prompt?: string;
      aspectRatio?: string;
      imageBase64?: string;
      mimeType?: string;
    };

    if (mode === 'enhance') {
      const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
        ai.models.generateContent({
          model: m,
          contents: `Enhance this image generation prompt with vivid lighting, composition, lens/material detail, and atmosphere. Return only the enhanced prompt:\n\n${prompt || ''}`,
          config: m === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('MINIMAL') } } : undefined,
        }),
      );
      res.json({ enhancedPrompt: (response.text || '').trim() });
      return;
    }

    if (mode === 'analyze') {
      if (!imageBase64) {
        res.status(400).json({ error: 'Image upload is required for analysis.' });
        return;
      }
      const { result: response } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
        ai.models.generateContent({
          model: m,
          contents: {
            parts: [
              { inlineData: { data: imageBase64, mimeType: mimeType || 'image/png' } },
              { text: prompt || 'Describe this image in detail, including composition, subjects, text, and style.' },
            ],
          },
          config: m === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('LOW') } } : undefined,
        }),
      );
      res.json({ analysis: (response.text || '').trim() });
      return;
    }

    if (mode === 'svg') {
      const ratioMap: Record<string, string> = {
        '1:1': '0 0 800 800',
        '16:9': '0 0 1280 720',
        '4:3': '0 0 960 720',
        '3:4': '0 0 720 960',
      };
      const viewBox = ratioMap[aspectRatio || '1:1'] || '0 0 800 800';
      const { result: response, modelUsed } = await withGeminiFallback('gemini-3.1-flash-lite', (m) =>
        ai.models.generateContent({
          model: m,
          contents: `Create a high-craft, layered, editorial-grade SVG illustration for: "${prompt || 'Abstract geometric moon landscape'}". Use viewBox="${viewBox}". Include clean gradients, rich geometric layers, and balanced composition. Return ONLY valid raw <svg ...>...</svg> markup with no markdown fences.`,
          config: m === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: resolveThinkingLevel('MINIMAL') } } : undefined,
        }),
      );
      const raw = (response.text || '').trim();
      const svgMatch = raw.match(/<svg[\s\S]*<\/svg>/i);
      if (!svgMatch) {
        res.status(500).json({ error: 'Model did not return valid SVG markup.' });
        return;
      }
      const base64Svg = Buffer.from(svgMatch[0], 'utf-8').toString('base64');
      res.json({
        imageUrl: `data:image/svg+xml;base64,${base64Svg}`,
        svgMarkup: svgMatch[0],
        modelUsed: `${modelUsed} (Vector SVG)`,
      });
      return;
    }

    // Raster image generation via gemini-3.1-flash-lite-image (honest error propagation if free-tier key)
    const parts: Array<Record<string, unknown>> = [];
    if (imageBase64) {
      parts.push({ inlineData: { data: imageBase64, mimeType: mimeType || 'image/png' } });
    }
    parts.push({ text: prompt || 'Minimalist architectural interior' });

    const response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite-image',
      contents: { parts },
      config: {
        imageConfig: {
          aspectRatio: aspectRatio || '1:1',
        },
      },
    });

    const images: string[] = [];
    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        const mime = part.inlineData.mimeType || 'image/png';
        images.push(`data:${mime};base64,${part.inlineData.data}`);
      }
    }

    if (images.length === 0) {
      res.status(500).json({ error: 'No image data was returned by the model.' });
      return;
    }
    res.json({ images, modelUsed: 'gemini-3.1-flash-lite-image' });
  } catch (err) {
    const formatted = formatGeminiError(err);
    const requiresPaidKey = formatted.status === 403 || formatted.status === 429;
    res.status(formatted.status).json({
      error: requiresPaidKey
        ? 'Raster image generation (gemini-3.1-flash-lite-image) requires a billing-enabled Gemini API key in Settings > Secrets. You can still use Vector SVG Artwork generation and Image Analysis right now.'
        : formatted.message,
      requiresPaidKey,
    });
  }
});

// Audio Transcription (gemini-3.5-transcribe)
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
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          { inlineData: { mimeType: mimeType || 'audio/webm', data: audioBase64 } },
          {
            text:
              language && language !== 'auto'
                ? `Transcribe this audio accurately in its spoken language (hint: ${language}). Return only the transcript.`
                : 'Transcribe this audio accurately in its spoken language. Return only the transcript.',
          },
        ],
      },
    });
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

    const response = await ai.models.generateContent({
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
    });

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
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    supportedModels: SUPPORTED_MODELS,
    rateLimitPerMinute: 90,
    sandboxTimeoutMs: 1500,
    environment: process.env.NODE_ENV || 'development',
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LUNA AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

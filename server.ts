import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Type } from '@google/genai';
import {
  detectPromptLanguage,
  formatGeminiError,
  generateUnifiedText,
  getDefaultInternalModel,
  getDetectedAiEnvSummary,
  getGeminiApiKeys,
  getGroqApiKeys,
  getOpenAiApiKeys,
  hasActiveGroqKey,
  hasActiveOpenAiKey,
  hasUsableGeminiKey,
  hasUsableGroqKey,
  hasUsableOpenAiKey,
  parseGeminiJson,
  resolveModel,
  runWithGeminiKeyRotation,
  streamUnifiedText,
  SUPPORTED_MODELS,
} from './server/gemini.ts';
import {
  callOpenAiImageGeneration,
  callOpenAiTranscribe,
  callOpenAiTts,
  getLastOpenAiErrorDetail,
  getOpenAiFailureCategory,
  getUsableOpenAiKeys,
} from './server/openai.ts';
import {
  callGroqTranscribe,
  fetchGroqModelIds,
  getGroqFailureCategory,
  getLastGroqErrorDetail,
  getUsableGroqKeys,
} from './server/groq.ts';
import { performLiveWebSearch, searchWebImages } from './server/webSearch.ts';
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
import {
  createGoogleSlidesPresentation,
  exportGoogleSlidesAsPptx,
  GoogleSlidesApiError,
} from './server/googleSlides.ts';
import {
  checkDomainDns,
  getSlugByCustomDomain,
  isValidDomainName,
  isValidSiteSlug,
  normalizeCustomDomain,
  normalizeSiteSlug,
  removeHostedSiteCache,
  serveHostedSiteRequest,
  upsertHostedSiteCache,
  type HostedSiteFile,
} from './server/websiteHosting.ts';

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
app.get('/api/health', async (req, res) => {
  const openaiConfigured = hasUsableOpenAiKey();
  const openaiHealthy = hasActiveOpenAiKey();
  const groqConfigured = hasUsableGroqKey();
  const groqHealthy = hasActiveGroqKey();
  const totalOpenAiKeys = getOpenAiApiKeys().length;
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
    openaiConfigured,
    openaiKeyCount: totalOpenAiKeys,
    openaiStatus: openaiHealthy ? 'ok' : getOpenAiFailureCategory(),
    groqConfigured,
    groqKeyCount: totalGroqKeys,
    groqStatus: groqHealthy ? 'ok' : getGroqFailureCategory(),
    ...(groqAvailableModels ? { groqAvailableModels } : {}),
    detectedAiEnvs: getDetectedAiEnvSummary(),
    ...(openaiHealthy ? {} : { openaiDetail: getLastOpenAiErrorDetail() }),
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

    const { chunks: stream, modelUsed } = await streamUnifiedText({
      primaryModel: selectedModel,
      contents: finalContents,
      systemInstruction,
      thinkingLevel,
      signal: controller.signal,
    });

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

    const { text } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      contents: `Project: ${projectName || 'LUNA Workspace'}\nMode: ${actionMode || 'build'}\nUser Request: ${prompt.trim()}\n\nCurrent Files:\n${projectContext}`,
      systemInstruction:
        'You are LUNA Coding Agent (Codex-style autonomous software engineer). Inspect the project files, create a clear development plan, and generate complete, production-ready code changes. Include runnable JavaScript test/entry files when helpful. Write the plan, summary, and explanations in the exact same language as the user prompt.',
      thinkingLevel: 'LOW',
      jsonMode: true,
      responseSchema: {
        type: Type.OBJECT,
        required: ['plan', 'summary', 'fileChanges'],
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
    });

    const parsed = parseGeminiJson(text, {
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

// Check real DNS status & LUNA slug availability for a desired .com domain
app.post('/api/websites/domain-check', optionalAuth, async (req, res) => {
  try {
    const { domain } = req.body as { domain?: string };
    if (!domain || !domain.trim()) {
      res.status(400).json({ error: 'Domain name is required.' });
      return;
    }
    const result = await checkDomainDns(domain);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Domain check failed.' });
  }
});

// Full Multi-Page Website Generator (with optional live web facts & real photos)
app.post('/api/websites/generate', optionalAuth, async (req, res) => {
  try {
    const { prompt, brandName, desiredDomain, siteType, language, useWebSearch } = req.body as {
      prompt?: string;
      brandName?: string;
      desiredDomain?: string;
      siteType?: string;
      language?: string;
      useWebSearch?: boolean;
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Website prompt is required.' });
      return;
    }

    const shouldSearch = useWebSearch !== false;
    const [searchBundle, webImages] = await Promise.all([
      shouldSearch
        ? performLiveWebSearch(`${brandName || ''} ${prompt}`, detectPromptLanguage(prompt))
        : Promise.resolve({ searchQuery: '', items: [], sources: [], contextText: '' }),
      shouldSearch
        ? searchWebImages(`${brandName || ''} ${prompt}`, 5).catch(() => [])
        : Promise.resolve([]),
    ]);

    const cleanDomain = desiredDomain ? normalizeCustomDomain(desiredDomain) : '';
    const imageContext =
      webImages.length > 0
        ? `\n\nVerified Image URLs you may embed directly in <img> tags (with clean object-fit styling and alt text):\n${webImages
            .slice(0, 4)
            .map((img, i) => `${i + 1}. ${img.thumbnailUrl || img.imageUrl} — ${img.title}`)
            .join('\n')}`
        : '';
    const factContext = searchBundle.contextText
      ? `\n\nRelevant Web Research:\n${searchBundle.contextText.slice(0, 4000)}`
      : '';

    const systemInstruction = `You are LUNA Full-Stack Web Architect. Build a COMPLETE, modern, responsive, multi-page website (never a toy stub).
Return valid JSON matching the schema with:
- title: concise brand/site title
- description: 1-sentence SEO description
- suggestedSlug: URL-safe lowercase slug (3-48 chars, e.g. "aurora-roasters")
- suggestedDomain: realistic .com domain (use "${cleanDomain}" if provided)
- files: array containing ALL of:
  1. "index.html" (complete landing page: sticky responsive navbar linking to index.html, about.html, services.html, contact.html; compelling hero section, key value cards/features, visual showcase, testimonials/stats, CTA, and clean footer noting the site brand and "Built with LUNA AI")
  2. "about.html" (brand story, mission, team/craftsmanship, navbar + footer)
  3. "services.html" (detailed offerings, pricing tiers or product catalog with interactive filter/selection powered by app.js, navbar + footer)
  4. "contact.html" (interactive contact/booking form handled smoothly in app.js with instant confirmation banner, office details/FAQ, navbar + footer)
  5. "styles.css" (polished modern responsive stylesheet with clean typography, CSS variables, mobile menu support, cards, hover transitions, accessible contrast)
  6. "app.js" (interactive mobile nav toggle, active nav link highlight, service/pricing toggle or filter, and contact form submit handler without window.alert)
CRITICAL RULES:
- Every HTML page MUST reference relative assets: <link rel="stylesheet" href="styles.css" /> and <script src="app.js" defer></script>, and link between pages with relative hrefs ("index.html", "about.html", "services.html", "contact.html").
- Language: automatically match the exact language of the user's Website Brief/prompt across all page copy, headings, navigation, and metadata (set HTML dir="rtl" when Arabic/RTL is used).`;

    const userPrompt = `Build a full ${siteType || 'Business'} website.\nBrand Name: ${brandName?.trim() || 'Choose an authentic brand name'}\nDesired .com Domain: ${cleanDomain || 'Suggest a clean .com domain'}\nWebsite Brief: ${prompt.trim()}${imageContext}${factContext}`;

    const { text } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      contents: userPrompt,
      systemInstruction,
      thinkingLevel: 'LOW',
      jsonMode: true,
      responseSchema: {
        type: Type.OBJECT,
        required: ['title', 'description', 'suggestedSlug', 'suggestedDomain', 'files'],
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          suggestedSlug: { type: Type.STRING },
          suggestedDomain: { type: Type.STRING },
          files: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['path', 'language', 'content'],
              properties: {
                path: { type: Type.STRING },
                language: { type: Type.STRING },
                content: { type: Type.STRING },
              },
            },
          },
        },
      },
    });

    const parsed = parseGeminiJson<{
      title?: string;
      description?: string;
      suggestedSlug?: string;
      suggestedDomain?: string;
      files?: HostedSiteFile[];
    }>(text, {});

    const title = (parsed.title || brandName || 'LUNA Web Studio Site').trim().slice(0, 140);
    const domain = isValidDomainName(cleanDomain)
      ? cleanDomain
      : normalizeCustomDomain(parsed.suggestedDomain || `${title.replace(/\s+/g, '')}.com`);
    const slug = normalizeSiteSlug(parsed.suggestedSlug || domain || title);

    let files: HostedSiteFile[] = Array.isArray(parsed.files)
      ? parsed.files
          .filter((f) => f && f.path && f.content)
          .slice(0, 14)
          .map((f) => ({
            path: String(f.path).replace(/^\/+/, '').slice(0, 120),
            language:
              f.path.endsWith('.css')
                ? 'css'
                : f.path.endsWith('.js')
                  ? 'javascript'
                  : f.path.endsWith('.json')
                    ? 'json'
                    : f.path.endsWith('.html')
                      ? 'html'
                      : 'text',
            content: String(f.content),
          }))
      : [];

    if (!files.some((f) => f.path.toLowerCase() === 'index.html')) {
      files.unshift({
        path: 'index.html',
        language: 'html',
        content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="stylesheet" href="styles.css"></head><body><main style="max-width:960px;margin:64px auto;padding:24px;font-family:system-ui,sans-serif"><h1>${title}</h1><p>${parsed.description || prompt.trim()}</p></main><script src="app.js" defer></script></body></html>`,
      });
    }

    if (isValidDomainName(domain) && !files.some((f) => f.path === 'CNAME')) {
      files.push({
        path: 'CNAME',
        language: 'text',
        content: `${domain}\n`,
      });
    }

    res.json({
      title,
      description: (parsed.description || prompt.trim()).slice(0, 500),
      suggestedSlug: slug,
      suggestedDomain: domain,
      files,
      sources: searchBundle.sources,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Cache / activate published website in LUNA live server router (Firestore persists permanently on client)
app.post('/api/websites/publish', requireAuth, (req: AuthenticatedRequest, res) => {
  const { slug, title, description, customDomain, siteType, files } = req.body as {
    slug?: string;
    title?: string;
    description?: string;
    customDomain?: string;
    siteType?: string;
    files?: HostedSiteFile[];
  };

  if (!slug || !Array.isArray(files) || files.length === 0) {
    res.status(400).json({ error: 'Site slug and files are required.' });
    return;
  }

  const normalizedSlug = normalizeSiteSlug(slug);
  if (!isValidSiteSlug(normalizedSlug)) {
    res.status(400).json({ error: 'Invalid site URL slug.' });
    return;
  }

  const cached = upsertHostedSiteCache({
    slug: normalizedSlug,
    title: title || normalizedSlug,
    description: description || '',
    customDomain,
    siteType,
    files,
    updatedAt: new Date().toISOString(),
  });

  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const host = req.get('host') || 'localhost:3000';
  const liveUrl = `${proto}://${host}/sites/${cached.slug}/`;

  res.json({
    ok: true,
    slug: cached.slug,
    customDomain: cached.customDomain || '',
    liveUrl,
    relativeUrl: `/sites/${cached.slug}/`,
  });
});

app.delete('/api/websites/:slug', requireAuth, (req: AuthenticatedRequest, res) => {
  const slug = String(req.params.slug || '');
  if (isValidSiteSlug(slug)) {
    removeHostedSiteCache(slug);
  }
  res.json({ ok: true });
});

// Live Hosted Website Endpoints (/sites/:slug/ and subpages)
app.get('/sites/:slug', async (req, res, next) => {
  const slug = String(req.params.slug || '');
  if (!isValidSiteSlug(slug)) {
    next();
    return;
  }
  const served = await serveHostedSiteRequest(slug, '', req, res);
  if (!served) {
    res.status(404).send('Website not found. Publish it from LUNA Website Builder first.');
  }
});

app.get('/sites/:slug/*filePath', async (req, res, next) => {
  const slug = String(req.params.slug || '');
  if (!isValidSiteSlug(slug)) {
    next();
    return;
  }
  const rawParam = (req.params as unknown as { filePath?: string | string[] }).filePath;
  const relPath = Array.isArray(rawParam) ? rawParam.join('/') : String(rawParam || '');
  const served = await serveHostedSiteRequest(slug, relPath, req, res);
  if (!served) {
    res.status(404).send('Website not found.');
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
}: {
  prompt: string;
  format: 'pdf' | 'docx';
  language?: string;
  pageTarget?: number;
  contextText?: string;
  useWebSearch?: boolean;
}): Promise<{ document: DocumentSpec; sources: Array<{ title: string; uri: string }>; searchQuery: string }> {
  const sectionTarget = Math.min(10, Math.max(4, Math.round((pageTarget || 6) * 0.75)));
  const detectedLang = detectPromptLanguage(prompt);
  const [searchBundle, webImages] = await Promise.all([
    useWebSearch
      ? performLiveWebSearch(prompt, detectedLang)
      : Promise.resolve({ searchQuery: '', items: [], sources: [], contextText: '' }),
    useWebSearch && format === 'pdf'
      ? searchWebImages(prompt, 5).catch(() => [])
      : Promise.resolve([]),
  ]);

  const researchBlock = searchBundle.contextText
    ? `\n\nLive Web Research Findings for "${searchBundle.searchQuery}":\n${searchBundle.contextText}`
    : '';
  const extraContext = contextText ? `\n\nAdditional Reference Context:\n${contextText.slice(0, 12000)}` : '';

  const userPrompt = `Topic: ${prompt.trim()}\nTarget sections: ${sectionTarget}\nFormat: ${format}${researchBlock}${extraContext}`;

  const { text } = await generateUnifiedText({
    primaryModel: getDefaultInternalModel(),
    contents: userPrompt,
    systemInstruction:
      'You are LUNA Document Studio. Author a factual, publication-ready document grounded in the provided live web research findings. Automatically write the entire document (title, subtitle, docType, executiveSummary, headings, body, bullets, tables, and chart labels) in the exact same language as the Topic prompt. You MUST populate title, subtitle, docType, executiveSummary, and at least 4 rich sections (each with heading, 2+ sentence body, and 3-5 informative bullets; add a table or numeric chart series when helpful).',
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
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            required: ['heading', 'body', 'bullets'],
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
  });

  let docSpec = parseGeminiJson<DocumentSpec>(text, {
    title: prompt.trim().slice(0, 80),
    sections: [],
  });

  // Safety retry without rigid nested schema if model returned 0 sections
  if (!Array.isArray(docSpec.sections) || docSpec.sections.length === 0) {
    const { text: retryText } = await generateUnifiedText({
      primaryModel: getDefaultInternalModel(),
      contents: `${userPrompt}\n\nReturn ONLY a valid JSON object with keys: title, subtitle, docType, executiveSummary, sections (array of ${sectionTarget} objects each having heading, body, bullets array).`,
      thinkingLevel: 'MINIMAL',
      jsonMode: true,
    });
    const retried = parseGeminiJson<DocumentSpec>(retryText, docSpec);
    if (Array.isArray(retried.sections) && retried.sections.length > 0) {
      docSpec = retried;
    }
  }

  if (!Array.isArray(docSpec.sections) || docSpec.sections.length === 0) {
    docSpec.sections = searchBundle.items.slice(0, 4).map((item, idx) => ({
      heading: item.title || `Key Finding ${idx + 1}`,
      body: item.snippet,
      bullets: [`Source URL: ${item.uri}`],
    }));
  }

  if (format === 'pdf' && webImages.length > 0 && Array.isArray(docSpec.sections)) {
    let imgCursor = 0;
    for (let i = 0; i < docSpec.sections.length && imgCursor < Math.min(3, webImages.length); i++) {
      const sec = docSpec.sections[i];
      if (!sec || /sources|references|citations|المصادر|المراجع/i.test(sec.heading || '')) continue;
      if (!sec.image) {
        const img = webImages[imgCursor++];
        sec.image = {
          imageUrl: img.imageUrl,
          thumbnailUrl: img.thumbnailUrl,
          caption: img.title || sec.heading || docSpec.title,
          sourceUrl: img.sourceUrl,
        };
      }
    }
  }

  docSpec.language = /[\u0600-\u06FF]/.test(`${docSpec.title || ''} ${prompt}`) ? 'ar' : 'en';
  docSpec = appendSourcesToDocument(docSpec, searchBundle.sources, docSpec.language);

  return {
    document: docSpec,
    sources: searchBundle.sources,
    searchQuery: searchBundle.searchQuery,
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
    const { prompt, format, language, pageTarget, useWebSearch = true } = req.body as {
      prompt?: string;
      format?: 'pdf' | 'docx' | 'xlsx';
      language?: string;
      pageTarget?: number;
      useWebSearch?: boolean;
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
    });
    res.json({
      format: format || 'pdf',
      document: result.document,
      sources: result.sources,
      searchQuery: result.searchQuery,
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

    const { document: docSpec, sources, searchQuery } = await generateResearchedDocumentSpec({
      prompt: prompt.trim(),
      format: safeFormat,
      language,
      pageTarget,
      contextText,
      useWebSearch,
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
      sources,
      searchQuery,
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
      const { text } = await generateUnifiedText({
        primaryModel: getDefaultInternalModel(),
        contents: `Enhance this image generation prompt with vivid lighting, composition, lens/material detail, and atmosphere. Return only the enhanced prompt:\n\n${prompt || ''}`,
        thinkingLevel: 'MINIMAL',
      });
      res.json({ enhancedPrompt: text });
      return;
    }

    if (mode === 'analyze') {
      if (!imageBase64) {
        res.status(400).json({ error: 'Image upload is required for analysis.' });
        return;
      }
      const { text } = await generateUnifiedText({
        primaryModel: getDefaultInternalModel(),
        contents: {
          parts: [
            { inlineData: { data: imageBase64, mimeType: mimeType || 'image/png' } },
            { text: prompt || 'Describe this image in detail, including composition, subjects, text, and style.' },
          ],
        },
        thinkingLevel: 'LOW',
      });
      res.json({ analysis: text });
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
      const { text: raw } = await generateUnifiedText({
        primaryModel: getDefaultInternalModel(),
        contents: `Create a high-craft, layered, editorial-grade SVG illustration for: "${prompt || 'Abstract geometric moon landscape'}". Use viewBox="${viewBox}". Include clean gradients, rich geometric layers, and balanced composition. Return ONLY valid raw <svg ...>...</svg> markup with no markdown fences.`,
        thinkingLevel: 'MINIMAL',
      });
      const svgMatch = raw.match(/<svg[\s\S]*<\/svg>/i);
      if (!svgMatch) {
        res.status(500).json({ error: 'Model did not return valid SVG markup.' });
        return;
      }
      const base64Svg = Buffer.from(svgMatch[0], 'utf-8').toString('base64');
      res.json({
        imageUrl: `data:image/svg+xml;base64,${base64Svg}`,
        svgMarkup: svgMatch[0],
        modelUsed: 'LUNA Vector Studio',
      });
      return;
    }

    // Raster image generation: rotate across Gemini keys, then fall back across usable OpenAI DALL-E 3 keys
    const openAiKeys = getUsableOpenAiKeys(getOpenAiApiKeys());
    const hasGemini = hasUsableGeminiKey();
    let lastErr: unknown;

    if (hasGemini) {
      try {
        const parts: Array<Record<string, unknown>> = [];
        if (imageBase64) {
          parts.push({ inlineData: { data: imageBase64, mimeType: mimeType || 'image/png' } });
        }
        parts.push({ text: prompt || 'Minimalist architectural interior' });

        const response = await runWithGeminiKeyRotation((client) =>
          client.models.generateContent({
            model: 'gemini-3.1-flash-lite-image',
            contents: { parts },
            config: {
              imageConfig: {
                aspectRatio: aspectRatio || '1:1',
              },
            },
          }),
        );

        const images: string[] = [];
        for (const part of response.candidates?.[0]?.content?.parts ?? []) {
          if (part.inlineData?.data) {
            const mime = part.inlineData.mimeType || 'image/png';
            images.push(`data:${mime};base64,${part.inlineData.data}`);
          }
        }
        if (images.length > 0) {
          res.json({ images, modelUsed: 'LUNA Image Studio' });
          return;
        }
      } catch (err) {
        lastErr = err;
        if (openAiKeys.length === 0) throw err;
      }
    }

    for (const openAiKey of openAiKeys) {
      try {
        const imageUrl = await callOpenAiImageGeneration({
          apiKey: openAiKey,
          prompt: prompt || 'Minimalist architectural interior',
          aspectRatio,
        });
        res.json({ images: [imageUrl], modelUsed: 'LUNA Image Studio (DALL-E 3)' });
        return;
      } catch (openAiErr) {
        lastErr = openAiErr;
      }
    }

    if (lastErr) throw lastErr;
    res.status(500).json({ error: 'No image data was returned by the model.' });
  } catch (err) {
    const formatted = formatGeminiError(err);
    const requiresPaidKey = formatted.status === 403 || formatted.status === 429;
    res.status(formatted.status).json({
      error: requiresPaidKey
        ? 'Raster image generation requires a billing-enabled API key in Settings > Secrets. You can still use Vector SVG Artwork generation and Image Analysis right now.'
        : formatted.message,
      requiresPaidKey,
    });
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

    const openAiKeys = getUsableOpenAiKeys(getOpenAiApiKeys());
    const groqKeys = getUsableGroqKeys(getGroqApiKeys());
    const hasGemini = hasUsableGeminiKey();
    let lastProviderErr: unknown;

    for (const openAiKey of openAiKeys) {
      try {
        const transcript = await callOpenAiTranscribe({
          apiKey: openAiKey,
          audioBase64,
          mimeType,
          language,
        });
        res.json({ transcript });
        return;
      } catch (openAiErr) {
        lastProviderErr = openAiErr;
      }
    }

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

// Text-to-Speech (OpenAI tts-1 / gemini-3.8-flash-lite-tts)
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

    const openAiKeys = getUsableOpenAiKeys(getOpenAiApiKeys());
    const hasGemini = hasUsableGeminiKey();
    let lastOpenAiErr: unknown;

    for (const openAiKey of openAiKeys) {
      try {
        const { base64Audio, mimeType } = await callOpenAiTts({
          apiKey: openAiKey,
          text,
          voiceName: safeVoice,
        });
        res.json({
          audioDataUrl: `data:${mimeType};base64,${base64Audio}`,
          voiceName: safeVoice,
        });
        return;
      } catch (openAiErr) {
        lastOpenAiErr = openAiErr;
      }
    }

    if (!hasGemini && lastOpenAiErr) throw lastOpenAiErr;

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
    openaiConfigured: hasUsableOpenAiKey(),
    groqConfigured: hasUsableGroqKey(),
    supportedModels: SUPPORTED_MODELS,
    rateLimitPerMinute: 90,
    sandboxTimeoutMs: 1500,
    environment: process.env.NODE_ENV || 'development',
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  // Custom .com domain Host-header router (serves bound published site when external DNS points here)
  app.use(async (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/sites/')) {
      next();
      return;
    }
    const host = (req.get('x-forwarded-host') || req.get('host') || '').toLowerCase();
    const mappedSlug = getSlugByCustomDomain(host);
    if (mappedSlug) {
      const served = await serveHostedSiteRequest(mappedSlug, req.path.replace(/^\/+/, ''), req, res);
      if (served) return;
    }
    next();
  });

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

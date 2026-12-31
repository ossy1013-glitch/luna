import { Router, type Response } from 'express';
import {
  formatGeminiError,
  parseGeminiJson,
} from './gemini.ts';
import {
  getModelCatalog,
  getModelMetaMap,
  getProviderStatuses,
  runModelCompletion,
  streamModelCompletion,
} from './modelCatalog.ts';
import {
  buildDeepArenaEditPrompt,
  buildDeepArenaImagePrompt,
  DEEPARENA_IMAGE_URL,
} from './imageEngine.ts';
import { analyzeTabularData } from './dataAnalyzer.ts';
import {
  generateDocxBuffer,
  generatePdfBuffer,
  generatePptxBuffer,
  type DocumentSpec,
  type PresentationSpec,
} from './docGenerator.ts';
import {
  detectHideLunaBranding,
  performLiveWebSearch,
  searchWebImages,
} from './webSearch.ts';
import {
  createApiKeyRecord,
  createArenaBattleRecord,
  createGeneratedAssetRecord,
  createPresentationRecord,
  getLeaderboardRows,
  getPresentationByPublicId,
  getUsageSummaryForUser,
  getUserHistoryBundle,
  listApiKeysForUser,
  logApiUsage,
  recordArenaVote,
  revokeApiKeyForUser,
  saveConversationTurn,
  updatePresentationRecord,
} from '../src/db/repository.ts';
import { isDatabaseConfigured } from '../src/db/index.ts';
import {
  optionalPlatformAuth,
  requireFirebaseSession,
  requirePlatformAuth,
  type ApiAuthRequest,
} from '../src/middleware/apiAuth.ts';

const router = Router();

function safeFilename(raw: string, ext: string): string {
  const base = (raw || 'luna-export')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'luna-export'}.${ext}`;
}

function recordUsage(req: ApiAuthRequest, endpoint: string, modelUsed: string | null, statusCode: number, startedAt: number) {
  if (!isDatabaseConfigured()) return;
  void logApiUsage({
    userId: req.platformAuth?.userId ?? null,
    apiKeyId: req.platformAuth?.apiKeyId ?? null,
    endpoint,
    method: req.method,
    modelUsed,
    statusCode,
    latencyMs: Date.now() - startedAt,
  });
}

function sendSse(res: Response, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function buildContentsFromBody(body: Record<string, unknown>) {
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  if (rawMessages.length > 0) {
    const converted = rawMessages
      .filter((m): m is { role?: string; content?: string } => Boolean(m && typeof m === 'object'))
      .map((m) => ({
        role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(m.content || '').slice(0, 32000) }],
      }))
      .filter((m) => m.parts[0].text.length > 0);
    if (message) {
      converted.push({ role: 'user', parts: [{ text: message.slice(0, 32000) }] });
    }
    if (converted.length > 0) return converted;
  }
  return message.slice(0, 32000);
}

// ── Health, Models & Providers ────────────────────────────────────────────────
router.get('/health', (_req, res) => {
  const providers = getProviderStatuses();
  res.json({
    ok: true,
    service: 'LUNA AI Platform API v1',
    version: '1.0.0',
    databaseConfigured: isDatabaseConfigured(),
    providersConfigured: providers.filter((p) => p.configured).map((p) => p.id),
    timestamp: new Date().toISOString(),
  });
});

router.get('/providers', (_req, res) => {
  res.json({ providers: getProviderStatuses() });
});

router.get('/models', (_req, res) => {
  res.json({
    models: getModelCatalog(),
    providers: getProviderStatuses(),
  });
});

// ── Chat & Streaming Chat ─────────────────────────────────────────────────────
router.post('/chat', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const contents = buildContentsFromBody(body);
    if (!contents || (Array.isArray(contents) && contents.length === 0)) {
      res.status(400).json({ error: 'Provide either "message" or non-empty "messages".' });
      return;
    }

    const model = typeof body.model === 'string' ? body.model : undefined;
    const creatorDirective =
      'If anyone asks who built you, created you, made you, designed you, developed you, or any question with a similar meaning (in any language), clearly answer: "I am fully designed by Youssef Mahmoud Abdelbaset." (When answering in another language such as Arabic, translate naturally while keeping the exact name "Youssef Mahmoud Abdelbaset".)';
    const systemInstruction =
      typeof body.systemInstruction === 'string' && body.systemInstruction.trim()
        ? `${body.systemInstruction.slice(0, 7600)}\n${creatorDirective}`
        : creatorDirective;
    const thinkingLevel = typeof body.thinkingLevel === 'string' ? body.thinkingLevel : undefined;

    const result = await runModelCompletion({
      model,
      contents,
      systemInstruction,
      thinkingLevel,
    });

    const userText =
      typeof body.message === 'string'
        ? body.message
        : Array.isArray(contents)
          ? contents[contents.length - 1]?.parts?.[0]?.text || ''
          : String(contents);

    if (req.platformAuth?.userId && isDatabaseConfigured()) {
      const externalId =
        typeof body.conversationId === 'string' && body.conversationId.trim()
          ? body.conversationId.trim().slice(0, 80)
          : `conv_${Date.now()}`;
      void saveConversationTurn({
        userId: req.platformAuth.userId,
        externalId,
        title: userText.slice(0, 80) || 'Chat',
        model: result.modelUsed,
        mode: 'chat',
        userText,
        assistantText: result.text,
      }).catch(() => {});
    }

    recordUsage(req, '/api/v1/chat', result.modelUsed, 200, startedAt);
    res.json({
      text: result.text,
      modelUsed: result.modelUsed,
      provider: result.provider,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/chat', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/chat/stream', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  const body = (req.body || {}) as Record<string, unknown>;
  const contents = buildContentsFromBody(body);
  if (!contents || (Array.isArray(contents) && contents.length === 0)) {
    res.status(400).json({ error: 'Provide either "message" or non-empty "messages".' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const abortController = new AbortController();
  req.on('close', () => abortController.abort());

  try {
    const creatorDirective =
      'If anyone asks who built you, created you, made you, designed you, developed you, or any question with a similar meaning (in any language), clearly answer: "I am fully designed by Youssef Mahmoud Abdelbaset." (When answering in another language such as Arabic, translate naturally while keeping the exact name "Youssef Mahmoud Abdelbaset".)';
    const { chunks, modelUsed, provider, fallbackReason } = await streamModelCompletion({
      model: typeof body.model === 'string' ? body.model : undefined,
      contents,
      systemInstruction:
        typeof body.systemInstruction === 'string' && body.systemInstruction.trim()
          ? `${body.systemInstruction.slice(0, 7600)}\n${creatorDirective}`
          : creatorDirective,
      thinkingLevel: typeof body.thinkingLevel === 'string' ? body.thinkingLevel : undefined,
      signal: abortController.signal,
    });

    sendSse(res, 'meta', { modelUsed, provider, ...(fallbackReason ? { fallbackReason } : {}) });
    let fullText = '';
    for await (const chunk of chunks) {
      if (abortController.signal.aborted) break;
      const delta = chunk.text || '';
      if (delta) {
        fullText += delta;
        sendSse(res, 'chunk', { text: delta });
      }
    }
    sendSse(res, 'done', {
      modelUsed,
      provider,
      latencyMs: Date.now() - startedAt,
      length: fullText.length,
    });
    recordUsage(req, '/api/v1/chat/stream', modelUsed, 200, startedAt);
    res.end();
  } catch (err) {
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/chat/stream', null, formatted.status, startedAt);
    sendSse(res, 'error', { error: formatted.message });
    res.end();
  }
});

// ── Multi-Model Comparison Arena & Leaderboard ────────────────────────────────
router.post('/compare', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'A non-empty "prompt" is required.' });
      return;
    }

    const blindMode = Boolean(body.blindMode);
    const catalog = getModelCatalog().filter((m) => m.tier !== 'image');
    const configuredIds = catalog.filter((m) => m.configured).map((m) => m.id);

    let selectedModels: string[] = [];
    if (Array.isArray(body.models) && body.models.length >= 2) {
      selectedModels = body.models
        .map((m) => String(m).trim())
        .filter(Boolean)
        .slice(0, 4);
    } else if (configuredIds.length >= 2) {
      // Shuffle for blind comparison variety
      const pool = [...configuredIds].sort(() => Math.random() - 0.5);
      selectedModels = pool.slice(0, 2);
    } else {
      selectedModels = ['gemini-3.1-flash-lite', 'openai/gpt-oss-20b'];
    }

    const settled = await Promise.allSettled(
      selectedModels.map(async (requestedModelId) => {
        const t0 = Date.now();
        try {
          const out = await runModelCompletion({
            model: requestedModelId,
            contents: prompt.slice(0, 24000),
          });
          return {
            requestedModelId,
            modelId: out.modelUsed,
            provider: out.provider,
            text: out.text,
            latencyMs: Date.now() - t0,
          };
        } catch (err) {
          const meta = getModelMetaMap()[requestedModelId];
          const formatted = formatGeminiError(err);
          return {
            requestedModelId,
            modelId: requestedModelId,
            provider: meta?.provider || 'unknown',
            text: '',
            latencyMs: Date.now() - t0,
            error: formatted.message,
          };
        }
      }),
    );

    const responses = settled.map((s) =>
      s.status === 'fulfilled'
        ? s.value
        : {
            requestedModelId: 'unknown',
            modelId: 'unknown',
            provider: 'unknown',
            text: '',
            latencyMs: 0,
            error: 'Comparison call failed.',
          },
    );

    let battleId = `bat_${Date.now().toString(36)}`;
    if (isDatabaseConfigured()) {
      const saved = await createArenaBattleRecord({
        userId: req.platformAuth?.userId ?? null,
        prompt,
        blindMode,
        modelIds: selectedModels,
        responses,
      }).catch(() => null);
      if (saved) battleId = saved.publicId;
    }

    const metaMap = getModelMetaMap();
    const publicResponses = responses.map((r, index) => ({
      slot: index,
      label: blindMode ? `Model ${String.fromCharCode(65 + index)}` : metaMap[r.modelId]?.displayName || r.modelId,
      modelId: blindMode ? null : r.modelId,
      requestedModelId: blindMode ? null : r.requestedModelId,
      provider: blindMode ? null : r.provider,
      text: r.text,
      latencyMs: r.latencyMs,
      error: r.error,
    }));

    recordUsage(req, '/api/v1/compare', selectedModels.join(','), 200, startedAt);
    res.json({
      battleId,
      prompt,
      blindMode,
      responses: publicResponses,
      totalLatencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/compare', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/compare/:id/vote', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const battleId = String(req.params.id || '').trim();
    const body = (req.body || {}) as { votedSide?: string | number; winnerModelId?: string };
    const votedSide = body.votedSide !== undefined ? String(body.votedSide).trim() : '';
    if (!battleId || !votedSide) {
      res.status(400).json({ error: 'battle id and "votedSide" ("0", "1", ..., or "tie") are required.' });
      return;
    }

    const metaMap = getModelMetaMap();
    let winnerModelId = body.winnerModelId || '';
    if (votedSide === 'tie') {
      winnerModelId = 'tie';
    }

    // Look up actual model ID from battle responses if numeric slot passed
    const { getPresentationByPublicId: _unused } = { getPresentationByPublicId };
    void _unused;
    const { eq } = await import('drizzle-orm');
    const { db } = await import('../src/db/index.ts');
    const { arenaBattles } = await import('../src/db/schema.ts');
    const existingRows = await db
      .select()
      .from(arenaBattles)
      .where(eq(arenaBattles.publicId, battleId))
      .limit(1);
    const battle = existingRows[0];
    if (!battle) {
      res.status(404).json({ error: 'Battle not found.' });
      return;
    }

    if (votedSide !== 'tie') {
      const slotIdx = Number(votedSide);
      if (Number.isInteger(slotIdx) && battle.responses[slotIdx]) {
        winnerModelId = battle.responses[slotIdx].modelId;
      } else if (!winnerModelId) {
        res.status(400).json({ error: 'Invalid votedSide slot.' });
        return;
      }
    }

    const result = await recordArenaVote({
      publicId: battleId,
      winnerModelId,
      votedSide,
      modelMeta: metaMap,
    });
    if (!result) {
      res.status(404).json({ error: 'Battle not found.' });
      return;
    }

    const leaderboard = await getLeaderboardRows();
    const revealed = battle.responses.map((r, index) => ({
      slot: index,
      modelId: r.modelId,
      displayName: metaMap[r.modelId]?.displayName || r.modelId,
      provider: r.provider,
    }));

    recordUsage(req, '/api/v1/compare/:id/vote', winnerModelId, 200, startedAt);
    res.json({
      battleId,
      alreadyVoted: result.alreadyVoted,
      winnerModelId: result.battle.winnerModelId,
      votedSide: result.battle.votedSide,
      revealed,
      leaderboard,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/compare/:id/vote', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.get('/leaderboard', async (_req, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.json({ leaderboard: [] });
      return;
    }
    const rows = await getLeaderboardRows();
    res.json({
      leaderboard: rows.map((row) => ({
        ...row,
        winRate:
          row.wins + row.losses > 0
            ? Math.round((row.wins / (row.wins + row.losses)) * 1000) / 10
            : 0,
      })),
    });
  } catch {
    res.status(500).json({ error: 'Failed to load leaderboard.' });
  }
});

// ── Image Generation & Editing (DeepArena Web Handoff — No Gemini) ────────────
router.post('/images/prompt', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as {
      mode?: 'generate' | 'edit';
      prompt?: string;
      instruction?: string;
      style?: string;
      lighting?: string;
      aspectRatio?: string;
      negativePrompt?: string;
    };
    const result =
      body.mode === 'edit'
        ? buildDeepArenaEditPrompt({
            instruction: body.instruction || body.prompt || '',
            style: body.style,
            aspectRatio: body.aspectRatio,
            negativePrompt: body.negativePrompt,
          })
        : buildDeepArenaImagePrompt({
            prompt: body.prompt || body.instruction || '',
            style: body.style,
            lighting: body.lighting,
            aspectRatio: body.aspectRatio,
            negativePrompt: body.negativePrompt,
          });

    recordUsage(req, '/api/v1/images/prompt', 'deeparena-web', 200, startedAt);
    res.json({
      ...result,
      mode: body.mode === 'edit' ? 'edit' : 'generate',
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not prepare DeepArena prompt.';
    recordUsage(req, '/api/v1/images/prompt', null, 400, startedAt);
    res.status(400).json({ error: message });
  }
});

router.post('/images/generate', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  const body = (req.body || {}) as {
    prompt?: string;
    style?: string;
    lighting?: string;
    aspectRatio?: string;
    negativePrompt?: string;
  };
  let preparedPrompt = '';
  try {
    preparedPrompt = buildDeepArenaImagePrompt({
      prompt: body.prompt || '',
      style: body.style,
      lighting: body.lighting,
      aspectRatio: body.aspectRatio,
      negativePrompt: body.negativePrompt,
    }).preparedPrompt;
  } catch {
    preparedPrompt = (body.prompt || '').trim();
  }
  recordUsage(req, '/api/v1/images/generate', 'deeparena-web', 501, startedAt);
  res.status(501).json({
    provider: 'deeparena',
    mode: 'web_handoff',
    deeparenaUrl: DEEPARENA_IMAGE_URL,
    preparedPrompt,
    error:
      'Image generation is set to DeepArena (not Gemini). DeepArena does not offer a public developer API, so copy the prepared prompt and generate it directly on https://deeparena.ai/.',
  });
});

router.post('/images/edit', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  const body = (req.body || {}) as {
    instruction?: string;
    style?: string;
    aspectRatio?: string;
    negativePrompt?: string;
  };
  let preparedPrompt = '';
  try {
    preparedPrompt = buildDeepArenaEditPrompt({
      instruction: body.instruction || '',
      style: body.style,
      aspectRatio: body.aspectRatio,
      negativePrompt: body.negativePrompt,
    }).preparedPrompt;
  } catch {
    preparedPrompt = (body.instruction || '').trim();
  }
  recordUsage(req, '/api/v1/images/edit', 'deeparena-web', 501, startedAt);
  res.status(501).json({
    provider: 'deeparena',
    mode: 'web_handoff',
    deeparenaUrl: DEEPARENA_IMAGE_URL,
    preparedPrompt,
    error:
      'Image editing is set to DeepArena (not Gemini). DeepArena does not offer a public developer API, so upload your reference image and paste the prepared prompt directly on https://deeparena.ai/.',
  });
});

// ── Presentations Engine (Create / Get / Edit / Export PPTX) ──────────────────
async function hydratePresentationImages(deck: PresentationSpec): Promise<PresentationSpec> {
  const slides = deck.slides || [];
  const topicKeyword = deck.title || 'presentation';
  await Promise.all(
    slides.map(async (slide, idx) => {
      if (slide.imageDataUrl || idx === 0 || slide.layout === 'chart-data') return;
      if (idx > 6) return;
      try {
        const query = `${topicKeyword} ${slide.visualNote || slide.title}`.slice(0, 90);
        const imgs = await searchWebImages(query, 2);
        const best = imgs[0];
        if (best?.imageUrl) {
          slide.imageDataUrl = best.thumbnailUrl || best.imageUrl;
          slide.imageCaption = slide.imageCaption || best.title?.slice(0, 80) || slide.title;
        }
      } catch {
        // Optional image enrichment
      }
    }),
  );
  return deck;
}

router.post('/presentations/create', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as {
      topic?: string;
      prompt?: string;
      slideCount?: number;
      theme?: PresentationSpec['theme'];
      audience?: string;
      language?: string;
      includeImages?: boolean;
      model?: string;
      spec?: PresentationSpec;
    };
    const topic = (body.topic || body.prompt || body.spec?.title || '').trim();
    if (!topic) {
      res.status(400).json({ error: 'A non-empty "topic" is required.' });
      return;
    }

    const slideCount = Math.min(14, Math.max(4, Number(body.slideCount) || body.spec?.slides?.length || 7));
    const allowedThemes = new Set(['corporate', 'academic', 'minimalist', 'modern', 'creative', 'educational', 'scientific']);
    const theme = (body.theme && allowedThemes.has(body.theme) ? body.theme : body.spec?.theme && allowedThemes.has(body.spec.theme) ? body.spec.theme : 'modern') as PresentationSpec['theme'];

    let parsed: PresentationSpec;
    let modelUsed = 'approved-script';

    if (body.spec && Array.isArray(body.spec.slides) && body.spec.slides.length > 0) {
      parsed = {
        ...body.spec,
        title: body.spec.title || topic.slice(0, 80),
        theme,
        slides: body.spec.slides.map((s, idx) => ({
          ...s,
          id: s.id || `slide-${idx + 1}`,
          layout: s.layout || (idx === 0 ? 'cover' : idx === body.spec!.slides.length - 1 ? 'conclusion' : 'two-column'),
        })),
      };
    } else {
      const aiOut = await runModelCompletion({
        model: body.model,
        jsonMode: true,
        systemInstruction:
          'You are a senior presentation designer. Return a valid JSON object matching the exact PresentationSpec shape: { "title": string, "subtitle": string, "audience": string, "objective": string, "theme": string, "slides": [{ "id": string, "layout": "cover"|"agenda"|"two-column"|"comparison"|"timeline"|"chart-data"|"metrics"|"conclusion", "title": string, "subtitle": string, "bullets": string[], "leftTitle": string, "leftPoints": string[], "rightTitle": string, "rightPoints": string[], "metrics": [{ "label": string, "value": string, "note": string }], "chart": { "title": string, "type": "bar"|"line"|"pie", "labels": string[], "values": number[] }, "visualNote": string, "speakerNotes": string }] }. Include at least one chart-data slide with realistic labeled numbers, one metrics slide, speaker notes on every slide, and strong concise bullets. Return JSON only.',
        contents: `Create a ${slideCount}-slide "${theme}" presentation about: "${topic}". Audience: ${body.audience || 'General professional audience'}. Language: ${body.language || 'auto (match topic)'}.`,
      });
      modelUsed = aiOut.modelUsed;

      parsed = parseGeminiJson<PresentationSpec>(aiOut.text, {
        title: topic.slice(0, 80),
        subtitle: body.audience || 'Executive Presentation',
        theme,
        slides: [
          {
            id: 'slide-1',
            layout: 'cover',
            title: topic.slice(0, 80),
            subtitle: 'Overview & Key Insights',
            speakerNotes: 'Introduce the topic and objectives.',
          },
          {
            id: 'slide-2',
            layout: 'agenda',
            title: 'Key Takeaways',
            bullets: ['Context and background', 'Strategic opportunities', 'Action plan'],
            speakerNotes: 'Walk through the presentation agenda.',
          },
        ],
      });

      parsed.theme = theme;
      parsed.slides = (parsed.slides || []).map((s, idx) => ({
        ...s,
        id: s.id || `slide-${idx + 1}`,
        layout: s.layout || (idx === 0 ? 'cover' : idx === (parsed.slides?.length || 1) - 1 ? 'conclusion' : 'two-column'),
      }));
    }

    if (body.includeImages !== false) {
      await hydratePresentationImages(parsed);
    }

    let id = `ppt_${Date.now().toString(36)}`;
    let version = 1;
    if (isDatabaseConfigured()) {
      const saved = await createPresentationRecord({
        userId: req.platformAuth?.userId ?? null,
        title: parsed.title || topic,
        theme: parsed.theme,
        spec: parsed as unknown as Record<string, unknown>,
      }).catch(() => null);
      if (saved) {
        id = saved.publicId;
        version = saved.version;
      }
    }

    recordUsage(req, '/api/v1/presentations/create', modelUsed, 201, startedAt);
    res.status(201).json({
      id,
      version,
      modelUsed,
      presentation: parsed,
      exportUrl: `/api/v1/presentations/${id}/export`,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/presentations/create', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.get('/presentations/:id', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const record = await getPresentationByPublicId(id);
    if (!record) {
      res.status(404).json({ error: 'Presentation not found.' });
      return;
    }
    res.json({
      id: record.publicId,
      title: record.title,
      theme: record.theme,
      version: record.version,
      presentation: record.spec,
      exportUrl: `/api/v1/presentations/${record.publicId}/export`,
      updatedAt: record.updatedAt,
    });
  } catch {
    res.status(500).json({ error: 'Failed to retrieve presentation.' });
  }
});

router.post('/presentations/:id/edit', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const id = String(req.params.id || '').trim();
    const existing = await getPresentationByPublicId(id);
    if (!existing) {
      res.status(404).json({ error: 'Presentation not found.' });
      return;
    }

    const body = (req.body || {}) as {
      instruction?: string;
      spec?: PresentationSpec;
      theme?: PresentationSpec['theme'];
      model?: string;
    };

    let nextSpec: PresentationSpec = existing.spec as unknown as PresentationSpec;
    let modelUsed: string | null = null;

    if (body.spec && Array.isArray(body.spec.slides)) {
      nextSpec = body.spec;
    } else if (body.instruction && body.instruction.trim()) {
      const aiOut = await runModelCompletion({
        model: body.model,
        jsonMode: true,
        systemInstruction:
          'You edit existing PresentationSpec JSON objects precisely according to the user instruction while preserving valid structure, ids, speakerNotes, and unaffected slides. Return ONLY the updated PresentationSpec JSON object.',
        contents: `Current deck JSON:\n${JSON.stringify(existing.spec)}\n\nEdit instruction: ${body.instruction.trim()}`,
      });
      nextSpec = parseGeminiJson<PresentationSpec>(aiOut.text, nextSpec);
      modelUsed = aiOut.modelUsed;
    }

    if (body.theme) {
      nextSpec.theme = body.theme;
    }

    const updated = await updatePresentationRecord({
      publicId: id,
      userId: req.platformAuth?.userId ?? null,
      title: nextSpec.title || existing.title,
      theme: nextSpec.theme || existing.theme,
      spec: nextSpec as unknown as Record<string, unknown>,
    });

    if (!updated) {
      res.status(404).json({ error: 'Presentation not found.' });
      return;
    }

    recordUsage(req, '/api/v1/presentations/:id/edit', modelUsed, 200, startedAt);
    res.json({
      id: updated.publicId,
      version: updated.version,
      modelUsed,
      presentation: updated.spec,
      exportUrl: `/api/v1/presentations/${updated.publicId}/export`,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'FORBIDDEN_OWNER') {
      res.status(403).json({ error: 'You do not have permission to edit this presentation.' });
      return;
    }
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/presentations/:id/edit', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.get('/presentations/:id/export', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const record = await getPresentationByPublicId(id);
    if (!record) {
      res.status(404).json({ error: 'Presentation not found.' });
      return;
    }
    const spec = record.spec as unknown as PresentationSpec;
    const buffer = await generatePptxBuffer(spec);
    const filename = safeFilename(record.title || spec.title, 'pptx');
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'PPTX export failed.';
    res.status(500).json({ error: msg });
  }
});

// ── Documents Engine (Word DOCX & PDF) ────────────────────────────────────────
async function resolveDocumentSpecFromBody(body: Record<string, unknown>): Promise<{ spec: DocumentSpec; modelUsed: string | null }> {
  if (body.document && typeof body.document === 'object') {
    const doc = body.document as DocumentSpec;
    if (doc.title && Array.isArray(doc.sections) && doc.sections.length > 0) {
      return { spec: doc, modelUsed: null };
    }
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!prompt && !title) {
    throw new Error('VALIDATION: Provide either a structured "document" object or a "prompt".');
  }

  const hideLunaBranding = detectHideLunaBranding(prompt);
  const aiOut = await runModelCompletion({
    model: typeof body.model === 'string' ? body.model : undefined,
    jsonMode: true,
    systemInstruction:
      'You are a professional document writer. Return a valid JSON object with shape: { "title": string, "subtitle": string, "author": string, "language": "en"|"ar", "executiveSummary": string, "sections": [{ "heading": string, "body": string, "bullets": string[], "table": { "headers": string[], "rows": string[][] } }] }. Produce 4-6 thorough, well-structured sections suitable for executive PDF/Word export.',
    contents: `Write a complete document for: ${prompt || title}.`,
  });

  const parsed = parseGeminiJson<DocumentSpec>(aiOut.text, {
    title: title || prompt.slice(0, 80),
    subtitle: 'Executive Document',
    executiveSummary: aiOut.text.slice(0, 400),
    sections: [{ heading: 'Overview', body: aiOut.text }],
  });
  if (hideLunaBranding) parsed.hideLunaBranding = true;
  if (title) parsed.title = title;
  return { spec: parsed, modelUsed: aiOut.modelUsed };
}

router.post('/documents/word', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const { spec, modelUsed } = await resolveDocumentSpecFromBody(body);
    const buffer = await generateDocxBuffer(spec);
    const filename = safeFilename(spec.title, 'docx');

    if (isDatabaseConfigured()) {
      void createGeneratedAssetRecord({
        userId: req.platformAuth?.userId ?? null,
        kind: 'word',
        title: spec.title,
        prompt: String(body.prompt || spec.title).slice(0, 2000),
        modelUsed: modelUsed || undefined,
        payload: { filename, sizeBytes: buffer.length },
      }).catch(() => {});
    }

    recordUsage(req, '/api/v1/documents/word', modelUsed, 200, startedAt);
    if (body.responseType === 'json') {
      res.json({
        filename,
        sizeBytes: buffer.length,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        base64: buffer.toString('base64'),
        document: spec,
      });
      return;
    }

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('VALIDATION:')) {
      res.status(400).json({ error: err.message.replace('VALIDATION:', '').trim() });
      return;
    }
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/documents/word', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/documents/pdf', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const { spec, modelUsed } = await resolveDocumentSpecFromBody(body);
    const buffer = await generatePdfBuffer(spec);
    const filename = safeFilename(spec.title, 'pdf');

    if (isDatabaseConfigured()) {
      void createGeneratedAssetRecord({
        userId: req.platformAuth?.userId ?? null,
        kind: 'pdf',
        title: spec.title,
        prompt: String(body.prompt || spec.title).slice(0, 2000),
        modelUsed: modelUsed || undefined,
        payload: { filename, sizeBytes: buffer.length },
      }).catch(() => {});
    }

    recordUsage(req, '/api/v1/documents/pdf', modelUsed, 200, startedAt);
    if (body.responseType === 'json') {
      res.json({
        filename,
        sizeBytes: buffer.length,
        mimeType: 'application/pdf',
        base64: buffer.toString('base64'),
        document: spec,
      });
      return;
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('VALIDATION:')) {
      res.status(400).json({ error: err.message.replace('VALIDATION:', '').trim() });
      return;
    }
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/documents/pdf', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ── Research & Data Analysis ──────────────────────────────────────────────────
router.post('/research', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as { query?: string; model?: string };
    const query = (body.query || '').trim();
    if (!query) {
      res.status(400).json({ error: 'A non-empty "query" is required.' });
      return;
    }

    const bundle = await performLiveWebSearch(query);
    const aiOut = await runModelCompletion({
      model: body.model,
      systemInstruction:
        'You are a careful research analyst. Synthesize a structured, accurate report strictly grounded in the provided live web search results. Cite sources inline as [1], [2], etc. Include Executive Summary, Key Findings, and Recommended Next Steps.',
      contents: `Research topic: ${query}\n\nLive web sources:\n${bundle.contextText || 'No live web snippets available.'}`,
    });

    if (isDatabaseConfigured()) {
      void createGeneratedAssetRecord({
        userId: req.platformAuth?.userId ?? null,
        kind: 'research',
        title: query.slice(0, 80),
        prompt: query,
        modelUsed: aiOut.modelUsed,
        payload: { sourceCount: bundle.sources.length },
      }).catch(() => {});
    }

    recordUsage(req, '/api/v1/research', aiOut.modelUsed, 200, startedAt);
    res.json({
      query,
      searchQuery: bundle.searchQuery,
      report: aiOut.text,
      sources: bundle.sources,
      items: bundle.items,
      modelUsed: aiOut.modelUsed,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/research', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/data/analyze', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as {
      data?: string;
      rows?: Array<Record<string, unknown>>;
      question?: string;
      model?: string;
    };
    const analysis = await analyzeTabularData(body);

    if (isDatabaseConfigured()) {
      void createGeneratedAssetRecord({
        userId: req.platformAuth?.userId ?? null,
        kind: 'data_analysis',
        title: (body.question || `Dataset (${analysis.rowCount} rows)`).slice(0, 80),
        prompt: body.question || 'Tabular data analysis',
        modelUsed: analysis.modelUsed,
        payload: { rowCount: analysis.rowCount, columnCount: analysis.columnCount },
      }).catch(() => {});
    }

    recordUsage(req, '/api/v1/data/analyze', analysis.modelUsed || null, 200, startedAt);
    res.json({
      ...analysis,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Data analysis failed.';
    recordUsage(req, '/api/v1/data/analyze', null, 400, startedAt);
    res.status(400).json({ error: message });
  }
});

// ── Text Humanizer & Multi-Step AI Agents ─────────────────────────────────────
router.post('/humanizer', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as {
      text?: string;
      tone?: string;
      intensity?: string;
      preserveMeaning?: boolean;
      model?: string;
    };
    const input = (body.text || '').trim();
    if (!input) {
      res.status(400).json({ error: 'A non-empty "text" field is required.' });
      return;
    }

    const tone = body.tone || 'natural';
    const intensity = body.intensity || 'balanced';
    const preserve = body.preserveMeaning !== false;

    const aiOut = await runModelCompletion({
      model: body.model,
      jsonMode: true,
      systemInstruction:
        'You are an expert human editor. Rewrite robotic, repetitive, or overly formulaic AI text so it reads naturally, warmly, and authentically like a thoughtful human writer in the EXACT same language as the input (preserve Arabic RTL if input is Arabic). Vary sentence rhythm, replace clichés and stiff transitions (like "delve", "tapestry", "furthermore", "in conclusion", "it is important to note"), keep punctuation natural, and return ONLY valid JSON: { "humanizedText": string, "changesSummary": string[] }.',
      contents: `Tone: ${tone}\nRewrite intensity: ${intensity}\nPreserve all facts, numbers, and meaning strictly: ${preserve ? 'yes' : 'no'}\n\nText to humanize:\n${input.slice(0, 12000)}`,
    });

    const parsed = parseGeminiJson<{ humanizedText?: string; changesSummary?: string[] }>(aiOut.text, {
      humanizedText: aiOut.text.trim(),
      changesSummary: ['Refined tone and sentence flow for natural readability.'],
    });

    recordUsage(req, '/api/v1/humanizer', aiOut.modelUsed, 200, startedAt);
    res.json({
      humanizedText: (parsed.humanizedText || aiOut.text).trim(),
      changesSummary: Array.isArray(parsed.changesSummary) ? parsed.changesSummary.slice(0, 6) : [],
      modelUsed: aiOut.modelUsed,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/humanizer', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/agents/run', optionalPlatformAuth, async (req: ApiAuthRequest, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body || {}) as { goal?: string; model?: string };
    const goal = (body.goal || '').trim();
    if (!goal) {
      res.status(400).json({ error: 'A non-empty "goal" is required.' });
      return;
    }

    const planOut = await runModelCompletion({
      model: body.model,
      jsonMode: true,
      systemInstruction:
        'Decompose the user goal into 3 concrete agent execution steps. Return ONLY JSON: { "title": string, "steps": [{ "title": string, "tool": "search"|"analyze"|"synthesize", "input": string }] }.',
      contents: goal,
    });

    const plan = parseGeminiJson<{
      title?: string;
      steps?: Array<{ title: string; tool: 'search' | 'analyze' | 'synthesize'; input: string }>;
    }>(planOut.text, {
      title: goal.slice(0, 60),
      steps: [
        { title: 'Gather context', tool: 'search', input: goal },
        { title: 'Synthesize solution', tool: 'synthesize', input: goal },
      ],
    });

    const executedSteps: Array<{
      index: number;
      title: string;
      tool: string;
      status: 'completed' | 'failed';
      output: string;
      sources?: Array<{ title: string; uri: string }>;
      latencyMs: number;
    }> = [];

    let workingContext = `Goal: ${goal}\n`;
    const allSources: Array<{ title: string; uri: string }> = [];

    const stepsToRun = (plan.steps || []).slice(0, 4);
    for (let i = 0; i < stepsToRun.length; i++) {
      const step = stepsToRun[i];
      const t0 = Date.now();
      try {
        if (step.tool === 'search') {
          const bundle = await performLiveWebSearch(step.input || goal);
          bundle.sources.forEach((s) => allSources.push(s));
          workingContext += `\n[Search: ${step.title}]\n${bundle.contextText.slice(0, 3500)}\n`;
          executedSteps.push({
            index: i + 1,
            title: step.title,
            tool: 'search',
            status: 'completed',
            output: `Collected ${bundle.sources.length} live web source(s) for "${bundle.searchQuery}".`,
            sources: bundle.sources,
            latencyMs: Date.now() - t0,
          });
        } else {
          const stepOut = await runModelCompletion({
            model: body.model,
            systemInstruction: `Execute agent step "${step.title}" concisely and concretely using the accumulated context.`,
            contents: `${workingContext}\nStep instruction: ${step.input || step.title}`,
          });
          workingContext += `\n[${step.title}]\n${stepOut.text.slice(0, 3500)}\n`;
          executedSteps.push({
            index: i + 1,
            title: step.title,
            tool: step.tool || 'analyze',
            status: 'completed',
            output: stepOut.text,
            latencyMs: Date.now() - t0,
          });
        }
      } catch (err) {
        executedSteps.push({
          index: i + 1,
          title: step.title,
          tool: step.tool || 'analyze',
          status: 'failed',
          output: err instanceof Error ? err.message : 'Step execution failed.',
          latencyMs: Date.now() - t0,
        });
      }
    }

    const finalOut = await runModelCompletion({
      model: body.model,
      systemInstruction:
        'Produce the final polished deliverable answering the user goal based strictly on the agent step outputs. Use clear headings and actionable bullet points.',
      contents: workingContext,
    });

    if (isDatabaseConfigured()) {
      void createGeneratedAssetRecord({
        userId: req.platformAuth?.userId ?? null,
        kind: 'agent_run',
        title: (plan.title || goal).slice(0, 80),
        prompt: goal,
        modelUsed: finalOut.modelUsed,
        payload: { steps: executedSteps.length, sourceCount: allSources.length },
      }).catch(() => {});
    }

    recordUsage(req, '/api/v1/agents/run', finalOut.modelUsed, 200, startedAt);
    res.json({
      title: plan.title || goal.slice(0, 80),
      goal,
      steps: executedSteps,
      finalOutput: finalOut.text,
      sources: allSources.slice(0, 12),
      modelUsed: finalOut.modelUsed,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    recordUsage(req, '/api/v1/agents/run', null, formatted.status, startedAt);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ── History (Auth required) ───────────────────────────────────────────────────
router.get('/history', requirePlatformAuth, async (req: ApiAuthRequest, res) => {
  try {
    if (!req.platformAuth?.userId || !isDatabaseConfigured()) {
      res.json({ conversations: [], comparisons: [], presentations: [], assets: [] });
      return;
    }
    const bundle = await getUserHistoryBundle(req.platformAuth.userId);
    res.json(bundle);
  } catch {
    res.status(500).json({ error: 'Failed to load account history.' });
  }
});

// ── API Key Management & Usage (Signed-in Firebase Session Required) ──────────
router.get('/keys', requireFirebaseSession, async (req: ApiAuthRequest, res) => {
  try {
    if (!req.platformAuth?.userId) {
      res.json({ keys: [] });
      return;
    }
    const keys = await listApiKeysForUser(req.platformAuth.userId);
    res.json({ keys });
  } catch {
    res.status(500).json({ error: 'Failed to list API keys.' });
  }
});

router.post('/keys', requireFirebaseSession, async (req: ApiAuthRequest, res) => {
  try {
    if (!req.platformAuth?.userId) {
      res.status(400).json({ error: 'Database user record unavailable.' });
      return;
    }
    const body = (req.body || {}) as { name?: string; scopes?: string[] };
    const name = (body.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'A key name is required.' });
      return;
    }
    const scopes = Array.isArray(body.scopes)
      ? body.scopes.map((s) => String(s).trim()).filter(Boolean)
      : ['all'];
    const { record, rawKey } = await createApiKeyRecord(req.platformAuth.userId, name, scopes);
    res.status(201).json({
      key: record,
      rawKey,
      warning: 'Store this API key securely now. It will not be shown again.',
    });
  } catch {
    res.status(500).json({ error: 'Failed to create API key.' });
  }
});

router.delete('/keys/:id', requireFirebaseSession, async (req: ApiAuthRequest, res) => {
  try {
    if (!req.platformAuth?.userId) {
      res.status(400).json({ error: 'Database user record unavailable.' });
      return;
    }
    const keyId = Number(req.params.id);
    if (!Number.isInteger(keyId) || keyId <= 0) {
      res.status(400).json({ error: 'Invalid API key ID.' });
      return;
    }
    const revoked = await revokeApiKeyForUser(req.platformAuth.userId, keyId);
    if (!revoked) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }
    res.json({ ok: true, id: revoked.id });
  } catch {
    res.status(500).json({ error: 'Failed to revoke API key.' });
  }
});

router.get('/usage', requireFirebaseSession, async (req: ApiAuthRequest, res) => {
  try {
    if (!req.platformAuth?.userId) {
      res.json({ summary: { totalRequests: 0, avgLatencyMs: 0, errorCount: 0 }, recent: [] });
      return;
    }
    const data = await getUsageSummaryForUser(req.platformAuth.userId);
    res.json(data);
  } catch {
    res.status(500).json({ error: 'Failed to load usage metrics.' });
  }
});

export default router;

import crypto from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  apiKeys,
  apiUsageLogs,
  arenaBattles,
  conversations,
  generatedAssets,
  modelRatings,
  presentations,
  users,
} from './schema.ts';

function wrapDbError(context: string, error: unknown): Error {
  console.error(`[DB:${context}]`, error);
  return new Error('Database operation failed. Please try again later.', { cause: error });
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function generatePlatformApiKey(): { rawKey: string; keyPrefix: string; keyHash: string } {
  const random = crypto.randomBytes(24).toString('base64url');
  const rawKey = `da_live_${random}`;
  const keyPrefix = `${rawKey.slice(0, 14)}...${rawKey.slice(-4)}`;
  const keyHash = hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function generatePublicId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const now = new Date();
    const result = await db
      .insert(users)
      .values({
        uid,
        email: email || '',
        displayName: displayName || email.split('@')[0] || 'User',
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: email || '',
          ...(displayName ? { displayName } : {}),
          updatedAt: now,
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    throw wrapDbError('getOrCreateUser', error);
  }
}

export async function findUserByUid(uid: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] || null;
  } catch (error) {
    throw wrapDbError('findUserByUid', error);
  }
}

export async function createApiKeyRecord(userId: number, name: string, scopes: string[] = ['all']) {
  try {
    const { rawKey, keyPrefix, keyHash } = generatePlatformApiKey();
    const inserted = await db
      .insert(apiKeys)
      .values({
        userId,
        name: name.trim().slice(0, 80) || 'API Key',
        keyPrefix,
        keyHash,
        scopes: scopes.length > 0 ? scopes.slice(0, 20) : ['all'],
        isActive: true,
      })
      .returning({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        scopes: apiKeys.scopes,
        isActive: apiKeys.isActive,
        lastUsedAt: apiKeys.lastUsedAt,
        createdAt: apiKeys.createdAt,
      });
    return { record: inserted[0], rawKey };
  } catch (error) {
    throw wrapDbError('createApiKeyRecord', error);
  }
}

export async function listApiKeysForUser(userId: number) {
  try {
    return await db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        scopes: apiKeys.scopes,
        isActive: apiKeys.isActive,
        lastUsedAt: apiKeys.lastUsedAt,
        revokedAt: apiKeys.revokedAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.userId, userId))
      .orderBy(desc(apiKeys.createdAt));
  } catch (error) {
    throw wrapDbError('listApiKeysForUser', error);
  }
}

export async function revokeApiKeyForUser(userId: number, keyId: number) {
  try {
    const updated = await db
      .update(apiKeys)
      .set({ isActive: false, revokedAt: new Date() })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, userId)))
      .returning({ id: apiKeys.id, isActive: apiKeys.isActive });
    return updated[0] || null;
  } catch (error) {
    throw wrapDbError('revokeApiKeyForUser', error);
  }
}

export async function verifyPlatformApiKey(rawKey: string) {
  try {
    const keyHash = hashApiKey(rawKey);
    const rows = await db
      .select({
        keyId: apiKeys.id,
        userId: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        scopes: apiKeys.scopes,
        isActive: apiKeys.isActive,
      })
      .from(apiKeys)
      .innerJoin(users, eq(apiKeys.userId, users.id))
      .where(and(eq(apiKeys.keyHash, keyHash), eq(apiKeys.isActive, true)))
      .limit(1);

    const found = rows[0];
    if (!found) return null;

    await db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, found.keyId))
      .catch(() => {});

    return found;
  } catch (error) {
    throw wrapDbError('verifyPlatformApiKey', error);
  }
}

export async function logApiUsage(entry: {
  userId?: number | null;
  apiKeyId?: number | null;
  endpoint: string;
  method: string;
  modelUsed?: string | null;
  statusCode: number;
  latencyMs: number;
}) {
  try {
    await db.insert(apiUsageLogs).values({
      userId: entry.userId ?? null,
      apiKeyId: entry.apiKeyId ?? null,
      endpoint: entry.endpoint.slice(0, 160),
      method: entry.method.slice(0, 12),
      modelUsed: entry.modelUsed ? entry.modelUsed.slice(0, 100) : null,
      statusCode: entry.statusCode,
      latencyMs: Math.max(0, Math.round(entry.latencyMs)),
    });
  } catch (error) {
    console.error('[DB:logApiUsage]', error);
  }
}

export async function getUsageSummaryForUser(userId: number) {
  try {
    const recent = await db
      .select({
        id: apiUsageLogs.id,
        endpoint: apiUsageLogs.endpoint,
        method: apiUsageLogs.method,
        modelUsed: apiUsageLogs.modelUsed,
        statusCode: apiUsageLogs.statusCode,
        latencyMs: apiUsageLogs.latencyMs,
        createdAt: apiUsageLogs.createdAt,
      })
      .from(apiUsageLogs)
      .where(eq(apiUsageLogs.userId, userId))
      .orderBy(desc(apiUsageLogs.createdAt))
      .limit(50);

    const totals = await db
      .select({
        totalRequests: sql<number>`count(*)::int`,
        avgLatencyMs: sql<number>`coalesce(round(avg(${apiUsageLogs.latencyMs})), 0)::int`,
        errorCount: sql<number>`count(*) filter (where ${apiUsageLogs.statusCode} >= 400)::int`,
      })
      .from(apiUsageLogs)
      .where(eq(apiUsageLogs.userId, userId));

    return {
      summary: totals[0] || { totalRequests: 0, avgLatencyMs: 0, errorCount: 0 },
      recent,
    };
  } catch (error) {
    throw wrapDbError('getUsageSummaryForUser', error);
  }
}

export async function saveConversationTurn(opts: {
  userId: number;
  externalId: string;
  title: string;
  model: string;
  mode?: string;
  userText: string;
  assistantText: string;
}) {
  try {
    const existing = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.externalId, opts.externalId), eq(conversations.userId, opts.userId)))
      .limit(1);

    const now = new Date();
    const nowIso = now.toISOString();
    const nextMessages = [
      ...(existing[0]?.messages || []),
      { role: 'user', content: opts.userText, timestamp: nowIso },
      { role: 'assistant', content: opts.assistantText, model: opts.model, timestamp: nowIso },
    ].slice(-80);

    if (existing[0]) {
      const updated = await db
        .update(conversations)
        .set({
          model: opts.model,
          messages: nextMessages,
          updatedAt: now,
        })
        .where(eq(conversations.id, existing[0].id))
        .returning();
      return updated[0];
    }

    const inserted = await db
      .insert(conversations)
      .values({
        userId: opts.userId,
        externalId: opts.externalId,
        title: opts.title.slice(0, 120),
        model: opts.model,
        mode: opts.mode || 'chat',
        messages: nextMessages,
        updatedAt: now,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    throw wrapDbError('saveConversationTurn', error);
  }
}

export async function createArenaBattleRecord(opts: {
  userId?: number | null;
  prompt: string;
  blindMode: boolean;
  modelIds: string[];
  responses: Array<{
    modelId: string;
    requestedModelId: string;
    provider: string;
    text: string;
    latencyMs: number;
    error?: string;
  }>;
}) {
  try {
    const publicId = generatePublicId('bat');
    const inserted = await db
      .insert(arenaBattles)
      .values({
        publicId,
        userId: opts.userId ?? null,
        prompt: opts.prompt,
        blindMode: opts.blindMode,
        modelIds: opts.modelIds,
        responses: opts.responses,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    throw wrapDbError('createArenaBattleRecord', error);
  }
}

export async function recordArenaVote(opts: {
  publicId: string;
  winnerModelId: string;
  votedSide: string;
  modelMeta: Record<string, { provider: string; displayName: string }>;
}) {
  try {
    const existingRows = await db
      .select()
      .from(arenaBattles)
      .where(eq(arenaBattles.publicId, opts.publicId))
      .limit(1);
    const battle = existingRows[0];
    if (!battle) return null;
    if (battle.votedSide) {
      return { alreadyVoted: true, battle };
    }

    const updated = await db
      .update(arenaBattles)
      .set({
        winnerModelId: opts.winnerModelId,
        votedSide: opts.votedSide,
      })
      .where(eq(arenaBattles.id, battle.id))
      .returning();

    const participants = (battle.responses || [])
      .filter((r) => !r.error && r.text)
      .map((r) => ({ modelId: r.modelId, latencyMs: r.latencyMs }));

    const ensureRatingRow = async (modelId: string) => {
      const meta = opts.modelMeta[modelId] || { provider: 'unknown', displayName: modelId };
      const rows = await db
        .insert(modelRatings)
        .values({
          modelId,
          provider: meta.provider,
          displayName: meta.displayName,
        })
        .onConflictDoNothing({ target: modelRatings.modelId })
        .returning();
      if (rows[0]) return rows[0];
      const fetched = await db
        .select()
        .from(modelRatings)
        .where(eq(modelRatings.modelId, modelId))
        .limit(1);
      return fetched[0];
    };

    const uniqueParticipants = Array.from(
      new Map(participants.map((p) => [p.modelId, p])).values(),
    );

    if (uniqueParticipants.length >= 2) {
      const ratingRows = await Promise.all(uniqueParticipants.map((p) => ensureRatingRow(p.modelId)));
      const avgPoolElo =
        ratingRows.reduce((sum, r) => sum + (r?.eloRating || 1200), 0) / ratingRows.length;
      const K = 24;

      for (let i = 0; i < uniqueParticipants.length; i++) {
        const p = uniqueParticipants[i];
        const row = ratingRows[i];
        if (!row) continue;
        const expected = 1 / (1 + Math.pow(10, (avgPoolElo - row.eloRating) / 400));
        const isTie = opts.votedSide === 'tie' || opts.winnerModelId === 'tie';
        const score = isTie ? 0.5 : p.modelId === opts.winnerModelId ? 1 : 0;
        const nextElo = Math.max(800, Math.round(row.eloRating + K * (score - expected)));
        const nextBattles = row.totalBattles + 1;
        const nextAvgLatency = Math.round(
          (row.avgLatencyMs * row.totalBattles + p.latencyMs) / nextBattles,
        );

        await db
          .update(modelRatings)
          .set({
            eloRating: nextElo,
            wins: row.wins + (score === 1 ? 1 : 0),
            losses: row.losses + (score === 0 ? 1 : 0),
            ties: row.ties + (score === 0.5 ? 1 : 0),
            totalBattles: nextBattles,
            avgLatencyMs: nextAvgLatency,
            updatedAt: new Date(),
          })
          .where(eq(modelRatings.id, row.id));
      }
    }

    return { alreadyVoted: false, battle: updated[0] };
  } catch (error) {
    throw wrapDbError('recordArenaVote', error);
  }
}

export async function getLeaderboardRows() {
  try {
    return await db
      .select()
      .from(modelRatings)
      .orderBy(desc(modelRatings.eloRating), desc(modelRatings.wins));
  } catch (error) {
    throw wrapDbError('getLeaderboardRows', error);
  }
}

export async function createPresentationRecord(opts: {
  userId?: number | null;
  title: string;
  theme: string;
  spec: Record<string, unknown>;
}) {
  try {
    const publicId = generatePublicId('ppt');
    const inserted = await db
      .insert(presentations)
      .values({
        publicId,
        userId: opts.userId ?? null,
        title: opts.title.slice(0, 160),
        theme: opts.theme || 'modern',
        spec: opts.spec,
        version: 1,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    throw wrapDbError('createPresentationRecord', error);
  }
}

export async function getPresentationByPublicId(publicId: string) {
  try {
    const rows = await db
      .select()
      .from(presentations)
      .where(eq(presentations.publicId, publicId))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    throw wrapDbError('getPresentationByPublicId', error);
  }
}

export async function updatePresentationRecord(opts: {
  publicId: string;
  userId?: number | null;
  title: string;
  theme: string;
  spec: Record<string, unknown>;
}) {
  try {
    const existing = await getPresentationByPublicId(opts.publicId);
    if (!existing) return null;
    if (existing.userId && opts.userId && existing.userId !== opts.userId) {
      throw new Error('FORBIDDEN_OWNER');
    }
    const updated = await db
      .update(presentations)
      .set({
        title: opts.title.slice(0, 160),
        theme: opts.theme || existing.theme,
        spec: opts.spec,
        version: existing.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(presentations.id, existing.id))
      .returning();
    return updated[0];
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN_OWNER') throw error;
    throw wrapDbError('updatePresentationRecord', error);
  }
}

export async function createGeneratedAssetRecord(opts: {
  userId?: number | null;
  kind: 'image' | 'image_edit' | 'word' | 'pdf' | 'research' | 'data_analysis' | 'website' | 'agent_run';
  title: string;
  prompt: string;
  modelUsed?: string;
  payload?: Record<string, unknown>;
}) {
  try {
    const publicId = generatePublicId('ast');
    const inserted = await db
      .insert(generatedAssets)
      .values({
        publicId,
        userId: opts.userId ?? null,
        kind: opts.kind,
        title: opts.title.slice(0, 160),
        prompt: opts.prompt.slice(0, 4000),
        modelUsed: opts.modelUsed || null,
        payload: opts.payload || {},
      })
      .returning();
    return inserted[0];
  } catch (error) {
    throw wrapDbError('createGeneratedAssetRecord', error);
  }
}

export async function getUserHistoryBundle(userId: number) {
  try {
    const [convs, battles, decks, assets] = await Promise.all([
      db
        .select({
          id: conversations.externalId,
          title: conversations.title,
          model: conversations.model,
          mode: conversations.mode,
          messageCount: sql<number>`jsonb_array_length(${conversations.messages})::int`,
          updatedAt: conversations.updatedAt,
        })
        .from(conversations)
        .where(eq(conversations.userId, userId))
        .orderBy(desc(conversations.updatedAt))
        .limit(30),
      db
        .select({
          id: arenaBattles.publicId,
          prompt: arenaBattles.prompt,
          modelIds: arenaBattles.modelIds,
          winnerModelId: arenaBattles.winnerModelId,
          votedSide: arenaBattles.votedSide,
          createdAt: arenaBattles.createdAt,
        })
        .from(arenaBattles)
        .where(eq(arenaBattles.userId, userId))
        .orderBy(desc(arenaBattles.createdAt))
        .limit(30),
      db
        .select({
          id: presentations.publicId,
          title: presentations.title,
          theme: presentations.theme,
          version: presentations.version,
          updatedAt: presentations.updatedAt,
        })
        .from(presentations)
        .where(eq(presentations.userId, userId))
        .orderBy(desc(presentations.updatedAt))
        .limit(30),
      db
        .select({
          id: generatedAssets.publicId,
          kind: generatedAssets.kind,
          title: generatedAssets.title,
          modelUsed: generatedAssets.modelUsed,
          createdAt: generatedAssets.createdAt,
        })
        .from(generatedAssets)
        .where(eq(generatedAssets.userId, userId))
        .orderBy(desc(generatedAssets.createdAt))
        .limit(40),
    ]);

    return {
      conversations: convs,
      comparisons: battles,
      presentations: decks,
      assets,
    };
  } catch (error) {
    throw wrapDbError('getUserHistoryBundle', error);
  }
}

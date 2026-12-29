import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('user'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const apiKeys = pgTable('api_keys', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  keyPrefix: text('key_prefix').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  scopes: jsonb('scopes').$type<string[]>().notNull().default(['all']),
  isActive: boolean('is_active').notNull().default(true),
  lastUsedAt: timestamp('last_used_at'),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const apiUsageLogs = pgTable('api_usage_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  apiKeyId: integer('api_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
  endpoint: text('endpoint').notNull(),
  method: text('method').notNull(),
  modelUsed: text('model_used'),
  statusCode: integer('status_code').notNull().default(200),
  latencyMs: integer('latency_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  externalId: text('external_id').notNull().unique(),
  title: text('title').notNull(),
  model: text('model').notNull(),
  mode: text('mode').notNull().default('chat'),
  messages: jsonb('messages').$type<Array<{ role: string; content: string; model?: string; timestamp?: string }>>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const arenaBattles = pgTable('arena_battles', {
  id: serial('id').primaryKey(),
  publicId: text('public_id').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  prompt: text('prompt').notNull(),
  blindMode: boolean('blind_mode').notNull().default(false),
  modelIds: jsonb('model_ids').$type<string[]>().notNull(),
  responses: jsonb('responses')
    .$type<Array<{ modelId: string; requestedModelId: string; provider: string; text: string; latencyMs: number; error?: string }>>()
    .notNull(),
  winnerModelId: text('winner_model_id'),
  votedSide: text('voted_side'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const modelRatings = pgTable('model_ratings', {
  id: serial('id').primaryKey(),
  modelId: text('model_id').notNull().unique(),
  provider: text('provider').notNull(),
  displayName: text('display_name').notNull(),
  eloRating: integer('elo_rating').notNull().default(1200),
  wins: integer('wins').notNull().default(0),
  losses: integer('losses').notNull().default(0),
  ties: integer('ties').notNull().default(0),
  totalBattles: integer('total_battles').notNull().default(0),
  avgLatencyMs: integer('avg_latency_ms').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const presentations = pgTable('presentations', {
  id: serial('id').primaryKey(),
  publicId: text('public_id').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  theme: text('theme').notNull().default('modern'),
  spec: jsonb('spec').$type<Record<string, unknown>>().notNull(),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const generatedAssets = pgTable('generated_assets', {
  id: serial('id').primaryKey(),
  publicId: text('public_id').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  kind: text('kind').notNull(), // image | image_edit | word | pdf | research | data_analysis | website | agent_run
  title: text('title').notNull(),
  prompt: text('prompt').notNull(),
  modelUsed: text('model_used'),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface ScienceQuizQuestion {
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

export const scienceTopics = pgTable('science_topics', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  yearLevel: integer('year_level').notNull(), // 1..11 (Cambridge Stage 1..9, IGCSE Years 10..11)
  stageLabel: text('stage_label').notNull(),
  framework: text('framework').notNull(),
  strand: text('strand').notNull(), // Biology | Chemistry | Physics | Earth & Space | Combined Science
  unitCode: text('unit_code').notNull(),
  unitTitle: text('unit_title').notNull(),
  subtopics: jsonb('subtopics').$type<string[]>().notNull().default([]),
  keyConcepts: jsonb('key_concepts').$type<string[]>().notNull().default([]),
  learningObjectives: text('learning_objectives').notNull(),
  isCustom: boolean('is_custom').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const scienceQuizzes = pgTable('science_quizzes', {
  id: serial('id').primaryKey(),
  publicId: text('public_id').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  yearLevel: integer('year_level').notNull(),
  framework: text('framework').notNull(),
  schoolName: text('school_name'),
  strands: jsonb('strands').$type<string[]>().notNull().default([]),
  topicIds: jsonb('topic_ids').$type<number[]>().notNull().default([]),
  difficulty: text('difficulty').notNull().default('medium'),
  questionCount: integer('question_count').notNull(),
  totalMarks: integer('total_marks').notNull().default(0),
  includeAnswerKey: boolean('include_answer_key').notNull().default(true),
  questions: jsonb('questions').$type<ScienceQuizQuestion[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  apiKeys: many(apiKeys),
  apiUsageLogs: many(apiUsageLogs),
  conversations: many(conversations),
  arenaBattles: many(arenaBattles),
  presentations: many(presentations),
  generatedAssets: many(generatedAssets),
}));

export const apiKeysRelations = relations(apiKeys, ({ one, many }) => ({
  owner: one(users, {
    fields: [apiKeys.userId],
    references: [users.id],
  }),
  usageLogs: many(apiUsageLogs),
}));

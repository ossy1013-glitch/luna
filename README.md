# LUNA AI — Full-Stack Multi-Model AI Platform & REST API

Independent full-stack AI platform inspired by publicly accessible comparison, chat, coding, and image workflows on `deeparena.ai`, built on React + TypeScript, Node.js + Express, PostgreSQL (Cloud SQL + Drizzle ORM), Firebase Authentication, and OpenAPI 3.1 / Swagger UI.

## Core Workspaces & Capabilities

1. **AI Chat & Streaming** — Multi-turn chat with file/image attachments, voice dictation, TTS, branching, and grounded web search (`POST /api/v1/chat`, `POST /api/v1/chat/stream`).
2. **Comparison Arena & Leaderboard** — Side-by-side comparison across 2–4 models, Blind Mode with random pairing and post-vote identity reveal, and PostgreSQL Elo ratings (`POST /api/v1/compare`, `POST /api/v1/compare/:id/vote`, `GET /api/v1/leaderboard`).
3. **Model Directory & Provider Health** — Live unified catalog across Google Gemini and Groq with credential availability badges (`GET /api/v1/models`, `GET /api/v1/providers`).
4. **AI Image Studio** — Image generation and natural-language image editing (`POST /api/v1/images/generate`, `POST /api/v1/images/edit`).
5. **PowerPoint Studio & API** — Editable multi-slide deck generation with topic-matched images, themes, speaker notes, versioned AI editing, and `.pptx` binary export (`POST /api/v1/presentations/create`, `GET /api/v1/presentations/:id`, `POST /api/v1/presentations/:id/edit`, `GET /api/v1/presentations/:id/export`).
6. **Document Engine (Word & PDF)** — Editable `.docx` and print-ready `.pdf` generation with Arabic RTL support (`POST /api/v1/documents/word`, `POST /api/v1/documents/pdf`).
7. **Web Research** — Live web search synthesis with source citations (`POST /api/v1/research`).
8. **Data Analysis Studio** — CSV/TSV/JSON profiling with column statistics, correlations, IQR/z-score outliers, bar charts, and grounded insights (`POST /api/v1/data/analyze`).
9. **Website Builder & AI Agents** — Multi-file static site generation hosted at `/sites/:slug/` and multi-step autonomous agent workflows (`POST /api/v1/websites/create`, `POST /api/v1/agents/run`).
10. **API Dashboard, Scoped Keys & Docs** — Firebase-authenticated API key creation (`da_live_...`, stored only as SHA-256 hashes), revocation, usage logs, quickstart snippets, OpenAPI 3.1 JSON (`/api/openapi.json`), and interactive Swagger UI (`/api/docs`).

## External Credentials Required (Server-Side Only)

Configure credentials in environment secrets (never exposed to browser code):

- `GEMINI_API_KEY`: Required for Gemini text/vision models, TTS, and Gemini image generation/editing (`gemini-3.1-flash-lite-image`, `gemini-nano-banana-3`).
- `GROQ_API_KEY`: Required for Groq ultra-low-latency open-weight models (`openai/gpt-oss-20b`, `openai/gpt-oss-120b`) and Whisper audio transcription.
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`: PostgreSQL connection parameters for Cloud SQL.

## REST API v1 Endpoints

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/v1/health` | GET | Service, DB, and provider readiness |
| `/api/v1/models` | GET | Unified model catalog |
| `/api/v1/providers` | GET | Provider credential status |
| `/api/v1/chat` | POST | Chat completion |
| `/api/v1/chat/stream` | POST | SSE streaming chat |
| `/api/v1/compare` | POST | Parallel 2–4 model comparison |
| `/api/v1/compare/:id/vote` | POST | Vote & update Elo ratings |
| `/api/v1/leaderboard` | GET | PostgreSQL Elo leaderboard |
| `/api/v1/images/generate` | POST | Generate image |
| `/api/v1/images/edit` | POST | Edit uploaded image |
| `/api/v1/presentations/create` | POST | Create editable deck |
| `/api/v1/presentations/:id` | GET | Retrieve deck |
| `/api/v1/presentations/:id/edit` | POST | Edit deck (bumps version) |
| `/api/v1/presentations/:id/export` | GET | Download `.pptx` binary |
| `/api/v1/documents/word` | POST | Generate `.docx` |
| `/api/v1/documents/pdf` | POST | Generate `.pdf` |
| `/api/v1/research` | POST | Cited live web research |
| `/api/v1/data/analyze` | POST | CSV/TSV/JSON analysis |
| `/api/v1/websites/create` | POST | Build & host static website |
| `/api/v1/agents/run` | POST | Multi-step agent run |
| `/api/v1/history` | GET | Account history bundle (auth required) |
| `/api/v1/keys` | GET / POST | List/create API keys (Firebase session required) |
| `/api/v1/keys/:id` | DELETE | Revoke API key (Firebase session required) |
| `/api/v1/usage` | GET | Usage totals & recent logs (Firebase session required) |
| `/api/docs` | GET | Interactive Swagger UI |
| `/api/openapi.json` | GET | OpenAPI 3.1.0 specification |

## Local Development & Deployment

```bash
npm install
cp .env.example .env
# Populate provider keys and SQL_* variables in .env

# Push Drizzle schema to PostgreSQL
npx drizzle-kit push --config src/db/drizzle.config.ts

# Start dev server on http://localhost:3000
npm run dev

# Production build & server
npm run build
NODE_ENV=production npx tsx server.ts
```

## Security Notes

- API keys (`da_live_...`) are generated server-side, returned once on creation, and stored solely as SHA-256 hashes in PostgreSQL.
- Database queries use parameterized Drizzle ORM builders.
- Provider API keys remain strictly server-side in `process.env` and are never returned to the client or logged.
- User-generated hosted websites under `/sites/:slug/` are served with a sandboxed `Content-Security-Policy` header and `X-Content-Type-Options: nosniff`.

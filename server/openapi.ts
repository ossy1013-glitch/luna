export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'LUNA AI Platform REST API',
    version: '1.0.0',
    description:
      'Unified multi-model AI platform API supporting chat, streaming, side-by-side comparison & Elo voting, image generation/editing, editable PPTX presentations, DOCX & PDF document generation, live web research, tabular data analysis, website creation, multi-step agents, conversation history, and API key management.',
  },
  servers: [{ url: '/api/v1', description: 'Current Platform Server' }],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT or da_live_ API Key',
        description: 'Firebase ID token or platform API key (da_live_...)',
      },
      ApiKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-API-Key',
        description: 'Scoped platform API key created from the API Dashboard.',
      },
    },
  },
  tags: [
    { name: 'System' },
    { name: 'Models' },
    { name: 'Chat' },
    { name: 'Arena' },
    { name: 'Images' },
    { name: 'Presentations' },
    { name: 'Documents' },
    { name: 'Research & Data' },
    { name: 'Websites & Agents' },
    { name: 'History & Keys' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Service, database, and provider readiness check',
        responses: { '200': { description: 'Platform health status' } },
      },
    },
    '/models': {
      get: {
        tags: ['Models'],
        summary: 'List all supported AI models with live credential availability',
        responses: { '200': { description: 'Model catalog' } },
      },
    },
    '/providers': {
      get: {
        tags: ['Models'],
        summary: 'List AI providers and server credential readiness',
        responses: { '200': { description: 'Provider status list' } },
      },
    },
    '/chat': {
      post: {
        tags: ['Chat'],
        summary: 'Single-turn or multi-turn AI chat completion',
        security: [{}, { BearerAuth: [] }, { ApiKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  model: { type: 'string', example: 'gemini-3.1-flash-lite' },
                  message: { type: 'string', example: 'Explain vector databases in 3 bullets.' },
                  messages: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        role: { type: 'string', enum: ['user', 'assistant'] },
                        content: { type: 'string' },
                      },
                    },
                  },
                  systemInstruction: { type: 'string' },
                  conversationId: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Assistant reply' } },
      },
    },
    '/chat/stream': {
      post: {
        tags: ['Chat'],
        summary: 'Server-Sent Events (SSE) streaming chat completion',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  model: { type: 'string' },
                  message: { type: 'string' },
                  messages: { type: 'array', items: { type: 'object' } },
                  systemInstruction: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'SSE stream (event: chunk / done / error)' } },
      },
    },
    '/compare': {
      post: {
        tags: ['Arena'],
        summary: 'Run 2 to 4 models in parallel on the same prompt and save battle',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['prompt'],
                properties: {
                  prompt: { type: 'string' },
                  models: {
                    type: 'array',
                    items: { type: 'string' },
                    example: ['gemini-3.1-flash-lite', 'openai/gpt-oss-20b'],
                  },
                  blindMode: { type: 'boolean', default: false },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Battle ID and model responses' } },
      },
    },
    '/compare/{id}/vote': {
      post: {
        tags: ['Arena'],
        summary: 'Submit preference vote for a comparison battle and update Elo ratings',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['votedSide'],
                properties: {
                  votedSide: { type: 'string', example: '0' },
                  winnerModelId: { type: 'string', example: 'gemini-3.1-flash-lite' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated Elo standings and revealed identities' } },
      },
    },
    '/leaderboard': {
      get: {
        tags: ['Arena'],
        summary: 'Fetch PostgreSQL-backed Elo model leaderboard',
        responses: { '200': { description: 'Ranked list of models' } },
      },
    },
    '/images/prompt': {
      post: {
        tags: ['Images'],
        summary: 'Prepare a structured image or edit prompt for DeepArena',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  mode: { type: 'string', enum: ['generate', 'edit'] },
                  prompt: { type: 'string' },
                  instruction: { type: 'string' },
                  style: { type: 'string' },
                  lighting: { type: 'string' },
                  aspectRatio: { type: 'string', enum: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] },
                  negativePrompt: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'DeepArena-ready prompt and web URL' } },
      },
    },
    '/images/generate': {
      post: {
        tags: ['Images'],
        summary: 'DeepArena web handoff (returns 501 with prepared prompt; no Gemini image calls)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['prompt'],
                properties: {
                  prompt: { type: 'string' },
                  style: { type: 'string' },
                  lighting: { type: 'string' },
                  aspectRatio: { type: 'string', enum: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] },
                  negativePrompt: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '501': { description: 'DeepArena has no public API; returns preparedPrompt and deeparenaUrl' } },
      },
    },
    '/images/edit': {
      post: {
        tags: ['Images'],
        summary: 'DeepArena web handoff for image edits (no Gemini image calls)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['instruction'],
                properties: {
                  instruction: { type: 'string' },
                  style: { type: 'string' },
                  aspectRatio: { type: 'string' },
                  negativePrompt: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '501': { description: 'DeepArena has no public API; returns preparedPrompt and deeparenaUrl' } },
      },
    },
    '/presentations/create': {
      post: {
        tags: ['Presentations'],
        summary: 'Generate and persist a multi-slide editable PPTX presentation with real images',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['topic'],
                properties: {
                  topic: { type: 'string' },
                  slideCount: { type: 'integer', minimum: 4, maximum: 14, default: 7 },
                  theme: { type: 'string', enum: ['corporate', 'academic', 'minimalist', 'modern', 'creative', 'educational', 'scientific'] },
                  audience: { type: 'string' },
                  includeImages: { type: 'boolean', default: true },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created presentation with public id and spec' } },
      },
    },
    '/presentations/{id}': {
      get: {
        tags: ['Presentations'],
        summary: 'Retrieve a saved presentation by ID',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Presentation specification' }, '404': { description: 'Not found' } },
      },
    },
    '/presentations/{id}/edit': {
      post: {
        tags: ['Presentations'],
        summary: 'Edit a presentation via structured spec replacement or AI instruction',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  instruction: { type: 'string' },
                  spec: { type: 'object' },
                  theme: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated presentation (version incremented)' } },
      },
    },
    '/presentations/{id}/export': {
      get: {
        tags: ['Presentations'],
        summary: 'Download presentation as an editable .pptx file',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Binary PPTX stream' } },
      },
    },
    '/documents/word': {
      post: {
        tags: ['Documents'],
        summary: 'Generate and download a real editable Microsoft Word (.docx) file',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  prompt: { type: 'string' },
                  title: { type: 'string' },
                  document: { type: 'object' },
                  responseType: { type: 'string', enum: ['binary', 'json'], default: 'binary' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'DOCX binary or JSON base64 payload' } },
      },
    },
    '/documents/pdf': {
      post: {
        tags: ['Documents'],
        summary: 'Generate and download a real PDF (.pdf) document',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  prompt: { type: 'string' },
                  title: { type: 'string' },
                  document: { type: 'object' },
                  responseType: { type: 'string', enum: ['binary', 'json'], default: 'binary' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'PDF binary or JSON base64 payload' } },
      },
    },
    '/research': {
      post: {
        tags: ['Research & Data'],
        summary: 'Perform live web research and synthesize a cited report',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['query'],
                properties: {
                  query: { type: 'string' },
                  model: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Research synthesis and verified source citations' } },
      },
    },
    '/data/analyze': {
      post: {
        tags: ['Research & Data'],
        summary: 'Analyze CSV, TSV, or JSON tabular data with stats, correlations, outliers, charts, and insights',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  data: { type: 'string' },
                  rows: { type: 'array', items: { type: 'object' } },
                  question: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Structured statistical report and chart series' } },
      },
    },
    '/humanizer': {
      post: {
        tags: ['Writing & Agents'],
        summary: 'Rewrite AI-sounding or stiff text into natural, human-sounding prose',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['text'],
                properties: {
                  text: { type: 'string' },
                  tone: { type: 'string', enum: ['natural', 'casual', 'professional', 'academic', 'storytelling', 'concise'] },
                  intensity: { type: 'string', enum: ['subtle', 'balanced', 'strong'] },
                  preserveMeaning: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Humanized text and rewrite summary' } },
      },
    },
    '/agents/run': {
      post: {
        tags: ['Writing & Agents'],
        summary: 'Plan and execute a multi-step autonomous AI agent workflow with live web search',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['goal'],
                properties: {
                  goal: { type: 'string' },
                  model: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Step-by-step execution trace and final output' } },
      },
    },
    '/history': {
      get: {
        tags: ['History & Keys'],
        summary: 'Get authenticated user history across chats, arena battles, presentations, and assets',
        security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
        responses: { '200': { description: 'History bundle' }, '401': { description: 'Unauthorized' } },
      },
    },
    '/keys': {
      get: {
        tags: ['History & Keys'],
        summary: 'List platform API keys (metadata only, hashes never returned)',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'API key list' }, '401': { description: 'Unauthorized' } },
      },
      post: {
        tags: ['History & Keys'],
        summary: 'Create a new scoped platform API key (raw secret returned once)',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                  scopes: { type: 'array', items: { type: 'string' }, default: ['all'] },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created key record and one-time rawKey' } },
      },
    },
    '/keys/{id}': {
      delete: {
        tags: ['History & Keys'],
        summary: 'Revoke a platform API key',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: 'Key revoked' }, '404': { description: 'Key not found' } },
      },
    },
    '/usage': {
      get: {
        tags: ['History & Keys'],
        summary: 'View API request counts, average latency, and recent request logs',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Usage summary and recent logs' }, '401': { description: 'Unauthorized' } },
      },
    },
  },
};

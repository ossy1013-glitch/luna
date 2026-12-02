# LUNA AI

Minimalist, full-stack AI platform for conversational reasoning, grounded web research, autonomous coding, task planning, image generation, voice interaction, and native document/presentation generation (PDF, Word `.docx`, Excel `.xlsx`, PowerPoint `.pptx`, and Google Slides).

## Features

- **Conversational AI & Search Grounding**: Streaming chat with file/image attachments, voice dictation, text-to-speech, branching, message export, and optional live web search.
- **Document & Presentation Generation**: Built-in generators and dedicated studios for `.pdf`, `.docx`, `.xlsx`, `.pptx`, and Google Slides export.
- **Specialized AI Workspaces**: Coding Assistant with sandbox execution, Web Research, Website Builder, Image Generation, Task Planner, and File Analysis.
- **Authentication & Cloud Sync**: Firebase Authentication and Cloud Firestore persistence with hardened `firestore.rules`.
- **Dual Runtime Support**: Node.js + Express backend (`server.ts`) and Cloudflare Workers edge entrypoint (`worker.ts`).

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   Copy `.env.example` to `.env` and fill in your credentials:

   ```bash
   cp .env.example .env
   ```

   Required variables:
   - `GEMINI_API_KEY`: Server-side Gemini API key.
   - `APP_URL`: Public URL where the app is hosted (optional for local development).

3. **Run in development**

   ```bash
   npm run dev
   ```

   The app runs on `http://localhost:3000`.

4. **Build and run in production**

   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

## Scripts

- `npm run dev` — Starts the Express + Vite development server on port `3000`.
- `npm run build` — Builds the production client bundle into `dist/`.
- `npm start` — Starts the Node.js production server (`server.ts`).
- `npm run lint` — Runs TypeScript type-checking (`tsc --noEmit`).
- `npx eslint .` — Lints `firestore.rules` using `@firebase/eslint-plugin-security-rules`.

## Firebase & Deployment

- **Firebase Config**: Client configuration is loaded from `firebase-applet-config.json`.
- **Security Rules**: Defined in `firestore.rules` alongside `firebase-blueprint.json`. Deploy rules and static hosting via Firebase CLI (`firebase deploy`).
- **Full-Stack Hosting**: Deploy `server.ts` + `dist/` to Node-compatible hosts (e.g., Cloud Run, Railway, Fly.io) or deploy the edge runtime via `wrangler.jsonc` (`worker.ts`).

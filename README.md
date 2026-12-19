# CircularOS

**Give Every Resource Its Next Useful Life.**  
Powered by **Chitti**, an autonomous multimodal Circular Economy Multi-Agent System.

## Workspace Structure

- `apps/web` — React + TypeScript + Vite + Tailwind CSS bot-style multi-agent UI
- `apps/api` — Node.js + Express + TypeScript + Prisma backend & multi-agent orchestrator
- `packages/shared` — Shared Zod schemas, circular pathway enums, and TypeScript types

## Multi-Agent Pipeline (Chitti)

1. **Vision Agent (`VISION_INTAKE_AGENT`)** — Multimodal image, voice (Whisper), and text analysis with Groq, Gemini, and NVIDIA Nemotron fallback. Separates detected facts from assumptions.
2. **Safety & Diagnostic Agent (`SAFETY_DIAGNOSTIC_AGENT`)** — Flags hazardous items (lithium batteries, electrical, chemicals, e-waste) and blocks unsafe DIY repairs.
3. **Research & Market Agent (`RESEARCH_MARKET_AGENT`)** — Live web research with Google Search grounding citations, repair diagnostics, and market value ranges.
4. **Circular Decision Agent (`CIRCULAR_DECISION_AGENT`)** — Deterministic scoring across 9 pathways (`REPAIR`, `REUSE`, `REFURBISH`, `RESELL`, `DONATE`, `EXCHANGE`, `REMANUFACTURE`, `RECYCLE`, `RESPONSIBLE_DISPOSAL`).
5. **Stakeholder Matching Agent (`STAKEHOLDER_MATCHING_AGENT`)** — Haversine geospatial + material + pathway matching with local repairers, recyclers, collectors, NGOs, and buyers.
6. **Action & Logistics Agent (`ACTION_ORCHESTRATION_AGENT`)** — Approval-gated actions, auctions with Net Recovery Value ranking, Digital Material Passports (`COS-YYYY-XXXXXX`), and recovery verification.

## Local Setup

1. Copy `.env.example` to `.env` and configure `DATABASE_URL`, `JWT_SECRET`, and AI provider keys (`GROQ_API_KEY`, `GEMINI_API_KEY`, `NVIDIA_API_KEY`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Generate Prisma client and run database migrations:
   ```bash
   npm run prisma:generate --workspace=@circularos/api
   npm run prisma:migrate --workspace=@circularos/api
   ```
4. Start development servers:
   ```bash
   npm run dev:api
   npm run dev:web
   ```

## Scripts

- `npm run typecheck` — Typecheck all workspaces
- `npm run build` — Build shared, API, and web packages
- `npm run test` — Run all Vitest unit, integration, security, performance, and MVP E2E tests
- `npm run migrate:deploy` — Apply Prisma migrations in production
- `npm start` — Start production Express server (serves both `/api/*` and `apps/web/dist`)

## Production Deployment (Docker)

```bash
docker compose up --build -d
```

App and API will be available on `http://localhost:4000` with healthcheck at `/api/health`.

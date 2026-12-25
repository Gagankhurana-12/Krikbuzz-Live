# Krikbuzz Live

A real-time, AI-powered cricket match centre built with **React + Vite + TypeScript**, **Node.js + Express + native WebSockets (`ws`)**, **MongoDB + Mongoose**, **Redis Pub/Sub**, and **Groq / Gemini AI**.

Krikbuzz Live continuously simulates an always-live demo cricket match (`demo`), streams every delivery in under a second over native WebSockets with race-safe replay, and brings fans together with over predictions, a live leaderboard, AI-moderated fan chat, async AI commentary, grounded match Q&A, innings highlights, and wicket push notifications.

---

## Features

| Area | Implemented Capabilities |
| --- | --- |
| **Auth & RBAC** | Email/password signup & login (`bcrypt` + JWT Bearer tokens), server-side `fan` / `admin` enforcement, idempotent admin provisioning CLI |
| **Cricket Engine & Simulator** | Accurate cricket scoring (legal balls, wides, no-balls, byes, leg-byes, wickets, strike rotation, run rates), monotonic `seq`, MongoDB lease-locked `demo` match looping indefinitely (~1 ball every 2.5s) |
| **Real-Time WebSocket Hub** | Native `ws` endpoint (`/ws?matchId=<id>&since=<seq>`), race-safe replay-to-live handoff, deduplication, heartbeat/ping-pong, slow-consumer protection, exponential backoff reconnect |
| **Over Predictions & Leaderboard** | Predict next over runs (`0-5`, `6-10`, `11+`), locked on first ball of over, idempotent scoring (`10` exact / `3` adjacent / `0` miss), live match leaderboard |
| **AI-Moderated Fan Chat** | Real-time WS chat, compound cursor pagination, shared rate limit (`5 msgs / 10s`), strict fail-closed AI moderation across 8 safety categories (`HTTP 422` on violation) |
| **AI Commentary & Ask the Match** | Async non-blocking ball commentary (optional dual Groq key routing), grounded Q&A strictly from persisted DB records with `citedSeqs` & refusal guardrails, `5 q / 60s` rate limit |
| **AI Innings Highlights** | Automatic AI innings summary with 3 key highlights when an innings concludes (latest shown by default with collapsible history) |
| **Horizontal Scaling & Hardening** | Redis Pub/Sub cross-instance WS fan-out, atomic Lua shared rate limiting, durable commentary outbox queue (Redis Streams), health/live/ready probes, structured logging with secret redaction, Docker Compose + Nginx |
| **Live Match Centre UI** | Mobile-first, single-page tabbed layout (`Live`, `Scorecard`, `Predict`, `Fan Zone`) keeping one shared WebSocket alive across views, browser wicket push notifications + in-app alert banner |

---

## Tech Stack

- **Frontend (`client/`):** React 18, Vite 6, TypeScript, Tailwind CSS v3, React Router
- **Backend (`server/`):** Node.js, Express, TypeScript, native `ws`, Mongoose, `ioredis`, Zod, `bcryptjs`, `jsonwebtoken`, Helmet, CORS, Vitest, Supertest
- **Data & Coordination:** MongoDB (authoritative store), Redis (optional Pub/Sub, shared rate limiting, durable commentary Streams queue)
- **AI Providers:** Groq (default, supports dual API keys for commentary isolation) or Gemini
- **Deployment:** Render (backend), Vercel (frontend), MongoDB Atlas, Docker Compose + Nginx (local multi-service stack)

---

## Folder Structure

Each app is standalone and manages its own dependencies, `.env`, `.gitignore`, ESLint config, and build scripts.

```text
Krikbuz/
├── client/                  # React + Vite + TypeScript + Tailwind CSS frontend
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── .env.example
│   └── src/
│       ├── components/      # Reusable UI + match panels (Scoreboard, Scorecard, Feed, Predict, Leaderboard, Chat, Ask, Commentary, Highlights, WicketAlerts)
│       ├── contexts/        # AuthContext
│       ├── hooks/           # useAuth, useMatchCenter
│       ├── layouts/         # MainLayout (header, brand mark, footer)
│       ├── pages/           # MatchCenterPage, LoginPage, SignupPage, ProfilePage
│       ├── services/        # API client, MatchBallSocketClient, AI, chat, prediction, wicket notifications
│       └── types/           # Frontend TypeScript models
├── server/                  # Node.js + Express + TypeScript + ws + Mongoose backend
│   ├── Dockerfile
│   ├── .env.example
│   ├── scripts/             # Load testing (loadTest.mjs)
│   ├── src/
│   │   ├── config/          # env validation (Zod), MongoDB (+ Atlas DNS fallback), Redis, demo squads
│   │   ├── controllers/     # health, auth, match, prediction, chat, ai
│   │   ├── jobs/            # Background job hooks
│   │   ├── middleware/      # auth/RBAC, shared Redis rate limiters, requestLogger, errorHandler
│   │   ├── models/          # User, Match, Ball, SimulatorLease, Prediction, ChatMessage, Commentary, CommentaryOutbox, InningsSummary
│   │   ├── routes/          # /api/health, /api/auth, /api/matches
│   │   ├── scripts/         # provisionAdmin.ts
│   │   ├── services/        # cricketEngine, matchPersistence, demoSimulator, simulatorLease, prediction, chat, moderation, aiProvider, commentary, durableCommentaryQueue, askMatch, inningsSummary
│   │   ├── sockets/         # ws server, ballBroadcaster, ballEvent, redisPubSub
│   │   ├── types/           # Domain TypeScript types
│   │   ├── utils/           # AppError, logger (secret redaction)
│   │   └── validators/      # Zod schemas & compound cursor helpers
│   └── tests/               # auth, cricketEngine, matchSimulator, websocket, predictions, chat, ai, productionHardening
├── docs/
│   ├── architecture.md      # Detailed system design, data flows, scaling & walkthrough notes
│   └── deployment.md        # Container & production deployment guide
├── docker-compose.yml       # MongoDB + Redis + Backend + Nginx Frontend
└── README.md
```

---

## Local Setup & Commands

### 1. Backend (`server/`)

```bash
cd server
npm install
cp .env.example .env   # Configure MONGODB_URI, JWT_SECRET, GROQ_API_KEY, etc.
npm run dev            # Start dev server with watch mode (http://localhost:5000)
npm run build          # Compile TypeScript to dist/
npm run start          # Run compiled production server
npm run lint           # Run ESLint
npm test               # Run Vitest + Supertest suite
```

### 2. Frontend (`client/`)

```bash
cd client
npm install
cp .env.example .env   # Configure VITE_API_URL, VITE_WS_URL
npm run dev            # Start Vite dev server (http://localhost:5173)
npm run build          # Production build to dist/
npm run lint           # Run ESLint
npm test               # Run Node test suite (WebSocket client & state utils)
```

### 3. Admin Account Provisioning

Public signup **always** assigns `role: "fan"`. Provision an admin account using the idempotent CLI:

```powershell
cd server
$env:ADMIN_NAME="Site Admin"
$env:ADMIN_EMAIL="admin@example.com"
$env:ADMIN_PASSWORD="StrongAdminPassword123"
npm run provision:admin
```

### 4. Docker Compose (Optional Full Stack)

```bash
docker compose up --build
```

Starts MongoDB, Redis, the Express/WebSocket API, and the Nginx-served React frontend. See [docs/deployment.md](docs/deployment.md) for details.

---

## Environment Variables

### Backend (`server/.env`)

| Variable | Description |
| --- | --- |
| `NODE_ENV` | `development`, `test`, or `production` |
| `PORT` | HTTP/WS port (default `5000`) |
| `MONGODB_URI` | MongoDB connection string (Atlas SRV or local) |
| `CLIENT_URL` | Allowed CORS origin (e.g. `http://localhost:5173` or Vercel URL) |
| `JWT_SECRET` | Strong random secret (required in production) |
| `JWT_EXPIRES_IN` | Token expiry (default `7d`) |
| `REDIS_URL` | Optional Redis URI for multi-instance Pub/Sub, shared rate limits, and durable commentary queue |
| `SIMULATOR_ENABLED` | Enable automatic `demo` match simulator (`true` / `false`) |
| `DEMO_TICK_INTERVAL_MS` | Delivery cadence in ms (default `2500`) |
| `DEMO_MAX_OVERS` | Overs per innings before transition (default `5`) |
| `SIMULATOR_LEASE_MS` | MongoDB simulator lease TTL in ms (default `15000`) |
| `AI_PROVIDER` | `groq` or `gemini` |
| `GROQ_API_KEY` | Primary Groq API key (moderation & Ask the Match) |
| `COMMENTARY_GROQ_API_KEY` | Optional second Groq API key dedicated to commentary & innings summaries |
| `GROQ_MODEL` | Groq model name (e.g. `qwen/qwen3.8-27b`, `openai/gpt-oss-20b`) |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Optional Gemini configuration |
| `MODERATION_TIMEOUT_MS` | Strict timeout for moderation calls in ms (default `10000`) |
| `AI_COMMENTARY_ENABLED` | Toggle background commentary generation (`true` / `false`) |
| `COMMENTARY_MIN_INTERVAL_MS` | Minimum ms between commentary LLM calls (`0` = every ball; `60000` recommended on free tier) |

### Frontend (`client/.env`)

| Variable | Description |
| --- | --- |
| `VITE_API_URL` | Backend base URL (e.g. `http://localhost:5000` or `https://<app>.onrender.com`) |
| `VITE_WS_URL` | WebSocket URL (e.g. `ws://localhost:5000/ws` or `wss://<app>.onrender.com/ws`) |

---

## API & WebSocket Contract

### Health
- `GET /api/health` → `{ "status": "ok" }`
- `GET /api/health/live` → Liveness probe
- `GET /api/health/ready` → Readiness probe (checks MongoDB & Redis status)

### Auth & RBAC
- `POST /api/auth/signup` `{ name, email, password }` → `201` `{ token, user }` (always `role: "fan"`)
- `POST /api/auth/login` `{ email, password }` → `200` `{ token, user }`
- `GET /api/auth/me` *(Bearer JWT)* → `200` `{ user }`

### Matches & Live Feed
- `GET /api/matches` → List matches
- `GET /api/matches/:id` → Current match snapshot
- `GET /api/matches/:id/scorecard` → Full innings batting/bowling scorecard
- `GET /api/matches/:id/balls?since=<seq>&limit=<n>` → `{ balls: [...] }` sorted ascending by `seq`
- `POST /api/matches/:id/simulate` *(Admin only)* → Manually commit one simulated delivery

### Predictions & Leaderboard
- `POST /api/matches/:id/predictions` *(Auth)* `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`)
- `GET /api/matches/:id/predictions/me` *(Auth)* → Current user's predictions
- `GET /api/matches/:id/predictions/summary` *(Auth)* → Aggregate bucket distribution
- `GET /api/matches/:id/leaderboard` → Live ranked user points for the match

### Fan Chat & AI
- `GET /api/matches/:id/chat?cursor=<cursor>&limit=<n>` → Approved messages (compound `createdAt + _id` cursor)
- `POST /api/matches/:id/chat` *(Auth, 5/10s)* `{ text }` → AI-moderated (`422` if rejected, `503` if moderation unavailable)
- `GET /api/matches/:id/commentary?since=<seq>&limit=<n>` → Persisted AI ball commentary
- `GET /api/matches/:id/summaries` → Persisted AI innings summaries
- `POST /api/matches/:id/ask` *(Auth, 5/60s)* `{ question }` → `{ answer, citedSeqs, insufficientEvidence, provider, model }`

### Native WebSocket
- `ws(s)://<host>/ws?matchId=demo&since=<seq>`
- Event types:
  - `{ "type": "ball", "seq": 123, "matchId": "demo", "ball": { ... } }`
  - `{ "type": "chat", "message": { ... } }`
  - `{ "type": "commentary", "commentary": { ... } }`

---

## Feature Status

| Requirement | Status | Notes |
| --- | --- | --- |
| **M1** Auth & roles (`fan` / `admin`) | ✅ Complete | bcrypt, Bearer JWT, server-side RBAC, idempotent admin CLI |
| **M2** Live feed & cricket scoring | ✅ Complete | Monotonic `seq`, legal-ball overs, exact run rate, always-live `demo` match |
| **M3** Realtime WS + replay | ✅ Complete | Native `ws`, race-safe replay-to-live handoff, verified 50 clients `<1s` |
| **M4** Over predictions & leaderboard | ✅ Complete | `0-5`/`6-10`/`11+`, lock on over start, 10/3/0 scoring, live leaderboard |
| **M5** Fan chat, rate limit & moderation | ✅ Complete | Realtime WS chat, 5 msgs/10s, fail-closed AI moderation (`HTTP 422`) |
| **M6** AI commentary & Ask the Match | ✅ Complete | Async non-blocking commentary (dual Groq keys), grounded Q&A with `citedSeqs` |
| **M7** Product quality & accessibility | ✅ Complete | Mobile-first tabbed Match Centre, loading/empty/error states, ARIA tabs |
| **G1** 2-instance Redis Pub/Sub | ✅ Complete | Verified cross-instance balls, chat, shared `429` rate limit, single lease |
| **G2** AI innings summary (3 highlights) | ✅ Complete | Auto-generated on innings end; latest shown with collapsible history |
| **Bonus** Wicket push notifications | ✅ Complete | Browser Notification API toggle + in-app wicket alert banner |
| **Bonus** Offline PWA scorecard / Voice Ask | ⏳ Not implemented | Planned as future enhancements |

## Test Logins

- **Fan account:** Sign up directly on `/signup` (or log in on `/login`) — public signup always assigns `role: "fan"`.
- **Admin account:** Provision locally or in deployment via the CLI below (no hardcoded credentials are committed to the repo).

## AI Usage Log

- **Development assistance:** Used AI coding assistant for scaffolding, refactoring, test generation, and debugging documentation; all architecture, security rules, and runtime tests were reviewed and verified.
- **Runtime AI features:** Uses real **Groq** (default: `qwen/qwen3.8-27b`, with optional separate `COMMENTARY_GROQ_API_KEY`) or **Gemini** APIs with Zod schema validation, strict timeouts, and fail-closed moderation.

---

## Documentation & Scaling Notes

- Root architecture summary (diagram, data model, trade-offs): [ARCHITECTURE.md](ARCHITECTURE.md)
- Detailed design & scaling notes: [docs/architecture.md](docs/architecture.md)
- Container & production deployment guide: [docs/deployment.md](docs/deployment.md)

# Krikbuzz Live — Architecture Overview (Phase 0)

This document captures the foundational architecture established in Phase 0. It is intentionally concise and ready to expand as features are built in later phases.

## Monorepo Layout

- `shared/` (`@krikbuzz/shared`): Shared TypeScript contracts (API envelopes, Match, Ball, User, Prediction, ChatMessage) consumed by both `server` and `client`.
- `server/` (`@krikbuzz/server`): Express + TypeScript backend with native WebSockets (`ws`), Mongoose/MongoDB connection, Zod env validation, Helmet, CORS, structured request logging, centralized error handling, and graceful shutdown.
- `client/` (`@krikbuzz/client`): React + Vite + TypeScript + Tailwind CSS frontend with layout shell, client-side routing, and typed API helper.
- `docs/`: Architecture and phase documentation.

## Data Flow (Future Phases)

```text
Client (React + Vite)
  ├── REST API  ──► Express Server (routes -> controllers -> services -> models)
  └── WebSocket ──► Native `ws` Server (sockets/)
                        └── Redis Pub/Sub (planned for multi-instance fan-out)
```

## Planned Integrations

- **Authentication**: JWT-based authentication middleware (`server/src/middleware/`) and auth context (`client/src/contexts/`).
- **Live Match Simulator & Jobs**: Background workers under `server/src/jobs/`.
- **Real-time Broadcast**: Native `ws` channels in `server/src/sockets/`, later backed by Redis Pub/Sub.
- **AI Commentary & Insights**: Groq or Gemini provider behind a service adapter in `server/src/services/`.

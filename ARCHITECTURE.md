# Krikbuzz Live — System Architecture

For detailed phase notes, see [docs/architecture.md](docs/architecture.md).

## 1. System Diagram

```mermaid
flowchart LR
    Client["React + Vite Client\n(Tabbed Match Centre)"]
    LB["Load Balancer / Nginx\n(HTTP + WS Upgrade)"]
    API1["Express + ws Instance A\n(Simulator Lease Owner)"]
    API2["Express + ws Instance B\n(Stateless Edge)"]
    Mongo[("MongoDB Atlas\n(Authoritative Store)")]
    Redis[("Redis\n(Pub/Sub, Rate Limits,\nCommentary Streams)")]
    LLM["Groq / Gemini LLM\n(Moderation, Ask, Commentary)"]

    Client -->|"REST + Bearer JWT"| LB
    Client <-->|"Native WebSocket /ws"| LB
    LB --> API1
    LB --> API2
    API1 <--> Mongo
    API2 <--> Mongo
    API1 <--> Redis
    API2 <--> Redis
    API1 --> LLM
    API2 --> LLM
```

## 2. Data Model & Key Indexes

| Collection | Responsibility | Key Indexes |
| --- | --- | --- |
| `users` | Accounts (`name`, `email`, `passwordHash`, `role: fan \| admin`) | Unique `{ email: 1 }` |
| `matches` | Authoritative match snapshot, scorecard aggregates, `lastSeq`, `matchCycle` | Unique `{ matchId: 1 }` |
| `balls` | Immutable delivery ledger (monotonic `seq` across innings & cycles) | Unique `{ matchId: 1, seq: 1 }`, `{ matchId: 1, innings: 1, seq: 1 }` |
| `simulatorleases` | Single-owner TTL lock so only one instance drives `demo` | Unique `{ matchId: 1 }` |
| `predictions` | Over run-bucket predictions (`0-5`, `6-10`, `11+`), locking & scoring | Unique `{ userId: 1, matchId: 1, matchCycle: 1, innings: 1, over: 1 }` |
| `chatmessages` | Approved fan chat messages | Compound cursor `{ matchId: 1, moderationStatus: 1, createdAt: -1, _id: -1 }` |
| `commentaries` | Persisted AI ball commentary lines | Unique `{ matchId: 1, seq: 1 }` |
| `commentaryoutboxes` | Crash-safe outbox for Redis Streams commentary queue | Unique `{ matchId: 1, seq: 1 }`, `{ status: 1, createdAt: 1 }` |
| `inningssummaries` | AI innings summaries with 3 highlights | Unique `{ matchId: 1, matchCycle: 1, innings: 1 }` |

## 3. Core Flows

- **Ball Replay & Live Handoff (`/ws?matchId=demo&since=N`):** On connect, the server registers the socket into a per-match buffer *before* querying MongoDB for `seq > N`. It replays historical balls in ascending order, deduplicates via a bounded `sentSeqs` set, flushes buffered live balls, and transitions to live streaming.
- **Cross-Instance Fan-Out (Redis Pub/Sub):** Every persisted `ball`, `chat`, and `commentary` event is published once with an instance ID envelope so multiple backend nodes deliver events without echo loops.
- **Shared Rate Limiting:** Atomic Redis Lua scripts enforce `5 msgs / 10s` (chat) and `5 q / 60s` (Ask the Match) across instances; fails closed (`503`) if Redis is configured but unreachable.
- **AI Guardrails:**
  - **Fan Chat Moderation:** Strict 8-category LLM prompt validated with Zod under a timeout; returns `422` on rejection and fails closed (`503`) on provider errors.
  - **Ask the Match:** Grounded strictly in a bounded MongoDB snapshot (`Match`, scorecard, recent `Ball` records); returns `citedSeqs` and `insufficientEvidence: true` when data cannot answer the question.
  - **Non-blocking Commentary:** Runs asynchronously via `CommentaryOutbox` + Redis Streams (with optional second Groq key `COMMENTARY_GROQ_API_KEY`) so LLM outages never delay balls or WebSocket broadcasts.

## 4. Key Trade-offs

| Decision | Chosen Approach | Trade-off & Rationale |
| --- | --- | --- |
| **WebSocket Library** | Native `ws` over Socket.IO | Lower overhead, simpler protocol contract (`/ws?matchId=&since=`), full control over replay buffers and backpressure. Trade-off: implemented reconnect/backoff and heartbeat manually. |
| **Persistence vs. Transactions** | Atomic `lastSeq` reservation + immutable `Ball`-first writes | Works reliably on both standalone MongoDB and replica sets without requiring multi-document transactions. |
| **Moderation Failure Mode** | Fail-closed (`HTTP 503`) | Protects chat from unmoderated abuse during LLM outages at the cost of temporarily pausing new messages. |
| **Commentary Pacing** | Configurable `COMMENTARY_MIN_INTERVAL_MS` + dual Groq key | Prevents free-tier `429` limits from starving Chat/Ask; can be set to `0` for every-ball commentary on paid tiers. |
| **UI Navigation** | Single-page tabbed Match Centre (`hidden`/`block`) | Keeps all panels mounted on one live WebSocket connection with zero reconnects while eliminating excessive scrolling. |

## 5. What Breaks First at 100,000 Fans?

1. **Single-node WS memory & broadcast CPU** → Mitigated by stateless WS edge scaling via Redis Pub/Sub and pre-serialized event payloads.
2. **REST scorecard/replay thundering herd** → Mitigated by short-TTL Redis/CDN caching, MongoDB read replicas, and jittered reconnect backoff.
3. **LLM quota saturation** → Mitigated by async durable commentary queue, dual-key isolation, and short-TTL caching of Ask responses per `(matchId, seq)`.
4. **Simulator coupling** → Run the simulator in a dedicated worker using the existing MongoDB `SimulatorLease`.

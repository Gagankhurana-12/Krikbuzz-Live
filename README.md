# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre with AI.

- **Phase 0:** Foundation & Architecture (complete)
- **Phase 1:** Authentication & Authorization (complete)

## Folder Structure

```text
Krikbuz/
├── client/          # Standalone React + Vite + TypeScript + Tailwind CSS app
│   ├── .env.example
│   ├── .gitignore
│   ├── eslint.config.js
│   ├── package.json
│   └── src/
│       ├── components/
│       ├── contexts/
│       ├── hooks/
│       ├── layouts/
│       ├── pages/
│       ├── services/
│       └── types/
├── server/          # Standalone Node.js + Express + TypeScript + ws + Mongoose API
│   ├── .env.example
│   ├── .gitignore
│   ├── eslint.config.js
│   ├── package.json
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── jobs/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── scripts/
│   │   ├── services/
│   │   ├── sockets/
│   │   ├── types/
│   │   ├── utils/
│   │   └── validators/
│   └── tests/
├── docs/            # Architecture documentation
└── README.md
```

## Setup & Commands

Each app manages its own dependencies, `.env`, `.gitignore`, ESLint, and scripts independently.

### Backend (`server/`)

```bash
cd server
npm install
cp .env.example .env   # Configure MONGODB_URI, JWT_SECRET, etc.
npm run dev            # Start dev server (watch mode)
npm run build          # Compile TypeScript
npm run start          # Run compiled server
npm run lint           # Run ESLint
npm test               # Run Vitest + Supertest suite
```

### Frontend (`client/`)

```bash
cd client
npm install
cp .env.example .env   # Configure VITE_API_URL, VITE_WS_URL
npm run dev            # Start Vite dev server
npm run build          # Production build
npm run lint           # Run ESLint
```

## Admin Provisioning

```powershell
cd server
$env:ADMIN_NAME="Site Admin"
$env:ADMIN_EMAIL="admin@example.com"
$env:ADMIN_PASSWORD="StrongAdminPassword123"
npm run provision:admin
```

## Implemented Endpoints

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` → HTTP `201` `{ token, user }` (always assigns `role: "fan"`)
- `POST /api/auth/login` → HTTP `200` `{ token, user }`
- `GET /api/auth/me` → HTTP `200` `{ user }` (requires `Authorization: Bearer <token>`)

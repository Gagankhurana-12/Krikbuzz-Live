/**
 * Reproducible lightweight HTTP + WebSocket load test script.
 * Usage: node scripts/loadTest.mjs [baseUrl] [concurrency] [requestsPerEndpoint]
 */
import { WebSocket } from 'ws';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5000';
const concurrency = Number(process.argv[3] ?? 20);
const totalRequests = Number(process.argv[4] ?? 100);
const wsUrl = baseUrl.replace(/^http/, 'ws') + '/ws?matchId=demo&since=0';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx] * 100) / 100;
}

async function benchHttp(path) {
  const latencies = [];
  let errors = 0;
  let nextIdx = 0;
  const startedAt = performance.now();

  const worker = async () => {
    while (true) {
      const i = nextIdx++;
      if (i >= totalRequests) break;
      const t0 = performance.now();
      try {
        const res = await fetch(`${baseUrl}${path}`);
        if (!res.ok) errors += 1;
        await res.arrayBuffer();
        latencies.push(performance.now() - t0);
      } catch {
        errors += 1;
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));
  const durationSec = (performance.now() - startedAt) / 1000;
  const sorted = latencies.sort((a, b) => a - b);

  return {
    path,
    totalRequests,
    concurrency,
    errors,
    rps: Math.round((totalRequests / durationSec) * 100) / 100,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
  };
}

async function benchWebSockets(clientCount = 15, holdMs = 3000) {
  const sockets = [];
  let openCount = 0;
  let errors = 0;
  let messagesReceived = 0;

  await Promise.all(
    Array.from({ length: clientCount }, () =>
      new Promise((resolve) => {
        const ws = new WebSocket(wsUrl);
        sockets.push(ws);
        ws.once('open', () => {
          openCount += 1;
          resolve();
        });
        ws.on('message', () => {
          messagesReceived += 1;
        });
        ws.once('error', () => {
          errors += 1;
          resolve();
        });
      }),
    ),
  );

  await new Promise((resolve) => setTimeout(resolve, holdMs));
  for (const ws of sockets) {
    try {
      ws.close();
    } catch {
      // Ignore close error
    }
  }

  return {
    wsConnectionsAttempted: clientCount,
    wsConnectionsOpened: openCount,
    wsErrors: errors,
    messagesReceived,
  };
}

const endpoints = [
  '/api/health',
  '/api/matches',
  '/api/matches/demo/balls?since=0&limit=50',
  '/api/matches/demo/leaderboard',
  '/api/matches/demo/chat?limit=30',
];

const httpResults = [];
for (const path of endpoints) {
  httpResults.push(await benchHttp(path));
}

const wsResult = await benchWebSockets(15, 2500);
console.log(JSON.stringify({ baseUrl, httpResults, wsResult }, null, 2));

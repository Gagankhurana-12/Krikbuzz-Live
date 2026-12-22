import type { HealthResponse } from '../types/index.js';

export function getHealthStatus(): HealthResponse {
  return { status: 'ok' };
}

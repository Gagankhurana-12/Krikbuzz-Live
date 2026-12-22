import { env } from '../config/env.js';
import { demoSimulator } from '../services/demoSimulator.service.js';
import { logger } from '../utils/logger.js';

export async function registerJobs(): Promise<void> {
  if (!env.SIMULATOR_ENABLED) {
    logger.info('Demo match simulator disabled by configuration');
    return;
  }

  await demoSimulator.start();
}

export async function stopJobs(): Promise<void> {
  await demoSimulator.stop();
}

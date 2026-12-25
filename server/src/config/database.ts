import dns from 'node:dns';
import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let listenersRegistered = false;

export async function connectDatabase(): Promise<boolean> {
  if (!listenersRegistered) {
    listenersRegistered = true;

    mongoose.connection.on('connected', () => {
      logger.info('MongoDB connected');
    });

    mongoose.connection.on('error', (error: unknown) => {
      logger.error('MongoDB connection error', { error: formatError(error) });
    });

    mongoose.connection.on('disconnected', () => {
      logger.warn('MongoDB disconnected');
    });
  }

  try {
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    return true;
  } catch (error) {
    const message = formatError(error);

    // On some Windows / ISP networks, Node's default c-ares resolver refuses SRV lookups
    // for mongodb+srv:// Atlas URIs. Retry once using public DNS resolvers.
    if (env.MONGODB_URI.startsWith('mongodb+srv://') && message.includes('querySrv')) {
      logger.warn('MongoDB SRV lookup failed with default DNS; retrying with public DNS (8.8.8.8, 1.1.1.1)', {
        error: message,
      });
      try {
        dns.setServers(['8.8.8.8', '1.1.1.1']);
        await mongoose.connect(env.MONGODB_URI, {
          serverSelectionTimeoutMS: 8000,
        });
        return true;
      } catch (retryError) {
        logger.warn('Unable to connect to MongoDB after DNS fallback; continuing without active DB connection', {
          error: formatError(retryError),
        });
        return false;
      }
    }

    logger.warn('Unable to connect to MongoDB at startup; continuing without active DB connection', {
      error: message,
    });
    return false;
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('MongoDB connection closed');
  }
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

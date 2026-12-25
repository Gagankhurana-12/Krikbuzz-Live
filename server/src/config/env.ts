import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const INSECURE_SECRET_MARKERS = ['replace_with', 'changeme', 'your_secret', 'example_secret'];

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z
    .string()
    .min(1, 'MONGODB_URI is required')
    .default('mongodb://127.0.0.1:27017/krikbuzz_live'),
  CLIENT_URL: z.string().url('CLIENT_URL must be a valid URL').default('http://localhost:5173'),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().min(1).default('1d'),
  // Simulator configuration
  SIMULATOR_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  DEMO_TICK_INTERVAL_MS: z.coerce.number().int().min(500).max(30000).default(2500),
  DEMO_MAX_OVERS: z.coerce.number().int().min(1).max(50).default(5),
  SIMULATOR_LEASE_MS: z.coerce.number().int().min(5000).max(120000).default(15000),
  // AI moderation configuration
  AI_PROVIDER: z.enum(['groq', 'gemini']).optional(),
  GROQ_API_KEY: z.string().optional(),
  COMMENTARY_GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().min(1).default('openai/gpt-oss-20b'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().min(1).default('gemini-2.0-flash'),
  MODERATION_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(10000),
  AI_COMMENTARY_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? true : value === 'true')),
  COMMENTARY_MIN_INTERVAL_MS: z.coerce.number().int().min(0).max(120000).default(15000),
  // Optional placeholder for future Redis Pub/Sub & distributed rate limiting
  REDIS_URL: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const rawEnv = parsed.data;

function isInsecureSecret(secret: string): boolean {
  const lowered = secret.toLowerCase();
  return secret.trim().length < 32 || INSECURE_SECRET_MARKERS.some((marker) => lowered.includes(marker));
}

if (rawEnv.NODE_ENV === 'production') {
  if (!rawEnv.JWT_SECRET || isInsecureSecret(rawEnv.JWT_SECRET)) {
    console.error(
      'Fatal configuration error: JWT_SECRET must be set to a strong secret (>= 32 characters, non-placeholder) in production.',
    );
    process.exit(1);
  }
}

const jwtSecret =
  rawEnv.JWT_SECRET && rawEnv.JWT_SECRET.trim().length > 0
    ? rawEnv.JWT_SECRET
    : 'dev-only-insecure-secret-change-before-production-use';

if (rawEnv.NODE_ENV === 'development' && !rawEnv.JWT_SECRET) {
  console.warn(
    'Warning: JWT_SECRET is not set. Using a development-only fallback secret. Configure JWT_SECRET in server/.env.',
  );
}

export const env = {
  ...rawEnv,
  JWT_SECRET: jwtSecret,
  SIMULATOR_ENABLED: rawEnv.SIMULATOR_ENABLED ?? rawEnv.NODE_ENV !== 'test',
};

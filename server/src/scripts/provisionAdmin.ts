import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { z } from 'zod';
import { UserModel, normalizeEmail } from '../models/user.model.js';
import { logger } from '../utils/logger.js';
import { hashPassword } from '../utils/password.js';
import { passwordSchema } from '../validators/auth.validators.js';

dotenv.config();

const adminEnvSchema = z.object({
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/krikbuzz_live'),
  ADMIN_NAME: z.string().trim().min(1, 'ADMIN_NAME is required').max(100),
  ADMIN_EMAIL: z
    .string()
    .trim()
    .email('ADMIN_EMAIL must be a valid email address')
    .transform((value) => value.toLowerCase()),
  ADMIN_PASSWORD: passwordSchema,
});

async function provisionAdmin(): Promise<void> {
  const parsed = adminEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    logger.error('Invalid admin provisioning configuration', {
      fields: parsed.error.flatten().fieldErrors,
    });
    process.exit(1);
  }

  const { MONGODB_URI, ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = parsed.data;
  const email = normalizeEmail(ADMIN_EMAIL);

  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });

  try {
    const existing = await UserModel.findOne({ email });

    if (!existing) {
      const passwordHash = await hashPassword(ADMIN_PASSWORD);
      await UserModel.create({
        name: ADMIN_NAME,
        email,
        passwordHash,
        role: 'admin',
      });
      logger.info('Admin user provisioned successfully', { email });
      return;
    }

    if (existing.role === 'admin') {
      logger.info('Admin user already provisioned (no changes made)', { email });
      return;
    }

    existing.role = 'admin';
    await existing.save();
    logger.info('Existing user promoted to admin role', { email });
  } finally {
    await mongoose.disconnect();
  }
}

provisionAdmin().catch((error: unknown) => {
  logger.error('Admin provisioning failed', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});

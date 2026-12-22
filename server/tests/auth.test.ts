import express, { type Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// Set isolated test environment before importing app/config modules.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-super-secret-jwt-key-minimum-32-chars';
process.env.JWT_EXPIRES_IN = '1h';

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz_live_test';

import { createApp } from '../src/app.js';
import { requireAuth, requireRole } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { UserModel } from '../src/models/user.model.js';
import { signAccessToken, verifyAccessToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';

function createTestApp(): Express {
  const baseApp = createApp();
  const wrapper = express();

  // Mount test-only RBAC routes before forwarding to main app so production routes stay clean.
  wrapper.get('/api/test/admin-only', requireAuth, requireRole('admin'), (_req, res) => {
    res.status(200).json({ ok: true, scope: 'admin' });
  });
  wrapper.get('/api/test/fan-only', requireAuth, requireRole('fan'), (_req, res) => {
    res.status(200).json({ ok: true, scope: 'fan' });
  });
  wrapper.use(baseApp);
  wrapper.use(errorHandler);

  return wrapper;
}

describe('Phase 1 — Authentication, Authorization & Health API', () => {
  const app = createTestApp();

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await UserModel.syncIndexes();
  });

  beforeEach(async () => {
    await UserModel.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Health endpoint', () => {
    it('continues returning { status: "ok" }', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    });
  });

  describe('Authentication', () => {
    it('1. signs up a new user successfully and returns JWT + fan role', async () => {
      const res = await request(app).post('/api/auth/signup').send({
        name: 'Gagan',
        email: '  GAGAN@Example.com ',
        password: 'SecurePassword123',
      });

      expect(res.status).toBe(201);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.user).toEqual({
        id: expect.any(String),
        name: 'Gagan',
        email: 'gagan@example.com',
        role: 'fan',
      });
    });

    it('2. logs in an existing user successfully', async () => {
      await request(app).post('/api/auth/signup').send({
        name: 'Gagan',
        email: 'gagan@example.com',
        password: 'SecurePassword123',
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'GAGAN@example.com',
        password: 'SecurePassword123',
      });

      expect(res.status).toBe(200);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.user.email).toBe('gagan@example.com');
      expect(res.body.user.role).toBe('fan');
    });

    it('3. rejects duplicate email registration with HTTP 409', async () => {
      await request(app).post('/api/auth/signup').send({
        name: 'Gagan',
        email: 'gagan@example.com',
        password: 'SecurePassword123',
      });

      const res = await request(app).post('/api/auth/signup').send({
        name: 'Another User',
        email: 'GAGAN@example.com',
        password: 'SecurePassword123',
      });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });

    it('4. rejects invalid email format', async () => {
      const res = await request(app).post('/api/auth/signup').send({
        name: 'Gagan',
        email: 'not-an-email',
        password: 'SecurePassword123',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('5. rejects missing required fields', async () => {
      const res = await request(app).post('/api/auth/signup').send({});
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('6. rejects weak password', async () => {
      const res = await request(app).post('/api/auth/signup').send({
        name: 'Gagan',
        email: 'gagan@example.com',
        password: 'weak',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('7. rejects incorrect password with generic HTTP 401', async () => {
      await request(app).post('/api/auth/signup').send({
        name: 'Gagan',
        email: 'gagan@example.com',
        password: 'SecurePassword123',
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'gagan@example.com',
        password: 'WrongPassword123',
      });

      expect(res.status).toBe(401);
      expect(res.body.error.message).toBe('Invalid email or password');
    });

    it('8. rejects non-existent email with identical generic HTTP 401', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'nobody@example.com',
        password: 'SecurePassword123',
      });

      expect(res.status).toBe(401);
      expect(res.body.error.message).toBe('Invalid email or password');
    });

    it('9. never exposes passwordHash in signup, login, or profile responses', async () => {
      const signupRes = await request(app).post('/api/auth/signup').send({
        name: 'Gagan',
        email: 'gagan@example.com',
        password: 'SecurePassword123',
      });
      expect(signupRes.body.user.passwordHash).toBeUndefined();

      const loginRes = await request(app).post('/api/auth/login').send({
        email: 'gagan@example.com',
        password: 'SecurePassword123',
      });
      expect(loginRes.body.user.passwordHash).toBeUndefined();

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.token}`);
      expect(meRes.body.user.passwordHash).toBeUndefined();

      const stored = await UserModel.findOne({ email: 'gagan@example.com' }).select('+passwordHash');
      expect(stored?.passwordHash).toBeDefined();
      expect(stored?.passwordHash).not.toBe('SecurePassword123');
    });

    it('10. JWT contains correct user ID and role claims', async () => {
      const res = await request(app).post('/api/auth/signup').send({
        name: 'Gagan',
        email: 'gagan@example.com',
        password: 'SecurePassword123',
      });

      const claims = verifyAccessToken(res.body.token);
      expect(claims.sub).toBe(res.body.user.id);
      expect(claims.role).toBe('fan');
      expect(typeof claims.exp).toBe('number');
    });
  });

  describe('Authorization', () => {
    it('11. rejects request without token with HTTP 401', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });

    it('12. rejects invalid token with HTTP 401', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not-a-valid-jwt');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    });

    it('13. rejects expired token with HTTP 401', async () => {
      const expiredToken = signAccessToken({ sub: '507f1f77bcf86cd799439011', role: 'fan' }, '-1s');
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('TOKEN_EXPIRED');
    });

    it('14. rejects fan accessing admin-only route with HTTP 403', async () => {
      const signupRes = await request(app).post('/api/auth/signup').send({
        name: 'Fan User',
        email: 'fan@example.com',
        password: 'SecurePassword123',
      });

      const res = await request(app)
        .get('/api/test/admin-only')
        .set('Authorization', `Bearer ${signupRes.body.token}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('15. allows admin accessing admin-only route with HTTP 200', async () => {
      const passwordHash = await hashPassword('AdminPassword123');
      const admin = await UserModel.create({
        name: 'Admin User',
        email: 'admin@example.com',
        passwordHash,
        role: 'admin',
      });
      const adminToken = signAccessToken({ sub: admin._id.toString(), role: 'admin' });

      const res = await request(app)
        .get('/api/test/admin-only')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true, scope: 'admin' });
    });

    it('16. prevents user from promoting themselves to admin during signup', async () => {
      const res = await request(app).post('/api/auth/signup').send({
        name: 'Sneaky User',
        email: 'sneaky@example.com',
        password: 'SecurePassword123',
        role: 'admin',
      });

      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe('fan');

      const stored = await UserModel.findOne({ email: 'sneaky@example.com' });
      expect(stored?.role).toBe('fan');
    });

    it('17. returns current database user information and role from GET /api/auth/me', async () => {
      const signupRes = await request(app).post('/api/auth/signup').send({
        name: 'Gagan',
        email: 'gagan@example.com',
        password: 'SecurePassword123',
      });

      // Simulate role change in database after token was issued.
      await UserModel.updateOne({ email: 'gagan@example.com' }, { $set: { role: 'admin' } });

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${signupRes.body.token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body).toEqual({
        user: {
          id: signupRes.body.user.id,
          name: 'Gagan',
          email: 'gagan@example.com',
          role: 'admin',
        },
      });
    });
  });
});

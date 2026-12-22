import jwt, { type SignOptions } from 'jsonwebtoken';
import type { UserRole } from '../types/index.js';
import { env } from '../config/env.js';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  iat?: number;
  exp?: number;
}

export function signAccessToken(payload: { sub: string; role: UserRole }, expiresIn?: SignOptions['expiresIn']): string {
  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: (expiresIn ?? env.JWT_EXPIRES_IN) as SignOptions['expiresIn'],
  };

  return jwt.sign({ sub: payload.sub, role: payload.role }, env.JWT_SECRET, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET, {
    algorithms: ['HS256'],
  });

  if (typeof decoded !== 'object' || decoded === null) {
    throw new Error('Malformed token payload');
  }

  const sub = decoded.sub;
  const role = decoded.role;

  if (typeof sub !== 'string' || sub.length === 0) {
    throw new Error('Token missing valid subject claim');
  }

  if (role !== 'fan' && role !== 'admin') {
    throw new Error('Token missing valid role claim');
  }

  return {
    sub,
    role,
    iat: typeof decoded.iat === 'number' ? decoded.iat : undefined,
    exp: typeof decoded.exp === 'number' ? decoded.exp : undefined,
  };
}

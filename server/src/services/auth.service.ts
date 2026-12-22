import type { AuthResponse, ProfileResponse } from '../types/index.js';
import { UserModel, normalizeEmail, toPublicUser } from '../models/user.model.js';
import { AppError } from '../utils/AppError.js';
import { signAccessToken } from '../utils/jwt.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import type { LoginInput, SignupInput } from '../validators/auth.validators.js';

const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

export async function signupUser(input: SignupInput): Promise<AuthResponse> {
  const email = normalizeEmail(input.email);

  const existing = await UserModel.findOne({ email }).lean();
  if (existing) {
    throw new AppError('An account with this email already exists', 409, 'EMAIL_ALREADY_EXISTS');
  }

  const passwordHash = await hashPassword(input.password);

  try {
    // Explicitly assign role: 'fan' to prevent privilege escalation via mass assignment.
    const user = await UserModel.create({
      name: input.name.trim(),
      email,
      passwordHash,
      role: 'fan',
    });

    const token = signAccessToken({ sub: user._id.toString(), role: user.role });
    return {
      token,
      user: toPublicUser(user),
    };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000
    ) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_ALREADY_EXISTS');
    }
    throw error;
  }
}

export async function loginUser(input: LoginInput): Promise<AuthResponse> {
  const email = normalizeEmail(input.email);

  const user = await UserModel.findOne({ email }).select('+passwordHash');
  if (!user) {
    throw new AppError(INVALID_CREDENTIALS_MESSAGE, 401, 'INVALID_CREDENTIALS');
  }

  const isPasswordValid = await verifyPassword(input.password, user.passwordHash);
  if (!isPasswordValid) {
    throw new AppError(INVALID_CREDENTIALS_MESSAGE, 401, 'INVALID_CREDENTIALS');
  }

  const token = signAccessToken({ sub: user._id.toString(), role: user.role });
  return {
    token,
    user: toPublicUser(user),
  };
}

export async function getUserProfile(userId: string): Promise<ProfileResponse> {
  const user = await UserModel.findById(userId);
  if (!user) {
    throw new AppError('Authenticated user no longer exists', 401, 'UNAUTHORIZED');
  }

  return {
    user: toPublicUser(user),
  };
}

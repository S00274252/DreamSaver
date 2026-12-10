import jwt from 'jsonwebtoken';
import { mongo, Types } from 'mongoose';
import { env } from '../config/env';
import { UserModel } from '../models/users';
import { hashPassword, verifyPassword } from '../utils/password';
import { UnauthorizedError, UserAlreadyExistsError } from '../utils/errors';
import crypto from 'crypto';
import { RefreshTokenModel } from '../models/refreshToken';

export interface TokenPayload { sub: string; email: string; name: string; }   // name added
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export interface Tokens { accessToken: string; refreshToken: string; }
export const hashRefreshToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

export interface TokenPayload {
  sub: string; 
  email: string;
}

export interface PublicUser {
  _id: string;
  name: string;
  email: string;
}

export class AuthService {
  async register(name: string, email: string, password: string): Promise<PublicUser> {
    const passwordHash = await hashPassword(password);
    try {
      const user = await UserModel.create({ name, email, passwordHash });
      return { _id: user._id.toString(), name: user.name, email: user.email };
    } catch (error) {
      if (error instanceof mongo.MongoServerError && error.code === 11000) {
        throw new UserAlreadyExistsError();
      }
      throw error;
    }
  }

  createToken(payload: TokenPayload): string {
    return jwt.sign(payload, env.jwtSecret, {
      algorithm: 'HS256',
      expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
    });
  }

  verifyToken(token: string): TokenPayload {
    return jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] }) as TokenPayload;
  }

  private async issueTokens(user: { _id: Types.ObjectId; email: string; name: string }): Promise<Tokens> {
    const refreshToken = crypto.randomBytes(32).toString('base64url');
    await RefreshTokenModel.create({
      tokenHash: hashRefreshToken(refreshToken),
      userId: user._id,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    });
    const accessToken = this.createToken({ sub: user._id.toString(), email: user.email, name: user.name });
    return { accessToken, refreshToken };
  }

  async login(email: string, password: string): Promise<Tokens> {
    const user = await UserModel.findOne({ email }).select('+passwordHash');
    if (!user) throw new UnauthorizedError('Invalid email or password');
    if (!(await verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedError('Invalid email or password');
    }
    return this.issueTokens(user);
  }

  async refresh(refreshToken: string): Promise<Tokens> {
    const stored = await RefreshTokenModel.findOneAndDelete({ tokenHash: hashRefreshToken(refreshToken) });
    if (!stored || stored.expiresAt < new Date()) throw new UnauthorizedError('Invalid or expired refresh token');
    const user = await UserModel.findById(stored.userId);
    if (!user) throw new UnauthorizedError('User no longer exists');
    return this.issueTokens(user);
  }

  async logout(refreshToken: string): Promise<void> {
    await RefreshTokenModel.deleteOne({ tokenHash: hashRefreshToken(refreshToken) });
  }

    async getUserById(id: string): Promise<PublicUser> {
      const user = await UserModel.findById(id).lean();
      if (!user) throw new UnauthorizedError('User not found');
      return { _id: user._id.toString(), name: user.name, email: user.email };
    }
}
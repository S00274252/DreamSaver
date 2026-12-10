import { CookieOptions, Request, Response } from 'express';
import { AuthService, REFRESH_TOKEN_TTL_MS } from '../services/auth';
import { handleError, UnauthorizedError } from '../utils/errors';
import { env } from '../config/env';

const REFRESH_COOKIE = 'refreshToken';
const refreshCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.nodeEnv === 'production',
  sameSite: 'strict',
  path: '/api/v1/auth',
  maxAge: REFRESH_TOKEN_TTL_MS,
};
const { maxAge: _maxAge, ...clearCookieOptions } = refreshCookieOptions;

const authService = new AuthService();

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Log in. Returns an access token and sets the httpOnly refresh cookie
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string, example: roman@example.com }
 *               password: { type: string, example: supersecret123 }
 *     responses:
 *       200: { description: "Access token: { token }" }
 *       401: { description: Invalid email or password }
 * /auth/register: ...same pattern, security: [], 201/400/409
 * /auth/refresh:  ...security: [], 200/401
 * /auth/logout:   ...security: [], 204
 * /auth/me:       ...no security override, 200/401
 */

export class AuthController {
  register = async (req: Request, res: Response): Promise<void> => {
    try {
      const { name, email, password } = req.body;
      res.status(201).json(await authService.register(name, email, password));
    } catch (error) {
      handleError(res, error, 'Error registering user');
    }
  };

  login = async (req: Request, res: Response): Promise<void> => {
    try {
      const { email, password } = req.body;
      const { accessToken, refreshToken } = await authService.login(email, password);
      res.cookie(REFRESH_COOKIE, refreshToken, refreshCookieOptions);
      res.status(200).json({ token: accessToken });
    } catch (error) { handleError(res, error, 'Error logging in'); }
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    try {
      const cookie = req.cookies?.[REFRESH_COOKIE];
      if (!cookie) throw new UnauthorizedError('Missing refresh token');
      const { accessToken, refreshToken } = await authService.refresh(cookie);
      res.cookie(REFRESH_COOKIE, refreshToken, refreshCookieOptions);
      res.status(200).json({ token: accessToken });
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, clearCookieOptions);
      handleError(res, error, 'Error refreshing token');
    }
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    try {
      const cookie = req.cookies?.[REFRESH_COOKIE];
      if (cookie) await authService.logout(cookie);
      res.clearCookie(REFRESH_COOKIE, clearCookieOptions);
      res.status(204).send();
    } catch (error) { handleError(res, error, 'Error logging out'); }
  };

  me = async (req: Request, res: Response): Promise<void> => {
    try {
      res.status(200).json(await authService.getUserById(req.user!.sub));
    } catch (error) {
      handleError(res, error, 'Error fetching the logged-in user');
    }
  };
}
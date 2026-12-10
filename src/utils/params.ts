import { Request } from 'express';
import { assertSelf } from './ownership';

export const getParam = (req: Request, name: string): string => {
  const value = req.params[name];
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
};

export const getUserIdQuery = (req: Request): string | undefined =>
  typeof req.query.userId === 'string' ? req.query.userId : undefined;

export const resolveUserId = (req: Request): string => {
  const id = getUserIdQuery(req) ?? req.user!.sub;
  assertSelf(req, id);
  return id;
};
import { Request } from 'express';
import { ForbiddenError } from './errors';

export const assertSelf = (req: Request, ownerId: unknown): void => {
  if (String(ownerId) !== req.user!.sub) throw new ForbiddenError();
};

export const assertOwner = (req: Request, doc: { userId: unknown } | null | undefined): void => {
  if (doc) assertSelf(req, doc.userId);
};
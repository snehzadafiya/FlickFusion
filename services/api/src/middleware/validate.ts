import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import { BadRequestError } from '../lib/errors.js';

function formatFieldErrors(issues: { path: (string | number)[]; message: string }[]) {
  const details: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_root';
    if (!details[key]) details[key] = [];
    details[key].push(issue.message);
  }
  return details;
}

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(
        new BadRequestError(
          'Request validation failed',
          'VALIDATION_ERROR',
          formatFieldErrors(result.error.issues),
        ),
      );
    }
    req.body = result.data;
    return next();
  };
}

export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return next(
        new BadRequestError(
          'Query parameter validation failed',
          'VALIDATION_ERROR',
          formatFieldErrors(result.error.issues),
        ),
      );
    }
    (req as Request & { validatedQuery?: T }).validatedQuery = result.data;
    return next();
  };
}

import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';

interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

export interface ValidatedRequestData {
  body?: unknown;
  query?: unknown;
  params?: unknown;
}

export const validateRequest = (schemas: ValidationSchemas) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const issues: Record<string, unknown> = {};
    const validated: ValidatedRequestData = {};

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        issues['body'] = result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
      } else {
        req.body = result.data;
        validated.body = result.data;
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        issues['query'] = result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
      } else {
        validated.query = result.data;
      }
    }

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        issues['params'] = result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
      } else {
        validated.params = result.data;
      }
    }

    if (Object.keys(issues).length > 0) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          details: issues,
        },
      });
      return;
    }

    res.locals['validated'] = validated;
    next();
  };
};

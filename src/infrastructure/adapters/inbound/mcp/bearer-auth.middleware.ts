import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export function createBearerAuthMiddleware(expectedToken?: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!expectedToken) {
      next();
      return;
    }

    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Unauthorized: Bearer token requerido' },
        id: null,
      });
      return;
    }

    const provided = header.slice('Bearer '.length).trim();
    const expectedBuf = Buffer.from(expectedToken, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');

    const valid =
      expectedBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf);

    if (!valid) {
      res.status(403).json({
        jsonrpc: '2.0',
        error: { code: -32003, message: 'Forbidden: token inválido' },
        id: null,
      });
      return;
    }

    next();
  };
}

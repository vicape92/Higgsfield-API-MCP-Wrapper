import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  OAUTH_DEFAULT_SCOPE,
  type OAuthService,
} from './oauth/oauth-service.js';

export interface BearerAuthOptions {
  staticToken?: string;
  oauthService?: OAuthService;
}

function buildWwwAuthenticateHeader(
  oauthService: OAuthService | undefined,
  invalidToken: boolean,
): string {
  const parts: string[] = [];
  if (oauthService) {
    parts.push(
      `resource_metadata="${oauthService.protectedResourceMetadataUrl}"`,
    );
  }
  parts.push(`scope="${OAUTH_DEFAULT_SCOPE}"`);
  if (invalidToken) {
    parts.push('error="invalid_token"');
  }
  return `Bearer ${parts.join(', ')}`;
}

export function createBearerAuthMiddleware(options: BearerAuthOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!options.staticToken && !options.oauthService) {
      next();
      return;
    }

    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      res.setHeader(
        'WWW-Authenticate',
        buildWwwAuthenticateHeader(options.oauthService, false),
      );
      res.status(401).json({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message: 'Unauthorized: Bearer token u OAuth 2.1 requerido',
        },
        id: null,
      });
      return;
    }

    const provided = header.slice('Bearer '.length).trim();

    // 1. Token OAuth 2.1 emitido por este servidor (ChatGPT / clientes MCP con OAuth)
    if (options.oauthService?.verifyAccessToken(provided)) {
      next();
      return;
    }

    // 2. Token Bearer estático (Codex, Claude Code, Cursor, scripts)
    if (options.staticToken) {
      const expectedBuf = Buffer.from(options.staticToken, 'utf8');
      const providedBuf = Buffer.from(provided, 'utf8');
      const validStatic =
        expectedBuf.length === providedBuf.length &&
        crypto.timingSafeEqual(expectedBuf, providedBuf);

      if (validStatic) {
        next();
        return;
      }
    }

    // Según especificación MCP OAuth: tokens inválidos o caducados DEBEN responder 401
    res.setHeader(
      'WWW-Authenticate',
      buildWwwAuthenticateHeader(options.oauthService, true),
    );
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: token inválido o caducado',
      },
      id: null,
    });
  };
}

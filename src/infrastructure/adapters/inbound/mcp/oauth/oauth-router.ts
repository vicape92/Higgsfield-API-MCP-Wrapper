import express, { type Request, type Response, type Router } from 'express';
import {
  OAUTH_DEFAULT_SCOPE,
  OAuthProtocolError,
  type OAuthService,
  type ValidatedAuthorizeRequest,
} from './oauth-service.js';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getQueryString(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0];
  }
  return '';
}

function extractBasicClientCredentials(req: Request): {
  clientId?: string;
  clientSecret?: string;
} {
  const header = req.headers.authorization;
  if (!header?.startsWith('Basic ')) {
    return {};
  }

  try {
    const decoded = Buffer.from(header.slice('Basic '.length).trim(), 'base64').toString(
      'utf8',
    );
    const sep = decoded.indexOf(':');
    if (sep <= 0) {
      return {};
    }
    return {
      clientId: decodeURIComponent(decoded.slice(0, sep)),
      clientSecret: decodeURIComponent(decoded.slice(sep + 1)),
    };
  } catch {
    return {};
  }
}

function renderConsentPage(
  validated: ValidatedAuthorizeRequest,
  csrfToken: string,
  errorMessage?: string,
): string {
  const redirectHost = new URL(validated.redirectUri).host;
  const errorBlock = errorMessage
    ? `<div class="error" role="alert">${escapeHtml(errorMessage)}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Autorizar Open Higgsfield MCP</title>
  <style>
    :root { color-scheme: dark light; }
    body {
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 1.5rem;
      background: #0f172a;
      color: #e2e8f0;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 12px;
      padding: 1.75rem;
      box-shadow: 0 20px 50px rgba(0,0,0,0.35);
    }
    h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
    p { font-size: 0.92rem; color: #cbd5e1; line-height: 1.5; margin: 0 0 1rem; }
    .meta {
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 0.85rem;
      margin-bottom: 1.25rem;
      font-size: 0.85rem;
    }
    .meta div { margin-bottom: 0.35rem; word-break: break-all; }
    .meta div:last-child { margin-bottom: 0; }
    .meta strong { color: #f8fafc; }
    label { display: block; font-size: 0.88rem; margin-bottom: 0.4rem; font-weight: 600; }
    input[type="password"] {
      width: 100%;
      box-sizing: border-box;
      padding: 0.65rem 0.75rem;
      border-radius: 8px;
      border: 1px solid #475569;
      background: #0f172a;
      color: #f8fafc;
      font-size: 0.95rem;
      margin-bottom: 1rem;
    }
    .error {
      background: rgba(239, 68, 68, 0.15);
      border: 1px solid #ef4444;
      color: #fecaca;
      padding: 0.65rem 0.75rem;
      border-radius: 8px;
      font-size: 0.86rem;
      margin-bottom: 1rem;
    }
    .actions { display: flex; gap: 0.75rem; }
    button {
      flex: 1;
      padding: 0.7rem 1rem;
      border-radius: 8px;
      border: none;
      font-weight: 600;
      font-size: 0.95rem;
      cursor: pointer;
    }
    .approve { background: #2563eb; color: #ffffff; }
    .approve:hover { background: #1d4ed8; }
    .deny { background: #334155; color: #e2e8f0; }
    .deny:hover { background: #475569; }
  </style>
</head>
<body>
  <main class="card">
    <h1>Autorizar acceso a Open Higgsfield MCP</h1>
    <p>Un cliente MCP solicita permiso para ejecutar generaciones de imagen y vídeo contra tu API key de Open Higgsfield (consumo por uso).</p>
    <div class="meta">
      <div><strong>Cliente:</strong> ${escapeHtml(validated.client.clientName)}</div>
      <div><strong>Redirección:</strong> ${escapeHtml(redirectHost)}</div>
      <div><strong>Scope:</strong> ${escapeHtml(validated.scope)}</div>
    </div>
    ${errorBlock}
    <form method="POST" action="/oauth/authorize" autocomplete="off">
      <input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}" />
      <input type="hidden" name="client_id" value="${escapeHtml(validated.client.clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(validated.redirectUri)}" />
      <input type="hidden" name="response_type" value="code" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(validated.codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="S256" />
      <input type="hidden" name="scope" value="${escapeHtml(validated.scope)}" />
      <input type="hidden" name="resource" value="${escapeHtml(validated.resource)}" />
      ${
        validated.state !== undefined
          ? `<input type="hidden" name="state" value="${escapeHtml(validated.state)}" />`
          : ''
      }
      <label for="password">Contraseña de administrador (OAUTH_LOGIN_PASSWORD o MCP_AUTH_TOKEN)</label>
      <input id="password" name="password" type="password" required autofocus />
      <div class="actions">
        <button class="deny" type="submit" name="decision" value="deny" formnovalidate>Denegar</button>
        <button class="approve" type="submit" name="decision" value="approve">Autorizar</button>
      </div>
    </form>
  </main>
</body>
</html>`;
}

export function createOAuthRouter(oauthService: OAuthService): Router {
  const router = express.Router();
  const urlencoded = express.urlencoded({ extended: false, limit: '64kb' });

  // CORS para endpoints de descubrimiento, DCR y token (clientes web / MCP Inspector)
  router.use((req, res, next) => {
    if (
      req.path.startsWith('/.well-known/') ||
      req.path === '/oauth/register' ||
      req.path === '/oauth/token'
    ) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Accept, Mcp-Protocol-Version',
      );
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
    }
    next();
  });

  // RFC 9728 Protected Resource Metadata (raíz y ruta /mcp)
  const serveProtectedResourceMetadata = (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).json(oauthService.getProtectedResourceMetadata());
  };

  router.get('/.well-known/oauth-protected-resource', serveProtectedResourceMetadata);
  router.get('/.well-known/oauth-protected-resource/mcp', serveProtectedResourceMetadata);

  // RFC 8414 Authorization Server Metadata (+ fallback OIDC)
  const serveAuthorizationServerMetadata = (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).json(oauthService.getAuthorizationServerMetadata());
  };

  router.get(
    '/.well-known/oauth-authorization-server',
    serveAuthorizationServerMetadata,
  );
  router.get('/.well-known/openid-configuration', serveAuthorizationServerMetadata);

  // RFC 7591 Dynamic Client Registration (DCR)
  router.post('/oauth/register', (req: Request, res: Response) => {
    try {
      const registered = oauthService.registerDynamicClient(
        (req.body ?? {}) as Record<string, unknown>,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json(registered);
    } catch (err) {
      handleOAuthJsonError(res, err);
    }
  });

  // OAuth 2.1 Authorization Endpoint (GET: formulario de consentimiento)
  router.get('/oauth/authorize', (req: Request, res: Response) => {
    try {
      const validated = oauthService.validateAuthorizeRequest({
        clientId: getQueryString(req.query.client_id),
        redirectUri: getQueryString(req.query.redirect_uri),
        responseType: getQueryString(req.query.response_type),
        codeChallenge: getQueryString(req.query.code_challenge),
        codeChallengeMethod: getQueryString(req.query.code_challenge_method),
        scope: getQueryString(req.query.scope) || OAUTH_DEFAULT_SCOPE,
        state:
          req.query.state !== undefined
            ? getQueryString(req.query.state)
            : undefined,
        resource: getQueryString(req.query.resource) || undefined,
      });

      const csrfToken = oauthService.createConsentCsrfToken(validated);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      );
      res.status(200).type('html').send(renderConsentPage(validated, csrfToken));
    } catch (err) {
      const message =
        err instanceof OAuthProtocolError
          ? `${err.oauthError}: ${err.message}`
          : 'Solicitud de autorización inválida.';
      res.status(400).type('text/plain').send(message);
    }
  });

  // OAuth 2.1 Authorization Endpoint (POST: verificación de contraseña y redirección con code)
  router.post('/oauth/authorize', urlencoded, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const validated = oauthService.validateAuthorizeRequest({
        clientId: getQueryString(body.client_id),
        redirectUri: getQueryString(body.redirect_uri),
        responseType: getQueryString(body.response_type),
        codeChallenge: getQueryString(body.code_challenge),
        codeChallengeMethod: getQueryString(body.code_challenge_method),
        scope: getQueryString(body.scope) || OAUTH_DEFAULT_SCOPE,
        state:
          body.state !== undefined ? getQueryString(body.state) : undefined,
        resource: getQueryString(body.resource) || undefined,
      });

      const csrfToken = getQueryString(body.csrf_token);
      if (!oauthService.verifyConsentCsrfToken(csrfToken, validated)) {
        const freshCsrf = oauthService.createConsentCsrfToken(validated);
        res
          .status(400)
          .type('html')
          .send(
            renderConsentPage(
              validated,
              freshCsrf,
              'La sesión del formulario caducó. Inténtalo de nuevo.',
            ),
          );
        return;
      }

      const decision = getQueryString(body.decision);
      const redirectUrl = new URL(validated.redirectUri);
      redirectUrl.searchParams.set('iss', oauthService.issuerUrl);
      if (validated.state !== undefined) {
        redirectUrl.searchParams.set('state', validated.state);
      }

      if (decision !== 'approve') {
        redirectUrl.searchParams.set('error', 'access_denied');
        redirectUrl.searchParams.set(
          'error_description',
          'Acceso denegado por el propietario del servidor.',
        );
        res.redirect(302, redirectUrl.toString());
        return;
      }

      const password = getQueryString(body.password);
      if (!oauthService.verifyOwnerPassword(password)) {
        const freshCsrf = oauthService.createConsentCsrfToken(validated);
        res
          .status(401)
          .type('html')
          .send(
            renderConsentPage(
              validated,
              freshCsrf,
              'Contraseña incorrecta. Usa OAUTH_LOGIN_PASSWORD o tu MCP_AUTH_TOKEN.',
            ),
          );
        return;
      }

      const code = oauthService.issueAuthorizationCode(validated);
      redirectUrl.searchParams.set('code', code);
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(302, redirectUrl.toString());
    } catch (err) {
      const message =
        err instanceof OAuthProtocolError
          ? `${err.oauthError}: ${err.message}`
          : 'Error procesando la autorización.';
      res.status(400).type('text/plain').send(message);
    }
  });

  // OAuth 2.1 Token Endpoint (authorization_code + refresh_token)
  router.post('/oauth/token', urlencoded, (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const basic = extractBasicClientCredentials(req);
      const grantType = getQueryString(body.grant_type);
      const clientId = basic.clientId ?? getQueryString(body.client_id);
      const clientSecret =
        basic.clientSecret ?? (getQueryString(body.client_secret) || undefined);
      const resource = getQueryString(body.resource) || undefined;

      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');

      if (grantType === 'authorization_code') {
        const tokenResponse = oauthService.exchangeAuthorizationCode({
          code: getQueryString(body.code),
          clientId,
          clientSecret,
          redirectUri: getQueryString(body.redirect_uri),
          codeVerifier: getQueryString(body.code_verifier),
          resource,
        });
        res.status(200).json(tokenResponse);
        return;
      }

      if (grantType === 'refresh_token') {
        const tokenResponse = oauthService.exchangeRefreshToken({
          refreshToken: getQueryString(body.refresh_token),
          clientId,
          clientSecret,
          resource,
        });
        res.status(200).json(tokenResponse);
        return;
      }

      throw new OAuthProtocolError(
        'unsupported_grant_type',
        `grant_type no soportado: "${grantType}"`,
      );
    } catch (err) {
      handleOAuthJsonError(res, err);
    }
  });

  return router;
}

function handleOAuthJsonError(res: Response, err: unknown): void {
  res.setHeader('Cache-Control', 'no-store');
  if (err instanceof OAuthProtocolError) {
    res.status(err.statusCode).json({
      error: err.oauthError,
      error_description: err.message,
    });
    return;
  }

  console.error('[higgsfield-mcp] Error en OAuth:', err);
  res.status(500).json({
    error: 'server_error',
    error_description: 'Error interno en el servidor OAuth.',
  });
}

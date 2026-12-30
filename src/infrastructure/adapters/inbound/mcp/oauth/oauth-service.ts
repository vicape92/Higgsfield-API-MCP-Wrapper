import crypto from 'node:crypto';
import type { OAuthConfig } from '../../../../config/env.js';

export const OAUTH_DEFAULT_SCOPE = 'mcp:tools';

export type TokenEndpointAuthMethod =
  | 'none'
  | 'client_secret_post'
  | 'client_secret_basic';

export interface RegisteredClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: TokenEndpointAuthMethod;
  clientSecret?: string;
}

export interface DcrRequest {
  client_name?: string;
  redirect_uris?: unknown;
  token_endpoint_auth_method?: string;
  grant_types?: unknown;
  response_types?: unknown;
}

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  responseType: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scope: string;
  state?: string;
  resource?: string;
}

export interface ValidatedAuthorizeRequest {
  client: RegisteredClient;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  state?: string;
  resource: string;
}

interface StoredAuthCode {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  resource: string;
  expiresAt: number;
}

interface SignedTokenPayload {
  typ: 'access' | 'refresh';
  iss: string;
  aud: string;
  cid: string;
  scp: string;
  iat: number;
  exp: number;
  jti: string;
}

interface DcrPayload {
  v: 1;
  n: string;
  r: string[];
  m: TokenEndpointAuthMethod;
  iat: number;
}

export class OAuthProtocolError extends Error {
  constructor(
    public readonly oauthError: string,
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message);
    this.name = 'OAuthProtocolError';
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAllowedRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.hash) {
      return false;
    }
    if (parsed.protocol === 'https:') {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function normalizeResourceUri(raw: string): string {
  const parsed = new URL(raw);
  const path = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${path}`;
}

export class OAuthService {
  private readonly authCodes = new Map<string, StoredAuthCode>();
  private readonly dcrKey: Buffer;
  private readonly dcrSecretKey: Buffer;
  private readonly tokenKey: Buffer;
  private readonly csrfKey: Buffer;

  constructor(private readonly config: OAuthConfig) {
    this.dcrKey = this.deriveSubkey('mcp-oauth-dcr-client-id');
    this.dcrSecretKey = this.deriveSubkey('mcp-oauth-dcr-client-secret');
    this.tokenKey = this.deriveSubkey('mcp-oauth-tokens');
    this.csrfKey = this.deriveSubkey('mcp-oauth-csrf');
  }

  get issuerUrl(): string {
    return this.config.issuerUrl;
  }

  get resourceUrl(): string {
    return this.config.resourceUrl;
  }

  get protectedResourceMetadataUrl(): string {
    return `${this.config.issuerUrl}/.well-known/oauth-protected-resource`;
  }

  getProtectedResourceMetadata() {
    return {
      resource: this.config.resourceUrl,
      authorization_servers: [this.config.issuerUrl],
      bearer_methods_supported: ['header'],
      scopes_supported: [OAUTH_DEFAULT_SCOPE],
    };
  }

  getAuthorizationServerMetadata() {
    return {
      issuer: this.config.issuerUrl,
      authorization_endpoint: `${this.config.issuerUrl}/oauth/authorize`,
      token_endpoint: `${this.config.issuerUrl}/oauth/token`,
      registration_endpoint: `${this.config.issuerUrl}/oauth/register`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: [
        'none',
        'client_secret_post',
        'client_secret_basic',
      ],
      scopes_supported: [OAUTH_DEFAULT_SCOPE],
      authorization_response_iss_parameter_supported: true,
    };
  }

  registerDynamicClient(input: DcrRequest) {
    if (!Array.isArray(input.redirect_uris) || input.redirect_uris.length === 0) {
      throw new OAuthProtocolError(
        'invalid_redirect_uri',
        'redirect_uris debe ser un array no vacío.',
      );
    }

    if (input.redirect_uris.length > 10) {
      throw new OAuthProtocolError(
        'invalid_client_metadata',
        'Máximo 10 redirect_uris por cliente.',
      );
    }

    const redirectUris: string[] = [];
    for (const item of input.redirect_uris) {
      if (typeof item !== 'string' || !isAllowedRedirectUri(item)) {
        throw new OAuthProtocolError(
          'invalid_redirect_uri',
          `redirect_uri inválido o inseguro: ${String(item)}`,
        );
      }
      redirectUris.push(item);
    }

    const rawAuthMethod = input.token_endpoint_auth_method ?? 'none';
    if (
      rawAuthMethod !== 'none' &&
      rawAuthMethod !== 'client_secret_post' &&
      rawAuthMethod !== 'client_secret_basic'
    ) {
      throw new OAuthProtocolError(
        'invalid_client_metadata',
        `token_endpoint_auth_method no soportado: ${rawAuthMethod}`,
      );
    }

    const clientName =
      typeof input.client_name === 'string' && input.client_name.trim()
        ? input.client_name.trim().slice(0, 80)
        : 'MCP OAuth Client';

    const issuedAt = Math.floor(Date.now() / 1000);
    const payload: DcrPayload = {
      v: 1,
      n: clientName,
      r: redirectUris,
      m: rawAuthMethod,
      iat: issuedAt,
    };

    const clientId = `dcr_${this.signPayload(payload, this.dcrKey)}`;
    const clientSecret =
      rawAuthMethod === 'none'
        ? undefined
        : this.deriveDcrClientSecret(clientId);

    return {
      client_id: clientId,
      ...(clientSecret
        ? { client_secret: clientSecret, client_secret_expires_at: 0 }
        : {}),
      client_id_issued_at: issuedAt,
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: rawAuthMethod,
      scope: OAUTH_DEFAULT_SCOPE,
    };
  }

  resolveClient(clientId: string): RegisteredClient | null {
    if (!clientId) {
      return null;
    }

    if (
      this.config.staticClientId &&
      timingSafeStringEqual(clientId, this.config.staticClientId)
    ) {
      return {
        clientId: this.config.staticClientId,
        clientName: 'Pre-registered MCP Client',
        redirectUris: this.config.staticClientRedirectUris,
        tokenEndpointAuthMethod: this.config.staticClientSecret
          ? 'client_secret_post'
          : 'none',
        clientSecret: this.config.staticClientSecret,
      };
    }

    if (!clientId.startsWith('dcr_')) {
      return null;
    }

    const payload = this.verifyPayload<DcrPayload>(
      clientId.slice('dcr_'.length),
      this.dcrKey,
    );
    if (!payload || payload.v !== 1 || !Array.isArray(payload.r)) {
      return null;
    }

    return {
      clientId,
      clientName: payload.n,
      redirectUris: payload.r,
      tokenEndpointAuthMethod: payload.m,
      clientSecret:
        payload.m === 'none' ? undefined : this.deriveDcrClientSecret(clientId),
    };
  }

  validateAuthorizeRequest(req: AuthorizeRequest): ValidatedAuthorizeRequest {
    const client = this.resolveClient(req.clientId);
    if (!client) {
      throw new OAuthProtocolError(
        'invalid_client',
        'client_id desconocido o firma inválida.',
      );
    }

    if (!req.redirectUri || !client.redirectUris.includes(req.redirectUri)) {
      throw new OAuthProtocolError(
        'invalid_redirect_uri',
        'redirect_uri no coincide con los registrados para este cliente.',
      );
    }

    if (req.responseType !== 'code') {
      throw new OAuthProtocolError(
        'unsupported_response_type',
        'Solo se soporta response_type=code.',
      );
    }

    if (req.codeChallengeMethod !== 'S256') {
      throw new OAuthProtocolError(
        'invalid_request',
        'PKCE S256 es obligatorio (code_challenge_method=S256).',
      );
    }

    if (
      !req.codeChallenge ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(req.codeChallenge)
    ) {
      throw new OAuthProtocolError(
        'invalid_request',
        'code_challenge inválido para PKCE S256.',
      );
    }

    const resource = this.validateResourceParameter(req.resource);
    const scope = req.scope.trim() || OAUTH_DEFAULT_SCOPE;

    return {
      client,
      redirectUri: req.redirectUri,
      codeChallenge: req.codeChallenge,
      scope,
      state: req.state,
      resource,
    };
  }

  createConsentCsrfToken(validated: ValidatedAuthorizeRequest): string {
    const binding = {
      cid: validated.client.clientId,
      ru: validated.redirectUri,
      cc: validated.codeChallenge,
      scp: validated.scope,
      res: validated.resource,
      st: validated.state ?? '',
      exp: Math.floor(Date.now() / 1000) + 600,
    };
    return this.signPayload(binding, this.csrfKey);
  }

  verifyConsentCsrfToken(
    token: string,
    validated: ValidatedAuthorizeRequest,
  ): boolean {
    const parsed = this.verifyPayload<{
      cid: string;
      ru: string;
      cc: string;
      scp: string;
      res: string;
      st: string;
      exp: number;
    }>(token, this.csrfKey);

    if (!parsed || parsed.exp < Math.floor(Date.now() / 1000)) {
      return false;
    }

    return (
      parsed.cid === validated.client.clientId &&
      parsed.ru === validated.redirectUri &&
      parsed.cc === validated.codeChallenge &&
      parsed.scp === validated.scope &&
      parsed.res === validated.resource &&
      parsed.st === (validated.state ?? '')
    );
  }

  verifyOwnerPassword(password: string): boolean {
    if (!password) {
      return false;
    }
    return timingSafeStringEqual(password, this.config.loginPassword);
  }

  issueAuthorizationCode(validated: ValidatedAuthorizeRequest): string {
    this.pruneExpiredAuthCodes();
    const code = `hfc_${crypto.randomBytes(32).toString('base64url')}`;
    this.authCodes.set(code, {
      clientId: validated.client.clientId,
      redirectUri: validated.redirectUri,
      codeChallenge: validated.codeChallenge,
      scope: validated.scope,
      resource: validated.resource,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    return code;
  }

  exchangeAuthorizationCode(params: {
    code: string;
    clientId: string;
    clientSecret?: string;
    redirectUri: string;
    codeVerifier: string;
    resource?: string;
  }) {
    this.pruneExpiredAuthCodes();

    const stored = this.authCodes.get(params.code);
    // Un solo uso estricto: eliminar inmediatamente aunque falle la verificación
    this.authCodes.delete(params.code);

    if (!stored || stored.expiresAt < Date.now()) {
      throw new OAuthProtocolError(
        'invalid_grant',
        'Código de autorización inválido o caducado.',
      );
    }

    const client = this.authenticateClient(params.clientId, params.clientSecret);
    if (stored.clientId !== client.clientId) {
      throw new OAuthProtocolError(
        'invalid_grant',
        'El código no pertenece a este client_id.',
      );
    }

    if (stored.redirectUri !== params.redirectUri) {
      throw new OAuthProtocolError(
        'invalid_grant',
        'redirect_uri no coincide con la solicitud de autorización.',
      );
    }

    if (!params.codeVerifier || params.codeVerifier.length < 43) {
      throw new OAuthProtocolError(
        'invalid_grant',
        'code_verifier PKCE ausente o inválido.',
      );
    }

    const expectedChallenge = crypto
      .createHash('sha256')
      .update(params.codeVerifier, 'utf8')
      .digest('base64url');

    if (!timingSafeStringEqual(expectedChallenge, stored.codeChallenge)) {
      throw new OAuthProtocolError(
        'invalid_grant',
        'Verificación PKCE S256 fallida.',
      );
    }

    const resource = params.resource
      ? this.validateResourceParameter(params.resource)
      : stored.resource;

    if (resource !== stored.resource) {
      throw new OAuthProtocolError(
        'invalid_target',
        'El parámetro resource no coincide con el autorizado.',
      );
    }

    return this.mintTokenResponse(client.clientId, stored.scope, resource);
  }

  exchangeRefreshToken(params: {
    refreshToken: string;
    clientId: string;
    clientSecret?: string;
    resource?: string;
  }) {
    const client = this.authenticateClient(params.clientId, params.clientSecret);

    if (!params.refreshToken.startsWith('hfr_')) {
      throw new OAuthProtocolError(
        'invalid_grant',
        'refresh_token malformado.',
      );
    }

    const payload = this.verifyPayload<SignedTokenPayload>(
      params.refreshToken.slice('hfr_'.length),
      this.tokenKey,
    );

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !payload ||
      payload.typ !== 'refresh' ||
      payload.iss !== this.config.issuerUrl ||
      payload.exp <= nowSec ||
      payload.cid !== client.clientId
    ) {
      throw new OAuthProtocolError(
        'invalid_grant',
        'refresh_token inválido o caducado.',
      );
    }

    const resource = params.resource
      ? this.validateResourceParameter(params.resource)
      : payload.aud;

    if (resource !== payload.aud) {
      throw new OAuthProtocolError(
        'invalid_target',
        'El parámetro resource no coincide con el token original.',
      );
    }

    return this.mintTokenResponse(client.clientId, payload.scp, resource);
  }

  verifyAccessToken(token: string): { clientId: string; scope: string } | null {
    if (!token.startsWith('hfa_')) {
      return null;
    }

    const payload = this.verifyPayload<SignedTokenPayload>(
      token.slice('hfa_'.length),
      this.tokenKey,
    );

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !payload ||
      payload.typ !== 'access' ||
      payload.iss !== this.config.issuerUrl ||
      payload.exp <= nowSec ||
      payload.aud !== this.config.resourceUrl
    ) {
      return null;
    }

    return {
      clientId: payload.cid,
      scope: payload.scp,
    };
  }

  private authenticateClient(
    clientId: string,
    clientSecret?: string,
  ): RegisteredClient {
    const client = this.resolveClient(clientId);
    if (!client) {
      throw new OAuthProtocolError(
        'invalid_client',
        'client_id inválido o no registrado.',
        401,
      );
    }

    if (client.clientSecret) {
      if (!clientSecret || !timingSafeStringEqual(clientSecret, client.clientSecret)) {
        throw new OAuthProtocolError(
          'invalid_client',
          'client_secret inválido.',
          401,
        );
      }
    }

    return client;
  }

  private validateResourceParameter(raw?: string): string {
    if (!raw || !raw.trim()) {
      return this.config.resourceUrl;
    }

    let normalized: string;
    try {
      normalized = normalizeResourceUri(raw.trim());
    } catch {
      throw new OAuthProtocolError(
        'invalid_target',
        `Parámetro resource inválido: "${raw}"`,
      );
    }

    const allowedResources = new Set([
      normalizeResourceUri(this.config.resourceUrl),
      normalizeResourceUri(this.config.issuerUrl),
    ]);

    if (!allowedResources.has(normalized)) {
      throw new OAuthProtocolError(
        'invalid_target',
        `Parámetro resource no coincide con este servidor MCP (${this.config.resourceUrl}).`,
      );
    }

    return this.config.resourceUrl;
  }

  private mintTokenResponse(clientId: string, scope: string, resource: string) {
    const nowSec = Math.floor(Date.now() / 1000);

    const accessPayload: SignedTokenPayload = {
      typ: 'access',
      iss: this.config.issuerUrl,
      aud: resource,
      cid: clientId,
      scp: scope,
      iat: nowSec,
      exp: nowSec + this.config.accessTokenTtlSec,
      jti: crypto.randomBytes(12).toString('base64url'),
    };

    const refreshPayload: SignedTokenPayload = {
      typ: 'refresh',
      iss: this.config.issuerUrl,
      aud: resource,
      cid: clientId,
      scp: scope,
      iat: nowSec,
      exp: nowSec + this.config.refreshTokenTtlSec,
      jti: crypto.randomBytes(12).toString('base64url'),
    };

    return {
      access_token: `hfa_${this.signPayload(accessPayload, this.tokenKey)}`,
      token_type: 'Bearer',
      expires_in: this.config.accessTokenTtlSec,
      refresh_token: `hfr_${this.signPayload(refreshPayload, this.tokenKey)}`,
      scope,
    };
  }

  private deriveSubkey(purpose: string): Buffer {
    return crypto
      .createHmac('sha256', this.config.signingSecret)
      .update(purpose, 'utf8')
      .digest();
  }

  private deriveDcrClientSecret(clientId: string): string {
    return `hfs_${crypto
      .createHmac('sha256', this.dcrSecretKey)
      .update(clientId, 'utf8')
      .digest('base64url')}`;
  }

  private signPayload(payload: object, key: Buffer): string {
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', key)
      .update(body, 'utf8')
      .digest('base64url');
    return `${body}.${sig}`;
  }

  private verifyPayload<T>(signed: string, key: Buffer): T | null {
    const dotIdx = signed.indexOf('.');
    if (dotIdx <= 0 || dotIdx === signed.length - 1) {
      return null;
    }

    const body = signed.slice(0, dotIdx);
    const sig = signed.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', key)
      .update(body, 'utf8')
      .digest('base64url');

    if (!timingSafeStringEqual(sig, expectedSig)) {
      return null;
    }

    try {
      return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
    } catch {
      return null;
    }
  }

  private pruneExpiredAuthCodes(): void {
    const now = Date.now();
    for (const [code, entry] of this.authCodes.entries()) {
      if (entry.expiresAt <= now) {
        this.authCodes.delete(code);
      }
    }
  }
}

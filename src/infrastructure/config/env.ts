import { z } from 'zod';

const optionalNonEmpty = z
  .string()
  .optional()
  .transform((v) => {
    const trimmed = v?.trim();
    return trimmed ? trimmed : undefined;
  });

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  // Formato obligatorio de Higgsfield: "KEY_ID:KEY_SECRET"
  HIGGSFIELD_API_KEY: optionalNonEmpty,
  HF_API_KEY_ID: optionalNonEmpty,
  HF_API_KEY_SECRET: optionalNonEmpty,

  HIGGSFIELD_API_BASE_URL: z.string().url().default('https://api.higgsfield.ai'),
  HIGGSFIELD_DOCS_BASE_URL: z.string().url().default('https://docs.higgsfield.ai'),
  HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(30000),
  MAX_POLL_TIMEOUT_MS: z.coerce.number().int().min(5000).max(300000).default(120000),
  DOCS_CACHE_TTL_MS: z.coerce.number().int().min(0).max(86400000).default(3600000),

  // Seguridad del endpoint MCP expuesto por HTTPS
  MCP_AUTH_TOKEN: optionalNonEmpty,
  MCP_PUBLIC_URL: optionalNonEmpty,
  ALLOW_UNAUTHENTICATED_MCP: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  MCP_ALLOWED_HOSTS: optionalNonEmpty,

  // Configuración OAuth 2.1 (ChatGPT / clientes MCP remotos)
  OAUTH_LOGIN_PASSWORD: optionalNonEmpty,
  OAUTH_CLIENT_ID: optionalNonEmpty,
  OAUTH_CLIENT_SECRET: optionalNonEmpty,
  OAUTH_ALLOWED_REDIRECT_URIS: optionalNonEmpty,
  OAUTH_ACCESS_TOKEN_TTL_SEC: z.coerce
    .number()
    .int()
    .min(300)
    .max(2592000)
    .default(86400),
  OAUTH_REFRESH_TOKEN_TTL_SEC: z.coerce
    .number()
    .int()
    .min(3600)
    .max(31536000)
    .default(7776000),
});

export interface OAuthConfig {
  issuerUrl: string;
  resourceUrl: string;
  signingSecret: string;
  loginPassword: string;
  accessTokenTtlSec: number;
  refreshTokenTtlSec: number;
  staticClientId?: string;
  staticClientSecret?: string;
  staticClientRedirectUris: string[];
}

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  host: string;
  port: number;
  higgsfieldApiKey: string;
  higgsfieldApiBaseUrl: string;
  higgsfieldDocsBaseUrl: string;
  httpTimeoutMs: number;
  maxPollTimeoutMs: number;
  docsCacheTtlMs: number;
  mcpAuthToken?: string;
  allowUnauthenticatedMcp: boolean;
  allowedHosts?: string[];
  oauth?: OAuthConfig;
}

const DEFAULT_STATIC_REDIRECT_URIS = [
  'https://chatgpt.com/connector_platform_oauth_redirect',
  'https://platform.openai.com/apps-manage/oauth',
];

function inferPublicUrl(
  explicitPublicUrl: string | undefined,
  allowedHosts: string[] | undefined,
  port: number,
): string | undefined {
  if (explicitPublicUrl) {
    const parsed = new URL(explicitPublicUrl);
    return parsed.origin;
  }

  const publicHost = allowedHosts?.find(
    (h) => h !== 'localhost' && h !== '127.0.0.1' && h !== '::1',
  );
  if (publicHost) {
    return `https://${publicHost}`;
  }

  return `http://127.0.0.1:${port}`;
}

export function loadConfig(): AppConfig {
  const parsed = rawEnvSchema.parse(process.env);

  const combinedKey =
    parsed.HIGGSFIELD_API_KEY ||
    (parsed.HF_API_KEY_ID && parsed.HF_API_KEY_SECRET
      ? `${parsed.HF_API_KEY_ID}:${parsed.HF_API_KEY_SECRET}`
      : '');

  const [keyId, keySecret, ...extra] = combinedKey.split(':');
  if (!keyId || !keySecret || extra.length > 0) {
    throw new Error(
      'Configuración inválida: define HIGGSFIELD_API_KEY con formato "KEY_ID:KEY_SECRET" (o HF_API_KEY_ID y HF_API_KEY_SECRET).',
    );
  }

  if (parsed.MCP_AUTH_TOKEN && parsed.MCP_AUTH_TOKEN.length < 16) {
    throw new Error('Seguridad: MCP_AUTH_TOKEN debe tener al menos 16 caracteres.');
  }

  if (!parsed.MCP_AUTH_TOKEN && !parsed.ALLOW_UNAUTHENTICATED_MCP) {
    throw new Error(
      'Seguridad: define MCP_AUTH_TOKEN (mínimo 16 caracteres) o establece ALLOW_UNAUTHENTICATED_MCP=true solo para desarrollo local.',
    );
  }

  const allowedHosts = parsed.MCP_ALLOWED_HOSTS
    ? parsed.MCP_ALLOWED_HOSTS.split(',')
        .map((h) => h.trim())
        .filter(Boolean)
    : undefined;

  const staticClientRedirectUris = parsed.OAUTH_ALLOWED_REDIRECT_URIS
    ? parsed.OAUTH_ALLOWED_REDIRECT_URIS.split(',')
        .map((u) => u.trim())
        .filter(Boolean)
    : DEFAULT_STATIC_REDIRECT_URIS;

  let oauth: OAuthConfig | undefined;
  if (parsed.MCP_AUTH_TOKEN) {
    const issuerUrl = inferPublicUrl(parsed.MCP_PUBLIC_URL, allowedHosts, parsed.PORT)!;
    oauth = {
      issuerUrl,
      resourceUrl: `${issuerUrl}/mcp`,
      signingSecret: parsed.MCP_AUTH_TOKEN,
      loginPassword: parsed.OAUTH_LOGIN_PASSWORD ?? parsed.MCP_AUTH_TOKEN,
      accessTokenTtlSec: parsed.OAUTH_ACCESS_TOKEN_TTL_SEC,
      refreshTokenTtlSec: parsed.OAUTH_REFRESH_TOKEN_TTL_SEC,
      staticClientId: parsed.OAUTH_CLIENT_ID,
      staticClientSecret: parsed.OAUTH_CLIENT_SECRET,
      staticClientRedirectUris,
    };
  }

  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    higgsfieldApiKey: `${keyId}:${keySecret}`,
    higgsfieldApiBaseUrl: parsed.HIGGSFIELD_API_BASE_URL.replace(/\/+$/, ''),
    higgsfieldDocsBaseUrl: parsed.HIGGSFIELD_DOCS_BASE_URL.replace(/\/+$/, ''),
    httpTimeoutMs: parsed.HTTP_TIMEOUT_MS,
    maxPollTimeoutMs: parsed.MAX_POLL_TIMEOUT_MS,
    docsCacheTtlMs: parsed.DOCS_CACHE_TTL_MS,
    mcpAuthToken: parsed.MCP_AUTH_TOKEN,
    allowUnauthenticatedMcp: parsed.ALLOW_UNAUTHENTICATED_MCP,
    allowedHosts,
    oauth,
  };
}

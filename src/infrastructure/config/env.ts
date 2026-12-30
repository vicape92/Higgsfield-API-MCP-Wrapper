import { z } from 'zod';

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  // Formato obligatorio de Higgsfield: "KEY_ID:KEY_SECRET"
  HIGGSFIELD_API_KEY: z.string().optional(),
  HF_API_KEY_ID: z.string().optional(),
  HF_API_KEY_SECRET: z.string().optional(),

  HIGGSFIELD_API_BASE_URL: z.string().url().default('https://api.higgsfield.ai'),
  HIGGSFIELD_DOCS_BASE_URL: z.string().url().default('https://docs.higgsfield.ai'),
  HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(30000),
  MAX_POLL_TIMEOUT_MS: z.coerce.number().int().min(5000).max(300000).default(120000),

  // Seguridad del endpoint MCP expuesto por HTTPS
  MCP_AUTH_TOKEN: z.string().min(16).optional(),
  ALLOW_UNAUTHENTICATED_MCP: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  MCP_ALLOWED_HOSTS: z.string().optional(),
});

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  host: string;
  port: number;
  higgsfieldApiKey: string;
  higgsfieldApiBaseUrl: string;
  higgsfieldDocsBaseUrl: string;
  httpTimeoutMs: number;
  maxPollTimeoutMs: number;
  mcpAuthToken?: string;
  allowUnauthenticatedMcp: boolean;
  allowedHosts?: string[];
}

export function loadConfig(): AppConfig {
  const parsed = rawEnvSchema.parse(process.env);

  const combinedKey =
    parsed.HIGGSFIELD_API_KEY?.trim() ||
    (parsed.HF_API_KEY_ID && parsed.HF_API_KEY_SECRET
      ? `${parsed.HF_API_KEY_ID.trim()}:${parsed.HF_API_KEY_SECRET.trim()}`
      : '');

  const [keyId, keySecret, ...extra] = combinedKey.split(':');
  if (!keyId || !keySecret || extra.length > 0) {
    throw new Error(
      'Configuración inválida: define HIGGSFIELD_API_KEY con formato "KEY_ID:KEY_SECRET" (o HF_API_KEY_ID y HF_API_KEY_SECRET).',
    );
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

  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    higgsfieldApiKey: `${keyId}:${keySecret}`,
    higgsfieldApiBaseUrl: parsed.HIGGSFIELD_API_BASE_URL.replace(/\/+$/, ''),
    higgsfieldDocsBaseUrl: parsed.HIGGSFIELD_DOCS_BASE_URL.replace(/\/+$/, ''),
    httpTimeoutMs: parsed.HTTP_TIMEOUT_MS,
    maxPollTimeoutMs: parsed.MAX_POLL_TIMEOUT_MS,
    mcpAuthToken: parsed.MCP_AUTH_TOKEN,
    allowUnauthenticatedMcp: parsed.ALLOW_UNAUTHENTICATED_MCP,
    allowedHosts,
  };
}

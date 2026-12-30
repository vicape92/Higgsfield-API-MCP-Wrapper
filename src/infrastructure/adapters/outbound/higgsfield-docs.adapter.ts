import type {
  DocPage,
  ModelCatalog,
  ModelModality,
  ModelSummary,
} from '../../../domain/entities/docs.js';
import {
  HiggsfieldApiError,
  ValidationError,
} from '../../../domain/errors/domain-errors.js';
import type {
  DocsCatalogPort,
  DocsFetchOptions,
} from '../../../domain/ports/docs-catalog.port.js';

interface CacheEntry {
  content: string;
  truncated: boolean;
  expiresAt: number;
}

const MAX_CONTENT_CHARS = 60_000;
const MAX_CACHE_ENTRIES = 200;

export function parseModelsFromLlmsTxt(markdown: string): ModelSummary[] {
  const models: ModelSummary[] = [];
  let currentModality: ModelModality | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (line.startsWith('## ')) {
      const heading = line.slice(3).trim().toLowerCase();
      if (heading.includes('image model')) {
        currentModality = 'image';
      } else if (heading.includes('video model')) {
        currentModality = 'video';
      } else if (heading.includes('audio model') || heading.includes('model')) {
        currentModality = heading.includes('discovery') ? null : 'other';
      } else {
        currentModality = null;
      }
      continue;
    }

    if (!currentModality || !line.startsWith('- [')) {
      continue;
    }

    const match = /^-\s+\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)\s*(.*)$/.exec(line);
    if (!match) {
      continue;
    }

    const name = (match[1] ?? '').trim();
    const docUrl = (match[2] ?? '').trim();
    const description = (match[3] ?? '').replace(/^[:\-–—]\s*/, '').trim();

    if (!name || !docUrl) {
      continue;
    }

    models.push({
      name,
      modality: currentModality,
      description,
      docUrl,
      isPreview: /preview/i.test(name) || /preview/i.test(docUrl),
    });
  }

  return models;
}

export class HiggsfieldDocsAdapter implements DocsCatalogPort {
  private readonly allowedOrigin: string;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    docsBaseUrl: string,
    private readonly timeoutMs: number,
    private readonly cacheTtlMs = 3_600_000,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.allowedOrigin = new URL(docsBaseUrl).origin;
  }

  async fetchDoc(
    pathOrUrl = '/docs/llms.txt',
    options: DocsFetchOptions = {},
  ): Promise<DocPage> {
    const target = this.resolveAllowedUrl(pathOrUrl);
    return this.fetchWithCache(target.toString(), Boolean(options.bypassCache));
  }

  async searchDocs(
    query: string,
    options: DocsFetchOptions = {},
  ): Promise<DocPage> {
    const target = new URL('/docs/.well-known/search', this.allowedOrigin);
    target.searchParams.set('q', query);
    return this.fetchWithCache(target.toString(), Boolean(options.bypassCache));
  }

  async listDocumentedModels(
    options: DocsFetchOptions = {},
  ): Promise<ModelCatalog> {
    const indexDoc = await this.fetchDoc('/docs/llms.txt', options);
    const models = parseModelsFromLlmsTxt(indexDoc.content);

    return {
      sourceUrl: indexDoc.url,
      fetchedAt: new Date().toISOString(),
      note:
        'Índice extraído de /docs/llms.txt. Puede no incluir todos los modelos disponibles en console.higgsfield.ai. Usa higgsfield_search_docs para buscar modelos/workflows adicionales y abre siempre el .md de cada workflow con higgsfield_get_docs antes de invocar higgsfield_submit_generation.',
      models,
    };
  }

  private resolveAllowedUrl(pathOrUrl: string): URL {
    const trimmed = pathOrUrl.trim();
    if (!trimmed) {
      return new URL('/docs/llms.txt', this.allowedOrigin);
    }

    let target: URL;
    try {
      target = /^https?:\/\//i.test(trimmed)
        ? new URL(trimmed)
        : new URL(trimmed.startsWith('/') ? trimmed : `/${trimmed}`, this.allowedOrigin);
    } catch {
      throw new ValidationError(`Ruta o URL de documentación inválida: "${pathOrUrl}"`);
    }

    if (target.origin !== this.allowedOrigin) {
      throw new ValidationError(
        `Ruta de documentación fuera del origen permitido (${this.allowedOrigin}): "${pathOrUrl}"`,
      );
    }

    return target;
  }

  private async fetchWithCache(url: string, bypassCache: boolean): Promise<DocPage> {
    const now = Date.now();
    if (!bypassCache && this.cacheTtlMs > 0) {
      const hit = this.cache.get(url);
      if (hit && hit.expiresAt > now) {
        return {
          url,
          content: hit.content,
          truncated: hit.truncated,
          cached: true,
        };
      }
    }

    const response = await this.fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'text/markdown, text/plain;q=0.9, application/json;q=0.8, */*;q=0.1',
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new HiggsfieldApiError(
        `No se pudo obtener la documentación (${response.status}) en ${url}`,
        response.status,
      );
    }

    const raw = await response.text();
    const truncated = raw.length > MAX_CONTENT_CHARS;
    const content = truncated
      ? `${raw.slice(0, MAX_CONTENT_CHARS)}\n\n[...truncado a ${MAX_CONTENT_CHARS} caracteres]`
      : raw;

    if (this.cacheTtlMs > 0) {
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey) {
          this.cache.delete(oldestKey);
        }
      }
      this.cache.set(url, {
        content,
        truncated,
        expiresAt: now + this.cacheTtlMs,
      });
    }

    return { url, content, truncated, cached: false };
  }
}

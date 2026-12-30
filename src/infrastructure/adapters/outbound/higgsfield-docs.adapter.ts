import {
  HiggsfieldApiError,
  ValidationError,
} from '../../../domain/errors/domain-errors.js';
import type { DocsCatalogPort } from '../../../domain/ports/docs-catalog.port.js';

export class HiggsfieldDocsAdapter implements DocsCatalogPort {
  private readonly allowedOrigin: string;

  constructor(
    docsBaseUrl: string,
    private readonly timeoutMs: number,
  ) {
    this.allowedOrigin = new URL(docsBaseUrl).origin;
  }

  async fetchDoc(path = '/docs/llms.txt'): Promise<{ url: string; content: string }> {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const target = new URL(cleanPath, this.allowedOrigin);

    if (target.origin !== this.allowedOrigin) {
      throw new ValidationError('Ruta de documentación fuera del dominio permitido.');
    }

    const response = await fetch(target.toString(), {
      method: 'GET',
      headers: { Accept: 'text/plain, text/markdown;q=0.9, */*;q=0.1' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new HiggsfieldApiError(
        `No se pudo obtener la documentación (${response.status}) en ${target.toString()}`,
        response.status,
      );
    }

    const content = await response.text();
    const truncated =
      content.length > 60_000
        ? `${content.slice(0, 60_000)}\n\n[...truncado a 60.000 caracteres]`
        : content;

    return { url: target.toString(), content: truncated };
  }
}

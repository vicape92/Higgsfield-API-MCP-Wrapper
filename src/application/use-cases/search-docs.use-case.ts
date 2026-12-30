import type { DocPage } from '../../domain/entities/docs.js';
import { ValidationError } from '../../domain/errors/domain-errors.js';
import type { DocsCatalogPort } from '../../domain/ports/docs-catalog.port.js';

export class SearchDocsUseCase {
  constructor(private readonly docsCatalog: DocsCatalogPort) {}

  async execute(query: string, bypassCache = false): Promise<DocPage> {
    const trimmed = query.trim();
    if (trimmed.length < 2 || trimmed.length > 300) {
      throw new ValidationError(
        'La búsqueda debe tener entre 2 y 300 caracteres.',
      );
    }

    return this.docsCatalog.searchDocs(trimmed, { bypassCache });
  }
}

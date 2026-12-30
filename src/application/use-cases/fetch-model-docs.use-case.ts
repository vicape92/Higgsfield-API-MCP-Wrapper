import type { DocPage } from '../../domain/entities/docs.js';
import type { DocsCatalogPort } from '../../domain/ports/docs-catalog.port.js';

export class FetchModelDocsUseCase {
  constructor(private readonly docsCatalog: DocsCatalogPort) {}

  async execute(pathOrUrl?: string, bypassCache = false): Promise<DocPage> {
    return this.docsCatalog.fetchDoc(pathOrUrl, { bypassCache });
  }
}

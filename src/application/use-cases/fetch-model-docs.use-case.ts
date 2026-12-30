import type { DocsCatalogPort } from '../../domain/ports/docs-catalog.port.js';

export class FetchModelDocsUseCase {
  constructor(private readonly docsCatalog: DocsCatalogPort) {}

  async execute(path?: string): Promise<{ url: string; content: string }> {
    return this.docsCatalog.fetchDoc(path);
  }
}

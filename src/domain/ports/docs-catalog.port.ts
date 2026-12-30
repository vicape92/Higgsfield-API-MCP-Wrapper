import type { DocPage, ModelCatalog } from '../entities/docs.js';

export interface DocsFetchOptions {
  bypassCache?: boolean;
}

export interface DocsCatalogPort {
  fetchDoc(pathOrUrl?: string, options?: DocsFetchOptions): Promise<DocPage>;
  searchDocs(query: string, options?: DocsFetchOptions): Promise<DocPage>;
  listDocumentedModels(options?: DocsFetchOptions): Promise<ModelCatalog>;
}

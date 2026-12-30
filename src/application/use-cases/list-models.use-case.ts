import type { ModelCatalog, ModelModality } from '../../domain/entities/docs.js';
import type { DocsCatalogPort } from '../../domain/ports/docs-catalog.port.js';

export interface ListModelsQuery {
  modality?: ModelModality | 'all';
  query?: string;
  refresh?: boolean;
}

export class ListModelsUseCase {
  constructor(private readonly docsCatalog: DocsCatalogPort) {}

  async execute(params: ListModelsQuery = {}): Promise<ModelCatalog> {
    const catalog = await this.docsCatalog.listDocumentedModels({
      bypassCache: Boolean(params.refresh),
    });

    const modality = params.modality ?? 'all';
    const q = params.query?.trim().toLowerCase();

    const filtered = catalog.models.filter((model) => {
      if (modality !== 'all' && model.modality !== modality) {
        return false;
      }
      if (q) {
        const haystack = `${model.name} ${model.description} ${model.docUrl}`.toLowerCase();
        return haystack.includes(q);
      }
      return true;
    });

    return {
      ...catalog,
      models: filtered,
    };
  }
}

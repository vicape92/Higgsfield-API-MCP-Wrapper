export type ModelModality = 'image' | 'video' | 'other';

export interface ModelSummary {
  name: string;
  modality: ModelModality;
  description: string;
  docUrl: string;
  isPreview: boolean;
}

export interface ModelCatalog {
  sourceUrl: string;
  fetchedAt: string;
  note: string;
  models: ModelSummary[];
}

export interface DocPage {
  url: string;
  content: string;
  truncated: boolean;
  cached: boolean;
}

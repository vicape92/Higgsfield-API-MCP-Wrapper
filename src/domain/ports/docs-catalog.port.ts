export interface DocsCatalogPort {
  fetchDoc(path?: string): Promise<{ url: string; content: string }>;
}

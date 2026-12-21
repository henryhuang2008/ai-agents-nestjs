export interface SourcePage {
  page?: number;
  text: string;
}

export interface SourceDocument {
  externalId: string;
  title: string;
  sourceUrl?: string;
  pages: SourcePage[];
}

export interface SourceBatch {
  documents: SourceDocument[];
  cursor: string | null;
  complete: boolean;
}

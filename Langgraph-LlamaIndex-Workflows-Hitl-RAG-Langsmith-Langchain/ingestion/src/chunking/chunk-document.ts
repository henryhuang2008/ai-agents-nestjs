import { SourceDocument } from "../loaders/source-loader";

export interface TextChunk {
  ordinal: number;
  page?: number;
  text: string;
}

export function chunkDocument(
  document: SourceDocument,
  size = 1_200,
  overlap = 200,
): TextChunk[] {
  if (size <= 0 || overlap < 0 || overlap >= size) {
    throw new Error("Chunk size and overlap are invalid");
  }
  const chunks: TextChunk[] = [];
  for (const page of document.pages) {
    const text = page.text.trim();
    for (let start = 0; start < text.length; start += size - overlap) {
      const part = text.slice(start, start + size);
      if (part) {
        chunks.push({ ordinal: chunks.length, page: page.page, text: part });
      }
      if (start + size >= text.length) {
        break;
      }
    }
  }
  return chunks;
}

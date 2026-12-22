import { Injectable } from "@nestjs/common";
import { readFile, stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import { PDFParse } from "pdf-parse";
import { SourceDocument } from "./source-loader";

@Injectable()
export class FileLoader {
  async load(filePath: string, externalId?: string): Promise<SourceDocument> {
    const absolutePath = resolve(filePath);
    const extension = extname(absolutePath).toLowerCase();
    if (![".md", ".txt", ".pdf"].includes(extension)) {
      throw new Error("Only Markdown, text and PDF documents are supported");
    }
    const file = await stat(absolutePath);
    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      throw new Error("Document must be between 1 byte and 10 MiB");
    }
    const bytes = await readFile(absolutePath);
    let pages: SourceDocument["pages"];
    if (extension === ".pdf") {
      const parser = new PDFParse({ data: new Uint8Array(bytes) });
      try {
        const result = await parser.getText();
        pages = result.pages.map((page) => ({ page: page.num, text: page.text }));
      } finally {
        await parser.destroy();
      }
    } else {
      pages = [{ text: bytes.toString("utf8") }];
    }
    if (!pages.some((page) => page.text.trim())) {
      throw new Error("Document contains no extractable text");
    }
    return {
      externalId: externalId ?? absolutePath,
      title: basename(externalId ?? absolutePath),
      pages,
    };
  }
}

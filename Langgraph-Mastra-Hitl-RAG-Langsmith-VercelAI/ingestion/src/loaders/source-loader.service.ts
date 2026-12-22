import { Injectable } from "@nestjs/common";
import { type IngestionJobPayload } from "@copilot/shared";
import { CisaLoader } from "./cisa.loader";
import { FileLoader } from "./file.loader";
import { NvdLoader } from "./nvd.loader";
import { SourceBatch } from "./source-loader";

@Injectable()
export class SourceLoaderService {
  constructor(
    private readonly nvd: NvdLoader,
    private readonly cisa: CisaLoader,
    private readonly file: FileLoader,
  ) {}

  async load(payload: IngestionJobPayload, cursor: string | null): Promise<SourceBatch> {
    switch (payload.source) {
      case "nvd":
        return this.nvd.load(cursor, payload.limit);
      case "cisa-kev":
        return this.cisa.load(cursor, payload.limit);
      case "file":
        return {
          documents: [await this.file.load(payload.filePath, payload.externalId)],
          cursor,
          complete: true,
        };
    }
  }
}

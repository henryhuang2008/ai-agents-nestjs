import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import { PrismaService } from "../database/prisma.service";
import { IngestionJobsService } from "../ingestion-jobs/ingestion-jobs.service";
import { UploadDocumentDto } from "./dto/upload-document.dto";

@Injectable()
export class DocumentsService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly jobs: IngestionJobsService,
  ) {}

  async upload(dto: UploadDocumentDto): Promise<{ jobId: string }> {
    if (dto.filename !== basename(dto.filename)) {
      throw new BadRequestException("Filename must not contain a path");
    }
    const extension = extname(dto.filename).toLowerCase();
    if (![".md", ".txt", ".pdf"].includes(extension)) {
      throw new BadRequestException("Only Markdown, text and PDF documents are supported");
    }
    const content = Buffer.from(dto.contentBase64, "base64");
    if (content.length === 0 || content.length > 10 * 1024 * 1024) {
      throw new BadRequestException("Document must be between 1 byte and 10 MiB");
    }
    const directory = resolve(this.config.get<string>("DOCUMENT_STORAGE_DIR") ?? "../storage/uploads");
    await mkdir(directory, { recursive: true });
    const filePath = resolve(directory, `${randomUUID()}${extension}`);
    await writeFile(filePath, content, { flag: "wx" });
    try {
      const job = await this.jobs.enqueue({
        source: "file",
        filePath,
        externalId: dto.filename,
        limit: 20,
      });
      return { jobId: job.id };
    } catch (error) {
      await unlink(filePath);
      throw error;
    }
  }

  async list() {
    const documents = await this.prisma.document.findMany({
      select: {
        id: true,
        title: true,
        sourceUrl: true,
        source: { select: { name: true } },
        versions: {
          where: { status: "ACTIVE" },
          select: {
            version: true,
            _count: { select: { chunks: true } },
          },
          take: 1,
        },
      },
      orderBy: { updatedAt: "desc" },
    });
    return documents.flatMap((document) => {
      const active = document.versions[0];
      return active ? [{
        id: document.id,
        title: document.title,
        source: document.source.name,
        sourceUrl: document.sourceUrl,
        version: active.version,
        chunkCount: active._count.chunks,
      }] : [];
    });
  }
}

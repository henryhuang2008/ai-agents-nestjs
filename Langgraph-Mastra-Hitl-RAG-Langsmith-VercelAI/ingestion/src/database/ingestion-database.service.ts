import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createPrismaClient } from "@copilot/shared";

@Injectable()
export class IngestionDatabaseService implements OnModuleDestroy {
  readonly client;

  constructor(config: ConfigService) {
    this.client = createPrismaClient(config.getOrThrow<string>("DATABASE_URL"));
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}

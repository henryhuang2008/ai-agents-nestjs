import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

@Injectable()
export class GraphCheckpointService implements OnModuleInit, OnModuleDestroy {
  readonly saver: PostgresSaver;

  constructor(config: ConfigService) {
    this.saver = PostgresSaver.fromConnString(config.getOrThrow<string>("DATABASE_URL"));
  }

  async onModuleInit(): Promise<void> {
    await this.saver.setup();
  }

  async onModuleDestroy(): Promise<void> {
    await this.saver.end();
  }
}

import { Global, Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { INGESTION_QUEUE_NAME } from "@copilot/shared";

@Global()
@Module({
  imports: [BullModule.registerQueue({ name: INGESTION_QUEUE_NAME })],
  exports: [BullModule],
})
export class QueueModule {}

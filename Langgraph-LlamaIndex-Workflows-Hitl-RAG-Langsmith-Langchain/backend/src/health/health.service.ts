import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { checkInfrastructure } from "@copilot/shared";

@Injectable()
export class HealthService {
  constructor(private readonly config: ConfigService) {}

  async check(): Promise<void> {
    try {
      await checkInfrastructure(
        this.config.getOrThrow<string>("DATABASE_URL"),
        this.config.getOrThrow<string>("REDIS_URL"),
      );
    } catch {
      throw new ServiceUnavailableException("Database or Redis is unavailable");
    }
  }
}

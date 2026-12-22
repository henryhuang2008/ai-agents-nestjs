import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from "@nestjs/swagger";
import { HealthService } from "./health.service";

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({ summary: "Check database and Redis readiness" })
  @ApiOkResponse({ description: "API dependencies are ready" })
  @ApiServiceUnavailableResponse({ description: "A dependency is unavailable" })
  async check(): Promise<{ status: "ok" }> {
    await this.health.check();
    return { status: "ok" };
  }
}

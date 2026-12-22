import { Global, Module } from "@nestjs/common";
import { BackendTelemetryService } from "./backend-telemetry.service";

@Global()
@Module({ providers: [BackendTelemetryService], exports: [BackendTelemetryService] })
export class ObservabilityModule {}

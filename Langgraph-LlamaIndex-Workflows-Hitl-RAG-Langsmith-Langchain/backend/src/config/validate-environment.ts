import { validateInfrastructureEnvironment } from "@copilot/shared";
import { z } from "zod";

export function validateBackendEnvironment(config: Record<string, unknown>): Record<string, unknown> {
  const infrastructure = validateInfrastructureEnvironment(config);
  const jwtSecret = z.string().min(32).parse(infrastructure.JWT_SECRET);
  return { ...infrastructure, JWT_SECRET: jwtSecret };
}

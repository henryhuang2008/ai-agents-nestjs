import { z } from 'zod';

const environmentSchema = z.object({
  HOST: z.enum(['127.0.0.1', 'localhost']).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  MCP_SERVER_URL: z.url().optional(),
  DEEPSEEK_API_KEY: z.string().optional(),
  DEEPSEEK_MODEL: z.string().trim().min(1).default('deepseek-v4-pro'),
});

export type Environment = z.infer<typeof environmentSchema>;

export function validateEnvironment(
  values: Record<string, unknown>,
): Environment {
  return environmentSchema.parse(values);
}

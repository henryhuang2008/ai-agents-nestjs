import { z } from 'zod';

const environmentSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(
      z.array(
        z.string().refine((origin) => {
          const url = URL.parse(origin);
          return (
            (url?.protocol === 'http:' || url?.protocol === 'https:') &&
            !url.hostname.includes('*') &&
            url.origin === origin
          );
        }, 'Use an exact HTTP or HTTPS origin without a trailing slash'),
      ),
    ),
  DATABASE_URL: z
    .url()
    .refine(
      (value) => /^postgres(?:ql)?:\/\//.test(value),
      'Must be a PostgreSQL connection URL',
    ),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z
    .string()
    .regex(/^[1-9]\d*[smhd]$/)
    .default('15m'),
  DEEPSEEK_API_KEY: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().trim().min(1).optional(),
  ),
  DEEPSEEK_MODEL: z.string().trim().min(1).default('deepseek-flash'),
  HTTP_TIMEOUT_MS: z.coerce.number().int().min(100).max(120000).default(10000),
  HTTP_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  TOOL_MAX_ITERATIONS: z.coerce.number().int().min(1).max(20).default(8),
});

export type Environment = z.infer<typeof environmentSchema>;

export function validateEnvironment(
  config: Record<string, unknown>,
): Environment {
  const result = environmentSchema.safeParse(config);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid application configuration:\n${issues}`);
  }

  return result.data;
}

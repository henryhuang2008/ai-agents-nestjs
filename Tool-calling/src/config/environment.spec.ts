import { validateEnvironment } from './environment';

describe('validateEnvironment', () => {
  const validConfig = {
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    JWT_SECRET: 'a-test-only-secret-at-least-32-characters',
  };

  it('parses defaults and numeric settings', () => {
    const config = validateEnvironment({
      ...validConfig,
      PORT: '4000',
      HTTP_MAX_RETRIES: '3',
    });

    expect(config.PORT).toBe(4000);
    expect(config.HTTP_MAX_RETRIES).toBe(3);
    expect(config.DEEPSEEK_MODEL).toBe('deepseek-flash');
    expect(config.TOOL_MAX_ITERATIONS).toBe(8);
  });

  it('accepts an empty DeepSeek credential until the integration stage', () => {
    const config = validateEnvironment({
      ...validConfig,
      DEEPSEEK_API_KEY: '',
    });

    expect(config.DEEPSEEK_API_KEY).toBeUndefined();
  });

  it.each([
    { DATABASE_URL: 'https://example.com' },
    { DATABASE_URL: 'invalid' },
    { JWT_SECRET: 'short' },
    { PORT: 'invalid' },
    { TOOL_MAX_ITERATIONS: '0' },
  ])('rejects invalid environment values', (overrides) => {
    expect(() => validateEnvironment({ ...validConfig, ...overrides })).toThrow(
      'Invalid application configuration',
    );
  });
});

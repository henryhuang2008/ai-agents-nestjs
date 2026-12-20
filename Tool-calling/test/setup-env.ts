import { config } from 'dotenv';

config({ quiet: true });

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  const url = new URL(testDatabaseUrl);
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.pathname !== '/travel_companion_test'
  ) {
    throw new Error(
      'TEST_DATABASE_URL must point to the dedicated local travel_companion_test database',
    );
  }
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  testDatabaseUrl ?? 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-only-secret-at-least-32-characters';
process.env.DEEPSEEK_API_KEY = '';

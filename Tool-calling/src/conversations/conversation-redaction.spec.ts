import { redactJsonObject, redactText } from './conversation-redaction';

describe('Conversation redaction', () => {
  it('redacts structured credentials and provider internals while preserving domain fields', () => {
    const result = redactJsonObject({
      tripId: 'trip-1',
      nested: { passwordHash: 'private', api_key: 'private', amount: '15.00' },
      rawResponse: { internal: 'private' },
      DEEPSEEK_API_KEY: 'private',
      DATABASE_URL: 'private',
      headers: { Authorization: 'Bearer private' },
      observations: [{ accessToken: 'private', date: '2026-12-19' }],
    });
    expect(result).toEqual({
      tripId: 'trip-1',
      nested: {
        passwordHash: '[REDACTED]',
        api_key: '[REDACTED]',
        amount: '15.00',
      },
      rawResponse: '[REDACTED]',
      DEEPSEEK_API_KEY: '[REDACTED]',
      DATABASE_URL: '[REDACTED]',
      headers: '[REDACTED]',
      observations: [{ accessToken: '[REDACTED]', date: '2026-12-19' }],
    });
  });

  it('redacts recognizable credentials from message text', () => {
    const value =
      'Bearer secret-token; eyJhbGciOiJIUzI1NiJ9.payload.signature; sk-12345678901234567890';
    expect(redactText(value)).toBe('Bearer [REDACTED]; [REDACTED]; [REDACTED]');
  });
});

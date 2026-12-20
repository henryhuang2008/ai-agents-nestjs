import { Prisma } from '../../generated/prisma/client';

const sensitiveKeys = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'apikey',
  'xapikey',
  'secret',
  'clientsecret',
  'databaseurl',
  'connectionstring',
  'privatekey',
  'credential',
  'credentials',
  'cookie',
  'setcookie',
  'headers',
  'requestconfig',
  'reasoningcontent',
  'rawresponse',
  'providermetadata',
]);

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (
    sensitiveKeys.has(normalized) ||
    /(?:password(?:hash)?|apikey|accesstoken|refreshtoken|jwtsecret|clientsecret)$/.test(
      normalized,
    )
  );
}

export function redactText(value: string): string {
  return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(
      /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
      '[REDACTED]',
    )
    .replace(/\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/g, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]');
}

export function redactJson(value: Prisma.JsonValue): Prisma.JsonValue {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map(redactJson);
  if (value !== null && typeof value === 'object')
    return redactJsonObject(value);
  return value;
}

export function redactJsonObject(value: Prisma.JsonObject): Prisma.JsonObject {
  const entries = Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return Object.fromEntries(
    entries.map(([key, item]) => [
      key,
      isSensitiveKey(key) ? '[REDACTED]' : redactJson(item ?? null),
    ]),
  );
}

import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client';

export function operationKey(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    value.trim().length > 128
  ) {
    throw new BadRequestException(
      'A nonempty Idempotency-Key of at most 128 characters is required',
    );
  }
  return value.trim();
}

export function requestHash(input: Record<string, string>): string {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

export function verifyRetry<T extends { requestHash: string }>(
  record: T,
  hash: string,
): T {
  if (record.requestHash !== hash) {
    throw new ConflictException(
      'Idempotency-Key was already used with different input',
    );
  }
  return record;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

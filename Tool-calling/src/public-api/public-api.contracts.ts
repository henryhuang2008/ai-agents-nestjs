import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export interface SourceMetadata {
  provider: 'Open-Meteo' | 'Nager.Date' | 'Frankfurter' | 'Local calculation';
  url: string | null;
  retrievedAt: string;
}

export const dateRangeFields = {
  startDate: z.iso.date(),
  endDate: z.iso.date(),
};

export function validateInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new BadRequestException(
      result.error.issues.map(
        (issue) => `${issue.path.join('.')}: ${issue.message}`,
      ),
    );
  }

  return result.data;
}

export function parseProviderResponse<T>(
  schema: z.ZodType<T>,
  input: unknown,
  provider: SourceMetadata['provider'],
): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new BadGatewayException(`${provider} returned an invalid response`);
  }

  return result.data;
}

export function requestedCalendarDays(
  startDate: string,
  endDate: string,
): number {
  return (Date.parse(endDate) - Date.parse(startDate)) / 86400000 + 1;
}

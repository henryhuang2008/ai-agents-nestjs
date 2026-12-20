import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { isISO31661Alpha2 } from 'class-validator';
import { z } from 'zod';
import { Prisma } from '@generated-prisma/client';
import { currencyMinorUnits, isSupportedCurrency } from './currency';

export const MONEY_PATTERN = /^\d{1,15}(?:\.\d{1,4})?$/;
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const Decimal: typeof Prisma.Decimal = Prisma.Decimal.clone({
  precision: 50,
  rounding: Prisma.Decimal.ROUND_HALF_UP,
});

const moneyLimit = new Decimal('1000000000000000');
const rateLimit = new Decimal('1000000000000');

export function normalizeCurrency(value: string): string {
  const code = value.trim().toUpperCase();
  if (!isSupportedCurrency(code)) {
    throw new BadRequestException('Unsupported ISO currency code');
  }
  return code;
}

export function normalizeCountryCode(value: string): string {
  const code = value.trim().toUpperCase();
  if (!isISO31661Alpha2(code)) {
    throw new BadRequestException('Invalid ISO country code');
  }
  return code;
}

export function normalizeText(
  value: string,
  maxLength: number,
  field: string,
): string {
  const normalized = value.trim();
  if (!normalized || Array.from(normalized).length > maxLength) {
    throw new BadRequestException(
      `${field} must contain between 1 and ${maxLength} characters`,
    );
  }
  return normalized;
}

export function parsePositiveMoney(
  value: string,
  currency: string,
): Prisma.Decimal {
  if (typeof value !== 'string' || !MONEY_PATTERN.test(value)) {
    throw new BadRequestException('Money must be a positive decimal string');
  }
  const amount = new Decimal(value);
  if (
    !amount.isPositive() ||
    amount.isZero() ||
    amount.gte(moneyLimit) ||
    amount.decimalPlaces() > currencyMinorUnits(currency)
  ) {
    throw new BadRequestException(
      'Amount is outside the supported currency precision or range',
    );
  }
  return amount;
}

export function formatMoney(
  value: Prisma.Decimal | string | number,
  currency: string,
): string {
  return new Decimal(value).toFixed(currencyMinorUnits(currency));
}

export function convertMoney(
  amount: Prisma.Decimal,
  referenceRate: string,
  currency: string,
) {
  let rate: Prisma.Decimal;
  try {
    rate = new Decimal(referenceRate).toDecimalPlaces(12);
  } catch {
    throw new BadGatewayException('Invalid reference exchange rate');
  }
  if (
    !rate.isFinite() ||
    !rate.isPositive() ||
    rate.isZero() ||
    rate.gte(rateLimit)
  ) {
    throw new BadGatewayException(
      'Reference exchange rate is outside the supported range',
    );
  }
  const converted = new Decimal(amount)
    .times(rate)
    .toDecimalPlaces(currencyMinorUnits(currency));
  if (converted.gte(moneyLimit)) {
    throw new BadRequestException(
      'Converted amount is outside the supported monetary range',
    );
  }
  return {
    amount: converted.toFixed(currencyMinorUnits(currency)),
    rate: rate.toFixed(),
  };
}

export function parseCalendarDate(value: string, field: string): Date {
  if (
    !z.iso.date().safeParse(value).success ||
    !DATE_PATTERN.test(value) ||
    value.startsWith('0000')
  ) {
    throw new BadRequestException(
      `${field} must be a valid calendar date (YYYY-MM-DD)`,
    );
  }
  return new Date(`${value}T00:00:00.000Z`);
}

export function calendarDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function normalizeTimezone(value: string): string {
  let timezone: string;
  try {
    timezone = new Intl.DateTimeFormat('en', {
      timeZone: value.trim(),
    }).resolvedOptions().timeZone;
  } catch {
    throw new BadRequestException('Invalid IANA timezone');
  }
  if (!/^[A-Za-z]/.test(timezone)) {
    throw new BadRequestException('Invalid IANA timezone');
  }
  return timezone;
}

export function localCalendarDate(now: Date, timezone: string): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)?.value;
  return parseCalendarDate(
    `${part('year')}-${part('month')}-${part('day')}`,
    'Local date',
  );
}

export function normalizeCoordinate(value: number, limit: number): string {
  if (!Number.isFinite(value) || value < -limit || value > limit) {
    throw new BadRequestException('Coordinates are outside their valid range');
  }
  return new Decimal(value).toDecimalPlaces(6).toFixed();
}

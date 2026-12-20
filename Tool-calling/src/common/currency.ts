import { BadRequestException } from '@nestjs/common';

const currencies = new Set(Intl.supportedValuesOf('currency'));

export function isSupportedCurrency(code: string): boolean {
  return currencies.has(code);
}

export function currencyMinorUnits(currency: string): number {
  const digits = new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
  }).resolvedOptions().maximumFractionDigits;
  if (digits === undefined) {
    throw new BadRequestException('Unsupported currency precision');
  }
  return digits;
}

import { BadRequestException } from '@nestjs/common';
import {
  convertMoney,
  Decimal,
  formatMoney,
  localCalendarDate,
  parsePositiveMoney,
} from './domain-values';

describe('Domain monetary and calendar values', () => {
  it('rounds a converted amount half-up to the target currency minor units', () => {
    expect(convertMoney(new Decimal('1'), '0.005', 'USD')).toEqual({
      amount: '0.01',
      rate: '0.005',
    });
    expect(convertMoney(new Decimal('2'), '1.25', 'JPY')).toEqual({
      amount: '3',
      rate: '1.25',
    });
    expect(convertMoney(new Decimal('12000'), '0.0068872', 'USD')).toEqual({
      amount: '82.65',
      rate: '0.0068872',
    });
  });

  it('uses the stored 12-digit exchange-rate precision before conversion', () => {
    expect(
      convertMoney(new Decimal('1000000000'), '0.0000000000014', 'USD'),
    ).toEqual({
      amount: '0.00',
      rate: '0.000000000001',
    });
  });

  it('validates positive amounts and minor-unit precision', () => {
    expect(formatMoney(parsePositiveMoney('001.20', 'USD'), 'USD')).toBe(
      '1.20',
    );
    expect(() => parsePositiveMoney('1.01', 'JPY')).toThrow(
      BadRequestException,
    );
    expect(() => parsePositiveMoney('0', 'USD')).toThrow(BadRequestException);
    expect(() => parsePositiveMoney('1000000000000000', 'USD')).toThrow(
      BadRequestException,
    );
    expect(() =>
      convertMoney(new Decimal('999999999999999'), '2', 'USD'),
    ).toThrow(BadRequestException);
  });

  it('derives date-only values in destination timezones', () => {
    const now = new Date('2026-12-19T23:30:00Z');
    expect(localCalendarDate(now, 'Asia/Tokyo').toISOString()).toBe(
      '2026-12-20T00:00:00.000Z',
    );
    expect(localCalendarDate(now, 'America/Los_Angeles').toISOString()).toBe(
      '2026-12-19T00:00:00.000Z',
    );
  });
});

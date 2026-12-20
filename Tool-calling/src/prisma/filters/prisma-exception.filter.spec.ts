import { ArgumentsHost, HttpStatus } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { Prisma } from '../../generated/prisma/client';
import { PrismaClientExceptionFilter } from './prisma-exception.filter';

describe('PrismaClientExceptionFilter', () => {
  let moduleRef: TestingModule;
  let filter: PrismaClientExceptionFilter;
  const reply = jest.fn();
  const response = {};
  const host = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;

  beforeEach(async () => {
    reply.mockClear();
    moduleRef = await Test.createTestingModule({
      providers: [
        PrismaClientExceptionFilter,
        { provide: HttpAdapterHost, useValue: { httpAdapter: { reply } } },
      ],
    }).compile();
    filter = moduleRef.get(PrismaClientExceptionFilter);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it.each([
    [
      'P2002',
      HttpStatus.CONFLICT,
      'A record with these unique values already exists',
    ],
    ['P2025', HttpStatus.NOT_FOUND, 'The requested record was not found'],
    [
      'P2003',
      HttpStatus.BAD_REQUEST,
      'The referenced record is invalid or still in use',
    ],
    [
      'P2000',
      HttpStatus.INTERNAL_SERVER_ERROR,
      'An unexpected database error occurred',
    ],
  ])('maps %s to a safe HTTP error', (code, statusCode, message) => {
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('private database detail', {
        code,
        clientVersion: '7.10.1',
      }),
      host,
    );

    expect(reply).toHaveBeenCalledWith(
      response,
      { statusCode, message },
      statusCode,
    );
  });
});

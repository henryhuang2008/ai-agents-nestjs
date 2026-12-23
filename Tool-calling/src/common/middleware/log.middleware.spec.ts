import { EventEmitter } from 'node:events';
import { IncomingMessage, ServerResponse } from 'node:http';
import { jest } from '@jest/globals';
import { LogMiddleware } from './log.middleware';

describe('LogMiddleware', () => {
  it('logs the route, status code and duration when the response finishes', () => {
    const logger = {
      log: jest.fn(),
    };
    const middleware = new LogMiddleware();
    Object.defineProperty(middleware, 'logger', { value: logger });

    const request = {
      method: 'POST',
      url: '/trips',
    } as IncomingMessage;
    const response = Object.assign(new EventEmitter(), {
      statusCode: 201,
    }) as unknown as ServerResponse;
    const next = jest.fn();

    middleware.use(request, response, next);
    response.emit('finish');

    expect(next).toHaveBeenCalledTimes(1);
    expect(logger.log).toHaveBeenCalledWith(
      expect.stringMatching(/^POST \/trips 201 \d+ms$/),
    );
  });
});

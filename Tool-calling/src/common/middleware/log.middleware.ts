import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { IncomingMessage, ServerResponse } from 'node:http';

@Injectable()
export class LogMiddleware implements NestMiddleware {
  private readonly logger = new Logger(LogMiddleware.name);

  use(
    request: IncomingMessage,
    response: ServerResponse,
    next: (error?: unknown) => void,
  ): void {
    const startedAt = Date.now();
    const route = request.url ?? '/';

    response.once('finish', () => {
      const duration = Date.now() - startedAt;
      this.logger.log(
        `${request.method ?? 'UNKNOWN'} ${route} ${response.statusCode} ${duration}ms`,
      );
    });

    next();
  }
}

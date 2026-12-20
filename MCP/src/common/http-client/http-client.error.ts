export type HttpClientErrorKind =
  'network' | 'timeout' | 'status' | 'invalid-response';

export class HttpClientError extends Error {
  constructor(
    readonly kind: HttpClientErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'HttpClientError';
  }
}

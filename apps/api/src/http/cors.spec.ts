import { describe, expect, it } from 'vitest';
import { createCorsOptions, parseCorsOrigins } from './cors';

describe('CORS configuration helpers', () => {
  it('returns an empty list and origin: false when CORS_ORIGIN is unset', () => {
    expect(parseCorsOrigins(undefined)).toEqual([]);
    expect(parseCorsOrigins('   ')).toEqual([]);
    expect(createCorsOptions(undefined)).toMatchObject({ origin: false, credentials: false });
  });

  it('parses one or more explicit origins and trims trailing slashes', () => {
    expect(parseCorsOrigins('https://app.vercel.app/, http://localhost:3000')).toEqual([
      'https://app.vercel.app',
      'http://localhost:3000',
    ]);
    expect(createCorsOptions('https://app.vercel.app')).toMatchObject({
      origin: ['https://app.vercel.app'],
      allowedHeaders: ['Authorization', 'Content-Type', 'If-Match'],
      credentials: false,
    });
  });

  it('rejects wildcard "*", non-http schemes, malformed URLs and origins with paths', () => {
    expect(() => parseCorsOrigins('*')).toThrow(/never "\*"/);
    expect(() => parseCorsOrigins('https://app.vercel.app, *')).toThrow(/never "\*"/);
    expect(() => parseCorsOrigins('ftp://example.com')).toThrow(/protocol/);
    expect(() => parseCorsOrigins('not-a-url')).toThrow(/Invalid CORS_ORIGIN/);
    expect(() => parseCorsOrigins('https://app.vercel.app/v1')).toThrow(/path, query or hash/);
  });
});

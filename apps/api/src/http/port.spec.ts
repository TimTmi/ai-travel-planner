import { describe, expect, it } from 'vitest';
import { resolveApiPort } from './port';

describe('resolveApiPort', () => {
  it('prefers PORT (set by hosts like Render) over API_PORT', () => {
    expect(resolveApiPort({ PORT: '10000', API_PORT: '3001' })).toBe(10000);
  });

  it('falls back to API_PORT for local development', () => {
    expect(resolveApiPort({ API_PORT: '3001' })).toBe(3001);
  });

  it('rejects missing or out-of-range ports', () => {
    expect(() => resolveApiPort({})).toThrow(/PORT or API_PORT/);
    expect(() => resolveApiPort({ PORT: 'abc' })).toThrow(/Invalid port/);
    expect(() => resolveApiPort({ PORT: '0' })).toThrow(/Invalid port/);
    expect(() => resolveApiPort({ PORT: '70000' })).toThrow(/Invalid port/);
    expect(() => resolveApiPort({ PORT: '3000.5' })).toThrow(/Invalid port/);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { VersionController } from './version.controller';

describe('VersionController', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reports the commit Render deployed and when the process started', () => {
    vi.stubEnv('RENDER_GIT_COMMIT', '476a366f0c1b2d3e4f5a6b7c8d9e0f1a2b3c4d5e');
    const body = new VersionController().get();

    expect(body.commit).toBe('476a366f0c1b2d3e4f5a6b7c8d9e0f1a2b3c4d5e');
    expect(new Date(body.startedAt).toISOString()).toBe(body.startedAt);
    expect(Date.parse(body.startedAt)).toBeLessThanOrEqual(Date.now());
  });

  it('reports a null commit outside Render', () => {
    vi.stubEnv('RENDER_GIT_COMMIT', '');
    expect(new VersionController().get().commit).toBeNull();
  });

  it('keeps one start time for the life of the process', () => {
    expect(new VersionController().get().startedAt).toBe(new VersionController().get().startedAt);
  });
});

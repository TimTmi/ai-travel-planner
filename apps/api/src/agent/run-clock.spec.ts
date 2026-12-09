import { afterEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from './run-clock';

afterEach(() => {
  vi.useRealTimers();
});

describe('systemClock', () => {
  it('fires a timer once its time has passed, and not before', () => {
    vi.useFakeTimers();
    const fired = vi.fn();
    systemClock.setTimer(fired, 90_000);

    vi.advanceTimersByTime(89_999);
    expect(fired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fired).toHaveBeenCalledOnce();
  });

  it('never fires a cancelled timer, and leaves none behind', () => {
    vi.useFakeTimers();
    const fired = vi.fn();
    const cancel = systemClock.setTimer(fired, 1_000);

    cancel();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(2_000);
    expect(fired).not.toHaveBeenCalled();
  });

  it('measures time as it passes', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const start = systemClock.now();
    vi.advanceTimersByTime(1_500);
    expect(systemClock.now() - start).toBe(1_500);
  });
});

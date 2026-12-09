// The agent's clock: the run's elapsed time and its 90 s deadline both come from it. Injected so
// tests can move time from inside a slow tool or a model call; fake timers do not move
// AbortSignal.timeout(), so the deadline is a timer of this clock aborting the run's controller.

export interface RunClock {
  /** Milliseconds from any fixed point: only differences are used. */
  now(): number;
  /** Calls `fn` once after `ms`. Returns a function that cancels it. */
  setTimer(fn: () => void, ms: number): () => void;
}

export const systemClock: RunClock = {
  // Monotonic: a change of the wall clock cannot shorten or stretch a run.
  now: () => performance.now(),
  setTimer(fn, ms) {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

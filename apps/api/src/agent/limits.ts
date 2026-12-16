/**
 * The agent's limits over the whole run, both stages (brief section 3): the loop enforces them
 * (agent-loop.ts) and the prompts state them (prompts.ts). In a module of their own, since the loop
 * imports the prompts.
 */
export const LIMITS = { toolCalls: 12, repairRounds: 2, timeMs: 90_000 } as const;

/**
 * When the run stops itself, 2 s inside the time limit: the timer that cuts it can fire late, and
 * a run cut at 90.01 s would break the limit it enforces. The time logged is still the time
 * measured, never rounded down.
 */
export const STOP_AT_MS = LIMITS.timeMs - 2_000;

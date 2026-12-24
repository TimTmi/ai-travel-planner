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

/**
 * How long a model call may send nothing, from when it is made or from the last part of its
 * streamed reply, before it is cut and the same request sent again, within the run's time. Not a
 * limit of the brief. Until PA#5 a call was cut 30 s after it was made, whatever it was doing: in
 * the diagnostic run on PR #97's requests, o12's repair call was cut at 30 s twice and the run
 * ran out of time, while calls that answered took up to 19.7 s, so a shorter cut of the whole call
 * would cut answers still being written (AI-LOG, PA#5 agent speed). A streamed reply sends its
 * first part within about 2 s and the next within a fraction of a second. The time lost is the
 * run's, and a cut call reports no tokens.
 */
export const MODEL_SILENCE_MS = 10_000;

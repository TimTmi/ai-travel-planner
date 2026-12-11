/**
 * The agent's limits over the whole run, both stages (brief section 3): the loop enforces them
 * (agent-loop.ts) and the prompts state them (prompts.ts). In a module of their own, since the loop
 * imports the prompts.
 */
export const LIMITS = { toolCalls: 12, repairRounds: 2, timeMs: 90_000 } as const;

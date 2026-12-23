import type { ModelUsage } from './model-client';

// The model's list price (README.md, "Price": Fireworks, read on 2026-12-11). The API does not say
// how many input tokens came from Fireworks' cache ($0.03 per million), so every input token is
// priced in full: the spend this gives is an upper bound.
export const PRICE_USD_PER_MILLION_TOKENS = { input: 0.15, output: 0.5 } as const;

/** What one call's tokens cost in USD, at the list price. */
export function modelCostUsd(usage: ModelUsage): number {
  return (
    (usage.inputTokens * PRICE_USD_PER_MILLION_TOKENS.input +
      usage.outputTokens * PRICE_USD_PER_MILLION_TOKENS.output) /
    1_000_000
  );
}

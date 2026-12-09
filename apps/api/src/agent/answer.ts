// How the model ends a stage: a reply with no tool call, whose text is the stage's answer as JSON.
// The whole text is read first; failing that, the last ```json block, so a sentence around the
// JSON does not cost a repair round. The stage's own schema then checks everything inside.

export type ReadAnswer = { ok: true; value: unknown } | { ok: false; issue: string };

/* eslint-disable @typescript-eslint/no-unused-vars -- stub until the code commit */
export function readAnswer(text: string | null): ReadAnswer {
  throw new Error('not implemented');
}
/* eslint-enable @typescript-eslint/no-unused-vars */

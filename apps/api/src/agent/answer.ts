// How the model ends a stage: a reply with no tool call, whose text is the stage's answer as JSON.
// The whole text is read first; failing that, the last ```json block; failing that, the JSON that
// ends the text, from the last line that starts it: a model that corrects a draft it cut short
// writes the answer again after a note (AI-LOG, PA#4 A1). So a sentence around the JSON does not
// cost a repair round. The stage's own schema then checks everything inside.

export type ReadAnswer = { ok: true; value: unknown } | { ok: false; issue: string };

const JSON_BLOCK = /```json[ \t]*\r?\n([\s\S]*?)```/g;

export function readAnswer(text: string | null): ReadAnswer {
  if (text === null || text.trim() === '') return { ok: false, issue: 'the answer is empty' };
  const whole = parse(text);
  if (whole.ok) return whole;
  const last = [...text.matchAll(JSON_BLOCK)].at(-1);
  if (last?.[1] !== undefined) {
    const block = parse(last[1]);
    if (block.ok) return block;
  }
  const ending = endingJson(text);
  if (ending.ok) return ending;
  return { ok: false, issue: 'the answer is not JSON, nor has a ```json block' };
}

/** The JSON from the last line that starts with `{` to the end of the text, if it parses. */
function endingJson(text: string): ReadAnswer {
  const starts = [...text.matchAll(/^[ \t]*\{/gm)].map((m) => m.index).reverse();
  for (const start of starts) {
    const tail = parse(text.slice(start));
    if (tail.ok) return tail;
  }
  return { ok: false, issue: '' };
}

function parse(text: string): ReadAnswer {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, issue: '' };
  }
}

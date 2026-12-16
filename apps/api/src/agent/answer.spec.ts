import { describe, expect, it } from 'vitest';
import { readAnswer } from './answer';

describe('readAnswer', () => {
  it('reads a text that is JSON as a whole, around white space', () => {
    expect(readAnswer(' \n{"stops":[]}\n')).toEqual({ ok: true, value: { stops: [] } });
  });

  it('reads the last ```json block when the text around it is prose', () => {
    const text = [
      'First try:',
      '```json',
      '{"stops":[1]}',
      '```',
      'Better:',
      '```json',
      '{"stops":[2]}',
      '```',
      'Done.',
    ].join('\n');
    expect(readAnswer(text)).toEqual({ ok: true, value: { stops: [2] } });
  });

  it('reads the JSON that ends the text, from the line it starts on, after a draft it corrects', () => {
    // A stage-1 answer of the A1 diagnostic (d02, cut short): a draft, a note, then the answer.
    const text = [
      '{"candidates":[{"placeId":"p091"}],"frame"',
      '',
      'Wait—output must be valid full JSON. Let me write it correctly.',
      '',
      '{"candidates":[',
      '{"placeId":"p091"},',
      '{"placeId":"p095"}',
      '],',
      '"frame":[]}',
    ].join('\n');
    expect(readAnswer(text)).toEqual({
      ok: true,
      value: { candidates: [{ placeId: 'p091' }, { placeId: 'p095' }], frame: [] },
    });
    expect(readAnswer('First:\n{"stops":[1]}\nBetter:\n{"stops":[2]}\n')).toEqual({
      ok: true,
      value: { stops: [2] },
    });
  });

  it('refuses JSON with prose after it, or that starts inside a line', () => {
    const issue = 'the answer is not JSON, nor has a ```json block';
    expect(readAnswer('Here:\n{"stops":[]}\nDone.')).toEqual({ ok: false, issue });
    expect(readAnswer('Here:\nThe plan: {"stops":[]}')).toEqual({ ok: false, issue });
  });

  it('refuses prose with no block, and a last block that is not JSON', () => {
    const issue = 'the answer is not JSON, nor has a ```json block';
    expect(readAnswer('Here is the plan: {"stops":[]}')).toEqual({ ok: false, issue });
    expect(readAnswer('```json\n{"stops":[]}\n```\n```json\n{oops}\n```')).toEqual({
      ok: false,
      issue,
    });
  });

  it('refuses an empty answer', () => {
    expect(readAnswer(null)).toEqual({ ok: false, issue: 'the answer is empty' });
    expect(readAnswer('  ')).toEqual({ ok: false, issue: 'the answer is empty' });
  });
});

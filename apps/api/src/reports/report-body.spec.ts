import { describe, expect, it } from 'vitest';
import { ProblemException } from '../problems/problem.exception';
import { parseStopIndex, parseStopReportBody } from './report-body';

function pointersOf(body: Record<string, unknown>): string[] {
  try {
    parseStopReportBody(body);
  } catch (error) {
    expect(error).toBeInstanceOf(ProblemException);
    return ((error as ProblemException).body.errors ?? []).map((e) => e.pointer);
  }
  throw new Error('expected a validation problem');
}

describe('parseStopIndex (reports.md §3 step 2)', () => {
  it('reads a decimal integer with no sign or leading zero', () => {
    expect(parseStopIndex('0')).toBe(0);
    expect(parseStopIndex('7')).toBe(7);
    expect(parseStopIndex('120')).toBe(120);
    expect(parseStopIndex('999999999')).toBe(999_999_999);
  });

  it('refuses anything else', () => {
    for (const raw of [
      '',
      '-1',
      '+1',
      '01',
      '00',
      '1.0',
      '1e0',
      ' 1',
      '1 ',
      'x',
      '0x1',
      '1000000000',
    ]) {
      expect(parseStopIndex(raw)).toBeNull();
    }
  });
});

describe('parseStopReportBody (reports.md §3)', () => {
  it('accepts each reason, and trims the note, "" when omitted or null', () => {
    for (const reason of ['closed', 'wrong_price', 'too_far', 'bad_fit']) {
      expect(parseStopReportBody({ reason })).toEqual({ reason, note: '' });
    }
    expect(parseStopReportBody({ reason: 'closed', note: null })).toEqual({
      reason: 'closed',
      note: '',
    });
    expect(parseStopReportBody({ reason: 'closed', note: '  a\nb \n' })).toEqual({
      reason: 'closed',
      note: 'a\nb',
    });
  });

  it('counts the note in code points, after trimming', () => {
    expect(parseStopReportBody({ reason: 'closed', note: '😀'.repeat(500) }).note).toHaveLength(
      1000,
    );
    expect(
      parseStopReportBody({ reason: 'closed', note: ` ${'x'.repeat(500)} ` }).note,
    ).toHaveLength(500);
    expect(pointersOf({ reason: 'closed', note: '😀'.repeat(501) })).toEqual(['/note']);
  });

  it('refuses control characters other than a line feed', () => {
    for (const c of ['\u0000', '\t', '\r', '\u0007', '\u001b', '\u007f', '\u0085', '\u009f']) {
      expect(pointersOf({ reason: 'closed', note: `a${c}b` })).toEqual(['/note']);
    }
  });

  it('names every bad field, an unknown key as its own pointer', () => {
    expect(pointersOf({})).toEqual(['/reason']);
    expect(pointersOf({ reason: 'CLOSED' })).toEqual(['/reason']);
    expect(pointersOf({ reason: 1, note: 5 })).toEqual(['/reason', '/note']);
    expect(pointersOf({ reason: 'closed', priceVnd: 1, 'a/b~': true })).toEqual([
      '/priceVnd',
      '/a~1b~0',
    ]);
  });
});

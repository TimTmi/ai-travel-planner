import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FIXTURE_DATA_DIR } from '../../test/helpers/fixture';
import { parseOpenMeteoHourly } from './open-meteo';

// The shared reader of Open-Meteo's hourly answer: the live source reads the service's reply with
// it, the file source a file in the same shape (test/fixtures/data/weather.json).

function answer(overrides: Record<string, unknown> = {}, hourly?: Record<string, unknown>) {
  return {
    latitude: 10.78,
    longitude: 106.7,
    utc_offset_seconds: 25200,
    timezone: 'Asia/Ho_Chi_Minh',
    timezone_abbreviation: 'GMT+7',
    hourly_units: { time: 'iso8601', precipitation_probability: '%' },
    hourly: hourly ?? {
      time: ['2027-01-01T13:00', '2027-01-01T14:00'],
      precipitation_probability: [10, 80],
    },
    ...overrides,
  };
}

describe('parseOpenMeteoHourly', () => {
  it('reads the fixture file: 72 hours from 2026-12-31, 80% on 2027-01-01 14:00–16:00', () => {
    const json: unknown = JSON.parse(readFileSync(join(FIXTURE_DATA_DIR, 'weather.json'), 'utf8'));
    const rows = parseOpenMeteoHourly(json);
    expect(rows).toHaveLength(72);
    expect(rows[0]).toEqual({ date: '2026-12-31', hour: 0, rainChancePct: 10 });
    expect(rows.at(-1)).toMatchObject({ date: '2027-01-02', hour: 23 });
    expect(rows.filter((r) => r.rainChancePct > 60)).toEqual([
      { date: '2027-01-01', hour: 14, rainChancePct: 80 },
      { date: '2027-01-01', hour: 15, rainChancePct: 80 },
      { date: '2027-01-01', hour: 16, rainChancePct: 80 },
    ]);
  });

  it('splits each time into a date and an hour, in order', () => {
    expect(parseOpenMeteoHourly(answer())).toEqual([
      { date: '2027-01-01', hour: 13, rainChancePct: 10 },
      { date: '2027-01-01', hour: 14, rainChancePct: 80 },
    ]);
  });

  it('leaves out an hour with no forecast (null): unknown, never 0%', () => {
    const rows = parseOpenMeteoHourly(
      answer(
        {},
        {
          time: ['2027-01-07T21:00', '2027-01-07T22:00', '2027-01-07T23:00'],
          precipitation_probability: [70, null, 90],
        },
      ),
    );
    expect(rows).toEqual([
      { date: '2027-01-07', hour: 21, rainChancePct: 70 },
      { date: '2027-01-07', hour: 23, rainChancePct: 90 },
    ]);
  });

  describe('reads the times as Vietnam wall-clock time, whatever the server’s zone', () => {
    const saved = process.env.TZ;
    afterEach(() => {
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    });

    for (const zone of ['UTC', 'America/New_York', 'Asia/Ho_Chi_Minh']) {
      it(`with TZ=${zone}`, () => {
        process.env.TZ = zone;
        expect(
          parseOpenMeteoHourly(
            answer({}, { time: ['2027-01-01T00:00'], precipitation_probability: [65] }),
          ),
        ).toEqual([{ date: '2027-01-01', hour: 0, rainChancePct: 65 }]);
      });
    }
  });

  describe('the zone of the times', () => {
    it('accepts utc_offset_seconds 25200 whatever the zone’s name', () => {
      expect(parseOpenMeteoHourly(answer({ timezone: 'GMT+7' }))).toHaveLength(2);
    });

    it('accepts timezone Asia/Ho_Chi_Minh when there is no utc_offset_seconds (the fixture)', () => {
      expect(parseOpenMeteoHourly(answer({ utc_offset_seconds: undefined }))).toHaveLength(2);
    });

    it('refuses another offset, even with the name Asia/Ho_Chi_Minh', () => {
      expect(() => parseOpenMeteoHourly(answer({ utc_offset_seconds: 0 }))).toThrow(
        /utc_offset_seconds/,
      );
    });

    it('refuses another zone’s name when there is no offset', () => {
      expect(() =>
        parseOpenMeteoHourly(answer({ utc_offset_seconds: undefined, timezone: 'GMT' })),
      ).toThrow(/timezone/);
    });

    it('refuses an answer that names no zone at all', () => {
      expect(() =>
        parseOpenMeteoHourly(answer({ utc_offset_seconds: undefined, timezone: undefined })),
      ).toThrow(/timezone/);
    });
  });

  describe('refuses an answer it cannot read, naming where', () => {
    const cases: [string, unknown, RegExp][] = [
      ['not an object', 'rain', /\(root\)/],
      ['no hourly block', answer({ hourly: undefined }), /hourly/],
      [
        'a time with seconds',
        answer({}, { time: ['2027-01-01T14:00:00'], precipitation_probability: [10] }),
        /hourly\.time\.0/,
      ],
      [
        'a time with an offset',
        answer({}, { time: ['2027-01-01T14:00+07:00'], precipitation_probability: [10] }),
        /hourly\.time\.0/,
      ],
      [
        'a time not on the hour',
        answer({}, { time: ['2027-01-01T14:30'], precipitation_probability: [10] }),
        /hourly\.time\.0/,
      ],
      [
        'hour 24',
        answer({}, { time: ['2027-01-01T24:00'], precipitation_probability: [10] }),
        /hourly\.time\.0/,
      ],
      [
        'a probability above 100',
        answer({}, { time: ['2027-01-01T14:00'], precipitation_probability: [101] }),
        /hourly\.precipitation_probability\.0/,
      ],
      [
        'a negative probability',
        answer({}, { time: ['2027-01-01T14:00'], precipitation_probability: [-1] }),
        /hourly\.precipitation_probability\.0/,
      ],
      [
        'a probability as text',
        answer({}, { time: ['2027-01-01T14:00'], precipitation_probability: ['80'] }),
        /hourly\.precipitation_probability\.0/,
      ],
      [
        'fewer probabilities than times',
        answer(
          {},
          { time: ['2027-01-01T14:00', '2027-01-01T15:00'], precipitation_probability: [10] },
        ),
        /hourly\.precipitation_probability/,
      ],
      [
        'more probabilities than times',
        answer({}, { time: ['2027-01-01T14:00'], precipitation_probability: [10, 20] }),
        /hourly\.precipitation_probability/,
      ],
    ];
    for (const [name, json, where] of cases) {
      it(name, () => {
        expect(() => parseOpenMeteoHourly(json)).toThrow(where);
      });
    }
  });

  it('never quotes the answer in its error', () => {
    const json = answer({}, { time: ['QUOTED-VALUE'], precipitation_probability: [10] });
    expect(() => parseOpenMeteoHourly(json)).toThrow(/hourly\.time\.0/);
    expect(() => parseOpenMeteoHourly(json)).not.toThrow(/QUOTED-VALUE/);
  });
});

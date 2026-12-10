import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FIXTURE_DATA_DIR } from '../../test/helpers/fixture';
import { OPEN_METEO_URL, OpenMeteoWeatherSource, parseOpenMeteoHourly } from './open-meteo';
import { WeatherError } from './weather-source';

// The shared reader of Open-Meteo's hourly answer: the live source reads the service's reply with
// it, the file source a file in the same shape (test/fixtures/data/weather.json). The live source
// gets a fake fetch in every test: no test reaches Open-Meteo, and the global fetch fails
// (test/helpers/no-network.ts).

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

interface Sent {
  url: string;
  init: RequestInit;
}

/** A live source whose fetch answers with `respond`, and every request it sent. */
function liveSource(respond: () => Response | Promise<Response>) {
  const sent: Sent[] = [];
  const source = new OpenMeteoWeatherSource({
    fetch: (url, init) => {
      sent.push({ url, init });
      return Promise.resolve().then(respond);
    },
  });
  return { source, sent };
}

function reply(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

/** The error `promise` rejects with; fails the test if it resolves. */
async function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a failure');
    },
    (error: unknown) => error,
  );
}

const live = () => new AbortController().signal;

describe('OpenMeteoWeatherSource', () => {
  it('asks for 7 days of hourly rain chance in Ho Chi Minh City, in Vietnam time', () => {
    expect(OPEN_METEO_URL).toBe(
      'https://api.open-meteo.com/v1/forecast?latitude=10.78&longitude=106.7' +
        '&hourly=precipitation_probability&timezone=Asia%2FHo_Chi_Minh&forecast_days=7',
    );
    const query = new URL(OPEN_METEO_URL).searchParams;
    expect(query.get('timezone')).toBe('Asia/Ho_Chi_Minh');
    expect(query.has('past_days')).toBe(false);
  });

  it('sends one GET to that URL with the caller’s signal, and answers the dates asked', async () => {
    const { source, sent } = liveSource(() => reply(answer()));
    const signal = live();
    const rows = await source.hourly(['2027-01-01'], signal);
    expect(rows).toEqual([
      { date: '2027-01-01', hour: 13, rainChancePct: 10 },
      { date: '2027-01-01', hour: 14, rainChancePct: 80 },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(OPEN_METEO_URL);
    expect(sent[0]?.init.method ?? 'GET').toBe('GET');
    expect(sent[0]?.init.body).toBeUndefined();
    expect(sent[0]?.init.signal).toBe(signal);
  });

  it('answers only the dates asked, and nothing for a date beyond the forecast', async () => {
    const hourly = {
      time: ['2027-01-01T23:00', '2027-01-02T00:00', '2027-01-03T00:00'],
      precipitation_probability: [70, 75, 90],
    };
    const { source } = liveSource(() => reply(answer({}, hourly)));
    expect(await source.hourly(['2027-01-01', '2027-01-02'], live())).toEqual([
      { date: '2027-01-01', hour: 23, rainChancePct: 70 },
      { date: '2027-01-02', hour: 0, rainChancePct: 75 },
    ]);
    expect(await source.hourly(['2027-01-09'], live())).toEqual([]);
  });

  describe('fails with a WeatherError that says whether trying later may work', () => {
    it('no answer: retryable, keeping the cause', async () => {
      const down = new Error('ECONNREFUSED');
      const { source } = liveSource(() => Promise.reject(down));
      const error = await failure(source.hourly(['2027-01-01'], live()));
      expect(error).toBeInstanceOf(WeatherError);
      expect(error).toMatchObject({ retryable: true, cause: down });
    });

    it('a body cut while it is read: retryable', async () => {
      const { source } = liveSource(
        () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.error(new Error('socket hang up'));
              },
            }),
          ),
      );
      const error = await failure(source.hourly(['2027-01-01'], live()));
      expect(error).toBeInstanceOf(WeatherError);
      expect(error).toMatchObject({ retryable: true });
    });

    for (const status of [408, 429, 500, 502, 503]) {
      it(`HTTP ${status}: retryable`, async () => {
        const { source } = liveSource(() => reply({ error: true, reason: 'busy' }, status));
        const error = await failure(source.hourly(['2027-01-01'], live()));
        expect(error).toBeInstanceOf(WeatherError);
        expect(error).toMatchObject({ retryable: true });
        expect((error as Error).message).toContain(String(status));
      });
    }

    for (const status of [400, 401, 404]) {
      it(`HTTP ${status}: our own error, not retryable`, async () => {
        const { source } = liveSource(() =>
          reply({ error: true, reason: 'QUOTED-REASON' }, status),
        );
        const error = await failure(source.hourly(['2027-01-01'], live()));
        expect(error).toBeInstanceOf(WeatherError);
        expect(error).toMatchObject({ retryable: false });
        expect((error as Error).message).toContain(String(status));
        expect((error as Error).message).not.toContain('QUOTED-REASON');
      });
    }

    it('an answer that is not JSON: retryable', async () => {
      const { source } = liveSource(() => reply('<html>QUOTED-PAGE</html>'));
      const error = await failure(source.hourly(['2027-01-01'], live()));
      expect(error).toBeInstanceOf(WeatherError);
      expect(error).toMatchObject({ retryable: true });
      expect((error as Error).message).not.toContain('QUOTED-PAGE');
    });

    it('an answer in another shape: retryable, naming the field', async () => {
      const { source } = liveSource(() => reply(answer({ utc_offset_seconds: 0 })));
      const error = await failure(source.hourly(['2027-01-01'], live()));
      expect(error).toBeInstanceOf(WeatherError);
      expect(error).toMatchObject({ retryable: true });
      expect((error as Error).message).toContain('utc_offset_seconds');
    });
  });

  it('a call cut by the caller’s signal fails with the abort, not a WeatherError', async () => {
    const controller = new AbortController();
    const { source } = liveSource(() => {
      controller.abort();
      return Promise.reject(new DOMException('This operation was aborted', 'AbortError'));
    });
    const error = await failure(source.hourly(['2027-01-01'], controller.signal));
    expect(error).not.toBeInstanceOf(WeatherError);
    expect(error).toBe(controller.signal.reason);
  });
});

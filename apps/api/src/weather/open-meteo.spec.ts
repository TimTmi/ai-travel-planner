import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../test/helpers/fake-clock';
import {
  OPEN_METEO_URL,
  OpenMeteoWeatherSource,
  parseOpenMeteoHourly,
  resolveOpenMeteoUrl,
} from './open-meteo';
import { WeatherError } from './weather-source';

// The reader of Open-Meteo's hourly answer, which the live source reads the service's reply with.
// The live source gets a fake fetch in every test: no test reaches Open-Meteo, and the global fetch
// fails (test/helpers/no-network.ts).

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

    it('refuses another offset, even with the name Asia/Ho_Chi_Minh', () => {
      expect(() => parseOpenMeteoHourly(answer({ utc_offset_seconds: 0 }))).toThrow(
        /utc_offset_seconds/,
      );
    });

    it('refuses an answer with no offset, whatever the zone’s name', () => {
      expect(() => parseOpenMeteoHourly(answer({ utc_offset_seconds: undefined }))).toThrow(
        /utc_offset_seconds/,
      );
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

/**
 * A live source on a FakeClock whose fetch answers with `respond`, every request it sent, and every
 * warning it logged. Vietnam's date stays 2026-12-25 until a test calls setToday().
 */
function liveSource(respond: (init: RequestInit) => Response | Promise<Response>) {
  const sent: Sent[] = [];
  const warned: string[] = [];
  const clock = new FakeClock();
  let today = '2026-12-25';
  const source = new OpenMeteoWeatherSource({
    url: OPEN_METEO_URL,
    fetch: (url, init) => {
      sent.push({ url, init });
      return Promise.resolve().then(() => respond(init));
    },
    clock,
    today: () => today,
    warn: (message) => warned.push(message),
  });
  const setToday = (date: string) => {
    today = date;
  };
  return { source, sent, clock, setToday, warned };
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

describe('resolveOpenMeteoUrl', () => {
  it('is Open-Meteo’s own URL when OPEN_METEO_URL is unset, empty or blank', () => {
    expect(resolveOpenMeteoUrl({})).toBe(OPEN_METEO_URL);
    expect(resolveOpenMeteoUrl({ OPEN_METEO_URL: '' })).toBe(OPEN_METEO_URL);
    expect(resolveOpenMeteoUrl({ OPEN_METEO_URL: '  ' })).toBe(OPEN_METEO_URL);
  });

  it('is OPEN_METEO_URL when it is an absolute https: URL', () => {
    expect(resolveOpenMeteoUrl({ OPEN_METEO_URL: ' https://relay.example/api/open-meteo ' })).toBe(
      'https://relay.example/api/open-meteo',
    );
  });

  for (const [name, value] of [
    ['a relative URL', '/api/open-meteo'],
    ['no URL at all', 'QUOTED-VALUE'],
  ]) {
    it(`refuses ${name}, without quoting it`, () => {
      expect(() => resolveOpenMeteoUrl({ OPEN_METEO_URL: value })).toThrow(
        'OPEN_METEO_URL is not an absolute URL. See .env.example.',
      );
    });
  }

  for (const value of ['http://relay.example/api/open-meteo', 'ftp://relay.example/x']) {
    it(`refuses ${value.split(':')[0]}:, which is not https:`, () => {
      expect(() => resolveOpenMeteoUrl({ OPEN_METEO_URL: value })).toThrow(
        'OPEN_METEO_URL must be an https: URL. See .env.example.',
      );
    });
  }
});

describe('OpenMeteoWeatherSource', () => {
  it('names the holidays of the committed list (D9), with no request', () => {
    const { source, sent } = liveSource(() => reply(answer()));
    expect(source.holidays(['2026-12-31', '2027-01-01'])).toEqual([
      { date: '2027-01-01', name: 'Tết Dương lịch (New Year’s Day)' },
    ]);
    expect(source.holidays(['2026-12-24'])).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it('asks for 7 days of hourly rain chance in Ho Chi Minh City, in Vietnam time', () => {
    expect(OPEN_METEO_URL).toBe(
      'https://api.open-meteo.com/v1/forecast?latitude=10.78&longitude=106.7' +
        '&hourly=precipitation_probability&timezone=Asia%2FHo_Chi_Minh&forecast_days=7',
    );
    const query = new URL(OPEN_METEO_URL).searchParams;
    expect(query.get('timezone')).toBe('Asia/Ho_Chi_Minh');
    expect(query.has('past_days')).toBe(false);
  });

  it('fetches the URL it was given', async () => {
    const sent: string[] = [];
    const source = new OpenMeteoWeatherSource({
      url: 'https://relay.example/api/open-meteo',
      fetch: (url) => {
        sent.push(url);
        return Promise.resolve(reply(answer()));
      },
      clock: new FakeClock(),
      today: () => '2026-12-25',
      warn: () => {},
    });
    expect(await source.hourly(['2027-01-01'], live())).toHaveLength(2);
    expect(sent).toEqual(['https://relay.example/api/open-meteo']);
  });

  it('sends one GET to that URL, and answers the dates asked', async () => {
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
      expect((error as Error).message).toBe('The weather service did not answer');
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

describe('OpenMeteoWeatherSource’s cache: one fetch an hour, shared by every run', () => {
  const HOUR = '2027-01-01';
  const ONE_HOUR_MS = 60 * 60 * 1000;
  const TEN_SECONDS_MS = 10 * 1000;
  const unhandled = vi.fn();

  beforeEach(() => {
    unhandled.mockReset();
    process.on('unhandledRejection', unhandled);
  });

  afterEach(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  /** A fetch the test answers by hand, one call at a time; it fails when its signal is cut. */
  function heldSource() {
    const calls: {
      init: RequestInit;
      answer: (r: Response) => void;
      fail: (e: Error) => void;
    }[] = [];
    const { source, sent, clock, warned } = liveSource(
      (init) =>
        new Promise<Response>((answer, fail) => {
          calls.push({ init, answer, fail });
          // As fetch does when its signal is cut.
          init.signal?.addEventListener(
            'abort',
            () => fail(new DOMException('This operation was aborted', 'AbortError')),
            { once: true },
          );
        }),
    );
    /** Lets the source reach its fetch. */
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    return { source, sent, clock, calls, settle, warned };
  }

  it('answers every read within the hour from one fetch, for any dates', async () => {
    const hourly = {
      time: ['2027-01-01T14:00', '2027-01-02T14:00'],
      precipitation_probability: [80, 30],
    };
    const { source, sent, clock } = liveSource(() => reply(answer({}, hourly)));
    expect(await source.hourly([HOUR], live())).toEqual([
      { date: HOUR, hour: 14, rainChancePct: 80 },
    ]);
    clock.advance(ONE_HOUR_MS - 1);
    expect(await source.hourly(['2027-01-02'], live())).toEqual([
      { date: '2027-01-02', hour: 14, rainChancePct: 30 },
    ]);
    expect(sent).toHaveLength(1);
    expect(clock.pendingTimers).toBe(0);
  });

  it('counts the hour from when the answer came, not from when it was asked for', async () => {
    const { source, sent, clock, calls, settle } = heldSource();
    const first = source.hourly([HOUR], live());
    await settle();
    clock.advance(5_000);
    calls[0]?.answer(reply(answer()));
    await first;

    clock.advance(ONE_HOUR_MS - 1);
    const cached = source.hourly([HOUR], live());
    await settle();
    expect(sent).toHaveLength(1);
    expect(await cached).toHaveLength(2);

    clock.advance(1);
    const second = source.hourly([HOUR], live());
    await settle();
    expect(sent).toHaveLength(2);
    calls[1]?.answer(reply(answer()));
    await second;
  });

  it('fetches again after Vietnam’s midnight: the answer starts at 00:00 of the day it came', async () => {
    // Fetched at 23:30 on Dec 25, the answer covers Dec 25–31; at 00:20 on Dec 26 a run on Jan 1
    // (today + 6) needs a new one, though the answer is only 50 minutes old.
    const { source, sent, clock, setToday } = liveSource(() =>
      reply(
        answer(
          {},
          {
            time: ['2026-12-31T14:00', '2027-01-01T14:00'],
            precipitation_probability: [10, 80],
          },
        ),
      ),
    );
    await source.hourly(['2026-12-31'], live());
    clock.advance(50 * 60 * 1000);
    expect(await source.hourly(['2026-12-31'], live())).toHaveLength(1);
    expect(sent).toHaveLength(1);

    setToday('2026-12-26');
    expect(await source.hourly(['2027-01-01'], live())).toEqual([
      { date: '2027-01-01', hour: 14, rainChancePct: 80 },
    ]);
    expect(sent).toHaveLength(2);
    // The new answer is the day's: no further fetch within its hour.
    expect(await source.hourly(['2027-01-01'], live())).toHaveLength(1);
    expect(sent).toHaveLength(2);
  });

  it('fetches again once the answer is an hour old, and answers with the new one', async () => {
    let pct = 10;
    const { source, sent, clock } = liveSource(() =>
      reply(answer({}, { time: ['2027-01-01T14:00'], precipitation_probability: [pct] })),
    );
    await source.hourly([HOUR], live());
    pct = 90;
    clock.advance(ONE_HOUR_MS);
    expect(await source.hourly([HOUR], live())).toEqual([
      { date: HOUR, hour: 14, rainChancePct: 90 },
    ]);
    expect(sent).toHaveLength(2);
  });

  it('shares one fetch between reads that come while it is on its way', async () => {
    const { source, sent, calls, settle } = heldSource();
    const first = source.hourly([HOUR], live());
    const second = source.hourly([HOUR], live());
    await settle();
    expect(sent).toHaveLength(1);
    calls[0]?.answer(reply(answer()));
    expect(await first).toHaveLength(2);
    expect(await second).toHaveLength(2);
  });

  it('never caches a failure: every reader of it fails, and the next read fetches again', async () => {
    const { source, sent, calls, settle } = heldSource();
    const first = source.hourly([HOUR], live());
    const second = source.hourly([HOUR], live());
    await settle();
    calls[0]?.answer(reply({ error: true }, 503));
    await expect(first).rejects.toBeInstanceOf(WeatherError);
    await expect(second).rejects.toBeInstanceOf(WeatherError);

    const third = source.hourly([HOUR], live());
    await settle();
    expect(sent).toHaveLength(2);
    calls[1]?.answer(reply(answer()));
    expect(await third).toHaveLength(2);
  });

  it('never answers from an old forecast when fetching a new one fails', async () => {
    let status = 200;
    const { source, clock } = liveSource(() => reply(answer(), status));
    await source.hourly([HOUR], live());
    status = 502;
    clock.advance(ONE_HOUR_MS);
    await expect(source.hourly([HOUR], live())).rejects.toBeInstanceOf(WeatherError);
  });

  it('gives the fetch a signal of its own: one caller’s abort ends only that caller’s wait', async () => {
    const { source, sent, calls, settle } = heldSource();
    const leaving = new AbortController();
    const first = source.hourly([HOUR], leaving.signal);
    const second = source.hourly([HOUR], live());
    await settle();
    const fetchSignal = sent[0]?.init.signal;
    expect(fetchSignal).toBeInstanceOf(AbortSignal);
    expect(fetchSignal).not.toBe(leaving.signal);

    leaving.abort();
    await expect(first).rejects.toBe(leaving.signal.reason);
    expect(fetchSignal?.aborted).toBe(false);

    calls[0]?.answer(reply(answer()));
    expect(await second).toHaveLength(2);
    // The answer the leaving caller did not wait for is cached all the same.
    expect(await source.hourly([HOUR], live())).toHaveLength(2);
    expect(sent).toHaveLength(1);
  });

  it('caches the answer when the only caller left before it came', async () => {
    const { source, sent, calls, settle } = heldSource();
    const leaving = new AbortController();
    const read = source.hourly([HOUR], leaving.signal);
    await settle();
    leaving.abort();
    await expect(read).rejects.toBe(leaving.signal.reason);
    calls[0]?.answer(reply(answer()));
    await settle();
    expect(await source.hourly([HOUR], live())).toHaveLength(2);
    expect(sent).toHaveLength(1);
  });

  it('handles a failure that comes after its only caller left', async () => {
    const { source, calls, settle } = heldSource();
    const leaving = new AbortController();
    const read = source.hourly([HOUR], leaving.signal);
    await settle();
    leaving.abort();
    await expect(read).rejects.toBe(leaving.signal.reason);
    calls[0]?.fail(new Error('ECONNRESET'));
    // afterEach: no unhandled rejection.
  });

  it('starts no fetch for a caller whose signal is already cut', async () => {
    const { source, sent } = liveSource(() => reply(answer()));
    const gone = new AbortController();
    gone.abort();
    await expect(source.hourly([HOUR], gone.signal)).rejects.toBe(gone.signal.reason);
    expect(sent).toHaveLength(0);
  });

  it('gives up after 10 s even on a fetch that ignores its signal, and fetches again next time', async () => {
    let calls = 0;
    const { source, sent, clock } = liveSource(() => {
      calls += 1;
      // The first fetch never settles, whatever its signal says.
      return calls === 1 ? new Promise<Response>(() => {}) : reply(answer());
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const read = source.hourly([HOUR], live());
    await settle();
    clock.advance(TEN_SECONDS_MS);
    const error = await read.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WeatherError);
    expect((error as Error).message).toBe('The weather service did not answer within 10 s');

    expect(await source.hourly([HOUR], live())).toHaveLength(2);
    expect(sent).toHaveLength(2);
    expect(clock.pendingTimers).toBe(0);
  });

  it('gives up after 10 s on a body that never ends', async () => {
    const { source, clock } = liveSource(
      () => new Response(new ReadableStream({ start() {} }), { status: 200 }),
    );
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const read = source.hourly([HOUR], live());
    await settle();
    clock.advance(TEN_SECONDS_MS);
    const error = await read.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WeatherError);
    expect((error as Error).message).toBe('The weather service did not answer within 10 s');
  });

  it('cuts a fetch after 10 s: a retryable WeatherError, not cached', async () => {
    const { source, sent, clock, calls, settle } = heldSource();
    const read = source.hourly([HOUR], live());
    await settle();
    clock.advance(TEN_SECONDS_MS - 1);
    expect(sent[0]?.init.signal?.aborted).toBe(false);
    clock.advance(1);
    expect(sent[0]?.init.signal?.aborted).toBe(true);
    const error = await read.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WeatherError);
    expect(error).toMatchObject({ retryable: true });
    expect((error as Error).message).toBe('The weather service did not answer within 10 s');

    const again = source.hourly([HOUR], live());
    await settle();
    expect(sent).toHaveLength(2);
    calls[1]?.answer(reply(answer()));
    expect(await again).toHaveLength(2);
    expect(clock.pendingTimers).toBe(0);
  });

  it('leaves no timer behind once a fetch has answered or failed', async () => {
    const { source, clock, calls, settle } = heldSource();
    const ok = source.hourly([HOUR], live());
    await settle();
    calls[0]?.answer(reply(answer()));
    await ok;
    expect(clock.pendingTimers).toBe(0);
    clock.advance(ONE_HOUR_MS);
    const failed = source.hourly([HOUR], live());
    await settle();
    calls[1]?.fail(new Error('ECONNRESET'));
    await expect(failed).rejects.toBeInstanceOf(WeatherError);
    expect(clock.pendingTimers).toBe(0);
  });
});

describe('OpenMeteoWeatherSource’s warnings: why a fetch failed, for the server’s log only', () => {
  const HOUR = '2027-01-01';

  it('warns nothing when the fetch answers', async () => {
    const { source, warned } = liveSource(() => reply(answer()));
    await source.hourly([HOUR], live());
    expect(warned).toEqual([]);
  });

  it('warns the HTTP status, never the answer’s text', async () => {
    const { source, warned } = liveSource(() =>
      reply({ error: true, reason: 'QUOTED-REASON' }, 429),
    );
    await failure(source.hourly([HOUR], live()));
    expect(warned).toEqual(['The weather service answered HTTP 429']);
  });

  it('warns the error code of a fetch that got no answer, never its message', async () => {
    // As undici's fetch fails: a TypeError whose cause is the socket's error.
    const socket = Object.assign(new Error('getaddrinfo ENOTFOUND QUOTED-HOST'), {
      code: 'ENOTFOUND',
    });
    const { source, warned } = liveSource(() =>
      Promise.reject(new TypeError('fetch failed', { cause: socket })),
    );
    await failure(source.hourly([HOUR], live()));
    expect(warned).toEqual(['The weather service did not answer (ENOTFOUND)']);
  });

  it('warns no code that is not one: the message alone', async () => {
    const odd = Object.assign(new Error('down'), { code: 'see https://QUOTED-URL' });
    const { source, warned } = liveSource(() => Promise.reject(odd));
    await failure(source.hourly([HOUR], live()));
    expect(warned).toEqual(['The weather service did not answer']);
  });

  it('warns an answer it could not read, naming the field only', async () => {
    const { source, warned } = liveSource(() => reply('<html>QUOTED-PAGE</html>'));
    await failure(source.hourly([HOUR], live()));
    expect(warned).toEqual(['The weather service answered with something that is not JSON']);
  });

  it('warns once for a failed fetch that several reads shared', async () => {
    const { source, warned } = liveSource(() => reply({ error: true }, 503));
    await Promise.all([
      failure(source.hourly([HOUR], live())),
      failure(source.hourly([HOUR], live())),
    ]);
    expect(warned).toEqual(['The weather service answered HTTP 503']);
  });

  it('warns a fetch cut after 10 s', async () => {
    const clockless = liveSource(() => new Promise<Response>(() => {}));
    const read = clockless.source.hourly([HOUR], live());
    await new Promise((resolve) => setTimeout(resolve, 0));
    clockless.clock.advance(10 * 1000);
    await failure(read);
    expect(clockless.warned).toEqual(['The weather service did not answer within 10 s']);
  });

  it('warns nothing for a read its caller cut: the fetch goes on', async () => {
    const controller = new AbortController();
    const { source, warned } = liveSource(() => reply(answer()));
    const read = source.hourly([HOUR], controller.signal);
    controller.abort();
    await failure(read);
    expect(warned).toEqual([]);
  });
});

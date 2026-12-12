import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeModel } from '../../test/helpers/fake-model';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { agentProviders } from '../agent/agent.providers';
import { AGENT_SERVICE, AgentFailure, type AgentService } from '../agent/agent-service';
import { PLACE_CATALOG } from '../catalog/place-catalog';
import { MODEL_CLIENT } from '../model/model-client';
import { OPEN_METEO_URL, OpenMeteoWeatherSource } from './open-meteo';
import { liveWeatherProvider } from './weather.providers';
import { WEATHER_SOURCE, WeatherError, type WeatherSource } from './weather-source';

// The live weather source for the module that serves the plan-run endpoints (B7). Nothing in the
// app imports it yet. The global fetch fails in every test (test/helpers/no-network.ts); a test
// that needs an answer stubs it, and no test reaches Open-Meteo.

const live = () => new AbortController().signal;

async function resolved(): Promise<WeatherSource> {
  const moduleRef = await Test.createTestingModule({ providers: [liveWeatherProvider] }).compile();
  return moduleRef.get<WeatherSource>(WEATHER_SOURCE);
}

beforeEach(() => {
  // As in production unless a test sets it: Open-Meteo's own URL.
  vi.stubEnv('OPEN_METEO_URL', '');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('liveWeatherProvider', () => {
  it('provides the Open-Meteo source', async () => {
    expect(await resolved()).toBeInstanceOf(OpenMeteoWeatherSource);
  });

  it('fetches OPEN_METEO_URL when it is set', async () => {
    vi.stubEnv('OPEN_METEO_URL', 'https://relay.example/api/open-meteo');
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.reject(new Error('down')),
    );
    vi.stubGlobal('fetch', fetch);
    await (await resolved()).hourly(['2027-01-01'], live()).catch(() => undefined);
    expect(fetch.mock.calls[0]?.[0]).toBe('https://relay.example/api/open-meteo');
  });

  it('stops the module from being built when OPEN_METEO_URL is not an https: URL', async () => {
    vi.stubEnv('OPEN_METEO_URL', 'http://relay.example/api/open-meteo');
    await expect(resolved()).rejects.toThrow('OPEN_METEO_URL must be an https: URL');
  });

  it('fetches through the global fetch, once for reads that come close together', async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            utc_offset_seconds: 25200,
            hourly: { time: ['2027-01-01T14:00'], precipitation_probability: [80] },
          }),
        ),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const source = await resolved();

    expect(await source.hourly(['2027-01-01'], live())).toEqual([
      { date: '2027-01-01', hour: 14, rainChancePct: 80 },
    ]);
    expect(await source.hourly(['2027-01-01'], live())).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe(OPEN_METEO_URL);
  });

  it('fetches again at Vietnam’s midnight (17:00 UTC), not at UTC’s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            utc_offset_seconds: 25200,
            hourly: { time: ['2027-01-01T14:00'], precipitation_probability: [80] },
          }),
        ),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const source = await resolved();

    vi.setSystemTime(Date.UTC(2026, 11, 25, 16, 50)); // 23:50 on Dec 25 in Vietnam
    await source.hourly(['2027-01-01'], live());
    vi.setSystemTime(Date.UTC(2026, 11, 25, 16, 59)); // the same Vietnam day
    await source.hourly(['2027-01-01'], live());
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.UTC(2026, 11, 25, 17, 10)); // 00:10 on Dec 26 in Vietnam
    await source.hourly(['2027-01-01'], live());
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('fails as the service being down when fetch fails, as it does in every test', async () => {
    const error = await (await resolved()).hourly(['2027-01-01'], live()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WeatherError);
    expect(error).toMatchObject({ retryable: true });
  });

  it('with the real agent, fails stage 2 before any model call: test apps must override it', async () => {
    const model = new FakeModel([]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ...agentProviders,
        liveWeatherProvider,
        { provide: PLACE_CATALOG, useValue: fixtureCatalog() },
      ],
    })
      .overrideProvider(MODEL_CLIENT)
      .useValue(model)
      .compile();

    const failure = await moduleRef
      .get<AgentService>(AGENT_SERVICE)
      .build(
        { userId: 'u1', groupId: 'g1', runId: 'r1' },
        {
          request: {
            dates: ['2027-01-01'],
            dayStart: '08:00',
            dayEnd: '21:00',
            start: { placeId: 'p001' },
            groupTotalVnd: 1_000_000,
            members: [{ label: 'm1', capVnd: null, interests: [] }],
          },
          proposal: {
            candidates: [],
            frame: [],
            usage: { toolCalls: 0, repairRounds: 0, elapsedMs: 0, inputTokens: 0, outputTokens: 0 },
          },
          pins: [],
          removals: [],
        },
      )
      .catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(AgentFailure);
    expect((failure as AgentFailure).cause).toBeInstanceOf(WeatherError);
    expect(model.requests).toHaveLength(0);
  });
});

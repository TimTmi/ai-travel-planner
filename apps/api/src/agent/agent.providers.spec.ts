import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeModel } from '../../test/helpers/fake-model';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { PLACE_CATALOG } from '../catalog/place-catalog';
import { MODEL_CLIENT } from '../model/model-client';
import { PrismaService } from '../prisma.service';
import { WEATHER_SOURCE, type WeatherSource } from '../weather/weather-source';
import { agentProviders } from './agent.providers';
import { AGENT_SERVICE, type AgentService } from './agent-service';
import { ModelAgentService } from './model-agent.service';
import { agentTools } from './tools';

// The real agent's providers, for B7 to import. Nothing in the app imports them yet. The module
// that does provides the catalog (B6) and the weather source (A7); tests override MODEL_CLIENT.

/** The names the eval reads, in the order the model is offered them. */
const SEVEN = [
  'get_profile',
  'search_places',
  'get_menu',
  'get_travel_time',
  'get_weather',
  'compute_cost',
  'validate_plan',
];

const noWeather: WeatherSource = { hourly: () => Promise.resolve([]), holidays: () => [] };
const hosted = [
  { provide: PLACE_CATALOG, useValue: fixtureCatalog() },
  { provide: WEATHER_SOURCE, useValue: noWeather },
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('agentProviders', () => {
  it('resolves the real AgentService with a FakeModel and no key set', async () => {
    vi.stubEnv('FIREWORKS_API_KEY', '');
    const model = new FakeModel([
      {
        text: '{"stops":[]}',
        toolCalls: [],
        finishReason: 'stop',
        usage: { inputTokens: 1, outputTokens: 1 },
      },
    ]);
    const moduleRef = await Test.createTestingModule({ providers: [...agentProviders, ...hosted] })
      .overrideProvider(MODEL_CLIENT)
      .useValue(model)
      .compile();

    const agent = moduleRef.get<AgentService>(AGENT_SERVICE);
    expect(agent).toBeInstanceOf(ModelAgentService);
    // A draft only: the agent needs no database, so it can neither save nor share one.
    expect(() => moduleRef.get(PrismaService)).toThrow();

    const draft = await agent.build(
      { userId: 'u1', groupId: 'g1', runId: 'r1' },
      {
        request: {
          dates: ['2026-12-12'],
          dayStart: '08:00',
          dayEnd: '21:00',
          start: { placeId: 'p001' },
          groupTotalVnd: 1_000_000,
          members: [{ label: 'm1', capVnd: null, interests: [] }],
        },
        proposal: {
          candidates: [],
          frame: [],
          usage: { toolCalls: 0, repairRounds: 2, elapsedMs: 0, inputTokens: 0, outputTokens: 0 },
        },
        pins: [],
        removals: [],
      },
    );
    expect(model.requests).toHaveLength(1);
    expect(draft.warning?.limit).toBe('repair-rounds');
    expect(model.requests[0]?.tools.map((t) => t.name)).toEqual(SEVEN);
  });

  it('gives the seven tools the catalog and the weather source of the module that imports it', async () => {
    vi.stubEnv('FIREWORKS_API_KEY', '');
    const weather = {
      hourly: vi.fn<WeatherSource['hourly']>(() => Promise.resolve([])),
      holidays: () => [],
    };
    const reply = (text: string | null, calls: [string, string][] = []) => ({
      text,
      toolCalls: calls.map(([name, args], i) => ({ id: `c${i}`, name, arguments: args })),
      finishReason: calls.length ? ('tool_calls' as const) : ('stop' as const),
      usage: { inputTokens: 1, outputTokens: 1 },
    });
    const places = ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p128'];
    const proposal = {
      candidates: places.map((placeId) => ({
        placeId,
        scores: [{ member: 'm1', score: 5, reason: 'From the tools.' }],
      })),
      frame: [],
    };
    const model = new FakeModel([
      reply(null, [
        ['get_weather', '{"date":"2026-12-12"}'],
        ['search_places', '{"type":"street_food"}'],
      ]),
      reply(JSON.stringify(proposal)),
    ]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ...agentProviders,
        { provide: PLACE_CATALOG, useValue: fixtureCatalog() },
        { provide: WEATHER_SOURCE, useValue: weather },
      ],
    })
      .overrideProvider(MODEL_CLIENT)
      .useValue(model)
      .compile();

    const result = await moduleRef.get<AgentService>(AGENT_SERVICE).propose(
      { userId: 'u1', groupId: 'g1', runId: 'r1' },
      {
        dates: ['2026-12-12'],
        dayStart: '08:00',
        dayEnd: '21:00',
        start: { placeId: 'p001' },
        groupTotalVnd: 1_000_000,
        members: [{ label: 'm1', capVnd: null, interests: [] }],
      },
    );

    expect(result.trace.toolCalls.map((r) => [r.tool, r.ok])).toEqual([
      ['get_weather', true],
      ['search_places', true],
    ]);
    // Stage 1 (propose) offers strictly the same 7 read/check tools — never write/share/pay/promo tools.
    expect(model.requests[0]?.tools.map((t) => t.name)).toEqual(SEVEN);
    expect(agentTools({ catalog: fixtureCatalog(), weather }).map((t) => t.name)).toEqual(SEVEN);
    for (const name of SEVEN) {
      expect(name).not.toMatch(/save|share|pay|book|write|post|promo|ad/i);
    }
    expect(weather.hourly).toHaveBeenCalledWith(['2026-12-12'], expect.any(AbortSignal));
    const found = model.requests[1]?.messages.filter((m) => m.role === 'tool').at(-1);
    expect(found?.role === 'tool' && JSON.parse(found.content)).toMatchObject({
      places: [{ id: 'p098' }, { id: 'p099' }],
      more: 0,
    });
  });

  it('builds the Fireworks client from FIREWORKS_API_KEY when not overridden', async () => {
    vi.stubEnv('FIREWORKS_API_KEY', '');
    await expect(
      Test.createTestingModule({ providers: [...agentProviders, ...hosted] }).compile(),
    ).rejects.toThrow('FIREWORKS_API_KEY');
  });

  it.each([
    ['the catalog', hosted[1]!, 'the argument Symbol(PlaceCatalog) at index [1]'],
    ['the weather source', hosted[0]!, 'the argument Symbol(WeatherSource) at index [2]'],
  ])('needs %s from the module that imports it', async (_, provided, missing) => {
    await expect(
      Test.createTestingModule({ providers: [...agentProviders, provided] })
        .overrideProvider(MODEL_CLIENT)
        .useValue(new FakeModel([]))
        .compile(),
    ).rejects.toThrow(missing);
  });
});

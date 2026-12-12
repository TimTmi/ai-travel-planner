import { describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../../test/helpers/fake-clock';
import { FakeModel } from '../../../test/helpers/fake-model';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import {
  REQUEST,
  SAT,
  SESSION,
  SUN,
  callTool,
  errorOf,
  itBehavesAsATool,
  resultOf,
  runContext,
  weatherSource,
} from '../../../test/helpers/tool-harness';
import { parsePlanStops } from '../../domain/plan-stops.schema';
import type { HourlyWeather } from '../../domain/types';
import { draftViolations } from '../../domain/validate';
import type { ModelReply } from '../../model/model-client';
import { WeatherError, type WeatherSource } from '../../weather/weather-source';
import { ModelAgentService } from '../model-agent.service';
import { dispatchToolCall } from '../tool';
import { WEATHER_UNAVAILABLE } from './read-weather';
import { validatePlanTool } from './validate-plan';

const catalog = fixtureCatalog();

// A valid Saturday for REQUEST's m1 and m2, in the eval's plan format (eval/README.md).
const p001 = {
  place: 'p001',
  date: SAT,
  start: '09:00',
  end: '11:00',
  items: [
    { item: 'p001-m1', for: ['m1'] },
    { item: 'p001-m3', for: ['m2'] },
  ],
};
const p128 = {
  place: 'p128',
  date: SAT,
  start: '11:15',
  end: '12:00',
  items: [
    { item: 'p128-m1', for: ['m1'] },
    { item: 'p128-m3', for: ['m2'] },
  ],
};

function asSchedule(json: unknown) {
  const parsed = parsePlanStops(json, REQUEST);
  if (!parsed.ok) throw new Error(parsed.issues.join('; '));
  return parsed.schedule;
}

/**
 * m2 has no item at p001 (so no ticket either), p128 was removed, p037 is pinned, p016 ends after
 * 22:00 in rain, and Sunday has no stop.
 */
const broken = {
  stops: [
    { ...p001, items: [{ item: 'p001-m1', for: ['m1'] }] },
    p128,
    { place: 'p016', date: SAT, start: '21:30', end: '22:30', items: [{ item: 'p016-m1' }] },
  ],
};
const rain: HourlyWeather[] = [{ date: SAT, hour: 21, rainChancePct: 80 }];
const pinned = runContext({ pins: ['p037'], removals: ['p128'] });

describe('validate_plan', () => {
  itBehavesAsATool(() => validatePlanTool(catalog, weatherSource()), {
    name: 'validate_plan',
    valid: { stops: [p001] },
    invalid: { args: { stops: [{ ...p001, end: '08:00' }] }, field: 'stops.0.end' },
    catalog,
  });

  it('says ok for a schedule that passes every check', async () => {
    const tool = validatePlanTool(catalog, weatherSource());
    const sunday = { ...p128, date: SUN };
    expect(await resultOf(tool, { stops: [p001, p128, sunday] })).toEqual({
      ok: true,
      violations: [],
    });
  });

  it('gives every violation the loop’s check finds: rules, pins, removals, request, weather', async () => {
    const tool = validatePlanTool(catalog, weatherSource(rain));

    const result = (await resultOf(tool, broken, pinned)) as {
      ok: boolean;
      violations: unknown[];
    };

    const expected = draftViolations(asSchedule(broken), pinned, catalog, rain);
    expect(result).toEqual({ ok: false, violations: expected });
    expect(expected.map((v) => v.rule)).toEqual([
      'rain',
      'missing-ticket',
      'no-item',
      'pin-missing',
      'removed-present',
      'no-stops',
      'outside-request',
    ]);
  });

  it('reports an invented place and item as violations, not as a refused call', async () => {
    const tool = validatePlanTool(catalog, weatherSource());
    const invented = {
      stops: [
        { ...p001, place: 'p999' },
        { ...p128, items: [...p128.items, { item: 'x', for: ['m1'] }] },
        { ...p128, date: SUN },
      ],
    };
    expect(await resultOf(tool, invented)).toMatchObject({
      ok: false,
      violations: [
        { rule: 'unknown-place', stopIndex: 0, detail: 'no place p999' },
        { rule: 'unknown-item', stopIndex: 1, member: 'm1', detail: 'p128 has no item x' },
      ],
    });
  });

  it('reads the weather of the dates the rain rule reads, with the run’s deadline, after midnight too', async () => {
    const weather = weatherSource([{ date: SUN, hour: 0, rainChancePct: 90 }]);
    const deadline = new AbortController().signal;
    const late = { ...REQUEST, dates: [SAT], dayEnd: '25:00' };
    // p098 and p099 are outdoor and open 14:00–26:00, 3 minutes apart. The second stop is after
    // midnight, so on Sunday from 00:00: Saturday's evening, as the day ends at 25:00.
    const outdoorLate = {
      stops: [
        { place: 'p099', date: SAT, start: '20:00', end: '21:00', items: [{ item: 'p099-m1' }] },
        {
          place: 'p098',
          date: SUN,
          start: '00:00',
          end: '00:30',
          items: [
            { item: 'p098-m3', for: ['m1'] },
            { item: 'p098-m4', for: ['m2'] },
          ],
        },
      ],
    };

    const outcome = await dispatchToolCall(
      [validatePlanTool(catalog, weather)],
      { id: 'c1', name: 'validate_plan', arguments: JSON.stringify(outdoorLate) },
      runContext({ request: late }),
      deadline,
    );

    expect(weather.hourly).toHaveBeenCalledWith([SAT, SUN], deadline);
    expect(outcome.ok && JSON.parse(outcome.content)).toEqual({
      ok: false,
      violations: [
        { rule: 'rain', stopIndex: 1, detail: 'p098 is outdoor; 2026-12-13 00:00 has 90% rain' },
      ],
    });
  });

  it('refuses a money field and a malformed time, naming them', async () => {
    const tool = validatePlanTool(catalog, weatherSource());
    expect(await errorOf(tool, { stops: [p001], totalVnd: 0 })).toContain('"totalVnd"');
    expect(await errorOf(tool, { stops: [{ ...p001, end: '25:7' }] })).toContain('stops.0.end');
  });

  it('refuses a member that is not in the run as a tool error, naming it', async () => {
    const tool = validatePlanTool(catalog, weatherSource());
    const items = [{ item: 'p001-m1', for: ['me'] }];
    expect(await errorOf(tool, { stops: [{ ...p001, items }] })).toBe(
      'invalid arguments: stops.0.items.0.for: me is not a member of this run (m1, m2)',
    );
  });

  it('tells the model in stage 2 exactly what code then finds on the same answer', async () => {
    const weather = weatherSource(rain);
    const reply = (text: string | null, args?: unknown): ModelReply => ({
      text,
      toolCalls: args
        ? [{ id: 'call-1', name: 'validate_plan', arguments: JSON.stringify(args) }]
        : [],
      finishReason: args ? 'tool_calls' : 'stop',
      usage: { inputTokens: 1, outputTokens: 1 },
    });
    const model = new FakeModel([reply(null, broken), reply(JSON.stringify(broken))]);
    const service = new ModelAgentService({
      model,
      catalog,
      weather,
      tools: [validatePlanTool(catalog, weather)],
      clock: new FakeClock(),
    });
    // Both repair rounds used in stage 1: the first answer with a violation is the draft.
    const usage = { toolCalls: 0, repairRounds: 2, elapsedMs: 0, inputTokens: 0, outputTokens: 0 };

    const draft = await service.build(SESSION, {
      request: REQUEST,
      proposal: { candidates: [], frame: [], usage },
      pins: ['p037'],
      removals: ['p128'],
    });

    const sent = model.requests[1]?.messages.find((m) => m.role === 'tool');
    const told = JSON.parse(sent?.role === 'tool' ? sent.content : 'null') as {
      violations: unknown[];
    };
    expect(draft.warning?.limit).toBe('repair-rounds');
    expect(draft.violations).toHaveLength(7);
    expect(told.violations).toEqual(draft.violations);
  });

  describe('when the weather service fails', () => {
    const failing = (error: Error): WeatherSource => ({
      hourly: vi.fn(() => Promise.reject(error)),
      holidays: () => [],
    });

    for (const retryable of [true, false]) {
      it(`tells the model the forecast is unavailable (retryable: ${retryable}), never a check without rain`, async () => {
        const tool = validatePlanTool(
          catalog,
          failing(new WeatherError('The weather service answered HTTP 503', retryable)),
        );
        expect(await callTool(tool, { stops: [p001] })).toEqual({
          ok: false,
          error: WEATHER_UNAVAILABLE,
        });
      });
    }

    it('lets any other error through: a bug is not the model’s to fix', async () => {
      const tool = validatePlanTool(catalog, failing(new TypeError('rows is not iterable')));
      await expect(callTool(tool, { stops: [p001] })).rejects.toThrow('rows is not iterable');
    });

    it('in stage 2: the call is logged as failed, and the answer is still checked with the stage’s own read', async () => {
      // The stage's read gets the forecast; the tool's read, later, fails (a refresh that failed).
      const hourly = vi
        .fn<WeatherSource['hourly']>()
        .mockResolvedValueOnce(rain)
        .mockRejectedValue(new WeatherError('The weather service did not answer', true));
      const weather: WeatherSource = { hourly, holidays: () => [] };
      const reply = (text: string | null, args?: unknown): ModelReply => ({
        text,
        toolCalls: args
          ? [{ id: 'call-1', name: 'validate_plan', arguments: JSON.stringify(args) }]
          : [],
        finishReason: args ? 'tool_calls' : 'stop',
        usage: { inputTokens: 1, outputTokens: 1 },
      });
      const model = new FakeModel([reply(null, broken), reply(JSON.stringify(broken))]);
      const service = new ModelAgentService({
        model,
        catalog,
        weather,
        tools: [validatePlanTool(catalog, weather)],
        clock: new FakeClock(),
      });
      const usage = {
        toolCalls: 0,
        repairRounds: 2,
        elapsedMs: 0,
        inputTokens: 0,
        outputTokens: 0,
      };

      const draft = await service.build(SESSION, {
        request: REQUEST,
        proposal: { candidates: [], frame: [], usage },
        pins: ['p037'],
        removals: ['p128'],
      });

      expect(hourly).toHaveBeenCalledTimes(2);
      expect(draft.trace.toolCalls).toEqual([
        {
          seq: 1,
          tool: 'validate_plan',
          args: JSON.stringify(broken),
          ok: false,
          error: WEATHER_UNAVAILABLE,
          durationMs: 0,
        },
      ]);
      const sent = model.requests[1]?.messages.find((m) => m.role === 'tool');
      expect(sent?.role === 'tool' && JSON.parse(sent.content)).toEqual({
        error: WEATHER_UNAVAILABLE,
      });
      expect(draft.violations).toContainEqual({
        rule: 'rain',
        stopIndex: 2,
        detail: 'p016 is outdoor; 2026-12-12 21:00 has 80% rain',
      });
    });
  });
});

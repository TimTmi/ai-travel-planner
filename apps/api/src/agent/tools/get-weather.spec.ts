import { describe, expect, it, vi } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import {
  REQUEST,
  SAT,
  SUN,
  callTool,
  itBehavesAsATool,
  resultOf,
  runContext,
  throughAgent,
  weatherSource,
} from '../../../test/helpers/tool-harness';
import { WeatherError, type WeatherSource } from '../../weather/weather-source';
import { dispatchToolCall } from '../tool';
import { getWeatherTool } from './get-weather';

const MON = '2026-12-14';
const hours = (set: Record<number, number> = {}) =>
  Array.from({ length: 24 }, (_, h) => set[h] ?? null);

describe('get_weather', () => {
  itBehavesAsATool(() => getWeatherTool(weatherSource()), {
    name: 'get_weather',
    valid: {},
    invalid: { args: { dates: [SAT] }, field: 'dates' },
    catalog: fixtureCatalog(),
  });

  it('gives 24 hours for each date of the run, null where there is no row, and the limit', async () => {
    // A source that answers more than it was asked: Monday is not a date of the run, and hour 24
    // is not an hour (rule 5 never reads it).
    const rows = [
      { date: SAT, hour: 14, rainChancePct: 80 },
      { date: SAT, hour: 24, rainChancePct: 99 },
      { date: SAT, hour: 0, rainChancePct: 5 },
      { date: SUN, hour: 23, rainChancePct: 61 },
      { date: MON, hour: 9, rainChancePct: 90 },
    ];
    const weather: WeatherSource = { hourly: () => Promise.resolve(rows), holidays: () => [] };

    expect(await resultOf(getWeatherTool(weather), {})).toEqual({
      days: [
        { date: SAT, rainChancePct: hours({ 0: 5, 14: 80 }) },
        { date: SUN, rainChancePct: hours({ 23: 61 }) },
      ],
      outdoorLimitPct: 60,
      holidays: [],
    });
  });

  it('asks the source for the run’s dates, with the run’s deadline', async () => {
    const weather = weatherSource();
    const deadline = new AbortController().signal;

    await dispatchToolCall(
      [getWeatherTool(weather)],
      { id: 'c1', name: 'get_weather', arguments: '{}' },
      runContext(),
      deadline,
    );

    expect(weather.hourly).toHaveBeenCalledWith([SAT, SUN], deadline);
  });

  it('adds the next date when the day ends past 24:00, as the rain rule reads it', async () => {
    const weather = weatherSource([{ date: MON, hour: 0, rainChancePct: 90 }]);
    const late = runContext({ request: { ...REQUEST, dayEnd: '25:00' } });

    const result = await resultOf(getWeatherTool(weather), {}, late);

    expect(weather.hourly).toHaveBeenCalledWith([SAT, SUN, MON], expect.any(AbortSignal));
    expect(result).toMatchObject({
      days: [{ date: SAT }, { date: SUN }, { date: MON, rainChancePct: hours({ 0: 90 }) }],
    });
  });

  it('keeps the higher of two rows for one hour, in either order, as the rain rule does', async () => {
    const weather = weatherSource([
      { date: SAT, hour: 10, rainChancePct: 70 },
      { date: SAT, hour: 10, rainChancePct: 20 },
      { date: SUN, hour: 10, rainChancePct: 20 },
      { date: SUN, hour: 10, rainChancePct: 70 },
    ]);
    expect(await resultOf(getWeatherTool(weather), {})).toMatchObject({
      days: [
        { date: SAT, rainChancePct: hours({ 10: 70 }) },
        { date: SUN, rainChancePct: hours({ 10: 70 }) },
      ],
    });
  });

  describe('public holidays (D9)', () => {
    const NEW_YEAR_EVE = '2026-12-31';
    const NEW_YEAR = '2027-01-01';

    it('names a public holiday among the run’s dates', async () => {
      const ctx = runContext({ request: { ...REQUEST, dates: [NEW_YEAR_EVE, NEW_YEAR] } });
      expect(await resultOf(getWeatherTool(weatherSource()), {}, ctx)).toMatchObject({
        holidays: [{ date: NEW_YEAR, name: 'Tết Dương lịch (New Year’s Day)' }],
      });
    });

    it('names it for the next date too when the day ends past 24:00', async () => {
      const ctx = runContext({
        request: { ...REQUEST, dates: [NEW_YEAR_EVE], dayEnd: '25:00' },
      });
      expect(await resultOf(getWeatherTool(weatherSource()), {}, ctx)).toMatchObject({
        holidays: [{ date: NEW_YEAR, name: 'Tết Dương lịch (New Year’s Day)' }],
      });
    });

    it('gives the weather source’s holidays, asked for the run’s weather dates', async () => {
      const weather = weatherSource();
      weather.holidays.mockReturnValue([{ date: SAT, name: 'A holiday of the data folder' }]);
      expect(await resultOf(getWeatherTool(weather), {})).toMatchObject({
        holidays: [{ date: SAT, name: 'A holiday of the data folder' }],
      });
      expect(weather.holidays).toHaveBeenCalledWith([SAT, SUN]);
    });

    it('tells the model a holiday changes no opening hours', () => {
      expect(getWeatherTool(weatherSource()).description).toContain(
        'A public holiday does not change opening hours',
      );
    });
  });

  it('gives all nulls beyond the forecast', async () => {
    expect(await resultOf(getWeatherTool(weatherSource()), {})).toEqual({
      days: [
        { date: SAT, rainChancePct: hours() },
        { date: SUN, rainChancePct: hours() },
      ],
      outdoorLimitPct: 60,
      holidays: [],
    });
  });

  describe('when the weather service fails', () => {
    const failing = (error: Error): WeatherSource => ({
      hourly: vi.fn(() => Promise.reject(error)),
      holidays: () => [],
    });

    for (const retryable of [true, false]) {
      it(`tells the model the forecast is unavailable (retryable: ${retryable}), quoting nothing of the error`, async () => {
        const tool = getWeatherTool(
          failing(new WeatherError('The weather service answered HTTP 503', retryable)),
        );
        expect(await callTool(tool, {})).toEqual({
          ok: false,
          error: 'weather unavailable: the forecast could not be read',
        });
      });
    }

    it('through the agent: the call is logged as failed, the model is told, and the run goes on', async () => {
      const tool = getWeatherTool(
        failing(new WeatherError('The weather service did not answer', true)),
      );
      const { proposal, toolMessage } = await throughAgent(tool, '{}', fixtureCatalog());
      expect(proposal.warning).toBeUndefined();
      expect(proposal.candidates).not.toHaveLength(0);
      expect(proposal.trace.toolCalls).toEqual([
        {
          seq: 1,
          tool: 'get_weather',
          args: '{}',
          ok: false,
          error: 'weather unavailable: the forecast could not be read',
          durationMs: 0,
        },
      ]);
      expect(JSON.parse(toolMessage ?? 'null')).toEqual({
        error: 'weather unavailable: the forecast could not be read',
      });
    });

    it('lets any other error through: a bug is not the model’s to fix', async () => {
      const tool = getWeatherTool(failing(new TypeError('rows is not iterable')));
      await expect(callTool(tool, {})).rejects.toThrow('rows is not iterable');
    });
  });
});

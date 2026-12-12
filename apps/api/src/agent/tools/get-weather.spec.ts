import { describe, expect, it, vi } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import {
  REQUEST,
  SAT,
  SUN,
  callTool,
  errorOf,
  itBehavesAsATool,
  resultOf,
  runContext,
  throughAgent,
  weatherSource,
} from '../../../test/helpers/tool-harness';
import { forecastWindowSource } from '../../weather/forecast-window';
import { WeatherError, type WeatherSource } from '../../weather/weather-source';
import { dispatchToolCall } from '../tool';
import { getWeatherTool } from './get-weather';

const MON = '2026-12-14';
const hours = (set: Record<number, number> = {}) =>
  Array.from({ length: 24 }, (_, h) => set[h] ?? null);

describe('get_weather', () => {
  itBehavesAsATool(() => getWeatherTool(weatherSource()), {
    name: 'get_weather',
    valid: { date: SAT },
    invalid: { args: { date: '12/12/2026' }, field: 'date' },
    catalog: fixtureCatalog(),
  });

  it('gives the 24 hours of the date asked, null where there is no row, the limit and no holiday', async () => {
    // A source that answers more than it was asked: Sunday was not asked for, and hour 24 is not
    // an hour (rule 5 never reads it).
    const rows = [
      { date: SAT, hour: 14, rainChancePct: 80 },
      { date: SAT, hour: 24, rainChancePct: 99 },
      { date: SAT, hour: 0, rainChancePct: 5 },
      { date: SUN, hour: 14, rainChancePct: 61 },
    ];
    const weather: WeatherSource = { hourly: () => Promise.resolve(rows), holidays: () => [] };

    expect(await resultOf(getWeatherTool(weather), { date: SAT })).toEqual({
      date: SAT,
      rainChancePct: hours({ 0: 5, 14: 80 }),
      outdoorLimitPct: 60,
      holiday: null,
    });
  });

  it('gives one hour when `hour` is set, null when it has no row', async () => {
    const weather = weatherSource([{ date: SUN, hour: 14, rainChancePct: 61 }]);
    expect(await resultOf(getWeatherTool(weather), { date: SUN, hour: 14 })).toEqual({
      date: SUN,
      hour: 14,
      rainChancePct: 61,
      outdoorLimitPct: 60,
      holiday: null,
    });
    expect(await resultOf(getWeatherTool(weather), { date: SUN, hour: 0 })).toMatchObject({
      hour: 0,
      rainChancePct: null,
    });
  });

  it('asks the source for the date asked only, with the run’s deadline', async () => {
    const weather = weatherSource();
    const deadline = new AbortController().signal;

    await dispatchToolCall(
      [getWeatherTool(weather)],
      { id: 'c1', name: 'get_weather', arguments: JSON.stringify({ date: SUN }) },
      runContext(),
      deadline,
    );

    expect(weather.hourly).toHaveBeenCalledWith([SUN], deadline);
  });

  it('refuses a date the rain rule does not read for this run, naming the run’s dates', async () => {
    expect(await errorOf(getWeatherTool(weatherSource()), { date: MON })).toBe(
      `${MON} is not a date of this run: ${SAT}, ${SUN}`,
    );
  });

  it('takes the next date too when the day ends past 24:00, as the rain rule reads it', async () => {
    const weather = weatherSource([{ date: MON, hour: 0, rainChancePct: 90 }]);
    const late = runContext({ request: { ...REQUEST, dayEnd: '25:00' } });

    expect(await resultOf(getWeatherTool(weather), { date: MON }, late)).toMatchObject({
      date: MON,
      rainChancePct: hours({ 0: 90 }),
    });
  });

  it('takes the eval’s arguments only: a real date, and an hour from 0 to 23', async () => {
    const tool = getWeatherTool(weatherSource());
    expect(await errorOf(tool, {})).toMatch(/^invalid arguments: date: /);
    expect(await errorOf(tool, { date: '2026-02-31' })).toMatch(/^invalid arguments: date: /);
    expect(await errorOf(tool, { date: SAT, hour: 24 })).toMatch(/^invalid arguments: hour: /);
    expect(await errorOf(tool, { date: SAT, hour: -1 })).toMatch(/^invalid arguments: hour: /);
    expect(await errorOf(tool, { date: SAT, hour: 1.5 })).toMatch(/^invalid arguments: hour: /);
    expect(await errorOf(tool, { dates: [SAT] })).toContain('Unrecognized key: "dates"');
  });

  it('keeps the higher of two rows for one hour, in either order, as the rain rule does', async () => {
    const weather = weatherSource([
      { date: SAT, hour: 10, rainChancePct: 70 },
      { date: SAT, hour: 10, rainChancePct: 20 },
      { date: SUN, hour: 10, rainChancePct: 20 },
      { date: SUN, hour: 10, rainChancePct: 70 },
    ]);
    for (const date of [SAT, SUN]) {
      expect(await resultOf(getWeatherTool(weather), { date })).toMatchObject({
        rainChancePct: hours({ 10: 70 }),
      });
    }
  });

  it('answers from the source it was built with: over the forecast window, nothing past asOf + 6', async () => {
    // T2.1 builds the tools per request over forecastWindowSource; the tool must not read around it.
    const rows = [
      { date: SAT, hour: 9, rainChancePct: 90 },
      { date: SUN, hour: 9, rainChancePct: 90 },
    ];
    const windowed = forecastWindowSource(weatherSource(rows), '2026-12-06');

    expect(await resultOf(getWeatherTool(windowed), { date: SAT })).toMatchObject({
      rainChancePct: hours({ 9: 90 }),
    });
    expect(await resultOf(getWeatherTool(windowed), { date: SUN })).toMatchObject({
      rainChancePct: hours(),
    });
  });

  describe('public holidays (D9)', () => {
    const NEW_YEAR_EVE = '2026-12-31';
    const NEW_YEAR = '2027-01-01';

    it('names the public holiday of the date asked, and none for another date', async () => {
      const ctx = runContext({ request: { ...REQUEST, dates: [NEW_YEAR_EVE, NEW_YEAR] } });
      const tool = getWeatherTool(weatherSource());
      expect(await resultOf(tool, { date: NEW_YEAR }, ctx)).toMatchObject({
        holiday: 'Tết Dương lịch (New Year’s Day)',
      });
      expect(await resultOf(tool, { date: NEW_YEAR_EVE }, ctx)).toMatchObject({ holiday: null });
    });

    it('names it for the next date too when the day ends past 24:00', async () => {
      const ctx = runContext({
        request: { ...REQUEST, dates: [NEW_YEAR_EVE], dayEnd: '25:00' },
      });
      expect(
        await resultOf(getWeatherTool(weatherSource()), { date: NEW_YEAR }, ctx),
      ).toMatchObject({ holiday: 'Tết Dương lịch (New Year’s Day)' });
    });

    it('gives the weather source’s holiday, asked for the date asked', async () => {
      const weather = weatherSource();
      weather.holidays.mockReturnValue([{ date: SAT, name: 'A holiday of the data folder' }]);
      expect(await resultOf(getWeatherTool(weather), { date: SAT })).toMatchObject({
        holiday: 'A holiday of the data folder',
      });
      expect(weather.holidays).toHaveBeenCalledWith([SAT]);
    });

    it('tells the model a holiday changes no opening hours', () => {
      expect(getWeatherTool(weatherSource()).description).toContain(
        'A public holiday does not change opening hours',
      );
    });
  });

  it('gives all nulls beyond the forecast', async () => {
    expect(await resultOf(getWeatherTool(weatherSource()), { date: SUN })).toEqual({
      date: SUN,
      rainChancePct: hours(),
      outdoorLimitPct: 60,
      holiday: null,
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
        expect(await callTool(tool, { date: SAT })).toEqual({
          ok: false,
          error: 'weather unavailable: the forecast could not be read',
        });
      });
    }

    it('through the agent: the call is logged as failed, the model is told, and the run goes on', async () => {
      const tool = getWeatherTool(
        failing(new WeatherError('The weather service did not answer', true)),
      );
      const args = JSON.stringify({ date: SAT });
      const { proposal, toolMessage } = await throughAgent(tool, args, fixtureCatalog());
      expect(proposal.warning).toBeUndefined();
      expect(proposal.candidates).not.toHaveLength(0);
      expect(proposal.trace.toolCalls).toEqual([
        {
          seq: 1,
          tool: 'get_weather',
          args,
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
      await expect(callTool(tool, { date: SAT })).rejects.toThrow('rows is not iterable');
    });
  });
});

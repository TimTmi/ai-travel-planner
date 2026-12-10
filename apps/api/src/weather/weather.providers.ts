import type { Provider } from '@nestjs/common';
import { openMeteoWeatherSource } from './open-meteo';
import { WEATHER_SOURCE } from './weather-source';

/**
 * The live forecast as WEATHER_SOURCE, for the module that serves the plan-run endpoints (B7), with
 * agentProviders. Nothing imports it yet. It needs no key and no environment variable. Test apps
 * must override WEATHER_SOURCE with a fake (test-app.ts), as they do MODEL_CLIENT: the global fetch
 * fails in tests, so the live source would fail every confirm, edit and Save.
 */
export const liveWeatherProvider: Provider = {
  provide: WEATHER_SOURCE,
  useFactory: openMeteoWeatherSource,
};

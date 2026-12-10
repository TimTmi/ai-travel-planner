import type { Provider } from '@nestjs/common';
import { PLACE_CATALOG, type PlaceCatalog } from '../catalog/place-catalog';
import { fireworksFromEnv } from '../model/fireworks';
import { MODEL_CLIENT, type ModelClient } from '../model/model-client';
import { WEATHER_SOURCE, type WeatherSource } from '../weather/weather-source';
import { AGENT_SERVICE } from './agent-service';
import { ModelAgentService } from './model-agent.service';
import { systemClock } from './run-clock';
import { agentTools } from './tools';

/**
 * The real agent, for the module that serves the plan-run endpoints (B7). Nothing imports these
 * yet. The importing module also provides PLACE_CATALOG (B6) and WEATHER_SOURCE (A7:
 * liveWeatherProvider). MODEL_CLIENT reads FIREWORKS_API_KEY when the module is built, so the
 * contract tests must override it (test-app.ts) and the host must have the key. They must override
 * WEATHER_SOURCE with a fake too: the global fetch fails in tests (no-network.ts), so the live source
 * would fail every confirm, edit and Save. The seven tools read the same catalog and weather.
 */
export const agentProviders: Provider[] = [
  { provide: MODEL_CLIENT, useFactory: fireworksFromEnv },
  {
    provide: AGENT_SERVICE,
    useFactory: (model: ModelClient, catalog: PlaceCatalog, weather: WeatherSource) =>
      new ModelAgentService({
        model,
        catalog,
        weather,
        tools: agentTools({ catalog, weather }),
        clock: systemClock,
      }),
    inject: [MODEL_CLIENT, PLACE_CATALOG, WEATHER_SOURCE],
  },
];

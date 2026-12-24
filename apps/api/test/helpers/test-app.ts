import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types';
import { AGENT_SERVICE, type AgentService } from '../../src/agent/agent-service';
import { AppModule } from '../../src/app.module';
import { APP_OPTIONS, configureApp } from '../../src/app.options';
import { PLACE_CATALOG, type PlaceCatalog } from '../../src/catalog/place-catalog';
import { MODEL_CLIENT, type ModelClient } from '../../src/model/model-client';
import { PrismaService } from '../../src/prisma.service';
import { WEATHER_SOURCE, type WeatherSource } from '../../src/weather/weather-source';
import { FakeModel } from './fake-model';
import { createLocalAuthEnv, type LocalAuthEnv } from './test-auth';

export interface TestAppOptions {
  corsOrigin?: string;
  catalog?: PlaceCatalog;
  agentService?: AgentService;
  modelClient?: ModelClient;
  weatherSource?: WeatherSource;
}

export interface TestAppHarness {
  app: INestApplication<App>;
  prisma: PrismaService;
  auth: LocalAuthEnv;
  resetDatabase(): Promise<void>;
  close(): Promise<void>;
}

const DEFAULT_OFFLINE_WEATHER: WeatherSource = {
  hourly: () => Promise.resolve([]),
  holidays: () => [],
};

export async function createTestApp(options?: TestAppOptions): Promise<TestAppHarness> {
  const auth = await createLocalAuthEnv();
  const builder = Test.createTestingModule({
    imports: [AppModule],
  });
  builder.overrideProvider(MODEL_CLIENT).useValue(options?.modelClient ?? new FakeModel([]));
  builder
    .overrideProvider(WEATHER_SOURCE)
    .useValue(options?.weatherSource ?? DEFAULT_OFFLINE_WEATHER);
  if (options?.catalog) {
    builder.overrideProvider(PLACE_CATALOG).useValue(options.catalog);
  }
  if (options?.agentService) {
    builder.overrideProvider(AGENT_SERVICE).useValue(options.agentService);
  }
  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>(APP_OPTIONS);
  configureApp(app, options?.corsOrigin ?? process.env['CORS_ORIGIN']);
  await app.init();

  const prisma = app.get(PrismaService);

  const resetDatabase = async (): Promise<void> => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE stop_reports, companion_match_cache, model_prompts, tool_calls, plans, agent_runs, group_members, groups, users RESTART IDENTITY CASCADE',
    );
  };

  const close = async (): Promise<void> => {
    await app.close();
    auth.restore();
  };

  return { app, prisma, auth, resetDatabase, close };
}

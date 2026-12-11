import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { APP_OPTIONS, configureApp } from '../../src/app.options';
import { PLACE_CATALOG, type PlaceCatalog } from '../../src/catalog/place-catalog';
import { PrismaService } from '../../src/prisma.service';
import { createLocalAuthEnv, type LocalAuthEnv } from './test-auth';

export interface TestAppOptions {
  corsOrigin?: string;
  catalog?: PlaceCatalog;
}

export interface TestAppHarness {
  app: INestApplication<App>;
  prisma: PrismaService;
  auth: LocalAuthEnv;
  resetDatabase(): Promise<void>;
  close(): Promise<void>;
}

export async function createTestApp(options?: TestAppOptions): Promise<TestAppHarness> {
  const auth = await createLocalAuthEnv();
  const builder = Test.createTestingModule({
    imports: [AppModule],
  });
  if (options?.catalog) {
    builder.overrideProvider(PLACE_CATALOG).useValue(options.catalog);
  }
  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>(APP_OPTIONS);
  configureApp(app, options?.corsOrigin ?? process.env['CORS_ORIGIN']);
  await app.init();

  const prisma = app.get(PrismaService);

  const resetDatabase = async (): Promise<void> => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE model_prompts, tool_calls, plans, agent_runs, group_members, groups, users RESTART IDENTITY CASCADE',
    );
  };

  const close = async (): Promise<void> => {
    await app.close();
    auth.restore();
  };

  return { app, prisma, auth, resetDatabase, close };
}

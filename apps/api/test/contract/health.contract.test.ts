import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { MODEL_CLIENT } from '../../src/model/model-client';
import { WEATHER_SOURCE } from '../../src/weather/weather-source';
import { FakeModel } from '../helpers/fake-model';

// Runs the real app against the real database from DATABASE_URL.
describe('GET /health', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MODEL_CLIENT)
      .useValue(new FakeModel([]))
      .overrideProvider(WEATHER_SOURCE)
      .useValue({ hourly: () => Promise.resolve([]), holidays: () => [] })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('answers 200 with status ok when the database is reachable', async () => {
    const res = await request(app.getHttpServer()).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

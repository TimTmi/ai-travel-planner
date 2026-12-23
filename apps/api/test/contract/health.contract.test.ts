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
describe('GET /health and GET /version', () => {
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

  it('GET /version answers 200 with the commit and the start time, without a token', async () => {
    const res = await request(app.getHttpServer()).get('/version');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    const body = res.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['commit', 'startedAt']);
    expect(body['commit'] === null || typeof body['commit'] === 'string').toBe(true);
    expect(new Date(String(body['startedAt'])).toISOString()).toBe(body['startedAt']);
  });
});

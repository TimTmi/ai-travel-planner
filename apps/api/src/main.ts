import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { APP_OPTIONS, configureApp } from './app.options';
import './env';
import { resolveApiPort } from './http/port';
import { NestJsonLogger } from './observability/logger';
import { startTelemetry } from './observability/telemetry';

async function bootstrap(): Promise<void> {
  // Before Nest starts, so its first lines and every span and metric are exported (D14).
  startTelemetry();
  const app = await NestFactory.create(AppModule, { ...APP_OPTIONS, logger: new NestJsonLogger() });
  configureApp(app);
  app.enableShutdownHooks();
  await app.listen(resolveApiPort(process.env), '0.0.0.0');
}

void bootstrap();

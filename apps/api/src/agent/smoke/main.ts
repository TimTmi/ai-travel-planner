import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { loadCatalog } from '../../catalog/load-catalog';
import { fireworksFromEnv } from '../../model/fireworks';
import { fileWeatherSource } from '../../weather/file-weather-source';
import { systemClock } from '../run-clock';
import {
  SMOKE_NAMES,
  checkSmokeFiles,
  finishSmoke,
  runSmoke,
  smokeOutPath,
  smokePaths,
  type SmokeName,
} from './smoke-run';

// A9's smoke run against the real model. Never run by a test or CI. The user runs it from apps/api:
//   ./node_modules/.bin/nest build; and node dist/agent/smoke/main.js ordinary   (or long)
// The key comes from the root .env (env.ts). The report goes to the console; the full trace to
// ~/smoke/<request>-<time>.json, outside the repository.

async function main(): Promise<void> {
  const name = process.argv[2];
  if (!SMOKE_NAMES.includes(name as SmokeName)) {
    throw new Error(`Usage: node dist/agent/smoke/main.js ${SMOKE_NAMES.join('|')}`);
  }
  const paths = smokePaths(process.cwd());
  checkSmokeFiles(paths);
  const catalog = loadCatalog(paths.dataDir);
  const weather = fileWeatherSource(paths.weatherFile);
  const model = fireworksFromEnv();

  const result = await runSmoke({ model, catalog, weather, clock: systemClock }, name as SmokeName);
  const out = smokeOutPath(name as SmokeName, homedir(), new Date());
  const secret = process.env.FIREWORKS_API_KEY?.trim();
  const { report, exitCode } = finishSmoke(result, out, secret, (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  });
  console.log(report);
  process.exitCode = exitCode;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exitCode = 1;
});

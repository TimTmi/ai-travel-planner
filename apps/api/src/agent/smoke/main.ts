import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { loadCatalog } from '../../catalog/load-catalog';
import { fireworksFromEnv } from '../../model/fireworks';
import { fileWeatherSource } from '../../weather/file-weather-source';
import { systemClock } from '../run-clock';
import {
  SMOKE_NAMES,
  assertNoSecret,
  checkSmokeFiles,
  formatReport,
  runSmoke,
  smokeOutPath,
  smokePaths,
  smokeTrace,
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
  const report = `${formatReport(result)}\n\ntrace: ${out}`;
  const trace = JSON.stringify(smokeTrace(result), null, 2);
  const secret = process.env.FIREWORKS_API_KEY?.trim();
  assertNoSecret(report, secret);
  assertNoSecret(trace, secret);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, trace);
  console.log(report);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exitCode = 1;
});

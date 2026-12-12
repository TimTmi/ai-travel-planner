#!/usr/bin/env node
// Builds an assembled --data folder outside data/ for running the agent and eval.mjs
// on our own evaluation set (own-eval/requests.jsonl) with our rainy weather.json.
// Never writes into data/ or eval/.
//
// Usage:
//   node own-eval/build-data.mjs [--out <dir>]
//
// Defaults to .cache/own-eval-data (gitignored).

import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '..');
const SOURCE_DATA_DIR = join(REPO_ROOT, 'data');
const OWN_WEATHER_FILE = join(SCRIPT_DIR, 'weather.json');
const DEFAULT_OUT_DIR = join(REPO_ROOT, '.cache', 'own-eval-data');

const PUBLISHED_PLACE_FILES = ['places.json', 'menu_items.json', 'travel_time_matrix.json'];

function isInsideOrSame(target, parent) {
  const rel = relative(parent, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function parseOutDir(argv) {
  let outArg = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log('Usage: node own-eval/build-data.mjs [--out <dir>]');
      process.exit(0);
    }
    if (arg === '--out') {
      if (i + 1 >= argv.length) {
        console.error('error: --out requires a directory path');
        process.exit(2);
      }
      outArg = argv[i + 1];
      i += 1;
      continue;
    }
    console.error(`error: unknown argument ${arg}`);
    process.exit(2);
  }
  return outArg ? resolve(process.cwd(), outArg) : DEFAULT_OUT_DIR;
}

const outDir = parseOutDir(process.argv.slice(2));

for (const protectedFolder of ['data', 'eval']) {
  const protectedPath = join(REPO_ROOT, protectedFolder);
  if (isInsideOrSame(outDir, protectedPath)) {
    console.error(
      `error: refusing to write into published "${protectedFolder}/" directory (${outDir})`,
    );
    process.exit(2);
  }
}

for (const file of PUBLISHED_PLACE_FILES) {
  const src = join(SOURCE_DATA_DIR, file);
  if (!existsSync(src)) {
    console.error(`error: missing source file ${src}`);
    process.exit(2);
  }
}
if (!existsSync(OWN_WEATHER_FILE)) {
  console.error(`error: missing weather file ${OWN_WEATHER_FILE}`);
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
for (const file of PUBLISHED_PLACE_FILES) {
  copyFileSync(join(SOURCE_DATA_DIR, file), join(outDir, file));
}
copyFileSync(OWN_WEATHER_FILE, join(outDir, 'weather.json'));

console.log(`Built own-eval data directory at: ${outDir}`);
console.log(`Check with: node eval/eval.mjs --data "${outDir}" --check-data`);

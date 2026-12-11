import type { Provider } from '@nestjs/common';
import { join, resolve } from 'node:path';
import { loadCatalog } from './load-catalog';
import { PLACE_CATALOG } from './place-catalog';

const REPO_ROOT = resolve(__dirname, '../../../..');

/** Resolves DATA_DIR relative to the repository root, defaulting to `<repo>/data`. */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env['DATA_DIR']?.trim();
  if (configured) {
    return resolve(REPO_ROOT, configured);
  }
  return join(REPO_ROOT, 'data');
}

export const catalogProvider: Provider = {
  provide: PLACE_CATALOG,
  useFactory: () => loadCatalog(resolveDataDir()),
};

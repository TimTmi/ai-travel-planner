import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../../..');

/**
 * The product owners' data (`data/`) and the class eval (`eval/`) are kept byte for byte as
 * published: an edited file scores 0 on the eval criterion of PA#3 and PA#4. Each folder's
 * SHA256SUMS lists every file in it, so an edit, an added file or a removed file turns CI red.
 */
describe.each(['data', 'eval'])('the published %s/ folder', (folder) => {
  const dir = join(REPO_ROOT, folder);
  const listed = readFileSync(join(dir, 'SHA256SUMS'), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [, hash, path] = /^([0-9a-f]{64}) {2}(.+)$/.exec(line) ?? [];
      if (!hash || !path) throw new Error(`${folder}/SHA256SUMS: unreadable line "${line}"`);
      return { hash, path };
    });

  it('has every file unchanged', () => {
    for (const { hash, path } of listed) {
      const actual = createHash('sha256')
        .update(readFileSync(join(dir, path)))
        .digest('hex');
      expect(actual, `${folder}/${path}`).toBe(hash);
    }
  });

  it('has no file that SHA256SUMS does not list', () => {
    const onDisk = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((path) => statSync(join(dir, path)).isFile())
      .map((path) => path.split(sep).join('/'))
      .filter((path) => path !== 'SHA256SUMS');
    expect(onDisk.sort()).toEqual(listed.map(({ path }) => path).sort());
  });
});

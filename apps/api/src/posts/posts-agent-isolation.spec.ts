import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Rule P3 (brief section 3 & PA#5 B2): promotional posts never reach or influence the AI planning
// agent. Combined with agent.providers.spec.ts pinning the 7 tools, this verifies nothing under
// apps/api/src/agent/ imports or touches the posts module or promotional posts.

const AGENT_DIR = resolve(__dirname, '../agent');

function listTsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listTsFiles(full);
    return /\.ts$/.test(entry.name) && !entry.name.endsWith('.spec.ts') ? [full] : [];
  });
}

describe('Rule P3: agent module imports nothing from posts', () => {
  const files = listTsFiles(AGENT_DIR);

  it('finds agent source files to guard', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s does not import posts or query promotional posts', (file) => {
    const source = readFileSync(file, 'utf8');
    expect(source).not.toMatch(/from\s+['"][^'"]*\/posts(?:\/|['"])/);
    expect(source).not.toMatch(/\bPostsService\b|\bpost_likes\b|\bpost_comments\b/);
    expect(source).not.toMatch(/prisma\.post\b/);
  });
});

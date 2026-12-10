import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RunLogService } from '../../src/run-log/run-log.service';
import {
  CREATOR,
  GROUP_ID,
  MADE_UP_GROUP,
  MADE_UP_USER,
  PEOPLE,
  carelessRequest,
  fixtureText,
  runWithPeople,
  secrets,
} from '../helpers/pii-run';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

// The run log's no-PII check (A8) on the database: a whole run, with members built carelessly from
// rows carrying names, emails and user ids, goes through RunLogService as B7 calls it (start, then
// record after each stage, a failed one included), and is read back from the tables. Of the
// columns holding content, only agent_runs.member_map may hold user ids (plan-runs.md §2; the keys
// created_by, group_id and run_id hold ids too), and nothing anywhere holds a name or an email. A5's "what reaches the model" and the tool specs check the prompts themselves; this
// checks what the log keeps, from start to the last stage.

describe('the run log on the database: no name, email, user id, group id or run id', () => {
  let harness: TestAppHarness;
  let log: RunLogService;

  beforeAll(async () => {
    harness = await createTestApp();
    log = new RunLogService(harness.prisma);
  });

  beforeEach(async () => {
    await harness.resetDatabase();
    await harness.prisma.user.createMany({ data: PEOPLE.map((p) => ({ id: p.userId })) });
    await harness.prisma.group.create({
      data: { id: GROUP_ID, totalVnd: 4_000_000n, createdBy: CREATOR },
    });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('means something: the input carries them, the fixture does not, the model makes up its own', () => {
    const people = JSON.stringify(carelessRequest());
    for (const p of PEOPLE) {
      expect(people).toContain(p.name);
      expect(people).toContain(p.email);
    }
    const fixture = fixtureText();
    for (const secret of secrets()) {
      expect(fixture).not.toContain(secret);
      expect(MADE_UP_USER).not.toContain(secret);
      expect(MADE_UP_GROUP).not.toContain(secret);
    }
  });

  it('stores none of them, and member_map holds only labels and user ids', async () => {
    const { request, memberMap } = carelessRequest();
    const runId = await log.start({ groupId: GROUP_ID, createdBy: CREATOR, request, memberMap });
    const run = await runWithPeople(runId);
    for (const { stage, outcome } of run.stages) {
      await harness.prisma.$transaction((tx) => log.record(runId, stage, outcome, tx));
    }

    const prompts = await harness.prisma.modelPrompt.findMany({
      where: { runId },
      orderBy: { seq: 'asc' },
      select: { content: true },
    });
    const calls = await harness.prisma.toolCall.findMany({
      where: { runId },
      orderBy: { seq: 'asc' },
      select: { tool: true, args: true, error: true },
    });
    const [row] = await harness.prisma.$queryRaw<
      { request: string; warning: string | null; violations: string; memberMap: string }[]
    >`
      SELECT request::text AS request, warning::text AS warning,
             violations_blocked::text AS violations, member_map::text AS "memberMap"
      FROM agent_runs WHERE id = ${runId}::uuid`;

    // The whole run is in the log, so there is everything to check.
    const sentPrompts = run.stages.flatMap((s) => s.outcome.trace.prompts);
    expect(prompts.map((p) => p.content)).toEqual(sentPrompts);
    expect(calls.map((c) => [c.tool, c.error === null])).toEqual([
      ['get_profile', true],
      ['search_places', true],
      ['get_profile', false],
      ['search_places', false],
      ['get_menu', true],
      ['get_weather', true],
      ['validate_plan', true],
    ]);
    expect(calls[2]?.args).toBe(JSON.stringify({ userId: MADE_UP_USER }));
    expect(calls[3]?.args).toBe(JSON.stringify({ groupId: MADE_UP_GROUP }));
    const contents = prompts
      .map((p) => (JSON.parse(p.content) as { content: string }).content)
      .join('\n');
    expect(contents).toContain('"member":"m1","interests":["food","street_food"]');
    expect(contents).toContain('Bảo tàng Chứng tích Chiến tranh');
    expect(JSON.parse(row?.violations ?? '[]')).toHaveLength(2);

    const stored = {
      request: row?.request ?? '',
      prompts: prompts.map((p) => p.content).join('\n'),
      args: calls.map((c) => c.args).join('\n'),
      errors: calls.map((c) => c.error ?? '').join('\n'),
      warning: row?.warning ?? '',
      violationsBlocked: row?.violations ?? '',
    };
    for (const [where, text] of Object.entries(stored)) {
      for (const secret of secrets(runId)) {
        expect(text, `${secret} in the stored ${where}`).not.toContain(secret);
      }
    }

    // Le's id sorts first, so Le is m1.
    expect(JSON.parse(row?.memberMap ?? '[]')).toEqual([
      { label: 'm1', userId: PEOPLE[1].userId },
      { label: 'm2', userId: PEOPLE[0].userId },
    ]);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../test/helpers/fake-clock';
import { FakeModel } from '../../test/helpers/fake-model';
import { FIXTURE_DATA_DIR, fixtureCatalog } from '../../test/helpers/fixture';
import {
  CREATOR,
  GROUP_ID,
  PEOPLE,
  carelessRequest,
  runWithPeople,
} from '../../test/helpers/pii-run';
import { installTestTelemetry, type TestTelemetry } from '../../test/helpers/telemetry';
import { resolve } from 'node:path';
import { AgentFailure } from '../agent/agent-service';
import { ModelAgentService } from '../agent/model-agent.service';
import { agentTools } from '../agent/tools';
import { ModelError, type ModelReply } from '../model/model-client';
import { fileWeatherSource } from '../weather/file-weather-source';
import { errorFields, logger } from './logger';
import { inRunStage } from './run-trace';

// PA#5 D15 and criterion 3: no email, display name, user id or FIREWORKS_API_KEY value ever reaches
// a span (name, attribute, status, event), a log line on stdout, a log record sent to Loki or a
// metric's attributes, even when the request carries members' rows and the model writes them back.
// A run's own id and its group's id are allowed: they are how a run is found.

const RUN_ID = '5e1d7c3a-9b2f-4a6e-8d0c-1f3b5a7c9e2d';
// Low entropy on purpose: a made-up key that secret scanners do not take for a real one.
const KEY = 'fw-test-key-test-key-test-key';

/** What must never be sent anywhere: every person's id, name, email and email name, and the key. */
const FORBIDDEN = [
  ...PEOPLE.flatMap((p) => [p.userId, p.name, p.email, p.email.split('@')[0] ?? p.email]),
  KEY,
];

let telemetry: TestTelemetry;
let stdout: string[];

beforeEach(() => {
  vi.stubEnv('FIREWORKS_API_KEY', KEY);
  telemetry = installTestTelemetry();
  stdout = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await telemetry.uninstall();
});

/** Every text the telemetry would send, each with where it came from. */
async function everythingSent(): Promise<{ where: string; text: string }[]> {
  const out: { where: string; text: string }[] = [];
  for (const span of telemetry.spans.getFinishedSpans()) {
    const where = `span ${span.name}`;
    out.push({ where, text: span.name });
    out.push({ where, text: JSON.stringify(span.attributes) });
    out.push({ where, text: span.status.message ?? '' });
    out.push({ where, text: JSON.stringify(span.events) });
    out.push({ where, text: JSON.stringify(span.resource.attributes) });
  }
  for (const record of telemetry.logs.getFinishedLogRecords()) {
    out.push({ where: 'log record', text: String(record.body) });
    out.push({ where: 'log record', text: JSON.stringify(record.attributes) });
  }
  for (const line of stdout) out.push({ where: 'stdout', text: line });
  const { resourceMetrics } = await telemetry.metrics.collect();
  for (const metric of resourceMetrics.scopeMetrics.flatMap((s) => s.metrics)) {
    for (const point of metric.dataPoints) {
      out.push({
        where: `metric ${metric.descriptor.name}`,
        text: JSON.stringify(point.attributes),
      });
    }
  }
  return out;
}

async function expectNothingForbidden(): Promise<void> {
  const sent = await everythingSent();
  expect(sent.length).toBeGreaterThan(0);
  const leaks = sent.flatMap(({ where, text }) =>
    FORBIDDEN.filter((secret) => text.includes(secret)).map((secret) => `${where}: ${secret}`),
  );
  expect(leaks).toEqual([]);
}

describe('no personal data or key in traces, logs or metrics', () => {
  it('holds for a whole run whose request carries the members’ rows', async () => {
    await inRunStage({ runId: RUN_ID, groupId: GROUP_ID }, 'propose', () => runWithPeople(RUN_ID));
    const names = new Set(telemetry.spans.getFinishedSpans().map((s) => s.name));
    expect([...names].sort()).toEqual(
      ['model_call', 'repair_round', 'stage', 'tool_call', 'validate_plan'].sort(),
    );
    await expectNothingForbidden();
  });

  it('holds when the model writes names, emails and the key into tool names, arguments and text', async () => {
    const [person] = PEOPLE;
    const usage = { inputTokens: 100, outputTokens: 10 };
    const call = (name: string, args: string, id: string): ModelReply => ({
      text: `${person.name} <${person.email}> ${KEY}`,
      toolCalls: [{ id, name, arguments: args }],
      finishReason: 'tool_calls',
      usage,
    });
    const model = new FakeModel([
      call(person.email, '{}', 'c1'), // a tool named with an email
      call('get_profile', JSON.stringify({ member: person.name, key: KEY }), 'c2'),
      call('search_places', `${person.email} ${KEY}`, 'c3'), // arguments that are not JSON
      () => {
        throw new ModelError('http', `HTTP 401 for ${person.email} with ${KEY}`, { status: 401 });
      },
    ]);
    const catalog = fixtureCatalog();
    const weather = fileWeatherSource(resolve(FIXTURE_DATA_DIR, 'weather.json'));
    const service = new ModelAgentService({
      model,
      catalog,
      weather,
      tools: agentTools({ catalog, weather }),
      clock: new FakeClock(),
    });

    await inRunStage({ runId: RUN_ID, groupId: GROUP_ID }, 'propose', async () => {
      const failure = await service
        .propose({ userId: CREATOR, groupId: GROUP_ID, runId: RUN_ID }, carelessRequest().request)
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(AgentFailure);
      // As the plan-run endpoints log a failed stage: the error's name and message.
      logger.warn('plan_run.failed', { error: errorFields((failure as AgentFailure).cause) });
    });

    expect(telemetry.spans.getFinishedSpans().filter((s) => s.name === 'tool_call')).toHaveLength(
      3,
    );
    expect(stdout.join('')).toContain('plan_run.failed');
    await expectNothingForbidden();
  });
});

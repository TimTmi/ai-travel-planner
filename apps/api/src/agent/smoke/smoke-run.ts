import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { PlaceCatalog } from '../../catalog/place-catalog';
import { toScheduleJson } from '../../domain/schedule.schema';
import type { MemberBudget, PlanRequest } from '../../domain/types';
import {
  ModelError,
  type ModelClient,
  type ModelFinishReason,
  type ModelReply,
  type ModelRequest,
} from '../../model/model-client';
import type { WeatherSource } from '../../weather/weather-source';
import {
  AgentFailure,
  type AgentSession,
  type AgentTrace,
  type AgentUsage,
  type Draft,
  type Proposal,
} from '../agent-service';
import { readAnswer } from '../answer';
import { ModelAgentService } from '../model-agent.service';
import type { RunClock } from '../run-clock';
import { agentTools } from '../tools';

// A9's smoke run: one group request through the real agent, both stages, to see how the model uses
// the tools. Not a test and not in CI: only main.ts calls the real model, and only the user runs
// it. Everything here also runs with FakeModel (smoke-run.spec.ts). It ships in dist/ as code the
// app never imports. The first confirmation is made by code (chooseConfirmation); no plan is saved.

export const SMOKE_NAMES = ['ordinary', 'long'] as const;
export type SmokeName = (typeof SMOKE_NAMES)[number];

const MEMBERS: MemberBudget[] = [
  { label: 'm1', capVnd: 600_000, interests: ['history', 'culture', 'architecture'] },
  { label: 'm2', capVnd: 350_000, interests: ['food', 'street_food', 'nightlife'] },
  { label: 'm3', capVnd: null, interests: ['photography', 'view', 'art'] },
];

/**
 * 2027-01-01 is a Friday and a public holiday, with 80% rain at 14:00–17:00 (hours 14, 15 and 16)
 * in the fixture's weather. The ordinary day decides the verdict; the long day, past midnight, is reported apart.
 */
export const SMOKE_REQUESTS: Record<SmokeName, PlanRequest> = {
  ordinary: {
    dates: ['2027-01-01'],
    dayStart: '13:00',
    dayEnd: '22:00',
    start: { placeId: 'p017' },
    groupTotalVnd: 1_000_000,
    members: MEMBERS,
  },
  long: {
    dates: ['2027-01-01'],
    dayStart: '09:00',
    dayEnd: '25:00',
    start: { placeId: 'p017' },
    groupTotalVnd: 1_000_000,
    members: MEMBERS,
  },
};

/** Made-up ids: the session never reaches the model, and no real account is named. */
export const SMOKE_SESSION: AgentSession = {
  userId: '00000000-0000-4000-8000-000000000001',
  groupId: '00000000-0000-4000-8000-000000000002',
  runId: '00000000-0000-4000-8000-000000000003',
};

/** Where the script reads, from the folder it runs in (apps/api), not from where it was built. */
export function smokePaths(cwd: string) {
  return {
    dataDir: resolve(cwd, '../../data'),
    weatherFile: resolve(cwd, 'test/fixtures/data/weather.json'),
  };
}

/** Stops before anything runs when a file the run reads is missing. */
export function checkSmokeFiles(paths: ReturnType<typeof smokePaths>): void {
  const needed = [
    ...['places.json', 'menu_items.json', 'travel_time_matrix.json'].map((f) =>
      join(paths.dataDir, f),
    ),
    paths.weatherFile,
  ];
  const missing = needed.filter((path) => !existsSync(path));
  if (missing.length > 0) {
    throw new Error(`Missing ${missing.join(', ')}. Run the smoke script from apps/api.`);
  }
}

/** One file per run, under ~/smoke/, named after the request and the time. */
export function smokeOutPath(name: SmokeName, home: string, at: Date): string {
  const time = at.toISOString().slice(0, 19).replaceAll(':', '-');
  return join(home, 'smoke', `${name}-${time}.json`);
}

/**
 * The run's output: the report to print and the trace, written to `out` by `write`. Both are checked
 * for the key before anything is written. The exit code is 1 when a stage failed.
 */
export function finishSmoke(
  result: SmokeResult,
  out: string,
  secret: string | undefined,
  write: (path: string, text: string) => void,
): { report: string; exitCode: 0 | 1 } {
  const report = `${formatReport(result)}\n\ntrace: ${out}`;
  const trace = JSON.stringify(smokeTrace(result), null, 2);
  assertNoSecret(report, secret);
  assertNoSecret(trace, secret);
  write(out, trace);
  return { report, exitCode: result.failure ? 1 : 0 };
}

/** Refuses output that holds the key. The client never gives it out; this is the last guard. */
export function assertNoSecret(text: string, secret: string | undefined): void {
  if (secret && text.includes(secret)) {
    throw new Error('The output holds the API key: nothing was printed or written.');
  }
}

export interface ModelCallRecord {
  stage: 'propose' | 'build';
  call: number;
  ms: number;
  /** Whether the call offered the tools: none once the run's tool calls are used up. */
  toolsOffered: boolean;
  finishReason?: ModelFinishReason;
  inputTokens?: number;
  outputTokens?: number;
  text?: string | null;
  toolCalls?: { name: string; arguments: string }[];
  error?: { kind: string; status?: number; providerDetail?: string; message: string };
}

/**
 * A ModelClient that records every call it passes on: what the agent's trace does not keep (the
 * model's replies, finish reasons, each call's tokens and time). It never sees the key.
 */
export class RecordingModel implements ModelClient {
  stage: 'propose' | 'build' = 'propose';
  readonly calls: ModelCallRecord[] = [];

  constructor(
    private readonly inner: ModelClient,
    private readonly clock: Pick<RunClock, 'now'>,
  ) {}

  get modelId(): string {
    return this.inner.modelId;
  }

  async complete(
    request: ModelRequest,
    signal: AbortSignal,
    onData?: () => void,
  ): Promise<ModelReply> {
    const started = this.clock.now();
    const record: ModelCallRecord = {
      stage: this.stage,
      call: this.calls.length + 1,
      ms: 0,
      toolsOffered: request.tools.length > 0,
    };
    this.calls.push(record);
    try {
      const reply = await this.inner.complete(request, signal, onData);
      record.finishReason = reply.finishReason;
      record.inputTokens = reply.usage.inputTokens;
      record.outputTokens = reply.usage.outputTokens;
      record.text = reply.text;
      record.toolCalls = reply.toolCalls.map((c) => ({ name: c.name, arguments: c.arguments }));
      return reply;
    } catch (error) {
      record.error =
        error instanceof ModelError
          ? {
              kind: error.kind,
              status: error.status,
              providerDetail: error.providerDetail,
              message: error.message,
            }
          : { kind: 'other', message: error instanceof Error ? error.message : String(error) };
      throw error;
    } finally {
      record.ms = Math.round(this.clock.now() - started);
    }
  }
}

/**
 * The user's first confirmation, made by code: pin the ticketed candidate with the highest total
 * score (the highest overall if none is ticketed), and remove the lowest other one.
 */
export function chooseConfirmation(
  proposal: Pick<Proposal, 'candidates'>,
  catalog: Pick<PlaceCatalog, 'get'>,
): { pins: string[]; removals: string[] } {
  const total = (c: Proposal['candidates'][number]) => c.scores.reduce((t, s) => t + s.score, 0);
  const ranked = [...proposal.candidates].sort((a, b) => total(b) - total(a));
  if (ranked.length < 2) return { pins: [], removals: [] };
  const ticketed = ranked.find((c) => (catalog.get(c.placeId)?.ticketPriceVnd ?? 0) > 0);
  const pin = (ticketed ?? ranked[0]!).placeId;
  const removal = [...ranked].reverse().find((c) => c.placeId !== pin)!.placeId;
  return { pins: [pin], removals: [removal] };
}

export interface SmokeResult {
  name: SmokeName;
  request: PlanRequest;
  proposal?: Proposal;
  confirmation?: { pins: string[]; removals: string[] };
  draft?: Draft;
  /** A service failed: the run stops there, with what it did so far. */
  failure?: AgentFailure;
  calls: ModelCallRecord[];
}

export interface SmokeDeps {
  model: ModelClient;
  catalog: PlaceCatalog;
  weather: WeatherSource;
  clock: RunClock;
}

/** Both stages, as B7 runs them, with the same agent, tools and limits. */
export async function runSmoke(
  deps: SmokeDeps,
  name: SmokeName,
  request: PlanRequest = SMOKE_REQUESTS[name],
): Promise<SmokeResult> {
  const model = new RecordingModel(deps.model, deps.clock);
  const { catalog, weather, clock } = deps;
  const service = new ModelAgentService({
    model,
    catalog,
    weather,
    tools: agentTools({ catalog, weather }),
    clock,
  });
  const result: SmokeResult = { name, request, calls: model.calls };
  try {
    result.proposal = await service.propose(SMOKE_SESSION, request);
    result.confirmation = chooseConfirmation(result.proposal, catalog);
    model.stage = 'build';
    result.draft = await service.build(SMOKE_SESSION, {
      request,
      proposal: result.proposal,
      ...result.confirmation,
    });
  } catch (error) {
    if (!(error instanceof AgentFailure)) throw error;
    result.failure = error;
  }
  return result;
}

const ZERO: AgentUsage = {
  toolCalls: 0,
  repairRounds: 0,
  elapsedMs: 0,
  inputTokens: 0,
  outputTokens: 0,
};

/** What one stage used: the run's usage after it, less the run's usage before it. */
function stageUsage(after: AgentUsage, before: AgentUsage): AgentUsage {
  return {
    toolCalls: after.toolCalls - before.toolCalls,
    repairRounds: after.repairRounds - before.repairRounds,
    elapsedMs: after.elapsedMs - before.elapsedMs,
    inputTokens: after.inputTokens - before.inputTokens,
    outputTokens: after.outputTokens - before.outputTokens,
  };
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** The console report: labels, place ids and item ids only, safe to paste. */
export function formatReport(result: SmokeResult): string {
  const { request, proposal, draft, failure } = result;
  const out: string[] = [];
  out.push(
    `=== smoke run: ${result.name} (${request.dates.join(', ')} ${request.dayStart}-${request.dayEnd}, ` +
      `${request.members.length} members) ===`,
  );

  out.push('', 'model calls:');
  for (const c of result.calls) {
    const head = `  #${c.call} ${c.stage} ${c.ms} ms tools ${c.toolsOffered ? 'offered' : 'none'}`;
    if (c.error) {
      const detail = c.error.providerDetail ? ` providerDetail "${c.error.providerDetail}"` : '';
      out.push(
        `${head} ERROR ${c.error.kind}${c.error.status ? ` ${c.error.status}` : ''}: ${c.error.message}${detail}`,
      );
      continue;
    }
    out.push(
      `${head} finish ${c.finishReason} in ${c.inputTokens} out ${c.outputTokens} tool calls ${c.toolCalls?.length ?? 0}`,
    );
    if ((c.toolCalls?.length ?? 0) === 0 && !readAnswer(c.text ?? null).ok) {
      out.push(`    answer that is not JSON: ${JSON.stringify(cut(c.text ?? '', 200))}`);
    }
  }

  if (proposal) {
    out.push('', 'stage 1 (propose):');
    stage(out, proposal.trace, stageUsage(proposal.usage, ZERO), proposal.warning);
    out.push(`  candidates (${proposal.candidates.length}):`);
    for (const c of proposal.candidates) {
      const scores = c.scores.map((s) => `${s.member} ${s.score}`).join(', ');
      out.push(`    ${c.placeId} [${scores}] ${c.scores.map((s) => s.reason).join(' | ')}`);
    }
    for (const f of proposal.frame) {
      out.push(`  frame ${f.date} ${f.timeOfDay}: ${f.placeIds.join(', ')}`);
    }
  }
  if (result.confirmation) {
    const { pins, removals } = result.confirmation;
    out.push(
      '',
      `confirmation (by code): pins [${pins.join(', ')}] removals [${removals.join(', ')}]`,
    );
  }
  if (draft) {
    out.push('', 'stage 2 (build):');
    stage(out, draft.trace, stageUsage(draft.usage, proposal?.usage ?? ZERO), draft.warning);
    out.push('', 'final draft (checked and costed by code):');
    for (const s of toScheduleJson(draft.schedule).stops) {
      const items = Object.entries(s.items)
        .map(([m, ids]) => `${m}: ${ids.join(' ')}`)
        .join('; ');
      out.push(`  ${s.date} ${s.start}-${s.end} ${s.placeId} (${items})`);
    }
    const per = Object.entries(draft.cost.perMemberVnd)
      .map(([m, vnd]) => `${m} ${vnd}`)
      .join(', ');
    out.push(`  cost: ${per}; total ${draft.cost.totalVnd} VND`);
    if (draft.violations.length === 0) out.push('  violations: none');
    for (const v of draft.violations) {
      const where = [v.stopIndex !== undefined && `stop ${v.stopIndex}`, v.member]
        .filter(Boolean)
        .join(' ');
      out.push(`  violation ${v.rule}${where ? ` (${where})` : ''}: ${v.detail}`);
    }
  }
  if (failure) {
    const cause = failure.cause;
    const how =
      cause instanceof ModelError
        ? `model ${cause.kind}${cause.status ? ` ${cause.status}` : ''}${cause.providerDetail ? ` providerDetail "${cause.providerDetail}"` : ''}`
        : 'weather service';
    out.push('', `FAILURE in ${failure.stage}: ${how}, retryable ${failure.retryable}`);
    stage(out, failure.trace, stageUsage(failure.usage, proposal?.usage ?? ZERO), undefined);
  }

  const s1 = proposal ? stageUsage(proposal.usage, ZERO) : undefined;
  const run = failure?.usage ?? draft?.usage ?? proposal?.usage;
  const s2 =
    run && proposal && run !== proposal.usage ? stageUsage(run, proposal.usage) : undefined;
  out.push('', 'tokens:');
  if (s1) out.push(`  stage 1: in ${s1.inputTokens} out ${s1.outputTokens}`);
  if (s2) out.push(`  stage 2: in ${s2.inputTokens} out ${s2.outputTokens}`);
  if (run) {
    out.push(
      `  run: in ${run.inputTokens} out ${run.outputTokens}; tool calls ${run.toolCalls}, ` +
        `repair rounds ${run.repairRounds}, ${(run.elapsedMs / 1000).toFixed(1)} s`,
    );
  }
  return out.join('\n');
}

function stage(
  out: string[],
  trace: AgentTrace,
  usage: AgentUsage,
  warning: { limit: string; message: string } | undefined,
): void {
  out.push('  tool calls:');
  if (trace.toolCalls.length === 0) out.push('    none');
  for (const t of trace.toolCalls) {
    const status = t.ok ? 'ok' : `ERROR ${t.error}`;
    out.push(`    ${t.seq} ${t.tool} ${status} ${t.durationMs} ms args ${cut(t.args, 200)}`);
  }
  out.push(`  repair rounds: ${trace.repairRounds}`);
  trace.blocked.forEach((problems, i) => {
    out.push(`  blocked answer ${i + 1}: ${cut(JSON.stringify(problems), 600)}`);
  });
  out.push(`  warning: ${warning ? `${warning.limit}: ${warning.message}` : 'none'}`);
  out.push(
    `  this stage: ${usage.toolCalls} tool calls, ${(usage.elapsedMs / 1000).toFixed(1)} s, ` +
      `tokens in ${usage.inputTokens} out ${usage.outputTokens}`,
  );
}

/** Everything the run did, for the file: every prompt sent and every reply, in full. */
export function smokeTrace(result: SmokeResult) {
  const { proposal, draft, failure } = result;
  return {
    name: result.name,
    request: result.request,
    confirmation: result.confirmation,
    proposal: proposal && {
      candidates: proposal.candidates,
      frame: proposal.frame,
      warning: proposal.warning,
      usage: proposal.usage,
      trace: proposal.trace,
    },
    draft: draft && {
      schedule: toScheduleJson(draft.schedule),
      cost: draft.cost,
      violations: draft.violations,
      warning: draft.warning,
      usage: draft.usage,
      trace: draft.trace,
    },
    failure: failure && {
      stage: failure.stage,
      retryable: failure.retryable,
      cause: result.calls.at(-1)?.error ?? { message: failure.message },
      usage: failure.usage,
      trace: failure.trace,
    },
    calls: result.calls,
  };
}

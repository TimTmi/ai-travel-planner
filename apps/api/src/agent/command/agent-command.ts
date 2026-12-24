import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadCatalog } from '../../catalog/load-catalog';
import type { PlaceCatalog } from '../../catalog/place-catalog';
import { computeCost } from '../../domain/cost';
import type { Schedule, Violation } from '../../domain/types';
import { ModelError, type ModelClient } from '../../model/model-client';
import { fileWeatherSource } from '../../weather/file-weather-source';
import { forecastWindowSource, missingForecastHours } from '../../weather/forecast-window';
import type { WeatherSource } from '../../weather/weather-source';
import { ZERO_USAGE } from '../agent-loop';
import {
  AgentFailure,
  type AgentLimit,
  type AgentSession,
  type AgentTrace,
  type AgentUsage,
  type Proposal,
  type ModelCallRecord,
  type ToolCallRecord,
} from '../agent-service';
import { ModelAgentService } from '../model-agent.service';
import type { RunClock } from '../run-clock';
import { agentTools } from '../tools';
import { kitPlan, toolLogLine, type KitPlan } from './kit-output';
import { forecastProblems, parseKitRequests, toPlanRequest, type KitRequest } from './kit-requests';

// The agent command (T2.1): every request of a file in the eval kit's format through the same
// agent, tools, validator and limits as the API, one after another, with the weather of the data
// folder inside each request's forecast window. It writes plans.jsonl and tool-log.jsonl in the
// kit's formats, and runs.jsonl, ours, with what each run used. Every request gets a plan line,
// whatever happens to its run, so the eval never reports MISSING_PLAN for one. main.ts runs it
// with the real model; its tests run it with FakeModel.

export const OUTPUT_FILES = {
  plans: 'plans.jsonl',
  toolLog: 'tool-log.jsonl',
  runs: 'runs.jsonl',
} as const;

export interface AgentCommandOptions {
  dataDir: string;
  requestsPath: string;
  outDir: string;
}

export interface AgentCommandDeps {
  /** Called once, only after every input check has passed: no model exists before. */
  model: () => ModelClient;
  clock: RunClock;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

/**
 * 0: every run gave a draft (with a warning or not). 1: a run failed (the model or the weather
 * service); every request has its line. 2: invalid input; nothing was written. 3: a request hit a
 * bug in our code; every request has its line. 3 wins over 1.
 */
export type ExitCode = 0 | 1 | 2 | 3;

const USAGE = 'Usage: pnpm agent --data <folder> --requests <file.jsonl> --out <folder>';

export function parseCommandArgs(
  argv: readonly string[],
): { ok: true; options: AgentCommandOptions } | { ok: false; error: string } {
  let values: { data?: string; requests?: string; out?: string };
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        data: { type: 'string' },
        requests: { type: 'string' },
        out: { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    return { ok: false, error: `${(error as Error).message}\n${USAGE}` };
  }
  const missing = (['data', 'requests', 'out'] as const).filter((k) => !values[k]);
  if (missing.length > 0) {
    return { ok: false, error: `Missing ${missing.map((k) => `--${k}`).join(', ')}\n${USAGE}` };
  }
  return {
    ok: true,
    options: { dataDir: values.data!, requestsPath: values.requests!, outDir: values.out! },
  };
}

/** Never sent to the model: the session only says whose run it is. No real account is named. */
const SESSION: Omit<AgentSession, 'runId'> = {
  userId: '00000000-0000-4000-8000-0000000000a1',
  groupId: '00000000-0000-4000-8000-0000000000a2',
};

export async function runAgentCommand(
  deps: AgentCommandDeps,
  options: AgentCommandOptions,
): Promise<ExitCode> {
  const input = await readInput(options);
  if (!input.ok) {
    input.problems.forEach((p) => deps.stderr(p));
    return 2;
  }
  let model: ModelClient;
  try {
    model = deps.model();
  } catch (error) {
    deps.stderr(`Cannot start the model client: ${(error as Error).message}`);
    return 2;
  }

  const out = (file: string) => join(options.outDir, file);
  try {
    mkdirSync(options.outDir, { recursive: true });
    // 'wx': refused if the file appeared since the check, so a run is never overwritten.
    for (const file of Object.values(OUTPUT_FILES)) writeFileSync(out(file), '', { flag: 'wx' });
  } catch (error) {
    // A file where the folder should be, or above it, a folder we may not write, or a run that
    // appeared since the check: input the command cannot use, not a bug. No model call was made.
    deps.stderr(`Cannot write the output folder ${options.outDir}: ${(error as Error).message}`);
    return 2;
  }

  const runDeps: RunDeps = {
    catalog: input.catalog,
    weather: input.weather,
    model,
    clock: deps.clock,
    stderr: deps.stderr,
    options,
  };
  let exitCode: ExitCode = 0;
  // One request after another: each run's seconds are its own, and the model service gets one run
  // at a time.
  for (const kit of input.requests) {
    const result = await runRequest(kit, runDeps);
    appendFileSync(out(OUTPUT_FILES.plans), `${JSON.stringify(result.plan)}\n`);
    const calls = result.records.map((r) => `${JSON.stringify(toolLogLine(kit.id, r))}\n`);
    if (calls.length > 0) appendFileSync(out(OUTPUT_FILES.toolLog), calls.join(''));
    appendFileSync(out(OUTPUT_FILES.runs), `${JSON.stringify(result.run)}\n`);
    deps.stdout(summaryLine(result));
    exitCode = Math.max(exitCode, result.exitCode) as ExitCode;
  }
  deps.stdout(`${input.requests.length} plans written to ${options.outDir}`);
  return exitCode;
}

type Input =
  | { ok: true; catalog: PlaceCatalog; weather: WeatherSource; requests: KitRequest[] }
  | { ok: false; problems: string[] };

/**
 * Everything the command reads, checked before any model call: the output folder holds no run,
 * the files can be read, and the requests are what eval.mjs's loadRequests accepts, with every
 * hour inside each forecast window in the weather file.
 */
async function readInput(options: AgentCommandOptions): Promise<Input> {
  const problems: string[] = [];
  for (const file of Object.values(OUTPUT_FILES)) {
    const path = join(options.outDir, file);
    if (existsSync(path)) {
      problems.push(`${path} already exists: choose a new --out folder, so no run is overwritten`);
    }
  }
  const attempt = <T>(read: () => T, what: string): T | undefined => {
    try {
      return read();
    } catch (error) {
      problems.push(`Cannot read ${what}: ${(error as Error).message}`);
      return undefined;
    }
  };
  const text = attempt(
    () => readFileSync(options.requestsPath, 'utf8'),
    `the requests file ${options.requestsPath}`,
  );
  const catalog = attempt(() => loadCatalog(options.dataDir), `the data folder ${options.dataDir}`);
  const weatherFile = join(options.dataDir, 'weather.json');
  const weather = attempt(() => fileWeatherSource(weatherFile), `the weather file ${weatherFile}`);
  if (text === undefined || catalog === undefined || weather === undefined) {
    return { ok: false, problems };
  }

  const { requests, problems: invalid } = parseKitRequests(text, options.requestsPath, catalog);
  problems.push(...invalid);
  for (const kit of requests) {
    const rows = await forecastWindowSource(weather, kit.asOf).hourly(
      kit.dates,
      new AbortController().signal,
    );
    problems.push(
      ...forecastProblems(kit, missingForecastHours(rows, kit), options.requestsPath, weatherFile),
    );
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, catalog, weather, requests };
}

/** One line of runs.jsonl: what the run used and how it ended. Labels, never names. */
interface RunLine {
  requestId: string;
  inputTokens: number;
  outputTokens: number;
  repairRounds: number;
  elapsedMs: number;
  /** The limit the run reached, its draft shown with a red warning; null when none. */
  warning: AgentLimit | null;
  /** What is still wrong with the draft written, in our rule codes. */
  violations: Violation[];
  /**
   * Every answer the checks refused, in order, with its problems: why the run used its repair
   * rounds. The answer that ended a stage at a limit is included (AgentTrace.blocked).
   */
  blocked: Blocked[];
  /**
   * Every model call of the run, both stages, in order: how long each took, its repair round,
   * when its reply began to arrive, and whether it was cut for silence and sent again
   * (AgentTrace.modelCalls).
   */
  modelCalls: ModelCallRecord[];
  failure: {
    stage: 'propose' | 'build';
    /** The model's error kind, `weather`, or `bug` for an error in our own code. */
    kind: string;
    status?: number;
  } | null;
}

interface Blocked {
  stage: 'propose' | 'build';
  problems: (string | Violation)[];
}

/** A stage's refused answers, each with the stage it was given in. */
function blockedIn(stage: Blocked['stage'], trace: Pick<AgentTrace, 'blocked'>): Blocked[] {
  return trace.blocked.map((problems) => ({ stage, problems }));
}

interface RequestResult {
  plan: KitPlan;
  /** The records written to the tool log, in order; `plan.toolCalls` counts them. */
  records: readonly ToolCallRecord[];
  run: RunLine;
  exitCode: ExitCode;
}

interface RunDeps {
  catalog: PlaceCatalog;
  weather: WeatherSource;
  model: ModelClient;
  clock: RunClock;
  stderr: (line: string) => void;
  options: AgentCommandOptions;
}

const where = (kit: KitRequest, file: string) => `${file} line ${kit.line} (${kit.id})`;

/**
 * One request, both stages, as the API runs them: the proposal accepted as it is (requests carry
 * no pins or removals). The run's weather and its tools read one forecastWindowSource, so the
 * stage-2 check, validate_plan and get_weather all see the same window. A failure of the model or
 * the weather service, or a bug, still gives the request its plan line, with no stops.
 */
async function runRequest(kit: KitRequest, deps: RunDeps): Promise<RequestResult> {
  const { request, droppedInterests } = toPlanRequest(kit);
  if (droppedInterests > 0) {
    deps.stderr(
      `${where(kit, deps.options.requestsPath)}: ${droppedInterests} interest(s) that are not ` +
        'one of our tags dropped; the model never sees them',
    );
  }
  const memberIds = kit.members.map((m) => m.id);
  const labels = request.members.map((m) => m.label);
  const empty = (records: readonly ToolCallRecord[], usage: AgentUsage) =>
    kitPlan({
      requestId: kit.id,
      memberIds,
      schedule: { stops: [] },
      cost: computeCost({ stops: [] }, labels, deps.catalog),
      records,
      usage,
    });
  const runLine = (
    usage: AgentUsage,
    rest: Pick<RunLine, 'warning' | 'violations' | 'blocked' | 'modelCalls' | 'failure'>,
  ): RunLine => ({
    requestId: kit.id,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    repairRounds: usage.repairRounds,
    elapsedMs: usage.elapsedMs,
    ...rest,
  });

  const weather = forecastWindowSource(deps.weather, kit.asOf);
  const service = new ModelAgentService({
    model: deps.model,
    catalog: deps.catalog,
    weather,
    tools: agentTools({ catalog: deps.catalog, weather }),
    clock: deps.clock,
  });
  const session: AgentSession = { ...SESSION, runId: kit.id };
  let proposal: Proposal | undefined;

  try {
    try {
      proposal = await service.propose(session, request);
      const draft = await service.build(session, { request, proposal, pins: [], removals: [] });
      const records = [...proposal.trace.toolCalls, ...draft.trace.toolCalls];
      return {
        plan: plan(draft.schedule, draft.cost, records, draft.usage),
        records,
        run: runLine(draft.usage, {
          warning: draft.warning?.limit ?? null,
          violations: draft.violations,
          blocked: [...blockedIn('propose', proposal.trace), ...blockedIn('build', draft.trace)],
          modelCalls: [...proposal.trace.modelCalls, ...draft.trace.modelCalls],
          failure: null,
        }),
        exitCode: 0,
      };
    } catch (error) {
      if (!(error instanceof AgentFailure)) throw error;
      // The failure's trace holds only the stage that failed: stage 1's records come first.
      const records =
        error.stage === 'build'
          ? [...proposal!.trace.toolCalls, ...error.trace.toolCalls]
          : error.trace.toolCalls;
      const blocked = [
        ...(error.stage === 'build' ? blockedIn('propose', proposal!.trace) : []),
        ...blockedIn(error.stage, error.trace),
      ];
      const modelCalls = [
        ...(error.stage === 'build' ? proposal!.trace.modelCalls : []),
        ...error.trace.modelCalls,
      ];
      const cause = error.cause;
      return {
        plan: empty(records, error.usage),
        records,
        run: runLine(error.usage, {
          warning: null,
          violations: [],
          blocked,
          modelCalls,
          failure: {
            stage: error.stage,
            kind: cause instanceof ModelError ? cause.kind : 'weather',
            ...(cause instanceof ModelError &&
              cause.status !== undefined && { status: cause.status }),
          },
        }),
        exitCode: 1,
      };
    }
  } catch (error) {
    deps.stderr(
      `${where(kit, deps.options.requestsPath)}: a bug in our code stopped this run, which gets ` +
        `a plan with no stops: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
    const records = proposal?.trace.toolCalls ?? [];
    const usage = proposal?.usage ?? ZERO_USAGE;
    return {
      // Built by hand: kitPlan is what may have failed.
      plan: {
        requestId: kit.id,
        stops: [],
        perPersonCost: Object.fromEntries(memberIds.map((id) => [id, 0])),
        toolCalls: records.length,
        seconds: usage.elapsedMs / 1000,
      },
      records,
      run: runLine(usage, {
        warning: null,
        violations: [],
        blocked: proposal ? blockedIn('propose', proposal.trace) : [],
        modelCalls: proposal?.trace.modelCalls ?? [],
        failure: { stage: proposal ? 'build' : 'propose', kind: 'bug' },
      }),
      exitCode: 3,
    };
  }

  function plan(
    schedule: Schedule,
    cost: ReturnType<typeof computeCost>,
    records: readonly ToolCallRecord[],
    usage: AgentUsage,
  ): KitPlan {
    return kitPlan({ requestId: kit.id, memberIds, schedule, cost, records, usage });
  }
}

/** One line per request on stdout: ids and counts only. */
function summaryLine({ plan, run }: RequestResult): string {
  const parts = [
    `${plan.stops.length} stops`,
    `${plan.toolCalls} tool calls`,
    `${plan.seconds} s`,
    ...(run.warning ? [`warning ${run.warning}`] : []),
    ...(run.violations.length > 0 ? [`${run.violations.length} violations`] : []),
    ...(run.failure ? [`failed in ${run.failure.stage} (${run.failure.kind})`] : []),
  ];
  return `${plan.requestId}: ${parts.join(', ')}`;
}

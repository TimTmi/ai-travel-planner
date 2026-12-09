import type { PlaceCatalog } from '../catalog/place-catalog';
import { computeCost } from '../domain/cost';
import { parseSchedule } from '../domain/schedule.schema';
import type { HourlyWeather, PlanRequest, Schedule, Violation } from '../domain/types';
import { checkPins, checkRequest, validate } from '../domain/validate';
import type { ModelClient } from '../model/model-client';
import type { WeatherSource } from '../weather/weather-source';
import { StageRun, ZERO_USAGE, type Checked } from './agent-loop';
import type {
  AgentService,
  AgentSession,
  BuildInput,
  Candidate,
  Draft,
  FrameSlot,
  Proposal,
} from './agent-service';
import { readAnswer } from './answer';
import { checkProposal } from './proposal.schema';
import { BUILD_SYSTEM, PROPOSE_SYSTEM, buildOpening, proposeOpening } from './prompts';
import type { RunClock } from './run-clock';
import type { AgentTool } from './tool';

// The AgentService on top of a model (A5). Stage 1 proposes, stage 2 builds; code checks every
// answer the model gives, whatever the model says about it, and computes every cost. Nothing here
// reads or writes the database or the group: a draft, with a warning or not, is only returned.

export interface ModelAgentDeps {
  model: ModelClient;
  catalog: PlaceCatalog;
  weather: WeatherSource;
  tools: readonly AgentTool[];
  clock: RunClock;
}

type ProposalResult = { candidates: Candidate[]; frame: FrameSlot[] };

export class ModelAgentService implements AgentService {
  constructor(private readonly deps: ModelAgentDeps) {}

  async propose(session: AgentSession, request: PlanRequest): Promise<Proposal> {
    const run = new StageRun(this.deps, 'propose', session, ZERO_USAGE);
    try {
      const outcome = await run.converse<ProposalResult, string>({
        system: PROPOSE_SYSTEM,
        opening: proposeOpening(request),
        check: (text) => this.checkProposal(text, request),
      });
      const { candidates, frame } = outcome.best?.result ?? { candidates: [], frame: [] };
      return {
        candidates,
        frame,
        usage: outcome.usage,
        trace: outcome.trace,
        ...(outcome.warning && { warning: outcome.warning }),
      };
    } finally {
      run.close();
    }
  }

  async build(session: AgentSession, input: BuildInput): Promise<Draft> {
    const run = new StageRun(this.deps, 'build', session, input.proposal.usage);
    try {
      const weather = await run.within((signal) =>
        this.deps.weather.hourly(input.request.dates, signal),
      );
      const outcome =
        weather === undefined
          ? run.timeUp<Schedule, Violation>()
          : await run.converse<Schedule, Violation>({
              system: BUILD_SYSTEM,
              opening: buildOpening(input),
              check: (text) => this.checkSchedule(text, input, weather.value),
            });
      // No schedule passed the schema before a limit: an empty one, with what is wrong with it.
      const schedule = outcome.best?.result ?? { stops: [] };
      const violations =
        outcome.best?.problems ?? this.violations(schedule, input, weather?.value ?? []);
      const labels = input.request.members.map((m) => m.label);
      return {
        schedule,
        cost: computeCost(schedule, labels, this.deps.catalog),
        violations,
        usage: outcome.usage,
        trace: outcome.trace,
        ...(outcome.warning && { warning: outcome.warning }),
      };
    } finally {
      run.close();
    }
  }

  private checkProposal(
    text: string | null,
    request: PlanRequest,
  ): Checked<ProposalResult, string> {
    const answer = readAnswer(text);
    if (!answer.ok) return { problems: [answer.issue] };
    const { proposal, issues } = checkProposal(answer.value, request, this.deps.catalog);
    return { result: proposal, problems: issues };
  }

  /** Schema first (a failure is a `schema` violation to repair), then every rule of a draft. */
  private checkSchedule(
    text: string | null,
    input: BuildInput,
    weather: readonly HourlyWeather[],
  ): Checked<Schedule, Violation> {
    const answer = readAnswer(text);
    if (!answer.ok) return { problems: [{ rule: 'schema', detail: answer.issue }] };
    const parsed = parseSchedule(answer.value);
    if (!parsed.ok) {
      return { problems: parsed.issues.map((detail) => ({ rule: 'schema', detail })) };
    }
    return { result: parsed.schedule, problems: this.violations(parsed.schedule, input, weather) };
  }

  private violations(
    schedule: Schedule,
    input: BuildInput,
    weather: readonly HourlyWeather[],
  ): Violation[] {
    const { request, pins, removals } = input;
    return [
      ...validate(schedule, {
        labels: request.members.map((m) => m.label),
        capsVnd: request.members.map((m) => m.capVnd),
        groupTotalVnd: request.groupTotalVnd,
        catalog: this.deps.catalog,
        weather,
      }),
      ...checkPins(schedule, pins, removals),
      ...checkRequest(schedule, request),
    ];
  }
}

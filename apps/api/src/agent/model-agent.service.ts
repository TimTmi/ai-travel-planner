import type { PlaceCatalog } from '../catalog/place-catalog';
import { computeCost } from '../domain/cost';
import { parsePlanStops } from '../domain/plan-stops.schema';
import type { HourlyWeather, PlanRequest, Schedule, Violation } from '../domain/types';
import { draftViolations, weatherDates } from '../domain/validate';
import type { ModelClient } from '../model/model-client';
import { validatePlanSpan } from '../observability/run-trace';
import { WeatherError, type WeatherSource } from '../weather/weather-source';
import { StageRun, ZERO_USAGE, type Checked } from './agent-loop';
import {
  AgentFailure,
  type AgentService,
  type AgentSession,
  type BuildInput,
  type Candidate,
  type Draft,
  type FrameSlot,
  type Proposal,
} from './agent-service';
import { readAnswer } from './answer';
import { checkProposal } from './proposal.schema';
import { ANSWER_TOOL, BUILD_SYSTEM, PROPOSE_SYSTEM, buildOpening, proposeOpening } from './prompts';
import type { RunClock } from './run-clock';
import type { AgentTool, ToolContext } from './tool';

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
    const ctx: ToolContext = { session, request, pins: [], removals: [], candidates: [] };
    const run = new StageRun(this.deps, 'propose', ctx, ZERO_USAGE);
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
    const { request, pins, removals } = input;
    const candidates = input.proposal.candidates
      .map((c) => c.placeId)
      .filter((id) => !removals.includes(id));
    const ctx: ToolContext = { session, request, pins, removals, candidates };
    const run = new StageRun(this.deps, 'build', ctx, input.proposal.usage);
    try {
      const weather = await this.readStageWeather(run, request);
      const outcome =
        weather === undefined
          ? run.timeUp<Schedule, Violation>()
          : await run.converse<Schedule, Violation>({
              system: BUILD_SYSTEM,
              opening: buildOpening(input),
              check: (text) => this.checkSchedule(text, input, weather.value),
              // Stops validate_plan found nothing wrong with, and the same checks pass: the answer.
              answerTool: ANSWER_TOOL,
            });
      // No schedule passed the schema before a limit: an empty one, with what is wrong with it.
      const schedule = outcome.best?.result ?? { stops: [] };
      const violations =
        outcome.best?.problems ??
        validatePlanSpan('build', () => ({
          problems: draftViolations(schedule, input, this.deps.catalog, weather?.value ?? []),
        })).problems;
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

  /**
   * Stage 2's own weather read, the one rule 5 checks every answer with: without it no draft is
   * built, so a WeatherError fails the run. Undefined when the deadline comes first.
   */
  private async readStageWeather(run: StageRun, request: PlanRequest) {
    try {
      return await run.within((signal) => this.deps.weather.hourly(weatherDates(request), signal));
    } catch (error) {
      if (!(error instanceof WeatherError)) throw error;
      throw new AgentFailure('build', run.usage(), run.trace(), error.retryable, error);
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

  /**
   * Schema first, in the eval's plan format (a failure is a `schema` violation to repair), then
   * every rule of a draft on the schedule it maps to. One backend validator run: a span.
   */
  private checkSchedule(
    text: string | null,
    input: BuildInput,
    weather: readonly HourlyWeather[],
  ): Checked<Schedule, Violation> {
    return validatePlanSpan('build', () => this.validateAnswer(text, input, weather));
  }

  private validateAnswer(
    text: string | null,
    input: BuildInput,
    weather: readonly HourlyWeather[],
  ): Checked<Schedule, Violation> {
    const answer = readAnswer(text);
    if (!answer.ok) return { problems: [{ rule: 'schema', detail: answer.issue }] };
    const parsed = parsePlanStops(answer.value, input.request);
    if (!parsed.ok) {
      return { problems: parsed.issues.map((detail) => ({ rule: 'schema', detail })) };
    }
    return {
      result: parsed.schedule,
      problems: draftViolations(parsed.schedule, input, this.deps.catalog, weather),
    };
  }
}

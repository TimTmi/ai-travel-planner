import { context, SpanStatusCode, trace, type Context, type Span } from '@opentelemetry/api';
import type { Violation } from '../domain/types';
import {
  ModelError,
  type ModelClient,
  type ModelMessage,
  type ModelReply,
  type ModelRequest,
  type ModelTool,
  type ModelToolCall,
  type ModelUsage,
} from '../model/model-client';
import { modelCostUsd } from '../model/price';
import { metrics, type ModelCallOutcome } from '../observability/metrics';
import { problemRule, problemRules, tracer } from '../observability/run-trace';
import {
  AgentFailure,
  type AgentLimit,
  type AgentTrace,
  type AgentUsage,
  type AgentWarning,
  type ModelCallRecord,
  type ToolCallRecord,
} from './agent-service';
import { LIMITS, MODEL_SILENCE_MS, STOP_AT_MS } from './limits';
import { NO_TOOLS_LEFT, lastCallKept, repairNote } from './prompts';
import type { RunClock } from './run-clock';
import {
  CUT,
  dispatchToolCall,
  structureOk,
  toModelTool,
  toolErrorCode,
  untilAborted,
  type AgentTool,
  type ToolContext,
} from './tool';

// One stage of a run (D1: code fixes the stages, the model calls tools inside each). The limits
// cover the whole run: a stage starts from the usage the run had so far. Every tool call goes
// through callTool(), so the records, the count and the deadline are the same whoever calls it:
// D1's fallback, where code calls the tools in a fixed order, would call it too, then converse()
// with no tools left.
// Spans (PA#5 A1) are made at the points that already measure for the run log, inside the
// request's `stage` span: one `model_call` per attempt, one `tool_call` per record, and a
// `repair_round` from the repair note to the check of the answer it asked for, holding the calls
// made in between.

export const ZERO_USAGE: AgentUsage = {
  toolCalls: 0,
  repairRounds: 0,
  elapsedMs: 0,
  inputTokens: 0,
  outputTokens: 0,
};

export interface LoopDeps {
  model: ModelClient;
  tools: readonly AgentTool[];
  clock: RunClock;
}

/** What a stage does with an answer: its result, if it can be one, and its problems. */
export interface Checked<T, P> {
  /** Absent when the answer cannot be a result at all (not JSON, or fails the schema). */
  result?: T;
  /** Empty when the answer is accepted. Sent back to the model in a repair round. */
  problems: P[];
}

export interface StageSpec<T, P> {
  system: string;
  opening: string;
  check(text: string | null): Checked<T, P>;
  /**
   * A tool whose arguments are an answer in the stage's format (stage 2's validate_plan). Once a
   * call of it has run, `check` reads its arguments as an answer: if they pass, they are the
   * stage's answer and the stage ends, the rest of the reply not run. If not, nothing happens:
   * the model hears the tool's result and goes on, with no repair round.
   */
  answerTool?: string;
}

export interface StageOutcome<T, P> {
  /** The answer with the fewest problems, the latest on a tie. Problems are empty unless warned. */
  best?: { result: T; problems: P[] };
  warning?: AgentWarning;
  usage: AgentUsage;
  trace: AgentTrace;
}

export class StageRun {
  private readonly controller = new AbortController();
  private readonly cancelDeadline: () => void;
  private readonly startedAt: number;
  private readonly records: ToolCallRecord[] = [];
  private readonly prompts: string[] = [];
  private readonly blocked: (string | Violation)[][] = [];
  private readonly modelCalls: ModelCallRecord[] = [];
  private readonly modelTools: ModelTool[];
  private repairRounds = 0;
  /** The open repair round's span: the parent of the calls and the check made in it. */
  private round?: Span;
  private inputTokens = 0;
  private outputTokens = 0;

  constructor(
    private readonly deps: LoopDeps,
    private readonly stage: 'propose' | 'build',
    private readonly ctx: ToolContext,
    private readonly start: AgentUsage,
  ) {
    this.startedAt = deps.clock.now();
    this.modelTools = deps.tools.map(toModelTool);
    const left = STOP_AT_MS - start.elapsedMs;
    if (left > 0) {
      this.cancelDeadline = deps.clock.setTimer(() => this.controller.abort(), left);
    } else {
      this.controller.abort();
      this.cancelDeadline = () => {};
    }
  }

  /** The run's deadline. Passed to every model call, tool and weather read of the stage. */
  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** Ends the stage: the deadline timer is cleared, so none is left behind. */
  close(): void {
    this.cancelDeadline();
  }

  usage(): AgentUsage {
    return {
      toolCalls: this.start.toolCalls + this.records.length,
      repairRounds: this.start.repairRounds + this.repairRounds,
      elapsedMs: Math.round(this.start.elapsedMs + this.deps.clock.now() - this.startedAt),
      inputTokens: this.start.inputTokens + this.inputTokens,
      outputTokens: this.start.outputTokens + this.outputTokens,
    };
  }

  trace(): AgentTrace {
    return {
      toolCalls: [...this.records],
      prompts: [...this.prompts],
      repairRounds: this.repairRounds,
      blocked: [...this.blocked],
      modelCalls: [...this.modelCalls],
    };
  }

  /**
   * `work` within the deadline, or undefined when the deadline comes first, even if `work`
   * ignores the signal. A failure of `work` that is not the deadline propagates.
   */
  async within<T>(work: (signal: AbortSignal) => Promise<T>): Promise<{ value: T } | undefined> {
    if (this.signal.aborted) return undefined;
    try {
      const value = await untilAborted(work(this.signal), this.signal);
      return value === CUT ? undefined : { value };
    } catch (error) {
      if (this.signal.aborted) return undefined;
      throw error;
    }
  }

  /** The stage's outcome when the time ran out before or between steps. */
  timeUp<T, P>(best?: { result: T; problems: P[] }): StageOutcome<T, P> {
    return this.stop('time', best);
  }

  /**
   * Talks with the model until it gives an answer the stage accepts, or a limit is reached. A
   * reply with tool calls runs them in order; a reply without any is an answer, and so are the
   * arguments of a call of `answerTool` that pass the check. The calls of a
   * reply past the limit are answered "not run", never run nor recorded, and the model is asked
   * for its answer; a reply that still asks for tools when none are left ends the stage. With an
   * `answerTool`, the run's last call is kept for it: other calls are answered "kept", and a reply
   * that asks only for them when that one call is left ends the stage too.
   */
  async converse<T, P extends string | Violation>(
    spec: StageSpec<T, P>,
  ): Promise<StageOutcome<T, P>> {
    try {
      return await this.talk(spec);
    } finally {
      this.endRound();
    }
  }

  private async talk<T, P extends string | Violation>(
    spec: StageSpec<T, P>,
  ): Promise<StageOutcome<T, P>> {
    const messages: ModelMessage[] = [];
    this.send(messages, { role: 'system', content: spec.system });
    this.send(messages, { role: 'user', content: spec.opening });
    this.sayCallsLeft(messages, spec.answerTool);
    let best: { result: T; problems: P[] } | undefined;

    for (;;) {
      if (this.signal.aborted) return this.stop('time', best);
      const onlyAnswerTool = this.lastCallKeptFor(spec.answerTool);
      const tools =
        this.toolCallsLeft() === 0
          ? []
          : onlyAnswerTool
            ? this.modelTools.filter((tool) => tool.name === spec.answerTool)
            : this.modelTools;
      let reply;
      try {
        reply = await this.complete({ messages, tools });
      } catch (error) {
        if (!(error instanceof ModelError)) throw error;
        if (error.kind === 'aborted') return this.stop('time', best);
        throw new AgentFailure(this.stage, this.usage(), this.trace(), retryable(error), error);
      }
      this.inputTokens += reply.usage.inputTokens;
      this.outputTokens += reply.usage.outputTokens;

      if (reply.toolCalls.length > 0) {
        const asksAnswerTool = reply.toolCalls.some((call) => call.name === spec.answerTool);
        if (this.toolCallsLeft() === 0 || (onlyAnswerTool && !asksAnswerTool)) {
          return this.stop('tool-calls', best, reply.toolCalls.length);
        }
        messages.push({ role: 'assistant', content: reply.text, toolCalls: reply.toolCalls });
        for (const call of reply.toolCalls) {
          let content = NOT_RUN;
          if (this.lastCallKeptFor(spec.answerTool) && call.name !== spec.answerTool) {
            content = JSON.stringify({
              error: `not run: the last tool call is kept for ${spec.answerTool}`,
            });
          } else if (this.toolCallsLeft() > 0) {
            if (this.signal.aborted) return this.stop('time', best);
            content = await this.callTool(call);
            if (this.signal.aborted) return this.stop('time', best);
            if (call.name === spec.answerTool) {
              const checked = this.inRound(() => spec.check(call.arguments));
              if (checked.result !== undefined && checked.problems.length === 0) {
                const answer = { result: checked.result, problems: checked.problems };
                return { best: answer, usage: this.usage(), trace: this.trace() };
              }
            }
          }
          // Every call id of the reply gets its tool message, as the model's API expects.
          this.send(messages, { role: 'tool', toolCallId: call.id, content });
        }
        this.sayCallsLeft(messages, spec.answerTool);
        continue;
      }

      messages.push({ role: 'assistant', content: reply.text, toolCalls: [] });
      const checked = this.inRound(() => spec.check(reply.text));
      this.endRound();
      if (
        checked.result !== undefined &&
        (!best || checked.problems.length <= best.problems.length)
      ) {
        best = { result: checked.result, problems: checked.problems };
      }
      if (checked.problems.length === 0) {
        return { best, usage: this.usage(), trace: this.trace() };
      }
      this.blocked.push([...checked.problems]);
      metrics.violationsBlocked(this.stage, checked.problems.map(problemRule));
      if (this.start.repairRounds + this.repairRounds >= LIMITS.repairRounds) {
        return this.stop('repair-rounds', best);
      }
      this.repairRounds++;
      metrics.repairRound(this.stage);
      this.round = tracer().startSpan('repair_round', {
        attributes: {
          stage: this.stage,
          round: this.start.repairRounds + this.repairRounds,
          problems: checked.problems.length,
          rules: problemRules(checked.problems),
        },
      });
      this.send(messages, { role: 'user', content: repairNote(checked.problems) });
    }
  }

  /**
   * One model call, cut once it has sent nothing for MODEL_SILENCE_MS and sent again while the run
   * has time: a stalled call would otherwise spend the run's time, while one still writing its
   * reply goes on. The run's deadline cuts any of them as before.
   */
  private async complete(request: ModelRequest): Promise<ModelReply> {
    for (;;) {
      const call = new AbortController();
      const cut = () => call.abort();
      this.signal.addEventListener('abort', cut, { once: true });
      if (this.signal.aborted) cut();
      let stalled = false;
      const started = this.deps.clock.now();
      let firstData: number | undefined;
      const silence = () =>
        this.deps.clock.setTimer(() => {
          stalled = true;
          cut();
        }, MODEL_SILENCE_MS);
      let cancel = silence();
      const onData = () => {
        firstData ??= this.deps.clock.now() - started;
        cancel();
        cancel = silence();
      };
      const span = tracer().startSpan(
        'model_call',
        { attributes: { stage: this.stage, 'model.id': this.deps.model.modelId } },
        this.parent(),
      );
      try {
        const reply = await this.deps.model.complete(request, call.signal, onData);
        endModelCall(span, 'ok', reply.usage);
        this.recordCall(started, firstData, 'ok', reply);
        return reply;
      } catch (error) {
        const retry = stalled && !this.signal.aborted;
        const aborted = error instanceof ModelError && error.kind === 'aborted';
        const outcome = retry && aborted ? 'retry' : aborted ? 'timeout' : 'error';
        endModelCall(span, outcome, undefined, error);
        this.recordCall(started, firstData, outcome);
        if (!(retry && aborted)) throw error;
      } finally {
        cancel();
        this.signal.removeEventListener('abort', cut);
      }
    }
  }

  /** Records one model call for the run log, measured as its span is. */
  private recordCall(
    started: number,
    firstData: number | undefined,
    outcome: ModelCallOutcome,
    reply?: ModelReply,
  ): void {
    this.modelCalls.push({
      stage: this.stage,
      round: this.start.repairRounds + this.repairRounds,
      ms: Math.round(this.deps.clock.now() - started),
      ...(firstData !== undefined && { firstDataMs: Math.round(firstData) }),
      outcome,
      ...(reply && {
        inputTokens: reply.usage.inputTokens,
        outputTokens: reply.usage.outputTokens,
        toolCalls: reply.toolCalls.length,
      }),
    });
  }

  /**
   * Runs one tool call and records it exactly as the model made it: the raw arguments, and
   * rejected calls with their error. Returns what the model is sent.
   */
  async callTool(call: ModelToolCall): Promise<string> {
    const started = this.deps.clock.now();
    // A tool we have, by its name, or `unknown`: the name is the model's text, which can hold
    // anything (an email it read, say), and the run log keeps it as written anyway.
    const tool = this.deps.tools.some((t) => t.name === call.name) ? call.name : 'unknown';
    const span = tracer().startSpan(
      'tool_call',
      { attributes: { stage: this.stage, 'tool.name': tool } },
      this.parent(),
    );
    const outcome = await dispatchToolCall(this.deps.tools, call, this.ctx, this.signal);
    const record: ToolCallRecord = {
      seq: this.start.toolCalls + this.records.length + 1,
      tool: call.name,
      args: call.arguments,
      ok: outcome.ok,
      ...(!outcome.ok && { error: outcome.error }),
      durationMs: Math.round(this.deps.clock.now() - started),
    };
    this.records.push(record);
    // The record's own numbers: the call is measured once, for the run log and the trace alike.
    const code = outcome.ok ? undefined : toolErrorCode(outcome.error);
    span.setAttributes({
      'tool.seq': record.seq,
      duration_ms: record.durationMs,
      ok: record.ok,
      structure_ok: structureOk(code),
      ...(code && { 'error.code': code }),
    });
    if (code) span.setStatus({ code: SpanStatusCode.ERROR, message: code });
    span.end();
    metrics.toolCall(tool, structureOk(code));
    return outcome.ok ? outcome.content : JSON.stringify({ error: outcome.error });
  }

  /** The parent of a call's span: the open repair round, or the stage. */
  private parent(): Context {
    return this.round ? trace.setSpan(context.active(), this.round) : context.active();
  }

  /** Runs `fn` with the open repair round as the active span (validate_plan nests under it). */
  private inRound<R>(fn: () => R): R {
    return context.with(this.parent(), fn);
  }

  private endRound(): void {
    this.round?.end();
    this.round = undefined;
  }

  /** Whether the one call left is kept for the stage's answer tool (stage 2's validate_plan). */
  private lastCallKeptFor(answerTool: string | undefined): answerTool is string {
    return answerTool !== undefined && this.toolCallsLeft() === 1;
  }

  /** Tells the model when it has no call left, or only the one kept for the answer tool. */
  private sayCallsLeft(messages: ModelMessage[], answerTool: string | undefined): void {
    if (this.toolCallsLeft() === 0) this.send(messages, { role: 'user', content: NO_TOOLS_LEFT });
    else if (this.lastCallKeptFor(answerTool))
      this.send(messages, { role: 'user', content: lastCallKept(answerTool) });
  }

  private toolCallsLeft(): number {
    return LIMITS.toolCalls - this.start.toolCalls - this.records.length;
  }

  private send(messages: ModelMessage[], message: Exclude<ModelMessage, { role: 'assistant' }>) {
    messages.push(message);
    this.prompts.push(JSON.stringify(message));
  }

  private stop<T, P>(
    limit: AgentLimit,
    best: { result: T; problems: P[] } | undefined,
    dropped = 0,
  ): StageOutcome<T, P> {
    metrics.runStopped(limit);
    return {
      best,
      warning: { limit, message: warningMessage(limit, dropped) },
      usage: this.usage(),
      trace: this.trace(),
    };
  }
}

/**
 * Ends a model call's span. `retry`: silent for MODEL_SILENCE_MS and sent again; `timeout`: cut by
 * the run's deadline; `error`: the model service failed (its kind and status, never its detail).
 */
function endModelCall(
  span: Span,
  outcome: ModelCallOutcome,
  usage?: ModelUsage,
  error?: unknown,
): void {
  metrics.modelCall(outcome, usage);
  span.setAttribute('outcome', outcome);
  if (usage) {
    span.setAttributes({
      'tokens.input': usage.inputTokens,
      'tokens.output': usage.outputTokens,
      cost_usd: modelCostUsd(usage),
    });
  }
  if (outcome === 'error') {
    const type = error instanceof ModelError ? `model.${error.kind}` : 'error';
    span.setAttributes({
      'error.type': type,
      ...(error instanceof ModelError &&
        error.status !== undefined && { 'http.status': error.status }),
    });
    span.setStatus({ code: SpanStatusCode.ERROR, message: type });
  }
  span.end();
}

/** What the model is sent for a call of its reply past the limit: the call is not run. */
const NOT_RUN = JSON.stringify({
  error: `not run: the limit of ${LIMITS.toolCalls} tool calls was reached`,
});

function warningMessage(limit: AgentLimit, dropped: number): string {
  const best = 'This is the best result so far, still a draft.';
  switch (limit) {
    case 'tool-calls':
      return `The agent reached its limit of ${LIMITS.toolCalls} tool calls; ${dropped} more were not made. ${best}`;
    case 'repair-rounds':
      return `The agent used its ${LIMITS.repairRounds} repair rounds and its answer still breaks rules. ${best}`;
    case 'time':
      return `The agent reached its time limit of ${LIMITS.timeMs / 1000} seconds. ${best}`;
  }
}

/** No answer, an answer we could not read, or a status that says "later". */
function retryable(error: ModelError): boolean {
  if (error.kind !== 'http') return true;
  const status = error.status ?? 0;
  return status === 408 || status === 429 || status >= 500;
}

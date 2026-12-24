import {
  ModelError,
  type ModelClient,
  type ModelReply,
  type ModelRequest,
} from '../../src/model/model-client';

/**
 * One reply of the script: a fixed reply, or a function of the request (to answer according to the
 * tool results it was sent). A function may throw a ModelError (a 429, say) or never settle (a call
 * the agent's time limit has to cut), and may call `onData` as a streamed reply's parts arrive.
 */
export type FakeModelEntry =
  | ModelReply
  | ((
      request: ModelRequest,
      signal: AbortSignal,
      onData: () => void,
    ) => ModelReply | Promise<ModelReply>);

/**
 * A ModelClient for tests: no network, no model. Call n gets the script's entry n. Running out of
 * script is a plain Error, not a ModelError, so an agent cannot mistake it for the model service
 * failing: a loop that calls too often fails its test loudly.
 */
export class FakeModel implements ModelClient {
  readonly modelId = 'fake';
  private readonly received: ModelRequest[] = [];

  constructor(private readonly script: readonly FakeModelEntry[]) {}

  /** Every request received, aborted calls included, each copied when it arrived. */
  get requests(): readonly ModelRequest[] {
    return this.received;
  }

  async complete(
    request: ModelRequest,
    signal: AbortSignal,
    onData: () => void = () => {},
  ): Promise<ModelReply> {
    // A copy: the agent keeps adding to the same message list after the call.
    this.received.push(structuredClone(request));
    const call = this.received.length;
    const entry = this.script[call - 1];
    if (entry === undefined) {
      throw new Error(
        `FakeModel: call ${call} was made, but the script has only ${this.script.length} replies`,
      );
    }
    if (signal.aborted) throw aborted();

    const reply = typeof entry === 'function' ? entry(request, signal, onData) : entry;
    return new Promise<ModelReply>((resolve, reject) => {
      const onAbort = () => reject(aborted());
      signal.addEventListener('abort', onAbort, { once: true });
      void Promise.resolve(reply)
        .then(resolve, reject)
        .finally(() => signal.removeEventListener('abort', onAbort));
    });
  }
}

function aborted(): ModelError {
  return new ModelError('aborted', 'The model call was aborted');
}

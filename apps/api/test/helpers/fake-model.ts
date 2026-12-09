import { type ModelClient, type ModelReply, type ModelRequest } from '../../src/model/model-client';

/**
 * One reply of the script: a fixed reply, or a function of the request (to answer according to the
 * tool results it was sent). A function may throw a ModelError (a 429, say) or never settle (a call
 * the agent's time limit has to cut).
 */
export type FakeModelEntry =
  ModelReply | ((request: ModelRequest, signal: AbortSignal) => ModelReply | Promise<ModelReply>);

/**
 * A ModelClient for tests: no network, no model. Call n gets the script's entry n. Running out of
 * script is a plain Error, not a ModelError, so an agent cannot mistake it for the model service
 * failing: a loop that calls too often fails its test loudly.
 */
export class FakeModel implements ModelClient {
  private readonly received: ModelRequest[] = [];

  constructor(private readonly script: readonly FakeModelEntry[]) {}

  /** Every request received, aborted calls included, each copied when it arrived. */
  get requests(): readonly ModelRequest[] {
    return this.received;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  complete(request: ModelRequest, signal: AbortSignal): Promise<ModelReply> {
    return Promise.reject(new Error('not implemented'));
  }
}

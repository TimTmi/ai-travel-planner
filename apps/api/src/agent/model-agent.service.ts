import type { PlaceCatalog } from '../catalog/place-catalog';
import type { PlanRequest } from '../domain/types';
import type { ModelClient } from '../model/model-client';
import type { WeatherSource } from '../weather/weather-source';
import type { AgentService, AgentSession, BuildInput, Draft, Proposal } from './agent-service';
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

/* eslint-disable @typescript-eslint/no-unused-vars -- stub until the code commit */
export class ModelAgentService implements AgentService {
  constructor(private readonly deps: ModelAgentDeps) {}

  propose(session: AgentSession, request: PlanRequest): Promise<Proposal> {
    throw new Error('not implemented');
  }

  build(session: AgentSession, input: BuildInput): Promise<Draft> {
    throw new Error('not implemented');
  }
}
/* eslint-enable @typescript-eslint/no-unused-vars */

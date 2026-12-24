import type {
  AgentService,
  AgentSession,
  BuildInput,
  Draft,
  Proposal,
} from '../../src/agent/agent-service';
import type { PlaceCatalog } from '../../src/catalog/place-catalog';
import type { PlanRequest, Stop } from '../../src/domain/types';

/**
 * A canned AgentService for the plan-run endpoints' tests: no model, no tools. It proposes the
 * first candidates of the catalog and builds one two-hour stop per kept place from 09:00. It does
 * not cost or validate: tests that need that use the real validator on what it returns.
 */
export class StubAgentService implements AgentService {
  constructor(private readonly catalog: PlaceCatalog) {}

  propose(_session: AgentSession, request: PlanRequest): Promise<Proposal> {
    const places = this.catalog
      .places()
      .filter((p) => this.catalog.isCandidate(p))
      .slice(0, 8);
    return Promise.resolve({
      candidates: places.map((p) => ({
        placeId: p.id,
        scores: request.members.map((m) => ({ member: m.label, score: 5, reason: 'stub' })),
      })),
      frame: [
        { date: request.dates[0] ?? '', timeOfDay: 'morning', placeIds: places.map((p) => p.id) },
      ],
      usage: { toolCalls: 0, repairRounds: 0, elapsedMs: 0, inputTokens: 0, outputTokens: 0 },
      trace: { toolCalls: [], prompts: [], repairRounds: 0, blocked: [], modelCalls: [] },
    });
  }

  build(_session: AgentSession, input: BuildInput): Promise<Draft> {
    // Pins first, then the other candidates the user kept: every pin is in the draft, wherever it
    // sat in the proposal, and no removed place is.
    const rest = input.proposal.candidates
      .map((c) => c.placeId)
      .filter((id) => !input.pins.includes(id) && !input.removals.includes(id));
    const kept = [...new Set(input.pins)].concat(rest);
    const date = input.request.dates[0] ?? '';
    const stops: Stop[] = kept.slice(0, Math.max(3, input.pins.length)).map((placeId, i) => ({
      placeId,
      date,
      start: 540 + i * 150,
      end: 660 + i * 150,
      items: {},
    }));
    return Promise.resolve({
      schedule: { stops },
      cost: { perMemberVnd: {}, totalVnd: 0 },
      violations: [],
      usage: input.proposal.usage,
      trace: { toolCalls: [], prompts: [], repairRounds: 0, blocked: [], modelCalls: [] },
    });
  }
}

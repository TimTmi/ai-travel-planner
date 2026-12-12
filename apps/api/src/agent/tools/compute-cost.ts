import type { PlaceCatalog } from '../../catalog/place-catalog';
import { computeCost } from '../../domain/cost';
import { fromPlanStops, planStopsSchema } from '../../domain/plan-stops.schema';
import { ToolError, defineTool } from '../tool';

// compute_cost: A2's computeCost on the stops the model is drafting, in the eval's plan format
// (T1.11). Code prices every item from the catalog and never adds a ticket price; the stops carry
// no money (the schema refuses a money field). Code computes the draft's cost again, whatever the
// model heard.

export function computeCostTool(catalog: PlaceCatalog) {
  return defineTool({
    name: 'compute_cost',
    description:
      'What the stops cost each member and the group, in VND, computed from the menu prices of ' +
      'the items chosen. Takes the stops as you would answer them. An item that is not on its ' +
      'stop’s menu counts 0.',
    args: planStopsSchema,
    run: (json, { request }) => {
      const parsed = fromPlanStops(json, request);
      if (!parsed.ok) throw new ToolError(`invalid arguments: ${parsed.issues.join('; ')}`);
      return computeCost(
        parsed.schedule,
        request.members.map((m) => m.label),
        catalog,
      );
    },
  });
}

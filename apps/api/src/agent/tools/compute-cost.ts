import type { PlaceCatalog } from '../../catalog/place-catalog';
import { computeCost } from '../../domain/cost';
import { fromScheduleJson, scheduleSchema } from '../../domain/schedule.schema';
import { defineTool } from '../tool';

// compute_cost: A2's computeCost on a schedule the model is drafting. Code prices every item from
// the catalog and never adds a ticket price; the schedule carries no money (its schema refuses a
// money field). Optional for the model: code computes the draft's cost again, whatever it heard.

export function computeCostTool(catalog: PlaceCatalog) {
  return defineTool({
    name: 'compute_cost',
    description:
      'What a schedule costs each member and the group, in VND, computed from the menu prices of ' +
      'the items chosen. Takes the schedule as you would answer it. An item that is not on its ' +
      'stop’s menu counts 0, and a label that is not a member of this run is left out.',
    args: scheduleSchema,
    run: (schedule, { request }) =>
      computeCost(
        fromScheduleJson(schedule),
        request.members.map((m) => m.label),
        catalog,
      ),
  });
}

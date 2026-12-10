import { z } from 'zod';
import { defineTool } from '../tool';

// get_profile: who the plan is for, as labels only. Each field is copied by name, so nothing else
// a member object carries at run time (an email, a user id) can reach the model.

export const getProfileTool = defineTool({
  name: 'get_profile',
  description:
    'The members of this run, labelled m1, m2, and so on: the interests of each, and the places ' +
    'each has already visited. Takes no arguments.',
  args: z.strictObject({}),
  run: (_args, { request }) => ({
    members: request.members.map((m) => ({
      member: m.label,
      interests: [...m.interests],
      // Check-ins arrive in PA5; until then nobody has visited anything.
      visitedPlaceIds: [],
    })),
  }),
});

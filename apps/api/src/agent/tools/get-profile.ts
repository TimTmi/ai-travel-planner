import { z } from 'zod';
import { ToolError, defineTool } from '../tool';

// get_profile: one member of the run, by the label the model sees (m1, m2, …), as the eval names
// its argument (`member`). The label is looked up in the caller's own request only, so no value
// the model sends (another run's label, `me`, a user id) reaches anyone else's data: it is a tool
// error. Each field is copied by name, so nothing else a member object carries at run time (an
// email, a user id) can reach the model.

export const getProfileTool = defineTool({
  name: 'get_profile',
  description:
    'One member of this run, by label (m1, m2, and so on, as the request gives them): their ' +
    'interests, and the places they have already visited. One member per call.',
  args: z.strictObject({ member: z.string().min(1) }),
  run: ({ member }, { request }) => {
    const found = request.members.find((m) => m.label === member);
    if (!found) {
      const labels = request.members.map((m) => m.label).join(', ');
      throw new ToolError(`${member} is not a member of this run; the members are ${labels}`);
    }
    return {
      member: found.label,
      interests: [...found.interests],
      // Check-ins arrive in PA5; until then nobody has visited anything.
      visitedPlaceIds: [],
    };
  },
});

import { fireworksFromEnv } from '../../model/fireworks';
import { systemClock } from '../run-clock';
import { parseCommandArgs, runAgentCommand } from './agent-command';

// The agent command (T2.1) with the real model. Never run by a unit or contract test; the CI Eval
// job runs it (.github/workflows/ci.yml). From the repository root:
//   pnpm agent --data data --requests eval/dev-set/requests.jsonl --out runs/<date>-dev
// which builds apps/api and runs this file, so the paths are the root's. The key comes from the
// root .env if it exists, else from the environment (env.ts). Exit codes: agent-command.ts, ExitCode.

async function main(): Promise<void> {
  const args = parseCommandArgs(process.argv.slice(2));
  if (!args.ok) {
    console.error(args.error);
    process.exitCode = 2;
    return;
  }
  process.exitCode = await runAgentCommand(
    {
      model: fireworksFromEnv,
      clock: systemClock,
      stdout: (line) => console.log(line),
      stderr: (line) => console.error(line),
    },
    args.options,
  );
}

main().catch((error: unknown) => {
  // A bug outside any one request's run: the files may lack lines.
  console.error(error instanceof Error ? (error.stack ?? error.message) : error);
  process.exitCode = 3;
});

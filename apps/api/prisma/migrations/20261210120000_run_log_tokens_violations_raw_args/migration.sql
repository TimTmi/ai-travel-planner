-- AlterTable
ALTER TABLE "agent_runs" ADD COLUMN     "input_tokens" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "output_tokens" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "violations_blocked" JSONB NOT NULL DEFAULT '[]';

-- AlterTable: nothing writes tool_calls yet (A8 is its first writer), so no row is converted.
ALTER TABLE "tool_calls" ALTER COLUMN "args" SET DATA TYPE TEXT USING "args"::TEXT;

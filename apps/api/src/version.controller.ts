import { Controller, Get } from '@nestjs/common';

export interface VersionResponse {
  /** The deployed commit (Render sets RENDER_GIT_COMMIT on every deploy); null when run locally. */
  commit: string | null;
  /** When this process started, ISO 8601 UTC: a restart or a new deploy changes it. */
  startedAt: string;
}

const STARTED_AT = new Date().toISOString();

// Public and needs no database, so the marker can check which commit runs (PA#5 criterion 1).
@Controller('version')
export class VersionController {
  @Get()
  get(): VersionResponse {
    return { commit: process.env.RENDER_GIT_COMMIT || null, startedAt: STARTED_AT };
  }
}

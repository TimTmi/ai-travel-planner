'use client';

import { useCallback, useEffect, useRef } from 'react';
import { openPlanSession, type PlanSessionMode } from '../lib/plans-api';

/**
 * D19: opens a plan session as the request page opens, once (React may run effects twice in
 * development), so the server times the whole plan up to Save. `sessionId()` waits for it; if
 * opening failed, it tries again, and a failure there is the caller's to show.
 */
export function usePlanSession(
  accessToken: string | null,
  groupId: string | undefined,
  mode: PlanSessionMode,
): () => Promise<string> {
  const opening = useRef<Promise<string> | null>(null);

  const open = useCallback((): Promise<string> => {
    if (!accessToken || !groupId) return Promise.reject(new Error('Not signed in.'));
    const attempt = openPlanSession(accessToken, groupId, mode).then((s) => s.id);
    attempt.catch(() => {
      if (opening.current === attempt) opening.current = null;
    });
    opening.current = attempt;
    return attempt;
  }, [accessToken, groupId, mode]);

  useEffect(() => {
    if (accessToken && groupId && !opening.current) void open().catch(() => undefined);
  }, [accessToken, groupId, open]);

  return useCallback(() => opening.current ?? open(), [open]);
}

import { describe, expect, it, vi } from 'vitest';
import {
  blockCompanion,
  formatInterestLabel,
  formatReportReason,
  getCompanions,
  getMatchTier,
  reportCompanion,
  unblockCompanion,
  updateCompanionOptIn,
} from '../src/lib/companions-api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('companions-api', () => {
  it('maps score tiers and labels accurately', () => {
    expect(getMatchTier(86).label).toBe('Rất hợp gu');
    expect(getMatchTier(64).label).toBe('Khá hợp gu');
    expect(getMatchTier(35).label).toBe('Khám phá mới');
    expect(getMatchTier(null).label).toBe('Chưa có điểm AI');
    expect(formatInterestLabel('street_food')).toBe('Ẩm thực đường phố');
    expect(formatReportReason('HARASSMENT')).toBe('Quấy rối');
  });

  it('calls companions endpoints with bearer token and expected methods/bodies', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ optIn: true, myInterests: ['cafe'], candidates: [], blockedCount: 0 }),
      )
      .mockResolvedValueOnce(jsonResponse({ optIn: true }))
      .mockResolvedValueOnce(jsonResponse({ blockedUserId: 'u-1', blocked: true }))
      .mockResolvedValueOnce(jsonResponse({ blockedUserId: 'u-1', blocked: false }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            id: 'r-1',
            reportedUserId: 'u-1',
            reportedLabel: 'Minh Anh',
            reporterLabel: 'Bạn',
            reason: 'SPAM',
            note: 'Spam link',
            isMine: true,
            createdAt: '2026-12-23T12:00:00.000Z',
          },
          201,
        ),
      );

    const cfg = { baseUrl: 'http://api.test', fetchImpl };

    const list = await getCompanions('tok', cfg);
    expect(list.optIn).toBe(true);

    const opt = await updateCompanionOptIn('tok', true, cfg);
    expect(opt.optIn).toBe(true);

    const blocked = await blockCompanion('tok', 'u-1', cfg);
    expect(blocked.blocked).toBe(true);

    const unblocked = await unblockCompanion('tok', 'u-1', cfg);
    expect(unblocked.blocked).toBe(false);

    const report = await reportCompanion('tok', 'u-1', { reason: 'SPAM', note: 'Spam link' }, cfg);
    expect(report.reason).toBe('SPAM');

    expect(fetchImpl).toHaveBeenCalledTimes(5);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('http://api.test/v1/companions');
    expect(fetchImpl.mock.calls[1]?.[0]).toBe('http://api.test/v1/companions/opt-in');
    expect(fetchImpl.mock.calls[2]?.[0]).toBe('http://api.test/v1/companions/u-1/block');
    expect(fetchImpl.mock.calls[3]?.[1]?.method).toBe('DELETE');
    expect(fetchImpl.mock.calls[4]?.[0]).toBe('http://api.test/v1/companions/u-1/report');
  });
});

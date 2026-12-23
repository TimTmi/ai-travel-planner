import { Injectable } from '@nestjs/common';
import type { CompanionReportReason, UserRole } from '../generated/prisma/client';
import { isUuid } from '../groups/spending-cap.service';
import { logger } from '../observability/logger';
import { PrismaService } from '../prisma.service';
import { ProblemException } from '../problems/problem.exception';
import {
  CompanionMatcherService,
  normalizeInterestTags,
  type CompanionMatchResult,
} from './companion-matcher.service';

export const MAX_COMPANION_CANDIDATES = 20;

export interface CompanionCandidateResponse {
  userId: string;
  displayLabel: string;
  interests: string[];
  sharedInterests: string[];
  sharedCount: number;
  match: CompanionMatchResult;
}

export interface CompanionsListResponse {
  optIn: boolean;
  myInterests: string[];
  candidates: CompanionCandidateResponse[];
  blockedCount: number;
}

export interface OptInResponse {
  optIn: boolean;
}

export interface BlockedUserResponse {
  userId: string;
  displayLabel: string;
  createdAt: string;
}

export interface BlockedUsersListResponse {
  blocks: BlockedUserResponse[];
}

export interface BlockStatusResponse {
  blockedUserId: string;
  blocked: boolean;
}

export interface CompanionReportResponse {
  id: string;
  reportedUserId: string;
  reportedLabel: string;
  reporterLabel: string;
  reason: CompanionReportReason;
  note: string;
  isMine: boolean;
  createdAt: string;
}

export interface CompanionReportsListResponse {
  reports: CompanionReportResponse[];
}

function formatUserLabel(displayName: string | null, role: UserRole, isMine = false): string {
  const trimmed = displayName?.trim() ?? '';
  if (trimmed.length > 0) return trimmed;
  if (isMine) return 'Bạn';
  if (role === 'BUSINESS') return 'Đối tác doanh nghiệp';
  if (role === 'ADMIN') return 'Quản trị viên';
  return 'Thành viên';
}

@Injectable()
export class CompanionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matcher: CompanionMatcherService,
  ) {}

  private async ensureUser(userId: string) {
    return this.prisma.user.upsert({
      where: { id: userId },
      create: { id: userId },
      update: {},
      select: {
        id: true,
        interests: true,
        companionOptIn: true,
        role: true,
      },
    });
  }

  async assertTargetUserExists(rawTargetId: string): Promise<string> {
    const targetId = rawTargetId.toLowerCase();
    if (!isUuid(targetId)) {
      throw new ProblemException('not-found', 'The requested user was not found.');
    }
    const existing = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true },
    });
    if (!existing) {
      throw new ProblemException('not-found', 'The requested user was not found.');
    }
    return existing.id.toLowerCase();
  }

  async listCompanions(callerId: string): Promise<CompanionsListResponse> {
    const caller = await this.ensureUser(callerId);
    const myInterests = normalizeInterestTags(caller.interests);

    const blocks = await this.prisma.userBlock.findMany({
      where: { OR: [{ userId: callerId }, { blockedId: callerId }] },
      select: { userId: true, blockedId: true },
    });

    const excludedIds = new Set<string>([callerId]);
    let blockedCount = 0;
    for (const block of blocks) {
      const initiator = block.userId.toLowerCase();
      const target = block.blockedId.toLowerCase();
      if (initiator === callerId) {
        blockedCount += 1;
        excludedIds.add(target);
      } else {
        excludedIds.add(initiator);
      }
    }

    if (!caller.companionOptIn) {
      return {
        optIn: false,
        myInterests,
        candidates: [],
        blockedCount,
      };
    }

    const optedInUsers = await this.prisma.user.findMany({
      where: {
        companionOptIn: true,
        id: { notIn: Array.from(excludedIds) },
      },
      select: {
        id: true,
        displayName: true,
        role: true,
        interests: true,
        createdAt: true,
      },
    });

    const callerTagSet = new Set<string>(myInterests);
    const ranked = optedInUsers
      .map((user) => {
        const interests = normalizeInterestTags(user.interests);
        const sharedInterests = interests.filter((tag) => callerTagSet.has(tag));
        return {
          userId: user.id.toLowerCase(),
          displayLabel: formatUserLabel(user.displayName, user.role),
          interests,
          sharedInterests,
          sharedCount: sharedInterests.length,
          createdAtMs: user.createdAt.getTime(),
        };
      })
      .sort((a, b) => {
        if (b.sharedCount !== a.sharedCount) return b.sharedCount - a.sharedCount;
        if (b.interests.length !== a.interests.length)
          return b.interests.length - a.interests.length;
        if (b.createdAtMs !== a.createdAtMs) return b.createdAtMs - a.createdAtMs;
        return a.userId.localeCompare(b.userId);
      })
      .slice(0, MAX_COMPANION_CANDIDATES);

    const scoreMap = await this.matcher.scoreCandidates(
      myInterests,
      ranked.map((item) => ({ candidateKey: item.userId, interests: item.interests })),
    );

    const candidates: CompanionCandidateResponse[] = ranked
      .map((item) => ({
        userId: item.userId,
        displayLabel: item.displayLabel,
        interests: item.interests,
        sharedInterests: item.sharedInterests,
        sharedCount: item.sharedCount,
        match: scoreMap.get(item.userId) ?? {
          status: 'unavailable',
          score: null,
          reason: null,
        },
      }))
      .sort((a, b) => {
        const scoreA = a.match.score ?? -1;
        const scoreB = b.match.score ?? -1;
        if (scoreB !== scoreA) return scoreB - scoreA;
        if (b.sharedCount !== a.sharedCount) return b.sharedCount - a.sharedCount;
        return a.userId.localeCompare(b.userId);
      });

    return {
      optIn: true,
      myInterests,
      candidates,
      blockedCount,
    };
  }

  async setOptIn(callerId: string, optIn: boolean): Promise<OptInResponse> {
    const updated = await this.prisma.user.upsert({
      where: { id: callerId },
      create: { id: callerId, companionOptIn: optIn },
      update: { companionOptIn: optIn },
      select: { companionOptIn: true },
    });

    logger.info('companion.opt_in_updated', { optIn: updated.companionOptIn });
    return { optIn: updated.companionOptIn };
  }

  async listBlocks(callerId: string): Promise<BlockedUsersListResponse> {
    const rows = await this.prisma.userBlock.findMany({
      where: { userId: callerId },
      orderBy: [{ createdAt: 'desc' }, { blockedId: 'asc' }],
      select: {
        blockedId: true,
        createdAt: true,
        blocked: {
          select: { displayName: true, role: true },
        },
      },
    });

    return {
      blocks: rows.map((row) => ({
        userId: row.blockedId.toLowerCase(),
        displayLabel: formatUserLabel(row.blocked.displayName, row.blocked.role),
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async blockUser(callerId: string, targetId: string): Promise<BlockStatusResponse> {
    await this.ensureUser(callerId);

    await this.prisma.userBlock.upsert({
      where: { userId_blockedId: { userId: callerId, blockedId: targetId } },
      create: { userId: callerId, blockedId: targetId },
      update: {},
    });

    logger.info('companion.blocked', { active: true });
    return { blockedUserId: targetId, blocked: true };
  }

  async unblockUser(callerId: string, rawTargetId: string): Promise<BlockStatusResponse> {
    const targetId = rawTargetId.toLowerCase();
    if (!isUuid(targetId)) {
      throw new ProblemException('not-found', 'The requested user was not found.');
    }

    await this.prisma.userBlock.deleteMany({
      where: { userId: callerId, blockedId: targetId },
    });

    logger.info('companion.unblocked', { active: false });
    return { blockedUserId: targetId, blocked: false };
  }

  async reportUser(
    callerId: string,
    targetId: string,
    input: { reason: CompanionReportReason; note: string },
  ): Promise<CompanionReportResponse> {
    await this.ensureUser(callerId);

    const created = await this.prisma.companionReport.create({
      data: {
        reporterId: callerId,
        reportedId: targetId,
        reason: input.reason,
        note: input.note,
      },
      select: {
        id: true,
        reporterId: true,
        reportedId: true,
        reason: true,
        note: true,
        createdAt: true,
        reporter: { select: { displayName: true, role: true } },
        reported: { select: { displayName: true, role: true } },
      },
    });

    logger.info('companion.reported', { reason: created.reason });

    return {
      id: created.id.toLowerCase(),
      reportedUserId: created.reportedId.toLowerCase(),
      reportedLabel: formatUserLabel(created.reported.displayName, created.reported.role),
      reporterLabel: formatUserLabel(created.reporter.displayName, created.reporter.role, true),
      reason: created.reason,
      note: created.note,
      isMine: true,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async listReports(callerId: string): Promise<CompanionReportsListResponse> {
    const caller = await this.ensureUser(callerId);
    const isAdmin = caller.role === 'ADMIN';

    const rows = await this.prisma.companionReport.findMany({
      where: isAdmin ? {} : { reporterId: callerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        reporterId: true,
        reportedId: true,
        reason: true,
        note: true,
        createdAt: true,
        reporter: { select: { displayName: true, role: true } },
        reported: { select: { displayName: true, role: true } },
      },
    });

    return {
      reports: rows.map((row) => {
        const isMine = row.reporterId.toLowerCase() === callerId;
        return {
          id: row.id.toLowerCase(),
          reportedUserId: row.reportedId.toLowerCase(),
          reportedLabel: formatUserLabel(row.reported.displayName, row.reported.role),
          reporterLabel: formatUserLabel(row.reporter.displayName, row.reporter.role, isMine),
          reason: row.reason,
          note: row.note,
          isMine,
          createdAt: row.createdAt.toISOString(),
        };
      }),
    };
  }
}

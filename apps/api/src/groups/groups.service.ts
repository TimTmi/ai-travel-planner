import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { isUuid } from './spending-cap.service';

export interface GroupMemberResponse {
  userId: string;
  capVnd: number | null;
  updatedAt: string;
}

export interface GroupResponse {
  id: string;
  totalVnd: number;
  createdBy: string | null;
  inviteToken: string;
  createdAt: string;
  members: GroupMemberResponse[];
}

export interface GroupSummaryResponse {
  id: string;
  totalVnd: number;
  createdBy: string | null;
  memberCount: number;
  createdAt: string;
}

export interface RotatedInviteTokenResponse {
  groupId: string;
  inviteToken: string;
}

export type RotateInviteTokenResult =
  | { kind: 'ok'; result: RotatedInviteTokenResponse }
  | { kind: 'not-found' }
  | { kind: 'forbidden' };

interface GroupWithMembersRow {
  id: string;
  totalVnd: bigint;
  createdBy: string | null;
  inviteToken: string;
  createdAt: Date;
  members: {
    userId: string;
    capVnd: bigint | null;
    updatedAt: Date;
  }[];
}

function generateInviteToken(): string {
  return randomBytes(16).toString('hex');
}

function serializeGroup(row: GroupWithMembersRow): GroupResponse {
  return {
    id: row.id.toLowerCase(),
    totalVnd: Number(row.totalVnd),
    createdBy: row.createdBy === null ? null : row.createdBy.toLowerCase(),
    inviteToken: row.inviteToken,
    createdAt: row.createdAt.toISOString(),
    members: row.members.map((member) => ({
      userId: member.userId.toLowerCase(),
      capVnd: member.capVnd === null ? null : Number(member.capVnd),
      updatedAt: member.updatedAt.toISOString(),
    })),
  };
}

async function ensureUser(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  // ON CONFLICT DO NOTHING is concurrency-safe when two first-time requests arrive together.
  await tx.user.createMany({ data: [{ id: userId }], skipDuplicates: true });
}

@Injectable()
export class GroupsService {
  constructor(private readonly prisma: PrismaService) {}

  async createGroup(callerId: string, totalVnd: bigint): Promise<GroupResponse> {
    return this.prisma.$transaction(async (tx) => {
      await ensureUser(tx, callerId);

      const created = await tx.group.create({
        data: {
          totalVnd,
          createdBy: callerId,
          inviteToken: generateInviteToken(),
          members: { create: { userId: callerId, capVnd: null } },
        },
        include: { members: { orderBy: { userId: 'asc' } } },
      });

      return serializeGroup(created);
    });
  }

  async listGroups(callerId: string): Promise<GroupSummaryResponse[]> {
    if (!isUuid(callerId)) return [];

    const rows = await this.prisma.group.findMany({
      where: { members: { some: { userId: callerId } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        totalVnd: true,
        createdBy: true,
        createdAt: true,
        _count: { select: { members: true } },
      },
    });

    return rows.map((row) => ({
      id: row.id.toLowerCase(),
      totalVnd: Number(row.totalVnd),
      createdBy: row.createdBy === null ? null : row.createdBy.toLowerCase(),
      memberCount: row._count.members,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async getGroup(groupId: string, callerId: string): Promise<GroupResponse | null> {
    if (!isUuid(groupId) || !isUuid(callerId)) return null;

    const group = await this.prisma.group.findFirst({
      where: { id: groupId, members: { some: { userId: callerId } } },
      include: { members: { orderBy: { userId: 'asc' } } },
    });

    return group ? serializeGroup(group) : null;
  }

  async rotateInviteToken(groupId: string, callerId: string): Promise<RotateInviteTokenResult> {
    if (!isUuid(groupId) || !isUuid(callerId)) return { kind: 'not-found' };

    const membership = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: callerId } },
      select: { group: { select: { createdBy: true } } },
    });
    if (!membership) return { kind: 'not-found' };
    if (membership.group.createdBy?.toLowerCase() !== callerId) return { kind: 'forbidden' };

    const updated = await this.prisma.group.update({
      where: { id: groupId },
      data: { inviteToken: generateInviteToken() },
      select: { id: true, inviteToken: true },
    });

    return {
      kind: 'ok',
      result: { groupId: updated.id.toLowerCase(), inviteToken: updated.inviteToken },
    };
  }

  async joinByInviteToken(callerId: string, inviteToken: string): Promise<GroupResponse | null> {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.group.findUnique({
        where: { inviteToken },
        select: { id: true },
      });
      if (!found) return null;

      await ensureUser(tx, callerId);

      // ON CONFLICT DO NOTHING keeps existing capVnd and updatedAt unchanged on repeated joins.
      await tx.groupMember.createMany({
        data: [{ groupId: found.id, userId: callerId, capVnd: null }],
        skipDuplicates: true,
      });

      const group = await tx.group.findUniqueOrThrow({
        where: { id: found.id },
        include: { members: { orderBy: { userId: 'asc' } } },
      });

      return serializeGroup(group);
    });
  }
}

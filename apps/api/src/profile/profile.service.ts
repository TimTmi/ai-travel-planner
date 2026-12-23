import { Injectable } from '@nestjs/common';
import type { Interest } from '../domain/types';
import type { UserRole } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';

export interface ProfileResponse {
  userId: string;
  interests: string[];
  displayName: string | null;
  role: UserRole;
}

const PROFILE_SELECT = { id: true, interests: true, displayName: true, role: true } as const;

function toResponse(user: {
  id: string;
  interests: string[];
  displayName: string | null;
  role: UserRole;
}): ProfileResponse {
  return {
    userId: user.id.toLowerCase(),
    interests: user.interests,
    displayName: user.displayName,
    role: user.role,
  };
}

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(callerId: string): Promise<ProfileResponse> {
    return this.prisma.$transaction(async (tx) => {
      await tx.user.createMany({ data: [{ id: callerId }], skipDuplicates: true });

      const user = await tx.user.findUniqueOrThrow({
        where: { id: callerId },
        select: PROFILE_SELECT,
      });

      return toResponse(user);
    });
  }

  /** displayName undefined leaves the stored name unchanged; null clears it. */
  async updateProfile(
    callerId: string,
    interests: Interest[],
    displayName?: string | null,
  ): Promise<ProfileResponse> {
    return this.prisma.$transaction(async (tx) => {
      await tx.user.createMany({ data: [{ id: callerId }], skipDuplicates: true });

      const user = await tx.user.update({
        where: { id: callerId },
        data: displayName === undefined ? { interests } : { interests, displayName },
        select: PROFILE_SELECT,
      });

      return toResponse(user);
    });
  }
}

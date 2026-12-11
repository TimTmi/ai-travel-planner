import { Injectable } from '@nestjs/common';
import type { Interest } from '../domain/types';
import { PrismaService } from '../prisma.service';

export interface ProfileResponse {
  userId: string;
  interests: string[];
}

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(callerId: string): Promise<ProfileResponse> {
    return this.prisma.$transaction(async (tx) => {
      await tx.user.createMany({ data: [{ id: callerId }], skipDuplicates: true });

      const user = await tx.user.findUniqueOrThrow({
        where: { id: callerId },
        select: { id: true, interests: true },
      });

      return {
        userId: user.id.toLowerCase(),
        interests: user.interests,
      };
    });
  }

  async updateProfile(callerId: string, interests: Interest[]): Promise<ProfileResponse> {
    return this.prisma.$transaction(async (tx) => {
      await tx.user.createMany({ data: [{ id: callerId }], skipDuplicates: true });

      const user = await tx.user.update({
        where: { id: callerId },
        data: { interests },
        select: { id: true, interests: true },
      });

      return {
        userId: user.id.toLowerCase(),
        interests: user.interests,
      };
    });
  }
}

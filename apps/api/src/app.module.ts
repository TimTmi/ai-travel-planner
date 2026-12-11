import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { SupabaseAuthGuard } from './auth/supabase-auth.guard';
import { SupabaseAuthService } from './auth/supabase-auth.service';
import { catalogProvider } from './catalog/catalog.provider';
import { GroupsController } from './groups/groups.controller';
import { GroupsService } from './groups/groups.service';
import { SpendingCapController } from './groups/spending-cap.controller';
import { SpendingCapService } from './groups/spending-cap.service';
import { HealthController } from './health.controller';
import { PlacesController } from './places/places.controller';
import { PlacesService } from './places/places.service';
import { PrismaService } from './prisma.service';
import { ProblemDetailsFilter } from './problems/problem-details.filter';
import { ProfileController } from './profile/profile.controller';
import { ProfileService } from './profile/profile.service';

@Module({
  controllers: [
    HealthController,
    GroupsController,
    SpendingCapController,
    ProfileController,
    PlacesController,
  ],
  providers: [
    PrismaService,
    SupabaseAuthService,
    SupabaseAuthGuard,
    catalogProvider,
    GroupsService,
    SpendingCapService,
    ProfileService,
    PlacesService,
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
  ],
})
export class AppModule {}

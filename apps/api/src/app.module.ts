import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { agentProviders } from './agent/agent.providers';
import { SupabaseAuthGuard } from './auth/supabase-auth.guard';
import { SupabaseAuthService } from './auth/supabase-auth.service';
import { catalogProvider } from './catalog/catalog.provider';
import { CompanionMatcherService } from './companions/companion-matcher.service';
import { CompanionsController } from './companions/companions.controller';
import { CompanionsService } from './companions/companions.service';
import { GroupsController } from './groups/groups.controller';
import { GroupsService } from './groups/groups.service';
import { SpendingCapController } from './groups/spending-cap.controller';
import { SpendingCapService } from './groups/spending-cap.service';
import { HealthController } from './health.controller';
import { VersionController } from './version.controller';
import { PlacesController } from './places/places.controller';
import { PlacesService } from './places/places.service';
import { PlanRunsController } from './plans/plan-runs.controller';
import { PlanRunsService } from './plans/plan-runs.service';
import { PlanSessionsController } from './plans/plan-sessions.controller';
import { PlanSessionsService } from './plans/plan-sessions.service';
import { PostsController } from './posts/posts.controller';
import { PostsService } from './posts/posts.service';
import { PrismaService } from './prisma.service';
import { ProblemDetailsFilter } from './problems/problem-details.filter';
import { ProfileController } from './profile/profile.controller';
import { ProfileService } from './profile/profile.service';
import { TelemetryShutdown } from './observability/telemetry';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { RunLogService } from './run-log/run-log.service';
import { liveWeatherProvider } from './weather/weather.providers';
import { YourPlacesController } from './your-places/your-places.controller';
import { YourPlacesService } from './your-places/your-places.service';

@Module({
  controllers: [
    HealthController,
    VersionController,
    GroupsController,
    SpendingCapController,
    ProfileController,
    PlacesController,
    PlanRunsController,
    PlanSessionsController,
    PostsController,
    YourPlacesController,
    CompanionsController,
    ReportsController,
  ],
  providers: [
    PrismaService,
    TelemetryShutdown,
    SupabaseAuthService,
    SupabaseAuthGuard,
    catalogProvider,
    liveWeatherProvider,
    ...agentProviders,
    RunLogService,
    GroupsService,
    SpendingCapService,
    ProfileService,
    PlacesService,
    PlanRunsService,
    PlanSessionsService,
    PostsService,
    YourPlacesService,
    CompanionMatcherService,
    CompanionsService,
    ReportsService,
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
  ],
})
export class AppModule {}

import { Controller, Get, Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { AI_DEEP, CONFIG, FILE_STORAGE, LOGIN_LIMITER, MAILER } from './di.js'
import type { Config } from './config.js'
import { DbModule } from './db/db.module.js'
import { AllExceptionsFilter } from './common/errors.js'
import { AuthGuard, Public } from './auth/auth.guard.js'
import { AuthController } from './auth/auth.controller.js'
import { createMemoryLimiter, createUpstashLimiter } from './auth/login-limiter.js'
import { UsersController } from './users/users.controller.js'
import { createConsoleMailer, createResendMailer, createSmtpMailer } from './mail/mailer.js'
import { YearsController } from './catalog/years.controller.js'
import { TopicsController } from './catalog/topics.controller.js'
import { ProjectsController } from './projects/projects.controller.js'
import { MilestonesController } from './milestones/milestones.controller.js'
import { EvaluationsController } from './evaluations/evaluations.controller.js'
import { ReviewsController } from './reviews/reviews.controller.js'
import { ReportsController } from './reports/reports.controller.js'
import { GradebookController } from './gradebook/gradebook.controller.js'
import { ImportsController } from './imports/imports.controller.js'
import { DefenseController } from './defense/defense.controller.js'
import { ExternalController } from './defense/external.controller.js'
import { ProtocolController } from './defense/protocol.controller.js'
import { FinalReportController } from './reports/final-report.controller.js'
import { JobsController, JobsService } from './notify/jobs.js'
import { HomeController } from './notify/home.controller.js'
import { CalendarController } from './notify/calendar.controller.js'
import { ChannelController } from './notify/channel.controller.js'
import { RegistryController } from './registry/registry.controller.js'
import { OrgController } from './org/org.controller.js'
import { SubmissionsController } from './submissions/submissions.controller.js'
import { NotebookController } from './notebook/notebook.controller.js'
import { createMemoryStorage, createSupabaseStorage } from './submissions/storage.js'
import { AiController } from './ai/ai.controller.js'
import { SurveysController } from './surveys/surveys.controller.js'
import { TestimonialsController } from './testimonials/testimonials.controller.js'
import { createClaudeChecker } from './ai/ai.js'

@Controller('health')
class HealthController {
  @Public()
  @Get()
  health() {
    return { status: 'ok' }
  }
}

@Module({
  imports: [DbModule],
  controllers: [
    HealthController,
    AuthController,
    UsersController,
    YearsController,
    TopicsController,
    ProjectsController,
    MilestonesController,
    EvaluationsController,
    ReviewsController,
    ReportsController,
    GradebookController,
    ImportsController,
    DefenseController,
    ExternalController,
    ProtocolController,
    FinalReportController,
    JobsController,
    HomeController,
    CalendarController,
    ChannelController,
    RegistryController,
    NotebookController,
    OrgController,
    SubmissionsController,
    AiController,
    SurveysController,
    TestimonialsController,
  ],
  providers: [
    JobsService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    {
      provide: LOGIN_LIMITER,
      inject: [CONFIG],
      useFactory: (c: Config) => (c.upstashUrl && c.upstashToken ? createUpstashLimiter(c.upstashUrl, c.upstashToken) : createMemoryLimiter()),
    },
    {
      provide: MAILER,
      inject: [CONFIG],
      useFactory: (c: Config) =>
        c.smtp ? createSmtpMailer(c.smtp.host, c.smtp.port, c.smtp.user, c.smtp.pass, c.emailFrom ?? c.smtp.user)
        : c.resendApiKey && c.emailFrom ? createResendMailer(c.resendApiKey, c.emailFrom)
        : createConsoleMailer(),
    },
    {
      provide: AI_DEEP,
      inject: [CONFIG],
      useFactory: (c: Config) => createClaudeChecker(c.aiModel),
    },
    {
      provide: FILE_STORAGE,
      inject: [CONFIG],
      // shortcut: локалд санах ойн storage (сервер дахин эхлэхэд файл алга) — Supabase env тохируулбал бодит bucket.
      useFactory: (c: Config) =>
        c.supabaseUrl && c.supabaseServiceKey ? createSupabaseStorage(c.supabaseUrl, c.supabaseServiceKey, c.storageBucket) : createMemoryStorage(),
    },
  ],
})
export class AppModule {}

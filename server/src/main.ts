import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module.js'
import { configureApp } from './app.factory.js'
import { JobsService } from './notify/jobs.js'

const app = configureApp(await NestFactory.create(AppModule, { bodyParser: true }))
app.enableShutdownHooks()
const port = Number(process.env.PORT ?? 4000)
await app.listen(port)
console.log(`ДТЯУС API: http://localhost:${port}/api/health`)

// Локал/өөрийн сервер: scheduler-гүй тул интервалаар. Vercel (serverless) дээр POST /jobs/* -ийг scheduler дуудна.
if (process.env.NODE_ENV !== 'production' || process.env.RUN_JOBS === '1') {
  const jobs = app.get(JobsService)
  const run = (name: string, fn: () => Promise<unknown>) => fn().catch((e) => console.error(`[jobs] ${name}:`, e))
  setInterval(() => run('email', () => jobs.email()), 60_000)
  setInterval(() => run('reminders', () => jobs.reminders()), 3_600_000)
  run('reminders', () => jobs.reminders())
}

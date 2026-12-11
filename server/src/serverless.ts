// Vercel function-ийн оролт: NestJS (Express)-ийг нэг удаа үүсгээд instance дахин ашиглагдах үед хадгална.
// Локалд main.ts (app.listen) хэвээр; энэ файл зөвхөн api/index.js-ээр дуудагдана.
import 'reflect-metadata'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module.js'
import { configureApp } from './app.factory.js'

type Handler = (req: IncomingMessage, res: ServerResponse) => void
let ready: Promise<Handler> | undefined

async function bootstrap(): Promise<Handler> {
  const app = configureApp(await NestFactory.create(AppModule, { bodyParser: true, logger: ['error', 'warn'] }))
  await app.init()
  return app.getHttpAdapter().getInstance() as Handler
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  // Эхлүүлэх үед алдаа гарвал дараагийн хүсэлт дахин оролдоно (жишээ нь env дутуу байсныг засаад)
  ready ??= bootstrap().catch((e) => {
    ready = undefined
    throw e
  })
  const app = await ready
  app(req, res)
}

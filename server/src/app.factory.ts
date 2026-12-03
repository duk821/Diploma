import type { INestApplication } from '@nestjs/common'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'

/** Production болон тестэд ижил тохиргоо. CORS хэрэггүй: browser API-г Next.js-ийн /api rewrite-аар (нэг origin) дуудна. */
export function configureApp(app: INestApplication): INestApplication {
  const http = app.getHttpAdapter().getInstance() as { disable(name: string): void }
  http.disable('x-powered-by')
  app.use(helmet())
  app.use(cookieParser())
  app.setGlobalPrefix('api')
  return app
}

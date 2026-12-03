import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'
import { ZodError } from 'zod'

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message)
  }
}

export const unauthorized = (msg = 'Нэвтрэх шаардлагатай.') => new HttpError(401, 'unauthorized', msg)
export const forbidden = (msg = 'Энэ үйлдлийг хийх эрх танд байхгүй.') => new HttpError(403, 'forbidden', msg)
export const notFound = (msg = 'Бүртгэл олдсонгүй.') => new HttpError(404, 'not_found', msg)
export const badRequest = (msg: string, fields?: Record<string, string>) => new HttpError(400, 'validation', msg, fields)

interface PgLikeError {
  code?: string
  message?: string
  constraint?: string
}

/** Давхардлын constraint тус бүрийн ойлгомжтой мессеж. */
const UNIQUE_MESSAGES: Record<string, string> = {
  users_email_uk: 'Энэ имэйл хаягаар бүртгэл аль хэдийн байна.',
  users_student_code_uk: 'Энэ оюутны кодоор бүртгэл аль хэдийн байна.',
  projects_topic_active_uk: 'Энэ сэдвийг өөр баг түрүүлж илгээсэн байна.',
  project_members_one_per_year: 'Энэ оюутан энэ улиралд өөр төсөлд хамрагдсан байна.',
  project_members_pkey: 'Энэ оюутан төсөлд аль хэдийн нэмэгдсэн.',
  academic_years_uk: 'Ийм хичээлийн жил, улирал аль хэдийн байна.',
  milestones_uk: 'Энэ улиралд ийм milestone аль хэдийн байна.',
  criteria_uk: 'Энэ дарааллын дугаартай шалгуур аль хэдийн байна.',
  schedule_slots_uk: 'Энэ төсөлд энэ milestone-д хуваарь аль хэдийн байна.',
  reviews_project_id_key: 'Энэ төсөлд шүүмжлэгч аль хэдийн оноогдсон.',
}

/** PostgreSQL-ийн алдааг HTTP хариу болгоно. Trigger-ийн монгол мессежийг хэвээр дамжуулна. */
function fromPg(err: PgLikeError): HttpError | null {
  switch (err.code) {
    case '23505':
      // Constraint-гүй бол trigger-ийн монгол мессеж (жишээ нь өрөөний давхцал)
      return new HttpError(409, 'conflict', err.constraint ? UNIQUE_MESSAGES[err.constraint] || 'Ийм бүртгэл аль хэдийн байна.' : err.message || 'Ийм бүртгэл аль хэдийн байна.')
    case '23503':
      return new HttpError(400, 'invalid_reference', 'Холбогдох бүртгэл олдсонгүй.')
    case '23514':
      return err.constraint
        ? new HttpError(400, 'rule_violation', 'Өгөгдөл дүрэм зөрчсөн байна.', { constraint: err.constraint })
        : new HttpError(400, 'rule_violation', err.message ?? 'Өгөгдөл дүрэм зөрчсөн байна.')
    case '42501':
      return new HttpError(403, 'forbidden', err.message ?? 'Энэ үйлдлийг хийх эрх танд байхгүй.')
    case 'P0002':
      return new HttpError(404, 'not_found', err.message ?? 'Бүртгэл олдсонгүй.')
    default:
      return null
  }
}

function toHttpError(err: unknown): HttpError | null {
  if (err instanceof HttpError) return err
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {}
    for (const issue of err.issues) fields[issue.path.join('.') || '_'] ??= issue.message
    return badRequest('Оруулсан мэдээллээ шалгана уу.', fields)
  }
  if (err instanceof HttpException) {
    const status = err.getStatus()
    if (status === 404) return notFound('Ийм хаяг алга.')
    if (status === 400) return new HttpError(400, 'bad_request', 'Хүсэлтийн өгөгдөл буруу байна.')
    if (status === 413) return new HttpError(413, 'too_large', 'Хүсэлт хэт том байна.')
    return new HttpError(status, 'http_error', err.message)
  }
  if (err && typeof err === 'object') {
    // express body-parser-ийн JSON алдаа
    if ('type' in err && err.type === 'entity.parse.failed') return new HttpError(400, 'bad_json', 'Хүсэлтийн өгөгдөл буруу байна.')
    return fromPg(err as PgLikeError)
  }
  return null
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    let e = toHttpError(err)
    if (!e) {
      console.error(err)
      e = new HttpError(500, 'internal', 'Серверийн алдаа гарлаа. Дахин оролдоно уу.')
    }
    const res = host.switchToHttp().getResponse<Response>()
    // Файл татах endpoint-ийн @Header (text/csv, attachment) алдааны JSON-д үлдэхгүй
    res.removeHeader('Content-Disposition')
    res.type('application/json').status(e.status).json({ error: { code: e.code, message: e.message, fields: e.fields } })
  }
}

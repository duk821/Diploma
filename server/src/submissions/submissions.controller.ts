// Материал илгээх (оюутан): 1) upload URL авна, 2) browser файлыг Storage руу шууд илгээнэ,
// 3) баталгаажуулна — сервер Storage дахь объектын хэмжээ, төрлийг шалгаж бүртгэнэ (хувилбар +1).
import { Body, Controller, Get, Header, Inject, Param, Post, Query, StreamableFile } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { CONFIG, DATABASE, FILE_STORAGE } from '../di.js'
import type { Config } from '../config.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { projectAccess } from '../common/access.js'
import { parseId } from '../common/validation.js'
import { asUser, CurrentUser, type AuthUser } from '../auth/auth.guard.js'
import type { FileStorage } from './storage.js'

export const MAX_BYTES = 20 * 1024 * 1024
export const ALLOWED_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
}
const DOWNLOAD_TTL_SEC = 300
export const IMPORTED_PDF = /^imported-pdf\/([a-f0-9]{64})$/

const fileName = z.string({ error: 'Файлын нэр алга.' }).trim().min(1).max(200)
const uploadSchema = z.object({
  milestone_id: z.coerce.number().int().positive(),
  file_name: fileName,
  mime_type: z.string().refine((m) => m in ALLOWED_MIME, { error: 'Зөвхөн PDF, DOCX, PPTX файл илгээнэ.' }),
  size_bytes: z.coerce.number().int().positive().max(MAX_BYTES, { error: 'Файл 20 MB-аас ихгүй байна.' }),
})
const confirmSchema = z.object({
  milestone_id: z.coerce.number().int().positive(),
  storage_key: z.string().min(1).max(500),
  file_name: fileName,
  note: z.string().trim().max(1000).optional(),
})

/** Storage-ийн түлхүүрт зөвхөн аюулгүй тэмдэгт (кирилл нэрийг download-д file_name-ээр буцаана). */
const keyPrefix = (pid: number, mid: number) => `projects/${pid}/${mid}/`

@Controller()
export class SubmissionsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Post('projects/:pid/submissions/upload-url')
  async uploadUrl(@CurrentUser() user: AuthUser, @Param('pid') raw: string, @Body() body: unknown) {
    const pid = parseId(raw)
    const v = uploadSchema.parse(body)
    await asUser(this.db, user, (q) => this.checkCanSubmit(q, user, pid, v.milestone_id))
    const key = `${keyPrefix(pid, v.milestone_id)}${randomUUID()}.${ALLOWED_MIME[v.mime_type]}`
    const { url, token } = await this.storage.createUploadUrl(key)
    return { upload_url: url, token, storage_key: key }
  }

  @Post('projects/:pid/submissions')
  async confirm(@CurrentUser() user: AuthUser, @Param('pid') raw: string, @Body() body: unknown) {
    const pid = parseId(raw)
    const v = confirmSchema.parse(body)
    // Өөр төсөл/milestone-ийн файлыг «өөрийнх» болгохоос сэргийлнэ.
    if (!v.storage_key.startsWith(keyPrefix(pid, v.milestone_id)) || v.storage_key.includes('..')) throw forbidden('Файлын түлхүүр буруу.')
    const obj = await this.storage.stat(v.storage_key)
    if (!obj) throw badRequest('Файл Storage-д олдсонгүй. Дахин илгээнэ үү.')
    if (obj.size <= 0 || obj.size > MAX_BYTES || !(obj.contentType in ALLOWED_MIME)) {
      await this.storage.remove(v.storage_key)
      throw badRequest('Файл 20 MB-аас ихгүй PDF, DOCX, PPTX байх ёстой.')
    }
    try {
      const { rows } = await asUser(this.db, user, async (q) => {
        await this.checkCanSubmit(q, user, pid, v.milestone_id)
        return q.query(
          `insert into submissions (project_id, milestone_id, uploaded_by, file_name, storage_key, mime_type, size_bytes, version, note)
           values ($1, $2, $3, $4, $5, $6, $7,
                   (select coalesce(max(version), 0) + 1 from submissions where project_id = $1 and milestone_id = $2), $8)
           returning id, version`,
          [pid, v.milestone_id, user.id, v.file_name, v.storage_key, obj.contentType, obj.size, v.note ?? null],
        )
      })
      return { submission: rows[0] }
    } catch (e) {
      // Бүртгэгдээгүй файлыг санд өнчин үлдээхгүй. Аль хэдийн бүртгэгдсэн бол (давхар confirm) устгахгүй.
      const ref = await asUser(this.db, user, (q) => q.query(`select 1 from submissions where storage_key = $1`, [v.storage_key]))
      if (!ref.rows[0]) await this.storage.remove(v.storage_key).catch(() => {})
      throw e
    }
  }

  @Get('projects/:pid/submissions')
  async list(@CurrentUser() user: AuthUser, @Param('pid') raw: string) {
    const pid = parseId(raw)
    const { rows } = await asUser(this.db, user, async (q) => {
      await projectAccess(q, user, pid)
      return q.query(
        `select s.id, s.milestone_id, m.name as milestone_name, s.file_name, s.mime_type, s.size_bytes, s.version, s.note, s.created_at,
                u.full_name as uploaded_by_name,
                (select to_jsonb(a) - 'file_hash' - 'requested_by' from ai_checks a where a.submission_id = s.id and a.kind = 'quick') as ai,
                (select to_jsonb(a) - 'file_hash' - 'requested_by' from ai_checks a where a.submission_id = s.id and a.kind = 'deep') as ai_deep
           from submissions s join milestones m on m.id = s.milestone_id join users u on u.id = s.uploaded_by
          where s.project_id = $1 order by m.sort_order, s.version desc`,
        [pid],
      )
    })
    return { submissions: rows, ai_engine: this.config.aiEngine }
  }

  /** Богино хугацааны (5 мин) татах холбоос — зөвхөн төсөлд хандах эрхтэй хүнд. */
  /** ?inline=1: татахгүйгээр хөтөч дотор харах (PDF). */
  @Get('submissions/:id/download')
  async download(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Query('inline') inlineRaw?: string) {
    const id = parseId(raw)
    const inline = inlineRaw === '1'
    const s = await this.downloadable(user, id)
    if (!this.config.databaseUrl && IMPORTED_PDF.test(s.storage_key)) return { url: `/api/submissions/${id}/imported-file${inline ? '?inline=1' : ''}` }
    return { url: await this.storage.createDownloadUrl(s.storage_key, s.file_name, DOWNLOAD_TTL_SEC, inline), expires_in: DOWNLOAD_TTL_SEC }
  }

  @Get('submissions/:id/imported-file')
  @Header('Cache-Control', 'private, no-store')
  async importedFile(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Query('inline') inline?: string) {
    if (this.config.databaseUrl) throw notFound('Файл олдсонгүй.')
    const s = await this.downloadable(user, parseId(raw))
    const match = IMPORTED_PDF.exec(s.storage_key)
    if (!match) throw notFound('Файл олдсонгүй.')
    const path = resolve(this.config.pgliteDir, 'imported-submissions', `${match[1]}.pdf`)
    const file = await stat(path).catch(() => null)
    if (!file?.isFile() || file.size !== s.size_bytes) throw notFound('Файл олдсонгүй.')
    const name = encodeURIComponent(s.file_name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)
    return new StreamableFile(createReadStream(path), { type: 'application/pdf', length: file.size, disposition: `${inline === '1' ? 'inline' : 'attachment'}; filename*=UTF-8''${name}` })
  }

  private async downloadable(user: AuthUser, id: number) {
    return asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ project_id: number; storage_key: string; file_name: string; size_bytes: number }>(
        `select project_id, storage_key, file_name, size_bytes from submissions where id = $1`,
        [id],
      )
      if (!rows[0]) throw notFound('Файл олдсонгүй.')
      await projectAccess(q, user, rows[0].project_id)
      return rows[0]
    })
  }

  private async checkCanSubmit(q: Queryable, user: AuthUser, pid: number, mid: number) {
    const a = await projectAccess(q, user, pid)
    if (!a.isMember) throw forbidden('Зөвхөн төслийн гишүүн материал илгээнэ.')
    if (a.project.status !== 'approved') throw badRequest('Батлагдсан төсөлд л материал илгээнэ.')
    const { rows } = await q.query<{ is_open: boolean; code: string }>(
      `select is_open, code from milestones where id = $1 and academic_year_id = $2`,
      [mid, a.project.academic_year_id],
    )
    if (!rows[0]) throw notFound('Milestone олдсонгүй.')
    if (!rows[0].is_open) throw badRequest('Энэ үзлэгт материал илгээх хугацаа хаагдсан.')
  }
}

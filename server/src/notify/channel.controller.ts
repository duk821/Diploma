// Үндсэн суваг (4.4): пост (мэдэгдэл/даалгавар) зөвхөн багш; засах, устгах, тогтоох — зохиогч эсвэл тэнхим.
// Сэтгэгдэл, таалагдлаа — бүх нэвтэрсэн хэрэглэгч. Хавсралт ≤5, Storage signed URL-аар (submissions-тай ижил).
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { DATABASE, FILE_STORAGE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { isoDate, parseId } from '../common/validation.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { TEACHERS } from '../catalog/topics.controller.js'
import { ALLOWED_MIME, MAX_BYTES } from '../submissions/submissions.controller.js'
import type { FileStorage } from '../submissions/storage.js'
import { notify } from './notify.js'

const MAX_ATTACHMENTS = 5
const ATTACH_MIME: Record<string, string> = { ...ALLOWED_MIME, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx' }
const postSchema = z
  .object({
    kind: z.enum(['notice', 'task']).default('notice'),
    title: z.string().trim().min(2, { error: 'Гарчиг 2-оос дээш тэмдэгт.' }).max(200),
    body: z.string().trim().max(8000).default(''),
    milestone_id: z.coerce.number().int().positive().nullish(),
    due_date: isoDate.nullish(),
  })
  .refine((v) => v.kind === 'notice' || v.due_date, { error: 'Даалгаварт хугацаа заавал.', path: ['due_date'] })
const commentSchema = z.object({ body: z.string().trim().min(1, { error: 'Сэтгэгдэл хоосон байна.' }).max(2000) })
const pinSchema = z.object({ pinned: z.boolean() })
const uploadSchema = z.object({
  file_name: z.string().trim().min(1).max(200),
  mime_type: z.string().refine((m) => m in ATTACH_MIME, { error: 'Зөвхөн PDF, DOCX, PPTX, XLSX файл.' }),
  size_bytes: z.coerce.number().int().positive().max(MAX_BYTES, { error: 'Файл 20 MB-аас ихгүй байна.' }),
})
const confirmSchema = z.object({ storage_key: z.string().min(1).max(500), file_name: z.string().trim().min(1).max(200) })
const listSchema = z.object({ kind: z.enum(['notice', 'task']).optional() })
const DOWNLOAD_TTL_SEC = 300

@Controller()
export class ChannelController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  @Get('posts')
  async list(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const { kind } = listSchema.parse(query)
    return asUser(this.db, user, async (q) => ({ posts: await this.load(q, user, kind ?? null, null) }))
  }

  @Post('posts')
  @Roles(...TEACHERS)
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = postSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ id: number }>(
        `insert into posts (author_id, kind, title, body, milestone_id, due_date) values ($1, $2, $3, $4, $5, $6) returning id`,
        [user.id, v.kind, v.title, v.body, v.milestone_id ?? null, v.kind === 'task' ? v.due_date : null],
      )
      const all = await q.query<{ id: number }>(`select id from users where is_active and role <> 'admin' and id <> $1`, [user.id])
      await notify(q, all.rows.map((r) => r.id), { kind: 'post', title: `${v.kind === 'task' ? 'Шинэ даалгавар' : 'Шинэ мэдэгдэл'}: ${v.title}`, link: `/channel#post-${rows[0].id}` })
      return { post: (await this.load(q, user, null, rows[0].id))[0] }
    })
  }

  @Put('posts/:id')
  @Roles(...TEACHERS)
  async update(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = postSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      await this.canManage(q, user, id)
      await q.query(`update posts set kind = $2, title = $3, body = $4, milestone_id = $5, due_date = $6 where id = $1`, [
        id, v.kind, v.title, v.body, v.milestone_id ?? null, v.kind === 'task' ? v.due_date : null,
      ])
      return { post: (await this.load(q, user, null, id))[0] }
    })
  }

  @Delete('posts/:id')
  @Roles(...TEACHERS)
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    const keys = await asUser(this.db, user, async (q) => {
      await this.canManage(q, user, id)
      const { rows } = await q.query<{ storage_key: string }>(`select storage_key from post_attachments where post_id = $1`, [id])
      await q.query(`delete from posts where id = $1`, [id])
      return rows.map((r) => r.storage_key)
    })
    // DB-ээс устсаны дараа файл; Storage алдаа гарвал зөвхөн өнчин файл үлдэнэ
    for (const k of keys) await this.storage.remove(k).catch(() => {})
  }

  @Post('posts/:id/pin')
  @Roles(...TEACHERS)
  @HttpCode(200)
  async pin(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { pinned } = pinSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      await this.canManage(q, user, id)
      await q.query(`update posts set pinned = $2 where id = $1`, [id, pinned])
      return { post: (await this.load(q, user, null, id))[0] }
    })
  }

  @Post('posts/:id/react')
  @HttpCode(200)
  async react(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      await this.exists(q, id)
      const del = await q.query(`delete from post_reactions where post_id = $1 and user_id = $2 returning 1`, [id, user.id])
      if (!del.rows[0]) await q.query(`insert into post_reactions (post_id, user_id) values ($1, $2)`, [id, user.id])
      const { rows } = await q.query<{ n: number }>(`select count(*)::int as n from post_reactions where post_id = $1`, [id])
      return { reacted: !del.rows[0], reactions: rows[0].n }
    })
  }

  @Get('posts/:id/comments')
  async comments(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      await this.exists(q, id)
      return { comments: await this.loadComments(q, id) }
    })
  }

  @Post('posts/:id/comments')
  async comment(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = commentSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const p = await this.exists(q, id)
      await q.query(`insert into post_comments (post_id, author_id, body) values ($1, $2, $3)`, [id, user.id, v.body])
      if (p.author_id !== user.id) await notify(q, [p.author_id], { kind: 'comment', title: `${user.full_name} таны пост дээр сэтгэгдэл бичлээ`, body: v.body.slice(0, 200), link: `/channel#post-${id}` })
      return { comments: await this.loadComments(q, id) }
    })
  }

  @Post('posts/:id/attachments/upload-url')
  @Roles(...TEACHERS)
  async uploadUrl(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = uploadSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      await this.canManage(q, user, id)
      await this.assertRoom(q, id)
    })
    const key = `posts/${id}/${randomUUID()}.${ATTACH_MIME[v.mime_type]}`
    const { url, token } = await this.storage.createUploadUrl(key)
    return { upload_url: url, token, storage_key: key }
  }

  @Post('posts/:id/attachments')
  @Roles(...TEACHERS)
  async confirm(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = confirmSchema.parse(body)
    if (!v.storage_key.startsWith(`posts/${id}/`) || v.storage_key.includes('..')) throw forbidden('Файлын түлхүүр буруу.')
    const obj = await this.storage.stat(v.storage_key)
    if (!obj) throw badRequest('Файл Storage-д олдсонгүй. Дахин илгээнэ үү.')
    if (obj.size <= 0 || obj.size > MAX_BYTES || !(obj.contentType in ATTACH_MIME)) {
      await this.storage.remove(v.storage_key)
      throw badRequest('Файл 20 MB-аас ихгүй PDF, DOCX, PPTX, XLSX байх ёстой.')
    }
    try {
      return await asUser(this.db, user, async (q) => {
        await this.canManage(q, user, id)
        await this.assertRoom(q, id)
        await q.query(`insert into post_attachments (post_id, file_name, storage_key, mime_type, size_bytes) values ($1, $2, $3, $4, $5)`, [
          id, v.file_name, v.storage_key, obj.contentType, obj.size,
        ])
        return { post: (await this.load(q, user, null, id))[0] }
      })
    } catch (e) {
      await this.storage.remove(v.storage_key).catch(() => {})
      throw e
    }
  }

  @Delete('post-attachments/:id')
  @Roles(...TEACHERS)
  @HttpCode(204)
  async removeAttachment(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    const key = await asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ post_id: number; storage_key: string }>(`select post_id, storage_key from post_attachments where id = $1`, [id])
      if (!rows[0]) throw notFound('Хавсралт олдсонгүй.')
      await this.canManage(q, user, rows[0].post_id)
      await q.query(`delete from post_attachments where id = $1`, [id])
      return rows[0].storage_key
    })
    await this.storage.remove(key).catch(() => {})
  }

  /** Суваг тэнхимийн бүх хэрэглэгчид нээлттэй тул нэвтэрсэн хэн бүхэн татна; холбоос 5 минут. */
  @Get('post-attachments/:id/download')
  async download(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    const a = await asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ storage_key: string; file_name: string }>(`select storage_key, file_name from post_attachments where id = $1`, [id])
      if (!rows[0]) throw notFound('Хавсралт олдсонгүй.')
      return rows[0]
    })
    return { url: await this.storage.createDownloadUrl(a.storage_key, a.file_name, DOWNLOAD_TTL_SEC), expires_in: DOWNLOAD_TTL_SEC }
  }

  private async exists(q: Queryable, id: number) {
    const { rows } = await q.query<{ author_id: number }>(`select author_id from posts where id = $1`, [id])
    if (!rows[0]) throw notFound('Пост олдсонгүй.')
    return rows[0]
  }

  private async canManage(q: Queryable, user: AuthUser, id: number) {
    const p = await this.exists(q, id)
    if (p.author_id !== user.id && user.role !== 'head' && user.role !== 'secretary') throw forbidden('Зөвхөн зохиогч эсвэл тэнхим засна.')
  }

  private async assertRoom(q: Queryable, id: number) {
    const { rows } = await q.query<{ n: number }>(`select count(*)::int as n from post_attachments where post_id = $1`, [id])
    if (rows[0].n >= MAX_ATTACHMENTS) throw badRequest(`Хавсралт ${MAX_ATTACHMENTS}-аас ихгүй.`)
  }

  private loadComments(q: Queryable, id: number) {
    return q
      .query(
        `select c.id, c.body, c.created_at, u.full_name as author_name, u.role as author_role
           from post_comments c join users u on u.id = c.author_id where c.post_id = $1 order by c.id`,
        [id],
      )
      .then((r) => r.rows)
  }

  private async load(q: Queryable, user: AuthUser, kind: string | null, id: number | null) {
    const { rows } = await q.query(
      `select p.id, p.kind, p.title, p.body, p.pinned, p.milestone_id, to_char(p.due_date, 'YYYY-MM-DD') as due_date, p.created_at, p.updated_at,
              p.author_id, u.full_name as author_name, u.role as author_role,
              (p.author_id = $1 or $2) as can_manage,
              (select count(*)::int from post_comments c where c.post_id = p.id) as comments,
              (select count(*)::int from post_reactions r where r.post_id = p.id) as reactions,
              exists (select 1 from post_reactions r where r.post_id = p.id and r.user_id = $1) as reacted,
              coalesce((select json_agg(json_build_object('id', a.id, 'file_name', a.file_name, 'size_bytes', a.size_bytes) order by a.id)
                          from post_attachments a where a.post_id = p.id), '[]'::json) as attachments
         from posts p join users u on u.id = p.author_id
        where ($3::text is null or p.kind = $3) and ($4::bigint is null or p.id = $4)
        order by p.pinned desc, p.created_at desc limit 100`,
      [user.id, user.role === 'head' || user.role === 'secretary', kind, id],
    )
    return rows
  }
}

'use client'

// Үндсэн суваг (logic.docx 4.4, дизайн pg-channel): мэдэгдэл, даалгавар (багш бичнэ); сэтгэгдэл, таалагдлаа бүгд.
// Засах, устгах, тогтоох — зохиогч эсвэл эрхлэгч/нарийн бичиг. Хавсралт ≤5, Storage signed URL-аар.
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { BarChart3, ClipboardList, Download, MessageCircle, Paperclip, Pencil, Pin, PinOff, ThumbsUp, Trash2, X } from 'lucide-react'
import { useUser } from '@/components/auth'
import { Avatar, Badge, Button, ConfirmDialog, Dialog, ErrorState, Field, Input, LoadingState, Select, Tabs, Textarea } from '@/components/ui'
import { del, get, post, put } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { Post, PostComment } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { cn, formatDate, formatDateTime, TIME_ZONE } from '@/lib/utils'

const MAX_FILES = 5
const MIME = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]
type Filter = 'all' | 'task' | 'notice'
interface Draft {
  id: number | null
  kind: 'notice' | 'task'
  title: string
  body: string
  due_date: string
  files: File[]
  existing: Post['attachments']
}

function ago(iso: string) {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'Дөнгөж сая'
  if (m < 60) return `${m} минутын өмнө`
  if (m < 1440) return `${Math.floor(m / 60)} цагийн өмнө`
  if (m < 10080) return `${Math.floor(m / 1440)} өдрийн өмнө`
  return formatDate(iso)
}

async function uploadFile(postId: number, file: File) {
  if (!MIME.includes(file.type)) throw new Error(`${file.name}: зөвхөн PDF, DOCX, PPTX, XLSX.`)
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: 20 MB-аас ихгүй.`)
  const u = await post<{ upload_url: string; storage_key: string }>(`/posts/${postId}/attachments/upload-url`, { file_name: file.name, mime_type: file.type, size_bytes: file.size })
  if (u.upload_url.startsWith('memory://')) throw new Error('Файлын сан (Supabase Storage) тохируулаагүй байна — локал орчин. Пост хадгалагдсан, хавсралтгүй.')
  const res = await fetch(u.upload_url, { method: 'PUT', body: file, headers: { 'content-type': file.type, 'x-upsert': 'false' } })
  if (!res.ok) throw new Error(`${file.name}: хуулахад алдаа (${res.status}).`)
  await post(`/posts/${postId}/attachments`, { storage_key: u.storage_key, file_name: file.name })
}

/** Нүүр хуудсанд харагдах тэнхимийн суваг. */
export function Channel() {
  const user = useUser()
  const teacher = ['head', 'secretary', 'advisor'].includes(user.role)
  const manager = user.role === 'head' || user.role === 'secretary'
  const [filter, setFilter] = useState<Filter>('all')
  const s = useAsync(() => get<{ posts: Post[] }>('/posts'))
  const [draft, setDraft] = useState<Draft | null>(null)
  const [thread, setThread] = useState<Post | null>(null)
  const [removing, setRemoving] = useState<Post | null>(null)
  const { run, busy, fields } = useAction()
  const fileRef = useRef<HTMLInputElement>(null)

  // Мэдэгдлийн холбоос (#post-ID) руу ачаалсны дараа гүйлгэнэ
  useEffect(() => {
    if (s.data && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [s.data])

  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const posts = s.data.posts
  const shown = posts.filter((p) => filter === 'all' || p.kind === filter)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date())
  const openTasks = posts.filter((p) => p.kind === 'task' && p.due_date && p.due_date >= today).sort((a, b) => a.due_date!.localeCompare(b.due_date!))
  const replace = (p: Post) => s.setData({ posts: posts.map((x) => (x.id === p.id ? p : x)) })

  async function save() {
    if (!draft) return
    const room = MAX_FILES - draft.existing.length
    const ok = await run('save', async () => {
      if (draft.files.length > room) throw new Error(`Хавсралт ${MAX_FILES}-аас ихгүй.`)
      const body = { kind: draft.kind, title: draft.title, body: draft.body, due_date: draft.kind === 'task' ? draft.due_date || null : null }
      const r = draft.id ? await put<{ post: Post }>(`/posts/${draft.id}`, body) : await post<{ post: Post }>('/posts', body)
      // Хавсралт алдаатай бол: пост дахин үүсэхгүй (id), амжилттай хуулсан файл давтагдахгүй
      const left = [...draft.files]
      try {
        while (left.length) {
          await uploadFile(r.post.id, left[0])
          left.shift()
        }
      } finally {
        setDraft({ ...draft, id: r.post.id, files: left, existing: (await get<{ posts: Post[] }>('/posts').catch(() => null))?.posts.find((x) => x.id === r.post.id)?.attachments ?? draft.existing })
      }
      return r
    }, 'Хадгалагдлаа.')
    s.reload()
    if (ok) setDraft(null)
  }
  async function removeAttachment(id: number) {
    if (!draft) return
    if (await run(`att${id}`, () => del(`/post-attachments/${id}`))) setDraft({ ...draft, existing: draft.existing.filter((a) => a.id !== id) })
  }
  async function download(id: number) {
    const r = await run(`dl${id}`, () => get<{ url: string }>(`/post-attachments/${id}/download`))
    if (r) window.open(r.url, '_blank', 'noopener')
  }
  async function react(p: Post) {
    const r = await run(`r${p.id}`, () => post<{ reacted: boolean; reactions: number }>(`/posts/${p.id}/react`))
    if (r) replace({ ...p, ...r })
  }
  async function pin(p: Post) {
    const r = await run(`pin${p.id}`, () => post<{ post: Post }>(`/posts/${p.id}/pin`, { pinned: !p.pinned }))
    if (r) s.reload()
  }
  async function remove() {
    if (!removing) return
    if (await run('remove', () => del(`/posts/${removing.id}`), 'Устгагдлаа.')) {
      setRemoving(null)
      s.reload()
    }
  }
  const edit = (p: Post) => setDraft({ id: p.id, kind: p.kind, title: p.title, body: p.body, due_date: p.due_date ?? '', files: [], existing: p.attachments })
  const compose = (kind: Draft['kind']) => setDraft({ id: null, kind, title: '', body: '', due_date: '', files: [], existing: [] })

  return (
    <>
      <h2 className="mt-8 mb-4 text-lg font-bold text-heading">Тэнхимийн нэгдсэн суваг</h2>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {teacher && (
            <div className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 shadow-card transition hover:shadow-lift">
              <Avatar name={user.full_name} className="size-9 text-xs" />
              <button type="button" onClick={() => compose('notice')} className="flex-1 rounded-xl bg-paper px-4 py-2.5 text-left text-sm text-slate-400 ring-1 ring-line hover:bg-muted">
                Мэдэгдэл бичих эсвэл үзлэгийн даалгавар үүсгэх…
              </button>
              <button type="button" onClick={() => compose('task')} className="hidden items-center gap-1.5 text-[13px] font-medium text-brand-600 hover:underline sm:inline-flex">
                <ClipboardList className="size-4" aria-hidden="true" /> Даалгавар
              </button>
            </div>
          )}
          <Tabs value={filter} onChange={setFilter} label="Шүүлтүүр" items={[{ value: 'all', label: 'Бүгд' }, { value: 'task', label: 'Даалгавар' }, { value: 'notice', label: 'Мэдэгдэл' }]} />
          {shown.length === 0 && <p className="rounded-2xl border border-line bg-surface px-5 py-8 text-center text-sm text-slate-500">Одоогоор пост алга.</p>}
          {shown.map((p) => (
            <article key={p.id} id={`post-${p.id}`} className={cn('scroll-mt-24 overflow-hidden rounded-2xl border bg-surface shadow-card', p.pinned ? 'border-accent-200' : 'border-line')}>
              <div className="px-5 pt-4">
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                  <Avatar name={p.author_name} className="size-9 text-xs" />
                  <div className="min-w-[10rem] flex-1 leading-tight">
                    <p className="text-[13.5px] font-semibold text-slate-900">{p.author_name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{ROLE_LABEL[p.author_role]} · <time dateTime={p.created_at} title={formatDateTime(p.created_at)}>{ago(p.created_at)}</time></p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {p.pinned && <Badge tone="amber"><Pin className="size-3" aria-hidden="true" /> Тогтоосон</Badge>}
                    <Badge tone={p.kind === 'task' ? 'green' : 'blue'}>{p.kind === 'task' ? 'Даалгавар' : 'Мэдэгдэл'}</Badge>
                    {p.can_manage && (
                      <>
                        <button type="button" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={p.pinned ? 'Тогтоосныг болиулах' : 'Тогтоох'} onClick={() => pin(p)} disabled={busy === `pin${p.id}`}>
                          {p.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
                        </button>
                        <button type="button" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Засах" onClick={() => edit(p)}><Pencil className="size-4" /></button>
                        <button type="button" className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Устгах" onClick={() => setRemoving(p)}><Trash2 className="size-4" /></button>
                      </>
                    )}
                  </div>
                </div>
                <h2 className="mt-4 font-display text-[17px] leading-snug font-semibold text-navy-900">{p.title}</h2>
                {p.kind === 'task' && p.due_date && <p className="mt-1 text-xs font-medium text-accent-600">Хугацаа: {formatDate(p.due_date)}</p>}
                {p.body && <p className="mt-2 text-[14px] leading-relaxed whitespace-pre-line text-slate-700">{p.body}</p>}
                {p.attachments.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {p.attachments.map((a) => (
                      <li key={a.id}>
                        <button type="button" onClick={() => download(a.id)} disabled={busy === `dl${a.id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-paper px-3 py-1.5 text-xs text-slate-700 ring-1 ring-line hover:bg-muted">
                          <Download className="size-3.5" aria-hidden="true" />{a.file_name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="mt-4 flex items-center gap-1 border-t border-line px-3 py-1.5">
                <button type="button" aria-pressed={p.reacted} onClick={() => react(p)} disabled={busy === `r${p.id}`} className={cn('inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition hover:bg-slate-900/5', p.reacted ? 'text-brand-700' : 'text-slate-500')}>
                  <ThumbsUp className="size-4" aria-hidden="true" /> {p.reactions > 0 && <span className="tabular">{p.reactions}</span>} Таалагдлаа
                </button>
                <button type="button" onClick={() => setThread(p)} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-slate-500 hover:bg-slate-900/5">
                  <MessageCircle className="size-4" aria-hidden="true" /> {p.comments > 0 ? `${p.comments} Сэтгэгдэл` : 'Сэтгэгдэл'}
                </button>
              </div>
            </article>
          ))}
        </div>
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <section className="panel">
            <div className="px-5 pt-5 pb-2"><p className="text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase">Нээлттэй даалгавар</p></div>
            <ul className="px-3 pb-3">
              {openTasks.length === 0 && <li className="px-2 py-3 text-sm text-slate-500">Одоогоор алга.</li>}
              {openTasks.map((t) => (
                <li key={t.id}>
                  <a href={`#post-${t.id}`} className="block rounded-md px-2 py-2 hover:bg-muted">
                    <span className="block truncate text-[13px] font-medium text-navy-900">{t.title}</span>
                    <span className="block text-[11.5px] text-slate-500">Хугацаа: {formatDate(t.due_date)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
          {manager && (
            <Link href="/gradebook" className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card transition hover:shadow-lift">
              <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><BarChart3 className="size-5" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-semibold text-slate-900">Дүн ба статистик</span>
                <span className="block text-xs text-slate-500">Бүх үнэлгээ нэг дор, Excel-ээр татна</span>
              </span>
            </Link>
          )}
        </aside>
      </div>

      <Dialog
        open={draft !== null}
        onClose={() => setDraft(null)}
        size="lg"
        title={draft?.id ? 'Пост засах' : draft?.kind === 'task' ? 'Даалгавар үүсгэх' : 'Мэдэгдэл бичих'}
        footer={<Button loading={busy === 'save'} disabled={!draft || draft.title.trim().length < 2 || (draft.kind === 'task' && !draft.due_date)} onClick={save}>Нийтлэх</Button>}
      >
        {draft && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Төрөл" required>
              {(id) => (
                <Select id={id} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Draft['kind'] })}>
                  <option value="notice">Мэдэгдэл</option>
                  <option value="task">Даалгавар</option>
                </Select>
              )}
            </Field>
            {draft.kind === 'task' ? (
              <Field label="Хугацаа" required error={fields.due_date}>{(id) => <Input id={id} type="date" value={draft.due_date} onChange={(e) => setDraft({ ...draft, due_date: e.target.value })} />}</Field>
            ) : <div />}
            <Field label="Гарчиг" required error={fields.title} className="sm:col-span-2">{(id) => <Input id={id} value={draft.title} maxLength={200} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />}</Field>
            <Field label="Агуулга" error={fields.body} className="sm:col-span-2">{(id) => <Textarea id={id} rows={6} maxLength={8000} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />}</Field>
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm font-medium text-slate-800">Хавсралт <span className="font-normal text-slate-500">(≤{MAX_FILES}, PDF/DOCX/PPTX/XLSX, 20 MB)</span></p>
              <ul className="flex flex-wrap gap-2">
                {draft.existing.map((a) => (
                  <li key={a.id} className="inline-flex items-center gap-1 rounded-lg bg-paper py-1 pr-1 pl-3 text-xs ring-1 ring-line">
                    {a.file_name}
                    <button type="button" className="rounded p-1 text-slate-400 hover:text-red-600" aria-label={`${a.file_name} устгах`} onClick={() => removeAttachment(a.id)} disabled={busy === `att${a.id}`}><X className="size-3.5" /></button>
                  </li>
                ))}
                {draft.files.map((f, i) => (
                  <li key={`${f.name}${i}`} className="inline-flex items-center gap-1 rounded-lg bg-brand-50 py-1 pr-1 pl-3 text-xs text-brand-700">
                    {f.name}
                    <button type="button" className="rounded p-1 hover:text-red-600" aria-label={`${f.name} хасах`} onClick={() => setDraft({ ...draft, files: draft.files.filter((_, j) => j !== i) })}><X className="size-3.5" /></button>
                  </li>
                ))}
              </ul>
              {draft.existing.length + draft.files.length < MAX_FILES && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    multiple
                    accept={MIME.join(',')}
                    className="sr-only"
                    id="post-files"
                    onChange={(e) => {
                      const add = Array.from(e.target.files ?? [])
                      setDraft({ ...draft, files: [...draft.files, ...add].slice(0, MAX_FILES - draft.existing.length) })
                      e.target.value = ''
                    }}
                  />
                  <label htmlFor="post-files" className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline"><Paperclip className="size-4" aria-hidden="true" />Файл нэмэх</label>
                </>
              )}
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={thread !== null} onClose={() => (setThread(null), s.reload())} title={thread?.title ?? ''} description="Сэтгэгдэл">
        {thread && <Comments postId={thread.id} />}
      </Dialog>

      <ConfirmDialog
        open={removing !== null}
        title="Пост устгах уу?"
        description={removing ? `«${removing.title}» болон түүний хавсралт, сэтгэгдэл бүгд устна.` : ''}
        confirmLabel="Устгах"
        confirmVariant="danger"
        loading={busy === 'remove'}
        onConfirm={remove}
        onClose={() => setRemoving(null)}
      />
    </>
  )
}

function Comments({ postId }: { postId: number }) {
  const c = useAsync(() => get<{ comments: PostComment[] }>(`/posts/${postId}/comments`), [postId])
  const [text, setText] = useState('')
  const { run, busy } = useAction()
  async function send() {
    const r = await run('send', () => post<{ comments: PostComment[] }>(`/posts/${postId}/comments`, { body: text }))
    if (r) {
      c.setData(r)
      setText('')
    }
  }
  if (c.loading) return <LoadingState />
  if (c.error || !c.data) return <ErrorState error={c.error} onRetry={c.reload} />
  return (
    <div className="space-y-4">
      <ul className="max-h-[50vh] space-y-3 overflow-y-auto">
        {c.data.comments.length === 0 && <li className="text-sm text-slate-500">Сэтгэгдэл алга.</li>}
        {c.data.comments.map((x) => (
          <li key={x.id} className="flex gap-2.5">
            <Avatar name={x.author_name} />
            <div className="min-w-0 flex-1 rounded-xl bg-paper px-3 py-2">
              <p className="text-xs"><span className="font-semibold text-slate-900">{x.author_name}</span> <span className="text-slate-500">· {ROLE_LABEL[x.author_role]} · {ago(x.created_at)}</span></p>
              <p className="mt-0.5 text-sm whitespace-pre-line text-slate-700">{x.body}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Textarea rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Сэтгэгдэл бичих…" aria-label="Сэтгэгдэл" className="flex-1" />
        <Button loading={busy === 'send'} disabled={!text.trim()} onClick={send}>Илгээх</Button>
      </div>
    </div>
  )
}

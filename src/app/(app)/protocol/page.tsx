'use client'

// Эцсийн хамгаалалтын протокол: тэнхимийн туслах хамгаалалтын үеэр хэлсэн хүн бүрийн үгийг мөр мөрөөр хөтөлнө,
// дуусаад тэнхимийн загвартай .docx татна. Эрхлэгч, нарийн бичиг зөвхөн харж, татна (API ба DB trigger давхар хамгаална).
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, FileText, Pencil, Save, Trash2 } from 'lucide-react'
import { RoleGate, useUser } from '@/components/auth'
import { Badge, Button, buttonClass, Card, CardBody, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Select, Textarea } from '@/components/ui'
import { del, get, patch, post, put } from '@/lib/api'
import { COMMITTEE_ROLE } from '@/lib/labels'
import type { Milestone } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { cn, shortName, TIME_ZONE } from '@/lib/utils'

interface Note {
  id: number
  project_id: number
  speaker: string | null
  note: string
  author_name: string
  created_at: string
}
interface Project {
  project_id: number
  title: string
  members: { full_name: string; student_code: string }[]
  advisor_name: string | null
  slot: { starts_at: string; ends_at: string; room: string | null } | null
  review: { score_percent: number; reviewer_name: string } | null
  notes: Note[]
}
interface Protocol {
  milestone: { id: number; name: string; year_name: string }
  header: { held_on: string | null; started_at: string | null; ended_at: string | null; room: string | null; conclusion: string; chair_name: string | null; secretary_name: string | null; saved: boolean }
  recorder: { full_name: string; position: string | null } | null
  committee: { user_id: number; full_name: string; role: 'chair' | 'member' | 'secretary'; position: string | null; organization: string | null }[]
  projects: Project[]
}

const NARRATIVE = '' // хэлэгчгүй мөр (оюутны танилцуулгын товч, тайлбар)
const OTHER = '__other__'
const ubTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))

export default function ProtocolPage() {
  return (
    <RoleGate roles={['dept_assistant', 'head', 'secretary']}>
      <ProtocolLoader />
    </RoleGate>
  )
}

function ProtocolLoader() {
  const ms = useAsync(() => get<{ milestones: Milestone[] }>('/milestones'))
  if (ms.loading) return <LoadingState />
  if (ms.error || !ms.data) return <ErrorState error={ms.error} onRetry={ms.reload} />
  const final = ms.data.milestones.find((m) => m.code === 'final_defense')
  if (!final) {
    return (
      <>
        <PageHeader title="Эцсийн хамгаалалтын протокол" />
        <EmptyState title="Эцсийн хамгаалалт тохируулаагүй байна" description="Протокол зөвхөн эцсийн хамгаалалтад хөтлөгдөнө. «Үзлэгийн тохиргоо»-оос үе шатыг нэмнэ үү." />
      </>
    )
  }
  return <ProtocolEditor milestoneId={final.id} />
}

function ProtocolEditor({ milestoneId }: { milestoneId: number }) {
  const user = useUser()
  const canWrite = user.role === 'dept_assistant'
  const base = `/milestones/${milestoneId}/defense-protocol`
  const s = useAsync(() => get<Protocol>(base), [base])
  const [sel, setSel] = useState<number | null>(null)
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const d = s.data
  const idx = Math.max(0, d.projects.findIndex((p) => p.project_id === sel))
  const current = d.projects[idx]

  return (
    <>
      <PageHeader
        title="Эцсийн хамгаалалтын протокол"
        description={`${d.milestone.year_name} · ${canWrite ? 'Хэлсэн хүн бүрийн үгийг мөр мөрөөр хөтөлнө.' : 'Тэнхимийн туслах хөтөлнө; та харж, татах боломжтой.'}`}
        actions={
          <a href={`/api/milestones/${milestoneId}/protocol.docx`} className={buttonClass('secondary')}>
            <FileText className="size-4" aria-hidden />
            Протокол татах (.docx)
          </a>
        }
      />
      <HeaderCard key={`${d.header.held_on}|${d.header.started_at}|${d.header.ended_at}|${d.header.room}|${d.header.conclusion}|${d.header.chair_name}|${d.header.secretary_name}`} d={d} base={base} canWrite={canWrite} onSaved={s.setData} />

      {!d.projects.length ? (
        <EmptyState title="Хамгаалалтад орох төсөл алга" description="Урьдчилсан хамгаалалтад тэнцсэн, батлагдсан төсөл энд гарна." />
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[300px_1fr]">
          <Card className="h-fit overflow-hidden">
            <CardHeader title="Оюутнууд" description={`${d.projects.length} төсөл · хуваарийн дарааллаар`} />
            <ol className="max-h-[60vh] overflow-y-auto">
              {d.projects.map((p, i) => (
                <li key={p.project_id}>
                  <button
                    type="button"
                    onClick={() => setSel(p.project_id)}
                    aria-current={i === idx}
                    className={cn('flex w-full items-start gap-3 border-t border-slate-100 px-4 py-3 text-left hover:bg-muted', i === idx && 'bg-brand-50')}
                  >
                    <span className="mt-0.5 w-5 shrink-0 text-sm font-semibold text-slate-500 tabular">{i + 1}.</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-navy-900">{p.members.map((m) => shortName(m.full_name)).join(', ')}</span>
                      <span className="block truncate text-xs text-slate-500">{p.title}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      {p.slot && <span className="text-xs text-slate-500 tabular">{ubTime(p.slot.starts_at)}</span>}
                      {p.notes.length > 0 && <Badge tone="green">{p.notes.length}</Badge>}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </Card>
          <ProjectPanel
            key={current.project_id}
            n={idx + 1}
            total={d.projects.length}
            p={current}
            d={d}
            base={base}
            canWrite={canWrite}
            onChange={s.setData}
            onMove={(step) => setSel(d.projects[idx + step]?.project_id ?? current.project_id)}
          />
        </div>
      )}
    </>
  )
}

function HeaderCard({ d, base, canWrite, onSaved }: { d: Protocol; base: string; canWrite: boolean; onSaved: (p: Protocol) => void }) {
  const { run, busy, fields } = useAction()
  const [f, setF] = useState({ held_on: d.header.held_on ?? '', started_at: d.header.started_at ?? '', ended_at: d.header.ended_at ?? '', room: d.header.room ?? '', conclusion: d.header.conclusion, chair_name: d.header.chair_name ?? '', secretary_name: d.header.secretary_name ?? '' })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function save() {
    const r = await run(
      'header',
      () => put<Protocol>(base, { held_on: f.held_on || null, started_at: f.started_at || null, ended_at: f.ended_at || null, room: f.room, conclusion: f.conclusion, chair_name: f.chair_name, secretary_name: f.secretary_name }),
      'Протоколын мэдээлэл хадгалагдлаа.',
    )
    if (r) onSaved(r)
  }
  const chair = d.committee.find((c) => c.role === 'chair')
  const secretary = d.committee.find((c) => c.role === 'secretary')
  const members = d.committee.filter((c) => c.role === 'member')
  // Гараар оруулаагүй бол протоколд комиссын бүрэлдэхүүнээс гарах нэр (placeholder)
  const chairDefault = chair ? [chair.position, shortName(chair.full_name)].filter(Boolean).join(' ') : ''
  const secretaryDefault = secretary ? `${shortName(secretary.full_name).toUpperCase()}${secretary.position ? ` /${secretary.position}/` : ''}` : ''
  return (
    <Card>
      <CardHeader
        title="Ерөнхий мэдээлэл"
        description={d.header.saved ? (d.recorder ? `Протокол хөтөлсөн: ${d.recorder.position ? `${d.recorder.position} ` : ''}${shortName(d.recorder.full_name)}` : undefined) : 'Хуваарь, үзлэгийн тохиргооноос урьдчилан бөглөв — шалгаад хадгална уу.'}
        actions={canWrite && <Button icon={<Save className="size-4" />} loading={busy === 'header'} onClick={save}>Хадгалах</Button>}
      />
      <CardBody className="grid gap-6 lg:grid-cols-2">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Огноо" error={fields.held_on}>{(id) => <Input id={id} type="date" value={f.held_on} onChange={set('held_on')} disabled={!canWrite} />}</Field>
          <Field label="Хаана (өрөө)" error={fields.room}>{(id) => <Input id={id} value={f.room} onChange={set('room')} maxLength={60} placeholder="C102" disabled={!canWrite} />}</Field>
          <Field label="Эхэлсэн цаг" error={fields.started_at}>{(id) => <Input id={id} type="time" value={f.started_at} onChange={set('started_at')} disabled={!canWrite} />}</Field>
          <Field label="Дууссан цаг" error={fields.ended_at}>{(id) => <Input id={id} type="time" value={f.ended_at} onChange={set('ended_at')} disabled={!canWrite} />}</Field>
          <Field label="Дүгнэлт" hint="Протоколын төгсгөлд «Дүгнэлт:» гэж гарна. Мөр бүр тусдаа догол мөр болно." error={fields.conclusion} className="col-span-2">
            {(id) => <Textarea id={id} rows={4} value={f.conclusion} onChange={set('conclusion')} maxLength={8000} disabled={!canWrite} />}
          </Field>
        </div>
        <div className="space-y-3 text-sm">
          <p className="font-semibold text-navy-900">Комиссын бүрэлдэхүүн</p>
          {!d.committee.length && <Notice tone="amber">Комисс томилоогүй байна. Эрхлэгч/нарийн бичиг «Комисс томилох»-оос тохируулна.</Notice>}
          <dl className="space-y-2">
            {/* Комисст томилоогүй ч протоколд гараар бичнэ (хоосон бол комиссын бүрэлдэхүүнээс) */}
            {canWrite ? (
              <>
                <Field label="Комиссын дарга" error={fields.chair_name}>
                  {(id) => <Input id={id} value={f.chair_name} onChange={set('chair_name')} maxLength={120} placeholder={chairDefault || 'Жишээ: Профессор Б.Бат'} />}
                </Field>
                <Field label="Комиссын нарийн бичиг" error={fields.secretary_name}>
                  {(id) => <Input id={id} value={f.secretary_name} onChange={set('secretary_name')} maxLength={120} placeholder={secretaryDefault || 'Жишээ: Д.ХУЛАН /ахлах багш/'} />}
                </Field>
              </>
            ) : (
              <>
                <Officer label="Комиссын дарга" v={d.header.chair_name || chairDefault || null} />
                <Officer label="Комиссын нарийн бичиг" v={d.header.secretary_name || secretaryDefault || null} />
              </>
            )}
            <div>
              <dt className="text-xs text-slate-500">Комиссын гишүүд</dt>
              <dd>
                {members.length ? (
                  <ol className="list-decimal pl-5">
                    {members.map((m) => {
                      const about = [m.organization, m.position].filter(Boolean).join(', ')
                      return <li key={m.user_id}>{shortName(m.full_name)}{about && <span className="text-slate-500"> /{about}/</span>}</li>
                    })}
                  </ol>
                ) : '—'}
              </dd>
            </div>
          </dl>
          {!secretary && !f.secretary_name.trim() && d.committee.length > 0 && <p className="text-xs text-amber-700">Комиссын нарийн бичиг томилоогүй тул шүүмжийн мөрийг «Нарийн бичиг» гэж гаргана.</p>}
        </div>
      </CardBody>
    </Card>
  )
}

function Officer({ label, v }: { label: string; v: string | null }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={v ? 'text-navy-900' : 'text-amber-700'}>{v ?? 'Томилоогүй'}</dd>
    </div>
  )
}

/** Хэлэгчийн сонголт: комисс, оюутан(ууд), ментор багш, хэлэгчгүй мөр, бусад (гараар). */
function speakerOptions(d: Protocol, p: Project) {
  const seen = new Set<string>()
  const opts: { value: string; label: string }[] = []
  const add = (name: string, role: string) => {
    const v = shortName(name)
    if (seen.has(v)) return
    seen.add(v)
    opts.push({ value: v, label: `${v} — ${role}` })
  }
  for (const c of d.committee) add(c.full_name, COMMITTEE_ROLE[c.role])
  for (const m of p.members) add(m.full_name, 'оюутан')
  if (p.advisor_name) add(p.advisor_name, 'ментор багш')
  return opts
}

function ProjectPanel({
  n,
  total,
  p,
  d,
  base,
  canWrite,
  onChange,
  onMove,
}: {
  n: number
  total: number
  p: Project
  d: Protocol
  base: string
  canWrite: boolean
  onChange: (p: Protocol) => void
  onMove: (step: number) => void
}) {
  const { run, busy, fields } = useAction()
  const options = speakerOptions(d, p)
  const [speaker, setSpeaker] = useState<string>(NARRATIVE)
  const [other, setOther] = useState('')
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState<{ id: number; speaker: string; note: string } | null>(null)
  // Асуулт, хариулт: комиссын гишүүн асууна → оюутан хариулна (хоёр мөр нэг дор)
  const committeeOpts = d.committee
    .map((c) => ({ value: shortName(c.full_name), label: `${shortName(c.full_name)} — ${COMMITTEE_ROLE[c.role]}` }))
    .filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i)
  const studentOpts = p.members.map((m) => shortName(m.full_name))
  const [asker, setAsker] = useState('')
  const [question, setQuestion] = useState('')
  const [answerer, setAnswerer] = useState(studentOpts[0] ?? '')
  const [answer, setAnswer] = useState('')
  const [removing, setRemoving] = useState<Note | null>(null)
  const noteRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => noteRef.current?.focus(), [])
  const secretary = d.committee.find((c) => c.role === 'secretary')
  const reader = secretary ? shortName(secretary.full_name) : 'Нарийн бичиг'
  const lead = p.notes.findIndex((x) => x.speaker)
  const intro = lead === -1 ? p.notes : p.notes.slice(0, lead)
  const rest = lead === -1 ? [] : p.notes.slice(lead)

  async function add() {
    const who = speaker === OTHER ? other.trim() : speaker
    const r = await run('add', () => post<Protocol & { id: number }>(`${base}/notes`, { project_id: p.project_id, speaker: who || null, note }))
    if (r) {
      onChange(r)
      setNote('')
      noteRef.current?.focus()
    }
  }
  async function addQA() {
    const entries = [{ speaker: asker, note: question }, ...(answer.trim() ? [{ speaker: answerer || null, note: answer }] : [])]
    const r = await run('qa', () => post<Protocol & { id: number }>(`${base}/notes`, { project_id: p.project_id, entries }), 'Асуулт, хариулт нэмэгдлээ.')
    if (r) {
      onChange(r)
      setQuestion('')
      setAnswer('')
    }
  }
  async function saveEdit() {
    if (!editing) return
    const r = await run('edit', () => patch<Protocol>(`/protocol-notes/${editing.id}`, { speaker: editing.speaker.trim() || null, note: editing.note }), 'Засагдлаа.')
    if (r) {
      onChange(r)
      setEditing(null)
    }
  }
  async function remove() {
    if (!removing) return
    const r = await run('del', () => del<Protocol>(`/protocol-notes/${removing.id}`), 'Мөр устлаа.')
    if (r) onChange(r)
    setRemoving(null)
  }

  const line = (x: Note) =>
    editing?.id === x.id ? (
      <li key={x.id} className="space-y-2 rounded-lg bg-muted p-3">
        <Input aria-label="Хэлсэн хүн" value={editing.speaker} onChange={(e) => setEditing({ ...editing, speaker: e.target.value })} placeholder="Хоосон бол хэлэгчгүй мөр" maxLength={120} />
        <Textarea aria-label="Үг" rows={3} value={editing.note} onChange={(e) => setEditing({ ...editing, note: e.target.value })} maxLength={8000} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => setEditing(null)}>Болих</Button>
          <Button size="sm" loading={busy === 'edit'} disabled={!editing.note.trim()} onClick={saveEdit}>Хадгалах</Button>
        </div>
      </li>
    ) : (
      <li key={x.id} className="group flex items-start gap-2">
        <p className={cn('min-w-0 flex-1 text-sm leading-relaxed whitespace-pre-line text-navy-900', !x.speaker && 'indent-6 text-slate-700')}>
          {x.speaker && <span className="font-semibold">{x.speaker}: </span>}
          {x.note}
        </p>
        {canWrite && (
          <span className="flex shrink-0 gap-1 opacity-60 group-hover:opacity-100">
            <button type="button" className="rounded p-1 text-slate-500 hover:bg-muted hover:text-navy-900" aria-label="Засах" onClick={() => setEditing({ id: x.id, speaker: x.speaker ?? '', note: x.note })}>
              <Pencil className="size-3.5" aria-hidden />
            </button>
            <button type="button" className="rounded p-1 text-slate-500 hover:bg-muted hover:text-red-700" aria-label="Устгах" onClick={() => setRemoving(x)}>
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          </span>
        )}
      </li>
    )

  return (
    <Card>
      <CardHeader
        title={`${n}. ${p.members.map((m) => shortName(m.full_name)).join(', ')}`}
        description={p.slot ? `${ubTime(p.slot.starts_at)}–${ubTime(p.slot.ends_at)}${p.slot.room ? ` · ${p.slot.room}` : ''}` : undefined}
        actions={
          <span className="flex gap-1">
            <Button variant="ghost" size="sm" icon={<ChevronLeft className="size-4" />} disabled={n === 1} onClick={() => onMove(-1)} aria-label="Өмнөх оюутан" />
            <Button variant="ghost" size="sm" icon={<ChevronRight className="size-4" />} disabled={n === total} onClick={() => onMove(1)} aria-label="Дараагийн оюутан" />
          </span>
        }
      />
      <CardBody className="space-y-4">
        <p className="text-sm font-semibold text-navy-900">Сэдэв: {p.title}</p>
        <ul className="space-y-2">
          {intro.map(line)}
          <li className="text-sm text-slate-600">
            {p.review ? (
              <>
                <span className="font-semibold text-navy-900">{reader}: </span>Шүүмжийн үнэлгээ {p.review.score_percent}%, шүүмжлэгч багш {shortName(p.review.reviewer_name)}.
                <Badge tone="slate" className="ml-2">автоматаар</Badge>
              </>
            ) : (
              <span className="text-amber-700">Шүүмж илгээгдээгүй тул шүүмжийн мөр протоколд гарахгүй.</span>
            )}
          </li>
          {rest.map(line)}
        </ul>
        {!p.notes.length && !canWrite && <p className="text-sm text-slate-500">Энэ оюутны протоколыг хөтлөөгүй байна.</p>}

        {canWrite && (
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(320px,420px)_1fr]">
              <Field label="Хэлсэн хүн" hint={speaker === NARRATIVE ? 'Нэргүй мөр: оюутны илтгэлийн товч агуулга, ерөнхий тэмдэглэл. Протоколд нэргүй, догол мөрөөр гарна.' : 'Протоколд «Нэр: үг» хэлбэрээр тод нэртэй гарна.'} error={fields.speaker}>
                {(id) => (
                  <Select id={id} value={speaker} onChange={(e) => setSpeaker(e.target.value)}>
                    <option value={NARRATIVE}>Нэргүй мөр (илтгэлийн товч, тэмдэглэл)</option>
                    {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    <option value={OTHER}>Бусад (гараар бичих)…</option>
                  </Select>
                )}
              </Field>
              {speaker === OTHER && (
                <Field label="Нэр" hint="Жишээ: О.Тулга">{(id) => <Input id={id} value={other} onChange={(e) => setOther(e.target.value)} maxLength={120} />}</Field>
              )}
            </div>
            <Field label="Үг" hint="Ctrl+Enter — нэмэх. Хэлэгчийн сонголт хадгалагдана." error={fields.note}>
              {(id) => (
                <Textarea
                  id={id}
                  ref={noteRef}
                  rows={3}
                  value={note}
                  maxLength={8000}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && note.trim()) {
                      e.preventDefault()
                      void add()
                    }
                  }}
                />
              )}
            </Field>
            <div className="flex justify-end">
              <Button loading={busy === 'add'} disabled={!note.trim() || (speaker === OTHER && !other.trim())} onClick={add}>Мөр нэмэх</Button>
            </div>
          </div>
        )}

        {canWrite && (
          <div className="space-y-3 rounded-lg border border-slate-200 p-4">
            <div>
              <p className="text-sm font-semibold text-navy-900">Асуулт, хариулт</p>
              <p className="text-xs text-slate-500">Комиссын гишүүний асуулт ба оюутны хариулт протоколд хоёр мөр болж дараалан гарна.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Асуулт асуусан хүн" required>
                {(id) => (
                  <Select id={id} value={asker} onChange={(e) => setAsker(e.target.value)}>
                    <option value="">Комиссоос сонгох…</option>
                    {committeeOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                )}
              </Field>
              {studentOpts.length > 1 && (
                <Field label="Хариулсан оюутан">
                  {(id) => (
                    <Select id={id} value={answerer} onChange={(e) => setAnswerer(e.target.value)}>
                      {studentOpts.map((s) => <option key={s} value={s}>{s}</option>)}
                    </Select>
                  )}
                </Field>
              )}
            </div>
            {!committeeOpts.length && <p className="text-xs text-amber-700">Комисс томилоогүй байна — «Комисс томилох»-оос тохируулна.</p>}
            <Field label="Асуулт" required>{(id) => <Textarea id={id} rows={2} value={question} maxLength={8000} onChange={(e) => setQuestion(e.target.value)} />}</Field>
            <Field label={`Оюутны хариулт${studentOpts.length === 1 ? ` (${studentOpts[0]})` : ''}`} hint="Хоосон орхивол зөвхөн асуулт нэмэгдэнэ.">
              {(id) => <Textarea id={id} rows={5} value={answer} maxLength={8000} onChange={(e) => setAnswer(e.target.value)} />}
            </Field>
            <div className="flex justify-end">
              <Button loading={busy === 'qa'} disabled={!asker || !question.trim()} onClick={addQA}>Асуулт, хариулт нэмэх</Button>
            </div>
          </div>
        )}
      </CardBody>
      <ConfirmDialog
        open={!!removing}
        title="Мөр устгах"
        description={removing ? `${removing.speaker ? `${removing.speaker}: ` : ''}${removing.note.slice(0, 120)}` : undefined}
        confirmLabel="Устгах"
        loading={busy === 'del'}
        onConfirm={remove}
        onClose={() => setRemoving(null)}
      />
    </Card>
  )
}

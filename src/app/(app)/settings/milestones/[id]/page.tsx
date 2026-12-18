'use client'

import Link from 'next/link'
import { use, useState } from 'react'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { isSecretary, RoleGate, useUser } from '@/components/auth'
import { Button, Card, CardBody, CardHeader, Dialog, EmptyState, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Select, Table, Td, Th } from '@/components/ui'
import { del, get, patch, post, put } from '@/lib/api'
import { COMMITTEE_ROLE } from '@/lib/labels'
import type { Criterion, Milestone, Project, ThesisType, User } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatDateTime, formatScore } from '@/lib/utils'

type MilestonesRes = { milestones: Milestone[] }

export default function MilestonePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number(use(params).id)
  const s = useAsync(() => get<MilestonesRes>('/milestones'))
  const m = s.data?.milestones.find((x) => x.id === id)
  return (
    <RoleGate roles={['head', 'secretary']}>
      <Link href="/settings" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="size-4" /> Тохиргоо</Link>
      {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : !m ? <EmptyState title="Үе шат олдсонгүй" /> : (
        <>
          <PageHeader title={m.name} description={`Дээд оноо ${formatScore(m.max_score)} · ${m.is_open ? 'нээлттэй' : 'хаагдсан'}`} />
          <div className="space-y-6">
            {m.code === 'review' ? <Notice tone="blue">Шүүмжийг шүүмжлэгч хувиар (0–100%) үнэлдэг тул шалгуургүй. Шүүмжлэгчийг төслийн хуудаснаас ононо.</Notice> : <CriteriaCard m={m} reload={s.reload} />}
            {m.code !== 'review' && <CommitteeCard m={m} onSaved={(d) => s.setData(d)} />}
            <ScheduleCard m={m} />
          </div>
        </>
      )}
    </RoleGate>
  )
}

function CriteriaCard({ m, reload }: { m: Milestone; reload: () => void }) {
  const types = useAsync(() => get<{ thesis_types: ThesisType[] }>('/thesis-types'))
  const [type, setType] = useState('')
  const { run, busy, fields } = useAction()
  const [form, setForm] = useState({ name: '', max_score: '10' })
  const [rubricFor, setRubricFor] = useState<Criterion | null>(null)
  const list = m.criteria.filter((c) => c.thesis_type === type)
  const sum = list.reduce((a, c) => a + Number(c.max_score), 0)
  // Сервертэй ижил (criteria_type): шалгуургүй төрөл хамгийн олон шалгууртай төрлийн шалгуураар үнэлэгдэнэ
  const counts = m.criteria.reduce<Record<string, number>>((a, c) => ({ ...a, [c.thesis_type]: (a[c.thesis_type] ?? 0) + 1 }), {})
  const base = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0]
  const baseName = types.data?.thesis_types.find((t) => t.code === base)?.name

  async function add() {
    const ok = await run('add', () => post(`/milestones/${m.id}/criteria`, { thesis_type: type, name: form.name, max_score: Number(form.max_score), sort_order: (list.at(-1)?.sort_order ?? 0) + 1 }), 'Шалгуур нэмэгдлээ.')
    if (ok) {
      setForm({ name: '', max_score: form.max_score })
      reload()
    }
  }
  async function remove(c: Criterion) {
    const ok = await run(`d${c.id}`, async () => (await del(`/milestones/criteria/${c.id}`), true), 'Шалгуур устгагдлаа.')
    if (ok) reload()
  }
  async function rename(c: Criterion, name: string) {
    if (name.trim() && name !== c.name) {
      const ok = await run(`r${c.id}`, () => patch(`/milestones/criteria/${c.id}`, { name }), 'Хадгалагдлаа.')
      if (ok) reload()
    }
  }

  return (
    <Card>
      <CardHeader
        title="Шалгуур (дипломын төрөл тус бүр)"
        description="Үнэлэгч төслийн төрлийн шалгуураар үнэлнэ. Оноо = үнэлэгчдийн хувийн дундаж × үе шатын дээд оноо."
        actions={
          <Select value={type} onChange={(e) => setType(e.target.value)} className="w-64" aria-label="Дипломын төрөл">
            <option value="">Төрөл сонгох…</option>
            {(types.data?.thesis_types ?? []).map((t) => <option key={t.code} value={t.code}>{t.name} ({m.criteria.filter((c) => c.thesis_type === t.code).length})</option>)}
          </Select>
        }
      />
      {!type ? <CardBody><p className="text-sm text-slate-500">Шалгуур харах, нэмэхийн тулд дипломын төрлөө сонгоно уу.</p></CardBody> : (
        <>
          {list.length === 0 && baseName && <CardBody><Notice tone="amber">Энэ төрөлд шалгуур тохируулаагүй тул энэ төрлийн төслүүд «{baseName}»-ийн шалгуураар үнэлэгдэнэ. Тусдаа шалгуур хэрэгтэй бол доор нэмнэ үү.</Notice></CardBody>}
          {list.length > 0 && (
            <Table>
              <thead><tr><Th>#</Th><Th>Шалгуур</Th><Th className="text-right">Дээд оноо</Th><Th>Рубрик</Th><Th /></tr></thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id}>
                    <Td className="tabular">{c.sort_order}</Td>
                    <Td><Input defaultValue={c.name} onBlur={(e) => rename(c, e.target.value)} aria-label="Шалгуурын нэр" /></Td>
                    <Td className="text-right tabular">{formatScore(c.max_score)}</Td>
                    <Td><Button variant="ghost" size="sm" onClick={() => setRubricFor(c)}>{c.rubric.length ? `${c.rubric.length} түвшин` : 'Нэмэх'}</Button></Td>
                    <Td className="text-right"><Button variant="ghost" size="sm" loading={busy === `d${c.id}`} icon={<Trash2 className="size-4" />} onClick={() => remove(c)} aria-label="Устгах" /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <CardBody className="flex flex-wrap items-end gap-2">
            <Field label="Шинэ шалгуур" error={fields.name} className="min-w-64 flex-1">{(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
            <Field label="Дээд оноо" error={fields.max_score} className="w-28">{(id) => <Input id={id} type="number" value={form.max_score} onChange={(e) => setForm({ ...form, max_score: e.target.value })} />}</Field>
            <Button variant="secondary" icon={<Plus className="size-4" />} loading={busy === 'add'} disabled={!form.name.trim()} onClick={add}>Нэмэх</Button>
            <p className="w-full text-xs text-slate-500">Энэ төрлийн шалгуурын нийт дээд оноо: {formatScore(sum)}</p>
          </CardBody>
        </>
      )}
      {rubricFor && <RubricDialog c={rubricFor} onClose={() => setRubricFor(null)} onSaved={() => { setRubricFor(null); reload() }} />}
    </Card>
  )
}

function RubricDialog({ c, onClose, onSaved }: { c: Criterion; onClose: () => void; onSaved: () => void }) {
  const { run, busy } = useAction()
  const [levels, setLevels] = useState(c.rubric.length ? c.rubric.map((r) => ({ label: r.label, min_score: String(r.min_score), max_score: String(r.max_score), description: r.description })) : [
    { label: 'Маш сайн', min_score: '', max_score: '', description: '' },
    { label: 'Сайн', min_score: '', max_score: '', description: '' },
    { label: 'Дунд', min_score: '', max_score: '', description: '' },
    { label: 'Хангалтгүй', min_score: '', max_score: '', description: '' },
  ])
  const setL = (i: number, k: keyof (typeof levels)[number], v: string) => setLevels(levels.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  async function save() {
    const body = { levels: levels.filter((l) => l.label.trim()).map((l) => ({ ...l, min_score: Number(l.min_score), max_score: Number(l.max_score) })) }
    const ok = await run('rubric', () => put(`/milestones/criteria/${c.id}/rubric`, body), 'Рубрик хадгалагдлаа.')
    if (ok) onSaved()
  }
  return (
    <Dialog open onClose={onClose} size="lg" title={`Рубрик: ${c.name}`} description={`Дээд оноо ${formatScore(c.max_score)}. Хоосон нэртэй мөр хадгалагдахгүй.`} footer={<Button loading={busy === 'rubric'} onClick={save}>Хадгалах</Button>}>
      <div className="space-y-3">
        {levels.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_80px_80px_2fr_auto]">
            <Input value={l.label} onChange={(e) => setL(i, 'label', e.target.value)} aria-label="Түвшин" />
            <Input type="number" value={l.min_score} onChange={(e) => setL(i, 'min_score', e.target.value)} aria-label="Доод" placeholder="доод" />
            <Input type="number" value={l.max_score} onChange={(e) => setL(i, 'max_score', e.target.value)} aria-label="Дээд" placeholder="дээд" />
            <Input value={l.description} onChange={(e) => setL(i, 'description', e.target.value)} aria-label="Тайлбар" placeholder="тайлбар" />
            <Button variant="ghost" size="sm" icon={<Trash2 className="size-4" />} onClick={() => setLevels(levels.filter((_, j) => j !== i))} aria-label="Хасах" />
          </div>
        ))}
        <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => setLevels([...levels, { label: '', min_score: '', max_score: '', description: '' }])}>Түвшин нэмэх</Button>
      </div>
    </Dialog>
  )
}

function CommitteeCard({ m, onSaved }: { m: Milestone; onSaved: (d: MilestonesRes) => void }) {
  const users = useAsync(() => get<{ users: User[] }>('/users?active=true'))
  const { run, busy } = useAction()
  const canEdit = isSecretary(useUser()) // комиссыг зөвхөн нарийн бичиг томилно
  const [members, setMembers] = useState(m.committee.map((c) => ({ user_id: c.user_id, role: c.role })))
  const [pick, setPick] = useState('')
  const pool = (users.data?.users ?? []).filter((u) => u.role !== 'student' && u.role !== 'external')
  const name = (id: number) => pool.find((u) => u.id === id)?.full_name ?? m.committee.find((c) => c.user_id === id)?.full_name ?? `#${id}`
  async function save() {
    const r = await run('committee', () => put<MilestonesRes>(`/milestones/${m.id}/committee`, { members }), 'Комисс хадгалагдлаа.')
    if (r) onSaved(r)
  }
  return (
    <Card>
      <CardHeader title="Комисс" description="Комиссын гишүүд энэ үе шатад бүх батлагдсан төслийг үнэлнэ. Эрхлэгч, ментор багш комиссгүйгээр ч үнэлнэ." actions={canEdit && <Button size="sm" loading={busy === 'committee'} onClick={save}>Хадгалах</Button>} />
      <CardBody className="space-y-3">
        {members.length === 0 && <p className="text-sm text-slate-500">Гишүүн алга.</p>}
        {members.map((x, i) => (
          <div key={x.user_id} className="flex items-center gap-2">
            <span className="flex-1 text-sm font-medium">{name(x.user_id)}</span>
            <Select value={x.role} onChange={(e) => setMembers(members.map((y, j) => (j === i ? { ...y, role: e.target.value as typeof x.role } : y)))} className="w-40" aria-label="Үүрэг">
              {Object.entries(COMMITTEE_ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Button variant="ghost" size="sm" icon={<Trash2 className="size-4" />} onClick={() => setMembers(members.filter((_, j) => j !== i))} aria-label="Хасах" />
          </div>
        ))}
        {canEdit && <div className="flex gap-2 pt-2">
          <Select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Гишүүн сонгох">
            <option value="">Гишүүн сонгох…</option>
            {pool.filter((u) => !members.some((x) => x.user_id === u.id)).map((u) => <option key={u.id} value={u.id}>{u.full_name}{u.organization ? ` (${u.organization})` : ''}</option>)}
          </Select>
          <Button variant="secondary" icon={<Plus className="size-4" />} disabled={!pick} onClick={() => { setMembers([...members, { user_id: Number(pick), role: 'member' }]); setPick('') }}>Нэмэх</Button>
        </div>}
      </CardBody>
    </Card>
  )
}

interface Slot { id: number; project_id: number; starts_at: string; ends_at: string; room: string | null; title: string; members: string }

function ScheduleCard({ m }: { m: Milestone }) {
  const s = useAsync(() => get<{ schedule: Slot[] }>(`/milestones/${m.id}/schedule`), [m.id])
  const projects = useAsync(() => get<{ projects: Project[] }>('/projects?status=approved'))
  const { run, busy, fields } = useAction()
  const [form, setForm] = useState({ project_id: '', date: '', start: '', end: '', room: m.room ?? '' })
  // Цагийн бүс: Улаанбаатар (+08:00)
  const iso = (d: string, t: string) => `${d}T${t}:00+08:00`
  async function save() {
    const r = await run('slot', () => put<{ schedule: Slot[] }>(`/milestones/${m.id}/schedule`, { project_id: Number(form.project_id), starts_at: iso(form.date, form.start), ends_at: iso(form.date, form.end), room: form.room }), 'Хуваарь хадгалагдлаа.')
    if (r) s.setData(r)
  }
  async function remove(pid: number) {
    const ok = await run(`x${pid}`, async () => (await del(`/milestones/${m.id}/schedule/${pid}`), true), 'Хуваарь устгагдлаа.')
    if (ok) s.reload()
  }
  return (
    <Card>
      <CardHeader title="Хуваарь" description="Батлагдсан төсөл бүрт нэг цаг. Дахин оноовол шинэчлэгдэнэ." />
      {(s.data?.schedule ?? []).length > 0 && (
        <Table>
          <thead><tr><Th>Цаг</Th><Th>Сэдэв</Th><Th>Оюутан</Th><Th>Танхим</Th><Th /></tr></thead>
          <tbody>
            {s.data!.schedule.map((x) => (
              <tr key={x.id}>
                <Td className="whitespace-nowrap tabular">{formatDateTime(x.starts_at)}–{formatDateTime(x.ends_at).slice(-5)}</Td>
                <Td>{x.title}</Td>
                <Td className="text-sm">{x.members}</Td>
                <Td>{x.room ?? '—'}</Td>
                <Td className="text-right"><Button variant="ghost" size="sm" loading={busy === `x${x.project_id}`} icon={<Trash2 className="size-4" />} onClick={() => remove(x.project_id)} aria-label="Устгах" /></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <CardBody className="grid gap-3 sm:grid-cols-[2fr_1fr_100px_100px_1fr_auto] sm:items-end">
        <Field label="Төсөл" error={fields.project_id}>
          {(id) => (
            <Select id={id} value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}>
              <option value="">Сонгох…</option>
              {(projects.data?.projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.title} — {p.members.map((x) => x.full_name).join(', ')}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Огноо">{(id) => <Input id={id} type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />}</Field>
        <Field label="Эхлэх">{(id) => <Input id={id} type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />}</Field>
        <Field label="Дуусах" error={fields.ends_at}>{(id) => <Input id={id} type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />}</Field>
        <Field label="Танхим">{(id) => <Input id={id} value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} />}</Field>
        <Button loading={busy === 'slot'} disabled={!form.project_id || !form.date || !form.start || !form.end} onClick={save}>Оноох</Button>
      </CardBody>
    </Card>
  )
}

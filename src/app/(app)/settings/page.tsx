'use client'

// Үзлэг, шалгуур, комисс: эрхлэгч, нарийн бичиг засна; бусад ажилтан зөвхөн харна.
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { CalendarRange, CheckCircle2, ChevronDown, Plus, Save, SlidersHorizontal, Trash2, Users } from 'lucide-react'
import { RoleGate, useUser } from '@/components/auth'
import { ExternalMembers } from '@/components/ExternalMembers'
import { Badge, Button, Card, Dialog, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Select, Tabs, Textarea } from '@/components/ui'
import { del, get, patch, post, put } from '@/lib/api'
import { MILESTONE_CODES } from '@/lib/labels'
import type { AcademicYear, Criterion, Milestone, MilestoneCode, ThesisType, WorkloadKey } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { cn, formatDate, formatScore } from '@/lib/utils'

interface Teacher {
  id: number
  full_name: string
  role: string
}
interface Data {
  years: AcademicYear[]
  milestones: Milestone[]
  total: number
  teachers: Teacher[]
  types: ThesisType[]
}

const WORKLOAD: { key: WorkloadKey; label: string; unit: string }[] = [
  { key: 'topic_discussion', label: 'Сэдвийн хэлэлцүүлэг', unit: 'улиралд' },
  { key: 'inspection', label: 'Явцын үзлэг', unit: 'үзлэг тутам' },
  { key: 'pre_defense', label: 'Урьдчилсан хамгаалалт', unit: 'оролцоо' },
  { key: 'final_committee', label: 'Жинхэнэ хамгаалалтын комисс', unit: 'оролцоо' },
  { key: 'review', label: 'Шүүмж', unit: 'шүүмж тутам' },
  { key: 'chair', label: 'Комиссын дарга', unit: 'улиралд' },
  { key: 'secretary', label: 'Нарийн бичиг', unit: 'улиралд' },
  { key: 'advisor', label: 'Удирдагч', unit: 'оюутан тутам' },
]
const SECTION = 'mb-3 text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase'

export default function SettingsPage() {
  return (
    <RoleGate roles={['head', 'secretary', 'advisor', 'reviewer']}>
      <PageHeader title="Үзлэг, шалгуур, комисс" />
      <Settings />
    </RoleGate>
  )
}

function Settings() {
  const user = useUser()
  const manager = user.role === 'head' || user.role === 'secretary'
  const s = useAsync<Data>(async () => {
    const [y, m, t, tt] = await Promise.all([
      get<{ academic_years: AcademicYear[] }>('/academic-years'),
      get<{ milestones: Milestone[]; total_max_score: number }>('/milestones'),
      get<{ teachers: Teacher[] }>('/teachers'),
      get<{ thesis_types: ThesisType[] }>('/thesis-types'),
    ])
    return { years: y.academic_years, milestones: m.milestones, total: m.total_max_score, teachers: t.teachers, types: tt.thesis_types }
  })
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const year = s.data.years.find((y) => y.is_active) ?? null
  const used = new Set(s.data.milestones.map((m) => m.code))
  const order = (c: MilestoneCode) => MILESTONE_CODES.findIndex((x) => x.code === c)
  const milestones = [...s.data.milestones].sort((a, b) => order(a.code) - order(b.code))

  return (
    <div className="space-y-6">
      {manager && year && <GraduationCard key={`g${year.id}`} year={year} teachers={s.data.teachers} canAssign={user.role === 'head'} onSaved={s.reload} />}
      {manager && year && <GradeCard key={`d${year.id}`} year={year} onSaved={s.reload} />}
      {!year && <Notice tone="amber">Идэвхтэй хичээлийн жил алга. Доорх «Хичээлийн жил, улирал» хэсгээс нэмж идэвхжүүлнэ үү.</Notice>}
      {milestones.length > 0 && s.data.total !== 100 && <Notice tone="amber">Үе шатуудын дээд онооны нийлбэр {formatScore(s.data.total)} байна (100 байх ёстой).</Notice>}
      <div className="space-y-3">
        {milestones.map((m) => (
          <MilestoneCard key={m.id} m={m} manager={manager} teachers={s.data!.teachers} types={s.data!.types} onSaved={s.reload} />
        ))}
        {manager && year && used.size < MILESTONE_CODES.length && <AddMilestone used={used} onSaved={s.reload} />}
      </div>
      {manager && <YearsCard years={s.data.years} onSaved={s.reload} />}
    </div>
  )
}

/** Эвхэгддэг картын толгой — бүтэн өргөнтэй товч. */
function Collapse({ icon, title, subtitle, badge, children, defaultOpen = false }: { icon: ReactNode; title: string; subtitle: ReactNode; badge?: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Card className="overflow-hidden">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-paper/60">
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-heading">{title}</span>
          <span className="mt-0.5 block text-xs text-slate-500 tabular">{subtitle}</span>
        </span>
        {badge}
        <ChevronDown className={cn('size-5 shrink-0 text-slate-400 transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && <div className="space-y-6 border-t border-line px-5 py-5">{children}</div>}
    </Card>
  )
}

function GraduationCard({ year, teachers, canAssign, onSaved }: { year: AcademicYear; teachers: Teacher[]; canAssign: boolean; onSaved: () => void }) {
  const { run, busy, fields } = useAction()
  const init = { secretary_id: year.secretary_id ? String(year.secretary_id) : '', review_days_before: String(year.review_days_before) }
  const [form, setForm] = useState(init)
  const dirty = form.secretary_id !== init.secretary_id || form.review_days_before !== init.review_days_before
  async function save() {
    const body: Record<string, unknown> = { review_days_before: Number(form.review_days_before) }
    if (canAssign) body.secretary_id = form.secretary_id ? Number(form.secretary_id) : null
    if (await run('grad', () => patch(`/academic-years/${year.id}`, body), 'Төгсөлтийн тохиргоо хадгалагдлаа.')) onSaved()
  }
  return (
    <Card className="p-5">
      <div className="grid gap-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label={`${year.name} · ${year.semester === 1 ? 'Өвлийн' : 'Хаврын'} төгсөлт: нарийн бичиг`} error={fields.secretary_id} hint={canAssign ? 'Тэнхимийн эрхлэгч төгсөлт бүрт нэг багшийг томилно.' : 'Эрхлэгч томилно.'}>
          {(id) => (
            <Select id={id} disabled={!canAssign} value={form.secretary_id} onChange={(e) => setForm({ ...form, secretary_id: e.target.value })}>
              <option value="">— Томилоогүй —</option>
              {teachers.filter((t) => t.role !== 'reviewer').map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Шүүмжийг хамгаалалтаас өмнө (хоног)" error={fields.review_days_before} hint="Нарийн бичгийн ажлын дараалал, 12-р ажил">
          {(id) => <Input id={id} type="number" min={0} max={30} value={form.review_days_before} onChange={(e) => setForm({ ...form, review_days_before: e.target.value })} />}
        </Field>
        <Button icon={<Save className="size-4" />} loading={busy === 'grad'} disabled={!dirty} onClick={save}>Хадгалах</Button>
      </div>
    </Card>
  )
}

const gradeInit = (y: AcademicYear) => ({
  pass_pct: String(y.pass_pct),
  divergence_pct: String(y.divergence_pct),
  delta_max: String(y.delta_max),
  advisor_load_max: String(y.advisor_load_max),
  letters: y.letter_scale.map((l) => ({ letter: l.letter, min: String(l.min) })),
  rates: Object.fromEntries(WORKLOAD.map((w) => [w.key, y.workload_rates?.[w.key] !== undefined ? String(y.workload_rates[w.key]) : ''])) as Record<WorkloadKey, string>,
})

function GradeCard({ year, onSaved }: { year: AcademicYear; onSaved: () => void }) {
  const { run, busy, fields } = useAction()
  const [form, setForm] = useState(() => gradeInit(year))
  const [error, setError] = useState<string | null>(null)
  const locked = year.grade_status === 'approved'
  const dirty = JSON.stringify(form) !== JSON.stringify(gradeInit(year))

  async function save() {
    const mins = form.letters.map((l) => Number(l.min))
    const valid = form.letters.every((l, i) => l.letter.trim() && /^\d+$/.test(l.min) && (i === 0 || mins[i] < mins[i - 1])) && mins.at(-1) === 0
    if (!valid) return setError('Үсгэн дүнгийн шатлалыг оноо буурах дарааллаар, бүхэл тоогоор бичиж, хамгийн доод шатыг 0 болгоно.')
    setError(null)
    const body = {
      pass_pct: Number(form.pass_pct),
      divergence_pct: Number(form.divergence_pct),
      delta_max: Number(form.delta_max),
      advisor_load_max: Number(form.advisor_load_max),
      letter_scale: form.letters.map((l) => ({ letter: l.letter.trim(), min: Number(l.min) })),
      workload_rates: Object.fromEntries(Object.entries(form.rates).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])),
    }
    if (await run('grade', () => patch(`/academic-years/${year.id}`, body), 'Дүнгийн тохиргоо хадгалагдлаа.')) onSaved()
  }
  const num = (key: 'pass_pct' | 'divergence_pct' | 'delta_max' | 'advisor_load_max', label: string, hint: string, min: number, max: number) => (
    <Field label={label} hint={hint} error={fields[key]}>
      {(id) => <Input id={id} type="number" min={min} max={max} disabled={locked} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />}
    </Field>
  )

  return (
    <Collapse
      icon={<span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-brand-50 text-brand-700"><SlidersHorizontal className="size-5" aria-hidden="true" /></span>}
      title="Дүнгийн тохиргоо"
      subtitle={`Тэнцэх босго ${year.pass_pct}% · зөрүүний босго ${year.divergence_pct}% · тохируулга ${year.delta_max ? `±${year.delta_max}` : 'идэвхгүй'} · ${year.letter_scale.length} шатлал`}
      badge={locked && <Badge tone="green" dot>Дүн батлагдсан — түгжээтэй</Badge>}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {num('pass_pct', 'Урьдчилсан хамгаалалтад тэнцэх босго θ, %', 'Урьдчилсан хамгаалалтын онооны хувь (A-4)', 0, 100)}
        {num('divergence_pct', 'Үнэлгээчдийн зөрүүний босго δ, %', 'Хамгийн их ба бага үнэлгээний зөрүү үүнээс их бол анхааруулна', 0, 100)}
        {num('delta_max', 'Дүнгийн тохируулга Δmax, оноо', '0 бол идэвхгүй. Эрхлэгч шалтгаантай оруулна.', 0, 20)}
        {num('advisor_load_max', 'Удирдагчийн дээд ачаалал, баг', 'Нэг удирдагчид ногдох багийн тоо', 1, 30)}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <div>
          <h3 className={SECTION}>Үсгэн дүнгийн шатлал (A-3)</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
            {form.letters.map((l, i) => (
              <div key={i} className="flex items-center gap-1 rounded-[14px] border border-line bg-paper/60 p-1.5">
                <Input aria-label={`${i + 1}-р шатын үсэг`} className="h-8 w-12 px-1 text-center font-semibold" maxLength={3} disabled={locked} value={l.letter} onChange={(e) => setForm({ ...form, letters: form.letters.map((x, j) => (j === i ? { ...x, letter: e.target.value } : x)) })} />
                <span className="text-xs text-slate-500">≥</span>
                <Input aria-label={`${l.letter || i + 1} доод оноо`} className="h-8 w-14 px-1 text-center tabular" inputMode="numeric" disabled={locked} value={l.min} onChange={(e) => setForm({ ...form, letters: form.letters.map((x, j) => (j === i ? { ...x, min: e.target.value } : x)) })} />
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">Эцсийн оноо G = round(T + Δ); .5 дээшээ тоймлогдоно (89.5 → 90).</p>
        </div>
        <div>
          <h3 className={SECTION}>Цагийн тооцооны хувь (A-8), кредит</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {WORKLOAD.map((w) => (
              <label key={w.key} className="flex items-center justify-between gap-3 rounded-[14px] border border-line px-3 py-2">
                <span className="min-w-0">
                  <span className="block text-sm">{w.label}</span>
                  <span className="block text-[11px] text-slate-500">{w.unit}</span>
                </span>
                <Input type="number" step={0.1} min={0} className="h-8 w-20 text-right tabular" disabled={locked} value={form.rates[w.key]} onChange={(e) => setForm({ ...form, rates: { ...form.rates, [w.key]: e.target.value } })} />
              </label>
            ))}
          </div>
        </div>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
      {locked ? (
        <p className="text-xs text-slate-500">Дүн батлагдсан тул тохиргоо түгжээтэй.</p>
      ) : (
        <div className="flex gap-2">
          <Button icon={<Save className="size-4" />} loading={busy === 'grade'} disabled={!dirty} onClick={save}>Хадгалах</Button>
          {dirty && <Button variant="ghost" onClick={() => { setForm(gradeInit(year)); setError(null) }}>Буцаах</Button>}
        </div>
      )}
    </Collapse>
  )
}

const msInit = (m: Milestone) => ({ start_date: m.start_date ?? '', due_date: m.due_date ?? '', max_score: String(m.max_score), instructions: m.instructions ?? '' })

function MilestoneCard({ m, manager, teachers, types, onSaved }: { m: Milestone; manager: boolean; teachers: Teacher[]; types: ThesisType[]; onSaved: () => void }) {
  const { run, busy, fields } = useAction()
  const [form, setForm] = useState(() => msInit(m))
  const isReview = m.code === 'review'
  const ro = !manager
  async function save() {
    const body = {
      start_date: form.start_date || null,
      due_date: form.due_date || null,
      max_score: Number(form.max_score),
      instructions: form.instructions,
    }
    if (await run('save', () => patch(`/milestones/${m.id}`, body), 'Хадгалагдлаа.')) onSaved()
  }
  async function toggle() {
    if (await run('toggle', () => patch(`/milestones/${m.id}`, { is_open: !m.is_open }), 'Хадгалагдлаа.')) onSaved()
  }
  const meta = [`${formatScore(m.max_score)} оноо`, m.due_date ? formatDate(m.due_date) : 'хугацаагүй', ...(isReview ? [] : [`${m.criteria.length} шалгуур`, `${m.committee.length} комисс`])].join(' · ')

  return (
    <Collapse
      icon={<span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand-700">{m.sort_order}</span>}
      title={m.name}
      subtitle={meta}
      badge={<Badge tone={m.is_open ? 'green' : 'slate'} dot>{m.is_open ? 'Нээлттэй' : 'Хаагдсан'}</Badge>}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Эхлэх огноо" error={fields.start_date}>{(id) => <Input id={id} type="date" disabled={ro} value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />}</Field>
        <Field label="Дуусах огноо" error={fields.due_date}>{(id) => <Input id={id} type="date" disabled={ro} value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />}</Field>
        <Field label="Дээд оноо (жин W)" error={fields.max_score}>{(id) => <Input id={id} type="number" min={0} max={100} disabled={ro} value={form.max_score} onChange={(e) => setForm({ ...form, max_score: e.target.value })} />}</Field>
        <Field label="Оюутанд харагдах заавар" error={fields.instructions} className="sm:col-span-3">
          {(id) => <Textarea id={id} rows={3} maxLength={4000} disabled={ro} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />}
        </Field>
      </div>
      {manager && (
        <div className="flex flex-wrap gap-2">
          <Button icon={<Save className="size-4" />} loading={busy === 'save'} onClick={save}>Хадгалах</Button>
          {m.is_open ? (
            <Button variant="secondary" loading={busy === 'toggle'} onClick={toggle}>Материал хүлээн авахыг хаах</Button>
          ) : (
            <Button variant="success" loading={busy === 'toggle'} onClick={toggle}>Нээх</Button>
          )}
        </div>
      )}
      {!isReview && <CriteriaSection m={m} manager={manager} types={types} onSaved={onSaved} />}
      {!isReview && <CommitteeSection m={m} manager={manager} teachers={teachers} onSaved={onSaved} />}
      {m.code === 'final_defense' && manager && <ExternalMembers milestoneId={m.id} onSaved={onSaved} />}
    </Collapse>
  )
}

function CriteriaSection({ m, manager, types, onSaved }: { m: Milestone; manager: boolean; types: ThesisType[]; onSaved: () => void }) {
  const [type, setType] = useState(types[0]?.code ?? '')
  const { run, busy, fields } = useAction()
  const [draft, setDraft] = useState({ name: '', max_score: '', description: '' })
  const list = m.criteria.filter((c) => c.thesis_type === type)
  const sum = list.reduce((a, c) => a + Number(c.max_score), 0)
  async function add() {
    const ok = await run('add', () => post(`/milestones/${m.id}/criteria`, { thesis_type: type, name: draft.name, max_score: Number(draft.max_score), description: draft.description }), 'Шалгуур нэмэгдлээ.')
    if (ok) {
      setDraft({ name: '', max_score: '', description: '' })
      onSaved()
    }
  }
  return (
    <div>
      <h3 className={SECTION}>Шалгуур ба AI шаардлага</h3>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Tabs value={type} onChange={setType} label="Дипломын төрөл" items={types.map((t) => ({ value: t.code, label: t.name, count: m.criteria.filter((c) => c.thesis_type === t.code).length }))} />
        <span className="text-xs text-slate-500 tabular">Нийт {formatScore(sum)} оноо</span>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-slate-500">Энэ төрөлд шалгуур алга.</p>
      ) : (
        <ul className="space-y-2">
          {list.map((c) => <CriterionRow key={c.id} c={c} milestoneId={m.id} manager={manager} onSaved={onSaved} />)}
        </ul>
      )}
      {manager && type && (
        <div className="mt-3 space-y-3 rounded-[14px] border border-dashed border-control bg-paper p-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_90px_auto] sm:items-end">
            <Field label="Шинэ шалгуурын нэр" error={fields.name}>{(id) => <Input id={id} maxLength={300} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />}</Field>
            <Field label="Оноо" error={fields.max_score}>{(id) => <Input id={id} type="number" min={0} step={0.5} value={draft.max_score} onChange={(e) => setDraft({ ...draft, max_score: e.target.value })} />}</Field>
            <Button size="sm" icon={<Plus className="size-4" />} loading={busy === 'add'} disabled={!draft.name.trim() || !(Number(draft.max_score) > 0)} onClick={add}>Нэмэх</Button>
          </div>
          <Field label="Тайлбар (AI шалгалтын шаардлага)" error={fields.description}>{(id) => <Textarea id={id} rows={2} maxLength={4000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />}</Field>
        </div>
      )}
    </div>
  )
}

function CriterionRow({ c, milestoneId, manager, onSaved }: { c: Criterion; milestoneId: number; manager: boolean; onSaved: () => void }) {
  const { run, busy } = useAction()
  const init = { name: c.name, max_score: String(c.max_score), description: c.description ?? '' }
  const [form, setForm] = useState(init)
  const dirty = JSON.stringify(form) !== JSON.stringify(init)
  async function save() {
    if (await run('save', () => patch(`/milestones/criteria/${c.id}`, { name: form.name, max_score: Number(form.max_score), description: form.description }), 'Шалгуур хадгалагдлаа.')) onSaved()
  }
  async function remove() {
    if (await run('del', () => del(`/milestones/criteria/${c.id}`), 'Шалгуур устгагдлаа.')) onSaved()
  }
  return (
    <li className="space-y-2 rounded-[14px] border border-line p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_90px_auto] sm:items-center">
        <Input aria-label="Шалгуурын нэр" disabled={!manager} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <Input aria-label="Дээд оноо" type="number" min={0} step={0.5} className="tabular" disabled={!manager} value={form.max_score} onChange={(e) => setForm({ ...form, max_score: e.target.value })} />
        <span className="flex justify-end gap-1">
          {manager ? (
            <Link href={`/settings/milestones/${milestoneId}`} className="inline-flex h-[30px] items-center rounded-[10px] px-2.5 text-xs font-semibold text-slate-700 hover:bg-muted">Рубрик ({c.rubric.length})</Link>
          ) : (
            <span className="text-xs text-slate-500">Рубрик ({c.rubric.length})</span>
          )}
          {manager && <Button size="sm" variant="ghost" aria-label={`«${c.name}» шалгуурыг устгах`} icon={<Trash2 className="size-4" />} loading={busy === 'del'} onClick={remove} />}
        </span>
      </div>
      <Textarea aria-label="Тайлбар (AI шалгалтын шаардлага)" rows={2} placeholder="Тайлбар (AI шалгалтын шаардлага)" disabled={!manager} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      {manager && dirty && <Button size="sm" icon={<Save className="size-4" />} loading={busy === 'save'} onClick={save}>Хадгалах</Button>}
    </li>
  )
}

function CommitteeSection({ m, manager, teachers, onSaved }: { m: Milestone; manager: boolean; teachers: Teacher[]; onSaved: () => void }) {
  const { run, busy } = useAction()
  const init = m.committee.filter((x) => !x.external).map((x) => x.user_id).sort((a, b) => a - b)
  const [picked, setPicked] = useState<number[]>(init)
  const changed = JSON.stringify([...picked].sort((a, b) => a - b)) !== JSON.stringify(init)
  const role = new Map(m.committee.map((x) => [x.user_id, x.role]))
  const flip = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  async function save() {
    // Одоо байгаа гишүүдийн үүрэг (дарга, нарийн бичиг) хадгалагдана; шинэ нь «гишүүн»
    const members = picked.map((user_id) => ({ user_id, role: role.get(user_id) ?? 'member' }))
    if (await run('committee', () => put(`/milestones/${m.id}/committee`, { members }), 'Комисс хадгалагдлаа.')) onSaved()
  }
  return (
    <div>
      <h3 className={SECTION}>Комисс (үнэлэх багш нар)</h3>
      <div className="flex flex-wrap gap-2">
        {teachers.map((t) => {
          const on = picked.includes(t.id)
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              disabled={!manager}
              onClick={() => flip(t.id)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-default',
                on ? 'bg-brand-600 text-white' : 'bg-surface text-slate-600 ring-1 ring-line hover:bg-paper',
              )}
            >
              {t.full_name}
            </button>
          )
        })}
      </div>
      {manager && changed && <Button size="sm" className="mt-3" icon={<Users className="size-4" />} loading={busy === 'committee'} onClick={save}>Комисс хадгалах</Button>}
    </div>
  )
}

function AddMilestone({ used, onSaved }: { used: Set<MilestoneCode>; onSaved: () => void }) {
  const { run, busy, fields } = useAction()
  const free = MILESTONE_CODES.filter((c) => !used.has(c.code))
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ code: free[0].code, max_score: '' })
  async function create() {
    const c = MILESTONE_CODES.find((x) => x.code === form.code)!
    const body = { code: c.code, name: c.label, sort_order: MILESTONE_CODES.indexOf(c) + 1, max_score: Number(form.max_score) }
    if (await run('create', () => post('/milestones', body), 'Үе шат нэмэгдлээ.')) {
      setOpen(false)
      onSaved()
    }
  }
  return (
    <>
      <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => { setForm({ code: free[0].code, max_score: '' }); setOpen(true) }}>Үе шат нэмэх</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Үе шат нэмэх" footer={<Button loading={busy === 'create'} disabled={!(Number(form.max_score) > 0)} onClick={create}>Хадгалах</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Төрөл" required>{(id) => <Select id={id} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value as MilestoneCode })}>{free.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</Select>}</Field>
          <Field label="Дээд оноо" required error={fields.max_score}>{(id) => <Input id={id} type="number" min={0} max={100} value={form.max_score} onChange={(e) => setForm({ ...form, max_score: e.target.value })} />}</Field>
        </div>
      </Dialog>
    </>
  )
}

/** Хичээлийн жил нэмэх, идэвхжүүлэх; өөрийн үнэлгээний босго (/welcome). */
function YearsCard({ years, onSaved }: { years: AcademicYear[]; onSaved: () => void }) {
  const { run, busy, fields } = useAction()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', semester: '1', start_date: '', end_date: '' })
  const [sa, setSa] = useState<{ id: number; sa_min_credits: string; sa_min_gpa: string; sa_min_exam: string; sa_courses: string } | null>(null)
  const active = years.find((y) => y.is_active)
  async function create() {
    if (await run('create', () => post('/academic-years', { ...form, semester: Number(form.semester) }), 'Хичээлийн жил нэмэгдлээ.')) {
      setOpen(false)
      onSaved()
    }
  }
  async function activate(id: number) {
    if (await run(`a${id}`, () => post(`/academic-years/${id}/activate`), 'Идэвхтэй улирал солигдлоо.')) window.location.reload() // бүх хуудас улирлаас хамаарна
  }
  async function saveSa() {
    if (!sa) return
    const body = { sa_min_credits: Number(sa.sa_min_credits), sa_min_gpa: Number(sa.sa_min_gpa), sa_min_exam: Number(sa.sa_min_exam), sa_courses: sa.sa_courses }
    if (await run('sa', () => patch(`/academic-years/${sa.id}`, body), 'Тохиргоо хадгалагдлаа.')) {
      setSa(null)
      onSaved()
    }
  }
  return (
    <Collapse
      icon={<span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-brand-50 text-brand-700"><CalendarRange className="size-5" aria-hidden="true" /></span>}
      title="Хичээлийн жил, улирал"
      subtitle={active ? `Идэвхтэй: ${active.name} · ${active.semester === 1 ? 'Намар' : 'Хавар'}` : 'Идэвхтэй улирал алга'}
      defaultOpen={!active}
    >
      <ul className="divide-y divide-line">
        {years.map((y) => (
          <li key={y.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>
              <span className="font-medium">{y.name}</span> · {y.semester === 1 ? 'Намар' : 'Хавар'} <span className="text-slate-500">· {formatDate(y.start_date)} – {formatDate(y.end_date)}</span>
            </span>
            <span className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSa({ id: y.id, sa_min_credits: String(y.sa_min_credits), sa_min_gpa: String(y.sa_min_gpa), sa_min_exam: String(y.sa_min_exam), sa_courses: y.sa_courses })}>Өөрийн үнэлгээний босго</Button>
              {y.is_active ? <Badge tone="green"><CheckCircle2 className="size-3" /> Идэвхтэй</Badge> : <Button size="sm" variant="secondary" loading={busy === `a${y.id}`} onClick={() => activate(y.id)}>Идэвхжүүлэх</Button>}
            </span>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Хичээлийн жил нэмэх</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Хичээлийн жил нэмэх" footer={<Button loading={busy === 'create'} onClick={create}>Хадгалах</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Хичээлийн жил" required error={fields.name} hint="2025-2026">{(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
          <Field label="Улирал" required>{(id) => <Select id={id} value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })}><option value="1">Намар</option><option value="2">Хавар</option></Select>}</Field>
          <Field label="Эхлэх" required error={fields.start_date}>{(id) => <Input id={id} type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />}</Field>
          <Field label="Дуусах" required error={fields.end_date}>{(id) => <Input id={id} type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />}</Field>
        </div>
      </Dialog>
      <Dialog open={sa !== null} onClose={() => setSa(null)} title="Өөрийн үнэлгээний босго" footer={<Button loading={busy === 'sa'} onClick={saveSa}>Хадгалах</Button>}>
        {sa && (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Доод кредит" error={fields.sa_min_credits}>{(id) => <Input id={id} type="number" min={0} max={250} value={sa.sa_min_credits} onChange={(e) => setSa({ ...sa, sa_min_credits: e.target.value })} />}</Field>
            <Field label="Доод ҮГД" error={fields.sa_min_gpa}>{(id) => <Input id={id} type="number" step="0.01" min={0} max={4} value={sa.sa_min_gpa} onChange={(e) => setSa({ ...sa, sa_min_gpa: e.target.value })} />}</Field>
            <Field label="Нэгдсэн шалгалт" error={fields.sa_min_exam}>{(id) => <Input id={id} type="number" min={0} max={100} value={sa.sa_min_exam} onChange={(e) => setSa({ ...sa, sa_min_exam: e.target.value })} />}</Field>
            <Field label="Холбоос хичээл" error={fields.sa_courses} hint="Мөр бүрт «КОД Нэр»." className="sm:col-span-3">{(id) => <Textarea id={id} rows={3} maxLength={2000} className="font-mono" value={sa.sa_courses} onChange={(e) => setSa({ ...sa, sa_courses: e.target.value })} />}</Field>
          </div>
        )}
      </Dialog>
    </Collapse>
  )
}

'use client'

// Тайлан (нарийн бичиг бэлтгэнэ, эрхлэгч харж татна): 3 таб
//  · Хамгаалалтын тайлан — гараар оруулах мэдээлэл + оюутан/сэдэв → тэнхимийн загвартай .docx
//  · Цагийн тооцоо — систем тооцоолно, нарийн бичиг нүд бүрийг засна → тэнхимийн загвартай .xlsx
//  · Дүн — үнэлсэн оноо автоматаар → .xlsx
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, FileSpreadsheet, FileText, Plus, RotateCcw, Save } from 'lucide-react'
import { RoleGate, useUser } from '@/components/auth'
import { Badge, Button, buttonClass, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, ProgressBar, Select, Table, Tabs, Td, Th } from '@/components/ui'
import { get, put } from '@/lib/api'
import type { User } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { cn, shortName } from '@/lib/utils'

type WorkloadKey = 'topic_discussion' | 'insp1' | 'insp2' | 'insp3' | 'pre_defense' | 'final_defense' | 'review' | 'chair' | 'secretary' | 'advisor'
type Cells = Record<WorkloadKey, number>
interface Form {
  report_date: string | null
  decree_date: string | null
  decree_no: string
  topic_discussion_date: string | null
  inspection_rooms: string
  talk_minutes: number
  course_code: string
  saved: boolean
}
interface Person { full_name: string; position: string | null }
interface WorkloadRow { user_id: number; name: string; cells: Cells; auto: Cells; edited: WorkloadKey[]; total: number }
interface Report {
  year: { id: number; name: string; semester: number }
  form: Form
  prepared_by: Person | null
  reviewed_by: Person | null
  students: { code: string; name: string; topic: string; type: string; advisor: string; reviewer: string }[]
  final: { room: string | null; date: string | null; time: string | null }
  grades: { code: string; last_name: string; first_name: string; points: number | null; letter: string | null }[]
  workload: WorkloadRow[]
  warnings: string[]
}
type Tab = 'report' | 'workload' | 'grades' | 'rubric' | 'teachers'

// Тэнхимийн загварын баганууд (Diploma_Цагийн-тооцоо.xlsx)
const WL: [WorkloadKey, string][] = [
  ['topic_discussion', 'Сэдвийн хэлэлцүүлэг'], ['insp1', 'Үзлэг-1'], ['insp2', 'Үзлэг-2'], ['insp3', 'Үзлэг-3'], ['pre_defense', 'Урьдчилсан'],
  ['final_defense', 'Жинхэнэ'], ['review', 'Шүүмж'], ['chair', 'Комиссын дарга'], ['secretary', 'Нарийн бичиг'], ['advisor', 'Ментор багш'],
]
const ZERO = Object.fromEntries(WL.map(([k]) => [k, 0])) as Cells
const r2 = (v: number) => Math.round(v * 100) / 100
const show = (v: number) => (v ? String(r2(v)) : '')

export default function ReportPage() {
  return (
    <RoleGate roles={['secretary', 'head']}>
      <Report />
    </RoleGate>
  )
}

function Report() {
  const user = useUser()
  const canWrite = user.role === 'secretary'
  const s = useAsync(() => get<Report>('/final-report'))
  const [tab, setTab] = useState<Tab>('report')
  // ?tab=workload гэх мэт холбоосоор шууд нээнэ
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    if (t === 'workload' || t === 'grades' || t === 'rubric' || t === 'teachers') setTab(t)
  }, [])
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const d = s.data
  const download = {
    report: { href: '/api/final-report/report.docx', label: 'Тайлан (.docx)', icon: <FileText className="size-4" aria-hidden />, tone: 'secondary' as const },
    workload: { href: '/api/final-report/workload.xlsx', label: 'Цагийн тооцоо (.xlsx)', icon: <FileSpreadsheet className="size-4" aria-hidden />, tone: 'success' as const },
    grades: { href: '/api/final-report/grades.xlsx', label: 'Дүнгийн тайлан (.xlsx)', icon: <FileSpreadsheet className="size-4" aria-hidden />, tone: 'success' as const },
    rubric: null,
    teachers: null,
  }[tab]
  return (
    <>
      <PageHeader
        title="Тайлан"
        description={`${d.year.name} · ${d.year.semester === 1 ? 'I' : 'II'} улирал${canWrite ? '' : ' · нарийн бичиг бэлтгэнэ'}`}
        actions={download && <a href={download.href} className={buttonClass(download.tone)}>{download.icon}{download.label}</a>}
      />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Tabs<Tab>
          label="Тайлангийн хэсэг"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'report', label: 'Хамгаалалтын тайлан' },
            { value: 'workload', label: 'Цагийн тооцоо', count: d.workload.length },
            { value: 'grades', label: 'Дүн', count: d.grades.length },
            { value: 'rubric', label: 'Рубрикийн шинжилгээ' },
            { value: 'teachers', label: 'Багш нарын үнэлгээ' },
          ]}
        />
        <Warnings items={d.warnings} />
      </div>
      {tab === 'report' && <ReportTab d={d} canWrite={canWrite} onSaved={s.setData} />}
      {tab === 'workload' && <WorkloadTab key={JSON.stringify(d.workload.map((w) => [w.user_id, w.edited, w.cells]))} d={d} canWrite={canWrite} onSaved={s.setData} />}
      {tab === 'grades' && <GradesTab d={d} />}
      {tab === 'rubric' && <RubricTab />}
      {tab === 'teachers' && <TeachersTab />}
    </>
  )
}

/** Дутуу мэдээлэл: нэг товч дотор, дарахад жагсаалт нээгдэнэ (хуудсыг текстээр дүүргэхгүй). */
function Warnings({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false)
  if (!items.length) return <Badge tone="green" dot>Бүрэн</Badge>
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-sm font-medium text-amber-800 hover:bg-amber-100">
        <AlertTriangle className="size-4" aria-hidden />
        {items.length} зүйл дутуу
      </button>
      {open && (
        <div className="panel absolute right-0 z-20 mt-2 w-[min(28rem,90vw)] p-4 text-sm shadow-lg">
          <ul className="list-disc space-y-1 pl-4 text-slate-700">{items.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Хамгаалалтын тайлан
function ReportTab({ d, canWrite, onSaved }: { d: Report; canWrite: boolean; onSaved: (r: Report) => void }) {
  const graded = d.grades.filter((g) => g.points != null).length
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric label="Хамгаалсан оюутан" value={d.students.length} />
        <Metric label="Эцсийн дүн гарсан" value={`${graded}/${d.grades.length}`} warn={graded < d.grades.length} />
        <Metric label="Жинхэнэ хамгаалалт" value={d.final.date ?? '—'} sub={[d.final.time, d.final.room].filter(Boolean).join(' · ')} />
      </div>
      <FormCard key={JSON.stringify(d.form)} d={d} canWrite={canWrite} onSaved={onSaved} />
      <Card className="overflow-hidden">
        <CardHeader title="Оюутан, сэдэв" />
        {!d.students.length ? <EmptyState title="Хамгаалалтад орох оюутан алга" /> : (
          <Table>
            <thead><tr><Th className="w-10">№</Th><Th>Оюутан</Th><Th>Сэдэв</Th><Th>Ментор багш</Th><Th>Шүүмжлэгч</Th></tr></thead>
            <tbody>
              {d.students.map((r, i) => (
                <tr key={r.code}>
                  <Td className="tabular text-slate-500">{i + 1}</Td>
                  <Td><p className="font-medium">{r.name}</p><p className="text-xs text-slate-500 tabular">{r.code}</p></Td>
                  <Td className="text-sm"><p>{r.topic}</p><p className="text-xs text-slate-500">{r.type}</p></Td>
                  <Td>{r.advisor || '—'}</Td>
                  <Td className={r.reviewer ? '' : 'text-amber-700'}>{r.reviewer || 'Оноогоогүй'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  )
}

function Metric({ label, value, sub, warn }: { label: string; value: React.ReactNode; sub?: string; warn?: boolean }) {
  return (
    <div className="panel p-5">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cn('mt-2 font-display text-2xl font-semibold tabular', warn ? 'text-amber-700' : 'text-navy-900')}>{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  )
}

function FormCard({ d, canWrite, onSaved }: { d: Report; canWrite: boolean; onSaved: (r: Report) => void }) {
  const { run, busy, fields } = useAction()
  const [f, setF] = useState({
    report_date: d.form.report_date ?? '',
    decree_date: d.form.decree_date ?? '',
    decree_no: d.form.decree_no,
    topic_discussion_date: d.form.topic_discussion_date ?? '',
    inspection_rooms: d.form.inspection_rooms,
    talk_minutes: String(d.form.talk_minutes),
    course_code: d.form.course_code,
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function save() {
    const r = await run(
      'save',
      () => put<Report>('/final-report', { ...f, report_date: f.report_date || null, decree_date: f.decree_date || null, topic_discussion_date: f.topic_discussion_date || null, talk_minutes: Number(f.talk_minutes) }),
      'Тайлангийн мэдээлэл хадгалагдлаа.',
    )
    if (r) onSaved(r)
  }
  return (
    <Card>
      <CardHeader
        title="Тайлангийн мэдээлэл"
        description={d.prepared_by ? `Бэлтгэсэн: ${shortName(d.prepared_by.full_name)}` : undefined}
        actions={canWrite && <Button icon={<Save className="size-4" />} loading={busy === 'save'} onClick={save}>Хадгалах</Button>}
      />
      <CardBody className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Тайлангийн огноо" error={fields.report_date}>{(id) => <Input id={id} type="date" value={f.report_date} onChange={set('report_date')} disabled={!canWrite} />}</Field>
        <Field label="Тушаалын огноо" error={fields.decree_date}>{(id) => <Input id={id} type="date" value={f.decree_date} onChange={set('decree_date')} disabled={!canWrite} />}</Field>
        <Field label="Тушаалын дугаар" error={fields.decree_no}>{(id) => <Input id={id} placeholder="А/315" value={f.decree_no} onChange={set('decree_no')} maxLength={40} disabled={!canWrite} />}</Field>
        <Field label="Сэдвийн хэлэлцүүлэг" error={fields.topic_discussion_date}>{(id) => <Input id={id} type="date" value={f.topic_discussion_date} onChange={set('topic_discussion_date')} disabled={!canWrite} />}</Field>
        <Field label="Үзлэгийн ангиуд" error={fields.inspection_rooms}>{(id) => <Input id={id} placeholder="С703, С707" value={f.inspection_rooms} onChange={set('inspection_rooms')} maxLength={120} disabled={!canWrite} />}</Field>
        <Field label="Илтгэл (минут)" error={fields.talk_minutes}>{(id) => <Input id={id} type="number" min={1} max={120} value={f.talk_minutes} onChange={set('talk_minutes')} disabled={!canWrite} />}</Field>
        <Field label="Хичээлийн код" error={fields.course_code}>{(id) => <Input id={id} value={f.course_code} onChange={set('course_code')} maxLength={20} disabled={!canWrite} />}</Field>
      </CardBody>
    </Card>
  )
}

// ---------------------------------------------------------------- Цагийн тооцоо
interface EditRow { user_id: number; name: string; auto: Cells; values: Cells }

function WorkloadTab({ d, canWrite, onSaved }: { d: Report; canWrite: boolean; onSaved: (r: Report) => void }) {
  const { run, busy } = useAction()
  const initial = useMemo<EditRow[]>(() => d.workload.map((w) => ({ user_id: w.user_id, name: w.name, auto: w.auto, values: { ...w.cells } })), [d.workload])
  const [rows, setRows] = useState(initial)
  const users = useAsync(() => (canWrite ? get<{ users: User[] }>('/users?active=true') : Promise.resolve({ users: [] as User[] })), [canWrite])
  const [pick, setPick] = useState('')

  const edited = (r: EditRow, k: WorkloadKey) => r2(r.values[k]) !== r2(r.auto[k])
  const overrides = Object.fromEntries(
    rows.map((r) => [String(r.user_id), Object.fromEntries(WL.filter(([k]) => edited(r, k)).map(([k]) => [k, r2(r.values[k])]))]).filter(([, c]) => Object.keys(c as object).length),
  )
  const dirty = JSON.stringify(rows.map((r) => r.values)) !== JSON.stringify(initial.map((r) => r.values)) || rows.length !== initial.length
  const anyEdited = rows.some((r) => WL.some(([k]) => edited(r, k)))
  const total = (r: EditRow) => r2(WL.reduce((s, [k]) => s + (r.values[k] || 0), 0))
  const colSum = (k: WorkloadKey) => r2(rows.reduce((s, r) => s + (r.values[k] || 0), 0))

  function setCell(i: number, k: WorkloadKey, v: string) {
    const n = v.trim() === '' ? 0 : Number(v)
    if (Number.isNaN(n) || n < 0 || n > 100) return
    setRows(rows.map((r, j) => (j === i ? { ...r, values: { ...r.values, [k]: n } } : r)))
  }
  async function save() {
    const r = await run('save', () => put<Report>('/final-report/workload', { overrides }), 'Цагийн тооцоо хадгалагдлаа.')
    if (r) onSaved(r)
  }
  const candidates = (users.data?.users ?? []).filter((u) => u.role !== 'student' && u.role !== 'external' && !rows.some((r) => r.user_id === u.id))

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Цагийн тооцоо"
        description={canWrite ? 'Систем тооцоолсон. Нүдэн дээр дарж засна; зассан нүд тодорно.' : 'Нарийн бичиг бэлтгэнэ.'}
        actions={canWrite && (
          <div className="flex flex-wrap gap-2">
            {anyEdited && <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => setRows(rows.map((r) => ({ ...r, values: { ...r.auto } })))}>Автомат руу буцаах</Button>}
            <Button icon={<Save className="size-4" />} disabled={!dirty} loading={busy === 'save'} onClick={save}>Хадгалах</Button>
          </div>
        )}
      />
      {!rows.length ? <EmptyState title="Тооцох багш алга" description="Комисс, ментор багш, шүүмжлэгч оноогдсоны дараа автоматаар гарна." /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line bg-muted/60 text-xs text-slate-500">
                <th className="w-8 px-3 py-2.5 text-left font-medium">№</th>
                <th className="px-3 py-2.5 text-left font-medium">Багш</th>
                {WL.map(([k, l]) => <th key={k} className="px-1 py-2.5 text-center font-medium leading-tight">{l}</th>)}
                <th className="px-3 py-2.5 text-right font-semibold text-navy-900">Нийт</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.user_id} className="border-b border-line last:border-0">
                  <td className="px-3 py-1.5 text-slate-400 tabular">{i + 1}</td>
                  <td className="px-3 py-1.5 font-medium whitespace-nowrap">{r.name}</td>
                  {WL.map(([k, l]) => {
                    const on = edited(r, k)
                    return (
                      <td key={k} className="px-1 py-1 text-center">
                        {canWrite ? (
                          <input
                            aria-label={`${r.name}: ${l}`}
                            inputMode="decimal"
                            title={on ? `Автомат: ${show(r.auto[k]) || '0'}` : undefined}
                            className={cn(
                              'h-8 w-14 rounded-md border text-center tabular outline-none transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20',
                              on ? 'border-brand-300 bg-brand-50 font-semibold text-brand-700' : 'border-transparent bg-transparent hover:border-line',
                            )}
                            value={show(r.values[k])}
                            onChange={(e) => setCell(i, k, e.target.value.replace(',', '.'))}
                          />
                        ) : <span className={cn('tabular', on && 'font-semibold text-brand-700')}>{show(r.values[k])}</span>}
                      </td>
                    )
                  })}
                  <td className="px-3 py-1.5 text-right font-semibold tabular">{show(total(r)) || '0'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-line bg-muted/40 text-sm font-semibold">
                <td />
                <td className="px-3 py-2.5">Нийт</td>
                {WL.map(([k]) => <td key={k} className="px-1 py-2.5 text-center tabular text-slate-600">{show(colSum(k))}</td>)}
                <td className="px-3 py-2.5 text-right tabular text-navy-900">{show(r2(rows.reduce((s, r) => s + total(r), 0)))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <CardBody className="flex flex-wrap items-center justify-between gap-3 border-t border-line text-sm text-slate-500">
        <span>
          Боловсруулсан: <b className="font-medium text-slate-700">{d.prepared_by ? shortName(d.prepared_by.full_name) : '—'}</b>
          <span className="mx-2">·</span>
          Хянасан: <b className="font-medium text-slate-700">{d.reviewed_by ? shortName(d.reviewed_by.full_name) : '—'}</b>
        </span>
        {canWrite && (
          <span className="flex gap-2">
            <Select aria-label="Багш нэмэх" className="h-8 w-56" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Багш нэмэх…</option>
              {candidates.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </Select>
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} disabled={!pick} onClick={() => {
              const u = candidates.find((x) => x.id === Number(pick))
              if (u) setRows([...rows, { user_id: u.id, name: shortName(u.full_name), auto: { ...ZERO }, values: { ...ZERO } }])
              setPick('')
            }}>Нэмэх</Button>
          </span>
        )}
      </CardBody>
    </Card>
  )
}

// ---------------------------------------------------------------- Дүн
function GradesTab({ d }: { d: Report }) {
  const graded = d.grades.filter((g) => g.points != null)
  const letters = ['A', 'B', 'C', 'D', 'F'].map((l) => [l, graded.filter((g) => (g.letter ?? '').startsWith(l)).length] as const)
  const avg = graded.length ? r2(graded.reduce((s, g) => s + Number(g.points), 0) / graded.length) : null
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric label="Дүн гарсан" value={`${graded.length}/${d.grades.length}`} warn={graded.length < d.grades.length} />
        <Metric label="Дундаж оноо" value={avg ?? '—'} />
        <Metric label="Тархалт" value={<span className="text-lg">{letters.map(([l, c]) => `${l} ${c}`).join(' · ')}</span>} />
      </div>
      <Card className="overflow-hidden">
        <CardHeader title="Эцсийн дүн" description="Үзлэг, шүүмж, хамгаалалтын үнэлгээнээс автоматаар" />
        {!d.grades.length ? <EmptyState title="Дүн алга" /> : (
          <Table>
            <thead><tr><Th className="w-10">№</Th><Th>Код</Th><Th>Овог</Th><Th>Нэр</Th><Th className="text-right">Оноо</Th><Th className="text-right">Үнэлгээ</Th></tr></thead>
            <tbody>
              {d.grades.map((g, i) => (
                <tr key={g.code}>
                  <Td className="tabular text-slate-500">{i + 1}</Td><Td className="tabular">{g.code}</Td><Td>{g.last_name}</Td><Td className="font-medium">{g.first_name}</Td>
                  <Td className="text-right tabular">{g.points != null ? r2(Number(g.points)) : <span className="text-amber-700">дутуу</span>}</Td>
                  <Td className="text-right font-semibold">{g.letter ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- Рубрикийн шинжилгээ
type Scope = 'semester' | 'year' | '3y'
interface RubricRow { source: 'evaluation' | 'review'; stage: string; criterion: string; year: string; semester: number; avg_pct: number; n: number }
const pctTone = (v: number) => (v >= 80 ? 'text-emerald-700' : v < 60 ? 'text-red-700' : 'text-navy-900')

/** Шалгуур бүрээр (UX/UI, системийн шинжилгээ, тийм/үгүй шаардлага…) оюутнуудын авсан онооны дундаж хувь — сайн/сул тал. */
function RubricTab() {
  const [scope, setScope] = useState<Scope>('semester')
  const s = useAsync(() => get<{ rows: RubricRow[] }>(`/reports/rubric?scope=${scope}`), [scope])
  const { periods, items } = useMemo(() => {
    const rows = s.data?.rows ?? []
    const periods = [...new Set(rows.map((r) => `${r.year} · ${r.semester === 1 ? 'I' : 'II'}`))].sort()
    const map = new Map<string, { stage: string; criterion: string; by: Record<string, number>; sum: number; n: number }>()
    for (const r of rows) {
      const key = `${r.stage}|${r.criterion}`
      const it = map.get(key) ?? { stage: r.stage, criterion: r.criterion, by: {}, sum: 0, n: 0 }
      it.by[`${r.year} · ${r.semester === 1 ? 'I' : 'II'}`] = r.avg_pct
      it.sum += r.avg_pct * r.n
      it.n += r.n
      map.set(key, it)
    }
    const items = [...map.values()].map((x) => ({ ...x, avg: Math.round((x.sum / x.n) * 10) / 10 })).sort((a, b) => b.avg - a.avg)
    return { periods, items }
  }, [s.data])
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<Scope> label="Хугацаа" value={scope} onChange={setScope} items={[{ value: 'semester', label: 'Улирал' }, { value: 'year', label: 'Хичээлийн жил' }, { value: '3y', label: '3 жил' }]} />
        <p className="text-sm text-slate-500">Онооны дундаж хувь = авсан оноо / шалгуурын дээд оноо. Тийм/үгүй шалгуурт «тийм» гэсэн хувь.</p>
      </div>
      {s.loading && !s.data ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : !items.length ? (
        <EmptyState title="Үнэлгээний оноо алга" description="Илгээсэн үнэлгээ, шүүмж гарсны дараа энд шалгуур бүрээр нэгтгэгдэнэ." />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Шалгуур цөөн үед нэг шалгуур хоёр картад давхцахгүй: дээд хагас ба доод хагас */}
            <StrengthCard title="Сайн байгаа (дээд 5)" items={items.slice(0, Math.min(5, Math.ceil(items.length / 2)))} />
            <StrengthCard title="Сул байгаа (доод 5)" items={items.slice(Math.min(5, Math.ceil(items.length / 2))).slice(-5).reverse()} />
          </div>
          <Card className="overflow-hidden">
            <CardHeader title="Шалгуур бүрээр" description="Өндрөөс нам руу эрэмбэлсэн" />
            <Table>
              <thead><tr><Th>Үе шат</Th><Th>Шалгуур</Th>{periods.length > 1 && periods.map((p) => <Th key={p} className="text-right">{p}</Th>)}<Th className="text-right">Дундаж</Th><Th className="w-40" /><Th className="text-right">Тоо</Th></tr></thead>
              <tbody>
                {items.map((it) => (
                  <tr key={`${it.stage}|${it.criterion}`}>
                    <Td className="text-sm text-slate-500">{it.stage}</Td>
                    <Td className="font-medium">{it.criterion}</Td>
                    {periods.length > 1 && periods.map((p) => <Td key={p} className={cn('text-right tabular', it.by[p] != null && pctTone(it.by[p]))}>{it.by[p] != null ? `${it.by[p]}%` : '—'}</Td>)}
                    <Td className={cn('text-right font-semibold tabular', pctTone(it.avg))}>{it.avg}%</Td>
                    <Td><ProgressBar value={it.avg} max={100} tone={it.avg >= 80 ? 'green' : it.avg < 60 ? 'red' : 'navy'} /></Td>
                    <Td className="text-right tabular text-slate-500">{it.n}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </>
      )}
    </div>
  )
}

function StrengthCard({ title, items }: { title: string; items: { stage: string; criterion: string; avg: number }[] }) {
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody className="space-y-2">
        {items.map((it) => (
          <div key={`${it.stage}|${it.criterion}`} className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate" title={`${it.stage} · ${it.criterion}`}>{it.criterion}</span>
            <span className={cn('font-semibold tabular', pctTone(it.avg))}>{it.avg}%</span>
          </div>
        ))}
      </CardBody>
    </Card>
  )
}

interface TeacherStat { user_id: number; full_name: string; role: string; submitted: number; drafts: number; level: number | null; bias: number | null; stages: Record<number, number | null> }
const levelTone = (v: number) => (v >= 4 ? 'text-emerald-700' : v < 3 ? 'text-red-700' : 'text-navy-900')

/** Багш нарын үнэлгээний самбар: хэн хэдийг үнэлсэн, дунджаар ямар түвшин өгдөг, бусдаас хатуу/зөөлөн эсэх. */
function TeachersTab() {
  const s = useAsync(() => get<{ milestones: { id: number; name: string }[]; teachers: TeacherStat[] }>('/reports/teachers'))
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const { milestones, teachers } = s.data
  if (!teachers.length) return <EmptyState title="Үнэлгээ алга" description="Багш нар үнэлгээ өгсний дараа энд нэгтгэгдэнэ." />
  const submitted = teachers.reduce((a, t) => a + t.submitted, 0)
  const drafts = teachers.reduce((a, t) => a + t.drafts, 0)
  const rated = teachers.filter((t) => t.level != null)
  const avg = rated.length ? Math.round((rated.reduce((a, t) => a + t.level! * t.submitted, 0) / Math.max(1, rated.reduce((a, t) => a + t.submitted, 0))) * 100) / 100 : null
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Үнэлсэн багш" value={teachers.length} />
        <Metric label="Илгээсэн үнэлгээ" value={submitted} />
        <Metric label="Ноорог (илгээгээгүй)" value={drafts} warn={drafts > 0} />
        <Metric label="Дундаж түвшин" value={avg ?? '—'} sub="1–5, шалгуурын жингээр" />
      </div>
      <Card className="overflow-hidden">
        <CardHeader title="Багш бүрээр" description="Зөрүү = тухайн төслийг үнэлсэн бусад багшийн дундажаас хэр өндөр (+ зөөлөн) эсвэл нам (− хатуу) түвшин өгдөг. ±0.5-аас их бол тодруулна." />
        <Table>
          <thead>
            <tr>
              <Th>Багш</Th><Th className="text-right">Илгээсэн</Th><Th className="text-right">Ноорог</Th><Th className="text-right">Дундаж</Th><Th className="w-32" /><Th className="text-right">Зөрүү</Th>
              {milestones.map((m) => <Th key={m.id} className="text-right">{m.name}</Th>)}
            </tr>
          </thead>
          <tbody>
            {teachers.map((t) => (
              <tr key={t.user_id}>
                <Td className="font-medium">{t.full_name}{t.role === 'external' && <Badge tone="slate" className="ml-2">Гадны</Badge>}</Td>
                <Td className="text-right tabular">{t.submitted}</Td>
                <Td className={cn('text-right tabular', t.drafts > 0 && 'font-semibold text-amber-700')}>{t.drafts || '—'}</Td>
                <Td className={cn('text-right font-semibold tabular', t.level != null && levelTone(t.level))}>{t.level ?? '—'}</Td>
                <Td>{t.level != null && <ProgressBar value={t.level} max={5} tone={t.level >= 4 ? 'green' : t.level < 3 ? 'red' : 'navy'} />}</Td>
                <Td className={cn('text-right tabular', t.bias != null && Math.abs(t.bias) > 0.5 && 'font-semibold text-amber-700')}>{t.bias == null ? '—' : `${t.bias > 0 ? '+' : ''}${t.bias}`}</Td>
                {milestones.map((m) => <Td key={m.id} className="text-right tabular text-slate-600">{t.stages[m.id] ?? '—'}</Td>)}
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  )
}

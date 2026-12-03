'use client'

// Дүнгийн нэгтгэл (design.html pg-gradebook; logic.docx 4.12, 5.3, 5.4).
import Link from 'next/link'
import { useState } from 'react'
import { CheckCircle2, Download, FileSpreadsheet, RotateCcw, Search, ShieldCheck } from 'lucide-react'
import { RoleGate, useUser } from '@/components/auth'
import { Badge, Button, buttonClass, Dialog, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, ProgressBar, Select, Table, Tabs, Td, Textarea, Th } from '@/components/ui'
import { get, post, put } from '@/lib/api'
import type { EvaluatorTotal, GradeHistory, GradeRow, Gradebook, GradeStatus, Milestone } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { cn, formatDateTime, formatScore, shortName } from '@/lib/utils'

type Tab = 'summary' | 'stats' | 'criteria' | 'evaluators' | 'workload' | 'history'
const STEPS: { status: GradeStatus; label: string }[] = [
  { status: 'open', label: 'Үнэлгээ орж байна' },
  { status: 'checked', label: 'Нарийн бичиг тулгасан' },
  { status: 'approved', label: 'Эрхлэгч баталсан' },
]

export default function GradebookPage() {
  return (
    <RoleGate roles={['head', 'secretary']}>
      <GradebookView />
    </RoleGate>
  )
}

function GradebookView() {
  const g = useAsync(() => get<Gradebook>('/gradebook'))
  const [tab, setTab] = useState<Tab>('summary')
  const [q, setQ] = useState('')
  const [adjust, setAdjust] = useState<GradeRow | null>(null)

  if (g.loading) return <LoadingState />
  if (g.error || !g.data) return <ErrorState error={g.error} onRetry={g.reload} />
  const data = g.data
  const needle = q.trim().toLowerCase()
  const rows = data.rows.filter((r) => !needle || `${r.full_name} ${r.student_code} ${r.title}`.toLowerCase().includes(needle))

  return (
    <>
      <PageHeader
        title={`${data.year.name} оны дүн`}
        actions={
          <>
            <a href="/api/gradebook/export.csv" className={buttonClass('secondary')}><Download className="size-4" aria-hidden="true" />CSV</a>
            <a href="/api/gradebook/export.xlsx" className={buttonClass('success')}><FileSpreadsheet className="size-4" aria-hidden="true" />Excel (.xlsx) татах</a>
          </>
        }
      />
      <StepsCard data={data} onChange={g.setData} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onChange={setTab}
          label="Дүнгийн харагдац"
          items={[
            { value: 'summary', label: 'Нэгтгэл', count: data.rows.length },
            { value: 'stats', label: 'Статистик' },
            { value: 'criteria', label: 'Шалгуураар' },
            { value: 'evaluators', label: 'Үнэлэгч тус бүр' },
            { value: 'workload', label: 'Багшийн ачаалал' },
            { value: 'history', label: 'Өөрчлөлтийн түүх' },
          ]}
        />
        {(tab === 'summary' || tab === 'evaluators') && (
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-3 left-3 size-4 text-slate-400" aria-hidden="true" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Оюутан, сэдвээр хайх" aria-label="Хайх" className="h-10 pl-9" />
          </div>
        )}
      </div>
      {tab === 'summary' && <Summary data={data} rows={rows} onAdjust={setAdjust} />}
      {tab === 'stats' && <Stats data={data} />}
      {tab === 'criteria' && <Criteria milestones={data.milestones} />}
      {tab === 'evaluators' && <Evaluators needle={needle} />}
      {tab === 'workload' && <Workload />}
      {tab === 'history' && <History />}
      <AdjustDialog row={adjust} max={data.year.delta_max} onClose={() => setAdjust(null)} onSaved={g.setData} />
    </>
  )
}

function Section({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn('panel', className)}>{children}</section>
}

function StepsCard({ data, onChange }: { data: Gradebook; onChange: (g: Gradebook) => void }) {
  const user = useUser()
  const { run, busy, fields } = useAction()
  const [reopen, setReopen] = useState(false)
  const [reason, setReason] = useState('')
  const status = data.year.grade_status
  const current = STEPS.findIndex((s) => s.status === status)
  const approved = status === 'approved'

  async function step(path: 'check' | 'approve', msg: string) {
    const r = await run(path, () => post<Gradebook>(`/gradebook/${path}`), msg)
    if (r) onChange(r)
  }
  async function doReopen() {
    const r = await run('reopen', () => post<Gradebook>('/gradebook/reopen', { reason }), 'Дүн дахин нээгдлээ.')
    if (r) {
      setReopen(false)
      setReason('')
      onChange(r)
    }
  }

  return (
    <Section className="mb-6">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 p-5">
        <ol className="flex flex-1 flex-wrap items-center gap-2 text-[13px]" aria-label="Дүнгийн төлөв">
          {STEPS.map((s, i) => (
            <li key={s.status} className="flex items-center gap-2" aria-current={i === current ? 'step' : undefined}>
              <span className={cn('flex size-6 items-center justify-center rounded-full text-[11px] font-semibold', i <= current ? 'bg-brand-600 text-white' : 'bg-paper text-slate-400 ring-1 ring-line')}>
                {i < current ? <CheckCircle2 className="size-3.5" aria-hidden="true" /> : i + 1}
              </span>
              <span className={i <= current ? 'font-medium text-slate-900' : 'text-slate-400'}>{s.label}</span>
              {i < STEPS.length - 1 && <span className="mx-1 h-px w-6 bg-line" aria-hidden="true" />}
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          {user.role === 'secretary' && status === 'open' && (
            <Button size="sm" icon={<ShieldCheck className="size-4" />} loading={busy === 'check'} onClick={() => step('check', 'Дүн тулгагдлаа. Эрхлэгч батална.')}>Тулгаж шалгасан</Button>
          )}
          {user.role === 'head' && status === 'checked' && (
            <Button size="sm" variant="success" icon={<CheckCircle2 className="size-4" />} loading={busy === 'approve'} onClick={() => step('approve', 'Дүн батлагдлаа.')}>Батлах</Button>
          )}
          {user.role === 'head' && approved && (
            <Button size="sm" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setReopen(true)}>Дахин нээх</Button>
          )}
          {approved ? (
            <>
              <a href="/api/gradebook/registrar.xlsx" className={buttonClass('secondary', 'sm')}>Сургалтын албанд (.xlsx)</a>
              <a href="/api/gradebook/registrar.csv" className={buttonClass('secondary', 'sm')}>CSV</a>
            </>
          ) : (
            <>
              <Button size="sm" variant="secondary" disabled title="Дүнг эрхлэгч батласны дараа гаргана">Сургалтын албанд (.xlsx)</Button>
              <Button size="sm" variant="secondary" disabled title="Дүнг эрхлэгч батласны дараа гаргана">CSV</Button>
            </>
          )}
        </div>
        <p className="w-full text-xs text-slate-500">
          {status === 'open' && user.role === 'head' && 'Нарийн бичиг тулгаж шалгасны дараа батална. '}
          {status === 'checked' && 'Тулгасны дараа оноо өөрчлөгдвөл тулгалт автоматаар цуцлагдана; үе шатны жин, квор түгжээтэй. '}
          Сургалтын албаны файлыг дүн батлагдсаны дараа гаргана. Батлагдсан дүнд хамаарах үнэлгээ, шүүмж, тохируулга түгжигдэнэ.
        </p>
      </div>
      <Dialog
        open={reopen}
        onClose={() => setReopen(false)}
        title="Дүнг дахин нээх"
        description="Түгжээ тайлагдаж, үнэлгээ, шүүмж, тохируулга засагдах боломжтой болно. Дахин тулгаж, батлах шаардлагатай."
        footer={<Button loading={busy === 'reopen'} disabled={reason.trim().length < 3} onClick={doReopen}>Дахин нээх</Button>}
      >
        <Field label="Шалтгаан" required error={fields.reason} hint="Түүхэнд хадгалагдана.">
          {(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </Dialog>
    </Section>
  )
}

function Summary({ data, rows, onAdjust }: { data: Gradebook; rows: GradeRow[]; onAdjust: (r: GradeRow) => void }) {
  const user = useUser()
  const canAdjust = user.role === 'head' && data.year.delta_max > 0 && data.year.grade_status !== 'approved'
  if (!data.rows.length) return <Section><EmptyState title="Батлагдсан төсөл алга" description="Тэнхим сэдэв батласны дараа оюутнууд энд харагдана." /></Section>
  if (!rows.length) return <Section><EmptyState title="Олдсонгүй" description="Хайлтаа өөрчилж үзнэ үү." /></Section>
  return (
    <Section className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm [&_tbody_tr:hover]:bg-muted [&_tbody_tr:nth-child(odd)]:bg-paper">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-[280px] border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950">Оюутан / сэдэв</th>
              {data.milestones.map((m) => (
                <th key={m.id} className="border-b border-line bg-surface px-3 py-4 text-center text-sm font-bold whitespace-nowrap text-navy-950">
                  {m.name}
                  <span className="block text-[10px] font-normal text-slate-400">{formatScore(m.max_score)} оноо</span>
                </th>
              ))}
              <th className="border-b border-line bg-surface px-3 py-4 text-right text-sm font-bold text-navy-950">Нийт</th>
              <th className="min-w-[190px] border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950">Эцсийн дүн</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.student_id} className="group hover:bg-paper/60">
                <td className="sticky left-0 z-10 border-b border-line bg-surface px-3 py-4 align-middle group-hover:bg-paper">
                  <p className="text-[13px] font-semibold text-slate-900">
                    {shortName(r.full_name)}<span className="ml-1.5 text-xs font-normal text-slate-400">{r.student_code}</span>
                  </p>
                  <Link href={`/projects/${r.project_id}`} className="line-clamp-1 text-xs text-slate-500 hover:text-brand-700">{r.title}</Link>
                </td>
                {data.milestones.map((m) => {
                  const s = r.scores.find((x) => x.milestone_id === m.id)
                  const diverge = s?.spread_pct != null && s.spread_pct > data.year.divergence_pct
                  return (
                    <td key={m.id} className="border-b border-line px-3 py-4 text-center align-middle">
                      {s?.points == null ? (
                        <span className="inline-flex min-w-12 items-center justify-center rounded-lg px-2 py-1 text-[13px] font-semibold text-slate-300 tabular">—</span>
                      ) : (
                        <>
                          <span
                            className={cn('inline-flex min-w-12 items-center justify-center gap-1 rounded-lg px-2 py-1 text-[13px] font-semibold tabular', diverge ? 'bg-red-50 text-red-700' : 'bg-brand-50 text-brand-700')}
                            title={diverge ? `Үнэлэгчдийн зөрүү ${formatScore(s.spread_pct)}% > δ ${data.year.divergence_pct}%` : undefined}
                          >
                            {formatScore(s.points)}
                          </span>
                          <span className={cn('block text-[10px]', s.evaluator_count < s.quorum ? 'text-accent-600' : 'text-slate-400')}>
                            {s.evaluator_count} багш{s.evaluator_count < s.quorum && ` / квор ${s.quorum}`}
                          </span>
                        </>
                      )}
                    </td>
                  )
                })}
                <td className="border-b border-line px-3 py-4 text-right align-middle">
                  <span className="text-base font-semibold text-navy-900 tabular">{formatScore(r.total_points)}</span>
                  {r.missing_count > 0 && <span className="block text-[10px] text-slate-400">{r.missing_count} үе шат дутуу</span>}
                </td>
                <td className="border-b border-line px-3 py-4 align-middle">
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    {r.postponed ? (
                      <Badge tone="red" dot>Хойшилсон</Badge>
                    ) : r.final_points === null ? (
                      <span className="text-xs text-slate-400">Дутуу үе шаттай</span>
                    ) : (
                      <>
                        <span className="text-base font-bold text-navy-900 tabular">{r.final_points}</span>
                        <Badge tone="blue">{r.letter}</Badge>
                      </>
                    )}
                    {r.delta !== 0 && <span className="text-xs text-slate-500" title={r.delta_reason ?? undefined}>Δ {r.delta > 0 ? '+' : ''}{formatScore(r.delta)}</span>}
                    {canAdjust && <Button size="sm" variant="ghost" onClick={() => onAdjust(r)}>Δ</Button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function Stats({ data }: { data: Gradebook }) {
  const finals = data.rows.map((r) => r.final_points).filter((v): v is number => v !== null)
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  const letters = new Map<string, number>()
  for (const r of data.rows) if (r.letter) letters.set(r.letter, (letters.get(r.letter) ?? 0) + 1)
  const maxLetter = Math.max(1, ...letters.values())
  const cards = [
    ['Оюутан', data.rows.length],
    ['Эцсийн дүнтэй', finals.length],
    ['Хойшилсон', data.rows.filter((r) => r.postponed).length],
    ['Дундаж эцсийн оноо', avg(finals) === null ? '—' : formatScore(avg(finals))],
  ] as const
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(([label, value]) => (
          <Section key={label} className="p-5">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-navy-900 tabular">{value}</p>
          </Section>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section className="p-5">
          <h2 className="mb-3 font-bold text-heading">Үсгэн дүнгийн тархалт</h2>
          {letters.size === 0 ? (
            <p className="text-sm text-slate-500">Эцсийн дүн гараагүй байна.</p>
          ) : (
            <ul className="space-y-2">
              {[...letters.entries()].map(([l, n]) => (
                <li key={l} className="flex items-center gap-3 text-sm">
                  <span className="w-8 font-semibold">{l}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-900/[0.06]"><span className="block h-full rounded-full bg-brand-600" style={{ width: `${(n / maxLetter) * 100}%` }} /></span>
                  <span className="w-6 text-right tabular">{n}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section className="p-5">
          <h2 className="mb-3 font-bold text-heading">Үе шатны дундаж оноо</h2>
          <ul className="space-y-2">
            {data.milestones.map((m) => {
              const a = avg(data.rows.map((r) => r.scores.find((s) => s.milestone_id === m.id)?.points).filter((v): v is number => v != null))
              return (
                <li key={m.id} className="flex items-center gap-3 text-sm">
                  <span className="w-44 truncate">{m.name}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-900/[0.06]"><span className="block h-full rounded-full bg-brand-600" style={{ width: `${a === null ? 0 : (a / m.max_score) * 100}%` }} /></span>
                  <span className="w-20 text-right tabular">{a === null ? '—' : `${formatScore(a)} / ${formatScore(m.max_score)}`}</span>
                </li>
              )
            })}
          </ul>
        </Section>
      </div>
    </div>
  )
}

function Evaluators({ needle }: { needle: string }) {
  const s = useAsync(() => get<{ evaluations: EvaluatorTotal[] }>('/gradebook/detail'))
  if (s.loading) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const list = s.data.evaluations.filter((e) => !needle || `${e.title} ${e.evaluator_name}`.toLowerCase().includes(needle))
  if (!list.length) return <Section><EmptyState title="Илгээсэн үнэлгээ алга" /></Section>
  return (
    <Section className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm [&_tbody_tr:hover]:bg-muted [&_tbody_tr:nth-child(odd)]:bg-paper">
          <thead>
            <tr>
              {['Сэдэв', 'Үе шат', 'Үнэлэгч', 'Нийт', 'Хувь'].map((h, i) => (
                <th key={h} className={cn('border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950', i >= 3 && 'text-right')}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((e, i) => (
              <tr key={i}>
                <td className="max-w-[360px] border-b border-line px-3 py-3"><Link href={`/projects/${e.project_id}`} className="line-clamp-1 text-slate-900 hover:text-brand-700">{e.title}</Link></td>
                <td className="border-b border-line px-3 py-3 text-slate-700">{e.milestone_name}</td>
                <td className="border-b border-line px-3 py-3 text-slate-700">{e.evaluator_name}</td>
                <td className="border-b border-line px-3 py-3 text-right tabular">{formatScore(e.total)} / {formatScore(e.max_total)}</td>
                <td className="border-b border-line px-3 py-3 text-right font-semibold tabular">{formatScore(e.percent)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

const EVENT_LABEL = { checked: 'Тулгаж шалгасан', approved: 'Баталсан', reopened: 'Дахин нээсэн' } as const
const TABLE_LABEL: Record<string, string> = { evaluation_scores: 'Шалгуурын оноо', evaluations: 'Үнэлгээ', reviews: 'Шүүмж', grade_adjustments: 'Δ тохируулга' }

/** audit_log-ийн мөрийг нэг өгүүлбэр болгоно. */
function describe(c: GradeHistory['changes'][number]): string {
  const o = c.old_data ?? {}
  const n = c.new_data ?? {}
  switch (c.table_name) {
    case 'evaluation_scores':
      return c.action === 'UPDATE' ? `${o.score} → ${n.score}` : c.action === 'INSERT' ? `${n.score} оноо` : 'устгасан'
    case 'evaluations':
    case 'reviews':
      if (c.action === 'UPDATE' && o.status !== n.status) return n.status === 'submitted' ? 'илгээсэн' : 'засварт нээсэн'
      if (c.table_name === 'reviews' && o.score_percent !== n.score_percent) return `${o.score_percent ?? '—'}% → ${n.score_percent ?? '—'}%`
      return c.action === 'INSERT' ? 'үүсгэсэн' : c.action === 'DELETE' ? 'устгасан' : 'зассан'
    case 'grade_adjustments':
      return c.action === 'DELETE' ? `Δ ${o.delta} арилгасан` : `Δ ${n.delta} · ${n.reason}`
    default:
      return c.action
  }
}

function History() {
  const s = useAsync(() => get<GradeHistory>('/gradebook/history'))
  if (s.loading) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <Section className="p-5">
        <h2 className="mb-3 font-bold text-heading">Дүнгийн алхмууд</h2>
        {s.data.events.length === 0 ? (
          <p className="text-sm text-slate-500">Алхам хийгдээгүй.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {s.data.events.map((e) => (
              <li key={e.id}>
                <p className="font-semibold text-navy-900">{EVENT_LABEL[e.action]}</p>
                <p className="text-xs text-slate-500">{e.actor_name ?? '—'} · {formatDateTime(e.created_at)}</p>
                {e.reason && <p className="mt-0.5 text-slate-700">{e.reason}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section className="overflow-hidden">
        {s.data.changes.length === 0 ? (
          <EmptyState title="Өөрчлөлт алга" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm [&_tbody_tr:nth-child(odd)]:bg-paper">
              <thead>
                <tr>
                  {['Хэзээ', 'Хэн', 'Юу', 'Өөрчлөлт'].map((h) => <th key={h} className="border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {s.data.changes.map((c) => (
                  <tr key={c.id}>
                    <td className="border-b border-line px-3 py-3 whitespace-nowrap text-slate-500 tabular">{formatDateTime(c.created_at)}</td>
                    <td className="border-b border-line px-3 py-3">{c.actor_name ?? 'Систем'}</td>
                    <td className="border-b border-line px-3 py-3">{TABLE_LABEL[c.table_name] ?? c.table_name}</td>
                    <td className="border-b border-line px-3 py-3 text-slate-700">{describe(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  )
}

function AdjustDialog({ row, max, onClose, onSaved }: { row: GradeRow | null; max: number; onClose: () => void; onSaved: (g: Gradebook) => void }) {
  const { run, busy, fields } = useAction()
  const [delta, setDelta] = useState('')
  const [reason, setReason] = useState('')
  const [forId, setForId] = useState<number | null>(null)
  if (row && forId !== row.student_id) {
    // Шинэ оюутан нээгдэхэд одоогийн утгаар эхлүүлнэ
    setForId(row.student_id)
    setDelta(row.delta ? String(row.delta) : '')
    setReason(row.delta_reason ?? '')
  }
  async function save() {
    if (!row) return
    const r = await run('adjust', () => put<Gradebook>('/gradebook/adjustments', { student_id: row.student_id, delta: Number(delta || 0), reason }), 'Тохируулга хадгалагдлаа.')
    if (r) {
      setForId(null)
      onSaved(r)
      onClose()
    }
  }
  return (
    <Dialog
      open={row !== null}
      onClose={() => {
        setForId(null)
        onClose()
      }}
      title={`Δ тохируулга · ${row?.full_name ?? ''}`}
      description={`Эцсийн оноо = round(Нийт + Δ). |Δ| ≤ ${max}, 0.5-ын алхамтай. 0 бол тохируулгыг арилгана.`}
      footer={<Button loading={busy === 'adjust'} onClick={save}>Хадгалах</Button>}
    >
      <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
        <Field label="Δ" error={fields.delta}>{(id) => <Input id={id} type="number" step={0.5} min={-max} max={max} value={delta} onChange={(e) => setDelta(e.target.value)} />}</Field>
        <Field label="Шалтгаан" required={Number(delta) !== 0} error={fields.reason}>{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </div>
    </Dialog>
  )
}

interface CriteriaData {
  criteria: { id: number; milestone_id: number; thesis_type: string; name: string; max_score: number }[]
  rows: { project_id: number; title: string; members: string; thesis_type: string; scores: Record<string, number> }[]
  averages: { criterion_id: number; count: number; avg: number | null; pct: number | null }[]
}

/** #10: үзлэг бүрийн шалгуурын дундаж — аль шалгуур сул байгааг харуулна. */
function Criteria({ milestones }: { milestones: Gradebook['milestones'] }) {
  const list = milestones.filter((m) => m.code !== 'review')
  const [mid, setMid] = useState(list[0]?.id ?? 0)
  const s = useAsync(() => get<CriteriaData>(`/gradebook/criteria?milestone_id=${mid}`), [mid])
  return (
    <Section className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <h2 className="text-base font-bold text-heading">Шалгуураар задлах</h2>
        <Select aria-label="Үзлэг" className="h-8 w-56" value={mid} onChange={(e) => setMid(Number(e.target.value))}>
          {list.map((m: Pick<Milestone, 'id' | 'name'>) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </Select>
      </div>
      {s.loading ? <LoadingState /> : s.error || !s.data ? <ErrorState error={s.error} onRetry={s.reload} /> : !s.data.criteria.length ? <EmptyState title="Шалгуур тохируулаагүй" /> : (
        <>
          <div className="grid gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
            {s.data.criteria.map((c) => {
              const a = s.data!.averages.find((x) => x.criterion_id === c.id)
              return (
                <div key={c.id} className="rounded-lg border border-line bg-surface px-4 py-3">
                  <p className="line-clamp-2 text-sm font-semibold text-heading">{c.name}</p>
                  <p className="mt-1 text-xs text-slate-500">{a?.count ?? 0} төсөл · дундаж {a?.avg != null ? `${formatScore(a.avg)}/${formatScore(c.max_score)}` : '—'}</p>
                  <ProgressBar className="mt-2" value={a?.pct ?? 0} max={100} tone={a?.pct != null && a.pct < 60 ? 'red' : 'navy'} />
                </div>
              )
            })}
          </div>
          <Table>
            <thead><tr><Th>Төсөл</Th>{s.data.criteria.map((c) => <Th key={c.id} className="text-right text-xs">{c.name}<span className="block font-normal text-slate-500">/{formatScore(c.max_score)}</span></Th>)}</tr></thead>
            <tbody>
              {s.data.rows.map((r) => (
                <tr key={r.project_id}>
                  <Td><p className="font-medium text-navy-900">{r.members}</p><p className="line-clamp-1 text-xs text-slate-500">{r.title}</p></Td>
                  {s.data!.criteria.map((c) => <Td key={c.id} className="text-right tabular">{c.thesis_type !== r.thesis_type ? '' : r.scores[c.id] != null ? formatScore(r.scores[c.id]) : '—'}</Td>)}
                </tr>
              ))}
            </tbody>
          </Table>
        </>
      )}
    </Section>
  )
}

interface Teacher {
  user_id: number
  full_name: string
  role: string
  advised: number
  evaluations_due: number
  evaluations_done: number
  reviews: number
  reviews_done: number
  committees: number
}

/** #10: багш бүрийн удирдсан төсөл, үнэлгээ, шүүмж, комисс. */
function Workload() {
  const s = useAsync(() => get<{ teachers: Teacher[] }>('/gradebook/workload'))
  if (s.loading) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  if (!s.data.teachers.length) return <Section><EmptyState title="Ачаалал бүртгэгдээгүй" /></Section>
  return (
    <Section className="overflow-hidden">
      <Table>
        <thead><tr><Th>Багш</Th><Th className="text-right">Удирдсан төсөл</Th><Th>Үнэлгээ</Th><Th className="text-right">Шүүмж</Th><Th className="text-right">Комисс</Th></tr></thead>
        <tbody>
          {s.data.teachers.map((t) => (
            <tr key={t.user_id}>
              <Td className="font-medium text-navy-900">{t.full_name}</Td>
              <Td className="text-right tabular">{t.advised}</Td>
              <Td>
                <p className="text-sm tabular">{t.evaluations_done}/{t.evaluations_due}</p>
                <ProgressBar className="mt-1 max-w-[180px]" value={t.evaluations_done} max={t.evaluations_due} tone={t.evaluations_due && t.evaluations_done >= t.evaluations_due ? 'green' : 'navy'} />
              </Td>
              <Td className="text-right tabular">{t.reviews_done}/{t.reviews}</Td>
              <Td className="text-right tabular">{t.committees}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Section>
  )
}

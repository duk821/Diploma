'use client'

// Эрхлэгчийн нүүр самбар: хамрагдалт (бүртгүүлсэн → сэдэв сонгосон → батлагдсан, цуцалсан), сонгосон чиглэл,
// гүйцэтгэл (үе шат, дүн, шалгуур) — олон төрлийн график. Нэг цуваа тул нэг өнгө (brand), утга шууд бичигдэнэ.
import { Card, CardBody, CardHeader, ErrorState, LoadingState } from '@/components/ui'
import { get } from '@/lib/api'
import { useAsync } from '@/lib/useAsync'

interface Overview {
  types: { name: string; n: number }[]
  interests: { name: string; n: number }[]
  stages: { name: string; pct: number | null; n: number }[]
  letters: { letter: string; n: number }[]
  funnel: { registered: number; selected: number; approved: number; cancelled: number }
}
interface RubricRow { stage: string; criterion: string; avg_pct: number; n: number }

const LETTER_ORDER = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F']

/** Хэвтээ bar график (нэг цуваа, нэг өнгө): нэр, bar, утга шууд бичигдэнэ; hover-т дэлгэрэнгүй. */
function Bars({ rows, max, unit = '', empty }: { rows: { label: string; value: number; hint?: string }[]; max?: number; unit?: string; empty: string }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>
  const top = max ?? Math.max(...rows.map((r) => r.value), 1)
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,10rem)_1fr_3.5rem] items-center gap-3 text-sm" title={r.hint ?? `${r.label}: ${r.value}${unit}`}>
          <span className="truncate text-slate-700">{r.label}</span>
          <span className="h-2.5 rounded-full bg-muted">
            <span className="block h-full rounded-full bg-brand-600 transition-[width]" style={{ width: r.value > 0 ? `${Math.max(2, (r.value / top) * 100)}%` : 0 }} />
          </span>
          <span className="text-right font-semibold tabular text-heading">{r.value}{unit}</span>
        </li>
      ))}
    </ul>
  )
}

/** Босоо баганан график: доод суурьтай, утга баганын дээр; hover-т дэлгэрэнгүй. */
function Columns({ rows, max, unit = '', empty }: { rows: { label: string; value: number; hint?: string }[]; max?: number; unit?: string; empty: string }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>
  const top = max ?? Math.max(...rows.map((r) => r.value), 1)
  return (
    <div className="flex h-48 items-end gap-2 border-b border-line pt-6" role="list">
      {rows.map((r) => (
        <div key={r.label} role="listitem" className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={r.hint ?? `${r.label}: ${r.value}${unit}`}>
          <span className="mb-1 text-xs font-semibold text-heading tabular">{r.value}{unit}</span>
          <span className="w-full max-w-12 rounded-t bg-brand-600 transition-[height] group-hover:bg-brand-700" style={{ height: `${r.value > 0 ? Math.max(2, (r.value / top) * 100) : 0}%` }} />
          <span className="mt-1.5 w-full truncate text-center text-[11px] text-slate-600">{r.label}</span>
        </div>
      ))}
    </div>
  )
}

/** Бөөрөнхий хувь (нэг утга + үлдэгдэл саарал). */
function Donut({ pct, label, sub }: { pct: number; label: string; sub: string }) {
  const c = 2 * Math.PI * 42
  return (
    <div className="flex items-center gap-5">
      <div className="relative size-32 shrink-0">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90" role="img" aria-label={`${label}: ${pct}%`}>
          <circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" className="stroke-muted" />
          {pct > 0 && <circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" strokeLinecap="round" className="stroke-brand-600" strokeDasharray={`${(pct / 100) * c} ${c}`} />}
        </svg>
        <span className="absolute inset-0 grid place-items-center text-xl font-bold text-heading tabular" aria-hidden="true">{pct}%</span>
      </div>
      <div>
        <p className="font-semibold text-heading">{label}</p>
        <p className="mt-1 text-sm text-slate-500">{sub}</p>
      </div>
    </div>
  )
}

function Kpi({ label, value, hint, tone }: { label: string; value: number; hint: string; tone?: 'red' }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-card" title={hint}>
      <p className="text-sm font-semibold text-heading">{label}</p>
      <p className={tone === 'red' && value > 0 ? 'mt-3 text-[28px] leading-none font-semibold text-red-600 tabular' : 'mt-3 text-[28px] leading-none font-semibold text-navy-900 tabular'}>{value}</p>
      <p className="mt-2 text-xs text-slate-500">{hint}</p>
    </div>
  )
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody>{children}</CardBody>
    </Card>
  )
}

export function HeadDashboard() {
  const o = useAsync(() => get<Overview>('/reports/overview'))
  const r = useAsync(() => get<{ rows: RubricRow[] }>('/reports/rubric?scope=semester'))
  if (o.loading && !o.data) return <LoadingState />
  if (o.error || !o.data) return <ErrorState error={o.error} onRetry={o.reload} />
  const d = o.data
  const criteria = [...(r.data?.rows ?? [])].sort((a, b) => b.avg_pct - a.avg_pct)
  const half = Math.min(5, Math.ceil(criteria.length / 2))
  const crit = (x: RubricRow) => ({ label: x.criterion, value: x.avg_pct, hint: `${x.stage} · ${x.criterion}: ${x.avg_pct}% (${x.n} үнэлгээ)` })
  const letters = LETTER_ORDER.map((l) => ({ label: l, value: d.letters.find((x) => x.letter === l)?.n ?? 0 })).filter((x) => x.value > 0)
  const f = d.funnel
  const pctOf = (n: number) => (f.registered > 0 ? Math.round((n / f.registered) * 100) : 0)

  return (
    <div className="space-y-6">
      {/* Хамрагдалт */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Бүртгүүлсэн" value={f.registered} hint="Энэ улиралд төгсөлтөд бүртгүүлсэн оюутан" />
        <Kpi label="Сэдэв сонгосон" value={f.selected} hint="Хүсэлт илгээсэн эсвэл батлагдсан" />
        <Kpi label="Хамрагдаж буй" value={f.approved} hint="Сэдэв нь батлагдсан оюутан" />
        <Kpi label="Цуцалсан" value={f.cancelled} hint="Батлагдсаны дараа цуцлагдсан баг" tone="red" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Section title="Хамрагдалтын шат" description="Бүртгүүлсэн оюутнаас хэд нь дараагийн шатанд хүрсэн">
          <Bars
            rows={[
              { label: 'Бүртгүүлсэн', value: f.registered },
              { label: 'Сэдэв сонгосон', value: f.selected, hint: `Сэдэв сонгосон: ${f.selected} (${pctOf(f.selected)}%)` },
              { label: 'Хамрагдаж буй', value: f.approved, hint: `Хамрагдаж буй: ${f.approved} (${pctOf(f.approved)}%)` },
              { label: 'Сэдэвгүй', value: Math.max(0, f.registered - f.selected), hint: 'Бүртгүүлсэн ч сэдэв сонгоогүй' },
            ]}
            empty="Бүртгэл алга."
          />
        </Section>
        <Section title="Хамрагдалт">
          <Donut pct={pctOf(f.approved)} label="Батлагдсан сэдэвтэй" sub={`${f.registered} бүртгүүлснээс ${f.approved} нь хамрагдаж байна`} />
        </Section>
      </div>

      {/* Оюутнууд юуг сайн / сул хийж байна */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Оюутнууд сайн хийж байгаа" description="Шалгуурын дундаж гүйцэтгэл, дээд 5 (энэ улирал)">
          {r.error ? <ErrorState error={r.error} onRetry={r.reload} /> : <Bars rows={criteria.slice(0, half).map(crit)} max={100} unit="%" empty="Үнэлгээ хараахан алга." />}
        </Section>
        <Section title="Анхаарах шаардлагатай" description="Шалгуурын дундаж гүйцэтгэл, доод 5">
          {r.error ? null : <Bars rows={criteria.slice(half).slice(-5).reverse().map(crit)} max={100} unit="%" empty="Үнэлгээ хараахан алга." />}
        </Section>
      </div>

      {/* Сонирхол, чиглэл */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Сонгосон чиглэл" description="Дипломын төрлөөр (хүсэлт гаргасан ба батлагдсан төсөл)">
          <Bars rows={d.types.map((t) => ({ label: t.name, value: t.n }))} empty="Төсөл алга." />
        </Section>
        <Section title="Оюутны сонирхол" description="Бүртгэлийн «Сонирхол» талбараас хамгийн олон давтагдсан">
          <Bars rows={d.interests.map((t) => ({ label: t.name, value: t.n, hint: `${t.name}: ${t.n} оюутан` }))} empty="Бүртгэлд сонирхол бичээгүй байна." />
        </Section>
      </div>

      {/* Онооны нэгтгэл */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Үе шат бүрийн гүйцэтгэл" description="Батлагдсан төслүүдийн дундаж оноо, дээд онооны хувиар">
          <Columns
            rows={d.stages.filter((s) => s.pct != null).map((s) => ({ label: s.name, value: s.pct!, hint: `${s.name}: ${s.pct}% (${s.n} төсөл)` }))}
            max={100}
            unit="%"
            empty="Оноо хараахан гараагүй."
          />
        </Section>
        <Section title="Дүнгийн тархалт" description="Эцсийн үсгэн дүн (бүх үе шат дууссан оюутнууд)">
          <Columns rows={letters} empty="Эцсийн дүн хараахан гараагүй." />
        </Section>
      </div>
    </div>
  )
}


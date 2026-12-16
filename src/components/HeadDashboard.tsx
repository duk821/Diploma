'use client'

// Эрхлэгчийн нүүр самбар: оюутнууд юуг сайн/сул хийж байна, ямар чиглэл сонирхож байна, онооны нэгтгэл,
// нарийн бичгийн ажил, багш нарын гүйцэтгэл — нэг дор (хүснэгт ба график).
import { Card, CardBody, CardHeader, ErrorState, LoadingState } from '@/components/ui'
import { get } from '@/lib/api'
import { useAsync } from '@/lib/useAsync'
import { SecretaryOversight } from './SecretaryOversight'
import { TeacherStats } from './TeacherStats'

interface Overview {
  types: { name: string; n: number }[]
  interests: { name: string; n: number }[]
  stages: { name: string; pct: number | null; n: number }[]
  letters: { letter: string; n: number }[]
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

  return (
    <div className="mt-8 space-y-6">
      <h2 className="text-lg font-bold text-heading">Тэнхимийн самбар</h2>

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
          <Bars
            rows={d.stages.filter((s) => s.pct != null).map((s) => ({ label: s.name, value: s.pct!, hint: `${s.name}: ${s.pct}% (${s.n} төсөл)` }))}
            max={100}
            unit="%"
            empty="Оноо хараахан гараагүй."
          />
        </Section>
        <Section title="Дүнгийн тархалт" description="Эцсийн үсгэн дүн (бүх үе шат дууссан оюутнууд)">
          <Bars rows={letters} empty="Эцсийн дүн хараахан гараагүй." />
        </Section>
      </div>

      <section className="space-y-3">
        <h3 className="text-base font-bold text-heading">Нарийн бичгийн ажил</h3>
        <SecretaryOversight activityLimit={8} />
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-bold text-heading">Багш нарын гүйцэтгэл</h3>
        <TeacherStats />
      </section>
    </div>
  )
}


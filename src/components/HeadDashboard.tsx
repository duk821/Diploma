'use client'

// Эрхлэгчийн нүүр самбар (reports dashboard загвар): хамрагдалтын тоо + үе шатын гүйцэтгэлийн шугаман график,
// оюутнууд төлөвөөр, СҮД-ийн шалгуурын хүснэгт, чиглэл / сонирхол / дүнгийн тархалт.
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { AreaChart, Bars, Columns, CriteriaTable, DataCard as Section, MetricRow, StatusList } from '@/components/DashboardCards'
import { ErrorState, LoadingState } from '@/components/ui'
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

export function HeadDashboard() {
  const o = useAsync(() => get<Overview>('/reports/overview'))
  const r = useAsync(() => get<{ rows: RubricRow[] }>('/reports/rubric?scope=semester'))
  if (o.loading && !o.data) return <LoadingState />
  if (o.error || !o.data) return <ErrorState error={o.error} onRetry={o.reload} />
  const d = o.data
  const criteria = [...(r.data?.rows ?? [])].map((x) => ({ stage: x.stage, criterion: x.criterion, avg: x.avg_pct, n: x.n })).sort((a, b) => b.avg - a.avg)
  const letters = LETTER_ORDER.map((l) => ({ label: l, value: d.letters.find((x) => x.letter === l)?.n ?? 0 })).filter((x) => x.value > 0)
  const f = d.funnel
  const pctOf = (n: number) => (f.registered > 0 ? Math.round((n / f.registered) * 100) : 0)
  const pending = Math.max(0, f.selected - f.approved)
  const none = Math.max(0, f.registered - f.selected)
  const stages = d.stages.filter((s) => s.pct != null).map((s) => ({ label: s.name, value: s.pct!, hint: `${s.name} · ${s.n} төсөл` }))

  return (
    <div className="space-y-5">
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <Section className="lg:col-span-7 xl:col-span-8" title="Хамрагдалт ба гүйцэтгэл" description="Энэ улирлын оюутнууд, үе шат бүрийн дундаж оноо (дээд онооны %)">
          <MetricRow
            items={[
              { label: 'Бүртгүүлсэн', value: f.registered, dot: 'bg-slate-400', hint: 'Төгсөлтөд бүртгүүлсэн оюутан' },
              { label: 'Сэдэв сонгосон', value: f.selected, dot: 'bg-brand-600', hint: `Хүсэлттэй эсвэл батлагдсан · ${pctOf(f.selected)}%` },
              { label: 'Хамрагдаж буй', value: f.approved, dot: 'bg-emerald-600', hint: `Сэдэв нь батлагдсан · ${pctOf(f.approved)}%` },
              { label: 'Сэдэвгүй', value: none, dot: 'bg-amber-500', hint: 'Бүртгүүлсэн ч сэдэв сонгоогүй' },
              { label: 'Цуцалсан', value: f.cancelled, dot: 'bg-red-600', hint: 'Батлагдсаны дараа цуцлагдсан баг' },
            ]}
          />
          <div className="pt-5">
            <AreaChart points={stages} empty="Үе шатын оноо хараахан гараагүй." />
          </div>
        </Section>
        <Section className="lg:col-span-5 xl:col-span-4" title="Оюутнууд төлөвөөр">
          <StatusList
            items={[
              { label: 'Хамрагдаж буй', note: `${pctOf(f.approved)}%`, value: f.approved, tone: 'green' },
              { label: 'Хүсэлт хүлээгдэж буй', value: pending, tone: 'brand' },
              { label: 'Сэдэв сонгоогүй', value: none, tone: 'amber' },
              { label: 'Цуцалсан', value: f.cancelled, tone: 'red' },
            ]}
            footer={`Нийт бүртгүүлсэн: ${f.registered} оюутан`}
          />
        </Section>
      </div>

      <Section
        title={<span className="flex items-center gap-2">СҮД — шалгуурын гүйцэтгэл <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-slate-500 tabular">{criteria.length} шалгуур</span></span>}
        description="Энэ улирлын илгээсэн үнэлгээ, шүүмжээр. Өндрөөс нам руу."
        action={<Link href="/final-report?tab=rubric" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-600 hover:underline">Дэлгэрэнгүй <ArrowUpRight className="size-3.5" aria-hidden /></Link>}
      >
        {r.error ? <ErrorState error={r.error} onRetry={r.reload} /> : !criteria.length ? <p className="py-6 text-center text-sm text-slate-500">Үнэлгээ хараахан алга.</p> : <CriteriaTable items={criteria} />}
      </Section>

      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Сонгосон чиглэл" description="Дипломын төрлөөр (хүсэлттэй ба батлагдсан)">
          <Bars rows={d.types.map((t) => ({ label: t.name, value: t.n }))} empty="Төсөл алга." />
        </Section>
        <Section title="Оюутны сонирхол" description="Бүртгэлийн «Сонирхол» талбараас">
          <Bars rows={d.interests.map((t) => ({ label: t.name, value: t.n, hint: `${t.name}: ${t.n} оюутан` }))} empty="Бүртгэлд сонирхол бичээгүй байна." />
        </Section>
        <Section title="Дүнгийн тархалт" description="Эцсийн үсгэн дүн">
          <Columns rows={letters} empty="Эцсийн дүн хараахан гараагүй." />
        </Section>
      </div>
    </div>
  )
}

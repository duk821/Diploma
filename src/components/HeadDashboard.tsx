'use client'

// Эрхлэгчийн нүүр самбар: хамрагдалт (бүртгүүлсэн → сэдэв сонгосон → батлагдсан, цуцалсан), сонгосон чиглэл,
// гүйцэтгэл (үе шат, дүн, шалгуур) — олон төрлийн график. Нэг цуваа тул нэг өнгө (brand), утга шууд бичигдэнэ.
import { CheckCircle2, ClipboardList, UserMinus, Users } from 'lucide-react'
import { Bars, Columns, DataCard as Section, Ring, StatCard } from '@/components/DashboardCards'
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
        <StatCard label="Бүртгүүлсэн" value={f.registered} hint="Энэ улиралд төгсөлтөд бүртгүүлсэн оюутан" icon={Users} />
        <StatCard label="Сэдэв сонгосон" value={f.selected} hint={`Хүсэлттэй эсвэл батлагдсан · ${pctOf(f.selected)}%`} icon={ClipboardList} tone="navy" />
        <StatCard label="Хамрагдаж буй" value={f.approved} hint={`Сэдэв нь батлагдсан · ${pctOf(f.approved)}%`} icon={CheckCircle2} tone="green" />
        <StatCard label="Цуцалсан" value={f.cancelled} hint="Батлагдсаны дараа цуцлагдсан баг" icon={UserMinus} tone="red" />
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
          <Ring pct={pctOf(f.approved)} label="Батлагдсан сэдэвтэй" sub={`${f.registered} бүртгүүлснээс ${f.approved} нь хамрагдаж байна`} />
        </Section>
      </div>

      {/* Оюутнууд юуг сайн / сул хийж байна */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Хүчтэй үр дүн" description="СҮД-ийн хамгийн өндөр гүйцэтгэлтэй 5 шалгуур (энэ улирал)">
          {r.error ? <ErrorState error={r.error} onRetry={r.reload} /> : <Bars rows={criteria.slice(0, half).map(crit)} max={100} unit="%" empty="Үнэлгээ хараахан алга." />}
        </Section>
        <Section title="Сайжруулах шаардлагатай" description="СҮД-ийн хамгийн бага гүйцэтгэлтэй 5 шалгуур">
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


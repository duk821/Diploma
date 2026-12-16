'use client'

// Багш нарын үнэлгээний самбар (тайлан, эрхлэгчийн нүүр): хэн хэдийг үнэлсэн, дундаж түвшин, бусдаас хатуу/зөөлөн эсэх.
import { Badge, Card, CardHeader, EmptyState, ErrorState, LoadingState, ProgressBar, Table, Td, Th } from '@/components/ui'
import { get } from '@/lib/api'
import { useAsync } from '@/lib/useAsync'
import { cn } from '@/lib/utils'

export function Metric({ label, value, sub, warn }: { label: string; value: React.ReactNode; sub?: string; warn?: boolean }) {
  return (
    <div className="panel p-5">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cn('mt-2 font-display text-2xl font-semibold tabular', warn ? 'text-amber-700' : 'text-navy-900')}>{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  )
}

interface TeacherStat { user_id: number; full_name: string; role: string; submitted: number; drafts: number; level: number | null; bias: number | null; stages: Record<number, number | null> }
const levelTone = (v: number) => (v >= 4 ? 'text-emerald-700' : v < 3 ? 'text-red-700' : 'text-navy-900')

/** Багш нарын үнэлгээний самбар: хэн хэдийг үнэлсэн, дунджаар ямар түвшин өгдөг, бусдаас хатуу/зөөлөн эсэх. */
export function TeacherStats() {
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

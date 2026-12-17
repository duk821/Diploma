'use client'

// Самбарын картууд (эрхлэгчийн нүүр, СҮД-ийн шинжилгээ) — reports dashboard загвараар, манай өнгөний token-оор
// (цайвар/харанхуй горимд хоёуланд нь): толгойтой карт, өнгөт цэгтэй тоон мөр, гөлгөр шугаман график (hover, гар),
// төлөвийн өнгөт мөрүүд, progress bar-тай шалгуурын хүснэгт, хэвтээ/босоо bar.
import { useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, MinusCircle } from 'lucide-react'
import { HelpTip } from '@/components/ui'
import { cn } from '@/lib/utils'

export function DataCard({ title, description, action, children, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col rounded-xl border border-line bg-surface shadow-card', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-[15px] font-semibold text-heading">{title}</h3>
            {description && <HelpTip label={typeof title === 'string' ? `${title}: тайлбар` : 'Тайлбар'}>{description}</HelpTip>}
          </div>
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      <div className="flex-1 p-5">{children}</div>
    </section>
  )
}

type Row = { label: string; value: number; hint?: string }

/** Хэвтээ bar (нэг цуваа, нэг өнгө): нэр, bar, утга шууд бичигдэнэ; hover-т дэлгэрэнгүй. */
export function Bars({ rows, max, unit = '', empty }: { rows: Row[]; max?: number; unit?: string; empty: string }) {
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

/** Босоо баганан график: доод суурьтай, утга баганын дээр. */
export function Columns({ rows, max, unit = '', empty }: { rows: Row[]; max?: number; unit?: string; empty: string }) {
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

/** Тоон мөр: өнгөт цэг + жижиг нэр, доор нь том тоо (Production progress-ийн толгой). */
export function MetricRow({ items }: { items: { label: string; value: ReactNode; dot: string; hint?: string }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 border-b border-line pb-4 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((m) => (
        <div key={m.label} title={m.hint}>
          <dt className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <span className={cn('size-1.5 rounded-full', m.dot)} aria-hidden="true" />
            <span className="truncate">{m.label}</span>
          </dt>
          <dd className="text-xl font-bold tracking-tight text-heading tabular">{m.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Гөлгөр шугаман (area) график 0–100%: нэг цуваа; hover/←→ товчоор цэг сонгоход утга гарна. */
export function AreaChart({ points, unit = '%', empty }: { points: { label: string; value: number; hint?: string }[]; unit?: string; empty: string }) {
  const [active, setActive] = useState<number | null>(null)
  if (!points.length) return <p className="py-10 text-center text-sm text-slate-500">{empty}</p>
  const W = 560
  const H = 190
  const px = 34 // захын шошго тасрахгүй: эхнийх зүүн, сүүлийнх баруун тийш тэгшилнэ
  const top = 16
  const bottom = 26
  const ih = H - top - bottom
  const step = points.length > 1 ? (W - px * 2) / (points.length - 1) : 0
  const pts = points.map((p, i) => ({ ...p, x: points.length > 1 ? px + i * step : W / 2, y: top + ih - (Math.min(100, Math.max(0, p.value)) / 100) * ih }))
  // Дунд цэгийн cubic: хоёр цэгийн хооронд хэтрэлтгүй (monotone)
  let line = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const mx = (a.x + b.x) / 2
    line += ` C ${mx} ${a.y}, ${mx} ${b.y}, ${b.x} ${b.y}`
  }
  const area = `${line} L ${pts.at(-1)!.x} ${top + ih} L ${pts[0].x} ${top + ih} Z`
  const cur = active !== null ? pts[active] : null
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') setActive((i) => (i === null ? 0 : Math.min(pts.length - 1, i + 1)))
    else if (e.key === 'ArrowLeft') setActive((i) => (i === null ? pts.length - 1 : Math.max(0, i - 1)))
    else if (e.key === 'Escape') setActive(null)
    else return
    e.preventDefault()
  }
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible rounded-lg focus-visible:outline-2 focus-visible:outline-brand-500" tabIndex={0} role="img"
        aria-label={points.map((p) => `${p.label}: ${p.value}${unit}`).join(', ')} onKeyDown={onKey} onMouseLeave={() => setActive(null)}>
        <defs>
          <linearGradient id="dash-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-brand-600)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-brand-600)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 25, 50, 75, 100].map((v) => {
          const y = top + ih - (v / 100) * ih
          return (
            <g key={v}>
              <line x1={px} x2={W - px} y1={y} y2={y} stroke="var(--color-line)" strokeDasharray={v ? '3 3' : undefined} />
              <text x={px - 8} y={y + 3.5} textAnchor="end" fontSize="10" className="fill-slate-400 tabular">{v}</text>
            </g>
          )
        })}
        {pts.length > 1 && <path d={area} fill="url(#dash-area)" />}
        {pts.length > 1 && <path d={line} fill="none" stroke="var(--color-brand-600)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
        {cur && <line x1={cur.x} x2={cur.x} y1={top} y2={top + ih} stroke="var(--color-brand-600)" strokeOpacity="0.4" strokeDasharray="2 2" />}
        {pts.map((p, i) => (
          <g key={p.label}>
            <circle cx={p.x} cy={p.y} r={active === i ? 5.5 : 4} fill="var(--color-brand-600)" stroke="var(--color-surface)" strokeWidth="2" />
            <text x={p.x} y={H - 6} textAnchor={pts.length > 1 && i === 0 ? 'start' : pts.length > 1 && i === pts.length - 1 ? 'end' : 'middle'} fontSize="10.5" className={active === i ? 'fill-heading font-semibold' : 'fill-slate-500'}>{p.label}</text>
            {/* Цэгээс том hover бүс */}
            <rect x={p.x - Math.max(step, 60) / 2} y={0} width={Math.max(step, 60)} height={H} fill="transparent" onMouseEnter={() => setActive(i)} />
          </g>
        ))}
      </svg>
      {cur && (
        <div className="pointer-events-none absolute -top-2 flex -translate-x-1/2 -translate-y-full items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1 text-xs shadow-lg" style={{ left: `${(cur.x / W) * 100}%` }}>
          <span className="size-2 rounded-full bg-brand-600" aria-hidden="true" />
          <span className="text-slate-500">{cur.hint ?? cur.label}</span>
          <span className="font-semibold text-heading tabular">{cur.value}{unit}</span>
        </div>
      )}
    </div>
  )
}

const STATUS_ROW = {
  brand: { row: 'border-brand-500/30 bg-gradient-to-r from-brand-600/10 to-transparent', dot: 'bg-brand-600' },
  green: { row: 'border-emerald-500/35 bg-gradient-to-r from-emerald-500/10 to-transparent', dot: 'bg-emerald-600' },
  amber: { row: 'border-amber-500/35 bg-gradient-to-r from-amber-500/10 to-transparent', dot: 'bg-amber-500' },
  red: { row: 'border-red-500/30 bg-gradient-to-r from-red-500/10 to-transparent', dot: 'bg-red-600' },
}

/** Төлөвийн өнгөт мөрүүд (Components by status): нэр, нэмэлт тайлбар, баруун талд тоо. */
export function StatusList({ items, footer }: { items: { label: string; note?: string; value: number; tone: keyof typeof STATUS_ROW }[]; footer?: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <ul className="space-y-2.5">
        {items.map((it) => (
          <li key={it.label} className={cn('flex items-center justify-between gap-3 rounded-lg border px-3 py-3', STATUS_ROW[it.tone].row)}>
            <span className="flex min-w-0 items-center gap-2">
              <span className={cn('size-2 shrink-0 rounded-full', STATUS_ROW[it.tone].dot)} aria-hidden="true" />
              <span className="truncate text-[13px] font-medium text-heading">{it.label}</span>
              {it.note && <span className="truncate text-[11px] text-slate-500">{it.note}</span>}
            </span>
            <span className="text-lg font-bold text-heading tabular">{it.value}</span>
          </li>
        ))}
      </ul>
      {footer && <div className="mt-auto border-t border-line pt-3 text-xs text-slate-500">{footer}</div>}
    </div>
  )
}

export const STRONG = 80
export const WEAK = 60
const PILL = {
  strong: { label: 'Хүчтэй', icon: CheckCircle2, cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700' },
  mid: { label: 'Дунд', icon: MinusCircle, cls: 'border-amber-500/30 bg-amber-500/10 text-amber-700' },
  weak: { label: 'Сайжруулах', icon: AlertCircle, cls: 'border-red-500/30 bg-red-500/10 text-red-700' },
}
export const level = (v: number) => (v >= STRONG ? 'strong' : v < WEAK ? 'weak' : 'mid') as keyof typeof PILL

/** Шалгуурын хүснэгт (Supplier performance): үе шат, шалгуур, progress bar + хувь, тоо, төлөвийн pill (icon + нэр). */
export function CriteriaTable({ items, periods = [] }: { items: { stage: string; criterion: string; avg: number; n: number; by?: Record<string, number> }[]; periods?: string[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-line text-[11px] font-medium text-slate-500">
            <th scope="col" className="px-3 py-3 font-medium">Шалгуур</th>
            {periods.map((p) => <th key={p} scope="col" className="px-3 py-3 text-right font-medium">{p}</th>)}
            <th scope="col" className="px-3 py-3 font-medium">Дундаж гүйцэтгэл</th>
            <th scope="col" className="px-3 py-3 text-right font-medium">Үнэлгээ</th>
            <th scope="col" className="px-3 py-3 font-medium">Төлөв</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((it) => {
            const pill = PILL[level(it.avg)]
            const Icon = pill.icon
            return (
              <tr key={`${it.stage}|${it.criterion}`} className="transition-colors hover:bg-muted/60">
                <td className="px-3 py-3">
                  <p className="font-medium text-heading">{it.criterion}</p>
                  <p className="text-[11px] text-slate-500">{it.stage}</p>
                </td>
                {periods.map((p) => <td key={p} className="px-3 py-3 text-right text-slate-600 tabular">{it.by?.[p] != null ? `${it.by[p]}%` : '—'}</td>)}
                <td className="px-3 py-3">
                  <span className="flex items-center gap-2.5">
                    <span className="h-1.5 w-28 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, it.avg)}%` }} />
                    </span>
                    <span className="font-semibold text-heading tabular">{it.avg}%</span>
                  </span>
                </td>
                <td className="px-3 py-3 text-right text-slate-600 tabular">{it.n}</td>
                <td className="px-3 py-3">
                  <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium', pill.cls)}>
                    <Icon className="size-3" aria-hidden="true" />{pill.label}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

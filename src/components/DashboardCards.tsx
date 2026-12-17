'use client'

// Самбарын картууд (эрхлэгчийн нүүр, СҮД-ийн шинжилгээ): KPI карт (accent судал + icon), өгөгдлийн карт (гарчиг + үйлдэл),
// хэвтээ/босоо bar, хувийн цагираг, хэсэгтэй donut. Admin dashboard загвараар, манай өнгөний token-оор.
import type { ComponentType, ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Tone = 'brand' | 'green' | 'amber' | 'red' | 'navy'
const TONE: Record<Tone, { stripe: string; badge: string }> = {
  brand: { stripe: 'from-brand-600/60 via-brand-600/15', badge: 'bg-brand-50 text-brand-700 border-brand-100' },
  green: { stripe: 'from-emerald-600/60 via-emerald-600/15', badge: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
  amber: { stripe: 'from-amber-500/60 via-amber-500/15', badge: 'bg-amber-50 text-amber-700 border-amber-100' },
  red: { stripe: 'from-red-600/60 via-red-600/15', badge: 'bg-red-50 text-red-700 border-red-100' },
  navy: { stripe: 'from-navy-700/60 via-navy-700/15', badge: 'bg-muted text-navy-800 border-line' },
}

export function StatCard({ label, value, hint, icon: Icon, tone = 'brand' }: { label: string; value: ReactNode; hint?: string; icon?: ComponentType<{ className?: string }>; tone?: Tone }) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-line bg-surface p-4 shadow-card transition hover:-translate-y-0.5" title={hint}>
      <span aria-hidden="true" className={cn('pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r to-transparent', TONE[tone].stripe)} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{label}</p>
          <p className="mt-2 text-[28px] leading-none font-bold text-heading tabular">{value}</p>
        </div>
        {Icon && (
          <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg border', TONE[tone].badge)} aria-hidden="true">
            <Icon className="size-4" />
          </span>
        )}
      </div>
      {hint && <p className="mt-3 truncate text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

export function DataCard({ title, description, action, children, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-heading">{title}</h3>
          {description && <p className="mt-0.5 text-[13px] text-slate-500">{description}</p>}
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

/** Нэг хувийн цагираг (утга + саарал үлдэгдэл). */
export function Ring({ pct, label, sub }: { pct: number; label: string; sub: string }) {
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

/** Хэсэгтэй donut (төлөвийн өнгө + шошго, өнгөөр л ялгахгүй — жагсаалтад нэр, тоо, хувь бичигдэнэ). */
export function SegmentDonut({ parts, center }: { parts: { label: string; value: number; stroke: string; dot: string }[]; center: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0)
  const c = 2 * Math.PI * 40
  let offset = 0
  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="relative size-36 shrink-0">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(', ')}>
          <circle cx="50" cy="50" r="40" fill="none" strokeWidth="14" className="stroke-muted" />
          {total > 0 && parts.map((p) => {
            const len = (p.value / total) * c
            const el = p.value > 0 && (
              // 1.5 нэгжийн зай: хэсгүүд нийлж харагдахгүй
              <circle key={p.label} cx="50" cy="50" r="40" fill="none" strokeWidth="14" className={p.stroke} strokeDasharray={`${Math.max(0, len - 1.5)} ${c}`} strokeDashoffset={-offset}>
                <title>{`${p.label}: ${p.value} (${Math.round((p.value / total) * 100)}%)`}</title>
              </circle>
            )
            offset += len
            return el
          })}
        </svg>
        <span className="absolute inset-0 grid place-items-center text-center text-sm font-semibold text-heading" aria-hidden="true">{center}</span>
      </div>
      <ul className="min-w-40 flex-1 space-y-2 text-sm">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-slate-700"><span className={cn('size-2.5 rounded-full', p.dot)} aria-hidden="true" />{p.label}</span>
            <span className="font-semibold text-heading tabular">{p.value}{total > 0 && <span className="ml-1 font-normal text-slate-500">({Math.round((p.value / total) * 100)}%)</span>}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

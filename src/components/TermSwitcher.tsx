'use client'

// Header-ийн улирлын чип: дарахад бүртгэлтэй + ойрын 5 жилийн өвлийн/зуны төгсөлт гарч, эрхлэгч/нарийн бичиг сонгоод идэвхжүүлнэ.
import { useEffect, useRef, useState } from 'react'
import { CalendarRange, Check, ChevronDown } from 'lucide-react'
import { useToast } from './toast'
import { get, post } from '@/lib/api'
import type { AcademicYear } from '@/lib/types'
import { cn } from '@/lib/utils'

const GRAD = (semester: number) => (semester === 1 ? 'Өвлийн төгсөлт' : 'Зуны төгсөлт')
type Term = { id?: number; name: string; semester: number; start_date: string; is_active?: boolean }

/** Ойрын 5 хичээлийн жилийн өвлийн (намар) ба зуны (хавар) төгсөлт, стандарт огноотой. */
function upcomingTerms(now = new Date()) {
  const first = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1 // хичээлийн жил 9-р сараас
  return Array.from({ length: 5 }, (_, i) => first + i).flatMap((y) => [
    { name: `${y}-${y + 1}`, semester: 1, start_date: `${y}-09-01`, end_date: `${y + 1}-01-31` },
    { name: `${y}-${y + 1}`, semester: 2, start_date: `${y + 1}-02-15`, end_date: `${y + 1}-05-31` },
  ])
}

export function TermSwitcher({ canSwitch }: { canSwitch: boolean }) {
  const [years, setYears] = useState<AcademicYear[] | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const toast = useToast()
  useEffect(() => {
    get<{ academic_years: AcademicYear[] }>('/academic-years').then((r) => setYears(r.academic_years), () => setYears([]))
  }, [])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  if (!years) return null
  const active = years.find((y) => y.is_active)
  const label = active ? `${active.name} · ${GRAD(active.semester)}` : 'Улирал сонгоогүй'
  const chip = 'top-chip hidden h-10 items-center gap-2 rounded-full px-4 text-[13px] font-medium text-slate-600 sm:inline-flex'
  if (!canSwitch) return active ? <span className={chip}><CalendarRange className="size-4 text-brand-600" aria-hidden />{label}</span> : null

  const key = (t: { name: string; semester: number }) => `${t.name}:${t.semester}`
  const known = new Set(years.map(key))
  const terms: Term[] = [...years, ...upcomingTerms().filter((t) => !known.has(key(t)))].sort((a, b) => a.start_date.localeCompare(b.start_date))
  async function activate(t: Term) {
    setBusy(key(t))
    try {
      const id = t.id ?? (await post<{ academic_year: AcademicYear }>('/academic-years', { ...upcomingTerms().find((u) => key(u) === key(t)) })).academic_year.id
      await post(`/academic-years/${id}/activate`)
      window.location.reload() // бүх хуудас идэвхтэй улирлаас хамаарна
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Улирал солиход алдаа гарлаа.')
      setBusy(null)
    }
  }
  return (
    <div ref={ref} className="relative">
      <button type="button" className={cn(chip, 'hover:text-heading')} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <CalendarRange className="size-4 text-brand-600" aria-hidden />
        {label}
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <ul role="listbox" aria-label="Улирал солих" className="panel absolute left-0 z-30 mt-2 max-h-80 w-72 overflow-y-auto p-1.5 shadow-lg">
          {terms.map((t) => (
            <li key={key(t)}>
              <button type="button" role="option" aria-selected={!!t.is_active} disabled={busy !== null || t.is_active} onClick={() => activate(t)}
                className={cn('flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm', t.is_active ? 'bg-brand-50 font-semibold text-brand-700' : 'text-slate-700 hover:bg-muted')}>
                <span>{t.name} · {GRAD(t.semester)}</span>
                {t.is_active ? <Check className="size-4" aria-label="Идэвхтэй" /> : busy === key(t) ? <span className="text-xs text-slate-500">Солиж байна…</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

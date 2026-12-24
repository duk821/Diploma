'use client'

// Багш нар (design.html pg-teachers; logic.docx 4.14): карт дарахад дэлгэрэнгүй.
import { useState } from 'react'
import { BookOpen, Mail, MapPin, Search, Users } from 'lucide-react'
import { useUser } from '@/components/auth'
import { Avatar, Dialog, EmptyState, ErrorState, Input, LoadingState, PageHeader } from '@/components/ui'
import { USER_ADMIN_ROLES, useUserAdmin } from '@/components/UserAdmin'
import { get } from '@/lib/api'
import type { Teacher, User } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'
import { cn } from '@/lib/utils'

const split = (s: string | null) => (s ? s.split(';').map((x) => x.trim()).filter(Boolean) : [])
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function Photo({ t, className }: { t: Teacher; className: string }) {
  const [failed, setFailed] = useState(false)
  // Ачаалалт амжилтгүй бол (API дахин асаж байх үе гэх мэт) хоосон биш, нэрийн үсгээр харуулна
  return t.has_photo && !failed ? (
    // eslint-disable-next-line @next/next/no-img-element -- cookie-той API зураг, next/image optimizer хэрэггүй
    <img alt="" src={`/api/people/${t.id}/photo`} onError={() => setFailed(true)} className={cn('shrink-0 rounded-full object-cover object-top ring-4 ring-brand-50', className)} />
  ) : (
    <Avatar name={t.full_name} className={cn('text-lg ring-4 ring-brand-50', className)} />
  )
}

export default function TeachersPage() {
  const s = useAsync(() => get<{ teachers: Teacher[] }>('/teachers'))
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Teacher | null>(null)
  // Эрхлэгч/нарийн бичиг/админд карт бүрт «…» (засах, нууц үг, хаах): /teachers-д is_active г.м. байхгүй тул /users-ээс авна
  const admin = USER_ADMIN_ROLES.includes(useUser().role)
  const users = useAsync(() => (admin ? get<{ users: User[] }>('/users') : Promise.resolve({ users: [] as User[] })), [admin])
  const byId = new Map((users.data?.users ?? []).map((u) => [u.id, u]))
  const ua = useUserAdmin(() => { s.reload(); users.reload() })
  const needle = q.trim().toLowerCase()
  const list = (s.data?.teachers ?? []).filter((t) => !needle || `${t.full_name} ${t.research ?? ''} ${t.courses ?? ''}`.toLowerCase().includes(needle))

  return (
    <>
      <PageHeader
        title="Багш нар"
        actions={
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute top-3 left-3 size-4 text-slate-400" aria-hidden="true" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Нэр, судалгааны чиглэл, хичээл…" aria-label="Багш хайх" className="h-10 pl-9" />
          </div>
        }
      />
      {s.loading ? (
        <LoadingState />
      ) : s.error ? (
        <ErrorState error={s.error} onRetry={s.reload} />
      ) : list.length === 0 ? (
        <EmptyState title="Багш олдсонгүй" description={needle ? 'Хайлтаа өөрчилж үзнэ үү.' : undefined} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((t, i) => (
            <div key={t.id} className="relative">
            <button
              type="button"
              onClick={() => setOpen(t)}
              className="group flex size-full animate-rise flex-col panel hover-lift text-left"
              style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}
            >
              <div className={cn('flex items-center gap-4 px-5 pt-5', admin && 'pr-12')}>
                <Photo t={t} className="size-20" />
                <div className="min-w-0">
                  <p className="truncate text-base font-bold text-heading group-hover:text-brand-600">{t.full_name}</p>
                  <p className="mt-0.5 text-[13px] text-slate-600">{t.position ?? '—'}</p>
                  {t.degree && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className="rounded border border-brand-200 px-1.5 py-px text-[11px] font-semibold text-brand-600">{t.degree}</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex min-h-[84px] flex-wrap content-start gap-1.5 px-5 pt-4 pb-4">
                {split(t.research).slice(0, 4).map((r) => (
                  <span key={r} className="rounded bg-brand-50 px-2 py-1 text-xs text-brand-700">{cap(r)}</span>
                ))}
              </div>
              <div className="mt-auto grid grid-cols-2 divide-x divide-line border-t border-line">
                <Stat icon={Users} value={t.advising} label="Оюутан удирдаж буй" />
                <Stat icon={BookOpen} value={t.open_topics} label="Нээлттэй сэдэв" />
              </div>
            </button>
            {byId.has(t.id) && <div className="absolute top-3 right-3">{ua.menu(byId.get(t.id)!)}</div>}
            </div>
          ))}
        </div>
      )}
      <Dialog open={open !== null} onClose={() => setOpen(null)} size="lg" title={open?.full_name ?? ''} description={[open?.position, open?.degree].filter(Boolean).join(' · ')}>
        {open && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-5">
              <Photo t={open} className="size-24" />
              <ul className="space-y-1.5 text-slate-700">
                <li className="flex items-center gap-2"><Mail className="size-4 text-slate-400" aria-hidden="true" /><a href={`mailto:${open.email}`} className="hover:text-brand-700">{open.email}</a></li>
                {open.room && <li className="flex items-center gap-2"><MapPin className="size-4 text-slate-400" aria-hidden="true" />{open.room}</li>}
              </ul>
            </div>
            <Block title="Судалгааны чиглэл" items={split(open.research)} />
            <Block title="Заадаг хичээл" items={split(open.courses)} />
            {open.bio && (
              <div>
                <h3 className="mb-1 font-bold text-heading">Товч намтар</h3>
                <p className="leading-relaxed whitespace-pre-line text-slate-700">{open.bio}</p>
              </div>
            )}
          </div>
        )}
      </Dialog>
      {ua.dialogs}
    </>
  )
}

function Stat({ icon: Icon, value, label }: { icon: typeof Users; value: number; label: string }) {
  return (
    <div className="flex items-center gap-2 px-5 py-3 whitespace-nowrap">
      <Icon className="size-4 text-slate-400" aria-hidden="true" />
      <span className={cn('text-base font-bold tabular', value ? 'text-brand-600' : 'text-slate-400')}>{value}</span>
      <span className="text-xs text-slate-500">{label}</span>
    </div>
  )
}

function Block({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <div>
      <h3 className="mb-2 font-bold text-heading">{title}</h3>
      <div className="flex flex-wrap gap-1.5">
        {items.map((r) => <span key={r} className="rounded bg-brand-50 px-2 py-1 text-xs text-brand-700">{cap(r)}</span>)}
      </div>
    </div>
  )
}

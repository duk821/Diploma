'use client'

// Мэдэгдлийн хонх (logic.docx 4.2): уншаагүйн тоо, сүүлийн 30; дарахад уншсан болж холбоос руу очно.
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { get, post } from '@/lib/api'
import type { Notifications } from '@/lib/types'
import { cn, formatDateTime } from '@/lib/utils'

const POLL_MS = 60_000

export function NotificationBell() {
  const [data, setData] = useState<Notifications | null>(null)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const load = () => get<Notifications>('/notifications').then(setData, () => {}) // хонх ажиллахгүй нь хуудсыг саатуулахгүй
    load()
    const t = setInterval(load, POLL_MS)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  const read = (ids?: number[]) => post<Notifications>('/notifications/read', ids ? { ids } : {}).then(setData, () => {})
  const unread = data?.unread ?? 0
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        className="relative rounded-lg p-2 text-slate-600 hover:bg-paper"
        aria-label={unread ? `Мэдэгдэл, ${unread} уншаагүй` : 'Мэдэгдэл'}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Bell className="size-5" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] leading-4 font-semibold text-white tabular">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-line bg-surface shadow-lift">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <p className="text-sm font-bold text-heading">Мэдэгдэл</p>
            {unread > 0 && <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => read()}>Бүгдийг уншсан</button>}
          </div>
          <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
            {!data?.notifications.length && <li className="px-4 py-6 text-center text-sm text-slate-500">Мэдэгдэл алга.</li>}
            {data?.notifications.map((n) => {
              const inner = (
                <>
                  <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : 'bg-brand-600')} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className={cn('block text-[13px] leading-snug', n.read_at ? 'text-slate-600' : 'font-semibold text-slate-900')}>{n.title}</span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500">{n.body}</span>}
                    <span className="mt-0.5 block text-[11px] text-slate-400">{formatDateTime(n.created_at)}</span>
                  </span>
                </>
              )
              const cls = 'flex gap-2.5 px-4 py-2.5 text-left hover:bg-paper'
              const onClick = () => {
                if (!n.read_at) read([n.id])
                setOpen(false)
              }
              return <li key={n.id}>{n.link ? <Link href={n.link} className={cls} onClick={onClick}>{inner}</Link> : <button type="button" className={cn(cls, 'w-full')} onClick={onClick}>{inner}</button>}</li>
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

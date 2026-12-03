'use client'

import { useState } from 'react'
import { get, patch, post } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, LoadingState } from './ui'

type Links = { links: { id: number; name: string; token: string; is_active: boolean; proposals: number }[] }

export function OrgLinksDialog({ onClose }: { onClose: () => void }) {
  const s = useAsync(() => get<Links>('/org-links'))
  const [name, setName] = useState('')
  const { run, busy, fields } = useAction()
  async function create(e: React.FormEvent) {
    e.preventDefault()
    const r = await run('create', () => post<Links>('/org-links', { name }), 'Холбоос үүслээ.')
    if (r) { s.setData(r); setName('') }
  }
  async function toggle(id: number, is_active: boolean) {
    const r = await run(String(id), () => patch<Links>(`/org-links/${id}`, { is_active }), is_active ? 'Холбоос нээгдлээ.' : 'Холбоос хаагдлаа.')
    if (r) s.setData(r)
  }
  return <Dialog open onClose={onClose} title="Байгууллагад холбоос" description="Байгууллага тус бүрт холбоос үүсгэж хуваалцана. Хаасан холбоосоор хуудас үзэх, санал илгээх боломжгүй." size="lg">
    <form onSubmit={create} className="mb-5 flex items-end gap-3"><Field label="Байгууллагын нэр" required error={fields.name} className="flex-1">{(id) => <Input id={id} required minLength={2} maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />}</Field><Button type="submit" loading={busy === 'create'} disabled={!!busy}>Үүсгэх</Button></form>
    {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : !s.data?.links.length ? <EmptyState title="Холбоос үүсгээгүй" /> : <ul className="space-y-4">{s.data.links.map((l) => {
      const url = `${window.location.origin}/org/${l.token}`
      return <li key={l.id} className="space-y-2 rounded-lg border border-line p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{l.name} <Badge tone={l.is_active ? 'green' : 'slate'}>{l.is_active ? 'Нээлттэй' : 'Хаасан'}</Badge></p><span className="text-xs text-slate-500">{l.proposals} санал</span></div><Input readOnly aria-label={`${l.name} холбоос`} value={url} onFocus={(e) => e.target.select()} /><div className="flex gap-2"><Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run('copy', async () => { await navigator.clipboard.writeText(url); return true }, 'Холбоос хуулагдлаа.')}>Хуулах</Button><a href={`/org/${l.token}`} target="_blank" rel="noreferrer" className="px-2 py-1 text-sm text-brand-700 underline">Нээж үзэх</a><Button size="sm" variant="ghost" loading={busy === String(l.id)} disabled={!!busy} onClick={() => toggle(l.id, !l.is_active)}>{l.is_active ? 'Хаах' : 'Дахин нээх'}</Button></div></li>
    })}</ul>}
  </Dialog>
}

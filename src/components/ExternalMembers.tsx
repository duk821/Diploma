'use client'

// Жинхэнэ хамгаалалтын гадны комиссын гишүүд: системд нэвтрэхгүй, холбоос/QR-ээр үнэлгээний маягт нээнэ.
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { del, get, patch, post } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { Badge, Button, Dialog, ErrorState, Field, Input, LoadingState } from './ui'

type External = { user_id: number; full_name: string; organization: string | null; position: string | null; token: string; is_active: boolean; submitted: number }
type Externals = { externals: External[] }

const SECTION = 'mb-3 text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase'
const evalUrl = (token: string) => `${window.location.origin}/eval/${token}`

export function ExternalMembers({ milestoneId, onSaved }: { milestoneId: number; onSaved: () => void }) {
  const base = `/milestones/${milestoneId}/externals`
  const s = useAsync(() => get<Externals>(base), [base])
  const [form, setForm] = useState({ full_name: '', organization: '', position: '' })
  const [qr, setQr] = useState<External | null>(null)
  const { run, busy, fields } = useAction()
  const done = (r: Externals | undefined) => { if (r) { s.setData(r); onSaved() } }
  async function create(e: React.FormEvent) {
    e.preventDefault()
    const r = await run('create', () => post<Externals>(base, form), 'Гадны гишүүн нэмэгдлээ.')
    if (r) setForm({ full_name: '', organization: '', position: '' })
    done(r)
  }
  return (
    <div>
      <h3 className={SECTION}>Гадны комиссын гишүүд</h3>
      <p className="mb-3 text-[13px] text-slate-500">Системд нэвтрэх эрхгүй. Холбоос эсвэл QR-ээр үнэлгээний маягт нээж бөглөнө; илгээсэн оноо комиссын дундаж, дүнгийн нэгтгэлд орно.</p>
      {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : (
        <ul className="mb-4 space-y-2">
          {s.data?.externals.map((x) => (
            <li key={x.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
              <div>
                <p className="font-semibold">{x.full_name} <Badge tone={x.is_active ? 'green' : 'slate'}>{x.is_active ? 'Нээлттэй' : 'Хаасан'}</Badge></p>
                <p className="text-xs text-slate-500">{[x.organization, x.position].filter(Boolean).join(' · ') || '—'} · {x.submitted} төсөл үнэлсэн</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={!x.is_active} onClick={() => setQr(x)}>Холбоос, QR</Button>
                <Button size="sm" variant="ghost" loading={busy === `t${x.user_id}`} disabled={!!busy} onClick={async () => done(await run(`t${x.user_id}`, () => patch<Externals>(`${base}/${x.user_id}`, { is_active: !x.is_active }), x.is_active ? 'Холбоос хаагдлаа.' : 'Холбоос нээгдлээ.'))}>{x.is_active ? 'Хаах' : 'Нээх'}</Button>
                {x.submitted === 0 && <Button size="sm" variant="ghost" loading={busy === `d${x.user_id}`} disabled={!!busy} onClick={async () => done(await run(`d${x.user_id}`, () => del<Externals>(`${base}/${x.user_id}`), 'Гадны гишүүн хасагдлаа.'))}>Хасах</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={create} className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <Field label="Овог нэр" required error={fields.full_name}>{(id) => <Input id={id} required minLength={2} maxLength={120} value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />}</Field>
        <Field label="Байгууллага" error={fields.organization}>{(id) => <Input id={id} maxLength={200} value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} />}</Field>
        <Field label="Албан тушаал" error={fields.position}>{(id) => <Input id={id} maxLength={120} value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />}</Field>
        <Button type="submit" loading={busy === 'create'} disabled={!!busy}>Нэмэх</Button>
      </form>
      {qr && <QrDialog member={qr} onRegenerate={async () => {
        const r = await run('regen', () => patch<Externals>(`${base}/${qr.user_id}`, { regenerate: true }), 'Шинэ холбоос үүслээ. Хуучин холбоос ажиллахаа болив.')
        done(r)
        const fresh = r?.externals.find((x) => x.user_id === qr.user_id)
        if (fresh) setQr(fresh)
      }} busy={busy === 'regen'} onClose={() => setQr(null)} />}
    </div>
  )
}

function QrDialog({ member, onRegenerate, busy, onClose }: { member: External; onRegenerate: () => void; busy: boolean; onClose: () => void }) {
  const url = evalUrl(member.token)
  const [img, setImg] = useState('')
  const { run } = useAction()
  useEffect(() => { QRCode.toDataURL(url, { width: 320, margin: 1 }).then(setImg) }, [url])
  return (
    <Dialog open onClose={onClose} title={`${member.full_name} — үнэлгээний холбоос`} description="Энэ холбоос, QR-ийг зөвхөн тухайн гишүүнд өгнө. Алдагдвал «Шинэ холбоос» дарж хуучныг хүчингүй болгоно." size="md">
      <div className="space-y-4">
        {img && <img src={img} alt={`${member.full_name}-ийн үнэлгээний QR код`} className="mx-auto size-64 rounded-lg bg-white p-2" />}
        <Input readOnly aria-label="Үнэлгээний холбоос" value={url} onFocus={(e) => e.target.select()} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => run('copy', async () => { await navigator.clipboard.writeText(url); return true }, 'Холбоос хуулагдлаа.')}>Хуулах</Button>
          {img && <a href={img} download={`QR-${member.full_name}.png`} className="px-2 py-1 text-sm text-brand-700 underline">QR татах</a>}
          <a href={url} target="_blank" rel="noreferrer" className="px-2 py-1 text-sm text-brand-700 underline">Нээж үзэх</a>
          <Button size="sm" variant="ghost" loading={busy} onClick={onRegenerate}>Шинэ холбоос</Button>
        </div>
      </div>
    </Dialog>
  )
}

'use client'

import { useState } from 'react'
import { RoleGate } from '@/components/auth'
import { Badge, Button, Card, CardHeader, Dialog, EmptyState, ErrorState, Field, InfoRow, Input, LoadingState, Notice, PageHeader, Select, Table, Td, Textarea, Th, buttonClass } from '@/components/ui'
import { get, patch, qs } from '@/lib/api'
import type { Registration } from '@/components/StudentRegistration'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'

type Status = 'none' | 'submitted' | 'approved' | 'returned'
const LABEL: Record<Status, string> = { none: 'Бөглөөгүй', submitted: 'Илгээсэн', approved: 'Баталсан', returned: 'Буцаасан' }
type Row = Omit<Registration, 'id'> & { id: number | null; student_id: number; full_name: string; student_code: string; email: string; thesis_type_name: string | null; preferred_advisor_name: string | null; credits: number | null; gpa: number | string | null; exam_score: number | null; courses_done: string[] | null; flags: string[] }

// Оюутан бүртгэлээ эхний нэвтрэлтэд (/welcome) ба профайлаас бөглөнө; энд зөвхөн тэнхим хянана.
export default function RegistryPage() {
  return <RoleGate roles={['head', 'secretary']}><PageHeader title="Төгсөгчдийн бүртгэл" description="Идэвхтэй улирлын бүртгэл, өөрийн үнэлгээ." /><RegistryList /></RoleGate>
}

function RegistryList() {
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<Row | null>(null)
  const [comment, setComment] = useState('')
  const s = useAsync(() => get<{ rows: Row[]; counts: Record<string, number> }>(`/registrations${qs({ status, q })}`), [status, q])
  const { run, busy, fields } = useAction()
  async function decide(status: 'approved' | 'returned') {
    if (!selected?.id) return
    const r = await run(status, () => patch(`/registrations/${selected.id}`, { status, comment }), 'Шийдвэр хадгалагдлаа.')
    if (r) { setSelected(null); s.reload() }
  }
  return <><div className="mb-4 flex flex-wrap gap-3"><Input className="sm:w-72" aria-label="Оюутан хайх" placeholder="Нэр, код, имэйлээр хайх" value={q} onChange={(e) => setQ(e.target.value)} /><Select className="sm:w-52" aria-label="Бүртгэлийн төлөв" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Бүх төлөв</option>{Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v} ({s.data?.counts[k] ?? 0})</option>)}</Select><a href="/api/registrations/export.xlsx" className={buttonClass('secondary')}>Excel татах</a><a href="/api/registrations/export.csv" className={buttonClass('secondary')}>CSV татах</a></div>
    {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : <Card><CardHeader title={`Нийт ${s.data?.counts.all ?? 0} оюутан`} description={`Анхааруулгатай: ${s.data?.counts.flagged ?? 0}`} />{!s.data?.rows.length ? <EmptyState title="Бүртгэл олдсонгүй" /> : <Table><thead><tr><Th>Оюутан</Th><Th>Төлөв</Th><Th>Өөрийн үнэлгээ</Th><Th>Анхааруулга</Th><Th /></tr></thead><tbody>{s.data.rows.map((r) => <tr key={r.student_id}><Td><p className="font-semibold">{r.full_name}</p><p>{r.student_code} · {r.email}</p></Td><Td><Badge tone={r.status === 'approved' ? 'green' : r.status === 'returned' ? 'amber' : 'blue'}>{LABEL[r.status]}</Badge></Td><Td>{r.credits === null ? 'Бөглөөгүй' : `${r.credits} кредит · ҮГД ${Number(r.gpa).toFixed(2)} · Шалгалт ${r.exam_score ?? 'өгөөгүй'}`}</Td><Td><ul className="text-xs text-amber-800">{r.flags.map((f) => <li key={f}>{f}</li>)}</ul></Td><Td><Button variant="secondary" size="sm" onClick={() => { setSelected(r); setComment('') }}>Дэлгэрэнгүй</Button></Td></tr>)}</tbody></Table>}</Card>}
    <Dialog open={!!selected} onClose={() => setSelected(null)} title={selected?.full_name ?? 'Бүртгэл'} size="lg" footer={selected?.id ? <><Button variant="secondary" disabled={!!busy || comment.trim().length < 3} loading={busy === 'returned'} onClick={() => decide('returned')}>Буцаах</Button><Button disabled={!!busy} loading={busy === 'approved'} onClick={() => decide('approved')}>Батлах</Button></> : undefined}>
      {selected && <div className="space-y-4"><dl className="divide-y divide-line">{([['Код', selected.student_code], ['Имэйл', selected.email], ['Утас', selected.phone], ['Төлөв', LABEL[selected.status]], ['Дипломын төрөл', selected.thesis_type_name], ['Байгууллага', selected.organization], ['Сонирхол', selected.interests], ['Ур чадвар', selected.skills], ['Багийн тэмдэглэл', selected.team_note], ['Хүссэн ментор багш', selected.preferred_advisor_name], ['Судалсан хичээл', selected.courses_done?.join(', ')], ['Өмнөх тайлбар', selected.comment]] as const).map(([label, value]) => <InfoRow key={label} label={label}>{value || '—'}</InfoRow>)}</dl>{!!selected.flags.length && <Notice tone="amber">{selected.flags.join('; ')}</Notice>}{selected.id && <Field label="Шийдвэрийн тайлбар" error={fields.comment} hint="Буцаахад хамгийн багадаа 3 тэмдэгттэй тайлбар заавал.">{(id) => <Textarea id={id} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />}</Field>}</div>}
    </Dialog>
  </>
}

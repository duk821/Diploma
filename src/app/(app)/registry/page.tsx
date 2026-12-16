'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { SelfAssessmentData } from '@/lib/types'
import { RoleGate, useUser } from '@/components/auth'
import { Badge, Button, Card, CardBody, CardHeader, Dialog, EmptyState, ErrorState, Field, InfoRow, Input, LoadingState, Notice, PageHeader, Select, Table, Td, Textarea, Th, buttonClass } from '@/components/ui'
import { get, patch, put, qs } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'

type Status = 'none' | 'submitted' | 'approved' | 'returned'
const LABEL: Record<Status, string> = { none: 'Бөглөөгүй', submitted: 'Илгээсэн', approved: 'Баталсан', returned: 'Буцаасан' }
type Registration = { id: number; phone: string; thesis_type: string; organization: string | null; interests: string; skills: string; team_note: string; preferred_advisor_id: number | null; status: Status; comment: string | null }
type Mine = { registration: Registration | null; advisors: { id: number; full_name: string }[]; thesis_types: { code: string; name: string }[] }
type Assessment = SelfAssessmentData
type Row = Omit<Registration, 'id'> & { id: number | null; student_id: number; full_name: string; student_code: string; email: string; thesis_type_name: string | null; preferred_advisor_name: string | null; credits: number | null; gpa: number | string | null; exam_score: number | null; courses_done: string[] | null; flags: string[] }

export default function RegistryPage() {
  const user = useUser()
  return <RoleGate roles={['student', 'head', 'secretary']}><PageHeader title="Төгсөгчдийн бүртгэл" description="Идэвхтэй улирлын бүртгэл, өөрийн үнэлгээ." />{user.role === 'student' ? <StudentRegistry /> : <RegistryList />}</RoleGate>
}

function StudentRegistry() {
  const s = useAsync(async () => {
    const [registration, assessment] = await Promise.all([get<Mine>('/registrations/me'), get<Assessment>('/self-assessment/me')])
    return { registration, assessment }
  })
  if (s.loading) return <LoadingState />
  if (s.error) return <ErrorState error={s.error} onRetry={s.reload} />
  return s.data && <div className="space-y-6"><RegistrationForm data={s.data.registration} /><AssessmentForm data={s.data.assessment} /></div>
}

function RegistrationForm({ data }: { data: Mine }) {
  const user = useUser()
  const [saved, setSaved] = useState(data.registration)
  const [form, setForm] = useState({ phone: saved?.phone ?? user.phone ?? '', thesis_type: saved?.thesis_type ?? '', organization: saved?.organization ?? '', interests: saved?.interests ?? '', skills: saved?.skills ?? '', team_note: saved?.team_note ?? '', preferred_advisor_id: String(saved?.preferred_advisor_id ?? '') })
  const { run, busy, fields } = useAction()
  const locked = saved?.status === 'approved'
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const r = await run('registration', () => put<{ registration: Registration }>('/registrations/me', { ...form, preferred_advisor_id: form.preferred_advisor_id ? Number(form.preferred_advisor_id) : null }), 'Бүртгэл илгээгдлээ.')
    if (r) setSaved(r.registration)
  }
  return <Card><CardHeader title="Төгсөгчийн бүртгэлийн маягт" actions={<Badge tone={locked ? 'green' : saved?.status === 'returned' ? 'amber' : 'blue'}>{LABEL[saved?.status ?? 'none']}</Badge>} /><CardBody>
    {saved?.comment && <Notice tone={saved.status === 'returned' ? 'amber' : 'blue'} title="Тэнхимийн тайлбар">{saved.comment}</Notice>}
    <form onSubmit={submit} className="mt-4 space-y-4"><p className="text-sm text-slate-600">{user.full_name} · {user.student_code} · {user.email}</p><fieldset disabled={locked || !!busy} className="grid gap-4 sm:grid-cols-2">
      <Field label="Утас" required error={fields.phone}>{(id) => <Input id={id} type="tel" required maxLength={20} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
      <Field label="Дипломын төрөл" required error={fields.thesis_type}>{(id) => <Select id={id} required value={form.thesis_type} onChange={(e) => setForm({ ...form, thesis_type: e.target.value })}><option value="">Сонгоно уу</option>{data.thesis_types.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</Select>}</Field>
      <Field label="Байгууллага" error={fields.organization}>{(id) => <Input id={id} maxLength={200} value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} />}</Field>
      <Field label="Хүссэн ментор багш" error={fields.preferred_advisor_id} hint="Эцсийн ментор багшийг тэнхим томилно.">{(id) => <Select id={id} value={form.preferred_advisor_id} onChange={(e) => setForm({ ...form, preferred_advisor_id: e.target.value })}><option value="">Сонгоогүй</option>{data.advisors.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}</Select>}</Field>
      {(['interests', 'skills', 'team_note'] as const).map((key) => <Field key={key} label={{ interests: 'Сонирхож буй чиглэл', skills: 'Ур чадвар', team_note: 'Багаар ажиллах тухай тэмдэглэл' }[key]} error={fields[key]} className="sm:col-span-2">{(id) => <Textarea id={id} maxLength={2000} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />}</Field>)}
    </fieldset>{locked ? <Notice tone="green">Бүртгэл батлагдсан. Засах шаардлагатай бол тэнхимд хандана уу.</Notice> : <Button type="submit" loading={!!busy}>{saved?.status === 'returned' ? 'Засаад дахин илгээх' : 'Бүртгэл илгээх'}</Button>}</form>
  </CardBody></Card>
}

function AssessmentForm({ data }: { data: Assessment }) {
  const sa = data.self_assessment
  return <Card><CardHeader title="Өөрийн үнэлгээ" actions={<Link href="/welcome" className={buttonClass('secondary', 'sm')}>Засах</Link>} /><CardBody className="space-y-4">
    {sa && <div className="grid gap-3 sm:grid-cols-3"><InfoRow label="ҮГД">{sa.gpa.toFixed(2)}</InfoRow><InfoRow label="Кредит">{sa.credits}</InfoRow><InfoRow label="Нэгдсэн шалгалт">{sa.exam_score ?? 'Өгөөгүй'}</InfoRow></div>}
    {data.flags.length ? <Notice tone="amber" title="Анхаарах зүйл"><ul className="list-disc pl-5">{data.flags.map((f) => <li key={f}>{f}</li>)}</ul></Notice> : <Notice tone="green">Дипломын шаардлагыг хангаж байна.</Notice>}
  </CardBody></Card>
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

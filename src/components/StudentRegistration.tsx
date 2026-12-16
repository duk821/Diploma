'use client'

// Оюутны профайл: төгсөгчийн бүртгэлийн мэдээлэл ба өөрийн үнэлгээ (тусдаа «Төгсөгчдийн бүртгэл» цэсгүй).
import { useState } from 'react'
import Link from 'next/link'
import type { SelfAssessmentData } from '@/lib/types'
import { useUser } from '@/components/auth'
import { Badge, Button, Card, CardBody, CardHeader, ErrorState, Field, InfoRow, Input, LoadingState, Notice, Select, Textarea, buttonClass } from '@/components/ui'
import { get, put } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'

type Status = 'none' | 'submitted' | 'approved' | 'returned'
const LABEL: Record<Status, string> = { none: 'Бөглөөгүй', submitted: 'Илгээсэн', approved: 'Баталсан', returned: 'Буцаасан' }
export type Registration = { id: number; phone: string; thesis_type: string; organization: string | null; interests: string; skills: string; team_note: string; preferred_advisor_id: number | null; status: Status; comment: string | null }
export type Mine = { registration: Registration | null; advisors: { id: number; full_name: string }[]; thesis_types: { code: string; name: string }[] }
type Assessment = SelfAssessmentData

export function StudentRegistry() {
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
  return <Card><CardHeader title="Дипломын бүртгэлийн мэдээлэл" actions={<Badge tone={locked ? 'green' : saved?.status === 'returned' ? 'amber' : 'blue'}>{LABEL[saved?.status ?? 'none']}</Badge>} /><CardBody>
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


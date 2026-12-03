'use client'

import { use, useState } from 'react'
import { Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Select, Textarea } from '@/components/ui'
import { get, post } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'

type OrgPage = { organization: string; year: string | null; topics: { id: number; title: string; problem: string; expected_result: string; thesis_type_name: string }[]; thesis_types: { code: string; name: string }[] }

export default function OrganizationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const s = useAsync(() => get<OrgPage>(`/public/org/${encodeURIComponent(token)}`), [token])
  return <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-4 py-8"><PageHeader title="СЭЗИС · Дипломын төслийн хамтын ажиллагаа" />{s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : s.data && <OrgContent key={token} token={token} data={s.data} />}</main>
}

function OrgContent({ token, data }: { token: string; data: OrgPage }) {
  const [form, setForm] = useState({ organization: data.organization, contact_name: '', email: '', phone: '', title: '', thesis_type: '', problem: '', expected_result: '', website: '' })
  const [sent, setSent] = useState(false)
  const { run, busy, fields } = useAction()
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const r = await run('send', () => post<{ ok: boolean }>(`/public/org/${encodeURIComponent(token)}/topics`, form))
    if (r?.ok) setSent(true)
  }
  return <><Notice title={data.organization}>{data.year ? `${data.year} · Нээлттэй сэдвүүдтэй танилцаж, байгууллагынхаа хэрэгцээнд нийцсэн сэдэв санал болгоно уу.` : 'Тэнхим одоогоор санал хүлээн авахгүй байна.'}</Notice>
    <Card><CardHeader title="Нээлттэй сэдвүүд" /><CardBody>{data.topics.length ? <div className="divide-y divide-line">{data.topics.map((t) => <details key={t.id} className="py-3"><summary className="cursor-pointer font-semibold text-heading">{t.title}<span className="ml-2 text-xs font-normal text-slate-500">{t.thesis_type_name}</span></summary><dl className="mt-3 space-y-2 text-sm whitespace-pre-line"><dt className="font-semibold">Асуудал</dt><dd>{t.problem || '—'}</dd><dt className="font-semibold">Хүлээгдэж буй үр дүн</dt><dd>{t.expected_result || '—'}</dd></dl></details>)}</div> : <EmptyState title="Нээлттэй сэдэв одоогоор алга" />}</CardBody></Card>
    {data.year && <Card><CardHeader title="Сэдэв санал болгох" description="Саналыг тэнхим хэлэлцэж шийдвэрлэнэ. Холбоо барих мэдээллийг зөвхөн багш нарт харуулна." /><CardBody>{sent ? <Notice tone="green" title="Санал амжилттай илгээгдлээ">Тэнхим таны саналыг хэлэлцэнэ.<div className="mt-3"><Button variant="secondary" onClick={() => { setSent(false); setForm({ ...form, title: '', problem: '', expected_result: '', website: '' }) }}>Өөр сэдэв санал болгох</Button></div></Notice> : <form onSubmit={submit} className="space-y-4"><fieldset disabled={!!busy} className="grid gap-4 sm:grid-cols-2">
      {(['organization', 'contact_name', 'email', 'phone', 'title'] as const).map((key) => <Field key={key} label={{ organization: 'Байгууллага', contact_name: 'Холбоо барих хүн', email: 'Имэйл', phone: 'Утас', title: 'Сэдвийн нэр' }[key]} required={key !== 'phone'} error={fields[key]} className={key === 'title' ? 'sm:col-span-2' : undefined}>{(id) => <Input id={id} required={key !== 'phone'} type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} minLength={key === 'title' ? 5 : key === 'organization' || key === 'contact_name' ? 2 : undefined} maxLength={{ organization: 200, contact_name: 120, email: 254, phone: 30, title: 300 }[key]} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />}</Field>)}
      <Field label="Дипломын төрөл" required error={fields.thesis_type}>{(id) => <Select id={id} required value={form.thesis_type} onChange={(e) => setForm({ ...form, thesis_type: e.target.value })}><option value="">Сонгоно уу</option>{data.thesis_types.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</Select>}</Field>
      {(['problem', 'expected_result'] as const).map((key) => <Field key={key} label={key === 'problem' ? 'Шийдвэрлэх асуудал' : 'Хүлээгдэж буй үр дүн'} error={fields[key]} className="sm:col-span-2">{(id) => <Textarea id={id} maxLength={4000} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />}</Field>)}
      <div hidden aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} /></label></div>
    </fieldset><Button type="submit" loading={!!busy}>Санал илгээх</Button></form>}</CardBody></Card>}
  </>
}

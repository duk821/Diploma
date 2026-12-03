'use client'

import Link from 'next/link'
import { useState } from 'react'
import { CheckCircle2, Plus } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { Badge, Button, Card, CardBody, CardHeader, Dialog, EmptyState, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Select, Table, Td, Textarea, Th } from '@/components/ui'
import { get, patch, post } from '@/lib/api'
import { MILESTONE_CODES } from '@/lib/labels'
import type { AcademicYear, Milestone, MilestoneCode } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatDate, formatScore } from '@/lib/utils'

export default function SettingsPage() {
  return (
    <RoleGate roles={['head', 'secretary']}>
      <PageHeader title="Тохиргоо" description="Хичээлийн жил, үе шат (milestone), шалгуур, комисс, хуваарь." />
      <div className="space-y-6">
        <Years />
        <Milestones />
      </div>
    </RoleGate>
  )
}

function Years() {
  const s = useAsync(() => get<{ academic_years: AcademicYear[] }>('/academic-years'))
  const { run, busy, fields } = useAction()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', semester: '1', start_date: '', end_date: '' })
  async function create() {
    const ok = await run('create', () => post('/academic-years', { ...form, semester: Number(form.semester) }), 'Хичээлийн жил нэмэгдлээ.')
    if (ok) {
      setOpen(false)
      s.reload()
    }
  }
  const [cfg, setCfg] = useState<{ id: number; divergence_pct: string; advisor_load_max: string; pass_pct: string; delta_max: string; letters: string; sa_min_credits: string; sa_min_gpa: string; sa_min_exam: string; sa_courses: string } | null>(null)
  async function saveCfg() {
    if (!cfg) return
    // «A=96» мөр бүрийг { letter, min } болгоно; буруу мөрийг API шалгана
    const letter_scale = cfg.letters.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const [letter, min] = l.split('=').map((x) => x.trim())
      return { letter, min: Number(min) }
    })
    const body = { divergence_pct: Number(cfg.divergence_pct), advisor_load_max: Number(cfg.advisor_load_max), pass_pct: Number(cfg.pass_pct), delta_max: Number(cfg.delta_max), letter_scale, sa_min_credits: Number(cfg.sa_min_credits), sa_min_gpa: Number(cfg.sa_min_gpa), sa_min_exam: Number(cfg.sa_min_exam), sa_courses: cfg.sa_courses }
    const ok = await run('cfg', () => patch(`/academic-years/${cfg.id}`, body), 'Тохиргоо хадгалагдлаа.')
    if (ok) {
      setCfg(null)
      s.reload()
    }
  }
  async function activate(id: number) {
    const ok = await run(`a${id}`, () => post(`/academic-years/${id}/activate`), 'Идэвхтэй улирал солигдлоо.')
    if (ok) window.location.reload() // бүх хуудасны өгөгдөл улирлаас хамаарна
  }
  return (
    <Card>
      <CardHeader title="Хичээлийн жил, улирал" description="Нэг л улирал идэвхтэй; сэдэв, төсөл, үнэлгээ идэвхтэй улиралд бүртгэгдэнэ." actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Нэмэх</Button>} />
      {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : !s.data?.academic_years.length ? (
        <EmptyState title="Хичээлийн жил алга" description="Эхлээд хичээлийн жил нэмээд идэвхжүүлнэ үү." />
      ) : (
        <Table>
          <thead><tr><Th>Жил</Th><Th>Улирал</Th><Th>Хугацаа</Th><Th className="text-right" title="Үнэлэгчдийн зөрүүний анхааруулах босго">δ</Th><Th className="text-right">Удирдагчийн ачаалал</Th><Th /></tr></thead>
          <tbody>
            {s.data.academic_years.map((y) => (
              <tr key={y.id}>
                <Td className="font-medium">{y.name}</Td>
                <Td>{y.semester === 1 ? 'Намар' : 'Хавар'}</Td>
                <Td>{formatDate(y.start_date)} – {formatDate(y.end_date)}</Td>
                <Td className="text-right tabular">{y.divergence_pct}%</Td>
                <Td className="text-right tabular">≤ {y.advisor_load_max}</Td>
                <Td className="whitespace-nowrap text-right">
                  <Button size="sm" variant="ghost" onClick={() => setCfg({ id: y.id, divergence_pct: String(y.divergence_pct), advisor_load_max: String(y.advisor_load_max), pass_pct: String(y.pass_pct), delta_max: String(y.delta_max), letters: y.letter_scale.map((l) => `${l.letter}=${l.min}`).join('\n'), sa_min_credits: String(y.sa_min_credits), sa_min_gpa: String(y.sa_min_gpa), sa_min_exam: String(y.sa_min_exam), sa_courses: y.sa_courses })}>Тохиргоо</Button>{' '}{y.is_active ? <Badge tone="green"><CheckCircle2 className="size-3" /> Идэвхтэй</Badge> : <Button size="sm" variant="secondary" loading={busy === `a${y.id}`} onClick={() => activate(y.id)}>Идэвхжүүлэх</Button>}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <Dialog open={cfg !== null} onClose={() => setCfg(null)} title="Улирлын тохиргоо" footer={<Button loading={busy === 'cfg'} onClick={saveCfg}>Хадгалах</Button>}>
        {cfg && (
          <div className="grid gap-4 sm:grid-cols-2">
            <h3 className="font-semibold sm:col-span-2">Өөрийн үнэлгээний босго</h3>
            {(['sa_min_credits', 'sa_min_gpa', 'sa_min_exam'] as const).map((key) => <Field key={key} label={{ sa_min_credits: 'Кредитийн доод хэмжээ', sa_min_gpa: 'ҮГД-ийн доод хэмжээ', sa_min_exam: 'Нэгдсэн шалгалтын босго' }[key]} error={fields[key]}>{(id) => <Input id={id} type="number" min={0} max={key === 'sa_min_gpa' ? 4 : key === 'sa_min_exam' ? 100 : 250} step={key === 'sa_min_gpa' ? '0.01' : '1'} value={cfg[key]} onChange={(e) => setCfg({ ...cfg, [key]: e.target.value })} />}</Field>)}
            <Field label="Холбоос хичээлүүд" error={fields.sa_courses} hint="Мөр бүрт: КОД Хичээлийн нэр. Хангаагүй бол анхааруулна, бүртгэлийг хориглохгүй." className="sm:col-span-2">{(id) => <Textarea id={id} maxLength={2000} value={cfg.sa_courses} onChange={(e) => setCfg({ ...cfg, sa_courses: e.target.value })} />}</Field>
            <Field label="Зөрүүний босго δ (%)" required error={fields.divergence_pct} hint="Үнэлэгчдийн оноо үүнээс их зөрвөл анхааруулна.">{(id) => <Input id={id} type="number" min={0} max={100} value={cfg.divergence_pct} onChange={(e) => setCfg({ ...cfg, divergence_pct: e.target.value })} />}</Field>
            <Field label="Удирдагчийн ачааллын хязгаар" required error={fields.advisor_load_max} hint="Хэтэрвэл анхааруулна, хориглохгүй.">{(id) => <Input id={id} type="number" min={1} value={cfg.advisor_load_max} onChange={(e) => setCfg({ ...cfg, advisor_load_max: e.target.value })} />}</Field>
            <Field label="Тэнцэх босго θ (%)" required error={fields.pass_pct} hint="Урьдчилсан хамгаалалтын оноо үүнээс бага бол «Хойшилсон».">{(id) => <Input id={id} type="number" min={0} max={100} value={cfg.pass_pct} onChange={(e) => setCfg({ ...cfg, pass_pct: e.target.value })} />}</Field>
            <Field label="Δmax (оноо)" required error={fields.delta_max} hint="Эрхлэгчийн тохируулгын дээд хэмжээ. 0 = идэвхгүй.">{(id) => <Input id={id} type="number" min={0} max={20} value={cfg.delta_max} onChange={(e) => setCfg({ ...cfg, delta_max: e.target.value })} />}</Field>
            <Field label="Үсгэн шатлал" required error={fields.letter_scale} hint="Мөр бүрт «Үсэг=доод оноо», 0 заавал. Тулгасан/батлагдсан үед θ ба шатлал түгжээтэй." className="sm:col-span-2">{(id) => <Textarea id={id} rows={6} value={cfg.letters} onChange={(e) => setCfg({ ...cfg, letters: e.target.value })} className="font-mono" />}</Field>
            <Field label="Өөрийн үнэлгээ: доод кредит" required error={fields.sa_min_credits}>{(id) => <Input id={id} type="number" min={0} max={250} value={cfg.sa_min_credits} onChange={(e) => setCfg({ ...cfg, sa_min_credits: e.target.value })} />}</Field>
            <Field label="Доод ҮГД" required error={fields.sa_min_gpa}>{(id) => <Input id={id} type="number" step="0.01" min={0} max={4} value={cfg.sa_min_gpa} onChange={(e) => setCfg({ ...cfg, sa_min_gpa: e.target.value })} />}</Field>
            <Field label="Нэгдсэн шалгалтын доод оноо" required error={fields.sa_min_exam}>{(id) => <Input id={id} type="number" min={0} max={100} value={cfg.sa_min_exam} onChange={(e) => setCfg({ ...cfg, sa_min_exam: e.target.value })} />}</Field>
            <Field label="Холбоос хичээл" error={fields.sa_courses} hint="Мөр бүрт «КОД Нэр». Хангаагүй бол системийг хаахгүй, бүртгэлийн жагсаалтад анхааруулга гарна." className="sm:col-span-2">{(id) => <Textarea id={id} rows={3} value={cfg.sa_courses} onChange={(e) => setCfg({ ...cfg, sa_courses: e.target.value })} className="font-mono" />}</Field>
          </div>
        )}
      </Dialog>
      <Dialog open={open} onClose={() => setOpen(false)} title="Хичээлийн жил нэмэх" footer={<Button loading={busy === 'create'} onClick={create}>Хадгалах</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Хичээлийн жил" required error={fields.name} hint="2025-2026">{(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
          <Field label="Улирал" required>{(id) => <Select id={id} value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })}><option value="1">Намар</option><option value="2">Хавар</option></Select>}</Field>
          <Field label="Эхлэх" required error={fields.start_date}>{(id) => <Input id={id} type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />}</Field>
          <Field label="Дуусах" required error={fields.end_date}>{(id) => <Input id={id} type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />}</Field>
        </div>
      </Dialog>
    </Card>
  )
}

function Milestones() {
  const s = useAsync(() => get<{ milestones: Milestone[]; total_max_score: number; structure_ok: boolean }>('/milestones'))
  const { run, busy, fields } = useAction()
  const [editing, setEditing] = useState<Milestone | 'new' | null>(null)
  const [form, setForm] = useState({ code: 'insp1' as MilestoneCode, name: '', sort_order: '1', max_score: '', start_date: '', due_date: '', room: '', quorum: '' })
  const used = new Set((s.data?.milestones ?? []).map((m) => m.code))

  function open(m: Milestone | 'new') {
    setEditing(m)
    if (m === 'new') {
      const next = MILESTONE_CODES.find((c) => !used.has(c.code)) ?? MILESTONE_CODES[0]
      setForm({ code: next.code, name: next.label, sort_order: String(MILESTONE_CODES.indexOf(next) + 1), max_score: '', start_date: '', due_date: '', room: '', quorum: '' })
    } else setForm({ code: m.code, name: m.name, sort_order: String(m.sort_order), max_score: String(m.max_score), start_date: m.start_date ?? '', due_date: m.due_date ?? '', room: m.room ?? '', quorum: String(m.quorum) })
  }
  async function save() {
    const body = { name: form.name, sort_order: Number(form.sort_order), max_score: Number(form.max_score), start_date: form.start_date || null, due_date: form.due_date || null, room: form.room, quorum: form.quorum ? Number(form.quorum) : undefined }
    const ok = await run('save', () => (editing === 'new' ? post('/milestones', { ...body, code: form.code }) : patch(`/milestones/${(editing as Milestone).id}`, body)), 'Хадгалагдлаа.')
    if (ok) {
      setEditing(null)
      s.reload()
    }
  }
  async function toggle(m: Milestone) {
    const ok = await run(`o${m.id}`, () => patch(`/milestones/${m.id}`, { is_open: !m.is_open }), m.is_open ? 'Үзлэг хаагдлаа (оноо, материал түгжигдэнэ).' : 'Үзлэг нээгдлээ.')
    if (ok) s.reload()
  }

  return (
    <Card>
      <CardHeader title="Үе шат (milestone)" description="Нийт дээд оноо 100 байх ёстой." actions={used.size < MILESTONE_CODES.length && <Button size="sm" icon={<Plus className="size-4" />} onClick={() => open('new')}>Нэмэх</Button>} />
      {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : (
        <>
          {s.data && !s.data.structure_ok && <CardBody><Notice tone="amber">Онооны бүтцийн нийлбэр {formatScore(s.data.total_max_score)} байна — 100 болгоно уу.</Notice></CardBody>}
          {!s.data?.milestones.length ? <EmptyState title="Үе шат нэмээгүй" /> : (
            <Table>
              <thead><tr><Th>Үе шат</Th><Th className="text-right">Дээд оноо</Th><Th>Хугацаа</Th><Th>Шалгуур</Th><Th>Комисс</Th><Th className="text-right">Квор</Th><Th>Төлөв</Th><Th /></tr></thead>
              <tbody>
                {s.data.milestones.map((m) => (
                  <tr key={m.id}>
                    <Td><Link href={`/settings/milestones/${m.id}`} className="font-medium text-brand-700 hover:underline">{m.name}</Link></Td>
                    <Td className="text-right tabular">{formatScore(m.max_score)}</Td>
                    <Td>{formatDate(m.due_date)}{m.room && ` · ${m.room}`}</Td>
                    <Td>{m.code === 'review' ? 'хувиар' : m.criteria.length}</Td>
                    <Td>{m.committee.length}</Td>
                    <Td className="text-right tabular">{m.quorum} багш</Td>
                    <Td><Badge tone={m.is_open ? 'green' : 'slate'}>{m.is_open ? 'Нээлттэй' : 'Хаагдсан'}</Badge></Td>
                    <Td className="whitespace-nowrap text-right">
                      <Button variant="ghost" size="sm" onClick={() => open(m)}>Засах</Button>
                      <Button variant="ghost" size="sm" loading={busy === `o${m.id}`} onClick={() => toggle(m)}>{m.is_open ? 'Хаах' : 'Нээх'}</Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </>
      )}
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Үе шат нэмэх' : 'Үе шат засах'} footer={<Button loading={busy === 'save'} onClick={save}>Хадгалах</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          {editing === 'new' && (
            <Field label="Төрөл" required className="sm:col-span-2">
              {(id) => (
                <Select id={id} value={form.code} onChange={(e) => { const c = MILESTONE_CODES.find((x) => x.code === e.target.value)!; setForm({ ...form, code: c.code, name: c.label, sort_order: String(MILESTONE_CODES.indexOf(c) + 1) }) }}>
                  {MILESTONE_CODES.filter((c) => !used.has(c.code)).map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </Select>
              )}
            </Field>
          )}
          <Field label="Нэр" required error={fields.name}>{(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
          <Field label="Дээд оноо" required error={fields.max_score}>{(id) => <Input id={id} type="number" value={form.max_score} onChange={(e) => setForm({ ...form, max_score: e.target.value })} />}</Field>
          <Field label="Дараалал" error={fields.sort_order}>{(id) => <Input id={id} type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} />}</Field>
          <Field label="Квор (багш)" error={fields.quorum} hint={editing === 'new' ? 'Хоосон бол анхдагч: хамгаалалт 3, шүүмж 1, бусад 2.' : 'Зөвхөн мэдээлэл: хэдэн багш үнэлэх ёстой.'}>{(id) => <Input id={id} type="number" min={1} value={form.quorum} onChange={(e) => setForm({ ...form, quorum: e.target.value })} />}</Field>
          <Field label="Танхим" error={fields.room}>{(id) => <Input id={id} value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} />}</Field>
          <Field label="Эхлэх" error={fields.start_date}>{(id) => <Input id={id} type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />}</Field>
          <Field label="Дуусах" error={fields.due_date}>{(id) => <Input id={id} type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />}</Field>
        </div>
      </Dialog>
    </Card>
  )
}

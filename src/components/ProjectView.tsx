'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import { CheckCircle2, Download, FileUp, MessageSquare, Pencil, Send, Sparkles, Trash2, UserMinus, UserPlus, UserRoundCog, XCircle } from 'lucide-react'
import { del, get, patch, post, put } from '@/lib/api'
import { DECISION_LABEL, PROJECT_STATUS, RECORD_STATUS } from '@/lib/labels'
import type { AiEngine, Decision, ProjectDetail, ProjectEvaluation, ProtocolNote, Submission, SubmissionComment, User } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatDate, formatDateTime, formatScore, toTen } from '@/lib/utils'
import { isSecretary, useUser } from './auth'
import { AiReport } from './AiReport'
import { DefenseCards } from './DefenseCards'
import { TopicFields, topicInput, type TopicInput } from './TopicForm'
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, Dialog, EmptyState, Field, InfoRow, Input, Notice, ProgressBar, Select, Table, Tabs, Td, Textarea, Th } from './ui'

const EDITABLE = ['draft', 'revision_requested', 'rejected']
type WithWarning = ProjectDetail & { warning?: string | null }
const TEACHER_ROLES = ['advisor', 'head', 'secretary']
const MIME = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation']

/** Төслийн бүрэн хуудас. Үйлдэл бүр API-ийн access-ээр харагдана (API өөрөө дахин шалгана). */
export function ProjectView({ detail, onChange, onDeleted }: { detail: ProjectDetail; onChange: (d: ProjectDetail) => void; onDeleted?: () => void }) {
  const user = useUser()
  const { project: p, access } = detail
  const status = PROJECT_STATUS[p.status]
  const manager = user.role === 'head' || user.role === 'secretary'
  const student = user.role === 'student'
  const [warning, setWarning] = useState<string | null>(null)
  // Сервер ачааллын анхааруулга буцаавал хадгалж харуулна (хориглохгүй).
  const changed = (d: WithWarning) => {
    setWarning(d.warning ?? null)
    onChange(d)
  }
  const [tab, setTab] = useState<'scores' | 'review' | 'info'>('scores')
  const info = (
      <Card>
        <CardHeader
          title={p.title}
          description={p.title_en ?? undefined}
          actions={
            <>
              {manager && p.status === 'approved' && <AdvisorButton detail={detail} onChange={changed} />}
              <Badge tone={status.tone} dot>{status.label}</Badge>
            </>
          }
        />
        <CardBody>
          <dl className="divide-y divide-slate-100">
            <InfoRow label="Төрөл">{p.thesis_type_name} ({p.min_members}–{p.max_members} гишүүн)</InfoRow>
            <InfoRow label="Сэдэв санал болгосон">{p.proposed_by_name}{p.proposed_by_role === 'student' && ' (оюутны сэдэв)'}</InfoRow>
            <InfoRow label="Ментор багш">{p.advisor_name ?? 'Тэнхим батлахад томилогдоно'}</InfoRow>
            {p.submitted_at && <InfoRow label="Илгээсэн">{formatDateTime(p.submitted_at)}</InfoRow>}
            {p.decision_comment && <InfoRow label="Тэнхимийн тайлбар">{p.decision_comment}</InfoRow>}
            <InfoRow label="Repository">
              <span className="flex flex-wrap items-center gap-2">
                {p.repo_url ? <a href={p.repo_url} target="_blank" rel="noreferrer" className="break-all text-brand-700 hover:underline">{p.repo_url}</a> : <span className="text-slate-500">Холбоос оруулаагүй (GitHub, Hugging Face Spaces г.м)</span>}
                {(access.is_member || access.is_advisor || access.is_staff) && <RepoButton detail={detail} onChange={onChange} />}
              </span>
            </InfoRow>
          </dl>
        </CardBody>
      </Card>
  )
  // Оюутны батлагдсан төсөл: дэд цэсээр (Оноо · Шүүмж · Ерөнхий мэдээлэл).
  if (student && p.status === 'approved') {
    return (
      <div className="space-y-6">
        <Tabs label="Миний төсөл" value={tab} onChange={setTab} items={[{ value: 'scores', label: 'Оноо' }, { value: 'review', label: 'Шүүмж' }, { value: 'info', label: 'Ерөнхий мэдээлэл' }]} />
        {tab === 'scores' && <ScoresCard detail={detail} compact />}
        {tab === 'review' && <ReviewCard detail={detail} onChange={onChange} canAssign={isSecretary(user)} />}
        {tab === 'info' && (
          <>
            {info}
            <TeamCard detail={detail} onChange={onChange} onDeleted={onDeleted} />
            {detail.schedule.length > 0 && <ScheduleCard detail={detail} />}
          </>
        )}
      </div>
    )
  }
  return (
    <div className="space-y-6">
      {warning && <Notice tone="amber" title="Ментор багшийн ачаалал">{warning}</Notice>}
      {info}

      <TeamCard detail={detail} onChange={onChange} onDeleted={onDeleted} />
      {manager && p.cancel_requested_at && <CancelDecisionCard detail={detail} onChange={onChange} onDeleted={onDeleted} />}
      {manager && p.status === 'submitted' && <DecisionCard detail={detail} onChange={changed} />}
      {!student && <DecisionsCard detail={detail} />}

      {p.status === 'approved' && (
        <>
          <ScoresCard detail={detail} compact={student} />
          {/* Оюутанд: үнэлгээ, зөвлөмж, батлалт «Үнэлгээ, зөвлөмж» цэсэнд; материал «Үзлэг, даалгавар»-т */}
          {!student && <DefenseCards projectId={p.id} isMember={access.is_member} isAdvisor={access.is_advisor} />}
          {!student && <EvaluationsCard projectId={p.id} />}
          <ReviewCard detail={detail} onChange={onChange} canAssign={isSecretary(user)} />
          {detail.schedule.length > 0 && <ScheduleCard detail={detail} />}
          {!student && <SubmissionsCard projectId={p.id} canUpload={access.is_member} />}
          {!student && <ProtocolCard projectId={p.id} />}
        </>
      )}
    </div>
  )
}

function ScheduleCard({ detail }: { detail: ProjectDetail }) {
  return (
    <Card>
      <CardHeader title="Хуваарь" />
      <CardBody>
        <ul className="space-y-1 text-sm">
          {detail.schedule.map((s) => (
            <li key={s.id}>
              <span className="font-medium">{s.milestone_name}</span> — {formatDateTime(s.starts_at)}
              {s.room && ` · ${s.room} тоот`}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}

function TeamCard({ detail, onChange, onDeleted }: { detail: ProjectDetail; onChange: (d: ProjectDetail) => void; onDeleted?: () => void }) {
  const user = useUser()
  const { project: p, access } = detail
  const { run, busy, fields } = useAction()
  const [code, setCode] = useState('')
  const [confirm, setConfirm] = useState<'submit' | 'delete' | null>(null)
  const [topicForm, setTopicForm] = useState<TopicInput | null>(null)
  const ownTopic = p.proposed_by_role === 'student'
  const returned = p.status === 'revision_requested' || p.status === 'rejected'
  const editable = EDITABLE.includes(p.status)
  // Тэнхим (эрхлэгч, нарийн бичиг) аль ч төлөвт гишүүн нэмж, хасна (баг бүрдүүлэх)
  const staff = access.is_staff
  const canManage = (access.is_leader && editable) || staff
  const canCancel = access.is_leader
  // Сэдвийн сангийн сэдэв эзэмшиж байвал шууд биш, тэнхимд цуцлах хүсэлт илгээнэ (өөрийн сэдвийг шууд цуцална)
  const needsRequest = !ownTopic && ['submitted', 'revision_requested', 'approved'].includes(p.status)
  const [reason, setReason] = useState<string | null>(null)
  const team = p.members.length > 1 || (canManage && p.max_members > 1)
  const tooFew = p.members.length < p.min_members

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const r = await run('add', () => post<ProjectDetail>(`/projects/${p.id}/members`, { student_code: code }), 'Гишүүн нэмэгдлээ.')
    if (r) {
      onChange(r)
      setCode('')
    }
  }
  async function remove(studentId: number) {
    const r = await run(`rm${studentId}`, () => del<ProjectDetail | { project: null }>(`/projects/${p.id}/members/${studentId}`), 'Хасагдлаа.')
    if (!r) return
    if ('access' in r) onChange(r)
    else onDeleted?.() // өөрөө гарсан
  }
  async function submit() {
    const r = await run('submit', () => post<ProjectDetail>(`/projects/${p.id}/resubmit`), 'Хүсэлт тэнхимд дахин илгээгдлээ.')
    setConfirm(null)
    if (r) onChange(r)
  }
  async function openTopicEdit() {
    const r = await run('topic', () => get<{ topic: Parameters<typeof topicInput>[0] }>(`/topics/${p.topic_id}`))
    if (r) setTopicForm(topicInput(r.topic))
  }
  async function saveTopic() {
    if (!topicForm) return
    const r = await run('topic', async () => (await patch(`/topics/${p.topic_id}`, topicForm), get<ProjectDetail>(`/projects/${p.id}`)), 'Сэдэв хадгалагдлаа.')
    if (r) {
      setTopicForm(null)
      onChange(r)
    }
  }
  async function requestCancel() {
    const r = await run('cancel', () => post<ProjectDetail>(`/projects/${p.id}/cancel-request`, { reason }), 'Цуцлах хүсэлт тэнхимд илгээгдлээ.')
    if (r) {
      setReason(null)
      onChange(r)
    }
  }
  async function remove_project() {
    // 204 хариу undefined тул амжилтыг true-оор тэмдэглэнэ (алдаа гарвал run undefined буцаана).
    const ok = await run('delete', async () => (await del(`/projects/${p.id}`), true), 'Төсөл устгагдлаа.')
    setConfirm(null)
    if (ok) onDeleted?.()
  }

  // Ганц гүйцэтгэгчтэй, үйлдэлгүй үед карт хэрэггүй (нэр нь хэдийнэ мэдэгдэж байгаа).
  if (!team && !canCancel) return null
  return (
    <Card>
      <CardHeader
        title={team ? 'Баг' : 'Гүйцэтгэгч'}
        description={team ? `${p.members.length} / ${p.max_members} гишүүн` : undefined}
        actions={
          canCancel && (
            <>
              {needsRequest ? (
                <Button variant="danger" size="sm" icon={<XCircle className="size-4" />} disabled={!!p.cancel_requested_at} onClick={() => setReason('')}>
                  {p.cancel_requested_at ? 'Цуцлах хүсэлт илгээсэн' : 'Сэдэв цуцлах хүсэлт'}
                </Button>
              ) : (
                <Button variant="danger" size="sm" icon={<Trash2 className="size-4" />} onClick={() => setConfirm('delete')}>
                  {p.status === 'submitted' ? 'Хүсэлт цуцлах' : p.status === 'approved' ? 'Сэдэв цуцлах' : 'Устгах'}
                </Button>
              )}
              {canManage && ownTopic && returned && (
                <Button variant="secondary" size="sm" icon={<Pencil className="size-4" />} loading={busy === 'topic'} onClick={openTopicEdit}>
                  Сэдэв засах
                </Button>
              )}
              {canManage && returned && (
                <Button size="sm" icon={<Send className="size-4" />} disabled={tooFew} onClick={() => setConfirm('submit')}>
                  Дахин илгээх
                </Button>
              )}
            </>
          )
        }
      />
      <CardBody className="space-y-4">
        {access.is_member && p.cancel_requested_at && <Notice tone="amber" title="Цуцлах хүсэлт тэнхимд очсон">Тэнхим зөвшөөрвөл төсөл цуцлагдаж, сэдэв бусдад нээгдэнэ. Шалтгаан: {p.cancel_reason}</Notice>}
        {access.is_member && p.status === 'submitted' && <Notice tone="blue">Хүсэлт тэнхимд очсон. Шийдвэр гартал багийн бүрэлдэхүүнийг өөрчлөхгүй.</Notice>}
        {access.is_member && p.status === 'revision_requested' && (
          <Notice tone="amber">
            Тэнхим засвар хүссэн. Тайлбарыг үзэж {ownTopic ? 'сэдэв, багаа' : 'багаа'} засаад дахин илгээнэ үү.
            {tooFew && ` Хамгийн багадаа ${p.min_members} гишүүн шаардлагатай.`}
          </Notice>
        )}
        {access.is_member && p.status === 'rejected' && <Notice tone="red">Хүсэлт татгалзагдсан. Засаад дахин илгээх эсвэл устгаад өөр сэдэв сонгоно уу.</Notice>}
        <ul className="divide-y divide-slate-100">
          {p.members.map((m) => (
            <li key={m.student_id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span>
                <span className="font-medium">{m.full_name}</span> <span className="text-slate-500">{m.student_code}</span>
                {team && m.is_leader && <Badge tone="navy" className="ml-2">Ахлагч</Badge>}
              </span>
              {!m.is_leader && (staff || (editable && (access.is_leader || m.student_id === user.id))) && (
                <Button variant="ghost" size="sm" loading={busy === `rm${m.student_id}`} icon={<UserMinus className="size-4" />} onClick={() => remove(m.student_id)}>
                  {m.student_id === user.id ? 'Гарах' : 'Хасах'}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {canManage && p.members.length < p.max_members && (
          <form onSubmit={add} className="flex flex-wrap items-end gap-2">
            <Field label="Гишүүн нэмэх (оюутны код)" error={fields.student_code} className="min-w-56 flex-1">
              {(id) => <Input id={id} value={code} onChange={(e) => setCode(e.target.value)} placeholder="B21FA0002" className="uppercase" />}
            </Field>
            <Button type="submit" variant="secondary" loading={busy === 'add'} icon={<UserPlus className="size-4" />} disabled={!code.trim()}>
              Нэмэх
            </Button>
          </form>
        )}
      </CardBody>
      <ConfirmDialog
        open={confirm === 'submit'}
        title="Хүсэлтийг дахин илгээх үү?"
        description="Илгээсний дараа тэнхим шийдвэр гаргах хүртэл сэдэв, багийн бүрэлдэхүүнийг өөрчлөхгүй."
        confirmLabel="Илгээх"
        loading={busy === 'submit'}
        onConfirm={submit}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        title={p.status === 'submitted' ? 'Хүсэлтийг цуцлах уу?' : p.status === 'approved' ? 'Сэдвээ цуцлах уу?' : 'Төслийг устгах уу?'}
        description={`Хүсэлт${team ? ', баг' : ''}${ownTopic ? ', таны санал болгосон сэдэв' : ''}${p.status === 'approved' ? ', оноо, илгээсэн материал' : ''} устгагдана. Буцаах боломжгүй. Дараа нь өөр сэдэв сонгож эсвэл шинээр санал болгож болно.`}
        confirmLabel={p.status === 'submitted' ? 'Цуцлах' : 'Устгах'}
        confirmVariant="danger"
        loading={busy === 'delete'}
        onConfirm={remove_project}
        onClose={() => setConfirm(null)}
      />
      <Dialog
        open={reason !== null}
        onClose={() => setReason(null)}
        title="Сэдэв цуцлах хүсэлт"
        footer={<Button variant="danger" loading={busy === 'cancel'} disabled={!reason?.trim()} onClick={requestCancel}>Хүсэлт илгээх</Button>}
      >
        <p className="mb-3 text-sm text-slate-600">Сэдвийн сангаас сонгосон сэдвийг тэнхим зөвшөөрсний дараа цуцлана. Зөвшөөрвөл төсөл{p.status === 'approved' ? ', оноо, материал' : ''} устаж, сэдэв бусдад нээгдэнэ.</p>
        <Field label="Шалтгаан" required error={fields.reason}>
          {(id) => <Textarea id={id} rows={3} maxLength={1000} value={reason ?? ''} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </Dialog>
      <Dialog
        open={topicForm !== null}
        onClose={() => setTopicForm(null)}
        size="lg"
        title="Сэдэв засах"
        footer={<Button loading={busy === 'topic'} onClick={saveTopic}>Хадгалах</Button>}
      >
        {topicForm && <TopicFields form={topicForm} setForm={setTopicForm} fields={fields} />}
      </Dialog>
    </Card>
  )
}

/** Тэнхимийн багш нар (ментор багш сонгоход). /users нь эрхлэгч, нарийн бичигт нээлттэй. */
export function useTeachers() {
  return useAsync(() => get<{ users: User[] }>('/users?active=true').then((r) => r.users.filter((u) => TEACHER_ROLES.includes(u.role))))
}

/** Тэнхим: оюутны сэдэв цуцлах хүсэлтийг шийднэ. */
function CancelDecisionCard({ detail, onChange, onDeleted }: { detail: ProjectDetail; onChange: (d: ProjectDetail) => void; onDeleted?: () => void }) {
  const p = detail.project
  const { run, busy } = useAction()
  const [confirm, setConfirm] = useState(false)
  async function decide(approve: boolean) {
    const r = await run(approve ? 'yes' : 'no', () => post<ProjectDetail | { project: null }>(`/projects/${p.id}/cancel-decision`, { approve }), approve ? 'Төсөл цуцлагдлаа.' : 'Хүсэлт татгалзагдлаа.')
    setConfirm(false)
    if (!r) return
    if ('access' in r) onChange(r)
    else onDeleted?.()
  }
  return (
    <Card>
      <CardHeader
        title="Сэдэв цуцлах хүсэлт"
        description={`${formatDateTime(p.cancel_requested_at!)} · ${p.cancel_reason ?? ''}`}
        actions={
          <>
            <Button variant="secondary" size="sm" loading={busy === 'no'} onClick={() => decide(false)}>Татгалзах</Button>
            <Button variant="danger" size="sm" icon={<CheckCircle2 className="size-4" />} onClick={() => setConfirm(true)}>Зөвшөөрөх</Button>
          </>
        }
      />
      <ConfirmDialog
        open={confirm}
        title="Цуцлахыг зөвшөөрөх үү?"
        description="Төсөл, баг, оноо, илгээсэн материал устаж, сэдэв дахин нээлттэй болно. Буцаах боломжгүй."
        confirmLabel="Зөвшөөрөх"
        confirmVariant="danger"
        loading={busy === 'yes'}
        onConfirm={() => decide(true)}
        onClose={() => setConfirm(false)}
      />
    </Card>
  )
}

function DecisionCard({ detail, onChange }: { detail: ProjectDetail; onChange: (d: WithWarning) => void }) {
  const p = detail.project
  const ownTopic = p.proposed_by_role === 'student'
  const teachers = useTeachers()
  const { run, busy, fields } = useAction()
  const [open, setOpen] = useState<Decision | null>(null)
  const [comment, setComment] = useState('')
  const [advisor, setAdvisor] = useState('')
  async function decide(decision: Decision) {
    const body = { decision, comment: comment || undefined, advisor_id: decision === 'approved' && advisor ? Number(advisor) : undefined }
    const r = await run(decision, () => post<WithWarning>(`/projects/${p.id}/decision`, body), `Шийдвэр: ${DECISION_LABEL[decision]}`)
    if (r) {
      setOpen(null)
      onChange(r)
    }
  }
  return (
    <Card>
      <CardHeader
        title="Тэнхимийн шийдвэр"
        description={ownTopic ? 'Оюутны санал болгосон сэдэв: батлахад ментор багш заавал сонгоно.' : 'Ментор багш сонгоогүй бол сэдвийг санал болгосон багш ментор багш болно.'}
        actions={
          <>
            <Button variant="danger" size="sm" icon={<XCircle className="size-4" />} onClick={() => setOpen('rejected')}>Татгалзах</Button>
            <Button variant="secondary" size="sm" onClick={() => setOpen('revision_requested')}>Засвар хүсэх</Button>
            <Button size="sm" icon={<CheckCircle2 className="size-4" />} onClick={() => setOpen('approved')}>Батлах</Button>
          </>
        }
      />
      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open ? DECISION_LABEL[open] : ''}
        footer={<Button loading={busy === open} disabled={open === 'approved' && ownTopic && !advisor} onClick={() => open && decide(open)}>Хадгалах</Button>}
      >
        <div className="space-y-4">
          {open === 'approved' && (
            <Field label="Ментор багш" required={ownTopic} error={fields.advisor_id} hint={ownTopic ? undefined : `Хоосон бол ${p.proposed_by_name}.`}>
              {(fid) => (
                <Select id={fid} value={advisor} onChange={(e) => setAdvisor(e.target.value)}>
                  <option value="">{ownTopic ? 'Сонгох…' : 'Сэдвийн багш'}</option>
                  {(teachers.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                </Select>
              )}
            </Field>
          )}
          <Field label="Тайлбар" required={open !== 'approved'} error={fields.comment} hint="Оюутанд харагдана.">
            {(fid) => <Textarea id={fid} value={comment} onChange={(e) => setComment(e.target.value)} />}
          </Field>
        </div>
      </Dialog>
    </Card>
  )
}

/** Батлагдсан төслийн ментор багш солих (тэнхим). */
function RepoButton({ detail, onChange }: { detail: ProjectDetail; onChange: (d: ProjectDetail) => void }) {
  const p = detail.project
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState(p.repo_url ?? '')
  const { run, busy, fields } = useAction()
  async function save() {
    const r = await run('repo', () => patch<ProjectDetail>(`/projects/${p.id}/repo`, { repo_url: url.trim() }), 'Холбоос хадгалагдлаа.')
    if (r) {
      setOpen(false)
      onChange(r)
    }
  }
  return (
    <>
      <Button variant="secondary" size="sm" icon={<Pencil className="size-4" />} onClick={() => setOpen(true)}>{p.repo_url ? 'Засах' : 'Холбоос оруулах'}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Repository холбоос" footer={<Button loading={busy === 'repo'} onClick={save}>Хадгалах</Button>}>
        <Field label="Холбоос" hint="Бүтэн диплом, код, demo (жишээ: https://github.com/…, https://huggingface.co/spaces/…). Хоосон орхивол арилгана." error={fields.repo_url}>
          {(fid) => <Input id={fid} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />}
        </Field>
      </Dialog>
    </>
  )
}

function AdvisorButton({ detail, onChange }: { detail: ProjectDetail; onChange: (d: WithWarning) => void }) {
  const p = detail.project
  const [open, setOpen] = useState(false)
  const [advisor, setAdvisor] = useState(String(p.advisor_id ?? ''))
  const teachers = useTeachers()
  const { run, busy, fields } = useAction()
  async function save() {
    const r = await run('advisor', () => patch<WithWarning>(`/projects/${p.id}/advisor`, { advisor_id: Number(advisor) }), 'Ментор багш солигдлоо.')
    if (r) {
      setOpen(false)
      onChange(r)
    }
  }
  return (
    <>
      <Button variant="secondary" size="sm" icon={<UserRoundCog className="size-4" />} onClick={() => setOpen(true)}>Ментор багш солих</Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Ментор багш солих"
        footer={<Button loading={busy === 'advisor'} disabled={!advisor || advisor === String(p.advisor_id)} onClick={save}>Хадгалах</Button>}
      >
        <Field label="Ментор багш" required error={fields.advisor_id}>
          {(fid) => (
            <Select id={fid} value={advisor} onChange={(e) => setAdvisor(e.target.value)}>
              <option value="">Сонгох…</option>
              {(teachers.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </Select>
          )}
        </Field>
      </Dialog>
    </>
  )
}

/** Тэнхимийн шийдвэр, батлалтын түүх (багш нарт төслийн хуудсанд, оюутанд «Үнэлгээ, зөвлөмж» цэсэнд). */
export function DecisionsCard({ detail }: { detail: ProjectDetail }) {
  if (!detail.decisions.length) return null
  return (
    <Card>
      <CardHeader title="Шийдвэр, батлалт" />
      <CardBody>
        <ul className="space-y-3">
          {detail.decisions.map((d, i) => (
            <li key={i} className="text-sm">
              <span className="font-medium">{DECISION_LABEL[d.decision]}</span> · {d.decided_by_name} · <span className="text-slate-500">{formatDateTime(d.created_at)}</span>
              {d.comment && <p className="mt-1 whitespace-pre-line text-slate-600">{d.comment}</p>}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}

function ScoresCard({ detail, compact }: { detail: ProjectDetail; compact?: boolean }) {
  const p = detail.project
  // Оюутанд шүүмжийн хуудас шиг: үе шат бүрийн оноо, хувь, нийт дүн
  if (compact) return (
    <Card>
      <CardHeader title="Оноо" description={p.missing_count ? `${p.missing_count} үе шатны оноо хараахан гараагүй` : 'Бүх үе шатны оноо гарсан'} />
      <CardBody className="space-y-3">
        {detail.milestone_scores.map((m) => (
          <div key={m.milestone_id} className="flex items-center gap-4 text-sm">
            <span className="w-48 shrink-0">{m.name}<span className="block text-xs text-slate-500">дүнд {m.points == null ? '—' : formatScore(m.points)} / {formatScore(m.max_score)}</span></span>
            <ProgressBar className="h-2" value={Number(m.points ?? 0)} max={Number(m.max_score)} tone="green" />
            <span className="w-24 shrink-0 text-right tabular"><b>{formatScore(toTen(m.points, m.max_score))}</b> / 10</span>
          </div>
        ))}
        <div className="flex items-center justify-between border-t border-line pt-3">
          <span className="font-semibold text-heading">Нийт</span>
          <span className="font-display text-2xl font-semibold tabular">{formatScore(p.total_points)} <span className="text-base text-slate-500">/ {formatScore(p.max_points)}</span></span>
        </div>
      </CardBody>
    </Card>
  )
  return (
    <Card>
      <CardHeader title="Оноо" description={`Нийт ${formatScore(p.total_points)} / ${formatScore(p.max_points)}${p.missing_count ? ` · ${p.missing_count} үе шат дутуу` : ''}`} />
      <Table>
        <thead>
          <tr><Th>Үе шат</Th><Th className="text-right">Дээд</Th><Th className="text-right">Оноо</Th><Th className="text-right">Үнэлэгч</Th><Th className="text-right">Зөрүү</Th></tr>
        </thead>
        <tbody>
          {detail.milestone_scores.map((m) => (
            <tr key={m.milestone_id}>
              <Td>{m.name}</Td>
              <Td className="text-right tabular">{formatScore(m.max_score)}</Td>
              <Td className="text-right tabular font-medium">{formatScore(m.points)}</Td>
              <Td className="text-right tabular">
                {m.evaluator_count}
              </Td>
              <Td className="text-right tabular">
                {m.spread_pct === null ? '—' : `${formatScore(m.spread_pct)}%`}
                {m.spread_pct !== null && Number(m.spread_pct) > m.divergence_pct && <Badge tone="red" className="ml-2">δ &gt; {m.divergence_pct}%</Badge>}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  )
}

export function EvaluationsCard({ projectId }: { projectId: number }) {
  const user = useUser()
  const s = useAsync(() => get<{ evaluations: ProjectEvaluation[] }>(`/projects/${projectId}/evaluations`), [projectId])
  const { run, busy } = useAction()
  const list = s.data?.evaluations ?? []
  async function reopen(id: number) {
    const ok = await run(`re${id}`, () => post(`/evaluations/${id}/reopen`), 'Үнэлгээ засварт нээгдлээ.')
    if (ok) s.reload()
  }
  return (
    <Card>
      <CardHeader title="Үнэлгээ, зөвлөмж" />
      <CardBody>
        {list.length === 0 ? (
          <p className="text-sm text-slate-500">Илгээсэн үнэлгээ алга.</p>
        ) : (
          <ul className="space-y-4">
            {list.map((e) => (
              <li key={e.id} className="text-sm">
                <p>
                  <span className="font-medium">{e.milestone_name}</span> · {e.evaluator_name} ·{' '}
                  <Badge tone={RECORD_STATUS[e.status].tone}>{RECORD_STATUS[e.status].label}</Badge>
                  {e.total != null && <span className="ml-2 tabular">{formatScore(toTen(e.total, e.max_total))} / 10</span>}
                  {isSecretary(user) && e.status === 'submitted' && (
                    <Button variant="ghost" size="sm" className="ml-2" loading={busy === `re${e.id}`} onClick={() => reopen(e.id)}>Засварт нээх</Button>
                  )}
                </p>
                {e.feedback && <p className="mt-1 whitespace-pre-line text-slate-600">{e.feedback}</p>}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  )
}

function ReviewCard({ detail, onChange, canAssign }: { detail: ProjectDetail; onChange: (d: ProjectDetail) => void; canAssign: boolean }) {
  const r = detail.review
  const { run, busy } = useAction()
  const [open, setOpen] = useState(false)
  const [reviewerId, setReviewerId] = useState('')
  const [due, setDue] = useState('')
  const candidates = useAsync(
    () => (open ? get<{ users: User[] }>('/users?active=true') : Promise.resolve({ users: [] as User[] })),
    [open],
  )
  const options = (candidates.data?.users ?? []).filter((u) => ['reviewer', 'advisor', 'head'].includes(u.role) && u.id !== detail.project.advisor_id)
  async function assign() {
    const ok = await run('assign', () => put(`/projects/${detail.project.id}/review`, { reviewer_id: Number(reviewerId), due_date: due || null }), 'Шүүмжлэгч оноолоо.')
    if (ok) {
      setOpen(false)
      onChange(await get<ProjectDetail>(`/projects/${detail.project.id}`))
    }
  }
  return (
    <Card id="review">
      <CardHeader
        title="Шүүмж"
        actions={canAssign && r?.status !== 'submitted' && <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{r ? 'Шүүмжлэгч солих' : 'Шүүмжлэгч оноох'}</Button>}
      />
      <CardBody>
        {!r ? (
          <p className="text-sm text-slate-500">Шүүмжлэгч оноогоогүй.</p>
        ) : (
          <p className="text-sm">
            {r.reviewer_name} · <Badge tone={RECORD_STATUS[r.status].tone}>{RECORD_STATUS[r.status].label}</Badge>
            {r.due_date && <span className="text-slate-500"> · хугацаа {formatDate(r.due_date)}</span>}
            {(r.status === 'submitted' || !detail.access.is_member) && (
              <Link href={`/reviews/${r.id}`} className="ml-3 font-medium text-brand-700 hover:underline">Шүүмж үзэх</Link>
            )}
          </p>
        )}
      </CardBody>
      <Dialog open={open} onClose={() => setOpen(false)} title="Шүүмжлэгч оноох" description="Ментор багш өөрийн оюутны шүүмжлэгч байж болохгүй." footer={<Button loading={busy === 'assign'} disabled={!reviewerId} onClick={assign}>Хадгалах</Button>}>
        <div className="space-y-4">
          <Field label="Шүүмжлэгч" required>
            {(id) => (
              <Select id={id} value={reviewerId} onChange={(e) => setReviewerId(e.target.value)}>
                <option value="">Сонгох…</option>
                {options.map((u) => <option key={u.id} value={u.id}>{u.full_name}{u.organization ? ` (${u.organization})` : ''}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Хугацаа">{(id) => <Input id={id} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
        </div>
      </Dialog>
    </Card>
  )
}

/** milestone өгвөл зөвхөн тэр үзлэгийн материал (Үзлэг, даалгаврын хуудас). */
export function SubmissionsCard({ projectId, canUpload, milestone }: { projectId: number; canUpload: boolean; milestone?: number }) {
  const list = useAsync(() => get<{ submissions: Submission[]; ai_engine: AiEngine }>(`/projects/${projectId}/submissions`), [projectId])
  const milestones = useAsync(() => get<{ milestones: { id: number; name: string; code: string; is_open: boolean }[] }>('/milestones'), [])
  const { run, busy } = useAction()
  const fileRef = useRef<HTMLInputElement>(null)
  const [milestoneId, setMilestoneId] = useState(milestone ? String(milestone) : '')
  const [note, setNote] = useState('')
  const [fileName, setFileName] = useState('')
  const [thread, setThread] = useState<number | null>(null)
  const [aiOpen, setAiOpen] = useState<number | null>(null)
  const engine = list.data?.ai_engine ?? 'off'
  const open = (milestones.data?.milestones ?? []).filter((m) => m.is_open && m.code !== 'review' && (!milestone || m.id === milestone))
  const subs = (list.data?.submissions ?? []).filter((x) => !milestone || x.milestone_id === milestone)

  async function upload() {
    const file = fileRef.current?.files?.[0]
    if (!milestoneId) return
    const ok = await run(
      'upload',
      async () => {
        if (!file) throw new Error('Илгээх файлаа сонгоно уу.')
        if (!MIME.includes(file.type)) throw new Error('Зөвхөн PDF, DOCX, PPTX файл илгээнэ.')
        if (file.size > 20 * 1024 * 1024) throw new Error('Файл 20 MB-аас ихгүй байна.')
        const u = await post<{ upload_url: string; storage_key: string }>(`/projects/${projectId}/submissions/upload-url`, {
          milestone_id: Number(milestoneId),
          file_name: file.name,
          mime_type: file.type,
          size_bytes: file.size,
        })
        if (u.upload_url.startsWith('memory://')) throw new Error('Файлын сан (Supabase Storage) тохируулаагүй байна — локал орчин.')
        // Файл API-аар дамжихгүй: Storage-ийн signed URL руу шууд.
        const res = await fetch(u.upload_url, { method: 'PUT', body: file, headers: { 'content-type': file.type, 'x-upsert': 'false' } })
        if (!res.ok) throw new Error(`Файл хуулахад алдаа гарлаа (${res.status}).`)
        return post(`/projects/${projectId}/submissions`, { milestone_id: Number(milestoneId), storage_key: u.storage_key, file_name: file.name, note: note || undefined })
      },
      'Материал илгээгдлээ.',
    )
    if (ok) {
      if (fileRef.current) fileRef.current.value = ''
      setFileName('')
      setNote('')
      list.reload()
    }
  }
  async function download(id: number, inline = false) {
    const r = await run(`${inline ? 'vw' : 'dl'}${id}`, () => get<{ url: string }>(`/submissions/${id}/download${inline ? '?inline=1' : ''}`))
    if (r) window.open(r.url, '_blank', 'noopener')
  }

  return (
    <Card>
      <CardHeader title={canUpload ? 'Материал илгээх' : 'Материал'} />
      <CardBody className="space-y-4">
        {canUpload && (
          open.length === 0 ? (
            <Notice tone="amber">Одоогоор материал хүлээн авах үзлэг нээгдээгүй байна.</Notice>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end">
              <Field label="Үзлэг" className={milestone ? 'hidden' : undefined}>
                {(id) => (
                  <Select id={id} value={milestoneId} onChange={(e) => setMilestoneId(e.target.value)}>
                    <option value="">Сонгох…</option>
                    {open.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Файл">
                {(id) => (
                  // Жинхэнэ input нуугдмал — «No file chosen» бичиг гарахгүй.
                  <label htmlFor={id} className="flex h-10 cursor-pointer items-center gap-2 truncate rounded-md border border-line px-3 text-sm hover:bg-slate-50 focus-within:ring-2 focus-within:ring-brand-500">
                    <FileUp className="size-4 shrink-0 text-slate-500" aria-hidden />
                    <span className="truncate">{fileName || 'Файл сонгох'}</span>
                    <input id={id} ref={fileRef} type="file" accept=".pdf,.docx,.pptx" className="sr-only" onChange={(e) => setFileName(e.target.files?.[0]?.name ?? '')} />
                  </label>
                )}
              </Field>
              <Button icon={<FileUp className="size-4" />} loading={busy === 'upload'} disabled={!milestoneId} onClick={upload}>Илгээх</Button>
              <Field label="Тэмдэглэл (заавал биш)" className="sm:col-span-3">
                {(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
            </div>
          )
        )}
        {subs.length === 0 ? (
          <p className="text-sm text-slate-500">Илгээсэн материал алга.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {subs.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <span className="font-medium">{s.milestone_name}</span> · v{s.version} ·{' '}
                  {/* Нэр дээр дарахад PDF шинэ таб дотор харагдана (татахгүй); DOCX/PPTX-ийг хөтөч харуулж чадахгүй тул татна */}
                  <button type="button" disabled={busy === `vw${s.id}`} onClick={() => download(s.id, /\.pdf$/i.test(s.file_name))} className="text-brand-700 hover:underline disabled:opacity-60">
                    {s.file_name}
                  </button>
                  <span className="text-slate-500"> · {(s.size_bytes / 1024 / 1024).toFixed(1)} MB · {s.uploaded_by_name} · {formatDateTime(s.created_at)}</span>
                  {s.note && <span className="block text-slate-600">{s.note}</span>}
                </span>
                <span className="flex gap-1">
                  {engine !== 'off' && (
                    <Button variant="ghost" size="sm" icon={<Sparkles className="size-4" />} aria-expanded={aiOpen === s.id} onClick={() => setAiOpen(aiOpen === s.id ? null : s.id)}>
                      AI{s.ai_deep?.status === 'done' || s.ai?.status === 'done' ? ` ${Math.round((s.ai_deep?.status === 'done' ? s.ai_deep : s.ai)!.overall_percent ?? 0)}%` : ''}
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" icon={<MessageSquare className="size-4" />} aria-expanded={thread === s.id} onClick={() => setThread(thread === s.id ? null : s.id)}>Сэтгэгдэл</Button>
                  <Button variant="ghost" size="sm" icon={<Download className="size-4" />} loading={busy === `dl${s.id}`} onClick={() => download(s.id)}>Татах</Button>
                </span>
                {aiOpen === s.id && <AiReport submissionId={s.id} ai={s.ai} aiDeep={s.ai_deep} engine={engine} onChange={list.reload} />}
                {thread === s.id && <SubmissionComments submissionId={s.id} />}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  )
}

/** Эцсийн хамгаалалтын протоколд энэ төслийн талаар хөтөлсөн мөрүүд (зөвхөн харна; хөтлөх нь /protocol — тэнхимийн туслах). */
function ProtocolCard({ projectId }: { projectId: number }) {
  const notes = useAsync(() => get<{ notes: ProtocolNote[] }>(`/projects/${projectId}/protocol-notes`), [projectId])
  const list = notes.data?.notes ?? []
  if (list.length === 0) return null
  return (
    <Card id="protocol">
      <CardHeader title="Хамгаалалтын протокол" description={`${list[0].milestone_name} · тэнхимийн туслах хөтөлсөн`} />
      <CardBody>
        <ul className="space-y-2">
          {list.map((n) => (
            <li key={n.id} className={n.speaker ? 'text-sm whitespace-pre-line' : 'indent-6 text-sm whitespace-pre-line text-slate-700'}>
              {n.speaker && <span className="font-semibold text-navy-900">{n.speaker}: </span>}
              {n.note}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}


/** Илгээлт бүрийн сэтгэгдэл: гишүүд, ментор багш, комисс, тэнхим. */
function SubmissionComments({ submissionId }: { submissionId: number }) {
  const url = `/submissions/${submissionId}/comments`
  const c = useAsync(() => get<{ comments: SubmissionComment[] }>(url), [url])
  const { run, busy, fields } = useAction()
  const [body, setBody] = useState('')
  async function add() {
    const r = await run('c', () => post<{ comments: SubmissionComment[] }>(url, { body }))
    if (r) {
      c.setData(r)
      setBody('')
    }
  }
  return (
    <div className="w-full space-y-2 rounded-md bg-paper p-3">
      {(c.data?.comments ?? []).length === 0 ? (
        <p className="text-xs text-slate-500">{c.loading ? 'Ачаалж байна…' : 'Сэтгэгдэл алга.'}</p>
      ) : (
        <ul className="space-y-2">
          {c.data!.comments.map((x) => (
            <li key={x.id}>
              <p className="text-xs text-slate-500"><span className="font-medium text-slate-800">{x.author_name}</span> · {formatDateTime(x.created_at)}</p>
              <p className="whitespace-pre-line">{x.body}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Field label="Сэтгэгдэл бичих" error={fields.body} className="flex-1">{(id) => <Input id={id} value={body} onChange={(e) => setBody(e.target.value)} />}</Field>
        <Button size="sm" className="self-end" loading={busy === 'c'} disabled={!body.trim()} onClick={add}>Илгээх</Button>
      </div>
    </div>
  )
}

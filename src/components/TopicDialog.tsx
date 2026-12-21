'use client'

// Сэдвийн дэлгэрэнгүй: агуулга, хэлэлцүүлэг (зөвхөн багш нар), эрхийн дагуух үйлдэл.
// Товч харагдах нөхцөл нь API-ийн дүрмийг давтана; эцсийн шалгалтыг API хийнэ.
import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Lock, XCircle, Pencil, Send, Trash2, Unlock } from 'lucide-react'
import { del, get, patch, post, put } from '@/lib/api'
import { approvePct, PROJECT_STATUS, TOPIC_STATUS, TOPIC_VOTE, VOTE_PASS_PCT } from '@/lib/labels'
import type { ProjectDetail, Topic, TopicComment, TopicVote } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatDateTime, shortName } from '@/lib/utils'
import { useUser } from './auth'
import { useTeachers } from './ProjectView'
import { cleanCodes, PartnerCodes, TopicFields, topicInput, type TopicInput } from './TopicForm'
import { useToast } from './toast'
import { Avatar, Badge, Button, ConfirmDialog, Dialog, ErrorState, Field, InfoRow, LoadingState, Notice, Select, Textarea } from './ui'

type Detail = { topic: Topic; comments?: TopicComment[] }
type Mode = 'view' | 'edit' | 'choose' | 'delete' | 'approve' | 'cancel'

export function TopicDialog({
  id,
  mine,
  onClose,
  onChanged,
  onChosen,
}: {
  id: number | null
  mine: ProjectDetail | null
  onClose: () => void
  onChanged: () => void
  onChosen: () => void
}) {
  const user = useUser()
  const d = useAsync(() => (id ? get<Detail>(`/topics/${id}`) : Promise.resolve(null)), [id])
  const { run, busy, fields } = useAction()
  const [mode, setMode] = useState<Mode>('view')
  const [form, setForm] = useState<TopicInput | null>(null)
  const [codes, setCodes] = useState<string[]>([])
  const [size, setSize] = useState(1) // гүйцэтгэх хүний тоо: 1 бол багийн хэсэг гарахгүй
  const [comment, setComment] = useState('')
  const [reason, setReason] = useState('')
  const hasProject = !!mine

  const close = () => {
    setMode('view')
    setCodes([])
    setSize(1)
    setComment('')
    onClose()
  }
  const t = d.data?.topic
  const manager = user.role === 'head' || user.role === 'secretary'
  const owner = !!t && t.proposed_by === user.id
  const unlocked = !!t && (t.status === 'proposed' || t.status === 'open')
  const activeRequest = !!t?.request_status
  const student = user.role === 'student'
  const canEdit = !!t && unlocked && (student ? !!t.is_own && !t.locked : user.role !== 'reviewer' && (owner || manager))
  const canDelete = canEdit && !activeRequest && !(student && t?.is_mine)
  const canPublish = !!t && manager && t.status === 'proposed' && t.proposed_by_role !== 'student'
  // Оюутны сэдэв: санал өгөхөөс тусдаа, тэнхим шууд батална
  const canApprove = !!t && manager && t.status === 'proposed' && t.proposed_by_role === 'student'
  const canClose = canEdit && !student && t?.status === 'open' && !activeRequest
  const canReopen = !!t && manager && t.status === 'closed'
  // Нээлттэй сэдэв эсвэл өөрийн санал болгосон сэдвээр хүсэлт гаргана
  const canChoose = !!t && student && (t.status === 'open' || (t.is_own && t.status === 'proposed')) && !t.is_mine && !hasProject

  async function act(key: string, fn: () => Promise<Detail>, msg: string) {
    const r = await run(key, fn, msg)
    if (r) {
      d.setData(r)
      onChanged()
    }
  }
  async function saveEdit() {
    if (!t || !form) return
    const r = await run('edit', () => patch<Detail>(`/topics/${t.id}`, form), 'Сэдэв хадгалагдлаа.')
    if (r) {
      d.setData(r)
      setMode('view')
      onChanged()
    }
  }
  async function remove() {
    if (!t) return
    const ok = await run('delete', async () => (await del(`/topics/${t.id}`), true), 'Сэдэв устгагдлаа.')
    if (ok) {
      onChanged()
      close()
    }
  }
  async function choose() {
    if (!t) return
    const r = await run('choose', () => post<ProjectDetail>('/projects', { topic_id: t.id, member_codes: cleanCodes(codes.slice(0, size - 1)) }), 'Хүсэлт тэнхимд илгээгдлээ.')
    if (r) {
      close()
      onChosen()
    }
  }
  // Өөрийн сэдвийг шууд цуцална; сэдвийн сангийн эзэмшиж буй сэдвийг тэнхимд хүсэлтээр (ProjectView-ийн TeamCard-тай ижил дүрэм).
  const pr = mine?.project
  const canCancel = !!t && student && !!t.is_mine && !!pr && !!mine?.access.is_leader && !pr.cancel_requested_at
  const needsRequest = !!pr && pr.proposed_by_role !== 'student' && ['submitted', 'revision_requested', 'approved'].includes(pr.status)
  async function cancel() {
    if (!pr) return
    const ok = needsRequest
      ? await run('cancel', () => post(`/projects/${pr.id}/cancel-request`, { reason }), 'Цуцлах хүсэлт тэнхимд илгээгдлээ.')
      : await run('cancel', async () => (await del(`/projects/${pr.id}`), true), 'Сэдэв цуцлагдлаа. Өөр сэдэв сонгож болно.')
    if (ok) {
      setReason('')
      onChanged()
      close()
    }
  }
  async function addComment(e: React.FormEvent) {
    e.preventDefault()
    if (!t) return
    const r = await run('comment', () => post<Detail>(`/topics/${t.id}/comments`, { body: comment }), 'Сэтгэгдэл нэмэгдлээ.')
    if (r) {
      d.setData(r)
      setComment('')
      onChanged()
    }
  }

  if (mode === 'edit' && form) {
    return (
      <Dialog
        open={id !== null}
        onClose={() => setMode('view')}
        size="lg"
        title="Сэдэв засах"
        footer={
          <>
            <Button variant="secondary" onClick={() => setMode('view')} disabled={busy === 'edit'}>Болих</Button>
            <Button loading={busy === 'edit'} onClick={saveEdit}>Хадгалах</Button>
          </>
        }
      >
        <TopicFields form={form} setForm={setForm} fields={fields} topicId={id ?? undefined} />
      </Dialog>
    )
  }

  return (
    <>
      <Dialog
        open={id !== null && mode !== 'delete' && mode !== 'approve' && mode !== 'cancel'}
        onClose={close}
        size="lg"
        title={t?.title ?? 'Сэдэв'}
        description={t?.title_en ?? undefined}
        footer={
          t && (
            <>
              {canDelete && <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setMode('delete')}>Устгах</Button>}
              {canClose && (
                <Button variant="secondary" icon={<Lock className="size-4" />} loading={busy === 'close'} onClick={() => act('close', () => post<Detail>(`/topics/${t.id}/close`), 'Сэдэв хаагдлаа.')}>
                  Хаах
                </Button>
              )}
              {canReopen && (
                <Button variant="secondary" icon={<Unlock className="size-4" />} loading={busy === 'reopen'} onClick={() => act('reopen', () => post<Detail>(`/topics/${t.id}/reopen`), 'Сэдэв нээгдлээ.')}>
                  Нээх
                </Button>
              )}
              {canEdit && (
                <Button
                  variant="secondary"
                  icon={<Pencil className="size-4" />}
                  onClick={() => {
                    setForm(topicInput(t))
                    setMode('edit')
                  }}
                >
                  Засах
                </Button>
              )}
              {canPublish && (
                <Button icon={<Send className="size-4" />} loading={busy === 'publish'} onClick={() => act('publish', () => post<Detail>(`/topics/${t.id}/publish`), 'Сэдэв нийтлэгдлээ. Оюутнуудад харагдана.')}>
                  Нийтлэх
                </Button>
              )}
              {canApprove && <Button icon={<CheckCircle2 className="size-4" />} onClick={() => setMode('approve')}>Батлах</Button>}
              {canCancel && <Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setMode('cancel')}>{needsRequest ? 'Сэдэв цуцлах хүсэлт' : 'Сэдвээ цуцлах'}</Button>}
              {canChoose && mode === 'view' && <Button onClick={() => { setSize(t.min_members); setMode('choose') }}>Сонгох</Button>}
              {mode === 'choose' && <Button loading={busy === 'choose'} onClick={choose}>Хүсэлт илгээх</Button>}
            </>
          )
        }
      >
        {d.loading ? (
          <LoadingState />
        ) : d.error ? (
          <ErrorState error={d.error} onRetry={d.reload} />
        ) : t ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={TOPIC_STATUS[t.status].tone} dot>{TOPIC_STATUS[t.status].label}</Badge>
              {t.request_status && <Badge tone={PROJECT_STATUS[t.request_status].tone}>Хүсэлт: {PROJECT_STATUS[t.request_status].label}</Badge>}
            </div>
            {mode === 'choose' && (
              <div className="space-y-3 rounded-lg border border-brand-100 bg-brand-50/50 p-4">
                <p className="text-sm text-slate-700">
                  Хүсэлт шууд тэнхимд очно. Нэг сэдэвт <b>түрүүлж илгээсэн</b> хүсэлт авна.
                  {t.min_members > 1 && ` Энэ төрөлд хамгийн багадаа ${t.min_members} гишүүн шаардлагатай.`}
                </p>
                {t.max_members > 1 && (
                  <Field label="Хэдэн хүн гүйцэтгэх вэ?">
                    {(fid) => (
                      <Select id={fid} value={size} onChange={(e) => setSize(Number(e.target.value))}>
                        {Array.from({ length: Math.min(3, t.max_members) - t.min_members + 1 }, (_, i) => t.min_members + i).map((n) => (
                          <option key={n} value={n}>{n === 1 ? 'Ганцаараа' : `${n} хүн (баг)`}</option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}
                {size > 1 && <PartnerCodes codes={codes} setCodes={setCodes} max={size - 1} error={fields.member_codes} />}
              </div>
            )}
            {!!t.similar?.length && (
              <Notice tone="amber" title="Давхцаж магадгүй">
                <ul className="list-disc pl-5">{t.similar.map((x) => <li key={x.id}>{x.title}</li>)}</ul>
              </Notice>
            )}
            <dl className="divide-y divide-slate-100">
              <InfoRow label="Төрөл">{t.thesis_type_name} ({t.min_members === t.max_members ? t.max_members : `${t.min_members}–${t.max_members}`} гишүүн)</InfoRow>
              <InfoRow label="Санал болгосон">{t.proposed_by_name}</InfoRow>
              {t.organization && <InfoRow label="Байгууллага">{t.organization}</InfoRow>}
              {user.role !== 'student' && t.org_contact && <InfoRow label="Холбоо барих">{t.org_contact.contact_name}<br />{t.org_contact.email}{t.org_contact.phone && <><br />{t.org_contact.phone}</>}</InfoRow>}
              {t.students && <InfoRow label="Хүсэлт гаргасан">{t.students}</InfoRow>}
              {t.problem && <InfoRow label="Асуудал"><span className="whitespace-pre-line">{t.problem}</span></InfoRow>}
              {t.objective && <InfoRow label="Зорилго"><span className="whitespace-pre-line">{t.objective}</span></InfoRow>}
              {t.expected_result && <InfoRow label="Хүлээгдэж буй үр дүн"><span className="whitespace-pre-line">{t.expected_result}</span></InfoRow>}
            </dl>
            {t.votes && <VoteSection t={t} onVoted={(r) => { d.setData(r); onChanged() }} />}
            {d.data?.comments && (
              <section>
                <h3 className="mb-2 text-sm font-bold text-heading">Хэлэлцүүлэг <span className="font-normal text-slate-500">· зөвхөн багш нарт</span></h3>
                {d.data.comments.length === 0 ? (
                  <p className="text-sm text-slate-500">Сэтгэгдэл алга.</p>
                ) : (
                  <ul className="space-y-3">
                    {d.data.comments.map((c) => (
                      <li key={c.id} className="flex gap-2.5">
                        <Avatar name={c.author_name} />
                        <div className="min-w-0 text-sm">
                          <p><span className="font-semibold text-navy-900">{shortName(c.author_name)}</span> <span className="text-xs text-slate-500">{formatDateTime(c.created_at)}</span></p>
                          <p className="whitespace-pre-line text-slate-700">{c.body}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={addComment} className="mt-3 space-y-2">
                  <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Санал, сэтгэгдэл…" aria-label="Сэтгэгдэл" />
                  {fields.body && <p className="text-xs text-red-700"><AlertTriangle className="mr-1 inline size-3.5" />{fields.body}</p>}
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" variant="secondary" loading={busy === 'comment'} disabled={!comment.trim()}>Сэтгэгдэл нэмэх</Button>
                  </div>
                </form>
              </section>
            )}
          </div>
        ) : null}
      </Dialog>
      {mode === 'approve' && t && (
        <ApproveDialog
          t={t}
          onClose={() => setMode('view')}
          onApproved={() => {
            setMode('view')
            d.reload()
            onChanged()
          }}
        />
      )}
      <ConfirmDialog
        open={mode === 'delete'}
        title="Сэдвийг устгах уу?"
        description="Устгасан сэдэв, түүний хэлэлцүүлэг сэргэхгүй."
        confirmLabel="Устгах"
        confirmVariant="danger"
        loading={busy === 'delete'}
        onConfirm={remove}
        onClose={() => setMode('view')}
      />
      <Dialog
        open={mode === 'cancel'}
        onClose={() => setMode('view')}
        title={needsRequest ? 'Сэдэв цуцлах хүсэлт' : 'Сэдвээ цуцлах уу?'}
        description={t?.title}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMode('view')} disabled={busy === 'cancel'}>Болих</Button>
            <Button variant="danger" loading={busy === 'cancel'} disabled={needsRequest && !reason.trim()} onClick={cancel}>{needsRequest ? 'Хүсэлт илгээх' : 'Цуцлах'}</Button>
          </>
        }
      >
        {needsRequest ? (
          <>
            <p className="mb-3 text-sm text-slate-600">Сэдвийн сангаас сонгосон сэдвийг тэнхим зөвшөөрсний дараа цуцлана. Зөвшөөрвөл төсөл{pr?.status === 'approved' ? ', оноо, материал' : ''} устаж, та өөр сэдэв сонгож болно.</p>
            <Field label="Шалтгаан" required error={fields.reason}>
              {(fid) => <Textarea id={fid} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
          </>
        ) : (
          <p className="text-sm text-slate-600">Төсөл{pr?.status === 'approved' ? ', оноо, материал' : ''} устаж, энэ сэдэв хасагдана. Дараа нь өөр сэдэв сонгох эсвэл санал болгож болно.</p>
        )}
      </Dialog>
    </>
  )
}

/** Тэнхим оюутны сэдвийг батална: ментор багш заавал; төсөл үүсэж «Төслүүд» хэсэгт орно. */
function ApproveDialog({ t, onClose, onApproved }: { t: Topic; onClose: () => void; onApproved: () => void }) {
  const teachers = useTeachers()
  const [advisor, setAdvisor] = useState('')
  const { run, busy, fields } = useAction()
  const toast = useToast()
  async function approve() {
    const r = await run('approve', () => post<ProjectDetail & { warning: string | null }>('/projects/approve-topic', { topic_id: t.id, advisor_id: Number(advisor) }), 'Сэдэв батлагдлаа.')
    if (!r) return
    if (r.warning) toast.error(r.warning)
    onApproved()
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Сэдэв батлах"
      description={t.title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy === 'approve'}>Болих</Button>
          <Button loading={busy === 'approve'} disabled={!advisor} onClick={approve}>Батлах</Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-700">Батлагдсан сэдэв <b>{t.students ?? t.proposed_by_name}</b> оюутны төсөл болж «Төслүүд» хэсэгт орно.</p>
        {teachers.error ? <ErrorState error={teachers.error} onRetry={teachers.reload} /> : null}
        <Field label="Ментор багш" required error={fields.advisor_id}>
          {(fid) => (
            <Select id={fid} value={advisor} onChange={(e) => setAdvisor(e.target.value)}>
              <option value="">Сонгох…</option>
              {(teachers.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </Select>
          )}
        </Field>
      </div>
    </Dialog>
  )
}

/** Багш нарын санал: хэлэлцүүлэгт байх үед өгнө/солино; дүн, хэн юу гэснийг бүх багш харна. */
function VoteSection({ t, onVoted }: { t: Topic; onVoted: (d: Detail) => void }) {
  const user = useUser()
  const v = t.votes!
  const own = v.voters.find((x) => x.user_id === user.id)
  const [vote, setVote] = useState<TopicVote | ''>(own?.vote ?? '')
  const [comment, setComment] = useState(own?.comment ?? '')
  const { run, busy, fields } = useAction()
  const pct = approvePct(v)
  const n = v.approve + v.revise + v.reject
  const canVote = t.status === 'proposed' && user.role !== 'student'
  async function send() {
    const r = await run('vote', () => put<Detail>(`/topics/${t.id}/vote`, { vote, comment }), 'Санал хадгалагдлаа.')
    if (r) onVoted(r)
  }
  return (
    <section className="rounded-lg border border-line p-4">
      <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-bold text-heading">
        Багш нарын санал
        {pct !== null && <Badge tone={pct >= VOTE_PASS_PCT ? 'green' : 'amber'}>{v.approve}/{n} зөвшөөрсөн · {pct}%</Badge>}
      </h3>
      {n > 0 && (
        <ul className="mb-3 space-y-1.5 text-sm">
          {v.voters.map((x) => (
            <li key={x.user_id} className="flex flex-wrap items-baseline gap-2">
              <span className="font-semibold text-navy-900">{shortName(x.full_name)}</span>
              <Badge tone={TOPIC_VOTE[x.vote].tone}>{TOPIC_VOTE[x.vote].label}</Badge>
              {x.comment && <span className="text-slate-600">{x.comment}</span>}
            </li>
          ))}
        </ul>
      )}
      {canVote && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Таны санал">
            {(Object.keys(TOPIC_VOTE) as TopicVote[]).map((k) => (
              <Button key={k} size="sm" variant={vote === k ? 'primary' : 'secondary'} role="radio" aria-checked={vote === k} onClick={() => setVote(k)}>
                {TOPIC_VOTE[k].label}
              </Button>
            ))}
          </div>
          {vote && vote !== 'approve' && (
            <Field label="Тайлбар" required error={fields.comment}>
              {(fid) => <Textarea id={fid} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Юуг сайжруулах, яагаад татгалзах вэ" />}
            </Field>
          )}
          <div className="flex justify-end">
            <Button size="sm" loading={busy === 'vote'} disabled={!vote} onClick={send}>{own ? 'Саналаа шинэчлэх' : 'Санал өгөх'}</Button>
          </div>
        </div>
      )}
    </section>
  )
}

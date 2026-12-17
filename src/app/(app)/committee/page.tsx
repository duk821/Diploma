'use client'

// Комисс томилох: нарийн бичиг бүртгэлтэй хэрэглэгчдээс (оюутнаас бусад) үе шат бүрт комисс сонгоно; эрхлэгч харна.
import { isSecretary, RoleGate, useUser } from '@/components/auth'
import { StageCommittee, type CommitteeTeacher } from '@/components/StageCommittee'
import { ExternalMembers } from '@/components/ExternalMembers'
import { Card, CardBody, CardHeader, EmptyState, ErrorState, LoadingState, Notice, PageHeader } from '@/components/ui'
import { get } from '@/lib/api'
import type { Milestone, User } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'

export default function CommitteePage() {
  return (
    <RoleGate roles={['head', 'secretary']}>
      <PageHeader title="Комисс томилох" />
      <Committee />
    </RoleGate>
  )
}

function Committee() {
  const user = useUser()
  const canEdit = isSecretary(user)
  const s = useAsync(async () => {
    const [m, t, u] = await Promise.all([
      get<{ milestones: Milestone[] }>('/milestones'),
      get<{ teachers: CommitteeTeacher[] }>('/teachers?with=reviewers'), // удирдаж буй оюутны тоо
      get<{ users: User[] }>('/users?active=true'),
    ])
    const info = new Map(t.teachers.map((x) => [x.id, x]))
    // Бүх идэвхтэй бүртгэлтэй хэрэглэгч (оюутан, гадны гишүүнээс бусад); багшийн мэдээллийг /teachers-ээс нэмнэ
    const people: CommitteeTeacher[] = u.users
      .filter((x) => x.role !== 'student' && x.role !== 'external')
      .map((x) => info.get(x.id) ?? { id: x.id, full_name: x.full_name, role: x.role, position: x.position ?? null, degree: null, advising: 0 })
      .sort((a, b) => a.full_name.localeCompare(b.full_name))
    return { milestones: m.milestones.filter((x) => x.code !== 'review'), teachers: people }
  })
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const { milestones, teachers } = s.data
  if (!milestones.length) return <EmptyState title="Үе шат тохируулаагүй байна" description="Эхлээд «Үзлэгийн тохиргоо» хуудаснаас үе шатуудыг нэмнэ үү." />
  const final = milestones.find((m) => m.code === 'final_defense')
  return (
    <div className="space-y-6">
      {!canEdit && <Notice tone="blue">Комиссыг нарийн бичиг томилно; та харах боломжтой.</Notice>}
      {milestones.map((m) => (
        <StageCommittee key={`${m.id}:${m.committee.map((c) => c.user_id).join()}`} m={m} teachers={teachers} onSaved={s.reload} canEdit={canEdit} />
      ))}
      {final && (
        <Card>
          <CardHeader title="Жинхэнэ хамгаалалтын гадны гишүүд" />
          <CardBody><ExternalMembers milestoneId={final.id} onSaved={s.reload} canEdit={canEdit} /></CardBody>
        </Card>
      )}
    </div>
  )
}

'use client'

// Оюутны «Үнэлгээ, зөвлөмж»: үнэлгээ ба зөвлөмж, тэнхимийн шийдвэр/батлалт, ажлын төлөвлөгөөний батлалтыг нэг дор.
import Link from 'next/link'
import { MessageSquare } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { DefenseCards } from '@/components/DefenseCards'
import { MyTestimonial } from '@/components/Testimonials'
import { DecisionsCard, EvaluationsCard } from '@/components/ProjectView'
import { Button, EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/ui'
import { get } from '@/lib/api'
import type { ProjectDetail } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'

export default function FeedbackPage() {
  return (
    <RoleGate roles={['student']}>
      <Feedback />
    </RoleGate>
  )
}

function Feedback() {
  const s = useAsync(() => get<ProjectDetail | { project: null }>('/projects/mine'))
  if (s.loading) return <LoadingState />
  if (s.error) return <ErrorState error={s.error} onRetry={s.reload} />
  const d = s.data?.project ? (s.data as ProjectDetail) : null
  return (
    <>
      <PageHeader title="Үнэлгээ, зөвлөмж" description="Багш нарын үнэлгээ, зөвлөмж, тэнхимийн шийдвэр. Доод курсийнханд зориулсан сэтгэгдлээ эндээс үлдээнэ." />
      {!d ? (
        <EmptyState icon={<MessageSquare className="size-5" />} title="Танд төсөл алга" description="Сэдэв сонгож батлагдсаны дараа энд үнэлгээ, зөвлөмж харагдана." action={<Link href="/topics"><Button>Сэдэв үзэх</Button></Link>} />
      ) : (
        <div className="space-y-6">
          {d.project.status === 'approved' && <EvaluationsCard projectId={d.project.id} />}
          <DecisionsCard detail={d} />
          {d.project.status === 'approved' && <DefenseCards projectId={d.project.id} isMember={d.access.is_member} isAdvisor={false} />}
          <MyTestimonial />
        </div>
      )}
    </>
  )
}

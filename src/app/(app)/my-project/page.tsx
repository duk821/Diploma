'use client'

import Link from 'next/link'
import { Library } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { ProjectView } from '@/components/ProjectView'
import { Button, EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/ui'
import { get } from '@/lib/api'
import type { ProjectDetail } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'

export default function MyProjectPage() {
  return (
    <RoleGate roles={['student']}>
      <MyProject />
    </RoleGate>
  )
}

function MyProject() {
  const s = useAsync(() => get<ProjectDetail | { project: null }>('/projects/mine'))
  return (
    <>
      <PageHeader title="Миний төсөл" description="Сэдэв, удирдагч багш, оноо. Материалаа «Үзлэг, даалгавар»-аас илгээнэ." />
      {s.loading ? (
        <LoadingState />
      ) : s.error ? (
        <ErrorState error={s.error} onRetry={s.reload} />
      ) : !s.data?.project ? (
        <EmptyState
          icon={<Library className="size-5" />}
          title="Та энэ улиралд сэдэв сонгоогүй байна"
          description="Нээлттэй сэдвээс сонгох эсвэл өөрийн сэдвээ санал болгоно (≤2 хамтрагчийн кодтой). Нэг сэдэвт түрүүлж илгээсэн хүсэлт авна."
          action={<Link href="/topics"><Button>Сэдэв үзэх</Button></Link>}
        />
      ) : (
        <ProjectView detail={s.data as ProjectDetail} onChange={(d) => s.setData(d)} onDeleted={s.reload} />
      )}
    </>
  )
}

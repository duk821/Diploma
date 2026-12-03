'use client'

import Link from 'next/link'
import { use } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { ProjectView } from '@/components/ProjectView'
import { ErrorState, LoadingState } from '@/components/ui'
import { get } from '@/lib/api'
import type { ProjectDetail } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const s = useAsync(() => get<ProjectDetail>(`/projects/${id}`), [id])
  return (
    <>
      <Link href="/projects" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" /> Төслүүд
      </Link>
      {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : <ProjectView detail={s.data!} onChange={s.setData} onDeleted={() => router.push('/projects')} />}
    </>
  )
}

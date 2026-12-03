'use client'

import Link from 'next/link'
import { use } from 'react'
import { ArrowLeft } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { EvaluationFormView } from '@/components/EvaluationForm'
import { get, put } from '@/lib/api'
import type { EvaluationForm } from '@/lib/types'

export default function EvaluationPage({ params }: { params: Promise<{ pid: string; mid: string }> }) {
  const { pid, mid } = use(params)
  const url = `/projects/${pid}/milestones/${mid}/evaluation`
  return (
    <RoleGate roles={['head', 'advisor', 'reviewer', 'secretary']}>
      <Link href="/evaluations" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="size-4" /> Үзлэг, даалгавар</Link>
      <EvaluationFormView deps={[url]} load={() => get<EvaluationForm>(url)} save={(b) => put<EvaluationForm>(url, b)} />
    </RoleGate>
  )
}

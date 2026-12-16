'use client'

import { RoleGate } from '@/components/auth'
import { SecretaryOversight } from '@/components/SecretaryOversight'
import { PageHeader } from '@/components/ui'

export default function OversightPage() {
  return (
    <RoleGate roles={['head']}>
      <PageHeader title="Нарийн бичгийн ажил" description="Идэвхтэй улирлын нарийн бичгийн хийх ажлын явц ба сүүлийн үйлдлүүд." />
      <SecretaryOversight />
    </RoleGate>
  )
}

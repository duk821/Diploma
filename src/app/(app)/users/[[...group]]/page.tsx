'use client'

import { use, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { ImportButton } from '@/components/ImportDialog'
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, PageHeader, Table, Td, Th } from '@/components/ui'
import { USER_ADMIN_ROLES, useUserAdmin } from '@/components/UserAdmin'
import { get, qs } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { User } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'

// Ангилал нь URL-аас (/users/teacher г.м.): хажуугийн цэсний «Хэрэглэгчийн бүртгэл»-ийн дэд цэс
const GROUPS = { teacher: 'Багш', student: 'Оюутан', other: 'Бусад' } as const
type Group = keyof typeof GROUPS | ''

export default function UsersPage({ params }: { params: Promise<{ group?: string[] }> }) {
  const g = use(params).group?.[0]
  return (
    <RoleGate roles={USER_ADMIN_ROLES}>
      <Users group={g && g in GROUPS ? (g as Group) : ''} />
    </RoleGate>
  )
}

function Users({ group }: { group: Group }) {
  const [q, setQ] = useState('')
  const s = useAsync(() => get<{ users: User[] }>(`/users${qs({ group, q })}`), [group, q])
  const { open, menu, dialogs } = useUserAdmin(s.reload)

  return (
    <>
      <PageHeader title={group ? `Хэрэглэгчийн бүртгэл · ${GROUPS[group]}` : 'Хэрэглэгчийн бүртгэл'} description="Багш, ажилтны бүртгэл. Оюутан, багш @ufe.edu.mn хаягаар өөрөө бүртгүүлнэ; багшийн бүртгэлийг «Нээх» дарж идэвхжүүлнэ." actions={<><ImportButton onDone={s.reload} /><Button icon={<Plus className="size-4" />} onClick={() => open('new')}>Хэрэглэгч нэмэх</Button></>} />
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Нэр, имэйл, оюутны код" className="pl-9" aria-label="Хайх" />
      </div>
      <Card>
        {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : !s.data?.users.length ? <EmptyState title="Хэрэглэгч олдсонгүй" /> : (
          <Table>
            <thead><tr><Th>Нэр</Th><Th>Имэйл</Th><Th>Эрх</Th><Th>Төлөв</Th><Th /></tr></thead>
            <tbody>
              {s.data.users.map((u) => (
                <tr key={u.id}>
                  <Td className="font-medium">{u.full_name}{u.student_code && <span className="ml-1 text-xs text-slate-500">{u.student_code}</span>}</Td>
                  <Td className="text-sm">{u.email}{!u.email_verified_at && <Badge tone="amber" className="ml-2">Баталгаажаагүй</Badge>}</Td>
                  <Td>{ROLE_LABEL[u.role]}</Td>
                  <Td><Badge tone={u.is_active ? 'green' : 'slate'}>{u.is_active ? 'Идэвхтэй' : 'Идэвхгүй'}</Badge></Td>
                  <Td className="whitespace-nowrap text-right">
                    {u.role !== 'external' && menu(u)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {dialogs}
    </>
  )
}


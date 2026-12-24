'use client'

import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { ImportButton } from '@/components/ImportDialog'
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, PageHeader, Select, Table, Td, Th } from '@/components/ui'
import { USER_ADMIN_ROLES, useUserAdmin } from '@/components/UserAdmin'
import { get, qs } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { Role, User } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'

export default function UsersPage() {
  return (
    <RoleGate roles={USER_ADMIN_ROLES}>
      <Users />
    </RoleGate>
  )
}

function Users() {
  const [role, setRole] = useState<Role | ''>('')
  const [q, setQ] = useState('')
  const s = useAsync(() => get<{ users: User[] }>(`/users${qs({ role, q })}`), [role, q])
  const { open, menu, dialogs } = useUserAdmin(s.reload)

  return (
    <>
      <PageHeader title="Хэрэглэгчид" description="Багш, ажилтны бүртгэл. Оюутан, багш @ufe.edu.mn хаягаар өөрөө бүртгүүлнэ; багшийн бүртгэлийг «Нээх» дарж идэвхжүүлнэ." actions={<><ImportButton onDone={s.reload} /><Button icon={<Plus className="size-4" />} onClick={() => open('new')}>Хэрэглэгч нэмэх</Button></>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_220px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Нэр, имэйл, оюутны код" className="pl-9" aria-label="Хайх" />
        </div>
        <Select value={role} onChange={(e) => setRole(e.target.value as Role | '')} aria-label="Эрх">
          <option value="">Бүх эрх</option>
          {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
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
                    {menu(u)}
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


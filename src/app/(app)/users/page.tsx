'use client'

import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { ImportButton } from '@/components/ImportDialog'
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, PageHeader, Select, Table, Td, Th } from '@/components/ui'
import { USER_ADMIN_ROLES, useUserAdmin } from '@/components/UserAdmin'
import { get, patch, qs } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { User } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'

type Group = '' | 'teacher' | 'student' | 'other'
type Flag = 'survey_done' | 'fee_paid' | 'turnitin' | 'repository'
const FLAGS: [Flag, string][] = [['survey_done', 'Судалгаа'], ['fee_paid', 'Хураамж'], ['turnitin', 'Turnitin'], ['repository', 'Бүтээлийн сан']]

export default function UsersPage() {
  return (
    <RoleGate roles={USER_ADMIN_ROLES}>
      <Users />
    </RoleGate>
  )
}

function Users() {
  const [group, setGroup] = useState<Group>('')
  const [q, setQ] = useState('')
  const s = useAsync(() => get<{ users: User[] }>(`/users${qs({ group, q })}`), [group, q])
  const { open, menu, dialogs } = useUserAdmin(s.reload)
  const { run } = useAction()
  const students = group === 'student'
  // Оюутны тэмдэглэгээг шууд хадгалаад мөрийг серверийн хариугаар солино (хүснэгтийг дахин ачаалахгүй)
  async function mark(u: User, v: Partial<Pick<User, Flag | 'diploma'>>) {
    const r = await run(`m${u.id}`, () => patch<{ user: User }>(`/users/${u.id}`, v))
    if (r && s.data) s.setData({ users: s.data.users.map((x) => (x.id === u.id ? r.user : x)) })
  }

  return (
    <>
      <PageHeader title="Хэрэглэгчид" description="Багш, ажилтны бүртгэл. Оюутан, багш @ufe.edu.mn хаягаар өөрөө бүртгүүлнэ; багшийн бүртгэлийг «Нээх» дарж идэвхжүүлнэ." actions={<><ImportButton onDone={s.reload} /><Button icon={<Plus className="size-4" />} onClick={() => open('new')}>Хэрэглэгч нэмэх</Button></>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_220px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Нэр, имэйл, оюутны код" className="pl-9" aria-label="Хайх" />
        </div>
        <Select value={group} onChange={(e) => setGroup(e.target.value as Group)} aria-label="Ангилал">
          <option value="">Бүх хэрэглэгч</option>
          <option value="teacher">Багш</option>
          <option value="student">Оюутан</option>
          <option value="other">Бусад</option>
        </Select>
      </div>
      <Card>
        {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : !s.data?.users.length ? <EmptyState title="Хэрэглэгч олдсонгүй" /> : (
          <Table>
            <thead><tr><Th>Нэр</Th><Th>Имэйл</Th><Th>Эрх</Th><Th>Төлөв</Th>{students && <>{FLAGS.map(([, l]) => <Th key={l}>{l}</Th>)}<Th>Диплом</Th></>}<Th /></tr></thead>
            <tbody>
              {s.data.users.map((u) => (
                <tr key={u.id}>
                  <Td className="font-medium">{u.full_name}{u.student_code && <span className="ml-1 text-xs text-slate-500">{u.student_code}</span>}</Td>
                  <Td className="text-sm">{u.email}{!u.email_verified_at && <Badge tone="amber" className="ml-2">Баталгаажаагүй</Badge>}</Td>
                  <Td>{ROLE_LABEL[u.role]}</Td>
                  <Td><Badge tone={u.is_active ? 'green' : 'slate'}>{u.is_active ? 'Идэвхтэй' : 'Идэвхгүй'}</Badge></Td>
                  {students && <>
                    {FLAGS.map(([k, l]) => (
                      <Td key={k} className="text-center"><input type="checkbox" className="size-4 accent-brand-600" checked={u[k]} onChange={(e) => mark(u, { [k]: e.target.checked })} aria-label={`${u.full_name}: ${l}`} /></Td>
                    ))}
                    <Td><Input key={u.diploma ?? ''} defaultValue={u.diploma ?? ''} onBlur={(e) => e.target.value !== (u.diploma ?? '') && mark(u, { diploma: e.target.value })} className="h-9 w-36" aria-label={`${u.full_name}: диплом`} /></Td>
                  </>}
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


'use client'

// Төгсөлтийн ажил: оюутан бүрийн судалгаа, хураамж, Turnitin, бүтээлийн сан, дипломын дугаарыг нарийн бичиг/туслах тэмдэглэнэ.
import { useState } from 'react'
import { Search } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { Card, EmptyState, ErrorState, Input, LoadingState, PageHeader, Table, Td, Th } from '@/components/ui'
import { get, patch, qs } from '@/lib/api'
import type { User } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'

type Flag = 'survey_done' | 'fee_paid' | 'turnitin' | 'repository' | 'rombo_paid' | 'rombo' | 'diploma_get' | 'sash' | 'gown'
const FLAGS: [Flag, string][] = [['survey_done', 'Судалгаа'], ['fee_paid', 'Хураамж'], ['turnitin', 'Turnitin'], ['repository', 'Бүтээлийн сан']]
// ЭЗС албанаас авах (тэнхимийн «Ромбо, диплом, төгсөлтийн хувцас авах» хүснэгт)
const ITEMS: [Flag, string][] = [['rombo_paid', 'Ромбо, дипломын төлбөр төлсөн'], ['rombo', 'Ромбо авах'], ['diploma_get', 'Диплом авах'], ['sash', 'Тууз авах'], ['gown', 'Төгсөлтийн хувцас авах']]

export default function GraduationPage() {
  return (
    <RoleGate roles={['secretary', 'head']}>
      <Graduation />
    </RoleGate>
  )
}

function Graduation() {
  const [q, setQ] = useState('')
  const s = useAsync(() => get<{ users: User[] }>(`/users${qs({ group: 'student', q })}`), [q])
  const { run } = useAction()
  // Шууд хадгалаад мөрийг серверийн хариугаар солино (хүснэгтийг дахин ачаалахгүй)
  async function mark(u: User, v: Partial<Pick<User, Flag | 'diploma'>>) {
    const r = await run(`m${u.id}`, () => patch<{ user: User }>(`/users/${u.id}`, v))
    if (r && s.data) s.setData({ users: s.data.users.map((x) => (x.id === u.id ? r.user : x)) })
  }
  const list = s.data?.users ?? []

  return (
    <>
      <PageHeader title="Төгсөлтийн ажил" description="Оюутан бүрээр судалгаа, хураамж, Turnitin, бүтээлийн сан, дипломын дугаар, мөн ЭЗС албанаас ромбо, диплом, тууз, төгсөлтийн хувцас авсныг тэмдэглэнэ. Шууд хадгалагдана." />
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Нэр, имэйл, оюутны код" className="pl-9" aria-label="Хайх" />
      </div>
      <Card>
        {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : !list.length ? <EmptyState title="Оюутан олдсонгүй" /> : (
          <Table>
            <thead>
              <tr>
                <Th>Оюутны код</Th>
                <Th>Овог</Th>
                <Th>Нэр</Th>
                {FLAGS.map(([k, l]) => <Th key={k} className="text-center">{l} <span className="font-normal text-slate-400">{list.filter((u) => u[k]).length}/{list.length}</span></Th>)}
                <Th>Диплом</Th>
                {ITEMS.map(([k, l]) => <Th key={k} className="min-w-28 text-center">{l} <span className="font-normal text-slate-400">{list.filter((u) => u[k]).length}/{list.length}</span></Th>)}
              </tr>
            </thead>
            <tbody>
              {list.map((u) => (
                <tr key={u.id}>
                  <Td className="whitespace-nowrap text-slate-600">{u.student_code ?? '—'}</Td>
                  {/* Хуучин бүртгэлд овог/нэр тусдаа байхгүй бол бүтэн нэр «Нэр»-д */}
                  <Td>{u.first_name ? u.last_name || '—' : '—'}</Td>
                  <Td className="font-medium">{u.first_name || u.full_name}</Td>
                  {FLAGS.map(([k, l]) => <Check key={k} u={u} k={k} l={l} mark={mark} />)}
                  <Td><Input key={u.diploma ?? ''} defaultValue={u.diploma ?? ''} onBlur={(e) => e.target.value !== (u.diploma ?? '') && mark(u, { diploma: e.target.value })} className="h-9 w-40" aria-label={`${u.full_name}: диплом`} /></Td>
                  {ITEMS.map(([k, l]) => <Check key={k} u={u} k={k} l={l} mark={mark} />)}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  )
}

function Check({ u, k, l, mark }: { u: User; k: Flag; l: string; mark: (u: User, v: Partial<Pick<User, Flag>>) => void }) {
  return (
    <Td className="text-center">
      <input type="checkbox" className="size-4 accent-brand-600" checked={u[k]} onChange={(e) => mark(u, { [k]: e.target.checked })} aria-label={`${u.full_name}: ${l}`} />
    </Td>
  )
}

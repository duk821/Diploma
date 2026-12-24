'use client'

import { useId, useRef, useState, type ReactNode } from 'react'
import { KeyRound, MoreHorizontal, Pencil, Plus, Power, Search } from 'lucide-react'
import { RoleGate, useUser } from '@/components/auth'
import { ImportButton } from '@/components/ImportDialog'
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, Select, Table, Td, Th } from '@/components/ui'
import { get, patch, post, qs } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { Role, User } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'

const EMPTY = { email: '', full_name: '', role: 'advisor' as Role, student_code: '', phone: '', position: '', organization: '', password: '' }

export default function UsersPage() {
  return (
    <RoleGate roles={['secretary', 'head', 'admin']}>
      <Users />
    </RoleGate>
  )
}

function Users() {
  const me = useUser()
  const [role, setRole] = useState<Role | ''>('')
  const [q, setQ] = useState('')
  const s = useAsync(() => get<{ users: User[] }>(`/users${qs({ role, q })}`), [role, q])
  const { run, busy, fields } = useAction()
  const [editing, setEditing] = useState<User | 'new' | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [reset, setReset] = useState<User | null>(null)
  const [newPass, setNewPass] = useState('')
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value })

  function open(u: User | 'new') {
    setEditing(u)
    setForm(u === 'new' ? EMPTY : { email: u.email, full_name: u.full_name, role: u.role, student_code: u.student_code ?? '', phone: u.phone ?? '', position: u.position ?? '', organization: u.organization ?? '', password: '' })
  }
  async function save() {
    const base = { full_name: form.full_name, role: form.role, phone: form.phone, position: form.position, organization: form.organization }
    const ok = await run('save', () =>
      editing === 'new'
        ? post('/users', { ...base, email: form.email, password: form.password, student_code: form.student_code || undefined })
        : patch(`/users/${(editing as User).id}`, { ...base, student_code: form.student_code || null, ...((editing as User).id === me.id ? { role: undefined } : {}) }),
      'Хадгалагдлаа.',
    )
    if (ok) {
      setEditing(null)
      s.reload()
    }
  }
  async function toggleActive(u: User) {
    const ok = await run(`a${u.id}`, () => patch(`/users/${u.id}`, { is_active: !u.is_active }), u.is_active ? 'Идэвхгүй болголоо (нэвтрэх эрх хаагдлаа).' : 'Идэвхжүүллээ.')
    if (ok) s.reload()
  }
  async function resetPassword() {
    const ok = await run('reset', async () => (await post(`/users/${reset!.id}/reset-password`, { password: newPass }), true), 'Нууц үг шинэчлэгдлээ. Хэрэглэгчид аюулгүй сувгаар дамжуулна уу.')
    if (ok) {
      setReset(null)
      setNewPass('')
    }
  }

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
                    <RowMenu label={`${u.full_name}: үйлдэл`} busy={busy === `a${u.id}`} items={[
                      { label: 'Засах', icon: <Pencil className="size-4" />, onClick: () => open(u) },
                      { label: 'Нууц үг', icon: <KeyRound className="size-4" />, onClick: () => setReset(u) },
                      ...(u.id !== me.id ? [{ label: u.is_active ? 'Хаах' : 'Нээх', icon: <Power className="size-4" />, onClick: () => toggleActive(u) }] : []),
                    ]} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Хэрэглэгч нэмэх' : 'Хэрэглэгч засах'} footer={<Button loading={busy === 'save'} onClick={save}>Хадгалах</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Имэйл" required error={fields.email} className="sm:col-span-2">{(id) => <Input id={id} type="email" value={form.email} disabled={editing !== 'new'} onChange={set('email')} />}</Field>
          <Field label="Овог, нэр" required error={fields.full_name}>{(id) => <Input id={id} value={form.full_name} onChange={set('full_name')} />}</Field>
          <Field label="Эрх" required error={fields.role}>
            {(id) => (
              <Select id={id} value={form.role} onChange={set('role')} disabled={editing !== 'new' && (editing as User).id === me.id}>
                {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            )}
          </Field>
          {form.role === 'student' && <Field label="Оюутны код" required error={fields.student_code}>{(id) => <Input id={id} value={form.student_code} onChange={set('student_code')} className="uppercase" />}</Field>}
          <Field label="Утас" error={fields.phone}>{(id) => <Input id={id} value={form.phone} onChange={set('phone')} />}</Field>
          <Field label="Албан тушаал" error={fields.position}>{(id) => <Input id={id} value={form.position} onChange={set('position')} />}</Field>
          <Field label="Байгууллага" error={fields.organization}>{(id) => <Input id={id} value={form.organization} onChange={set('organization')} />}</Field>
          {editing === 'new' && <Field label="Анхны нууц үг" required error={fields.password} hint="8+ тэмдэгт">{(id) => <Input id={id} type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />}</Field>}
        </div>
      </Dialog>
      <Dialog open={!!reset} onClose={() => setReset(null)} title={`Нууц үг шинэчлэх: ${reset?.full_name ?? ''}`} footer={<Button loading={busy === 'reset'} disabled={newPass.length < 8} onClick={resetPassword}>Шинэчлэх</Button>}>
        <Field label="Шинэ нууц үг" required error={fields.password} hint="8+ тэмдэгт">{(id) => <Input id={id} type="password" autoComplete="new-password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />}</Field>
      </Dialog>
    </>
  )
}

/** «…» товч: дарахад мөрийн үйлдлүүд гарна. popover нь top layer-т гарч, хүснэгтийн overflow-д таслагдахгүй; гадна дарах/Esc-ээр хаагдана. */
function RowMenu({ label, busy, items }: { label: string; busy?: boolean; items: { label: string; icon: ReactNode; onClick: () => void }[] }) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  function place(e: React.MouseEvent<HTMLButtonElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    menu.current!.style.top = `${r.bottom + 4}px`
    menu.current!.style.right = `${window.innerWidth - r.right}px`
  }
  return (
    <>
      <Button variant="ghost" size="sm" loading={busy} popoverTarget={id} onClick={place} aria-label={label} icon={<MoreHorizontal className="size-4" />} />
      <div ref={menu} id={id} popover="auto" role="menu" className="panel fixed inset-auto m-0 w-44 p-1.5 shadow-lg">
        {items.map((it) => (
          <button key={it.label} type="button" role="menuitem" popoverTarget={id} popoverTargetAction="hide" onClick={it.onClick}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-muted">
            {it.icon}{it.label}
          </button>
        ))}
      </div>
    </>
  )
}

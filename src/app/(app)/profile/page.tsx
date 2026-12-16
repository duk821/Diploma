'use client'

// Миний профайл (logic.docx 4.14, дизайн pg-profile): овог/нэр тусдаа, утас, албан тушаал; нууц үг солих; зураг (≤3 MB).
import { useRef, useState } from 'react'
import { useAuth, useUser } from '@/components/auth'
import { StudentRegistry } from '@/components/StudentRegistration'
import { Avatar, Button, Card, CardBody, CardHeader, Field, Input, PageHeader } from '@/components/ui'
import { del, patch, post } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { User } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { formatDate } from '@/lib/utils'

const PHOTO_MAX = 3 * 1024 * 1024
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export default function ProfilePage() {
  const user = useUser()
  const { setUser } = useAuth()
  const info = useAction()
  const pw = useAction()
  const photo = useAction()
  const fileRef = useRef<HTMLInputElement>(null)
  const [form, setForm] = useState({ last_name: user.last_name ?? '', first_name: user.first_name ?? user.full_name, phone: user.phone ?? '', position: user.position ?? '' })
  const [pass, setPass] = useState({ current_password: '', new_password: '', confirm: '' })
  const mismatch = pass.confirm !== '' && pass.confirm !== pass.new_password
  const staff = user.role !== 'student'

  async function saveInfo() {
    const body = { last_name: form.last_name, first_name: form.first_name, phone: form.phone, ...(staff ? { position: form.position } : {}) }
    const r = await info.run('info', () => patch<{ user: User }>('/auth/me', body), 'Профайл хадгалагдлаа.')
    if (r) setUser(r.user)
  }
  async function savePass() {
    const ok = await pw.run('pw', async () => (await post('/auth/password', { current_password: pass.current_password, new_password: pass.new_password }), true), 'Нууц үг солигдлоо.')
    if (ok) setPass({ current_password: '', new_password: '', confirm: '' })
  }
  async function upload(file: File | undefined) {
    if (!file) return
    const r = await photo.run('up', async () => {
      if (!PHOTO_TYPES.includes(file.type)) throw new Error('Зөвхөн JPEG, PNG, WebP зураг.')
      if (file.size > PHOTO_MAX) throw new Error('Зураг 3 MB-аас ихгүй байна.')
      const fd = new FormData()
      fd.append('photo', file)
      return post<{ user: User }>('/auth/me/photo', fd)
    }, 'Зураг солигдлоо.')
    if (fileRef.current) fileRef.current.value = ''
    if (r) setUser(r.user)
  }
  async function removePhoto() {
    const r = await photo.run('del', () => del<{ user: User }>('/auth/me/photo'), 'Зураг устгагдлаа.')
    if (r) setUser(r.user)
  }

  return (
    <>
      <PageHeader title="Миний профайл" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Хувийн мэдээлэл" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Field label="Овог" required error={info.fields.last_name}>{(id) => <Input id={id} autoComplete="family-name" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />}</Field>
              <Field label="Нэр" required error={info.fields.first_name}>{(id) => <Input id={id} autoComplete="given-name" value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />}</Field>
              <Field label="Утасны дугаар" error={info.fields.phone}>{(id) => <Input id={id} type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
              {staff && <Field label="Албан тушаал, эрдмийн зэрэг" error={info.fields.position}>{(id) => <Input id={id} value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />}</Field>}
              <div className="sm:col-span-2">
                <Button loading={info.busy === 'info'} disabled={!form.last_name.trim() || !form.first_name.trim()} onClick={saveInfo}>Хадгалах</Button>
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Нууц үг солих" description="Тэнхимээс олгосон анхны нууц үгээ солихыг зөвлөж байна." />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Field label="Одоогийн нууц үг" required error={pw.fields.current_password} className="sm:col-span-2">{(id) => <Input id={id} type="password" autoComplete="current-password" value={pass.current_password} onChange={(e) => setPass({ ...pass, current_password: e.target.value })} />}</Field>
              <Field label="Шинэ нууц үг" required error={pw.fields.new_password} hint="Хамгийн багадаа 8 тэмдэгт">{(id) => <Input id={id} type="password" autoComplete="new-password" value={pass.new_password} onChange={(e) => setPass({ ...pass, new_password: e.target.value })} />}</Field>
              <Field label="Шинэ нууц үг давтах" required error={mismatch ? 'Таарахгүй байна.' : undefined}>{(id) => <Input id={id} type="password" autoComplete="new-password" value={pass.confirm} onChange={(e) => setPass({ ...pass, confirm: e.target.value })} />}</Field>
              <div className="sm:col-span-2">
                <Button loading={pw.busy === 'pw'} disabled={!pass.current_password || pass.new_password.length < 8 || mismatch || !pass.confirm} onClick={savePass}>Нууц үг солих</Button>
              </div>
            </CardBody>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardBody className="flex flex-col items-center gap-3 pt-6 text-center">
              <Avatar name={user.full_name} src={user.has_photo ? `/api/people/${user.id}/photo?v=${user.photo_version}` : null} className="size-24 text-2xl" />
              <p className="font-semibold text-navy-900">{user.full_name}</p>
              <div className="flex gap-2">
                <input ref={fileRef} id="photo" type="file" accept={PHOTO_TYPES.join(',')} className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
                <Button size="sm" variant="secondary" loading={photo.busy === 'up'} onClick={() => fileRef.current?.click()}>Зураг солих</Button>
                {user.has_photo && <Button size="sm" variant="ghost" loading={photo.busy === 'del'} onClick={removePhoto}>Устгах</Button>}
              </div>
              <p className="text-xs text-slate-500">JPEG, PNG, WebP · 3 MB хүртэл</p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Бүртгэлийн мэдээлэл" />
            <CardBody>
              <dl className="-my-2.5 divide-y divide-slate-100">
                {(
                  [
                    ['Имэйл', user.email],
                    ['Эрх', ROLE_LABEL[user.role]],
                    ['Оюутны код', user.student_code],
                    ['Байгууллага', user.organization ?? 'СЭЗИС, МСМТ'],
                    ['Бүртгэсэн огноо', formatDate(user.created_at)],
                  ] as const
                )
                  .filter(([, v]) => v)
                  .map(([label, v]) => (
                    <div key={label} className="py-2.5">
                      <dt className="text-xs text-slate-500">{label}</dt>
                      <dd className="mt-0.5 text-sm font-medium text-navy-950 wrap-anywhere">{v}</dd>
                    </div>
                  ))}
              </dl>
            </CardBody>
          </Card>
        </div>
      </div>
      {user.role === 'student' && <div className="mt-6"><StudentRegistry /></div>}
    </>
  )
}

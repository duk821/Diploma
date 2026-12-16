'use client'

// Комисс томилох: үе шат бүрт (I, II, III үзлэг, урьдчилсан, жинхэнэ хамгаалалт) суух хүмүүсийг тусад нь сонгоно.
// Сонголт = оюутнаас бусад бүх идэвхтэй бүртгэлтэй хэрэглэгч; зөвхөн нарийн бичиг өөрчилнө (эрхлэгч харна).
import { useState } from 'react'
import { ChevronDown, Users } from 'lucide-react'
import { Button, Card, CardBody, Input } from '@/components/ui'
import { put } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { Milestone, Role } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

export interface CommitteeTeacher {
  id: number
  full_name: string
  role: Role
  position: string | null
  degree: string | null
  advising: number
}

/** Нэг үе шатны комисс: багш бүрийг check box-оор сонгоод хадгална. */
export function StageCommittee({ m, teachers, onSaved, canEdit }: { m: Milestone; teachers: CommitteeTeacher[]; onSaved: () => void; canEdit: boolean }) {
  const { run, busy } = useAction()
  const init = m.committee.filter((x) => !x.external).map((x) => x.user_id)
  const [picked, setPicked] = useState<number[]>(init)
  const changed = [...picked].sort().join() !== [...init].sort().join()
  const flip = (id: number) => canEdit && setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  // Сонгогдсон нь үргэлж харагдана; бусдыг нэрээр шүүнэ
  const shown = teachers.filter((t) => picked.includes(t.id) || !q.trim() || `${t.full_name} ${t.position ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))

  async function save() {
    // Одоо байгаа гишүүдийн үүрэг (дарга, нарийн бичиг) хадгалагдана; шинэ нь «гишүүн»
    const role = new Map(m.committee.map((x) => [x.user_id, x.role]))
    const members = picked.map((user_id) => ({ user_id, role: role.get(user_id) ?? 'member' }))
    if (await run('save', () => put(`/milestones/${m.id}/committee`, { members }), `${m.name}: комисс хадгалагдлаа.`)) onSaved()
  }

  return (
    <Card>
      {/* Үзлэг бүр хураагддаг; хадгалах товч хураасан үед ч харагдана */}
      <div className="flex items-center gap-3 px-5 py-4">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <ChevronDown className={cn('size-5 shrink-0 text-slate-400 transition-transform duration-200', !open && '-rotate-90')} aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold text-heading">{m.name}</span>
            <span className="mt-0.5 block text-xs text-slate-500 tabular">{picked.length} хүн сонгосон</span>
          </span>
        </button>
        {canEdit && changed && <Button size="sm" icon={<Users className="size-4" />} loading={busy === 'save'} onClick={save}>Хадгалах</Button>}
      </div>
      {open && <CardBody className="border-t border-line pt-4">
        {canEdit && (
          <Input className="mb-3 max-w-sm" placeholder="Нэрээр хайх…" aria-label={`${m.name}: хэрэглэгч хайх`} value={q} onChange={(e) => setQ(e.target.value)} />
        )}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((t) => {
            const on = picked.includes(t.id)
            return (
              <label key={t.id} className={cn('flex items-start gap-3 rounded-[14px] border p-3 transition-colors', canEdit && 'cursor-pointer', on ? 'border-brand-500 bg-brand-50' : 'border-line', canEdit && !on && 'hover:bg-paper')}>
                <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={on} disabled={!canEdit} onChange={() => flip(t.id)} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-heading">
                    {t.full_name}
                    {t.role !== 'advisor' && <span className="ml-1.5 text-xs font-normal text-slate-500">{ROLE_LABEL[t.role].toLowerCase()}</span>}
                  </span>
                  <span className="block text-xs text-slate-500">{[t.position, t.degree, t.advising ? `${t.advising} оюутан удирдаж буй` : null].filter(Boolean).join(' · ') || '—'}</span>
                </span>
              </label>
            )
          })}
        </div>
      </CardBody>}
    </Card>
  )
}

import type { Tone } from '@/components/ui'
import type { Decision, MilestoneCode, ProjectStatus, RecordStatus, Role, TopicStatus } from './types'

export const ROLE_LABEL: Record<Role, string> = {
  student: 'Оюутан',
  advisor: 'Багш',
  head: 'Тэнхимийн эрхлэгч',
  reviewer: 'Шүүмжлэгч',
  secretary: 'Нарийн бичиг',
  admin: 'Системийн админ',
  external: 'Гадны комиссын гишүүн',
}

export const PROJECT_STATUS: Record<ProjectStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Ноорог', tone: 'slate' },
  submitted: { label: 'Хянагдаж байна', tone: 'amber' },
  revision_requested: { label: 'Засвар хүссэн', tone: 'red' },
  rejected: { label: 'Татгалзсан', tone: 'red' },
  approved: { label: 'Батлагдсан', tone: 'green' },
}

export const TOPIC_STATUS: Record<TopicStatus, { label: string; tone: Tone }> = {
  proposed: { label: 'Хэлэлцүүлэгт', tone: 'slate' },
  open: { label: 'Сонгох боломжтой', tone: 'green' },
  taken: { label: 'Сонгогдсон', tone: 'blue' },
  closed: { label: 'Хаагдсан', tone: 'slate' },
}

export const RECORD_STATUS: Record<RecordStatus | 'none', { label: string; tone: Tone }> = {
  none: { label: 'Эхлээгүй', tone: 'slate' },
  draft: { label: 'Ноорог', tone: 'amber' },
  submitted: { label: 'Илгээсэн', tone: 'green' },
}

export const DECISION_LABEL: Record<Decision, string> = {
  approved: 'Баталсан',
  revision_requested: 'Засвар хүссэн',
  rejected: 'Татгалзсан',
}

export const MILESTONE_CODES: { code: MilestoneCode; label: string }[] = [
  { code: 'insp1', label: 'I үзлэг' },
  { code: 'insp2', label: 'II үзлэг' },
  { code: 'insp3', label: 'III үзлэг' },
  { code: 'pre_defense', label: 'Урьдчилсан хамгаалалт' },
  { code: 'review', label: 'Шүүмж' },
  { code: 'final_defense', label: 'Жинхэнэ хамгаалалт' },
]

export const COMMITTEE_ROLE = { chair: 'Дарга', member: 'Гишүүн', secretary: 'Нарийн бичиг' } as const

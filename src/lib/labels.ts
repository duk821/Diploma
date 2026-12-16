import type { Tone } from '@/components/ui'
import type { Decision, MilestoneCode, ProjectStatus, RecordStatus, Role, TopicStatus, TopicVote, TopicVotes } from './types'

export const ROLE_LABEL: Record<Role, string> = {
  student: 'Оюутан',
  advisor: 'Багш',
  head: 'Тэнхимийн эрхлэгч',
  reviewer: 'Шүүмжлэгч',
  secretary: 'Нарийн бичиг',
  admin: 'Системийн админ',
  external: 'Гадны комиссын гишүүн',
  dept_assistant: 'Тэнхимийн зохицуулагч',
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
  { code: 'insp4', label: 'IV үзлэг' },
  { code: 'pre_defense', label: 'Урьдчилсан хамгаалалт' },
  { code: 'review', label: 'Шүүмж' },
  { code: 'final_defense', label: 'Жинхэнэ хамгаалалт' },
]

export const COMMITTEE_ROLE = { chair: 'Дарга', member: 'Гишүүн', secretary: 'Нарийн бичиг' } as const

/** Сэдвийн ангилал бүр юу хийдгийг оюутанд тайлбарлана (thesis_types.code). */
export const THESIS_TYPE_INFO: Record<string, string> = {
  development: 'Бодит хэрэглэгчид зориулсан программ хангамж (веб, мобайл, десктоп систем) зохион бүтээж, хөгжүүлж, туршиж ажиллагаатай бүтээгдэхүүн гаргана.',
  analysis_design: 'Байгууллагын одоо байгаа үйл ажиллагаа, системийг судалж, шаардлагыг тодорхойлон шинэ системийн шинжилгээ, архитектур, загварчлалыг (UML, ӨС, интерфейс) боловсруулна.',
  research: 'Тодорхой асуудал, онол, технологийг судалгааны арга зүйгээр (судалгааны асуулт, өгөгдөл цуглуулах, шинжилгээ, дүгнэлт) гүнзгий судалж шинжлэх ухааны үр дүн гаргана.',
  certificate: 'Олон улсын хүлээн зөвшөөрөгдсөн мэргэжлийн сертификатын шалгалт өгч, бэлтгэл, мэдлэг ур чадвараа тайлагнана. Шалгалтыг тэнхимийн зөвшөөрсөн жагсаалтаас сонгоно.',
  innovation: 'Шинэ санаа, бизнес загвар, технологийн шийдлийг судалж, зах зээлийн хэрэгцээ, хэрэгжих боломжийг үнэлэн прототип ба хэрэгжүүлэх төлөвлөгөө боловсруулна.',
}

export const TOPIC_VOTE: Record<TopicVote, { label: string; tone: Tone }> = {
  approve: { label: 'Зөвшөөрөх', tone: 'green' },
  revise: { label: 'Сайжруулах', tone: 'amber' },
  reject: { label: 'Татгалзах', tone: 'red' },
}
/** Зөвшөөрсөн саналын хувь энэ босгоос дээш бол сэдэв ялгарч харагдана. */
export const VOTE_PASS_PCT = 70
export const approvePct = (v?: TopicVotes) => {
  const n = v ? v.approve + v.revise + v.reject : 0
  return n ? Math.round((v!.approve / n) * 100) : null
}

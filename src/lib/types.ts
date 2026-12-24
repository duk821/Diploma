// API-ийн хариуны төрлүүд (server/src-ийн SQL-тэй тохирно).
export type Role = 'student' | 'advisor' | 'head' | 'reviewer' | 'secretary' | 'admin' | 'external' | 'dept_assistant'
export type ProjectStatus = 'draft' | 'submitted' | 'revision_requested' | 'rejected' | 'approved'
export type TopicStatus = 'proposed' | 'open' | 'taken' | 'closed'
export type RecordStatus = 'draft' | 'submitted'
export type Decision = 'approved' | 'revision_requested' | 'rejected'
export type MilestoneCode = 'insp1' | 'insp2' | 'insp3' | 'insp4' | 'pre_defense' | 'final_defense' | 'review'

export interface User {
  id: number
  email: string
  full_name: string
  last_name: string | null
  first_name: string | null
  /** Зөвхөн /auth/me-ийн хариунд */
  has_photo?: boolean
  photo_version?: string | null
  role: Role
  student_code: string | null
  phone: string | null
  position: string | null
  organization: string | null
  is_active: boolean
  email_verified_at: string | null
  created_at: string
  /** Оюутан: нарийн бичиг гараар тэмдэглэнэ */
  survey_done: boolean
  fee_paid: boolean
  turnitin: boolean
  repository: boolean
  diploma: string | null
  /** ЭЗС албанаас авах: ромбо, дипломын төлбөр; ромбо; диплом; тууз; төгсөлтийн хувцас */
  rombo_paid: boolean
  rombo: boolean
  diploma_get: boolean
  sash: boolean
  gown: boolean
  /** Зөвхөн /auth/me: оюутан идэвхтэй улиралд өөрийн үнэлгээ бөглөөгүй бол /welcome руу */
  needs_self_assessment?: boolean
  /** Зөвхөн /auth/me: эрхлэгч идэвхтэй улиралд өөрийгөө нарийн бичгээр томилсон */
  acting_secretary?: boolean
}

export interface SelfAssessmentData {
  self_assessment: { credits: number; gpa: number; exam_score: number | null; courses_done: string[] } | null
  thresholds: { min_credits: number; min_gpa: number; min_exam: number; courses: { code: string; name: string }[] }
  flags: string[]
}

export interface AcademicYear {
  id: number
  name: string
  semester: 1 | 2
  start_date: string
  end_date: string
  is_active: boolean
  divergence_pct: number
  advisor_load_max: number
  pass_pct: number
  delta_max: number
  letter_scale: { letter: string; min: number }[]
  grade_status: GradeStatus
  sa_min_credits: number
  sa_min_gpa: number | string
  sa_min_exam: number
  sa_courses: string
  secretary_id: number | null
  review_days_before: number
  workload_rates: Partial<Record<WorkloadKey, number>>
}

export type WorkloadKey = 'topic_discussion' | 'inspection' | 'pre_defense' | 'final_committee' | 'review' | 'chair' | 'secretary' | 'advisor'

export interface ThesisType {
  code: string
  name: string
  min_members: number
  max_members: number
}

export type TopicVote = 'approve' | 'revise' | 'reject'
export interface TopicVotes {
  approve: number
  revise: number
  reject: number
  voters: { user_id: number; full_name: string; vote: TopicVote; comment: string }[]
}

export interface Topic {
  id: number
  academic_year_id: number
  thesis_type: string
  thesis_type_name: string
  min_members: number
  max_members: number
  title: string
  title_en: string | null
  problem: string
  objective: string
  expected_result: string
  organization: string | null
  /** Оюутанд ирэхгүй (staff-only талбарууд). */
  proposed_by?: number
  proposed_by_role?: Role | 'organization'
  org_contact?: { contact_name: string; email: string; phone: string | null } | null
  proposed_by_name: string
  status: TopicStatus
  request_status?: ProjectStatus | null
  students?: string | null
  comment_count?: number
  similar?: { id: number; title: string }[]
  /** Багш нарын санал (хэлэлцүүлэг); оюутанд ирэхгүй. */
  votes?: TopicVotes
  /** Зөвхөн оюутанд: өөрийн төслийн сэдэв. */
  is_mine?: boolean
  /** Оюутны өөрийн санал болгосон сэдэв; locked = хүсэлт хянагдаж/батлагдсан */
  is_own?: boolean
  locked?: boolean
  created_at: string
}

export interface TopicComment {
  id: number
  body: string
  created_at: string
  author_id: number
  author_name: string
}

export interface Member {
  student_id: number
  full_name: string
  student_code: string
  email: string
  is_leader: boolean
}

export interface Project {
  id: number
  topic_id: number
  academic_year_id: number
  advisor_id: number | null
  advisor_name: string | null
  status: ProjectStatus
  decision_comment: string | null
  submitted_at: string | null
  decided_at: string | null
  /** Сэдвийн сангийн сэдвийг цуцлах хүсэлт (тэнхим шийднэ) */
  cancel_requested_at: string | null
  cancel_reason: string | null
  title: string
  title_en: string | null
  thesis_type: string
  thesis_type_name: string
  min_members: number
  max_members: number
  proposed_by: number
  proposed_by_name: string
  proposed_by_role: Role
  members: Member[]
  repo_url: string | null
  total_points: number | null
  max_points: number | null
  missing_count: number | null
}

export interface MilestoneScore {
  milestone_id: number
  code: MilestoneCode
  name: string
  sort_order: number
  max_score: number
  points: number | null
  evaluator_count: number
  spread_pct: number | null
  divergence_pct: number
}

export interface ProjectDetail {
  project: Project
  decisions: { decision: Decision; comment: string | null; created_at: string; decided_by_name: string }[]
  milestone_scores: MilestoneScore[]
  schedule: { id: number; milestone_id: number; milestone_name: string; starts_at: string; ends_at: string; room: string | null }[]
  review: { id: number; status: RecordStatus; due_date: string | null; submitted_at: string | null; reviewer_name: string; reviewer_id?: number } | null
  access: { is_member: boolean; is_leader: boolean; is_advisor: boolean; is_reviewer: boolean; is_committee: boolean; is_staff: boolean }
}

export interface RubricLevel {
  id: number
  label: string
  min_score: number
  max_score: number
  description: string
}

export interface Criterion {
  id: number
  thesis_type: string
  name: string
  description: string
  max_score: number
  sort_order: number
  rubric: RubricLevel[]
}

export interface Milestone {
  id: number
  academic_year_id: number
  code: MilestoneCode
  name: string
  sort_order: number
  max_score: number
  start_date: string | null
  due_date: string | null
  room: string | null
  is_open: boolean
  instructions: string
  criteria: Criterion[]
  committee: { user_id: number; full_name: string; role: 'chair' | 'member' | 'secretary'; external: boolean }[]
}

export interface EvaluationTask {
  project_id: number
  title: string
  milestone_id: number
  milestone_name: string
  code: MilestoneCode
  sort_order: number
  due_date: string | null
  is_open: boolean
  as_advisor: boolean
  evaluation_id: number | null
  status: 'none' | RecordStatus
  members: string
}

export interface EvaluationForm {
  project_title: string
  milestone: { id: number; name: string; code: MilestoneCode; max_score: number; is_open: boolean }
  criteria: { id: number; name: string; max_score: number; sort_order: number; rubric: RubricLevel[] }[]
  evaluation: { id: number; status: RecordStatus; feedback: string; submitted_at: string | null; return_reason: string | null; scores: { criterion_id: number; score: number; comment: string }[] } | null
}

export interface ProjectEvaluation {
  id: number
  milestone_id: number
  milestone_name: string
  sort_order: number
  status: RecordStatus
  feedback: string
  submitted_at: string | null
  evaluator_name: string
  total: number | null
  max_total: number | null
  scores: { criterion_id: number; name: string; score: number; max_score: number; comment: string }[]
}

export interface Review {
  id: number
  project_id: number
  reviewer_id: number
  reviewer_name: string
  title: string
  thesis_type: string
  thesis_type_name: string
  members: string
  due_date: string | null
  significance: string
  ideas: string
  analysis: string
  weaknesses: string
  conclusion: string
  score_percent: number | null
  criteria: (number | null)[]
  status: RecordStatus
  submitted_at: string | null
  return_reason: string | null
}

/** Шүүмжийн хуудасны загвар (сэдвийн төрлөөр сервер сонгоно). */
export interface ReviewSheet {
  criteria: string[]
  sections: { key: 'significance' | 'ideas' | 'analysis' | 'weaknesses' | 'conclusion'; label: string }[]
}

export interface ReviewListItem {
  id: number
  project_id: number
  status: RecordStatus
  due_date: string | null
  submitted_at: string | null
  score_percent: number | null
  title: string
  thesis_type_name: string
  members: string
  year_name?: string
  current?: boolean
}

export interface Submission {
  id: number
  milestone_id: number
  milestone_name: string
  file_name: string
  mime_type: string
  size_bytes: number
  version: number
  note: string | null
  created_at: string
  uploaded_by_name: string
  ai: AiCheck | null
  ai_deep: AiCheck | null
}

export type AiVerdict = 'ok' | 'partial' | 'missing'
export type AiEngine = 'off' | 'heuristic' | 'claude'
/** AI нийцлийн шалгалт — зөвхөн зөвлөмж, оноо биш. */
export interface AiCheck {
  kind: 'quick' | 'deep'
  status: 'pending' | 'done' | 'failed'
  overall_percent: number | null
  verdict: AiVerdict | null
  error: string | null
  model: string | null
  updated_at: string
  result: {
    summary: string
    truncated: boolean
    criteria: { criterion_id: number; name: string; percent: number; verdict: AiVerdict; evidence: string; suggestion: string }[]
  } | null
}

export interface ProtocolNote {
  id: number
  milestone_id: number
  milestone_name: string
  speaker: string | null
  note: string
  created_at: string
  author_name: string
}

export interface ReportRow {
  project_id: number
  title: string
  thesis_type_name: string
  advisor_name: string | null
  members: string
  scores: { code: MilestoneCode; name: string; max_score: number; points: number | null }[]
  total_points: number | null
  max_points: number | null
  missing_count: number | null
}

// ------------------------------------------------------------------ Дүнгийн нэгтгэл (P7)
export type GradeStatus = 'open' | 'checked' | 'approved'

export interface Gradebook {
  year: { id: number; name: string; semester: number; grade_status: GradeStatus; grade_checked_at: string | null; grade_approved_at: string | null; pass_pct: number; delta_max: number; divergence_pct: number }
  milestones: { id: number; code: MilestoneCode; name: string; max_score: number }[]
  rows: GradeRow[]
}

export interface GradeRow {
  student_id: number
  full_name: string
  student_code: string
  project_id: number
  title: string
  advisor_name: string | null
  scores: { milestone_id: number; points: number | null; evaluator_count: number; spread_pct: number | null }[]
  total_points: number
  missing_count: number
  delta: number
  delta_reason: string | null
  postponed: boolean
  final_points: number | null
  letter: string | null
}

export interface EvaluatorTotal {
  project_id: number
  title: string
  milestone_id: number
  milestone_name: string
  evaluator_name: string
  total: number
  max_total: number
  percent: number
}

export interface GradeHistory {
  changes: { id: number; created_at: string; table_name: string; action: 'INSERT' | 'UPDATE' | 'DELETE'; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; actor_name: string | null }[]
  events: { id: number; action: 'checked' | 'approved' | 'reopened'; reason: string | null; created_at: string; actor_name: string | null }[]
}

export interface ImportIssue {
  sheet: string
  row: number
  message: string
}
export interface ImportResult {
  committed: boolean
  teachers: { created: number; updated: number; photos: number }
  topics: { created: number; skipped: number }
  errors: ImportIssue[]
  warnings: ImportIssue[]
}
export interface Teacher {
  id: number
  full_name: string
  role: Role
  email: string
  position: string | null
  degree: string | null
  room: string | null
  research: string | null
  courses: string | null
  bio: string | null
  has_photo: boolean
  advising: number
  open_topics: number
}

// P8
export interface AssignmentMilestone {
  id: number
  code: MilestoneCode
  name: string
  sort_order: number
  max_score: number
  start_date: string | null
  due_date: string | null
  is_open: boolean
  // оюутан
  submissions?: number
  last_submitted_at?: string | null
  points?: number | null
  evaluator_count?: number
  /** Өмнөх үзлэгт тэнцээгүй тул энэ үзлэгт орохгүй */
  locked?: boolean
  // багш
  projects?: number
  submitted?: number
  my_total?: number
  my_done?: number
}
export interface Assignments {
  view: 'student' | 'staff'
  project_id: number | null
  milestones: AssignmentMilestone[]
}
export interface BoardRow {
  project_id: number
  title: string
  members: string
  as_advisor: boolean
  can_evaluate: boolean
  locked: boolean
  submission: { id: number; version: number; created_at: string; late: boolean } | null
  my_status: 'none' | RecordStatus
  points: number | null
  evaluator_count: number
  postponed: boolean
}
export interface Board {
  milestone: { id: number; code: MilestoneCode; name: string; max_score: number; due_date: string | null; is_open: boolean }
  rows: BoardRow[]
}
export interface SubmissionComment {
  id: number
  body: string
  created_at: string
  author_name: string
  author_role: Role
}
export interface ExternalForm {
  project_title: string
  milestone: { id: number; name: string; code: MilestoneCode; max_score: number }
  criteria: { id: number; name: string; max_score: number; sort_order: number }[]
  members: { user_id: number; full_name: string; organization: string | null; evaluation: EvaluationForm['evaluation'] }[]
}
export type PlanStatus = 'draft' | 'submitted' | 'approved' | 'returned'
export interface Defense {
  defense: {
    pre_defense_result: 'passed' | 'failed' | null
    pre_defense_reason: string | null
    pre_defense_by_name: string | null
    pre_defense_at: string | null
    hardcopy_at: string | null
    hardcopy_by_name: string | null
    plagiarism_pct: number | null
    plagiarism_at: string | null
    reference: string | null
    reference_at: string | null
    suspended_at: string | null
    suspended_by_name: string | null
    suspended_reason: string | null
  } | null
  plan: { content: string; status: PlanStatus; comment: string | null; decided_by_name: string | null; decided_at: string | null; updated_at: string } | null
  suggestion: { points: number | null; max_score: number | null; pass_pct: number | null; result: 'passed' | 'failed' | null }
  postponed: boolean
  readiness: { ready: boolean; items: { key: string; label: string; ok: boolean }[] }
}

// ---------------------------------------------------------------- P9: нүүр, мэдэгдэл, хуанли, суваг
export interface AppNotification {
  id: number
  kind: string
  title: string
  body: string
  link: string | null
  read_at: string | null
  created_at: string
}
export interface Notifications {
  unread: number
  notifications: AppNotification[]
}
export interface Dashboard {
  year: { id: number; name: string; semester: number; grade_status: string } | null
  stats: { label: string; value: number | string; max?: number | null }[]
  progress: { label: string; value: number; total: number | null; href: string }[]
  todo: { tone: 'accent' | 'red' | 'brand'; text: string; href: string }[]
}
export type CalendarKind = 'department' | 'defense' | 'review' | 'meeting' | 'personal'
export interface CalendarItem {
  id: string
  kind: CalendarKind
  title: string
  subtitle: string
  date: string
  start_time: string | null
  end_time: string | null
  event_id: number | null
  editable: boolean
  link: string | null
}
export interface Post {
  id: number
  kind: 'notice' | 'task'
  title: string
  body: string
  pinned: boolean
  milestone_id: number | null
  due_date: string | null
  created_at: string
  author_id: number
  author_name: string
  author_role: Role
  can_manage: boolean
  comments: number
  reactions: number
  reacted: boolean
  attachments: { id: number; file_name: string; size_bytes: number }[]
}
export interface PostComment {
  id: number
  body: string
  created_at: string
  author_name: string
  author_role: Role
}

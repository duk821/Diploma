# Архитектур

Огноо: 2026-12-03. Шийдвэрүүд (S1–S14, W1–W8): [PLAN.md](PLAN.md).

## 1. Ерөнхий бүтэц

```mermaid
flowchart LR
  U[Хөтөч] -->|HTTPS, cookie dtpms_session| W[Next.js web<br/>proxy.ts + App Router]
  W -->|rewrite /api/*| A[NestJS API]
  U -.->|signed URL PUT/GET| S[(Supabase Storage<br/>private bucket)]
  A --> D[(PostgreSQL<br/>Supabase)]
  A --> R[(Upstash Redis<br/>login limiter)]
  A --> M[Resend<br/>имэйл]
  A -->|signed URL олгох, stat, remove| S
```

- **Нэг origin**: browser зөвхөн web-ийн домэйнтой харьцана. Next.js нь `/api/*` хүсэлтийг `API_ORIGIN` руу дамжуулдаг тул cookie first-party, `SameSite=Lax` байж, CORS шаардлагагүй.
- **Файл** API-аар дамжихгүй. Хэрэглэгч Storage руу шууд хуулна, учир нь Vercel function-ий body-ийн хэмжээ хязгаартай. API нь confirm үед объектын хэмжээ, төрөл, түлхүүрийн угтварыг (`projects/{pid}/{mid}/`) шалгана. Шаардлага хангаагүй бол объектыг устгана.
- **Next.js-д бизнес дүрэм байхгүй.** `proxy.ts` нь зөвхөн UX-д зориулсан: cookie байхгүй бол `/login` руу шилжүүлнэ. `RoleGate` нь эрхгүй хуудсанд тайлбар харуулна.

## 2. Хүсэлтийн урсгал (API)

```
Request → helmet, cookie-parser → AuthGuard (глобал)
   1. @Public биш бол: аюултай method-ийн Origin ∈ ALLOWED_ORIGINS (CSRF)
   2. JWT (cookie) шалгах → хэрэглэгчийг DB-ээс дахин унших (is_active, role таарах ёстой; FR-03)
   3. @Roles(...) шалгах
→ Controller: zod-оор шалгах → projectAccess() (гишүүн/удирдагч/комисс/staff) → asUser(db, user, tx)
   tx бүрт set_config('app.user_id','app.role') → trigger, audit_log
→ AllExceptionsFilter: ZodError, HttpError, pg алдааны код (23505/23503/23514/42501/P0002) → { error: { code, message, fields? } } (монгол хэлээр)
```

## 3. Хамгаалалтын давхарга

| Давхарга | Юу хийх вэ |
|---|---|
| AuthGuard | Анхдагчаар бүх route хаалттай. `@Public()` нь login, signup, verify-email, resend, logout, health-д л хэрэглэгдэнэ |
| Controller | Эрх (`@Roles`), өгөгдлийн хамаарал (`projectAccess`), төлөвийн дүрэм (засварлах боломжтой төлөв, нээлттэй milestone) |
| DB constraint | Нэг идэвхтэй улирал. Нэг сэдэвт нэг идэвхтэй төсөл (`projects_topic_active_uk`: submitted/revision_requested/approved), энэ нь «түрүүлж илгээсэн нь авна» дүрмийг хангана. Нэг ахлагч. Онооны хязгаар |
| DB trigger | Зөвхөн эрхтэй хүн үнэлнэ (head, удирдагч, комисс). Хаагдсан milestone түгжигдэнэ. `decide_project` батлах үед `advisor_id = topics.proposed_by` болгоно. `audit_log` |
| Login limiter | Имэйл тус бүрт 5 буруу оролдлого хийвэл 15 минут түгжинэ (Upstash) |
| Signup | Зөвхөн `@ufe.edu.mn` домэйн. Токен sha256-аар хадгалагдаж, 24 цаг хүчинтэй. Баталгаажаагүй бол login 403 `not_verified` буцаана. Дахин илгээх хүсэлт үргэлж 204 буцаана (имэйлийн жагсаалт задруулахгүй), 60 секундын завсартай |

## 4. Өгөгдлийн сан (19 хүснэгт)

```mermaid
erDiagram
  users ||--o| email_verifications : ""
  academic_years ||--o{ topics : ""
  academic_years ||--o{ milestones : ""
  thesis_types ||--o{ topics : ""
  users ||--o{ topics : "proposed_by"
  topics ||--o{ projects : "нэг идэвхтэй"
  users ||--o{ projects : "advisor_id"
  projects ||--o{ project_members : ""
  users ||--o{ project_members : "student_id"
  projects ||--o{ topic_decisions : ""
  milestones ||--o{ criteria : "thesis_type тус бүр"
  criteria ||--o{ rubric_levels : ""
  milestones ||--o{ committee_members : ""
  milestones ||--o{ schedule_slots : ""
  projects ||--o{ submissions : "version"
  projects ||--o{ evaluations : ""
  evaluations ||--o{ evaluation_scores : ""
  projects ||--o| reviews : ""
  projects ||--o{ protocol_notes : ""
  users ||--o{ audit_log : ""
```

View-үүд: `v_evaluator_totals`, `v_milestone_scores` (үнэлэгчдийн хувийн дундаж × дээд оноо), `v_project_totals`, `v_year_score_structure` (нийлбэр = 100 эсэх).

### Төслийн төлөв

```mermaid
stateDiagram-v2
  [*] --> draft: оюутан сэдэв сонгох (ахлагч болно)
  draft --> submitted: ахлагч илгээх (гишүүд ≥ min, сэдэв нээлттэй, түрүүлсэн)
  submitted --> approved: head батлах → удирдагч автоматаар
  submitted --> revision_requested: head (тайлбар заавал)
  submitted --> rejected: head (тайлбар заавал), сэдэв чөлөөлөгдөнө
  revision_requested --> submitted: засаад дахин илгээх
  rejected --> submitted: дахин илгээх
  draft --> [*]: ахлагч устгах
  rejected --> [*]: ахлагч устгах
```

## 5. Web route

| Route | Эрх | Хуудас |
|---|---|---|
| `/login`, `/signup`, `/verify-email` | Нийтийн | Нэвтрэх, оюутны бүртгэл, имэйл баталгаажуулах |
| `/` | Бүгд | Эрхийн эхний цэс рүү шилжүүлнэ |
| `/profile` | Бүгд | Мэдээлэл, нууц үг солих |
| `/my-project` | student | Баг, илгээх, материал, оноо, зөвлөмж, шүүмж |
| `/topics` | Бүгд | Сэдвийн сан (оюутан эндээс сонгоно) |
| `/teacher/topics` | advisor, head | Миний сэдвүүд |
| `/projects`, `/projects/[id]` | head, secretary, advisor, reviewer | Жагсаалт (`?status=submitted` нь сэдэв батлах дараалал), дэлгэрэнгүй |
| `/evaluations`, `/evaluations/[pid]/[mid]` | head, advisor, reviewer, secretary | Үнэлэх ажлууд, рубриктэй маягт |
| `/reviews`, `/reviews/[id]` | reviewer, advisor, head (+ төслийн хуудаснаас) | Шүүмж |
| `/settings`, `/settings/milestones/[id]` | head, secretary | Жил, milestone, шалгуур, рубрик, комисс, хуваарь |
| `/reports` | head, secretary | Онооны тайлан, CSV |
| `/users` | secretary, head, admin | Хэрэглэгч удирдах |

## 6. API

Бүх route `/api` угтвартай. Хамгаалалт: `@Roles` нь эрхийн шүүлт, «хандалт» гэдэг нь `projectAccess` буюу тухайн төсөлтэй холбоотой хүн эсэх.

| Хэсэг | Route | Эрх |
|---|---|---|
| auth | `POST login, logout, signup, verify-email, resend-verification` | Нийтийн |
| auth | `GET/PATCH me`, `POST password` | Нэвтэрсэн |
| users | `GET, POST /users`, `PATCH /users/:id`, `POST /users/:id/reset-password` | secretary, head, admin |
| catalog | `GET academic-years, thesis-types`; `POST academic-years`, `POST academic-years/:id/activate` | унших: бүгд; бичих: head, secretary |
| topics | `GET /topics, /topics/:id`; `POST`, `PATCH :id`, `POST :id/close, :id/reopen` | бичих: advisor, head (зөвхөн өөрийн сэдэв, эсвэл head) |
| projects | `POST /projects`, `GET /projects/mine` | student |
| projects | `GET /projects` | head, secretary, advisor, reviewer |
| projects | `GET :id`; `POST :id/members`, `DELETE :id/members/:sid`, `POST :id/submit`, `DELETE :id` | хандалт (ахлагч, гишүүн) |
| projects | `POST :id/decision` | head |
| milestones | `GET /milestones`, `GET :id/schedule` | унших |
| milestones | `POST`, `PATCH :id`, criteria, rubric, `PUT :id/committee`, `PUT/DELETE :id/schedule` | head, secretary |
| evaluations | `GET evaluations/tasks`, `GET/PUT projects/:pid/milestones/:mid/evaluation` | үнэлэгч (head, удирдагч, комисс) |
| evaluations | `GET projects/:pid/evaluations`; `POST evaluations/:id/reopen` | хандалт; secretary |
| reviews | `PUT projects/:pid/review` | head, secretary |
| reviews | `GET reviews/mine`, `GET/PUT reviews/:id` | томилогдсон шүүмжлэгч (гишүүн зөвхөн илгээсний дараа уншина) |
| reviews | `POST reviews/:id/reopen`, `POST projects/:pid/protocol-notes` | secretary |
| submissions | `POST projects/:pid/submissions/upload-url`, `POST projects/:pid/submissions` | төслийн гишүүн (батлагдсан, milestone нээлттэй) |
| submissions | `GET projects/:pid/submissions`, `GET submissions/:id/download` | хандалт |
| reports | `GET reports/scores`, `GET reports/scores.csv` | head, secretary |

## 7. Байршуулалт (төлөвлөгөө, хийгээгүй)

- Vercel-д хоёр project үүсгэнэ: web (root `/`, env `API_ORIGIN`) болон api (root `server/`). NestJS-ийг Vercel function болгон ажиллуулахыг **туршаагүй**.
- Deploy бүрийн өмнө `npm --prefix server run migrate` ажиллуулна.
- Supabase bucket `submissions` нь private байна: 20 MB хязгаар, PDF/DOCX/PPTX төрөл.

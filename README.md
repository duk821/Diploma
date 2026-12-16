# ДТЯУС — Тэнхимийн дипломын төслийн явцын удирдлагын систем

**Department Thesis Progress Management System (DTPMS)**: СЭЗИС-ийн МСМ-ийн тэнхимийн дипломын системийн ажлыг дэмжинэ. Хамрах хүрээ:

- сэдвийн сан, сэдэв сонгох, сэдэв батлах;
- ментор багш болон шүүмжлэгч томилох;
- I–III үзлэг, урьдчилсан болон жинхэнэ хамгаалалтын үнэлгээ;
- комисс, хуваарь, протокол;
- материал хуулах, онооны тайлан.

## Технологи

| Давхарга | Сонголт |
|---|---|
| Web | Next.js 16 (App Router) + React 19 + TypeScript, Tailwind CSS v4, Lucide icons (`/`) |
| API | NestJS 12 + SWC (`server/`) |
| Нэвтрэлт | NestJS JWT, httpOnly cookie `dtpms_session`, CSRF-ийн эсрэг Origin шалгалт. Supabase Auth **ашиглахгүй** |
| Өгөгдлийн сан | PostgreSQL (Supabase). Локалд PGlite ашиглана |
| Файл | Supabase Storage, private bucket, signed URL. Файл API-аар дамжихгүй |
| Нэвтрэх оролдлогын хязгаар | Upstash Redis (5 буруу оролдлого → 15 минут түгжинэ). Локалд санах ойд хадгална |
| Имэйл | Resend (бүртгэл баталгаажуулах). Локалд консолд хэвлэнэ |
| Тест | Vitest + supertest (API), PGlite (schema) |
| Байршуулалт | Vercel (төлөвлөсөн, **одоогоор deploy хийгээгүй**) |

Browser зөвхөн Next.js-тэй харьцана. Next.js нь `/api/*` хүсэлтийг `API_ORIGIN` руу rewrite хийнэ. Ингэснээр cookie first-party байж, CORS шаардлагагүй болно.

## Бүтэц

```
src/                     Next.js web
  app/(public)/          login, signup, verify-email
  app/(app)/             нэвтэрсний дараах хуудсууд (AppShell + эрхийн цэс)
  components/            ui.tsx, AppShell, auth (AuthProvider, RoleGate), ProjectView, toast
  lib/                   api.ts (fetch client), types.ts, labels.ts, useAsync, useAction
  proxy.ts               cookie байхгүй бол /login руу шилжүүлнэ (зөвхөн UX, хамгаалалт API-д)
server/                  NestJS API
  db/schema.sql          19 хүснэгт, view, trigger, audit
  db/test-schema.mjs     schema тест
  src/                   auth, users, catalog, projects, milestones, evaluations, reviews, reports, submissions
  test/                  API тест (Vitest)
docs/                    PLAN, ARCHITECTURE, HANDOFF, demo/тестийн загвар
```

## Локалд ажиллуулах

Шаардлага: Node.js 20.9+ (Next 16-ийн доод шаардлага; v24 дээр шалгасан). PostgreSQL суулгах шаардлагагүй: `DATABASE_URL` хоосон бол API нь `server/.data/pglite`-ийг автоматаар ашиглана.

```powershell
npm install
npm --prefix server install
Copy-Item server/.env.example server/.env
Copy-Item .env.example .env.local
```

`server/.env` файлд дор хаяж `JWT_SECRET` (32+ тэмдэгт) болон `SEED_DEMO_PASSWORD` (8+ тэмдэгт)-ийг бөглөнө.

```powershell
npm --prefix server run build
npm --prefix server run seed
```

Хоёр терминалд:

```powershell
npm --prefix server run dev
```

```powershell
npm run dev
```

Web `http://localhost:3000` хаягаар, API `http://localhost:4000/api` хаягаар нээгдэнэ.

### Demo бүртгэлүүд (seed)

Нууц үг нь бүгдэд `SEED_DEMO_PASSWORD`. Бүх нэр зохиомол.

| Эрх | Имэйл |
|---|---|
| Нарийн бичиг | `secretary@example.com` |
| Тэнхимийн эрхлэгч | `head@example.com` |
| Ментор багш | `advisor1@example.com`, `advisor2@example.com`, `advisor3@example.com` |
| Шүүмжлэгч | `reviewer@example.com` |
| Оюутан | `student1@example.com`, `student2@example.com`, `student3@example.com` |

Seed нь `admin` эрхтэй хэрэглэгч үүсгэдэггүй. Admin-ийг нарийн бичиг эсвэл эрхлэгч **Хэрэглэгчид** хуудаснаас нэмнэ. Seed нь 1 идэвхтэй улирал болон 6 milestone үүсгэнэ, сэдэв үүсгэхгүй.

## Орчны хувьсагч

Бүх хувьсагчийн тайлбар `server/.env.example`, `.env.example` файлд байна. Production орчинд (`NODE_ENV=production`) дараах хувьсагчгүй бол API асахгүй (fail-fast):

- `DATABASE_URL`;
- `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`;
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`;
- `RESEND_API_KEY`, `EMAIL_FROM`;
- `APP_URL`.

> `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET` зэрэг нууц утгыг **зөвхөн API-ийн орчинд** хадгална. Web (Next.js)-д, Git-д хэзээ ч бүү оруул.

## Тест ба шалгалт

| Команд | Юуг шалгана | Сүүлийн үр дүн (2026-12-03) |
|---|---|---|
| `npm --prefix server test` | API: UC1, cookie/CSRF, login limiter, W1–W8 workflow, storage | 51/51 |
| `npm --prefix server run test:schema` | Schema: constraint, trigger, эрх, онооны view | 55/55 |
| `npm --prefix server run typecheck` | API TypeScript | 0 алдаа |
| `npm run typecheck` | Web TypeScript | 0 алдаа |
| `npm run build` | Next.js production build | OK (19 route) |

Next→API замаар curl-ээр E2E шалгасан: нэвтрэх, proxy-ийн redirect, сэдэв → төсөл → түрүүлж илгээсэн нь авах → батлах → автомат ментор багш, CSV тайлан, 403, CSRF. Браузераар гараар бүрэн туршиж амжаагүй.

## Эрх ба workflow

| Эрх | Боломж |
|---|---|
| **Оюутан** | `@ufe.edu.mn` хаягаар өөрөө бүртгүүлж, имэйлээ баталгаажуулна. Сэдвийн сангаас сэдэв сонгоно: ганцаараа эсвэл оюутны кодоор баг бүрдүүлнэ. **Түрүүлж илгээсэн баг** сэдвийг авна. Батлагдсаны дараа материал хуулж, оноо, зөвлөмж, шүүмжээ харна |
| **Багш (advisor)** | Сэдэв нэмэх, засах, хаах. Түүний сэдвийг сонгосон төсөл батлагдахад тухайн багш **автоматаар ментор багш** болно. Өөрийн оюутныг бүх үе шатад үнэлнэ |
| **Тэнхимийн эрхлэгч (head)** | Сэдэв **батлах**, засвар хүсэх, татгалзах (зөвхөн head). Бүх төслийг үнэлнэ. Тохиргоо, тайлан, хэрэглэгч удирдана. Сэдэв нэмж болно |
| **Нарийн бичиг (secretary)** | Хичээлийн жил, milestone, шалгуур, рубрик, комисс, хуваарь тохируулна. Шүүмжлэгч томилно. **Протокол** бичнэ (зөвхөн secretary). Илгээсэн үнэлгээ, шүүмжийг засварт нээнэ. Тайлан, хэрэглэгч удирдана |
| **Комиссын гишүүн** | Тухайн milestone-ийн комисст орсон багш, эрхлэгч эсвэл шүүмжлэгч батлагдсан бүх төслийг үнэлнэ |
| **Шүүмжлэгч (reviewer)** | Өөрт томилогдсон төслийн шүүмжийг бичиж, хувиар оноо өгнө |
| **Admin** | Зөвхөн хэрэглэгчийн бүртгэл удирдана. Батлах, үнэлэх эрхгүй |

Хамгаалалт frontend дээр нуух хэлбэрээр хийгдээгүй. API-ийн глобал `AuthGuard` (`@Roles`, төслийн хандалт) болон DB-ийн constraint ба trigger давхар шалгана.

## Онооны тооцоо

- Үе шат бүрийн дээд оноо milestone-д тохируулагдана. Улирлын нийлбэр 100 байх ёстой; зөрвөл тохиргооны хуудас анхааруулга харуулна.
- Үнэлэгч бүр төслийн төрлийн шалгуураар оноо өгнө. Үе шатын оноо = үнэлэгчдийн хувийн дундаж × үе шатын дээд оноо (`v_milestone_scores`).
- Шүүмжийн оноо = шүүмжлэгчийн хувь × шүүмжийн үе шатын дээд оноо.
- Нийт оноо болон дутуу үе шатын тоог `v_project_totals` гаргана. Тайланг CSV хэлбэрээр татна.

## Мэдэгдэж буй хязгаарлалт

- Vercel deploy болон бодит Supabase, Upstash, Resend холболтыг **туршаагүй** (локалд PGlite, санах ой, консол ашигласан).
- Resend-ээр имэйл илгээхэд баталгаажсан илгээгч домэйн шаардлагатай. Энэ асуудал шийдэгдээгүй байна.
- Нууц үгээ мартсан хэрэглэгч өөрөө сэргээх боломжгүй. Нарийн бичиг шинэчилж өгнө.
- Мэдэгдэл (имэйл, push) зөвхөн бүртгэлийн баталгаажуулалтад ашиглагдана.

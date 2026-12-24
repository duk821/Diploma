import { z } from 'zod'

export const ROLES = ['student', 'advisor', 'head', 'reviewer', 'secretary', 'admin', 'dept_assistant'] as const

export const USER_COLUMNS =
  'id, email, full_name, last_name, first_name, role, student_code, phone, position, organization, degree, room, research, courses, bio, survey_done, fee_paid, turnitin, repository, diploma, rombo_paid, rombo, diploma_get, sash, gown, is_active, email_verified_at, created_at, updated_at'

const email = z
  .string({ error: 'Имэйл хаягаа оруулна уу.' })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'Имэйл хаяг буруу байна.' }))

export const password = z
  .string({ error: 'Нууц үгээ оруулна уу.' })
  .min(8, { error: 'Нууц үг хамгийн багадаа 8 тэмдэгт байна.' })
  .max(128, { error: 'Нууц үг хэт урт байна.' })

const optionalText = z
  .string()
  .trim()
  .max(200, { error: '200 тэмдэгтээс ихгүй байна.' })
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()

const studentCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6,12}$/, { error: 'Оюутны код 6–12 латин үсэг, тооноос бүрдэнэ.' })

const role = z.enum(ROLES, { error: 'Эрхийн түвшин буруу байна.' })
const fullName = z.string({ error: 'Овог, нэрээ оруулна уу.' }).trim().min(2, { error: 'Овог, нэрээ бүтэн бичнэ үү.' }).max(120)

export const loginSchema = z.object({
  email,
  password: z.string({ error: 'Нууц үгээ оруулна уу.' }).min(1, { error: 'Нууц үгээ оруулна уу.' }),
})

export const changePasswordSchema = z.object({
  current_password: z.string({ error: 'Одоогийн нууц үгээ оруулна уу.' }).min(1, { error: 'Одоогийн нууц үгээ оруулна уу.' }),
  new_password: password,
})

export const createUserSchema = z
  .object({
    email,
    full_name: fullName,
    role,
    student_code: studentCode.optional(),
    phone: optionalText,
    position: optionalText,
    organization: optionalText,
    password,
  })
  .superRefine((v, ctx) => {
    if (v.role === 'student' && !v.student_code) {
      ctx.addIssue({ code: 'custom', path: ['student_code'], message: 'Оюутны кодыг заавал оруулна.' })
    }
  })

export const updateUserSchema = z
  .object({
    full_name: fullName,
    role,
    student_code: studentCode.nullable(),
    phone: optionalText,
    position: optionalText,
    organization: optionalText,
    is_active: z.boolean({ error: 'Идэвхтэй эсэхийг true/false-аар илэрхийлнэ.' }),
    survey_done: z.boolean(),
    fee_paid: z.boolean(),
    turnitin: z.boolean(),
    repository: z.boolean(),
    diploma: optionalText,
    rombo_paid: z.boolean(),
    rombo: z.boolean(),
    diploma_get: z.boolean(),
    sash: z.boolean(),
    gown: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: 'Өөрчлөх талбар алга.' })

export const resetPasswordSchema = z.object({ password })

export const listUsersQuery = z.object({
  role: role.optional(),
  /** Ангилал: багш (багш, эрхлэгч), оюутан, бусад (ажилтан, шүүмжлэгч, гадны комиссын гишүүн) */
  group: z.enum(['teacher', 'student', 'other']).optional(),
  q: z.string().trim().max(100).optional(),
  active: z.enum(['true', 'false']).optional(),
})

export { idParam } from '../common/validation.js'

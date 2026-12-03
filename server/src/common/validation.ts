import { z } from 'zod'

export const idParam = z.coerce.number({ error: 'ID буруу байна.' }).int().positive({ error: 'ID буруу байна.' })
export const parseId = (raw: unknown) => idParam.parse(raw)

export const text = (max: number, required = 'Энэ талбарыг бөглөнө үү.') =>
  z.string({ error: required }).trim().min(1, { error: required }).max(max, { error: `${max} тэмдэгтээс ихгүй байна.` })

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `${max} тэмдэгтээс ихгүй байна.` })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()

export const isoDate = z.iso.date({ error: 'Огноо YYYY-MM-DD хэлбэртэй байна.' })
export const score = z.coerce.number({ error: 'Оноо тоо байна.' }).min(0, { error: 'Оноо сөрөг байж болохгүй.' })

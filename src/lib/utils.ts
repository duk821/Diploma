import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Огноо, цагийг үргэлж Улаанбаатарын цагаар харуулна (хөтөч/серверийн цагийн бүсээс үл хамаарна). */
export const TIME_ZONE = 'Asia/Ulaanbaatar'
const ubFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

function ubParts(d: Date) {
  const p = Object.fromEntries(ubFormat.formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}.${p.month}.${p.day}`, time: `${p.hour}:${p.minute}` }
}

/** 2026-12-01 → "2026.12.01"; timestamp бол УБ-ын огноо. */
export function formatDate(value: string | null | undefined) {
  if (!value) return '—'
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.replaceAll('-', '.') // зөвхөн огноо: цагийн бүсгүй
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : ubParts(d).date
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const p = ubParts(d)
  return `${p.date} ${p.time}`
}

/** 8 → "8", 7.5 → "7.5" */
export function formatScore(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (Number.isNaN(n)) return '—'
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '')
}

/** API-ийн алдаа аль хэдийн монгол мессежтэй ирнэ; сүлжээний алдааг ойлгомжтой болгоно. */
export function errorMessage(err: unknown): string {
  if (!err) return 'Тодорхойгүй алдаа гарлаа.'
  const msg = (err as { message?: string }).message ?? String(err)
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Сервертэй холбогдож чадсангүй. Интернэт холболтоо шалгана уу.'
  return msg
}

/** «Ганболд Дөлгөөн» → «Г.Дөлгөөн»; «Н. Саранчимэг» → «Н.Саранчимэг» (logic.docx 4.2, 4.14). */
export function shortName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return full.trim()
  const last = parts[parts.length - 1]
  const initial = parts[0].replace(/\.$/, '').charAt(0).toUpperCase()
  return `${initial}.${last}`
}

/** Оюутанд харагдах 10 онооны дүн: 0–4 онооны дундажийг 10 руу хөрвүүлнэ. Оноогүй бол null. */
export function toTen(points: number | string | null | undefined, max: number | string | null | undefined) {
  return points == null || points === '' || !Number(max) ? null : Math.round((Number(points) / Number(max)) * 1000) / 100
}

/** Онооны өнгө: ≥80% ногоон, 60–80% шар, <60% улаан. */
export function scoreColor(points: number | string | null | undefined, max: number | string | null | undefined) {
  if (points == null || points === '' || !Number(max)) return ''
  const pct = (Number(points) / Number(max)) * 100
  return pct >= 80 ? 'text-emerald-600' : pct >= 60 ? 'text-amber-500' : 'text-red-600'
}

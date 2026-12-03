// Сэдвийн төстэй байдал (#13): давхардсан сэдэв илрүүлэх, шүүмжлэгчийн чиглэлийг сэдэвтэй тулгах.
// Монгол үг нөхцөлөөр хувирдаг тул үгийн эхний 5 үсгээр (энгийн stem) болон 3 үсгийн хэлтэрхийгээр харьцуулна.
// shortcut: дүрмийн stemmer, утгын (embedding) харьцуулалтгүй — сэдвийн тоо мянгаас хэтэрвэл pg_trgm/embedding руу шилжинэ.

const STOP = new Set([
  'ба', 'болон', 'нь', 'ын', 'ийн', 'ний', 'дээр', 'дахь', 'тухай', 'дээрх', 'хийх', 'бий', 'болгох', 'зэрэг', 'гэх', 'мэт',
  'and', 'the', 'of', 'for', 'in', 'on', 'to', 'a', 'an', 'with', 'using', 'based',
])
const STEM = 5

/** Жижиг үсэг, тэмдэгтгүй, утгагүй үггүй stem-үүд. */
export function stems(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.slice(0, STEM))
}

function trigrams(text: string): Set<string> {
  const s = ` ${(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')} `
  const out = new Set<string>()
  for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3))
  return out
}

function overlap<T>(a: Set<T>, b: Set<T>) {
  let n = 0
  for (const x of a) if (b.has(x)) n++
  return n
}

/** 0..1. Үгийн stem-ийн Jaccard (жин 0.6) + trigram Dice (жин 0.4). */
export function similarity(a: string, b: string): number {
  const sa = new Set(stems(a))
  const sb = new Set(stems(b))
  if (!sa.size || !sb.size) return 0
  const jac = overlap(sa, sb) / (sa.size + sb.size - overlap(sa, sb))
  const ta = trigrams(a)
  const tb = trigrams(b)
  const dice = (2 * overlap(ta, tb)) / (ta.size + tb.size)
  return Math.round((0.6 * jac + 0.4 * dice) * 1000) / 1000
}

/** Хамгийн төстэй элементүүд, буурахаар. */
export function rankSimilar<T>(query: string, items: T[], textOf: (x: T) => string, opts: { min?: number; limit?: number } = {}) {
  const { min = 0.3, limit = 5 } = opts
  return items
    .map((item) => ({ item, score: similarity(query, textOf(item)) }))
    .filter((x) => x.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

/** Сэдвийн сан доторх «Давхцаж магадгүй» хосууд: сэдэв бүрт төстэй бусад сэдэв. */
export function similarTopics<T extends { id: number; title: string }>(topics: T[], min = 0.45): Map<number, { id: number; title: string }[]> {
  const out = new Map<number, { id: number; title: string }[]>()
  for (let i = 0; i < topics.length; i++) {
    for (let j = i + 1; j < topics.length; j++) {
      if (similarity(topics[i].title, topics[j].title) < min) continue
      out.set(topics[i].id, [...(out.get(topics[i].id) ?? []), { id: topics[j].id, title: topics[j].title }])
      out.set(topics[j].id, [...(out.get(topics[j].id) ?? []), { id: topics[i].id, title: topics[i].title }])
    }
  }
  return out
}

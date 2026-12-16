'use client'

// Шалгуурыг 1–5 түвшнээр үнэлнэ (тэнхимийн шийдвэр). DB-д оноо = түвшин / 5 × шалгуурын дээд оноо (жин) хадгалагдана,
// тиймээс үе шатын оноо = шалгуурын жингээр жигнэсэн дундаж, бусад тооцоо өөрчлөгдөхгүй.
import { cn } from '@/lib/utils'

export const LEVELS = [1, 2, 3, 4, 5] as const
export const LEVEL_LABEL: Record<number, string> = { 1: 'Хангалтгүй', 2: 'Дутуу', 3: 'Дунд', 4: 'Сайн', 5: 'Маш сайн' }

export const toScore = (level: number, max: number) => Math.round((level / 5) * Number(max) * 100) / 100
/** Хадгалсан оноог түвшин рүү (хуучин дурын оноог ойролцоо түвшинд); хоосон бол ''. */
export const toLevel = (score: number | null | undefined, max: number) => (score == null ? '' : String(Math.max(1, Math.round((Number(score) / Number(max)) * 5))))

/** Жигнэсэн дундаж түвшин (1–5): Σ(түвшин × жин) / Σ жин, зөвхөн бөглөсөн шалгуураар. */
export function weightedLevel(items: { level: string; max: number }[]) {
  const done = items.filter((x) => x.level !== '')
  const w = done.reduce((s, x) => s + Number(x.max), 0)
  return w ? Math.round((done.reduce((s, x) => s + Number(x.level) * Number(x.max), 0) / w) * 100) / 100 : null
}

export function LevelPicker({ value, onChange, disabled, label, compact }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string; compact?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-1">
      {LEVELS.map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={value === String(l)}
          title={LEVEL_LABEL[l]}
          disabled={disabled}
          onClick={() => onChange(String(l))}
          className={cn(
            'grid place-items-center rounded-md border font-semibold tabular transition-colors disabled:opacity-60',
            compact ? 'size-7 text-xs' : 'size-9 text-sm',
            value === String(l) ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-surface text-slate-700 hover:bg-muted',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  )
}

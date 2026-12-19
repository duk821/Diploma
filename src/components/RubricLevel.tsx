'use client'

// Шалгуур бүрийг 0–4 оноогоор үнэлнэ (тэнхимийн шийдвэр). DB-д оноо = түвшин / 4 × шалгуурын дээд оноо хадгалагдана.
// Шинэ шалгуурын дээд оноо 4; хуучин (10, 20…) шалгуур мөн адил хөрвөнө.
import type { RubricLevel } from '@/lib/types'
import { cn } from '@/lib/utils'

export const MAX_LEVEL = 4
export const LEVELS = [0, 1, 2, 3, 4] as const
/** Нарийн бичиг рубрикт өөрийн нэр тохируулаагүй үеийн нэр. */
export const LEVEL_LABEL: Record<number, string> = { 0: 'Илгээгээгүй', 1: 'Хангалтгүй', 2: 'Дунд', 3: 'Сайн', 4: 'Маш сайн' }

export const toScore = (level: number, max: number) => Math.round((level / MAX_LEVEL) * Number(max) * 100) / 100
/** Хадгалсан оноог түвшин рүү (хуучин дурын оноог ойролцоо түвшинд); хоосон бол ''. */
export const toLevel = (score: number | null | undefined, max: number) => (score == null ? '' : String(Math.round((Number(score) / Number(max)) * MAX_LEVEL)))

type Level = Pick<RubricLevel, 'label' | 'min_score' | 'max_score'>
/** Рубрикийн мөр аль оноонд хамаарах (хуучин муж бол дундаар нь). */
export const rubricLevel = (r: Level, max: number) => Number(toLevel((Number(r.min_score) + Number(r.max_score)) / 2, max))
export const levelLabel = (level: number, rubric: Level[], max: number) => rubric.find((r) => rubricLevel(r, max) === level)?.label ?? LEVEL_LABEL[level]

/** Жинлэсэн дундаж (0–4): Σ(түвшин × жин) / Σ жин, зөвхөн бөглөсөн шалгуураар. */
export function weightedLevel(items: { level: string; max: number }[]) {
  const done = items.filter((x) => x.level !== '')
  const w = done.reduce((s, x) => s + Number(x.max), 0)
  return w ? Math.round((done.reduce((s, x) => s + Number(x.level) * Number(x.max), 0) / w) * 100) / 100 : null
}

export function LevelPicker({ value, onChange, disabled, label, rubric, max }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string; rubric: Level[]; max: number }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-1">
      {LEVELS.map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={value === String(l)}
          title={levelLabel(l, rubric, max)}
          disabled={disabled}
          onClick={() => onChange(String(l))}
          className={cn(
            'grid size-9 place-items-center rounded-md border text-sm font-semibold tabular transition-colors disabled:opacity-60',
            value === String(l) ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-surface text-slate-700 hover:bg-muted',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  )
}

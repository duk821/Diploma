import { describe, expect, test } from 'vitest'
import { topInterests } from '../src/reports/reports.controller.js'

describe('topInterests', () => {
  test('таслал/мөрөөр салгаж, том жижиг үсэг ялгахгүй, нэг оюутны давхардлыг нэг тоолно', () => {
    const r = topInterests(['AI, Веб хөгжүүлэлт; ai', 'веб хөгжүүлэлт\nДата шинжилгээ.', 'x, AI'])
    expect(r.slice(0, 2)).toEqual([{ name: 'AI', n: 2 }, { name: 'Веб хөгжүүлэлт', n: 2 }])
    expect(r.find((x) => x.name === 'x')).toBeUndefined()
    expect(r.find((x) => x.name === 'Дата шинжилгээ')).toEqual({ name: 'Дата шинжилгээ', n: 1 })
  })
})

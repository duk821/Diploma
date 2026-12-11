// Шүүмжийн хуудасны 4 загвар: сэдвийн төрөл бүрт placeholder үлдэхгүй, шалгуурын тоо загвартай тохирно.
import { describe, expect, test } from 'vitest'
import JSZip from 'jszip'
import { criteriaFor, overall, REVIEW_CRITERIA, reviewSheetDocx } from '../src/reviews/review-sheet.js'

describe('Шүүмжийн хуудасны загварууд', () => {
  test.each(Object.keys(REVIEW_CRITERIA))('%s: бүх талбар бөглөгдөнө', async (type) => {
    const n = criteriaFor(type).length
    const crit = Array.from({ length: n }, (_, i) => 70 + i)
    const buf = await reviewSheetDocx({
      thesis_type: type,
      title: 'Сэдэв <A&B>',
      students: 'Т.Ану, Э.Тэмүүлэн',
      reviewer: 'Ц.Мөнхжаргал',
      criteria: crit,
      score_percent: overall(crit, n),
      sections: { significance: 'Шинэлэг', ideas: 'Мөр 1\nМөр 2', analysis: 'Бүлэг', weaknesses: 'Дутагдал', conclusion: 'Хамгаалалтад оруулна' },
      draft: false,
    })
    const xml = await (await JSZip.loadAsync(buf)).file('word/document.xml')!.async('string')
    expect(xml).not.toMatch(/\{\{/)
    expect(xml).toContain('Сэдэв &lt;A&amp;B&gt;')
    expect(xml).toContain('Мөр 1')
    expect(xml).toContain('Мөр 2')
    expect(xml).toContain(`${70 + n - 1}%`)
    expect(xml).toContain(`${overall(crit, n)}%`)
  })
  test('ерөнхий дүн: бүгд бөглөгдсөн үед дундаж', () => {
    expect(overall([80, 90, null], 3)).toBeNull()
    expect(overall([80, 90, 95], 3)).toBe(88.3)
    expect(overall([80, 90], 3)).toBeNull()
  })
})

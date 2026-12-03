// AI нийцлийн шалгалтын цэвэр функцууд (зохиомол өгөгдөл).
import { describe, expect, test } from 'vitest'
import JSZip from 'jszip'
import { docx } from '../src/common/docx.js'
import { createAiQueue, extractText, heuristicCheck, mergeDeep, overallPercent, relevantSections, verdictOf, type AiCriterion } from '../src/ai/ai.js'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const crit: AiCriterion[] = [
  { id: 1, name: 'Судалгааны зорилго, асуулт', max_score: 10, rubric: '' },
  { id: 2, name: 'Өгөгдлийн сангийн загвар', max_score: 30, rubric: 'Маш сайн: хүснэгтүүдийн холбоос тодорхой' },
]

describe('AI шалгалт', () => {
  test('verdictOf босго 75 / 40', () => {
    expect([verdictOf(100), verdictOf(75), verdictOf(74.9), verdictOf(40), verdictOf(39)]).toEqual(['ok', 'ok', 'partial', 'partial', 'missing'])
  })

  test('overallPercent max_score-оор жигнэнэ', () => {
    expect(overallPercent([{ percent: 100, max_score: 10 }, { percent: 0, max_score: 30 }])).toBe(25)
    expect(overallPercent([])).toBe(0)
  })

  test('хурдан шалгалт: шалгуурын үг байвал өндөр, байхгүй бол бага', () => {
    const r = heuristicCheck('Энэхүү судалгааны зорилго нь асуултад хариулах. Өгөгдлийн сангийн загвар, хүснэгтүүдийн холбоос.', crit)
    expect(r.criteria.map((x) => x.criterion_id)).toEqual([1, 2])
    expect(r.criteria[0].verdict).toBe('ok')
    expect(heuristicCheck('Огт хамаагүй текст байна', crit).verdict).toBe('missing')
  })

  test('relevantSections: урт текстээс шалгуурт хамаатай хэсгийг үлдээж truncated тэмдэглэнэ', () => {
    const noise = Array.from({ length: 50 }, (_, i) => `Хамааралгүй догол мөр ${i} ${'х'.repeat(200)}`)
    const text = [...noise.slice(0, 25), 'Өгөгдлийн сангийн загвар ба хүснэгтүүдийн холбоос', ...noise.slice(25)].join('\n\n')
    const r = relevantSections(text, crit, 2000)
    expect(r.truncated).toBe(true)
    expect(r.text.length).toBeLessThanOrEqual(2000)
    expect(r.text).toContain('Өгөгдлийн сангийн загвар')
    expect(relevantSections('богино', crit).truncated).toBe(false)
  })

  test('mergeDeep: хувийг 0–100-д хавчиж, алгассан шалгуурыг 0 гэж тооцно', () => {
    const r = mergeDeep({ summary: 'ok', criteria: [{ criterion_id: 1, percent: 140, evidence: 'e', suggestion: '' }, { criterion_id: 99, percent: 50, evidence: '', suggestion: '' }] }, crit, true)
    expect(r.criteria).toHaveLength(2)
    expect(r.criteria[0].percent).toBe(100)
    expect(r.criteria[1]).toMatchObject({ percent: 0, verdict: 'missing' })
    expect(r.overall_percent).toBe(25)
    expect(r.truncated).toBe(true)
  })

  test('extractText: DOCX, PPTX', async () => {
    expect(await extractText(await docx([{ h: 'Гарчиг' }, { p: 'Судалгааны зорилго' }]), DOCX)).toContain('Судалгааны зорилго')
    const zip = new JSZip()
    zip.file('ppt/slides/slide2.xml', '<p:sld><a:t>Хоёрдугаар &amp; слайд</a:t></p:sld>')
    zip.file('ppt/slides/slide1.xml', '<p:sld><a:t>Нэгдүгээр</a:t><a:t>слайд</a:t></p:sld>')
    const text = await extractText(await zip.generateAsync({ type: 'nodebuffer' }), PPTX)
    expect(text).toBe('Нэгдүгээр слайд\n\nХоёрдугаар & слайд')
  })

  test('дараалал: алдаа гарсан ч дараагийн ажил явна', async () => {
    const q = createAiQueue()
    const done: number[] = []
    q.enqueue(async () => {
      throw new Error('x')
    })
    q.enqueue(async () => void done.push(1))
    await q.idle()
    expect(done).toEqual([1])
  })
})

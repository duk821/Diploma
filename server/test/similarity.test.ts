import { describe, expect, test } from 'vitest'
import { rankSimilar, similarity, similarTopics, stems } from '../src/catalog/similarity.js'

describe('similarity (#13)', () => {
  test('нөхцөл залгасан үгийг ижил stem гэж үзнэ, утгагүй үгийг хасна', () => {
    expect(stems('Сургалтын системийн хөгжүүлэлт ба судалгаа')).toEqual(['сурга', 'систе', 'хөгжү', 'судал'])
  })

  test('нөхцөлөөрөө ялгаатай ижил сэдэв өндөр, өөр сэдэв бага оноотой', () => {
    const a = 'Оюутны бүртгэлийн удирдлагын систем'
    const same = similarity(a, 'Оюутны бүртгэл удирдах систем хөгжүүлэх')
    const other = similarity(a, 'Тендерийн үр дүнгийн дашборд')
    expect(same).toBeGreaterThanOrEqual(0.45)
    expect(other).toBeLessThan(0.2)
    expect(similarity(a, a)).toBe(1)
    expect(similarity('', a)).toBe(0)
  })

  test('rankSimilar: босгоос дээшхийг буурахаар; similarTopics: хоёр талд нь заана', () => {
    const items = [
      { id: 1, title: 'Мобайл апп хөгжүүлэлт' },
      { id: 2, title: 'Мобайл аппликейшн хөгжүүлэх систем' },
      { id: 3, title: 'Санхүүгийн тайлангийн шинжилгээ' },
    ]
    expect(rankSimilar('Мобайл апп хөгжүүлэх', items, (x) => x.title).map((x) => x.item.id)).toEqual([1, 2])
    const m = similarTopics(items)
    expect(m.get(1)?.map((x) => x.id)).toEqual([2])
    expect(m.get(2)?.map((x) => x.id)).toEqual([1])
    expect(m.has(3)).toBe(false)
  })
})

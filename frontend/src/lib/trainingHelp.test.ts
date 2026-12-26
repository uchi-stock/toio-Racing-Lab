import { describe, expect, it } from 'vitest'
import { ACTION_LABEL, REACTION_LABEL } from './training'
import { ACTION_HELP, MODE_HELP, REACTION_HELP, type ChoiceHelp } from './trainingHelp'

// 選択肢（名前の一覧）と解説が、1対1に揃っていること（#334）。サーバーの選択肢との一致は、tests/test_training_help.py
describe('学習の量の解説（#441）', () => {
  it('量ごとの解説ではなく、統合した1つで、見出しと文章が入っている', () => {
    const headings = MODE_HELP.map((h) => h.heading)
    expect(headings.length).toBeGreaterThan(0)
    expect(new Set(headings).size, '見出しは、重ならない').toBe(headings.length)
    MODE_HELP.forEach((h) => expect(h.text.trim()).not.toBe(''))
  })
})

describe.each<[string, Record<string, string>, ChoiceHelp]>([
  ['操作のしかた', ACTION_LABEL, ACTION_HELP],
  ['人間らしさ', REACTION_LABEL, REACTION_HELP],
])('選択肢の解説: %s', (_group, labels, help) => {
  it('選択肢と解説が、1対1に揃っている', () => {
    expect(Object.keys(help).sort()).toEqual(Object.keys(labels).sort())
  })

  it('どの選択肢も、同じ見出しの並びで、文章が入っている。選択肢ごとに、内容が違う', () => {
    const all = Object.values(help)
    const headings = all[0].map((h) => h.heading)
    expect(headings.length).toBeGreaterThan(0)
    expect(new Set(headings).size, '見出しは、重ならない').toBe(headings.length)
    all.forEach((items) => {
      expect(items.map((h) => h.heading)).toEqual(headings)
      items.forEach((h) => expect(h.text.trim()).not.toBe(''))
    })
    expect(new Set(all.map((items) => items[0].text)).size).toBe(all.length)
  })
})

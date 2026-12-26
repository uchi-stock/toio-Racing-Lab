import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { TrainGuide } from './TrainGuide'
import { ImportedNotice } from './TrainImport'

afterEach(cleanup)

const NOTE = '学習率などの細かい設定: この画面では変えられないため、既定の値で学習します'

describe('学習の手順の説明（#337）', () => {
  it('画面の上には、短い1行とℹ️だけ。ℹ️を押すと、説明が開く。閉じるボタン・Escで閉じる', async () => {
    const user = userEvent.setup()
    const { container } = render(<TrainGuide />)
    expect(container.textContent).toBe('学習の手順は、ℹ️')
    const info = screen.getByRole('button', { name: '学習の手順の解説を開く' })
    for (const close of [() => user.click(screen.getByRole('button', { name: '閉じる' })), () => user.keyboard('{Escape}')]) {
      await user.click(info)
      const text = screen.getByRole('dialog', { name: '学習の手順' }).textContent
      for (const part of ['「学習を始める」を押します', '結果が出るまで、数分かかります', 'アプリを閉じても', '1日に始められる回数', '「概算」', '操作のしかたが同じモデルだけ']) {
        expect(text).toContain(part)
      }
      await close()
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(document.activeElement).toBe(info)
    }
  })
})

describe('引き継いだ設定の案内（#337）', () => {
  it('差分と注意は画面上に出る（#485）。長い説明はℹ️のモーダルに出る。行は、開いて閉じたあとも残る', async () => {
    const user = userEvent.setup()
    const { container } = render(<ImportedNotice imported={{ name: 'PPO 速い', notes: [NOTE] }} />)
    const line = `「PPO 速い」の設定を入れました。ℹ️${NOTE}`
    expect(container.textContent).toBe(line)
    expect(screen.queryByRole('dialog'), '自動では開かない').toBeNull()
    await user.click(screen.getByRole('button', { name: '引き継いだ設定の解説を開く' }))
    const text = screen.getByRole('dialog', { name: '引き継いだ設定' }).textContent
    for (const part of ['「PPO 速い」の設定を入れました', '自動では始まりません', NOTE, '結果が出るまで、数分かかります']) expect(text).toContain(part)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(container.textContent).toBe(line)
  })

  it('元の結果と違うところが無いときは、その見出しを出さない', async () => {
    render(<ImportedNotice imported={{ name: 'PPO 速い', notes: [] }} />)
    await userEvent.setup().click(screen.getByRole('button', { name: '引き継いだ設定の解説を開く' }))
    expect(within(screen.getByRole('dialog')).queryByText('元の結果と違うところ')).toBeNull()
  })

  it('読み込めなかったときの理由は、モーダルに隠さず、そのまま出す', () => {
    render(<ImportedNotice imported={{ notes: [], error: '元の結果を読み込めなかった' }} />)
    expect(screen.getByRole('status').textContent).toBe('元の結果を読み込めなかった')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

import { useEffect, useRef, type ReactNode } from 'react'
import { AccountMenu } from './LoginButton'
import ShareButton from './ShareButton'
import ServiceWorkerRegistration from './pwa/ServiceWorkerRegistration.jsx'
import UpdateNotifier from './pwa/UpdateNotifier.jsx'
import OtherApps from './shared/OtherApps.jsx'

type TabId = 'preview' | 'train' | 'results' | 'play' | 'urban' | 'maze'

// 下部のモード切り替え（#558）: 左右スクロール可能にし、初期表示は先頭4件
// （プレビュー・学習・走行履歴・手動運転）のみ。横にスワイプすると公道・迷路が出る
const TABS: { id: TabId; href: string; label: string }[] = [
  { id: 'preview', href: './', label: 'プレビュー' },
  { id: 'train', href: 'train.html', label: '学習' },
  { id: 'results', href: 'results.html', label: '走行履歴' },
  { id: 'play', href: 'play.html', label: '手動運転' },
  { id: 'urban', href: 'urban.html', label: '公道' },
  { id: 'maze', href: 'maze.html', label: '迷路' },
]

// 画面共通の見出しとタブ。
export default function Shell({ active, children }: { active?: TabId; children: ReactNode }) {
  const tabsRef = useRef<HTMLElement>(null)

  // 公道・迷路のように初期表示の外にある画面では、選択中のタブが見える位置まで送る。
  // 先頭4件の画面で送ると左の余白分だけずれて、5件目（公道）が初期表示に見えてしまう
  useEffect(() => {
    if (active !== 'urban' && active !== 'maze') return
    const current = tabsRef.current?.querySelector('a.on')
    if (current && typeof current.scrollIntoView === 'function') {
      current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [active])

  return (
    <>
      {/* 標準のPWA（#52）。Service Worker を登録し、新しい版が出たら、「更新」を出す */}
      <ServiceWorkerRegistration />
      <UpdateNotifier />
      <div className="app-head">
        <AccountMenu />
        <h1>toio AI Racing Lab</h1>
        <ShareButton />
      </div>
      {/* はじめての方向けの説明（#682）。GitHub上の文書を、外のブラウザで開く（ホーム画面のアプリからでも） */}
      <a className="app-guide" href="https://github.com/uchi-stock/toio-Racing-Lab/blob/main/docs/getting-started.md" target="_blank" rel="noopener noreferrer">
        はじめての方へ
      </a>
      <nav className="tabs" aria-label="モード切り替え" ref={tabsRef}>
        {TABS.map((tab) => (
          <a key={tab.id} href={tab.href} className={active === tab.id ? 'on' : ''} aria-current={active === tab.id ? 'page' : undefined}>
            {tab.label}
          </a>
        ))}
      </nav>
      {children}
      {/* 他のアプリの紹介（#669）。ハブページの「遊び・ゲーム」の一覧へ。URLは、共通部品が作る（手で書かない） */}
      <div className="other-apps"><OtherApps category="play" categoryLabel="遊び・ゲーム" /></div>
    </>
  )
}

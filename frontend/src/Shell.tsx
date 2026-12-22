import type { ReactNode } from 'react'
import { LoginArea } from './LoginButton'
import ServiceWorkerRegistration from './pwa/ServiceWorkerRegistration.jsx'
import UpdateNotifier from './pwa/UpdateNotifier.jsx'

// 画面共通の見出しとタブ。
export default function Shell({ active, children }: { active?: 'preview' | 'results' | 'runs' | 'play' | 'train'; children: ReactNode }) {
  return (
    <>
      {/* 標準のPWA（#52）。Service Worker を登録し、新しい版が出たら、「更新する」を出す */}
      <ServiceWorkerRegistration />
      <UpdateNotifier />
      <h1>toio AI Racing Lab</h1>
      <LoginArea />
      <nav className="tabs">
        <a href="./" className={active === 'preview' ? 'on' : ''}>プレビュー</a>
        <a href="results.html" className={active === 'results' ? 'on' : ''}>タイム表</a>
        <a href="runs.html" className={active === 'runs' ? 'on' : ''}>学習結果</a>
        <a href="play.html" className={active === 'play' ? 'on' : ''}>手動運転</a>
        <a href="train.html" className={active === 'train' ? 'on' : ''}>学習</a>
      </nav>
      {children}
    </>
  )
}

import type { ReactNode } from 'react'

// 3画面共通の見出しとタブ。タイム表・手動運転は、移すまで、今の画面（results.html・play.html）へ移る。
export default function Shell({ active, children }: { active?: 'preview'; children: ReactNode }) {
  return (
    <>
      <h1>toio AI Racing Lab</h1>
      <nav className="tabs">
        <a href="./" className={active === 'preview' ? 'on' : ''}>プレビュー</a>
        <a href="results.html">タイム表</a>
        <a href="play.html">手動運転</a>
      </nav>
      {children}
    </>
  )
}

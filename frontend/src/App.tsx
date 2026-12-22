import Preview from './Preview'

// 3画面（プレビュー・タイム表・手動運転）のうち、プレビューだけを移した。残りの2画面は、移すまで、今の画面（results.html・play.html）へ移る。
export default function App() {
  return (
    <>
      <h1>toio AI Racing Lab</h1>
      <nav className="tabs">
        <a href="./" className="on">プレビュー</a>
        <a href="results.html">タイム表</a>
        <a href="play.html">手動運転</a>
      </nav>
      <Preview />
    </>
  )
}

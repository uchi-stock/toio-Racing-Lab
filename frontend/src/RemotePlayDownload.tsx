import { buildRemotePlayData, remotePlayFileName, serializeRemotePlayData } from './lib/remotePlay'
import type { Course } from './lib/types'

/** 設定ファイルを、ブラウザのダウンロードとして保存する */
function download(course: Course) {
  const blob = new Blob([serializeRemotePlayData(buildRemotePlayData(course))], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = remotePlayFileName(course)
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * 実機toioのリモコン遊びのデータのダウンロード（#290 段階A）。
 * 選んだコースの形に、「道路上は青く光る」「コースアウトでスピン」の指示を付けた設定ファイルを出す。
 * 実機を動かすのは段階B（BLE接続 #174 が前提）。ここでは、データのダウンロードまで。
 */
export default function RemotePlayDownload({ course }: { course: Course | null }) {
  return (
    <div className="info" style={{ marginTop: 8 }}>
      <h2>実機toioのリモコン遊びのデータ</h2>
      <div>
        選んだコースの形に、「道路の上は青く光る」「コースアウトしたら、その場でスピンする」という指示を付けた設定ファイルを、ダウンロードできます。
        実機のtoioをリモコンで動かすのは、接続（#174）ができてからです。
      </div>
      <div className="ctl-row" style={{ marginTop: 8 }}>
        <button id="remote-play-download" type="button" disabled={!course} onClick={() => course && download(course)}>
          {course ? `「${course.label}」のリモコン遊びのデータをダウンロード` : 'リモコン遊びのデータをダウンロード'}
        </button>
      </div>
    </div>
  )
}

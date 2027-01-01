// 画面のアドレスの共有（#681）。共有のモーダルと、toioとの接続の画面（#481）が使う。

/**
 * 画面の選択を表す、アドレスのパラメータ。共有するアドレスには、この名前のものだけを残す。
 * トークン・メールなどが、アドレスに紛れても、共有しないため。画面のパラメータを増やすときは、ここにも足す。
 */
const SHARED_PARAMS = new Set(['v', 'course', 'model', 'fastest', 'run', 'sort', 'dir', 'from', 'job'])

/** 共有するアドレス。今の画面のアドレスから、画面の選択だけを残す（利用者名・# 以降も、落とす）。 */
export function shareUrl(href: string = location.href): string {
  const url = new URL(href)
  const query = new URLSearchParams([...url.searchParams].filter(([name]) => SHARED_PARAMS.has(name))).toString()
  const search = query ? '?' + query : ''
  return url.origin + url.pathname + search
}

/** 一時的な入力欄に入れて、コピーする。終わったら、元の場所へ、フォーカスを戻す（モーダルの中から呼ぶため）。 */
function copyWithTextarea(text: string): boolean {
  const focused = document.activeElement
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  try {
    ta.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    ta.remove()
    if (focused instanceof HTMLElement) focused.focus()
  }
}

/** URLをコピーする（指定しないときは、このページ）。Clipboard APIが使えないときは、一時的な入力欄で試す（#481）。例外は投げない。 */
export async function copyPageUrl(url: string = location.href): Promise<boolean> {
  try {
    if (typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(url)
      return true
    }
  } catch {
    // 下の方法で、もう一度試す
  }
  return copyWithTextarea(url)
}
